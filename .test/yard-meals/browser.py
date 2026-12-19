"""마당 먹이 10번 확인(docs/qa/yard-meals): 로컬 게임을 WebKit 으로 열어 크기마다 전후를 찍고, 다녀온 것과 아닌 것을 실제로 눌러 본다.

  python3 browser.py 고치기전주소 고친주소 결과폴더

주소는 http://127.0.0.1:포트. 흐름이 하나라도 어긋나면 종료 코드 1.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BEFORE, AFTER, OUT = sys.argv[1].rstrip('/'), sys.argv[2].rstrip('/'), Path(sys.argv[3])
assert all(url.startswith('http://127.0.0.1:') for url in (BEFORE, AFTER)), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
# 768x954·1024x698 은 사파리 주소줄이 있는 아이패드 미니
SIZES = {'390x664': 3, '390x844': 3, '844x390': 3, '667x331': 3, '768x1024': 2, '768x954': 2, '1024x768': 2, '1024x698': 2, '1180x820': 2}
SETUP = """async () => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught: POKEMON.map(p => p.id).filter(id => id <= 251), companions: [1, 4], companion: 1, yard: [1, 4],
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  GameStorage.update(GameRules.openYard(GameStorage.state, 'forest'), true);
  GameStorage.update({yards: {snow: [25], forest: [39, 52, 54]}}, true);
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"
DROP = """times => { const root = document.querySelector('.yard-screen'); for (let i = 0; i < times; i++) root.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, button: 0, clientX: innerWidth / 2 + i * 9, clientY: innerHeight * .55})); }"""
STATE = """() => { const b = document.querySelector('.yard-feed-button'), c = b.querySelector('.yard-meal-count'); return {left: Number(c?.textContent), shown: c && getComputedStyle(c).display !== 'none', gone: b.classList.contains('is-used-up'),
  on: b.getAttribute('aria-pressed') === 'true', berries: document.querySelectorAll('.yard-berry').length, line: document.querySelector('.yard-line').textContent, label: b.getAttribute('aria-label')}; }"""
BOXES = """() => { const box = s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width ? [r.x, r.y, r.right, r.bottom].map(Math.round) : null; };
  return {button: box('.yard-feed-button'), badge: box('.yard-meal-count'), jump: box('.yard-jump-button'), party: box('.yard-party-button'), line: box('.yard-line'), top: box('.yard-title'), over: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]}; }"""
NAMES_CLEAR = """() => { const boxes = selector => [...document.querySelectorAll(selector)].map(e => e.getBoundingClientRect()).filter(r => r.width);
  return boxes('.yard-name').every(a => boxes('.yard-arrow').every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)); }"""
failed = []


def check(name, ok, detail=''):
    print('통과  ' if ok else '어긋남', name, detail, flush=True)
    if not ok: failed.append(name)


def open_yard(browser, url, size, reduced=True):
    width, height = map(int, size.split('x'))
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=SIZES[size], reduced_motion='reduce' if reduced else 'no-preference', service_workers='block', has_touch=True)
    context.add_init_script("{ let seed = 7; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; }")
    page = context.new_page()
    page.on('pageerror', lambda error: check(f'{size} 화면 오류', False, str(error)))
    page.goto(url + '/', wait_until='load')
    page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
    page.evaluate(SETUP)
    page.reload(wait_until='load'); page.wait_for_timeout(800)
    enter(page)
    page.wait_for_load_state('networkidle'); page.wait_for_timeout(2800)
    return context, page


def enter(page):
    page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
    page.locator('.yard-tile[data-yard-theme="forest"]').click()
    on_yard(page)


def on_yard(page):
    page.wait_for_function("() => document.body.dataset.screen === 'yard' && document.querySelector('.yard-screen')"); page.wait_for_timeout(500)


def feed(page): page.locator('[data-yard-action=feed]').click(); page.wait_for_timeout(120)


