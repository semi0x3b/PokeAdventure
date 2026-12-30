"""이름+비밀번호·수첩 코드 로그인(1.24.0)을 WebKit 으로 끝까지 눌러 보고, 9개 크기 전후 비교 이미지를 만든다.

사용: PORT=54991 로 1.22.1, PORT=54992 로 새 코드를 띄운 뒤
  python3 .test/shared-login/browser.py flow              # 실제 흐름과 오류 분기(새 코드만)
  python3 .test/shared-login/browser.py shots <화면 글자> # 예: ABC. 전후 비교 이미지
localhost 의 메모리 저장소와 시험 별명·가짜 기록만 쓴다.
"""
import json
import sys
import uuid
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

OLD, NEW = 'http://127.0.0.1:54991/', 'http://127.0.0.1:54992/'
OUT = Path('docs/qa/shared-login')
SIZES = [(390, 664), (390, 844), (844, 390), (667, 331), (768, 1024), (768, 964), (1024, 768), (1024, 708), (1180, 820)]
PIN = '2468'
LOCKED = "window.GameStorage && document.body.dataset.screen === 'locked'"
SEED = """count => {
  const caught = [25, ...Array.from({ length: count - 1 }, (_, index) => index + 30)], name = GameStorage.user.name;
  GameStorage.update({ caught, companions: [25], companion: 25, yard: [25], seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { sound: false, ...GameRules.ageSettings(7) } }, true);
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, GameStorage.state.stamps.at(-1));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
}"""
MEASURE = """() => { const modal = document.querySelector('.modal'); if (!modal) return {};
  const box = modal.getBoundingClientRect(), seen = element => { const r = element.getBoundingClientRect(); return r.width && r.height; };
  return { 스크롤: Math.max(0, modal.scrollHeight - modal.clientHeight), 가로넘침: Math.max(0, modal.scrollWidth - modal.clientWidth), 화면밖: Math.max(0, Math.round(box.bottom - innerHeight), Math.round(-box.top)),
    작은버튼: [...modal.querySelectorAll('button')].filter(seen).filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map(b => b.innerText || b.ariaLabel),
    글씨넘침: [...modal.querySelectorAll('button,h2,p')].filter(seen).filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.innerText) }; }"""


def until(page, expression, timeout=20000):
    # 이 사이트의 보안 정책(script-src 'self')이 wait_for_function 의 eval 을 막아 직접 되풀이해 묻는다.
    for _ in range(timeout // 50):
        if page.evaluate(expression):
            return
        page.wait_for_timeout(50)
    raise TimeoutError(expression + ' / ' + page.evaluate("() => document.querySelector('.modal')?.innerText || document.body.dataset.screen"))


def boot(browser, url, size=(390, 844)):
    page = browser.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=True, service_workers='block',
                               extra_http_headers={'x-forwarded-for': str(uuid.uuid4())}).new_page()
    page.set_default_timeout(20000)
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    page.goto(url, wait_until='domcontentloaded')
    until(page, LOCKED)
    return page


def pin(page, digits=PIN):
    for digit in digits:
        page.locator(f'#auth-form [data-pin-key="{digit}"]').click()


def start(page):
    page.locator('.title-scene [data-action=start]').first.click()


def fill(page, name, digits=PIN):
    page.locator('#auth-name').fill(name)
    pin(page, digits)


def no_limit(page):
    page.locator('#play-limit-none [type=submit]').click()
    # 수첩이 열리면 지역 고르기로 옮겨 가는 움직임이 끝난 뒤에 다음 것을 누른다.
    page.wait_for_timeout(1500)


def make(page, name, count=60, digits=PIN):
    """새 화면으로 수첩을 만들고 내 수첩 코드까지 지나 가짜 기록을 넣는다."""
    start(page)
    fill(page, name, digits)
    page.locator('[data-auth-make]').click()
    no_limit(page)
    code = page.locator('.sync-code').inner_text()
    page.locator('[data-code-start]').click()
    page.evaluate(SEED, count)
    page.evaluate('() => DeviceSync.syncNow()')
    return code


def say(ok, text, detail=''):
    print('통과' if ok else '실패', text, detail if not ok else '')
    if not ok:
        sys.exitcode = 1


