"""여러 수첩(1.13.0)·수첩 지우기·「모험 시작」 뒤 잠금·겹침 2건을 WebKit 으로 확인하고 전후 비교 이미지를 만든다.

사용: python3 .test/multi-notebook/browser.py <1.12.2 주소> <고친 코드 주소> [--out docs/qa/multi-notebook] [--no-old-check]
시험 별명과 가짜 기록만 쓴다. 고친 코드 주소가 localhost 가 아니면(미리보기) 기기 묶음은 그 배포의 시험용 저장소를 쓴다.
운영 주소에서는 돌리지 않는다.
"""
import argparse
import io
import json
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

SIZES = ((1024, 768), (390, 844))
PIN = '2468'
NAMES = ('별이', '서아', '하준', '지호')
SAVE = 'poke-adventure:device-save:v1'
LINK = 'poke-adventure:sync-link:v1'
PRODUCTION = 'pokemon-quiz-bay.vercel.app'
MAX_SHEET_WIDTH = 5200
RESULTS = []

SEED = """caught => {
  GameStorage.update({ caught, companions: [25], companion: 25, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: { ...GameRules.ageSettings(6), sound: false } }, true);
  localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
  localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
}"""
# 보이는 요소끼리 겹치는 쌍과 화면 밖으로 나간 요소, 스크롤이 생긴 칸.
LAYOUT = """({ items, scrollers }) => {
  const boxes = [];
  for (const selector of items) for (const element of document.querySelectorAll(selector)) {
    const box = element.getBoundingClientRect();
    if (box.width && box.height && getComputedStyle(element).visibility !== 'hidden') boxes.push({ selector, l: box.left, t: box.top, r: box.right, b: box.bottom });
  }
  const overlaps = [];
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    const x = Math.min(boxes[a].r, boxes[b].r) - Math.max(boxes[a].l, boxes[b].l), y = Math.min(boxes[a].b, boxes[b].b) - Math.max(boxes[a].t, boxes[b].t);
    if (x > 0.5 && y > 0.5) overlaps.push([boxes[a].selector, boxes[b].selector, Math.round(x), Math.round(y)]);
  }
  const outside = boxes.filter(box => box.l < -0.5 || box.t < -0.5 || box.r > innerWidth + 0.5 || box.b > innerHeight + 0.5).map(box => box.selector);
  const scrolls = scrollers.filter(selector => { const element = document.querySelector(selector); return element && element.scrollHeight > element.clientHeight + 1; });
  return { overlaps, outside, scrolls, page: document.documentElement.scrollHeight > innerHeight + 1, font: getComputedStyle(document.body).fontFamily };
}"""


def check(size, name, ok, detail=''):
    RESULTS.append({'size': f'{size[0]}x{size[1]}', 'check': name, 'ok': bool(ok), 'detail': detail})
    print(('ok  ' if ok else 'FAIL'), f'{size[0]}x{size[1]}', name, detail if not ok else '')


def layout(page, size, name, items, scrollers=('.modal',)):
    found = page.evaluate(LAYOUT, {'items': list(items), 'scrollers': list(scrollers)})
    clean = not found['overlaps'] and not found['outside'] and not found['scrolls'] and not found['page']
    check(size, name + ': 겹침·화면 밖·스크롤 없음', clean, json.dumps(found, ensure_ascii=False))
    check(size, name + ': 글꼴 Adventure Round', 'Adventure Round' in found['font'], found['font'])


def shot(page):
    return Image.open(io.BytesIO(page.screenshot())).convert('RGB')


def context(browser, size, clock=False):
    made = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, locale='ko-KR', reduced_motion='reduce', service_workers='block')
    page = made.new_page()
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    if clock:
        page.clock.install()
    return made, page


def digits(page, pin=PIN):
    for digit in pin:
        page.locator(f'[data-pin-key="{digit}"]').click()


def locked(page):
    page.locator('.title-scene.is-locked:not([data-waiting=true]) .title-menu [data-action=start]').wait_for()
    page.wait_for_function("() => document.body.dataset.screen === 'locked'")


def press_start(page):
    page.locator('.title-menu [data-action=start]').click()


def choose_limit(page, mode='none'):
    page.locator(f'.modal--play-limit [data-play-mode={mode}]').click()


def make(page, name, caught):
    """잠긴 처음 화면에서 새 수첩을 만든다. 튜토리얼 첫 카드에 내리는지 돌려준다."""
    press_start(page)
    if page.evaluate('GameStorage.hasAccount'):
        page.locator('.modal--notebooks [data-action=notebook-new]').click()
    page.locator('#auth-name').fill(name)
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.wait_for_function("() => document.body.dataset.screen === 'tutorial'")
    first = page.locator('.tutorial-screen[data-step="1"]').count() == 1
    page.evaluate(SEED, caught)
    return first


