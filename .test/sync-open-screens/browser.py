"""localhost 메모리 저장 서버에서 두 WebKit 보관 공간을 묶고, 다른 기기에서 바꾼 기록이 열려 있는 화면에 그대로 보이는지 확인한다.

쓰는 법: PORT=54160 npm start 뒤에  python3 .test/sync-open-screens/browser.py http://127.0.0.1:54160/ [그림 폴더] [--record]
--record: 실패해도 멈추지 않고 끝까지 찍는다(고치기 전 화면을 남길 때).
"""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ARGS = [arg for arg in sys.argv[1:] if not arg.startswith('--')]
URL = ARGS[0] if ARGS else 'http://127.0.0.1:4173/'
assert urlsplit(URL).hostname in ('localhost', '127.0.0.1'), '시험 수첩은 localhost 에서만 만든다'
OUT = Path(ARGS[1]) if len(ARGS) > 1 else None
RECORD = '--record' in sys.argv
NAME, PIN = '시험 수첩', '2468'
SIZES = {'pad': (768, 1024, 2), 'phone': (390, 844, 3)}
RESULTS = []

SETUP = """async ({name, pin, caught}) => {
  await GameStorage.authenticate('register', name, pin);
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught, companions: [25], companion: 25, yard: [25], seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: {sound: false, ...GameRules.ageSettings(7)}}, true);
}"""
DAY = "(back => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date(Date.now() - back * 86400000)))"


def open_device(browser, kind, caught):
    width, height, scale = SIZES[kind]
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=scale, has_touch=True, service_workers='block')
    page = context.new_page()
    page.goto(URL, wait_until='domcontentloaded')
    page.wait_for_function("window.GameStorage && document.body.dataset.screen === 'locked'")
    page.evaluate(SETUP, {'name': NAME, 'pin': PIN, 'caught': caught})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()
    return page


def change(page, script):
    """다른 기기에서 기록을 바꾸고 서버에 올린다(올리기가 끝날 때까지 기다림)."""
    page.evaluate("async () => { const day = %s; %s; await DeviceSync.syncNow(); }" % (DAY, script))


def came_back(page):
    """화면으로 돌아왔을 때처럼 서버 기록을 받게 한다(js/device-sync.js visibilitychange)."""
    page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")


def check(label, page, kind, test):
    try:
        test()
        RESULTS.append({'확인': label, '기기': kind, '결과': '통과'})
    except AssertionError as error:
        RESULTS.append({'확인': label, '기기': kind, '결과': '실패', '내용': str(error).splitlines()[0][:160]})
        if not RECORD:
            raise
    print(json.dumps(RESULTS[-1], ensure_ascii=False), flush=True)
    if OUT:
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / f'{len(RESULTS):02d}-{kind}-{label}.png'))


def home(page):
    for _ in range(5):
        if page.locator('body').get_attribute('data-screen') == 'title':
            break
        page.locator('#home-button').click()
        page.wait_for_timeout(1300)
    page.locator('.title-menu').wait_for()
    page.wait_for_timeout(1200)


