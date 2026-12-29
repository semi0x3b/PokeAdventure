"""주사위 판(1.22.0, lat.md/dice-board-2026-12-29.md)을 WebKit 으로 놀아 보고 크기마다 찍는다. 로컬 시험 수첩만 쓴다.
사용: PORT=4531 npm start, 그다음 python3 .test/dice-board/browser.py http://localhost:4531 <결과 폴더> [크기,크기…]
시계를 멈춰 놓고 한 순간씩 찍으므로 결과가 늘 같은 때의 화면이다."""
import sys, os, json
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1:3]
SIZES = (sys.argv[3] if len(sys.argv) > 3 else '390x664,390x844,844x390,667x331,768x1024,768x964,1024x768,1024x708,1180x820').split(',')
assert urlparse(URL).hostname in ('localhost', '127.0.0.1')
os.makedirs(OUT, exist_ok=True)
FAMILY = [(25, '지우'), (133, '엄마'), (7, '아빠'), (1, '할머니')]

def notebook(browser, size, still=False):
    width, height = map(int, size.split('x'))
    context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, service_workers='block', device_scale_factor=2, reduced_motion='reduce' if still else 'no-preference')
    page = context.new_page(); page.errors = []; page.set_default_timeout(8000)
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    page.goto(URL, wait_until='domcontentloaded')
    page.wait_for_selector('body[data-screen=locked]')
    page.evaluate("""async () => { const name = '시험수첩'; await GameStorage.authenticate('register', name, '4827');
      localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()));
      localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
      GameStorage.update({ caught: [25, 10, 13], companions: [25], companion: 25, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { ...GameRules.ageSettings(5), sound: false } }, true); }""")
    page.reload(wait_until='domcontentloaded'); page.wait_for_selector('body[data-screen=title]')
    page.wait_for_timeout(1500)
    page.locator('#menu-button').tap(); page.locator('.menu-grid [data-action=dice]').tap()
    page.wait_for_selector('body[data-screen=dice]')
    return page

def ready(page, family, count):
    for number, name in family:
        page.locator('.dice-player--add').tap(); page.locator(f'[data-dice-pick="{number}"]').tap()
        page.locator('.dice-name input').fill(name); page.locator('.dice-name .button').first.tap()
    while int(page.locator('.dice-count output').text_content()[0]) != count:
        page.locator('[data-dice-step="1"]' if count > 2 else '[data-dice-step="-1"]').tap()
    page.wait_for_timeout(900)

# 이름 칸: 포켓몬 이름이 처음부터 들어 있고 모두 골라져 있다. 그대로 두면 포켓몬을 바꿀 때 따라 바뀌고, 고친 이름은 남는다.
def names(page, path):
    field, okay, first = page.locator('.dice-name input'), page.locator('.dice-name .button').first, page.locator('[data-dice-slot="0"]')
    chosen = lambda: field.evaluate('e => [e.value, e.value.slice(e.selectionStart, e.selectionEnd)]')
    def change(number): first.tap(); page.locator('[data-action=dice-change]').tap(); page.locator(f'[data-dice-pick="{number}"]').tap()
    page.locator('.dice-player--add').tap(); page.locator('[data-dice-pick="133"]').tap(); page.wait_for_timeout(700)
    assert chosen() == ['이브이', '이브이'], chosen()
    page.screenshot(path=path + '-n-name.png')
    outside = field.evaluate("() => { const m = document.querySelector('.modal').getBoundingClientRect(); return m.top < 0 || m.bottom > innerHeight || [...document.querySelectorAll('.dice-name input, .dice-name button')].some(e => { const r = e.getBoundingClientRect(); return r.left < m.left || r.right > m.right || r.top < m.top || r.bottom > m.bottom; }); }")
    assert not outside, '이름 창이 넘친다'
    field.tap(); page.wait_for_timeout(150); assert chosen() == ['이브이', '이브이'], '누르면 모두 골라진다'
    field.tap(); page.wait_for_timeout(150); assert chosen() == ['이브이', ''], '한 번 더 누르면 커서만 놓인다'
    okay.tap(); assert first.locator('strong').text_content() == '이브이'
    change(7); assert chosen()[0] == '꼬부기', '적지 않은 이름은 포켓몬을 따라 바뀐다'
    field.tap(); page.wait_for_timeout(150); page.keyboard.type('엄마'); assert chosen()[0] == '엄마', '바로 덮어쓴다'
    okay.tap(); change(25); assert chosen() == ['엄마', '엄마'], '고친 이름은 남는다'
    page.locator('[data-action=dice-remove]').tap(); page.wait_for_selector('.dice-name', state='detached')

# 나오는 눈을 2·5·1·4·3·6 차례로 정하고 시계를 멈춘다.
def freeze(page):
    page.evaluate("""() => { const real = crypto.getRandomValues.bind(crypto), values = [1, 4, 0, 3, 2, 5]; let turn = 0;
      crypto.getRandomValues = list => { real(list); if (list.BYTES_PER_ELEMENT === 1 && list.length === 1) list[0] = values[turn++ % 6]; else if (list.BYTES_PER_ELEMENT === 4 && list.length === 1) list[0] = 7; return list; };
      Math.random = () => .5; }""")
    page.clock.install(); page.clock.pause_at(page.evaluate('Date.now()') / 1000 + 1)