def logout(page):
    page.evaluate('GameStorage.logout()')
    locked(page)


def open_notebook(page, name, mode='none', pin=PIN):
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    page.locator('.modal--notebooks [data-action=notebook-open]', has_text=name).click()
    digits(page, pin)
    page.locator('#auth-form [type=submit]').click()
    page.locator('.modal--play-limit').wait_for()
    choose_limit(page, mode)
    page.wait_for_function('() => Boolean(GameStorage.user)')


def home(page):
    page.wait_for_function("() => ['regions', 'title'].includes(document.body.dataset.screen)")
    if page.locator('body').get_attribute('data-screen') != 'title':
        page.locator('#home-button').click()
    page.locator('.title-scene:not(.is-locked) .title-menu').wait_for()
    page.wait_for_timeout(700)


def open_settings_notebook(page):
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    page.locator('.modal--settings details[data-group=notebook] summary').click()
    page.locator('[data-action=notebook-remove-open]').wait_for()


def storage_dump(page, prefix='poke-adventure:'):
    return page.evaluate("prefix => Object.fromEntries(Object.keys(localStorage).filter(key => key.startsWith(prefix)).map(key => [key, localStorage.getItem(key)]))", prefix)


def old_signup(page, name, caught):
    """1.12.2 화면으로 수첩을 만든다(잠금 카드 → 이름·비밀번호)."""
    page.locator('[data-action=account]').click()
    page.locator('#auth-name').fill(name)
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.wait_for_function("() => document.body.dataset.screen === 'tutorial'")
    page.evaluate(SEED, caught)