def flow(browser):
    name = '별이' + uuid.uuid4().hex[:4]
    phone = boot(browser, NEW)
    code = make(phone, name, 90)
    say(len(code) == 9 and phone.locator('.modal').count() == 0, '새로 만들기 → 놀이 한도 → 내 수첩 코드 한 번 → 시작')

    pad = boot(browser, NEW, (1024, 768))
    start(pad)
    fill(pad, name, '1111')
    pad.locator('#auth-form [type=submit]').click()
    until(pad, "document.querySelector('#auth-error').textContent === '비밀번호가 맞지 않아요.'")
    for _ in range(4):
        pad.locator('#auth-form [type=submit]:enabled').click()
        until(pad, "document.querySelector('#auth-form [type=submit]').textContent === '수첩 열기'")
    text = pad.locator('#auth-error').inner_text()
    say(text == '많이 틀렸어요. 15분 뒤에 열 수 있어요.' and pad.locator('#auth-form [type=submit]').is_disabled(), '5번 틀리면 잠기고 「수첩 열기」가 꺼짐', text)
    pad.locator('[data-auth-code]').click()
    pad.locator('[name=code]').fill('AAAA-BBBB')
    pad.locator('#code-form [type=submit]').click()
    until(pad, "document.querySelector('#code-error').textContent === '코드가 맞지 않아요.'")
    say(True, '틀린 코드는 「코드가 맞지 않아요.」')
    pad.locator('[name=code]').fill(code.lower())
    pad.locator('#code-form [type=submit]').click()
    pad.locator('#auth-form').wait_for()
    say(pad.locator('#modal-title').inner_text() == name + ' 수첩', '코드를 넣으면 그 수첩의 비밀번호만 묻는다')
    pin(pad, '1357')
    pad.locator('#auth-form [type=submit]').click()
    pad.get_by_text('비밀번호를 바꿀까요?').wait_for()
    pad.get_by_role('button', name='다시 누르기').click()
    pin(pad)
    pad.locator('#auth-form [type=submit]').click()
    no_limit(pad)
    until(pad, "document.querySelector('#toast').textContent === '90마리 수첩을 불러왔어요!'")
    say(pad.evaluate('GameStorage.state.caught.length') == 90 and pad.locator('.modal').count() == 0, '코드와 비밀번호로 90마리가 그대로 열리고 코드 창은 다시 뜨지 않음')

    other = boot(browser, NEW, (768, 1024))
    start(other)
    fill(other, name, '7777')
    other.locator('[data-auth-make]').click()
    until(other, "document.querySelector('#auth-error').textContent === '이미 있는 이름이에요.'")
    label = other.locator('[data-auth-make]').inner_text().replace('\n', '')
    other.locator('#auth-name').fill(name + '없음')
    say('만들기' in label and other.locator('[data-auth-make]').inner_text() == '새로 만들기' and other.locator('#auth-error').inner_text() == '', '이미 있는 이름은 다음 이름을 권하고, 이름을 고치면 풀린다', label)
    other.locator('#auth-form [type=submit]').click()
    until(other, "document.querySelector('#auth-error').textContent.endsWith('수첩이 없어요.')")
    say(other.evaluate('GameStorage.notebooks.length') == 0, '없는 이름으로 열면 새 수첩이 생기지 않고 알린다')
    other.locator('#auth-name').fill(name)
    other.locator('#auth-form [type=submit]').click()
    until(other, "document.querySelector('#auth-form [type=submit]').textContent === '수첩 열기'")
    other.locator('#auth-name').fill(name.upper())
    other.locator('[data-auth-make]').click()
    until(other, "document.querySelectorAll('[data-auth-make] span').length === 2")
    other.locator('[data-auth-make]').click()
    no_limit(other)
    other.locator('.sync-code').wait_for()
    second = other.locator('.sync-code').inner_text()
    other.locator('[data-code-start]').click()
    say(second != code, '권한 이름으로 만들면 다른 코드의 새 수첩')

    # 설정 → 수첩 코드: 비밀번호 바꾸기와 코드 합치기
    act(phone, 'sync-open')
    say(phone.locator('.sync-code').inner_text() == code, '설정의 수첩 코드에 같은 코드')
    phone.locator('[data-action=pin-change]').click()
    pin(phone)
    phone.locator('#auth-form [type=submit]').click()
    until(phone, "document.querySelector('#modal-title').textContent === '새 비밀번호'")
    pin(phone, '1234')
    phone.locator('#auth-form [type=submit]').click()
    phone.locator('.sync-code').wait_for()
    say(phone.evaluate('DeviceSync.account.name') == name, '비밀번호 바꾸기(쉬운 번호도 받음)')
    phone.locator('[data-action=code-merge]').click()
    phone.locator('[name=code]').fill(code)
    phone.locator('#code-form [type=submit]').click()
    phone.get_by_text('이 수첩의 코드예요.').wait_for()
    phone.locator('[name=code]').fill(second)
    phone.locator('#code-form [type=submit]').click()
    phone.get_by_text('두 수첩을 합칠까요?').wait_for()
    phone.locator('[data-confirm-ok]').click()
    phone.locator('.sync-code').wait_for()
    say(phone.locator('.sync-code').inner_text() == code, '코드 합치기 뒤에도 내 코드 그대로')

    # 패드: 로그아웃하고 전 비밀번호 → 새 비밀번호
    pad.evaluate('() => DeviceSync.syncNow()')
    act(pad, 'logout')
    until(pad, LOCKED)
    start(pad)
    pad.locator('[data-action=notebook-open]').click()
    pin(pad)
    pad.locator('#auth-form [type=submit]').click()
    pad.get_by_text('비밀번호가 바뀌었어요. 새 비밀번호를 눌러 주세요.').wait_for()
    pin(pad, '1234')
    pad.locator('#auth-form [type=submit]').click()
    no_limit(pad)
    until(pad, 'GameStorage.user')
    say(True, '다른 기기에서 바꾼 비밀번호로 열림')

    # 지우기 두 갈래
    act(pad, 'notebook-remove-open')
    pad.locator('[data-remove=here]').click()
    pad.locator('#remove-form [name=pin]').fill('1234')
    pad.locator('#remove-form [type=submit]').click()
    pad.get_by_text('코드로 다시 열 수 있어요.').wait_for()
    pad.locator('[data-confirm-ok]').click()
    until(pad, LOCKED)
    start(pad)
    fill(pad, name, '1234')
    pad.locator('#auth-form [type=submit]').click()
    no_limit(pad)
    until(pad, 'GameStorage.user && GameStorage.state.caught.length === 90')
    say(True, '이 기기에서만 빼도 이름으로 다시 열림')
    act(pad, 'notebook-remove-open')
    pad.locator('[data-remove=server]').click()
    pad.locator('#remove-form [name=pin]').fill('1234')
    pad.locator('#remove-form [type=submit]').click()
    pad.get_by_text(f'이름으로도 {code} 코드로도 다시 열 수 없어요.').wait_for()
    pad.locator('[data-confirm-ok]').click()
    until(pad, LOCKED)
    phone.evaluate('() => DeviceSync.syncNow()')
    act(phone, 'sync-open')
    say('서버에서 지운 수첩이에요' in phone.locator('#sync-status').inner_text() and phone.locator('[data-action=code-make]').count() == 1, '서버에서 지우면 다른 기기는 기록이 남고 「코드 만들기」만 보임')
    phone.locator('[data-action=code-make]').click()
    pin(phone, '1234')
    phone.locator('#auth-form [type=submit]').click()
    phone.locator('.sync-code').wait_for()
    say(phone.locator('.sync-code').inner_text() != code, '다시 만들면 새 코드')

    # 인터넷 없이 만들고, 다음에 열 때 등록
    alone = boot(browser, NEW)
    alone.route('**/api/sync', lambda route: route.abort())
    start(alone)
    fill(alone, '혼자' + name)
    alone.locator('[data-auth-make]').click()
    no_limit(alone)
    until(alone, 'GameStorage.user && !document.querySelector(".modal")', timeout=9000)
    say(alone.evaluate('DeviceSync.linked') is False, '인터넷이 없어도 수첩을 만들고 놀 수 있음')
    alone.evaluate(SEED, 5)
    act(alone, 'logout')
    until(alone, LOCKED)
    alone.unroute('**/api/sync')
    start(alone)
    alone.locator('[data-action=notebook-open]').click()
    pin(alone)
    alone.locator('#auth-form [type=submit]').click()
    no_limit(alone)
    alone.locator('.sync-code').wait_for()
    say(alone.evaluate('DeviceSync.linked') is True, '다음에 비밀번호로 열 때 코드가 생김')
    for page in (phone, pad, other, alone):
        say(not page.errors, '페이지 오류 없음', page.errors)