moment = lambda page: page.locator('.dice-screen').get_attribute('data-moment')
center = lambda page: page.locator('.dice-line .is-now strong').text_content()

# 누를 수 있는 것끼리 겹치지 않고 화면 안에 있는지, 글씨가 15px 이상인지, 스크롤이 없는지.
MEASURE = """() => {
  const box = element => { const r = element.getBoundingClientRect(); return { name: element.getAttribute('aria-label') || element.textContent.trim(), left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const shown = selector => [...document.querySelectorAll(selector)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(box);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const buttons = shown('.dice-play button, .topbar button, .play-limit-status'), stands = shown('.dice-stand strong'), problems = [];
  buttons.forEach((a, i) => { if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) problems.push('밖 ' + a.name); if (Math.min(a.width, a.height) < 44) problems.push('작음 ' + a.name); for (const b of buttons.slice(i + 1)) if (hit(a, b)) problems.push('겹침 ' + a.name + '/' + b.name); });
  const bodies = shown('.dice-stand > div');
  for (const stand of [...stands, ...bodies]) { if (stand.left < 0 || stand.right > innerWidth || stand.bottom > innerHeight) problems.push('밖 받침 ' + stand.name); for (const b of buttons) if (hit(stand, b)) problems.push('겹침 받침 ' + stand.name + '/' + b.name); }
  stands.forEach((a, i) => { for (const b of stands.slice(i + 1)) if (hit(a, b)) problems.push('이름 겹침 ' + a.name + '/' + b.name); });
  if (document.scrollingElement.scrollHeight > innerHeight || document.scrollingElement.scrollWidth > innerWidth) problems.push('스크롤');
  const tray = document.querySelector('.dice-tray').getBoundingClientRect(), next = document.querySelector('.dice-next').getBoundingClientRect();
  return { problems, tray: [Math.round(tray.width), Math.round(tray.height)], next: Math.round(next.width), names: [...document.querySelectorAll('.dice-stand')].map(e => [e.lastChild.textContent, parseFloat(e.lastChild.style.fontSize), e.classList.contains('is-now')]) };
}"""

def shoot(size):
    with sync_playwright() as p:
        browser = p.webkit.launch(); report = {}
        page = notebook(browser, size); names(page, f'{OUT}/{size}'); ready(page, FAMILY, 2)
        freeze(page)
        go = page.clock.run_for
        shot = lambda name: page.screenshot(path=f'{OUT}/{size}-{name}.png')
        page.locator('[data-dice-start]').tap(); go(700); shot('0-turn')
        assert moment(page) == 'turn' and center(page) == '지우'
        page.locator('.dice-tray').tap(); go(20); assert moment(page) == 'turn', '차례가 크게 뜬 동안에는 던지지 않는다'
        go(1000); assert moment(page) == 'ready'; shot('1-ready')
        report['wait'] = page.evaluate(MEASURE)
        assert page.locator('.dice-next').is_disabled(), '던지기 전에는 다음을 누를 수 없다'
        go(4200); assert page.locator('.dice-hand').is_visible(); shot('1-hint')
        page.locator('.dice-tray').tap(); go(20); assert moment(page) == 'roll' and page.locator('.dice-hand').is_hidden()
        go(330); shot('2-roll'); go(300); shot('3-roll'); go(450); shot('4-roll')
        page.locator('.dice-tray').tap(); assert page.locator('.dice-next').is_disabled(), '구르는 동안 다음을 누를 수 없다'
        for _ in range(200):
            if moment(page) == 'result': break
            go(20)
        assert moment(page) == 'result' and page.locator('.dice-next').is_disabled()
        go(900); shot('5-result'); assert page.locator('.dice-next').is_enabled()
        assert page.locator('.dice-tray').get_attribute('aria-label') == '주사위 굴리기, 지금 2, 5'
        report['result'] = page.evaluate(MEASURE)
        page.locator('.dice-tray').tap(); go(30); assert moment(page) == 'result', '결과에서 판을 눌러도 다시 굴러가지 않는다'
        go(4300); assert page.locator('.dice-hand').is_visible(); shot('5-hint'); assert center(page) == '지우', '저절로 넘어가지 않는다'
        page.locator('.dice-next').tap(force=True); go(140); shot('6-slide'); go(560); shot('7-next')
        assert center(page) == '엄마' and page.locator('.dice-next').is_disabled()
        go(640); shot('8-shrink'); go(300); shot('9-wait'); assert moment(page) == 'ready'
        # 작아지기 시작하면 던질 수 있고, 밀면 던진다
        page.locator('#home-button').tap(); go(50); assert page.locator('.dice-screen').get_attribute('data-phase') == 'ready'
        assert page.locator('.dice-player:not(.dice-player--add)').count() == 4
        assert not page.errors, page.errors
        browser.close(); return size, report

