"""비밀번호는 하루에 처음 한 번만(1.18.1)·탭 두 개가 서로 잠그지 않기를 WebKit 으로 확인하고 화면을 찍는다.

사용: python3 .test/password-once-a-day/browser.py <주소> tabs|flow|shots [--label 1.18.0] [--out 폴더]
시험 별명과 가짜 기록만 쓴다. localhost 에서만 돌린다(lat.md/password-once-a-day-2026-12-20.md).
"""
import argparse
import sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

SIZES = ((390, 664), (390, 844), (844, 390), (667, 331), (768, 1024), (768, 964), (1024, 768), (1024, 708), (1180, 820))
PIN = '2468'
NAME = '별이'
MORNING = '2026-12-20T10:00:00+09:00'
UNLOCK = 'poke-adventure:unlocked:v1'
FAILED = []

SEED = """() => {
  GameStorage.update({ caught: [1, 4, 7, 25, 133], companions: [25, 4], companion: 25, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: { ...GameRules.ageSettings(6), sound: false } }, true);
  localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
  localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
}"""


def check(name, ok, detail=''):
    if not ok:
        FAILED.append(name)
    print('맞음 ' if ok else '어긋남', name, '' if ok else detail, flush=True)


def device(browser, size, start=MORNING):
    """기기 하나(저장소 하나). 시계는 모든 탭이 같이 본다."""
    made = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True,
                               locale='ko-KR', timezone_id='Asia/Seoul', reduced_motion='reduce', service_workers='block')
    made.clock.install(time=start)
    return made


def tab(made, url):
    page = made.new_page()
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    page.goto(url, wait_until='domcontentloaded')
    ready(page)
    return page


def ready(page):
    page.wait_for_function("() => document.body.dataset.screen && !document.querySelector('.title-scene[data-waiting=true]')")
    page.wait_for_timeout(250)


def leave(made, page, url, minutes, change=''):
    """앱이 정리된 채 시간이 흐른 뒤 다시 연다. change 는 그 사이 저장값을 바꾸는 식(같은 주소의 안내 화면에서 돌린다)."""
    spare = made.new_page()
    spare.goto(url + '/privacy.html')
    page.close()
    if minutes < 0:
        made.clock.set_system_time(datetime.fromtimestamp(spare.evaluate('Date.now()') / 1000) + timedelta(minutes=minutes))
    else:
        made.clock.fast_forward(minutes * 60 * 1000)
    if change:
        spare.evaluate(f"key => {{ const saved = JSON.parse(localStorage.getItem(key)); {change}; localStorage.setItem(key, JSON.stringify(saved)); }}", UNLOCK)
    again = tab(made, url)
    ready(again)
    spare.close()
    return again


def who(page):
    return page.evaluate('GameStorage.user?.name ?? null')


def screen(page):
    return page.locator('body').get_attribute('data-screen')


def digits(page, pin=PIN):
    for digit in pin:
        page.locator(f'[data-pin-key="{digit}"]').click()


def to_limit(page, name=NAME):
    """잠긴 처음 화면 → 모험 시작 → 이름 → 비밀번호 → 한도 창."""
    page.locator('.title-menu [data-action=start]').click()
    page.locator('.modal--notebooks [data-action=notebook-open]', has_text=name).click()
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    page.locator('.modal--play-limit').wait_for()


def choose(page, mode='none', amount=None):
    if amount:
        page.locator(f'#play-limit-{mode} [name=amount]').fill(str(amount))
    page.locator(f'.modal--play-limit [data-play-mode={mode}], #play-limit-{mode} [type=submit]').first.click()
    page.wait_for_function('() => Boolean(GameStorage.user)')


def register(page, name=NAME, mode='none', amount=None):
    page.locator('.title-menu [data-action=start]').click()
    if page.locator('.modal--notebooks').count():
        page.locator('[data-action=notebook-new]').click()
    page.locator('#auth-name').fill(name)
    digits(page)
    page.locator('#auth-form [type=submit]').click()
    page.locator('.modal--play-limit').wait_for()
    choose(page, mode, amount)
    page.evaluate(SEED)


def touch(page):
    """아이가 화면을 한 번 만진 것(기록되는 입력)."""
    page.evaluate("document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")