def notebooks_flow(browser, new, size, shots):
    made, page = context(browser, size)
    page.goto(new, wait_until='domcontentloaded')
    locked(page)
    page.wait_for_timeout(900)
    check(size, '수첩 0개: 앱을 열면 잠금 카드가 아니라 처음 화면', page.locator('.parent-lock').count() == 0 and page.locator('.title-trainer, .stamp-card').count() == 0)
    layout(page, size, '잠긴 처음 화면', ('.title-menu .menu-card', '.title-links .button'), ())
    shots['locked-0'] = shot(page)
    press_start(page)
    page.locator('#auth-name').wait_for()
    check(size, '수첩 0개: 「모험 시작」은 바로 새 수첩 만들기', page.locator('.modal--notebooks').count() == 0 and '내 수첩 만들기' in page.locator('#auth-form [type=submit]').text_content())
    shots['start-0'] = shot(page)
    page.locator('.modal [data-action=close-modal]').click()
    # 0 → 1 → 4개. 새 수첩은 모두 튜토리얼 첫 카드부터.
    for index, name in enumerate(NAMES):
        if index:
            press_start(page)
            page.locator('.modal--notebooks').wait_for()
            page.wait_for_timeout(300)
            count = page.locator('.modal--notebooks [data-action=notebook-open]').count()
            check(size, f'수첩 {index}개: 이름 버튼 {index}개와 「+ 새 수첩 만들기」', count == index and page.locator('.modal--notebooks [data-action=notebook-new]').count() == 1)
            layout(page, size, f'고르기 창(수첩 {index}개)', ('.modal--notebooks .button', '.modal--notebooks .close-button'))
            if index == 3:
                shots['chooser-3'] = shot(page)
            page.locator('.modal [data-action=close-modal]').click()
        first = make(page, name, [25, 1 + index])
        check(size, f'{name}: 새 수첩은 튜토리얼 첫 카드부터', first)
        logout(page)
    keys = sorted(storage_dump(page, SAVE))
    check(size, '첫 수첩은 옛 칸, 나머지 셋은 새 칸', keys[0] == SAVE and len(keys) == 4 and all(len(key) == len(SAVE) + 17 for key in keys[1:]), str(keys))
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    page.wait_for_timeout(300)
    check(size, '수첩 4개: 「+ 새 수첩 만들기」 감춤', page.locator('.modal--notebooks [data-action=notebook-open]').count() == 4 and page.locator('[data-action=notebook-new]').count() == 0)
    layout(page, size, '고르기 창(수첩 4개)', ('.modal--notebooks .button', '.modal--notebooks .close-button'))
    shots['chooser-4'] = shot(page)
    # 이름을 고르고 비밀번호로 열기.
    page.locator('.modal--notebooks [data-action=notebook-open]', has_text='서아').click()
    page.wait_for_timeout(300)
    check(size, '비밀번호 창: 제목 「서아의 모험 수첩」, 이름 칸 없음', page.locator('#modal-title').text_content() == '서아의 모험 수첩' and page.locator('#auth-name').count() == 0)
    layout(page, size, '비밀번호 창', ('.pin-pad button', '#auth-form [type=submit]', '.modal .close-button', '.pin-field'))
    digits(page, '1111')
    page.locator('#auth-form [type=submit]').click()
    page.wait_for_function("() => document.querySelector('#auth-error')?.textContent")
    check(size, '틀린 비밀번호: 「비밀번호가 맞지 않아요.」', page.locator('#auth-error').text_content() == '비밀번호가 맞지 않아요.')
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.wait_for_function("() => document.body.dataset.screen === 'regions'")
    check(size, '「모험 시작」으로 연 수첩은 곧바로 지역 고르기로', True)
    # 다른 수첩 기록이 섞이지 않는다.
    page.evaluate("GameStorage.update({ caught: [...GameStorage.state.caught, 7, 4] })")
    page.evaluate("localStorage.setItem('pokemon-adventure:recent-questions:' + GameStorage.user.name, JSON.stringify(['seoa']))")
    logout(page)
    open_notebook(page, '별이')
    caught = page.evaluate('GameStorage.state.caught')
    check(size, '기록이 섞이지 않음: 별이는 자기 포켓몬만', caught == [1, 25], str(caught))
    check(size, '기록이 섞이지 않음: 최근 낸 문제 칸도 이름별', page.evaluate("localStorage.getItem('pokemon-adventure:recent-questions:별이')") is None)
    logout(page)
    open_notebook(page, '서아')
    caught = page.evaluate('GameStorage.state.caught')
    check(size, '기록이 섞이지 않음: 서아는 자기 포켓몬만', caught == [2, 4, 7, 25], str(caught))
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-scene:not(.is-locked) .title-trainer').wait_for()
    check(size, '둘째 수첩을 연 채 다시 불러오면 같은 수첩으로 이어 열림', page.evaluate('GameStorage.user?.name') == '서아' and page.evaluate('GameStorage.state.caught') == [2, 4, 7, 25])
    # 수첩 지우기: 둘째 뒤 수첩(새 칸) 지호.
    logout(page)
    open_notebook(page, '지호')
    home(page)
    open_settings_notebook(page)
    page.wait_for_timeout(300)
    shots['settings'] = shot(page)
    page.locator('[data-action=notebook-remove-open]').click()
    page.locator('#remove-form').wait_for()
    page.wait_for_timeout(300)
    layout(page, size, '수첩 지우기 창', ('#remove-form .button', '#remove-form .pin-field'))
    shots['remove-1'] = shot(page)
    page.locator('#remove-form [name=pin]').fill('0000')
    page.locator('#remove-form [type=submit]').click()
    page.wait_for_function("() => document.querySelector('#remove-error')?.textContent")
    check(size, '수첩 지우기: 틀린 비밀번호는 지우지 않음', page.locator('#remove-error').text_content() == '비밀번호가 맞지 않아요.' and len(storage_dump(page, SAVE)) == 4)
    page.locator('#remove-form [name=pin]').fill(PIN)
    page.locator('#remove-form [type=submit]').click()
    page.locator('[data-confirm-ok]').wait_for()
    page.wait_for_timeout(300)
    check(size, '수첩 지우기: 비밀번호 뒤 한 번 더 묻고 아직 지우지 않음', page.locator('#modal-title').text_content() == '정말 지울까요?' and len(storage_dump(page, SAVE)) == 4)
    layout(page, size, '한 번 더 확인 창', ('.confirm-body .button',))
    shots['remove-2'] = shot(page)
    page.locator('.confirm-body [data-action=close-modal]').click()
    check(size, '수첩 지우기: 「그만두기」는 지우지 않음', len(storage_dump(page, SAVE)) == 4 and page.evaluate('GameStorage.user?.name') == '지호')
    open_settings_notebook(page)
    page.locator('[data-action=notebook-remove-open]').click()
    page.locator('#remove-form [name=pin]').fill(PIN)
    page.locator('#remove-form [type=submit]').click()
    page.locator('[data-confirm-ok]').click()
    locked(page)
    page.wait_for_timeout(400)
    left = storage_dump(page, 'po')
    check(size, '둘째 뒤 수첩을 지우면 처음 화면으로, 그 수첩 칸만 사라짐', sorted(key for key in left if key.startswith(SAVE)) == keys[:3] and not any('지호' in key for key in left) and page.locator('#toast').text_content() == '수첩을 지웠어요.', str(sorted(left)))
    shots['removed'] = shot(page)
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    check(size, '지운 뒤: 이름 버튼 3개, 「+ 새 수첩 만들기」 다시 보임', page.locator('.modal--notebooks [data-action=notebook-open]').count() == 3 and page.locator('[data-action=notebook-new]').count() == 1)
    page.locator('.modal [data-action=close-modal]').click()
    # 첫 수첩(옛 칸) 지우기.
    open_notebook(page, '별이')
    home(page)
    open_settings_notebook(page)
    page.locator('[data-action=notebook-remove-open]').click()
    page.locator('#remove-form [name=pin]').fill(PIN)
    page.locator('#remove-form [type=submit]').click()
    page.locator('[data-confirm-ok]').click()
    locked(page)
    left = sorted(storage_dump(page, SAVE))
    check(size, '첫 수첩(옛 칸)을 지워도 남은 수첩은 제자리', left == keys[1:3], str(left))
    open_notebook(page, '서아')
    check(size, '첫 수첩을 지운 뒤에도 서아 수첩이 그대로 열림', page.evaluate('GameStorage.state.caught') == [2, 4, 7, 25])
    logout(page)
    # 이름 저장을 끈 기기: 이름을 보이지 않는다.
    page.evaluate("localStorage.setItem('poke-adventure:remember-parent-name:v1', 'false')")
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    text = page.locator('.modal--notebooks').text_content()
    check(size, '이름 저장을 끈 기기: 이름 대신 「수첩 열기」', '서아' not in text and '하준' not in text and page.locator('[data-action=notebook-typed]').count() == 1, text)
    page.locator('[data-action=notebook-typed]').click()
    check(size, '이름 저장을 끈 기기: 이름 칸이 비어 있음', page.locator('#auth-name').input_value() == '')
    page.locator('#auth-name').fill('하준')
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.wait_for_function('() => Boolean(GameStorage.user)')
    check(size, '이름 저장을 끈 기기: 이름을 적고 비밀번호로 그 수첩이 열림', page.evaluate('GameStorage.user.name') == '하준' and page.evaluate('GameStorage.state.caught') == [3, 25])
    check(size, '페이지 오류 없음(수첩 흐름)', not page.errors, str(page.errors))
    made.close()


