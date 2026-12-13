"""localhost 에서 시험 수첩을 만들고 도감·같이 다닐 친구 고르기 창의 이름 찾기를 WebKit 으로 확인한다.

쓰는 법: PORT=54170 npm start 뒤에  python3 .test/name-search/browser.py http://127.0.0.1:54170/ [그림 폴더] [--before]
--before: 이름 찾기가 없는 이전 버전에서 같은 수첩·같은 화면만 찍는다(전후 비교의 왼쪽).
화면 키보드는 WebKit 에 없어 visualViewport 높이를 바꿔 흉내 낸다(실기기 키보드 확인을 대신하지 않는다).
"""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

ARGS = [arg for arg in sys.argv[1:] if not arg.startswith('--')]
URL = ARGS[0] if ARGS else 'http://127.0.0.1:4173/'
assert urlsplit(URL).hostname in ('localhost', '127.0.0.1'), '시험 수첩은 localhost 에서만 만든다'
OUT = Path(ARGS[1]) if len(ARGS) > 1 else None
BEFORE = '--before' in sys.argv
NAME, PIN = '시험 수첩', '2468'
# 아이패드 미니 5 가로, 아이폰 세로. 키보드 높이는 실기기에서 잰 값이 아니라 흉내용으로 잡은 값이다.
SIZES = {'pad': (1024, 768, 2, 400), 'phone': (390, 844, 3, 336)}
# --all: 나머지 기준 화면(아이패드 미니 세로, 아이폰 가로)도 본다.
if '--all' in sys.argv:
    SIZES.update({'pad-portrait': (768, 1024, 2, 320), 'phone-landscape': (844, 390, 3, 210)})
RESULTS = []

# 1세대는 전설(144·145·146·150·151)만 빼고 모두, 2세대는 앞쪽 30마리(피츄 172 포함). 뮤츠(150)는 못 만난 포켓몬.
CAUGHT = [n for n in range(1, 152) if n not in (144, 145, 146, 150, 151)] + list(range(152, 182))
SETUP = """async ({name, pin, caught}) => {
  await GameStorage.authenticate('register', name, pin);
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught, companions: [25, 4], companion: 25, yard: [25], seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: {sound: false, ...GameRules.ageSettings(7)}}, true);
}"""
SEARCH = '[data-name-search]'
# 둘째 수첩(1.13.0 여러 수첩): 이상해씨와 피츄만 잡았다. 첫 수첩의 피카츄·피죤은 여기서 찾아지면 안 된다.
SECOND = '둘째 수첩'
SECOND_SEED = """() => {
  GameStorage.update({caught: [1, 172], companions: [172], companion: 172, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: {sound: false, ...GameRules.ageSettings(7)}}, true);
  localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
  localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
}"""


def open_dex(browser, kind):
    width, height, scale, _ = SIZES[kind]
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=scale, has_touch=True, service_workers='block')
    page = context.new_page()
    page.goto(URL, wait_until='domcontentloaded')
    page.wait_for_function("window.GameStorage && document.body.dataset.screen === 'locked'")
    page.evaluate(SETUP, {'name': NAME, 'pin': PIN, 'caught': CAUGHT})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()
    page.locator('.title-menu [data-action="dex"]').click()
    page.locator('.dex-book').wait_for()
    page.wait_for_timeout(1600)
    return page


def to_book(page):
    page.evaluate("document.querySelector('.dex-book').scrollIntoView()")
    page.wait_for_timeout(500)


def settle(page, label=''):
    """보이는 그림이 다 뜰 때까지 기다린다(같은 상태의 전후를 찍으려고)."""
    try:
        page.wait_for_function("""() => Array.from(document.querySelectorAll('.dex-grid img, .party-picker img, .dex-friends img, #dex-preview')).filter(img => {
          const box = img.getBoundingClientRect();
          return box.width && box.bottom > 0 && box.top < innerHeight && !img.closest('[hidden]');
        }).every(img => img.complete)""", timeout=20000)
    except PlaywrightTimeout:
        # 키보드 흉내로 목록이 몇 px 만 남은 화면(아이폰 가로)은 걸친 그림을 브라우저가 받지 않는다(loading=lazy). 기다리지 않고 찍는다.
        pass
    page.wait_for_timeout(700)


def shot(page, kind, label):
    if not OUT:
        return
    settle(page, f'{kind} {label}')
    page.screenshot(path=str(OUT / f"{'before' if BEFORE else 'after'}-{kind}-{label}.png"))