def forward(page, minutes):
    page.clock.fast_forward(minutes * 60 * 1000)
    page.wait_for_timeout(150)


def tabs(browser, url):
    """한 탭은 두고 다른 탭에서 70분을 쓴다. 쓰는 탭이 잠기면 안 된다."""
    made = device(browser, (1024, 768))
    first = tab(made, url)
    register(first)
    second = tab(made, url)
    check('둘째 탭은 비밀번호 없이 이어서 연다', who(second) == NAME)
    locked_at = None
    for minute in range(10, 80, 10):
        forward(second, 10)
        if who(second) is None:
            locked_at = minute
            break
        touch(second)
    check('70분 동안 계속 쓴 탭이 열려 있다', locked_at is None, f'{locked_at}분에 잠김')
    check('안 쓴 탭도 같이 열려 있다', who(first) == NAME, f'첫 탭 {who(first)}')
    made.close()


LEFT = """() => Math.round((GameStorage.state.playLimit.amount * 60000 - Object.values(GameStorage.state.playLimit.elapsedByDevice).reduce((sum, value) => sum + value, 0)) / 60000)"""
SPEND = "minutes => GameStorage.addPlayTime(GameStorage.state.playLimit.id, minutes * 60000)"


def asks(page, action, group):
    """설정에서 누르면 비밀번호를 묻는 창이 뜨는지."""
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    for summary in page.locator(f'.modal--settings details[data-group={group}]:not([open]) > summary').all():
        summary.click()
    page.locator(f'.modal--settings [data-action={action}]').click()
    asked = page.locator('.modal input[name=pin]').count() == 1
    page.locator('.modal [data-action=close-modal]').first.click()
    return asked