def old_record_flow(browser, old, new, size, shots):
    """옛 1.12.2 기록이 있는 기기: 1.12.2 화면으로 만든 저장 칸을 그대로 옮겨 고친 코드에서 연다. 그리고 되돌림."""
    made, page = context(browser, size)
    page.goto(old, wait_until='domcontentloaded')
    page.locator('[data-action=account]').wait_for()
    page.wait_for_timeout(900)
    shots['old-locked-0'] = shot(page)
    page.locator('[data-action=account]').click()
    page.locator('#auth-name').wait_for()
    page.wait_for_timeout(300)
    shots['old-start-0'] = shot(page)
    page.locator('.modal [data-action=close-modal]').click()
    old_signup(page, '시험수첩', [25, 13, 16])
    page.evaluate('GameStorage.logout()')
    page.locator('[data-action=account]').wait_for()
    page.wait_for_timeout(900)
    shots['old-locked-1'] = shot(page)
    page.locator('[data-action=account]').click()
    page.locator('#auth-name').wait_for()
    page.wait_for_timeout(300)
    shots['old-login-1'] = shot(page)
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.locator('.title-menu').wait_for()
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    page.locator('.modal--settings details[data-group=notebook] summary').click()
    page.wait_for_timeout(300)
    shots['old-settings'] = shot(page)
    old_height = page.evaluate("() => document.querySelector('.modal--settings').scrollHeight")
    page.evaluate('GameStorage.logout()')
    saved = storage_dump(page, 'po')
    made.close()

    made, page = context(browser, size)
    page.goto(new, wait_until='domcontentloaded')
    page.evaluate("saved => { for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value); }", saved)
    page.reload(wait_until='domcontentloaded')
    locked(page)
    page.wait_for_timeout(900)
    shots['locked-1'] = shot(page)
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    page.wait_for_timeout(300)
    names = page.locator('.modal--notebooks [data-action=notebook-open]').all_text_contents()
    check(size, '옛 1.12.2 기록: 첫 수첩으로 이름이 보임', names == ['시험수첩'], str(names))
    shots['chooser-old-record'] = shot(page)
    page.locator('.modal--notebooks [data-action=notebook-open]').click()
    page.locator('#auth-form').wait_for()
    page.wait_for_timeout(300)
    shots['pin-old-record'] = shot(page)
    page.locator('.modal [data-action=close-modal]').click()
    open_notebook(page, '시험수첩')
    check(size, '옛 1.12.2 기록: 같은 비밀번호로 열리고 기록 그대로', page.evaluate('GameStorage.state.caught') == [13, 16, 25] and sorted(storage_dump(page, SAVE)) == [SAVE])
    home(page)
    open_settings_notebook(page)
    page.wait_for_timeout(300)
    shots['settings-1'] = shot(page)
    height = page.evaluate("() => document.querySelector('.modal--settings').scrollHeight")
    check(size, '설정(수첩·안내 펼침): 「수첩 지우기」를 넣어도 창 높이가 1.12.2 와 같음', height == old_height, f'{old_height} → {height}')
    page.locator('.modal [data-action=close-modal]').click()
    page.evaluate("GameStorage.update({ caught: [...GameStorage.state.caught, 19] })")
    logout(page)
    make(page, '둘째', [25, 2])
    page.evaluate('GameStorage.logout()')
    saved = storage_dump(page, 'po')
    made.close()

    # 되돌림: 1.13.0 이 쓴 저장 칸을 1.12.2 화면에 그대로 넣는다.
    made, page = context(browser, size)
    page.goto(old, wait_until='domcontentloaded')
    page.evaluate("saved => { for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value); }", saved)
    page.reload(wait_until='domcontentloaded')
    page.locator('[data-action=account]').click()
    check(size, '되돌림(1.12.2 화면): 첫 수첩 이름이 채워져 있음', page.locator('#auth-name').input_value() == '시험수첩')
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.locator('.title-menu').wait_for()
    second = [key for key in saved if key.startswith(SAVE + ':')][0]
    check(size, '되돌림(1.12.2 화면): 첫 수첩이 열리고 1.13.0 에서 잡은 것도 있음', page.evaluate('GameStorage.state.caught') == [13, 16, 19, 25])
    check(size, '되돌림(1.12.2 화면): 둘째 수첩 칸은 그대로', page.evaluate('key => localStorage.getItem(key)', second) == saved[second])
    check(size, '페이지 오류 없음(되돌림)', not page.errors, str(page.errors))
    made.close()