def scenario(browser, watcher_kind, actor_kind):
    base = [25] + list(range(1, 24))
    watcher = open_device(browser, watcher_kind, base + list(range(26, 34)))
    actor = open_device(browser, actor_kind, base)
    code = watcher.evaluate("async () => (await DeviceSync.createCode()).code")
    actor.evaluate("async code => { await DeviceSync.join(code); }", code)
    watcher.evaluate("async () => { await DeviceSync.syncNow(); }")
    card = watcher.locator('.title-scene .stamp-card')
    board = watcher.locator('.modal--stamps')

    # 1) 수첩을 열자마자 저절로 뜬 도장판: 다른 기기에서 고른 오늘 기분이 늦게 도착해도 스티커가 붙고 스스로 닫힌다.
    change(actor, "GameStorage.update({moods: {[day(0)]: 'joy'}})")
    watcher.evaluate("name => localStorage.removeItem('pokemon-adventure:stamp-board:' + name)", NAME)

    def slow(route):
        if route.request.method == 'GET':
            watcher.wait_for_timeout(1200)
        route.continue_()
    watcher.route('**/api/sync', slow)
    watcher.reload(wait_until='domcontentloaded')
    expect(watcher.locator('.modal--stamps.stamp-auto')).to_be_visible(timeout=8000)

    def auto_board():
        expect(board.locator('.stamp-badge.today .stamp-mood')).to_be_visible(timeout=8000)
        expect(board.locator('.mood-pick.on')).to_have_attribute('data-mood', 'joy')
        expect(board).to_have_count(0, timeout=9000)
        expect(card).to_have_attribute('aria-label', '출석 도장 5개 중 1개, 오늘 기분 기쁨')
    check('저절로 뜬 도장판', watcher, watcher_kind, auto_board)
    watcher.unroute('**/api/sync')
    if board.count():
        watcher.keyboard.press('Escape')
    watcher.wait_for_timeout(600)

    # 2) 처음 화면 출석 카드: 손대지 않고 기다리기만 한다(올리기 20초 + 받기 30초 주기).
    actor.evaluate("() => { const day = %s; GameStorage.update({stamps: [...GameStorage.state.stamps, day(1)], moods: {...GameStorage.state.moods, [day(0)]: 'calm'}}); GameStorage.completeCapture(40); }" % DAY)

    def title_card():
        expect(card).to_have_attribute('aria-label', '출석 도장 5개 중 2개, 오늘 기분 편안함', timeout=65000)
        expect(watcher.locator('.title-trainer > span')).to_have_text('33마리와 모험 중')
    check('처음 화면 출석 카드', watcher, watcher_kind, title_card)

    # 3) 열어 둔 도장판 창.
    card.click()
    expect(board).to_be_visible()
    watcher.wait_for_timeout(500)
    change(actor, "GameStorage.update({stamps: [...GameStorage.state.stamps, day(2)], moods: {...GameStorage.state.moods, [day(0)]: 'sad'}})")
    came_back(watcher)

    def open_board():
        expect(board.locator('.stamp-badge.collected')).to_have_count(3)
        expect(board.locator('.mood-pick.on')).to_have_attribute('data-mood', 'sad')
    check('열어 둔 도장판', watcher, watcher_kind, open_board)
    watcher.keyboard.press('Escape')
    watcher.wait_for_timeout(500)

    # 4) 열어 둔 설정 창: 펼쳐 둔 「과목별로 다르게」는 그대로, 나이만 바뀐다.
    watcher.locator('[data-action=settings]:visible').first.click()
    settings = watcher.locator('.modal--settings')
    settings.locator('details[data-group=subjects] summary').click()
    change(actor, "GameStorage.update({settings: GameRules.ageSettings(5)}, true)")
    came_back(watcher)

    def open_settings():
        expect(settings.locator('button[data-age].active')).to_have_text('5세')
        expect(settings.locator('details[data-group=subjects]')).to_have_attribute('open', '')
    check('열어 둔 설정 창', watcher, watcher_kind, open_settings)

    # 5) 다른 기기와 같이 하기 창의 상태 줄: 끊기면 안내, 다시 이어지면 맞춘 시각.
    settings.locator('[data-action=sync-open]').click()
    line = watcher.locator('#sync-status')

    def status_line():
        expect(line).to_contain_text('에 맞췄어요')
        watcher.context.set_offline(True)
        came_back(watcher)
        expect(line).to_have_text('인터넷에 연결되면 다른 기기와 맞춰요. 이 기기에는 그대로 저장돼요.')
        watcher.context.set_offline(False)
        came_back(watcher)
        expect(line).to_contain_text('에 맞췄어요')
    check('연결 상태 줄', watcher, watcher_kind, status_line)
    watcher.context.set_offline(False)
    watcher.keyboard.press('Escape')
    watcher.wait_for_timeout(500)

    # 6) 열어 둔 도감의 「같이 다닐 친구」 줄.
    watcher.locator('.title-menu [data-action=dex]').click()
    watcher.locator('.dex-screen').wait_for()
    watcher.wait_for_timeout(1200)
    change(actor, "GameStorage.update({companions: [4], companion: 4}, true)")
    came_back(watcher)
    check('열어 둔 도감 친구 줄', watcher, watcher_kind,
          lambda: expect(watcher.locator('.dex-friends [data-party-slot="0"] strong')).to_have_text('파이리'))
    home(watcher)

    # 7) 글자 쓰기의 선물 칸.
    watcher.locator('.title-menu [data-action=wordbook]').click()
    balls = watcher.locator('#wordbook-gift-balls')
    balls.wait_for()
    watcher.wait_for_timeout(1500)
    change(actor, "GameStorage.update({wordsWritten: GameStorage.state.wordsWritten + 3})")
    came_back(watcher)
    check('글자 쓰기 선물 칸', watcher, watcher_kind,
          lambda: expect(balls).to_have_attribute('aria-label', '포켓몬 선물까지 2번 남았어요'))
    home(watcher)

    # 8) 풀밭 마당 안(1.12.0 부터 맞춰지던 화면이 그대로인지).
    watcher.locator('.title-menu [data-action=yard]').click()
    watcher.locator('[data-yard-theme=meadow]').click()
    watcher.locator('.yard-screen').wait_for()
    watcher.wait_for_timeout(1200)
    change(actor, "GameStorage.update({yard: [25, 1, 4]}, true)")
    came_back(watcher)
    check('마당 안 친구', watcher, watcher_kind, lambda: expect(watcher.locator('.yard-screen .yard-pokemon')).to_have_count(3))

    # 9) 마을 고르기의 열쇠 수(1.10.4 부터 맞춰지던 화면이 그대로인지). 다른 기기가 열 마리를 더 만나 열쇠 하나가 는다.
    watcher.locator('#home-button').click()
    key_count = watcher.locator('.yard-key-count')
    key_count.wait_for()
    keys_before = int(key_count.inner_text().strip())
    change(actor, """const fresh = POKEMON.filter(p => p.gen === 1 && p.tier !== 'legend' && !GameStorage.state.caught.includes(p.id)).slice(0, 10).map(p => p.id);
      GameStorage.update({caught: [...GameStorage.state.caught, ...fresh]})""")
    came_back(watcher)
    check('마을 고르기 열쇠 수', watcher, watcher_kind,
          lambda: expect(key_count).to_have_attribute('aria-label', f'마당 열쇠 {keys_before + 1}개', timeout=8000))

    # 10) 가구 가게의 별(1.12.0 부터 맞춰지던 화면이 그대로인지). 다른 기기가 2세대를 열고 한 마리를 배우며 잡아 별 2개를 번다.
    change(actor, """const rest = POKEMON.filter(p => p.gen === 1 && p.tier !== 'legend' && !GameStorage.state.caught.includes(p.id)).map(p => p.id);
      GameStorage.update({caught: [...GameStorage.state.caught, ...rest]})""")
    came_back(watcher)
    watcher.locator('[data-yard-theme=meadow]').click()
    watcher.locator('[data-yard-action=decorate]').click(timeout=8000)
    watcher.get_by_role('button', name='가구 가게').click()
    shop_stars = watcher.locator('.furniture-heading .furniture-stars')
    expect(shop_stars).to_have_text('0별')
    change(actor, "GameStorage.completeCapture(152, {learned: true})")
    came_back(watcher)
    check('가구 가게 별', watcher, watcher_kind, lambda: expect(shop_stars).to_have_text('2별', timeout=8000))
    home(watcher)

    # 11) 놀이 한도(1.11.9 부터 맞춰지던 표시가 그대로인지). 다른 기기에서 부모가 두 마리 한도를 정하고, 두 마리를 잡고, 다시 놀기를 누른다.
    limit_value = watcher.locator('#play-limit-status .play-limit-value')
    change(actor, "(await GameStorage.confirmPlayLimit('%s')).start('catches', 2)" % PIN)
    came_back(watcher)
    check('놀이 한도 표시', watcher, watcher_kind, lambda: expect(limit_value).to_have_text('0/2', timeout=8000))
    change(actor, "GameStorage.completeCapture(153)")
    came_back(watcher)
    check('놀이 한도 잡은 수', watcher, watcher_kind, lambda: expect(limit_value).to_have_text('1/2', timeout=8000))
    change(actor, "GameStorage.completeCapture(154)")
    came_back(watcher)
    check('놀이 한도에 닿아 쉼', watcher, watcher_kind, lambda: expect(watcher.locator('body')).to_have_attribute('data-screen', 'rest', timeout=8000))
    change(actor, "await GameStorage.restartPlayLimit('%s')" % PIN)
    came_back(watcher)

    def play_again():
        expect(watcher.locator('body')).to_have_attribute('data-screen', 'title', timeout=8000)
        expect(limit_value).to_have_text('0/2')
    check('다른 기기에서 다시 놀기', watcher, watcher_kind, play_again)
    watcher.context.close()
    actor.context.close()


with sync_playwright() as playwright:
    if OUT:
        OUT.mkdir(parents=True, exist_ok=True)
    browser = playwright.webkit.launch()
    scenario(browser, 'pad', 'phone')
    scenario(browser, 'phone', 'pad')
    browser.close()
failed = [row for row in RESULTS if row['결과'] != '통과']
print(f'통과 {len(RESULTS) - len(failed)} · 실패 {len(failed)}')
if OUT:
    (OUT / 'result.json').write_text(json.dumps(RESULTS, ensure_ascii=False, indent=1))
sys.exit(1 if failed and not RECORD else 0)