def check(label, kind, passed, detail=''):
    RESULTS.append({'확인': label, '기기': kind, '결과': '통과' if passed else '실패', **({'내용': detail} if detail else {})})


def names(page, selector):
    return page.evaluate("selector => Array.from(document.querySelectorAll(selector)).filter(node => !node.hidden).map(node => node.querySelector('strong, span:last-child').textContent)", selector)


def keyboard(page, kind, up):
    """화면 키보드가 올라온 것처럼 보이는 영역 높이를 줄인다. 그림에는 키보드 자리를 회색으로 덮어 표시한다."""
    height = SIZES[kind][1] - (SIZES[kind][3] if up else 0)
    page.evaluate("""({height, up}) => {
      Object.defineProperty(visualViewport, 'height', {configurable: true, get: () => height});
      visualViewport.dispatchEvent(new Event('resize'));
      document.querySelector('#test-keyboard')?.remove();
      if (!up) return;
      const cover = document.createElement('div');
      cover.id = 'test-keyboard';
      cover.textContent = '화면 키보드 자리(흉내)';
      cover.style.cssText = `position:fixed;z-index:9999;left:0;right:0;top:${height}px;bottom:0;display:grid;place-items:center;background:#cfd3da;color:#4b3a5a;font:700 18px sans-serif;pointer-events:none`;
      document.body.append(cover);
    }""", {'height': height, 'up': up})
    page.wait_for_timeout(300)
    return height