def sync_flow(browser, new, size, shots):
    """두 기기 묶음이 수첩별로 따로인지. 기기 A(수첩 둘)와 기기 B."""
    phone, a = context(browser, size)
    pad, b = context(browser, size)
    for page in (a, b):
        page.goto(new, wait_until='domcontentloaded')
        locked(page)
    make(a, '별이', [25, 1])
    logout(a)
    make(a, '서아', [25, 2])
    make(b, '패드', [25, 3])
    available = a.evaluate("fetch('/api/sync', { method: 'GET' }).then(response => response.status)")
    if available == 410:
        check(size, '기기 묶음: 이 배포는 서버 맞추기가 꺼져 있음(미대조)', True)
        phone.close(); pad.close()
        return False
    code = a.evaluate('DeviceSync.createCode().then(result => result.code)')
    b.evaluate('code => DeviceSync.join(code)', code)
    check(size, '묶음: 기기 B 는 서아 수첩 기록만 받음', b.evaluate('GameStorage.state.caught') == [2, 3, 25], str(b.evaluate('GameStorage.state.caught')))
    links = sorted(storage_dump(a, LINK))
    check(size, '묶음: 열쇠는 서아 수첩 칸에만(별이 칸 없음)', len(links) == 1 and links[0].startswith(LINK + ':'), str(links))
    # 별이(안 묶인 수첩)로 바꾸면 서버와 주고받지 않는다.
    logout(a)
    open_notebook(a, '별이')
    sent = []
    a.on('request', lambda request: sent.append(request.method) if '/api/sync' in request.url else None)
    a.evaluate("GameStorage.update({ caught: [...GameStorage.state.caught, 9] })")
    a.evaluate('DeviceSync.flush()')
    a.evaluate('DeviceSync.syncNow()')
    a.wait_for_timeout(800)
    b.evaluate('DeviceSync.syncNow()')
    check(size, '묶음: 안 묶인 별이 수첩은 서버에 아무것도 보내지 않음', a.evaluate('DeviceSync.linked') is False and not sent, str(sent))
    check(size, '묶음: 별이가 잡은 것은 기기 B 로 가지 않음', 9 not in b.evaluate('GameStorage.state.caught'))
    # 서아로 돌아오면 다시 맞춘다.
    logout(a)
    open_notebook(a, '서아')
    a.evaluate("GameStorage.update({ caught: [...GameStorage.state.caught, 6] })")
    a.evaluate('DeviceSync.flush()')
    a.wait_for_function("() => DeviceSync.status.state === 'synced'")
    a.wait_for_timeout(500)
    b.evaluate('DeviceSync.syncNow()')
    check(size, '묶음: 서아로 돌아오면 다시 맞춤', a.evaluate('DeviceSync.linked') is True and b.evaluate('GameStorage.state.caught') == [2, 3, 6, 25], str(b.evaluate('GameStorage.state.caught')))
    # 묶인 수첩 지우기: 확인 창에 「이 기기 기록만」, 다른 기기는 그대로 맞춘다.
    home(a)
    open_settings_notebook(a)
    a.locator('[data-action=notebook-remove-open]').click()
    a.locator('#remove-form [name=pin]').fill(PIN)
    a.locator('#remove-form [type=submit]').click()
    a.locator('[data-confirm-ok]').wait_for()
    a.wait_for_timeout(300)
    note = a.locator('.confirm-body').text_content()
    check(size, '묶인 수첩 지우기: 「이 기기 기록만 지워지고 다른 기기 기록은 남아요」', '이 기기 기록만 지워지고 다른 기기 기록은 남아요' in note, note)
    layout(a, size, '한 번 더 확인 창(묶인 수첩)', ('.confirm-body .button',))
    shots['remove-linked'] = shot(a)
    unlinks = []
    a.on('request', lambda request: unlinks.append(request.post_data) if '/api/sync' in request.url and request.method == 'DELETE' else None)
    # 서버 답이 늦어도 눌린 버튼이 진행을 보여 준다(답을 1.2초 늦춘다).
    a.evaluate("() => { const unlink = DeviceSync.unlinkDevice; DeviceSync.unlinkDevice = async () => { await new Promise(resolve => setTimeout(resolve, 1200)); return unlink(); }; }")
    a.locator('[data-confirm-ok]').click()
    waiting = a.evaluate("() => { const ok = document.querySelector('[data-confirm-ok]'); return ok && [ok.textContent, ok.disabled]; }")
    check(size, '묶인 수첩 지우기: 서버 답을 기다리는 동안 「지우는 중…」', waiting == ['지우는 중…', True], str(waiting))
    locked(a)
    check(size, '묶인 수첩 지우기: 서버에는 「이 기기만 빼기」 한 번', unlinks == ['{"scope":"device"}'], str(unlinks))
    check(size, '묶인 수첩 지우기: 이 기기의 열쇠 칸도 사라짐', not storage_dump(a, LINK))
    b.evaluate("GameStorage.update({ caught: [...GameStorage.state.caught, 8] })")
    b.evaluate('DeviceSync.flush()')
    b.wait_for_function("() => DeviceSync.status.state === 'synced'")
    check(size, '묶인 수첩 지우기: 다른 기기는 기록이 남고 계속 맞춤', b.evaluate('DeviceSync.linked') is True and b.evaluate('GameStorage.state.caught') == [2, 3, 6, 8, 25])
    check(size, '페이지 오류 없음(묶음)', not a.errors and not b.errors, str(a.errors + b.errors))
    phone.close(); pad.close()
    return True