# 혼자·아무도 안 고름·두 명·여섯 명 여덟 개·긴 이름·화면 돌리기·움직임 줄이기
def flow(job):
    size, part = job.split(' ')
    done = []
    with sync_playwright() as p:
        browser = p.webkit.launch()
        def play(family, count, still=False):
            page = notebook(browser, size, still); ready(page, family, count); page.locator('[data-dice-start]').tap()
            return page
        def result(page): page.wait_for_selector('.dice-screen[data-moment=result]', timeout=6000); page.wait_for_timeout(700)
        if part == '혼자':
            for family, name in (([], '아무도 안 고름'), (FAMILY[:1], '혼자')):
                page = play(family, 2); page.wait_for_timeout(1700); assert page.locator('.dice-next').is_hidden(), name
                page.locator('.dice-tray').tap(); result(page); page.screenshot(path=f'{OUT}/{size}-f-{len(family)}.png')
                page.locator('.dice-tray').tap(); page.wait_for_selector('.dice-screen[data-moment=roll]'); result(page)
                assert not page.evaluate(MEASURE)['problems'], page.evaluate(MEASURE); assert not page.errors, page.errors; done.append(name); page.context.close()
        if part == '두명':
            page = play(FAMILY[:2], 1); page.wait_for_timeout(1700); assert page.locator('.dice-stand').count() == 2
            page.screenshot(path=f'{OUT}/{size}-f-2.png')
            # 왼쪽으로 밀기
            box = page.locator('.dice-tray').bounding_box(); x, y = box['x'] + box['width'] * .7, box['y'] + box['height'] * .5
            page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x - 120, y, steps=5); page.mouse.up()
            page.wait_for_selector('.dice-screen[data-moment=roll]'); result(page); page.locator('.dice-next').tap(force=True); page.wait_for_timeout(1700)
            assert center(page) == '엄마'; done.append('두 명·밀기'); assert not page.errors, page.errors; page.context.close()
        if part == '여섯명':
            long = [(25, '지우'), (133, '아주아주긴이'), (7, '할아버지'), (4, '아빠'), (1, '외할머니'), (39, '')]
            page = play(long, 8); page.wait_for_timeout(1700); page.locator('.dice-tray').tap(); result(page)
            page.locator('.dice-next').tap(force=True); page.wait_for_timeout(700); page.screenshot(path=f'{OUT}/{size}-f-long.png')
            name = page.locator('.dice-turn strong').bounding_box(); assert name['x'] >= 0 and name['x'] + name['width'] <= int(size.split('x')[0]), name
            page.wait_for_timeout(1200); page.locator('.dice-tray').tap(); page.wait_for_timeout(500); page.screenshot(path=f'{OUT}/{size}-f-8roll.png')
            # 굴러가는 중에 화면을 돌리면 나온 눈을 그대로 보인다
            width, height = map(int, size.split('x')); page.set_viewport_size({'width': height, 'height': width}); result(page); page.screenshot(path=f'{OUT}/{size}-f-turned.png')
            problems = page.evaluate(MEASURE)['problems']; assert not problems, problems
            page.set_viewport_size({'width': width, 'height': height}); page.wait_for_timeout(400); page.screenshot(path=f'{OUT}/{size}-f-8.png')
            problems = page.evaluate(MEASURE)['problems']; assert not problems, problems
            assert not page.errors, page.errors; done.append('여섯 명·여덟 개·돌리기'); page.context.close()
        if part == '줄이기':
            page = play(FAMILY, 3, still=True); page.wait_for_timeout(300); page.screenshot(path=f'{OUT}/{size}-f-still-turn.png'); page.wait_for_timeout(1400)
            page.locator('.dice-tray').tap(); page.wait_for_timeout(100); assert moment(page) == 'result', '움직임 줄이기에서는 바로 나온 눈'
            page.wait_for_timeout(700); page.screenshot(path=f'{OUT}/{size}-f-still.png'); page.locator('.dice-next').tap(force=True); page.wait_for_timeout(200); assert center(page) == '엄마'
            # 놀이 한도 표시와 겹치지 않는다
            page.locator('#home-button').tap(); page.evaluate("async () => { (await GameStorage.confirmPlayLimit('4827')).start('time', 30); }"); page.locator('[data-dice-start]').tap(); page.wait_for_timeout(1700)
            assert page.locator('.play-limit-status').is_visible()
            page.screenshot(path=f'{OUT}/{size}-f-limit.png'); problems = page.evaluate(MEASURE)['problems']; assert not problems, problems
            assert not page.errors, page.errors; done.append('움직임 줄이기·놀이 한도')
        browser.close()
    return f'{size} 흐름', done

def safely(job):
    try: return job[0](job[1])
    except Exception as error: return job[1] + ' 실패', str(error)[:700]
failed = False
with ThreadPoolExecutor(7) as pool:
    for name, report in pool.map(safely, [(shoot, size) for size in SIZES] + [(flow, f'{size} {part}') for size in SIZES if size in ('390x664', '667x331', '1024x768') for part in ('혼자', '두명', '여섯명', '줄이기')]):
        failed |= '실패' in name or isinstance(report, dict) and any(part['problems'] for part in report.values())
        print(name, json.dumps(report, ensure_ascii=False), flush=True)
sys.exit(1 if failed else 0)