def dex(page, kind):
    width, height, _, _ = SIZES[kind]
    to_book(page)
    shot(page, kind, 'dex-1-before-search')
    if BEFORE:
        return
    field = page.locator('.dex-tools ' + SEARCH)
    check('도감에 이름 찾기 칸이 있다', kind, field.count() == 1)
    box = page.evaluate("() => { const b = document.querySelector('.dex-tools [data-name-search]').getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom, b.height]; }")
    check('찾기 칸이 화면 안에 있고 누르는 높이 52px 이상', kind, box[0] >= 0 and box[1] <= width and box[2] >= 0 and box[3] <= height and box[4] >= 52, str(box))
    check('가로로 넘치지 않는다', kind, page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    row = page.evaluate("() => [document.querySelector('.dex-grid .dex-entry').getBoundingClientRect().bottom, document.querySelector('.dex-grid').getBoundingClientRect().bottom]")
    check('찾기 칸을 넣어도 목록 첫 줄이 이름까지 보인다', kind, row[0] <= row[1], str(row))

    # 한글 자판으로 「피카츄」를 치는 도중의 모양마다 피카츄가 계속 보이고, 찾기 칸은 같은 칸 그대로다.
    page.evaluate("window.__searchField = document.querySelector('.dex-tools [data-name-search]')")
    field.focus()
    kept = []
    for typing in ['ㅍ', '피', '핔', '피카', '피캋', '피카츄']:
        field.fill(typing)
        kept.append('피카츄' in names(page, '.dex-grid .dex-entry'))
    check('치는 도중(ㅍ·피·핔·피카·피캋·피카츄) 피카츄가 계속 보인다', kind, all(kept), str(kept))
    check('치는 동안 찾기 칸이 새로 만들어지지 않고 초점이 남는다', kind, page.evaluate("document.activeElement === window.__searchField && window.__searchField.isConnected"))

    field.fill('피')
    found = names(page, '.dex-grid .dex-entry')
    check('세대를 가리지 않고 찾는다(1세대 피카츄·2세대 피츄)', kind, '피카츄' in found and '피츄' in found, str(found))
    check('찾는 동안 「친구들만」·모은 수·고른 세대 표시가 없다', kind, page.evaluate("getComputedStyle(document.querySelector('.dex-check')).display === 'none' && getComputedStyle(document.querySelector('.dex-progress')).display === 'none' && !document.querySelector('.dex-tabs .active')"))
    shot(page, kind, 'dex-2-searching')

    field.fill('ㅍㅋㅊ')
    check('첫소리로 찾는다(ㅍㅋㅊ)', kind, names(page, '.dex-grid .dex-entry') == ['피카츄'])

    # 못 만난 포켓몬(뮤츠)은 이름으로 찾아도 나오지 않고, 화면 어디에도 이름이 없다.
    field.fill('뮤츠')
    leak = page.evaluate("() => ({entries: document.querySelectorAll('.dex-grid .dex-entry').length, line: document.querySelector('.dex-grid .name-search-empty')?.textContent, html: document.querySelector('.dex-page--left').innerHTML.replace(/value=\"[^\"]*\"/, '').includes('뮤츠')})")
    check('못 만난 포켓몬 이름은 찾기에 걸리지 않고 한 줄만 보인다', kind, leak['entries'] == 0 and leak['line'] == '그런 친구는 아직 없어' and not leak['html'], json.dumps(leak, ensure_ascii=False))
    shot(page, kind, 'dex-3-no-result')

    # 화면 키보드: 수첩이 키보드 위에서 끝나고 찾기 칸과 결과가 그 위에 있다.
    field.fill('피')
    visible = keyboard(page, kind, True)
    fit = page.evaluate("""() => { const box = selector => document.querySelector(selector).getBoundingClientRect();
      const first = document.querySelector('.dex-grid .dex-entry').getBoundingClientRect();
      return {book: box('.dex-book').bottom, field: box('.dex-tools [data-name-search]').bottom, fieldTop: box('.dex-tools [data-name-search]').top, grid: box('.dex-grid').bottom, gridTop: box('.dex-grid').top, firstBottom: first.bottom}; }""")
    check('키보드가 올라와도 수첩·목록이 키보드 위에서 끝나고 찾기 칸이 보인다', kind, fit['book'] <= visible and fit['grid'] <= visible and fit['fieldTop'] >= 0 and fit['field'] <= visible, f"보이는 높이 {visible} " + json.dumps(fit))
    # 아이폰 가로는 키보드 위에 약 180px 만 남아 결과 한 줄이 들어가지 않는다(알려진 한계). 수첩이 키보드 위에서 끝나는지만 본다.
    if kind != 'phone-landscape':
        check('키보드가 올라와도 첫 줄 결과가 다 보인다', kind, fit['firstBottom'] <= fit['grid'], json.dumps(fit))
    shot(page, kind, 'dex-4-keyboard')
    keyboard(page, kind, False)

    # 결과를 누르면 상세가 뜨고, 세대 탭을 누르면 찾기를 그만둔다.
    field.fill('피카츄')
    page.locator('.dex-grid .dex-entry').first.click()
    check('결과를 누르면 그 친구 상세가 보인다', kind, page.locator('.dex-plate h3').inner_text().endswith('피카츄'))
    if page.locator('[data-dex-page]').is_visible():
        page.locator('[data-dex-page]').click()
    page.locator('.dex-tabs [data-gen="2"]').click()
    page.wait_for_timeout(300)
    state = page.evaluate("() => ({value: document.querySelector('.dex-tools [data-name-search]').value, active: document.querySelector('.dex-tabs .active')?.dataset.gen, check: getComputedStyle(document.querySelector('.dex-check')).display})")
    check('세대 탭을 누르면 찾는 말이 지워지고 그 세대 목록으로 돌아온다', kind, state['value'] == '' and state['active'] == '2' and state['check'] != 'none', json.dumps(state))
    page.locator('.dex-tabs [data-gen="1"]').click()
    page.wait_for_timeout(300)


def picker(page, kind):
    width, height, _, _ = SIZES[kind]
    page.evaluate("document.querySelector('.dex-friends').scrollIntoView()")
    page.wait_for_timeout(500)
    page.locator('[data-party-slot="1"]').click()
    page.locator('.party-picker').wait_for()
    page.wait_for_timeout(900)
    shot(page, kind, 'picker-1-before-search')
    if BEFORE:
        return
    field = page.locator('.modal ' + SEARCH)
    check('고르기 창에 이름 찾기 칸이 있고 창을 열 때 초점은 닫기 버튼', kind, field.count() == 1 and page.evaluate("document.activeElement.matches('[data-action=close-modal]')"))
    same = page.evaluate("""() => { const style = node => { const s = getComputedStyle(node); return [s.height, s.borderRadius, s.borderWidth, s.backgroundColor, s.fontSize, s.fontWeight, s.paddingLeft].join(); };
      return style(document.querySelector('.modal [data-name-search]')) === style(document.querySelector('.dex-tools [data-name-search]')); }""")
    check('도감 칸과 같은 모양(높이·모서리·테두리·바탕·글씨)', kind, same)
    field.focus()
    kept = []
    for typing in ['ㅍ', '피', '핔', '피카', '피캋', '피카츄']:
        field.fill(typing)
        kept.append('피카츄' in names(page, '.party-choice'))
    check('치는 도중 피카츄가 계속 보인다', kind, all(kept), str(kept))
    field.fill('피')
    found = names(page, '.party-choice')
    check('이름 일부로 찾는다', kind, '피카츄' in found and '피츄' in found and '파이리' not in found, str(found))
    place = page.evaluate("() => { const b = document.querySelector('.modal [data-name-search]').getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom]; }")
    check('찾기 칸이 화면 안에 있다', kind, place[0] >= 0 and place[1] <= width and place[2] >= 0 and place[3] <= height, str(place))
    shot(page, kind, 'picker-2-searching')

    field.fill('뮤츠')
    empty = page.evaluate("() => ({shown: Array.from(document.querySelectorAll('.party-choice')).filter(node => !node.hidden).length, line: document.querySelector('.modal .name-search-empty:not([hidden])')?.textContent})")
    check('맞는 친구가 없으면 한 줄만 보인다', kind, empty == {'shown': 0, 'line': '그런 친구는 아직 없어'}, json.dumps(empty, ensure_ascii=False))
    shot(page, kind, 'picker-3-no-result')

    field.fill('피')
    visible = keyboard(page, kind, True)
    fit = page.evaluate("""() => { const box = selector => document.querySelector(selector).getBoundingClientRect();
      const first = Array.from(document.querySelectorAll('.party-choice')).find(node => !node.hidden).getBoundingClientRect();
      return {modal: box('.modal').bottom, fieldTop: box('.modal [data-name-search]').top, field: box('.modal [data-name-search]').bottom, firstBottom: first.bottom}; }""")
    check('키보드가 올라와도 창이 키보드 위에서 끝나고 찾기 칸이 보인다', kind, fit['modal'] <= visible and fit['fieldTop'] >= 0 and fit['field'] <= visible, f"보이는 높이 {visible} " + json.dumps(fit))
    if kind != 'phone-landscape':
        check('키보드가 올라와도 고르기 창 첫 줄 결과가 다 보인다', kind, fit['firstBottom'] <= visible, json.dumps(fit))
    shot(page, kind, 'picker-4-keyboard')
    keyboard(page, kind, False)

    field.fill('피츄')
    page.locator('.party-choice:not([hidden])').first.click()
    page.wait_for_timeout(500)
    check('찾은 친구를 누르면 그 칸의 친구가 바뀐다', kind, page.evaluate("GameStorage.state.companions.join()") == '25,172' and page.locator('.party-picker').count() == 0, page.evaluate("GameStorage.state.companions.join()"))
    page.locator('[data-party-slot="1"]').click()
    page.locator('.party-picker').wait_for()
    check('창을 다시 열면 찾는 말이 비어 있고 모두 보인다', kind, page.locator('.modal ' + SEARCH).input_value() == '' and len(names(page, '.party-choice')) == page.evaluate('GameStorage.state.caught.length'))
    page.locator('[data-action=close-modal]').click()


def remote(page, kind):
    """그림을 다 찍은 뒤에 본다(다른 기기 기록이 들어오면 모은 수가 바뀐다)."""
    to_book(page)
    field = page.locator('.dex-tools ' + SEARCH)
    field.focus()
    # 이름을 치는 중에 다른 기기에서 잡은 포켓몬(프리져 144)이 들어와도 찾기 칸은 그대로고, 결과에는 바로 나온다. 칸에서 손을 떼면 나머지(모은 수)도 맞는다.
    field.fill('프리')
    page.evaluate("window.__searchField = document.querySelector('.dex-tools [data-name-search]')")
    page.evaluate("() => { const remote = JSON.parse(JSON.stringify(GameStorage.state)); remote.caught = [...remote.caught, 144].sort((a, b) => a - b); remote.updatedAt = Date.now(); GameStorage.applyRemote(remote); }")
    check('치는 중에 다른 기기 기록이 들어와도 찾기 칸·초점이 그대로고 결과에 바로 나온다', kind, page.evaluate("document.activeElement === window.__searchField && window.__searchField.value === '프리'") and names(page, '.dex-grid .dex-entry') == ['프리져'], str(names(page, '.dex-grid .dex-entry')))
    field.press('Enter')
    check('키보드의 검색(Enter)을 누르면 칸에서 초점이 빠진다(키보드 닫힘)', kind, page.evaluate("!document.activeElement.matches('[data-name-search]')"))
    page.wait_for_timeout(600)
    field = page.locator('.dex-tools ' + SEARCH)
    field.fill('')
    check('칸에서 손을 뗀 뒤 모은 수도 맞는다(146 → 147)', kind, page.locator('.dex-progress b').inner_text() == '147' and field.input_value() == '')


def lock(page):
    page.evaluate('GameStorage.logout()')
    page.locator('.title-scene.is-locked:not([data-waiting=true]) .title-menu [data-action=dex]').wait_for()
    page.wait_for_function("() => document.body.dataset.screen === 'locked'")


def pin_and_limit(page):
    for digit in PIN:
        page.locator(f'[data-pin-key="{digit}"]').click()
    page.locator('#auth-form [type=submit]').click()
    page.locator('.modal--play-limit [data-play-mode=none]').click()


def open_dex_from_locked(page, name):
    """잠긴 처음 화면의 「도감」 → 「누구 수첩을 열까요?」 → 이름 → 비밀번호 → 놀이 한도 → 곧바로 도감."""
    page.locator('.title-menu [data-action=dex]').click()
    page.locator('.modal--notebooks [data-action=notebook-open]', has_text=name).click()
    pin_and_limit(page)
    page.locator('.dex-book').wait_for()
    page.wait_for_timeout(900)
    to_book(page)


def notebooks(page, kind):
    """잠금은 「모험 시작」·「도감」을 누를 때(1.13.0): 찾는 말을 남긴 채 잠그고, 수첩을 바꿔 열어도 그 수첩의 친구만 찾는다."""
    to_book(page)
    page.locator('.dex-tools ' + SEARCH).fill('피')
    lock(page)
    check('찾는 중에 잠겨도 잠긴 처음 화면에는 찾기 칸·찾는 말이 없다', kind, page.locator(SEARCH).count() == 0 and page.locator('.dex-screen').count() == 0)
    page.locator('.title-menu [data-action=dex]').click()
    page.locator('.modal--notebooks [data-action=notebook-new]').click()
    page.locator('#auth-name').fill(SECOND)
    pin_and_limit(page)
    page.wait_for_function("() => document.body.dataset.screen === 'tutorial'")
    page.evaluate(SECOND_SEED)
    lock(page)

    open_dex_from_locked(page, SECOND)
    field = page.locator('.dex-tools ' + SEARCH)
    check('둘째 수첩을 「도감」으로 열면 곧바로 도감이고 찾기 칸은 비어 있다', kind, page.evaluate("document.body.dataset.screen") == 'dex' and field.input_value() == '' and page.locator('.dex-screen.is-searching').count() == 0)
    field.fill('피')
    check('둘째 수첩에서는 그 수첩이 잡은 친구만 찾는다(「피」 → 피츄)', kind, names(page, '.dex-grid .dex-entry') == ['피츄'], str(names(page, '.dex-grid .dex-entry')))
    field.fill('피카')
    check('첫 수첩만 잡은 친구는 둘째 수첩에서 찾아지지 않는다(「피카」 → 없음 한 줄)', kind, names(page, '.dex-grid .dex-entry') == [] and page.locator('.dex-grid .name-search-empty').inner_text() == '그런 친구는 아직 없어')
    field.fill('')
    page.locator('[data-party-slot="0"]').click()
    page.locator('.party-picker').wait_for()
    check('둘째 수첩의 고르기 창도 그 수첩 친구만 보인다', kind, sorted(names(page, '.party-choice')) == ['이상해씨', '피츄'], str(names(page, '.party-choice')))
    page.locator('.modal [data-action=close-modal]').click()

    lock(page)
    open_dex_from_locked(page, NAME)
    field = page.locator('.dex-tools ' + SEARCH)
    empty = field.input_value() == ''
    field.fill('피카')
    check('첫 수첩을 다시 열면 찾기 칸은 비어 있고 그 수첩 친구를 찾는다(「피카」 → 피카츄)', kind, empty and names(page, '.dex-grid .dex-entry') == ['피카츄'], str(names(page, '.dex-grid .dex-entry')))
    keys = page.evaluate("Object.keys(localStorage).filter(key => /search|query/i.test(key) || ['피', '피카'].includes(localStorage.getItem(key)))")
    check('찾는 말은 어느 저장 칸에도 남지 않는다', kind, keys == [], str(keys))


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    if OUT:
        OUT.mkdir(parents=True, exist_ok=True)
    for kind in SIZES:
        page = open_dex(browser, kind)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        dex(page, kind)
        picker(page, kind)
        if not BEFORE:
            remote(page, kind)
            notebooks(page, kind)
        check('스크립트 오류 없음', kind, not errors, '; '.join(errors)[:200])
        page.context.close()
    browser.close()

print(json.dumps(RESULTS, ensure_ascii=False, indent=1))
sys.exit(1 if any(result['결과'] == '실패' for result in RESULTS) else 0)