def lock_flow(browser, new, size, shots):
    """날짜가 바뀐 뒤 유휴 잠금·로그아웃·놀이 한도 쉼 뒤에도 처음 화면 → 「모험 시작」 → 수첩 고르기 흐름인지."""
    made, page = context(browser, size, clock=True)
    page.goto(new, wait_until='domcontentloaded')
    locked(page)
    make(page, '별이', [25, 1])
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-scene:not(.is-locked) .title-trainer').wait_for()
    check(size, '같은 날 다시 불러오면 잠금 없이 열린 처음 화면', page.evaluate('GameStorage.user?.name') == '별이')
    page.clock.fast_forward('25:00:00')
    locked(page)
    check(size, '다음 날까지 안 쓰면 잠긴 처음 화면(잠금 카드 없음)', page.evaluate('GameStorage.user') is None and page.locator('.parent-lock, .modal').count() == 0)
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    check(size, '유휴 잠금 뒤 「모험 시작」 → 「누구 수첩을 열까요?」', page.locator('#modal-title').text_content() == '누구 수첩을 열까요?')
    page.locator('.modal [data-action=close-modal]').click()
    # 로그아웃(설정).
    open_notebook(page, '별이')
    home(page)
    # 날짜가 바뀌어 저절로 뜬 오늘 도장판.
    page.locator('.modal--stamps [data-action=close-modal]').click()
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    page.locator('.modal--settings details[data-group=notebook] summary').click()
    page.locator('.modal--settings [data-action=logout]').click()
    locked(page)
    check(size, '설정에서 로그아웃하면 잠긴 처음 화면', page.locator('.modal').count() == 0)
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    check(size, '로그아웃 뒤 「모험 시작」 → 「누구 수첩을 열까요?」', page.locator('[data-action=notebook-open]').all_text_contents() == ['별이'])
    page.locator('.modal [data-action=close-modal]').click()
    # 비밀번호 창을 닫으면 잠긴 처음 화면 그대로. 「도감」 카드로 열면 연 뒤 도감으로 간다.
    page.locator('.title-menu [data-action=dex]').click()
    page.locator('.modal--notebooks [data-action=notebook-open]').click()
    page.locator('#auth-form').wait_for()
    page.locator('.modal [data-action=close-modal]').click()
    check(size, '비밀번호 창을 닫으면 잠긴 처음 화면 그대로', page.locator('.modal').count() == 0 and page.locator('.title-scene.is-locked').count() == 1 and page.evaluate('GameStorage.user') is None)
    page.locator('.title-menu [data-action=dex]').click()
    page.locator('.modal--notebooks [data-action=notebook-open]').click()
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page)
    page.wait_for_function("() => document.body.dataset.screen === 'dex'")
    check(size, '잠긴 처음 화면의 「도감」 카드로 열면 연 뒤 도감으로', True)
    logout(page)
    # 놀이 한도: 한 마리 한도로 열고 한 마리를 잡으면 쉼 화면. 거기서 로그아웃.
    open_notebook(page, '별이', 'catches')
    page.evaluate('GameStorage.completeCapture(4)')
    page.wait_for_function("() => document.body.dataset.screen === 'rest'")
    check(size, '놀이 한도에 닿으면 쉼 화면(그대로)', page.locator('.play-rest-form').count() == 1)
    page.locator('.play-rest-logout').click()
    locked(page)
    press_start(page)
    page.locator('.modal--notebooks').wait_for()
    check(size, '쉼 화면에서 로그아웃 뒤 「모험 시작」 → 「누구 수첩을 열까요?」', page.locator('[data-action=notebook-open]').count() == 1)
    page.locator('.modal--notebooks [data-action=notebook-open]').click()
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    page.locator('.modal--play-limit').wait_for()
    check(size, '쉼 뒤 다시 열면 한도를 다시 고름', True)
    check(size, '페이지 오류 없음(잠금 흐름)', not page.errors, str(page.errors))
    made.close()