def shots(browser):
    for size in SIZES:
        context, page = open_yard(browser, BEFORE, size)
        feed(page); page.wait_for_timeout(300); page.screenshot(path=OUT / f'{size}-before.png'); context.close()
        context, page = open_yard(browser, AFTER, size)
        feed(page); page.evaluate(DROP, 3); page.wait_for_timeout(2400); page.screenshot(path=OUT / f'{size}-left.png')
        boxes = page.evaluate(BOXES)
        badge, clear = boxes['badge'], True
        for other in ('jump', 'party'):
            box = boxes[other]
            if badge[0] < box[2] and box[0] < badge[2] and badge[1] < box[3] and box[1] < badge[3]: clear = False
        check(f'{size} 숫자가 옆 버튼과 겹치지 않고 화면 안', clear and badge[2] <= int(size.split('x')[0]), boxes)
        page.evaluate(DROP, 7); page.wait_for_timeout(300); feed(page); page.wait_for_timeout(400); page.screenshot(path=OUT / f'{size}-gone.png')
        boxes, line = page.evaluate(BOXES), page.evaluate(STATE)['line']
        check(f'{size} 말풍선이 화면 안·이름 줄 아래', '배불러' in line and boxes['line'][0] >= 0 and boxes['line'][2] <= int(size.split('x')[0]) and boxes['line'][1] >= boxes['top'][3] - 4 and max(boxes['over']) <= 0, boxes)
        check(f'{size} 이름표가 화살표에 가리지 않는다', page.evaluate(NAMES_CLEAR))
        context.close()
        context, page = open_yard(browser, AFTER, size, reduced=False)
        feed(page); page.evaluate(DROP, 3); page.wait_for_timeout(120); page.screenshot(path=OUT / f'{size}-dropped.png')
        check(f'{size} 놓은 먹이가 보인다', page.evaluate(STATE)['berries'] >= 1, page.evaluate(STATE)['berries'])
        context.close()


def flow(browser):
    context, page = open_yard(browser, AFTER, '768x1024')
    state = lambda: page.evaluate(STATE)
    check('켜기 전에는 숫자가 없다', not state()['shown'])
    feed(page); check('켜면 10', state()['shown'] and state()['left'] == 10, state())
    page.evaluate(DROP, 3); check('세 번 주면 7', state()['left'] == 7, state())
    feed(page); check('끄면 숫자가 사라진다', not state()['shown']); feed(page); check('껐다 켜도 7', state()['left'] == 7)
    page.locator('[data-yard-action=party]').click(); page.wait_for_timeout(300); page.locator('.close-button').click(); page.wait_for_timeout(200)
    check('친구 고르기 창을 열고 닫아도 7', state()['left'] == 7)
    page.set_viewport_size({'width': 1024, 'height': 768}); page.wait_for_timeout(400); check('화면을 돌려도 7', state()['left'] == 7)
    page.evaluate("() => { for (const hidden of [true, false]) { Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden}); document.dispatchEvent(new Event('visibilitychange')); } }")
    page.wait_for_timeout(300); check('앱을 내렸다 올려도 7', state()['left'] == 7)
    page.locator('[data-yard-action=decorate]').click(); page.wait_for_function("() => document.body.dataset.screen === 'furniture'"); page.wait_for_timeout(500)
    page.evaluate("() => document.querySelector('#back-button, .topbar [data-action=back], .topbar button').click()"); on_yard(page)
    feed(page); check('꾸미기를 다녀와도 7', state()['left'] == 7, state())
    page.evaluate(DROP, 20); page.wait_for_timeout(200); now = state()
    check('열 번에서 멈추고 먹이 주기가 꺼지며 흐려진다', now['left'] == 0 and now['gone'] and not now['on'] and not now['shown'], now)
    feed(page); check('다 쓴 버튼을 누르면 까닭을 말하고 켜지지 않는다', '배불러' in state()['line'] and not state()['on'], state())
    page.locator('[data-yard-action=jump]').click(); page.wait_for_function("() => document.body.dataset.screen === 'jump'"); page.wait_for_timeout(500)
    page.evaluate("() => document.querySelector('.topbar button').click()"); on_yard(page)
    feed(page); check('폴짝 달리기를 다녀오면 10', state()['left'] == 10 and state()['on'], state())
    page.evaluate(DROP, 4); page.locator('[data-yard-direction=previous]').click(); page.wait_for_function("() => document.querySelector('.yard-screen')?.dataset.yardTheme !== 'forest'"); on_yard(page); page.wait_for_timeout(1200)
    feed(page); check('옆 마당은 따로 10', state()['left'] == 10, state())
    page.wait_for_timeout(300); page.locator('[data-yard-direction=next]').click(); page.wait_for_function("() => document.querySelector('.yard-screen')?.dataset.yardTheme === 'forest'"); on_yard(page); page.wait_for_timeout(1200)
    feed(page); check('옆 마당에 갔다 돌아오면 10', state()['left'] == 10, state())
    page.evaluate(DROP, 1); enter(page); feed(page); check('마을 목록에 나갔다 오면 10', state()['left'] == 10, state())
    context.close()
    context, page = open_yard(browser, AFTER, '390x664', reduced=False)
    feed(page); page.evaluate(DROP, 8); now = page.evaluate(STATE)
    check('땅에 다섯 개가 차서 못 놓은 것은 세지 않는다', now['berries'] == 5 and now['left'] == 5, now)
    context.close()


with sync_playwright() as playwright:
    webkit = playwright.webkit.launch()
    flow(webkit); shots(webkit)
    webkit.close()
print('어긋남', failed)
sys.exit(1 if failed else 0)