def act(page, action):
    page.evaluate("action => { const b = document.createElement('button'); b.dataset.action = action; document.querySelector('main').append(b); b.click(); b.remove(); }", action)


# ---------- 전후 비교 이미지 ----------
def old_notebook(page, name='별이', count=60, link=True):
    page.evaluate("async name => { await GameStorage.authenticate('register', name, '2468'); }", name)
    page.evaluate(SEED, count)
    if link:
        page.evaluate('() => DeviceSync.createCode()')
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()


# 서버를 끄지 않고 다시 돌려도 앞에서 만든 이름과 겹치지 않게 한다.
TAIL = str(uuid.uuid4().int % 900 + 100)
LOCKED_NAME = '별이' + TAIL
CODES = {}


def server_notebook(page, name, count=90, digits=PIN):
    """새 서버에 다른 기기의 수첩을 하나 만들어 둔다(있으면 그대로)."""
    if (page, name) in CODES:
        return CODES[page, name]
    CODES[page, name] = page.evaluate("""async ([name, count, pin]) => {
      const proof = await GameStorage.pinProof(pin), caught = Array.from({ length: count }, (_, index) => index + 1);
      const post = body => fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Save-Format': 'math-step' }, body: JSON.stringify(body) }).then(r => r.json());
      const made = await post({ action: 'register', name, proof, state: { ...GameStorage.blankState(), caught, updatedAt: Date.now() - 1000 } });
      return (made.account || (await post({ action: 'login', name, proof })).account).code; }""", [name, count, digits])
    return CODES[page, name]