def overlap_flow(browser, url, size, shots, tag):
    """캐릭터 고르기 이름표와 폰 세로 첫 배틀 「건너뛰기」."""
    made, page = context(browser, size)
    page.goto(url, wait_until='domcontentloaded')
    page.locator('[data-action=account], .title-menu [data-action=start]').first.wait_for()
    page.wait_for_timeout(400)
    page.locator('[data-action=account], .title-menu [data-action=start]').first.click()
    page.locator('#auth-name').fill('시험수첩')
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    choose_limit(page, 'catches')
    page.wait_for_function("() => document.body.dataset.screen === 'tutorial'")
    for _ in range(3):
        page.locator('[data-tutorial-next]').click()
        page.wait_for_timeout(350)
    page.locator('[data-tutorial-look=boy]').wait_for()
    page.wait_for_timeout(900)
    shots[tag + 'look'] = shot(page)
    found = page.evaluate(LAYOUT, {'items': ['[data-tutorial-look] img', '[data-tutorial-look] span'], 'scrollers': []})
    labels = [pair for pair in found['overlaps'] if pair[0] != pair[1]]
    if tag == 'old-':
        check(size, '1.12.2: 이름표가 그림과 겹침(재현)', bool(labels), str(labels))
    else:
        check(size, '캐릭터 고르기: 이름표가 그림과 겹치지 않음', not labels and not found['outside'], json.dumps(found, ensure_ascii=False))
    page.locator('[data-tutorial-look=boy]').click()
    page.wait_for_function("() => document.body.dataset.screen === 'battle'")
    page.locator('.go-battle .gb-popup').wait_for(timeout=20000)
    page.wait_for_timeout(1200)
    shots[tag + 'battle'] = shot(page)
    items = ['#tutorial-skip', '.gb-status--enemy', '.play-limit-status', '.gb-popup .gb-card']
    found = page.evaluate(LAYOUT, {'items': items, 'scrollers': []})
    if tag == 'old-':
        if size[0] < 520:
            check(size, '1.12.2: 「건너뛰기」가 상대 칸을 덮음(재현)', bool(found['overlaps']), str(found['overlaps']))
    else:
        check(size, '첫 배틀: 「건너뛰기」·상대 칸·한도 칩·문제 창이 겹치지 않음', not found['overlaps'] and not found['outside'], json.dumps(found, ensure_ascii=False))
        # 그림자를 맞힌 뒤 「어떻게 잡을까?」 창에서도.
        index = page.evaluate("[...document.querySelectorAll('.gb-popup [data-answer]')].findIndex(element => element.textContent.includes('피카츄'))")
        page.locator('.gb-popup [data-answer]').nth(index).click()
        page.wait_for_timeout(8500)
        found = page.evaluate(LAYOUT, {'items': items, 'scrollers': []})
        check(size, '첫 배틀 다음 창: 겹치지 않음', not found['overlaps'] and not found['outside'], json.dumps(found, ensure_ascii=False))
        check(size, '페이지 오류 없음(튜토리얼)', not page.errors, str(page.errors))
    made.close()