def flow(browser, url, size):
    made = device(browser, size)
    label = f'{size[0]}×{size[1]} '
    page = tab(made, url)
    register(page, mode='time', amount=30)
    page.evaluate(SPEND, 10)
    page = leave(made, page, url, 5 * 60)
    check(label + '같은 날 5시간 뒤 다시 열기: 묻지 않음', who(page) == NAME and page.locator('.modal').count() == 0, f'{who(page)} {screen(page)}')
    if who(page):
        check(label + '시간 한도는 남은 만큼(30분 중 20분) 이어짐', page.evaluate(LEFT) == 20, str(page.evaluate(LEFT)))
        for action, group, title in (('play-limit-open', 'play', '한도 바꾸기'), ('reset-open', 'notebook', '처음부터 다시 하기'), ('notebook-remove-open', 'notebook', '수첩 지우기')):
            check(label + f'「{title}」는 그대로 비밀번호를 묻는다', asks(page, action, group))
    page = leave(made, page, url, 60, "saved.openedDay = '엉뚱한 값'")
    check(label + '깨진 값: 물음', who(page) is None)
    to_limit(page)
    choose(page, 'time', 30)
    page = leave(made, page, url, -4)
    check(label + '시계를 4분 뒤로 돌림: 물음', who(page) is None)
    to_limit(page)
    choose(page)
    page = leave(made, page, url, 30, 'delete saved.openedDay')
    check(label + '1.18.0 이 남긴 값 30분 뒤: 묻지 않음', who(page) == NAME)
    page = leave(made, page, url, 61)
    check(label + '1.18.0 이 남긴 값 61분 뒤: 물음', who(page) is None)
    to_limit(page)
    choose(page)
    # 23:30 까지 닫아 두었다가 다시 열어 자정을 넘겨 논다.
    now = page.evaluate("Date.now()")
    night = page.evaluate("Date.parse('2026-12-20T23:30:00+09:00')")
    page = leave(made, page, url, (night - now) // 60000)
    check(label + '그날 밤 23:30: 묻지 않음', who(page) == NAME)
    for _ in range(9):
        forward(page, 10)
        touch(page)
    check(label + '자정을 넘겨 01:00 까지 노는 중: 안 끊김', who(page) == NAME)
    page = leave(made, page, url, 59)
    check(label + '자정 뒤 59분 쉼: 묻지 않음', who(page) == NAME)
    forward(page, 61)
    check(label + '자정 뒤 1시간 넘게 쉼: 잠긴 처음 화면', who(page) is None and screen(page) == 'locked')
    page = leave(made, page, url, 5 * 60)
    check(label + '다음 날 아침: 물음', who(page) is None and screen(page) == 'locked')
    to_limit(page)
    choose(page, 'time', 1)
    page.evaluate(SPEND, 1)
    page.wait_for_selector('.play-rest')
    page = leave(made, page, url, 3 * 60)
    check(label + '한도가 끝난 뒤 다시 열기: 쉬는 화면과 비밀번호 칸', screen(page) == 'rest' and page.locator('#play-rest-pin').count() == 1, screen(page))
    page.locator('#play-rest-pin').fill('1111')
    page.locator('.play-rest-form [type=submit]').click()
    made.clock.run_for(1500)
    page.wait_for_function("() => document.querySelector('#play-rest-error').textContent")
    check(label + '쉬는 화면: 틀린 비밀번호로는 안 열림', screen(page) == 'rest')
    page.locator('#play-rest-pin').fill(PIN)
    page.locator('.play-rest-form [type=submit]').click()
    page.wait_for_function("() => document.body.dataset.screen === 'title'")
    check(label + '「다시 놀기」: 비밀번호 뒤 같은 한도를 처음부터', page.evaluate(LEFT) == 1)
    other = tab(made, url)
    check(label + '둘째 탭도 열림', who(other) == NAME)
    other.locator('#menu-button').click()
    other.locator('.menu-grid [data-action=settings]').click()
    other.locator('.modal--settings details[data-group=notebook] summary').click()
    other.locator('.modal--settings [data-action=logout]').click()
    page.wait_for_function('() => !GameStorage.user')
    check(label + '설정에서 로그아웃: 두 탭 다 잠김', screen(page) == 'locked' and screen(other) == 'locked')
    other.close()
    page = leave(made, page, url, 1)
    check(label + '로그아웃 뒤 다시 열기: 물음', who(page) is None)
    check(label + '페이지 오류 없음', not page.errors, str(page.errors))
    made.close()


def shots(browser, url, out, label):
    """화면마다 크기별 한 장: 같은 날 다시 연 처음 화면·다음 날 처음 화면·수첩 고르기·비밀번호·한도·쉬는 화면."""
    out.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        def save(name):
            page.wait_for_timeout(500)
            page.screenshot(path=out / f'{name}-{size[0]}x{size[1]}-{label}.png')
            print(label, size, name, screen(page), who(page), flush=True)
        made = device(browser, size)
        page = tab(made, url)
        register(page, mode='time', amount=30)
        page.evaluate(SPEND, 10)
        page = leave(made, page, url, 5 * 60)
        save('1-same-day')
        page = leave(made, page, url, 18 * 60)
        save('2-next-day')
        page.locator('.title-menu [data-action=start]').click()
        page.locator('.modal--notebooks').wait_for()
        save('3-notebooks')
        page.locator('.modal--notebooks [data-action=notebook-open]').click()
        page.locator('.pin-pad').wait_for()
        save('4-password')
        digits(page)
        page.locator('#auth-form [type=submit]').click()
        page.locator('.modal--play-limit').wait_for()
        save('5-limit')
        choose(page, 'time', 1)
        page.evaluate(SPEND, 1)
        page.wait_for_selector('.play-rest')
        page = leave(made, page, url, 3 * 60)
        save('6-rest')
        made.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('url')
    parser.add_argument('what', choices=('tabs', 'flow', 'shots'))
    parser.add_argument('--label', default='1.18.1')
    parser.add_argument('--out', type=Path)
    options = parser.parse_args()
    if urlsplit(options.url).hostname not in ('localhost', '127.0.0.1'):
        sys.exit('localhost 에서만 돌립니다.')
    with sync_playwright() as p:
        webkit = p.webkit.launch()
        if options.what == 'tabs':
            tabs(webkit, options.url)
        if options.what == 'flow':
            for size in ((390, 664), (1024, 768)):
                flow(webkit, options.url, size)
        if options.what == 'shots':
            shots(webkit, options.url, options.out, options.label)
        webkit.close()
    print('어긋남', len(FAILED))
    sys.exit(bool(FAILED))