def new_opened(page, name='별이', count=60):
    page.evaluate("async name => { await GameStorage.authenticate('register', name, '2468'); }", name)
    page.evaluate(SEED, count)
    page.evaluate('async () => { await DeviceSync.enroll("2468"); DeviceSync.codeShown(); }')
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()


def close(page):
    page.evaluate("() => { document.querySelector('#modal-root').innerHTML = ''; }")


def old_login(page):
    start(page)


def screen_login(page):
    start(page)
    fill(page, '별이')


def screen_empty(page):
    start(page)


def screen_code(page):
    start(page)
    page.locator('[data-auth-code]').click()
    page.locator('[name=code]').fill('KX7P-M2QD')


def taken(name):
    def screen(page):
        server_notebook(page, name)
        start(page)
        fill(page, name)
        page.locator('[data-auth-make]').click()
        until(page, "document.querySelectorAll('[data-auth-make] span').length === 2")
    return screen


def screen_locked(page):
    if (page, LOCKED_NAME) not in CODES:
        server_notebook(page, LOCKED_NAME)
        page.evaluate("async () => { for (let i = 0; i < 5; i++) await DeviceSync.login('%s', '0000').catch(() => {}); }" % LOCKED_NAME)
    start(page)
    fill(page, LOCKED_NAME)
    page.locator('#auth-form [type=submit]').click()
    until(page, "document.querySelector('#auth-error').textContent.startsWith('많이 틀렸어요')")


def screen_code_pin(page):
    code = server_notebook(page, '별이')
    start(page)
    page.locator('[data-auth-code]').click()
    page.locator('[name=code]').fill(code)
    page.locator('#code-form [type=submit]').click()
    page.locator('#auth-form').wait_for()


def screen_change(page):
    screen_code_pin(page)
    pin(page, '1357')
    page.locator('#auth-form [type=submit]').click()
    page.get_by_text('비밀번호를 바꿀까요?').wait_for()


def screen_first(page):
    page.evaluate("() => { const key = GameStorage.linkKey, link = JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify({ ...link, shown: false })); }")
    act(page, 'logout')
    until(page, LOCKED)
    start(page)
    page.locator('[data-action=notebook-open]').click()
    pin(page)
    page.locator('#auth-form [type=submit]').click()
    no_limit(page)
    page.locator('[data-code-start]').wait_for()


def screen_erase(page):
    act(page, 'notebook-remove-open')
    page.locator('[data-remove=server]').click()
    page.locator('#remove-form [name=pin]').fill(PIN)
    page.locator('#remove-form [type=submit]').click()
    page.locator('[data-confirm-ok]').wait_for()


def screen_merge(page):
    code = server_notebook(page, '하늘이')
    act(page, 'sync-open')
    page.locator('[data-action=code-merge]').click()
    page.locator('[name=code]').fill(code)
    page.locator('#code-form [type=submit]').click()
    page.get_by_text('두 수첩을 합칠까요?').wait_for()


def privacy(page):
    page.goto(page.url.split('privacy')[0].rstrip('/') + '/privacy.html')
    page.evaluate("() => [...document.querySelectorAll('h2')].find(h => /같이 하기|같은 수첩/.test(h.textContent)).scrollIntoView()")


