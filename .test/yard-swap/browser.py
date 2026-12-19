"""다른 마당 친구 「가기·바꾸기」 확인(docs/qa/yard-swap): 로컬 게임을 WebKit 으로 열어 실제로 눌러 보고 아홉 크기를 찍는다.

  python3 browser.py 주소 결과폴더 [flow | 크기 ...]

주소는 http://127.0.0.1:포트. 하나라도 어긋나면 종료 코드 1.
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1].rstrip('/'), Path(sys.argv[2])
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
# 768x954·1024x708·1024x698 은 사파리 주소줄이 있는 아이패드 미니
SIZES = {'390x664': 3, '390x844': 3, '844x390': 3, '667x331': 3, '768x1024': 2, '768x954': 2, '1024x768': 2, '1024x708': 2, '1024x698': 2, '1180x820': 2}
TEN = [1, 4, 7, 12, 35, 43, 52, 54, 60, 63]
FOURTEEN = TEN + [66, 74, 79, 92]
SETUP = """async ({here, yard, long, wide}) => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  const all = POKEMON.map(p => p.id);
  GameStorage.update({caught: long || wide ? all : all.filter(id => id <= 100), companions: [1, 4], companion: 1, ...(yard ? {yard} : {}),
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  for (const id of ['forest', ...(long ? ['observatory'] : [])]) GameStorage.update(GameRules.openYard(GameStorage.state, id), true);
  if (wide) GameStorage.update({furniture: {captures: all, expansions: {forest: ['a'.repeat(32), 'b'.repeat(32)]}}}, true);
  GameStorage.update({yards: long ? {observatory: [214], forest: here} : {snow: [25, 39], forest: here, robot: [94]}}, true);
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"
MAP = "() => YardScene.current().actors.map(a => a.id)"
CARDS = "() => [...document.querySelectorAll('[data-yard-swap]')].map(b => Number(b.dataset.yardSwap))"
YARDS = "() => [YardScene.yardIds(GameStorage.state), GameStorage.state.yards]"
FIT = """() => { const modal = document.querySelector('.modal'), list = modal.querySelector('.yard-swap-list, .yard-ask-choices') || modal, r = modal.getBoundingClientRect();
  const cards = [...modal.querySelectorAll('button')].map(b => b.getBoundingClientRect());
  const texts = [...modal.querySelectorAll('h2, button')].every(e => e.scrollWidth <= e.clientWidth + 1);
  return {scroll: [list, modal].every(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), texts,
    inside: cards.every(c => c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight) && r.top >= 0 && r.bottom <= innerHeight,
    small: Math.round(Math.min(...cards.map(c => Math.min(c.width, c.height)))), rows: new Set([...modal.querySelectorAll('[data-yard-swap]')].map(b => Math.round(b.getBoundingClientRect().top))).size}; }"""
failed = []


def check(name, ok, detail=''):
    print('통과  ' if ok else '어긋남', name, detail if not ok or detail else '', flush=True)
    if not ok: failed.append(name)


def open_yard(browser, size, here, village='forest', yard=(), long=False, wide=False):
    width, height = map(int, size.split('x'))
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=SIZES[size], reduced_motion='reduce', service_workers='block', has_touch=True)
    context.add_init_script("{ let seed = 7; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; }")
    page = context.new_page()
    page.on('pageerror', lambda error: check(f'{size} 화면 오류', False, str(error)))
    page.goto(URL + '/', wait_until='load')
    page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
    page.evaluate(SETUP, {'here': here, 'yard': None if yard is None else list(yard), 'long': long, 'wide': wide})
    enter(page, village)
    return context, page


def enter(page, village):
    page.reload(wait_until='load'); page.wait_for_timeout(800)
    page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
    page.locator(f'.yard-tile[data-yard-theme="{village}"]').click()
    page.wait_for_function("() => document.body.dataset.screen === 'yard' && YardScene.current()?.layout")
    page.wait_for_load_state('networkidle'); page.wait_for_timeout(2500)


def picker(page):
    page.locator('[data-yard-action=party]').click(); page.wait_for_selector('.yard-picker'); page.wait_for_timeout(400)


def ask(page, friend):
    picker(page)
    page.locator(f'[data-yard-pick="{friend}"]').click(); page.wait_for_timeout(450)


def choose(page, friend):
    ask(page, friend)
    page.locator('[data-yard-ask=swap]').click(); page.wait_for_selector('.yard-swap-list'); page.wait_for_timeout(450)


def shot(page, size, name, window=True):
    # 그림은 바깥 저장소에서 온다. 다 온 뒤에 찍고, 끝내 안 오면 멈춘다.
    page.wait_for_function("() => [...document.querySelectorAll('.modal img')].every(image => image.complete && image.naturalWidth > 1 && getComputedStyle(image).visibility === 'visible' && getComputedStyle(image).opacity > .9)", timeout=20000)
    page.wait_for_timeout(500)
    page.evaluate('() => document.activeElement?.blur()')
    page.screenshot(path=OUT / f'{size}-{name}.png')
    if not window: return
    fit = page.evaluate(FIT)
    check(f'{size} {name}', fit['scroll'] and fit['texts'] and fit['inside'] and fit['small'] >= 52, json.dumps(fit))


CLEAR = """() => { const box = e => e.getBoundingClientRect(), touch = (a, b) => b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const friend = [...document.querySelectorAll('.yard-pokemon.is-highlighted, .yard-pokemon.is-highlighted .yard-name')].map(box);
  const covers = [...document.querySelectorAll('.yard-line, .yard-arrow, .yard-screen > button, .yard-corner button')].filter(e => !e.hidden);
  return {friend: friend.length, covered: covers.filter(e => friend.some(a => touch(a, box(e)))).map(e => e.className)}; }"""


def clear(page, size, label):
    seen = page.evaluate(CLEAR)
    check(f'{size} {label}: 새 친구와 이름이 말풍선·화살표·버튼에 가리지 않는다', seen['friend'] == 2 and not seen['covered'], seen)


def flow(browser):
    size = '390x664'
    # 맵에 있는 친구 = 창의 친구
    for here in ([52], [1, 52], TEN):
        context, page = open_yard(browser, size, here)
        shown = page.evaluate(MAP)
        choose(page, 25)
        check(f'맵 = 창: {len(here)}마리', sorted(shown) == sorted(here) == sorted(page.evaluate(CARDS)), shown)
        context.close()
    # 저장소는 풀밭 목록이 없는 수첩을 빈 풀밭으로 읽는다. 목록 없이 열 마리가 보이는 규칙(yardIds)은 저장값을 뺀 기록을 흉내 내 본다.
    context, page = open_yard(browser, size, [52], 'meadow', None)
    ask(page, 25)
    check('안 고른 풀밭: 맵이 비어 데려오기', page.evaluate(MAP) == [] and page.locator('[data-yard-ask=bring]').count() == 1)
    page.evaluate("""() => { const { get } = Object.getOwnPropertyDescriptor(GameStorage, 'state'); const legacy = () => { const { yard, ...rest } = get.call(GameStorage); return rest; };
      Object.defineProperty(GameStorage, 'state', { get: legacy }); dispatchEvent(new CustomEvent('savechange')); }"""); page.wait_for_timeout(600)
    page.locator('[data-yard-ask=swap]').click(); page.wait_for_timeout(450)
    check('맵 = 창: 목록이 없는 풀밭', len(page.evaluate(MAP)) == 10 and sorted(page.evaluate(MAP)) == sorted(page.evaluate(CARDS)), page.evaluate(MAP))
    context.close()

    # 빠른 두 번 누르기는 다음 창까지 누르지 않는다
    context, page = open_yard(browser, size, [1, 52])
    start = page.evaluate(YARDS)
    picker(page)
    page.locator('[data-yard-pick="25"]').dblclick(); page.wait_for_timeout(450)
    check('친구 두 번 누르기: 묻는 창에 머문다', page.locator('.yard-ask-choices').count() == 1 and page.evaluate(YARDS) == start)
    page.locator('[data-yard-ask=swap]').dblclick(); page.wait_for_timeout(450)
    check('바꾸기 두 번 누르기: 친구 고르기에 머문다', page.locator('.yard-swap-list').count() == 1 and page.evaluate(YARDS) == start)
    page.locator('[data-yard-swap="52"]').dblclick(); page.wait_for_timeout(900)
    expected = [[], {'snow': [52, 39], 'forest': [1, 25], 'robot': [94]}]
    check('친구 카드 두 번 누르기: 한 번만 바뀐다', page.evaluate(YARDS) == expected and page.locator('.modal').count() == 0 and page.evaluate("() => document.body.dataset.screen") == 'yard', page.evaluate(YARDS))
    check('바꾼 뒤 맵에 바로 나온다', sorted(page.evaluate(MAP)) == [1, 25], page.evaluate(MAP))
    check('바꾸기는 이름 뒤 마릿수가 그대로다', page.locator('.yard-title').text_content() == '숲 마을 2마리', page.locator('.yard-title').text_content())
    check('바꾼 뒤 말풍선', '나옹은 눈의 마을로 갔어!' in page.locator('.yard-line').text_content(), page.locator('.yard-line').text_content())
    picker(page)
    check('고르기 창 표시', page.locator('[data-yard-pick="25"].active').count() == 1 and page.locator('[data-yard-pick="52"].elsewhere').count() == 1)
    enter(page, 'forest')
    check('새로고침 뒤에도 그대로', page.evaluate(YARDS) == expected and sorted(page.evaluate(MAP)) == [1, 25])
    enter(page, 'snow')
    check('상대 마을 맵', sorted(page.evaluate(MAP)) == [39, 52], page.evaluate(MAP))
    context.close()

    # 닫기는 보던 자리로, 가기는 그 마을로
    context, page = open_yard(browser, size, [1, 52])
    picker(page)
    page.locator('[data-yard-pick="39"]').scroll_into_view_if_needed()
    before = page.evaluate("() => document.querySelector('.yard-picker').scrollTop")
    for label, step in [('묻는 창', False), ('바꿀 친구 창', True)]:
        page.locator('[data-yard-pick="39"]').click(); page.wait_for_timeout(450)
        if step: page.locator('[data-yard-ask=swap]').click(); page.wait_for_timeout(450)
        page.locator('.yard-ask-modal .close-button').click(); page.wait_for_timeout(300)
        after = page.evaluate("() => document.querySelector('.yard-picker')?.scrollTop")
        check(f'{label} 닫기: 고르기 창의 보던 자리', before > 0 and after == before, (before, after))
    page.locator('[data-yard-pick="39"]').click(); page.wait_for_timeout(450)
    page.locator('[data-yard-ask=go]').click(); page.wait_for_timeout(1500)
    check('가기: 눈의 마을로', 39 in page.evaluate(MAP) and page.locator('.modal').count() == 0 and page.evaluate(YARDS)[1]['forest'] == [1, 52], page.evaluate(MAP))
    context.close()

    # 창을 연 사이 다른 기기 기록이 들어온 경우
    context, page = open_yard(browser, size, [1, 52])
    choose(page, 25)
    page.evaluate("() => GameStorage.update({yards: {...GameStorage.state.yards, forest: [1, 7]}}, true)"); page.wait_for_timeout(500)
    check('여기 친구가 바뀌면 창도 바뀐다', page.evaluate(CARDS) == [1, 7], page.evaluate(CARDS))
    page.evaluate("() => GameStorage.update({yards: {...GameStorage.state.yards, forest: []}}, true)"); page.wait_for_timeout(500)
    check('여기가 비면 데려오기로', page.locator('[data-yard-ask=bring]').count() == 1 and page.locator('[data-yard-ask=swap]').count() == 0)
    page.locator('[data-yard-ask=bring]').dblclick(); page.wait_for_timeout(700)
    check('데려오기 두 번 누르기: 한 번만', page.evaluate(YARDS)[1] == {'snow': [39], 'forest': [25], 'robot': [94]}, page.evaluate(YARDS))
    check('데려오기는 이름 뒤 마릿수가 바로 는다', page.locator('.yard-title').text_content() == '숲 마을 1마리', page.locator('.yard-title').text_content())
    ask(page, 39)
    page.evaluate("() => GameStorage.update({yards: {...GameStorage.state.yards, snow: [], forest: [25, 39]}}, true)"); page.wait_for_timeout(500)
    check('그 친구가 이미 여기로 왔으면 고르기 창으로', page.locator('.yard-picker').count() == 1 and page.locator('.yard-ask-modal').count() == 0)
    context.close()

    # 저장 실패·잠긴 마을·어디에도 없는 친구·꽉 찬 마당
    context, page = open_yard(browser, size, TEN)
    start = page.evaluate(YARDS)
    choose(page, 25)
    page.evaluate("() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('저장 용량 부족'); }; }")
    page.locator('[data-yard-swap="4"]').click(); page.wait_for_timeout(400)
    check('저장하지 못하면 그대로 두고 알린다', page.evaluate(YARDS) == start and page.locator('.yard-picker').count() == 1 and page.locator('#toast').text_content().strip() != '', page.locator('#toast').text_content())
    page.evaluate("() => { Storage.prototype.setItem = window.__set; }")
    page.locator('[data-yard-pick="94"]').click(); page.wait_for_timeout(450)
    check('잠긴 마을: 열쇠 안내만', page.locator('.yard-confirm-modal').count() == 1 and page.locator('[data-yard-ask]').count() == 0)
    page.locator('[data-yard-confirm=back]').click(); page.wait_for_timeout(300)
    page.locator('[data-yard-pick="70"]').click(force=True); page.wait_for_timeout(300)
    check('꽉 찬 마당: 어디에도 없는 친구는 전처럼 안 들어간다', page.evaluate(YARDS) == start and page.locator('[data-yard-ask]').count() == 0)
    page.locator('[data-yard-pick="4"]').click(); page.wait_for_timeout(200); page.locator('[data-yard-pick="70"]').click(); page.wait_for_timeout(300)
    check('자리가 나면 전처럼 바로 들어간다', page.evaluate(YARDS)[1]['forest'] == [i for i in TEN if i != 4] + [70])
    context.close()


def shots(browser, size):
    context, page = open_yard(browser, size, [1, 52])
    ask(page, 25); shot(page, size, '1-ask')
    page.locator('[data-yard-ask=swap]').click(); page.wait_for_timeout(450); shot(page, size, '2-two')
    page.locator('[data-yard-swap="52"]').click(); page.wait_for_timeout(700); shot(page, size, '4-after', False); clear(page, size, '바꾼 뒤')
    ask(page, 94); shot(page, size, '6-locked'); context.close()
    for name, here, wide in [('3-ten', TEN, False), ('3-fourteen', FOURTEEN, True)]:
        context, page = open_yard(browser, size, here, wide=wide)
        shown = page.evaluate(MAP)
        choose(page, 25); shot(page, size, name)
        check(f'{size} {name} 맵 = 창', sorted(shown) == sorted(here) == sorted(page.evaluate(CARDS)), len(shown)); context.close()
    context, page = open_yard(browser, size, []); ask(page, 25); shot(page, size, '5-bring')
    page.locator('[data-yard-ask=bring]').click(); page.wait_for_timeout(700); shot(page, size, '5-brought', False); clear(page, size, '데려온 뒤'); context.close()
    context, page = open_yard(browser, size, [52], yard=[1]); ask(page, 1); shot(page, size, '9-meadow'); context.close()
    context, page = open_yard(browser, size, [160, 464], long=True); ask(page, 214); shot(page, size, '7-long')
    page.locator('[data-yard-ask=swap]').click(); page.wait_for_timeout(450)
    page.locator('[data-yard-swap="160"]').click(); page.wait_for_timeout(700); shot(page, size, '8-long-after', False); clear(page, size, '긴 이름 바꾼 뒤'); context.close()


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    wanted = sys.argv[3:] or ['flow', *SIZES]
    if 'flow' in wanted: flow(browser)
    for size in SIZES:
        if size in wanted: shots(browser, size)
    browser.close()
print('어긋남', len(failed), failed)
sys.exit(bool(failed))