def label_font(size):
    for path in ('/System/Library/Fonts/AppleSDGothicNeo.ttc', '/usr/share/fonts/truetype/nanum/NanumGothic.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def sheet(columns, path):
    """columns: [(제목, 이미지)]. 같은 크기 화면을 옆으로 나란히 붙인다."""
    width, height = columns[0][1].size
    pad, head = 24, 64
    board = Image.new('RGB', ((width + pad) * len(columns) + pad, height + head + pad * 2), '#ffffff')
    draw = ImageDraw.Draw(board)
    for column, (title, image) in enumerate(columns):
        left = pad + column * (width + pad)
        draw.text((left, pad + 12), title, fill='#3c2f4f', font=label_font(30))
        board.paste(image, (left, pad + head))
    if board.width > MAX_SHEET_WIDTH:
        board = board.resize((MAX_SHEET_WIDTH, round(board.height * MAX_SHEET_WIDTH / board.width)), Image.LANCZOS)
    board.save(path, 'WEBP', quality=82)
    return path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('old')
    parser.add_argument('new')
    parser.add_argument('--out', default='docs/qa/multi-notebook')
    parser.add_argument('--no-old-check', action='store_true', help='1.12.2 주소 없이 고친 코드만(미리보기 확인)')
    parsed = parser.parse_args()
    assert PRODUCTION not in parsed.new and PRODUCTION not in parsed.old, '운영 주소에서는 시험 수첩을 만들지 않는다'
    assert parsed.no_old_check or urlsplit(parsed.old).hostname in ('localhost', '127.0.0.1')
    out = Path(parsed.out)
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for size in SIZES:
            shots = {}
            tag = f'{size[0]}x{size[1]}'
            notebooks_flow(browser, parsed.new, size, shots)
            lock_flow(browser, parsed.new, size, shots)
            synced = sync_flow(browser, parsed.new, size, shots)
            overlap_flow(browser, parsed.new, size, shots, '')
            if parsed.no_old_check:
                continue
            old_record_flow(browser, parsed.old, parsed.new, size, shots)
            overlap_flow(browser, parsed.old, size, shots, 'old-')
            sheet([('전 1.12.2 · 앱을 열면(수첩 없음)', shots['old-locked-0']), ('후 · 앱을 열면(수첩 없음)', shots['locked-0']), ('전 · 「부모 수첩 만들기」', shots['old-start-0']), ('후 · 「모험 시작」', shots['start-0'])], out / f'open-0-{tag}.webp')
            sheet([('전 1.12.2 · 앱을 열면(수첩 하나)', shots['old-locked-1']), ('후 · 앱을 열면(수첩 하나)', shots['locked-1']), ('전 · 「수첩 열기」', shots['old-login-1']), ('후 · 「모험 시작」', shots['chooser-old-record']), ('후 · 이름을 누르면', shots['pin-old-record'])], out / f'open-1-{tag}.webp')
            sheet([('새 화면 · 수첩 3개', shots['chooser-3']), ('새 화면 · 수첩 4개(새로 만들기 감춤)', shots['chooser-4'])], out / f'chooser-{tag}.webp')
            sheet([('전 1.12.2 · 설정 수첩·안내', shots['old-settings']), ('후 · 설정 수첩·안내', shots['settings-1'])], out / f'settings-{tag}.webp')
            removal = [('새 화면 · 수첩 지우기', shots['remove-1']), ('새 화면 · 한 번 더 확인', shots['remove-2'])]
            if synced:
                removal.append(('새 화면 · 묶인 수첩이면', shots['remove-linked']))
            removal.append(('새 화면 · 지운 뒤', shots['removed']))
            sheet(removal, out / f'remove-{tag}.webp')
            sheet([('전 1.12.2 · 캐릭터 고르기', shots['old-look']), ('후 · 캐릭터 고르기', shots['look']), ('전 1.12.2 · 첫 배틀', shots['old-battle']), ('후 · 첫 배틀', shots['battle'])], out / f'overlap-{tag}.webp')
        browser.close()
    failed = [result for result in RESULTS if not result['ok']]
    (out / 'result.json').write_text(json.dumps({'checks': len(RESULTS), 'failed': failed, 'results': RESULTS}, ensure_ascii=False, indent=2) + '\n')
    print(f'{len(RESULTS)}개 확인, 실패 {len(failed)}개')
    raise SystemExit(1 if failed else 0)


if __name__ == '__main__':
    main()