# 화면: (이름, 준비, 운영에서 여는 법, 새 화면에서 여는 법)
SCREENS = {
    'A': ('로그인창', None, old_login, screen_login), 'B': ('로그인창-빈칸', None, old_login, screen_empty),
    'C': ('코드로-시작', None, old_login, screen_code), 'D': ('이미-있는-이름', None, old_login, taken('별이')),
    'R': ('이미-있는-긴-이름', None, old_login, taken('별이탐험가초록숲의용감한친구들')), 'E': ('틀려서-잠김', None, old_login, screen_locked),
    'F': ('코드-다음-비밀번호', None, old_login, screen_code_pin), 'G': ('비밀번호-바꾸기-확인', None, old_login, screen_change),
    'I': ('내-수첩-코드', 'opened', lambda page: None, screen_first), 'J': ('설정', 'opened', lambda page: act(page, 'settings'), lambda page: act(page, 'settings')),
    'K': ('수첩-코드', 'opened', lambda page: act(page, 'sync-open'), lambda page: act(page, 'sync-open')),
    'L': ('수첩-지우기', 'opened', lambda page: act(page, 'notebook-remove-open'), lambda page: act(page, 'notebook-remove-open')),
    'M': ('모두-지우기-확인', 'opened', lambda page: act(page, 'notebook-remove-open'), screen_erase),
    'N': ('수첩-고르기', 'three', start, start), 'H': ('두-수첩-합치기', 'opened', lambda page: act(page, 'sync-open'), screen_merge),
    'P': ('개인정보-안내', None, privacy, privacy),
}


def shots(browser, letters):
    font = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 20)
    for letter in letters:
        title, ready, before, after = SCREENS[letter]
        pictures = {}
        for side, url, screen in (('전', OLD, before), ('후', NEW, after)):
            page = boot(browser, url)
            if ready == 'three':
                page.evaluate("async () => { for (const name of ['별이', '하늘이', '바다']) { await GameStorage.authenticate('register', name, '2468'); await GameStorage.logout(); } }")
                page.reload(wait_until='domcontentloaded')
                until(page, LOCKED)
            if ready == 'opened':
                (old_notebook if side == '전' else new_opened)(page, '별이' if side == '전' else {'I': '달이', 'J': '해님', 'K': '초록이', 'L': '구름이', 'M': '노을이', 'H': '무지개'}[letter] + TAIL)
            for size in SIZES:
                page.set_viewport_size({'width': size[0], 'height': size[1]})
                if letter != 'P':
                    close(page)
                screen(page)
                page.wait_for_timeout(450)
                file = Path('/tmp/shared-login-shots'); file.mkdir(exist_ok=True)
                file = file / f'{letter}-{side}-{size[0]}x{size[1]}.png'
                page.screenshot(path=str(file))
                pictures[side, size] = file
                if side == '후':
                    bad = {key: value for key, value in page.evaluate(MEASURE).items() if value}
                    if bad:
                        print(title, f'{size[0]}x{size[1]}', json.dumps(bad, ensure_ascii=False))
                if letter == 'I' and side == '후':
                    page.locator('[data-code-start]').click()
                    page.wait_for_timeout(1800)
            if page.errors:
                print(title, side, '페이지 오류', page.errors)
            page.context.close()
        sheet(title, pictures, font)


def sheet(title, pictures, font):
    cells = []
    for size in SIZES:
        height = 380 if size[0] < size[1] else round(480 * size[1] / size[0])
        images = [Image.open(pictures[side, size]).convert('RGB') for side in ('전', '후')]
        images = [image.resize((round(size[0] * height / size[1]), height)) for image in images]
        cell = Image.new('RGB', (images[0].width * 2 + 10, height + 30), 'white')
        ImageDraw.Draw(cell).text((0, 2), f'{size[0]}×{size[1]}  왼쪽 1.22.1 · 오른쪽 1.24.0', font=font, fill='black')
        cell.paste(images[0], (0, 30))
        cell.paste(images[1], (images[0].width + 10, 30))
        cells.append((size, cell))
    portrait = [cell for size, cell in cells if size[0] < size[1]]
    landscape = [cell for size, cell in cells if size[0] > size[1]]
    rows = [portrait, landscape[:2], landscape[2:4], landscape[4:]]
    width = max(sum(cell.width + 24 for cell in row) for row in rows)
    result = Image.new('RGB', (width, sum(max(cell.height for cell in row) + 16 for row in rows)), 'white')
    top = 0
    for row in rows:
        left = 0
        for cell in row:
            result.paste(cell, (left, top))
            left += cell.width + 24
        top += max(cell.height for cell in row) + 16
    result.save(OUT / f'{title}.webp', quality=82, method=6)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        flow(browser) if sys.argv[1] == 'flow' else shots(browser, sys.argv[2])
        browser.close()
    sys.exit(getattr(sys, 'exitcode', 0))
