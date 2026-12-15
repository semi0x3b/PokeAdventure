"""폴짝 달리기 확인(docs/qa/jump-run): 로컬 게임을 WebKit 으로 열어 같은 시험 수첩으로 찍고 잰다.

  python3 browser.py http://127.0.0.1:포트 결과폴더 [yard,run,flow] [마을 id]

yard: 마당 화면 다섯 상태(가구 안내 글·꾸미기·잡기 한도·시간 한도·빈 마당)의 버튼 자리. 달리기 버튼이 없는 옛 판에도 돌아 전후를 같은 상태로 찍는다.
run: 달리기 화면 출발선·달리는 중·결과(세로 두 폭과 가로 두 폭), 768×1024 는 「빠르게」를 골라 한 번 더. 단계 버튼이 없는 옛 판에도 돈다.
flow: 놀이 한도 세 경우(없음·잡기만·시간), 친구 고르기, 단계 고르기, 「이전」·☰ 칸, 앱을 떠날 때, 처음부터 다시 할 때 기록 지우기.
결과는 결과폴더의 png 와 report.json. flow 에서 하나라도 어긋나면 종료 코드 1.
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1].rstrip('/'), Path(sys.argv[2])
PARTS = sys.argv[3].split(',') if len(sys.argv) > 3 else ['yard', 'run', 'flow']
THEME = sys.argv[4] if len(sys.argv) > 4 else 'forest'
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
PIN = '4827'
NAME = '시험 수첩'
YARD = [25, 39, 52, 54]
PORTRAIT = {'768x1024': dict(viewport={'width': 768, 'height': 1024}, device_scale_factor=2),
            '390x844': dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3)}
LANDSCAPE = {'1024x768': dict(viewport={'width': 1024, 'height': 768}, device_scale_factor=2),
             '844x390': dict(viewport={'width': 844, 'height': 390}, device_scale_factor=3)}

RESET = """async ({name, pin, theme, caughtMax, limit, yard}) => {
  const choice = await GameStorage.authenticate('register', name, pin, true);
  if (choice?.start) choice.start(limit.mode, limit.amount);
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  const caught = POKEMON.map(p => p.id).filter(id => id <= caughtMax);
  GameStorage.update({caught, companions: [1, 4], companion: 1, yard: yard.length ? [1, 4, 7, 12, 35, 39] : [],
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  if (theme !== 'meadow') {
    const patch = GameRules.openYard(GameStorage.state, theme);
    if (patch) GameStorage.update(patch, true);
    GameStorage.update(YardScene.yardPatch(GameStorage.state, theme, yard), true);
  }
  return GameStorage.state.playLimit?.mode || 'none';
}"""
# 화면에 보이는 버튼·글 상자(겹침 검수용)
BOXES = """(selector) => ({screen: document.body.dataset.screen, scrollH: document.documentElement.scrollHeight, innerH: innerHeight,
  scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
  boxes: Array.from(document.querySelectorAll(selector)).filter(n => n.offsetParent !== null && !n.hidden && !n.dataset.yardId && getComputedStyle(n).visibility !== 'hidden')
    .map(n => { const r = n.getBoundingClientRect(); return {label: (n.getAttribute('aria-label') || n.textContent.trim().replace(/\\s+/g, ' ')).slice(0, 24), cls: n.className.split(' ').slice(-1)[0],
      x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)}; })})"""
YARD_BOXES = '.yard-screen button, .yard-screen .yard-decorate-note, .topbar button, .play-limit-status'
JUMP_BOXES = '.jump-screen button, .jump-title, .jump-count, .jump-level, .jump-card, .jump-hint, .topbar button, .play-limit-status'
# 장애물 한가운데에 맞춰 뛰는 손(시험용). stopAt 개를 넘으면 그만 눌러 부딪힌다.
BOT = """(stopAt) => { clearInterval(window.__bot); window.__bot = setInterval(() => {
  const s = JumpRun.current(); if (!s || s.phase !== 'running' || s.cleared >= stopAt) return;
  const next = s.run.obstacles.find(o => !o.passed);
  if (next && s.run.jumpAt === null && next.x - s.run.distance <= JumpRun.speedAt(s.run.cleared, s.run.level) * JumpRun.RULES.AIR_TIME / 2)
    document.body.dispatchEvent(new KeyboardEvent('keydown', {key: ' ', bubbles: true}));
}, 8); }"""
# 이번 놀이의 남은 시간을 ms 만 남긴다(시간 한도 시험을 한도 직전에서 시작한다).
LEAVE_TIME = """(ms) => { const limit = GameStorage.state.playLimit; GameStorage.addPlayTime(limit.id, GameRules.playTimeLeft(limit) - ms); return GameRules.playTimeLeft(GameStorage.state.playLimit); }"""
# 길 띠·달리는 친구·버튼 자리(가로 화면에서 겹치는지)
LANE = """() => { const s = JumpRun.current(); const lane = document.querySelector('.jump-lane').getBoundingClientRect(); const actions = document.querySelector('.jump-actions').getBoundingClientRect();
  const count = document.querySelector('.jump-count').getBoundingClientRect();
  return {tile: s.view.tile, laneTop: s.view.laneTop, laneBottom: s.view.laneTop + s.view.tile * 3, runnerX: s.view.runnerX, canvasTop: Math.round(lane.top), actionsTop: Math.round(actions.top), countBottom: Math.round(count.bottom)}; }"""
# 달리는 중: 지금 판의 단계·속도와, 단계 이름 표시·단계 버튼이 보이는지
LEVEL_RUNNING = """() => { const s = JumpRun.current(); const level = document.querySelector('.jump-level'); const buttons = document.querySelector('.jump-levels');
  return {level: s.run.level, speed: JumpRun.speedAt(s.run.cleared, s.run.level), label: level.textContent, shown: level.offsetParent !== null, buttons: buttons.offsetParent !== null}; }"""

RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': detail})
    print(('통과  ' if ok else '어긋남 ') + name + (f' — {detail}' if detail else ''))


def setup(browser, options, caught_max=251, limit=None, yard=YARD, reduced=True):
    context = browser.new_context(**options, reduced_motion='reduce' if reduced else 'no-preference', has_touch=True)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.goto(URL + '/', wait_until='domcontentloaded')
    page.wait_for_function('() => window.GameStorage && window.YardScene && window.POKEMON')
    page.evaluate(RESET, {'name': NAME, 'pin': PIN, 'theme': THEME, 'caughtMax': caught_max, 'limit': limit or {'mode': 'none', 'amount': 0}, 'yard': list(yard)})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()
    page.wait_for_timeout(500)
    return context, page, errors


def open_yard(page, settle=2500):
    page.locator('.title-menu [data-action=yard]').click()
    page.locator('.yard-list').wait_for()
    page.wait_for_timeout(400)
    page.locator(f'[data-yard-theme={THEME}]').first.click()
    page.locator('.yard-screen').wait_for()
    page.wait_for_timeout(settle)


def open_jump(page):
    open_yard(page, 800)
    page.locator('[data-yard-action=jump]').click()
    page.locator('.jump-screen').wait_for()
    page.wait_for_timeout(1200)


def screen(page):
    return page.evaluate('() => document.body.dataset.screen')


# 상태: 가구 안내 글이 보이는 1세대 / 꾸미기 버튼이 보이는 2세대 / 잡기 한도만 건 놀이 / 시간 한도 / 빈 마당
YARD_STATES = {
    'note': dict(caught_max=100),
    'decorate': dict(),
    'catches': dict(limit={'mode': 'catches', 'amount': 3}),
    'time': dict(limit={'mode': 'time', 'amount': 10}),
    'empty': dict(yard=()),
}


def part_yard(browser, report):
    for device, options in PORTRAIT.items():
        for label, state in YARD_STATES.items():
            context, page, errors = setup(browser, options, **state)
            open_yard(page)
            name = f'yard-{label}-{device}'
            page.screenshot(path=OUT / f'{name}.png')
            report[name] = page.evaluate(BOXES, YARD_BOXES)
            report[name]['errors'] = errors
            context.close()


def part_run(browser, report):
    for device, options in {**PORTRAIT, **LANDSCAPE}.items():
        context, page, errors = setup(browser, options)
        open_jump(page)

        def shot(tag):
            name = f'run-{tag}-{device}'
            page.screenshot(path=OUT / f'{name}.png')
            report[name] = page.evaluate(BOXES, JUMP_BOXES)
            report[name]['lane'] = page.evaluate(LANE)

        def play(suffix=''):
            page.evaluate(BOT, 3)
            page.locator('[data-jump-action=start]').click()
            page.wait_for_function('() => { const s = JumpRun.current(); return s.run.jumpAt !== null && JumpRun.jumpHeight(s.run) > 1.6; }', timeout=20000)
            shot('running' + suffix)
            page.wait_for_function("() => JumpRun.current().phase === 'result'", timeout=40000)
            page.wait_for_timeout(400)
            shot('result' + suffix)

        shot('ready')
        play()
        if device == '768x1024' and page.locator('[data-jump-level=fast]').count():
            page.locator('[data-jump-level=fast]').click()
            play('-fast')
        report[f'run-{device}-errors'] = errors
        context.close()


def part_flow(browser):
    pad = PORTRAIT['768x1024']
    phone = PORTRAIT['390x844']

    # 1. 한도 없음: 마당의 버튼으로 열고, 「이전」은 그 마당으로, ☰ 에는 「내 마당」 칸이 없다.
    context, page, errors = setup(browser, pad)
    open_jump(page)
    check('한도 없음: 마당 버튼이 달리기 화면을 연다', screen(page) == 'jump')
    page.locator('#menu-button').click()
    page.locator('.menu-grid').wait_for()
    tiles = page.evaluate("() => Array.from(document.querySelectorAll('.menu-tile')).map(n => n.textContent.trim())")
    check('☰ 칸에 「내 마당」이 없다(「이전」과 같은 곳)', '내 마당' not in tiles and '처음 화면' in tiles, ', '.join(tiles))
    page.keyboard.press('Escape')
    page.wait_for_timeout(300)
    # 달리는 중에는 위쪽 버튼이 안 보이고 화면을 눌러 뛴다.
    page.locator('[data-jump-action=start]').click()
    page.wait_for_timeout(300)
    hidden = page.evaluate("() => ['#home-button', '#menu-button'].map(id => getComputedStyle(document.querySelector(id)).visibility)")
    check('달리는 중에는 「이전」·☰ 가 안 보인다', hidden == ['hidden', 'hidden'], str(hidden))
    page.mouse.click(400, 300)
    page.wait_for_timeout(120)
    check('화면을 누르면 뛴다', page.evaluate('() => JumpRun.current().run.jumpAt !== null'))
    # 앱을 떠나면 그 판은 거기서 끝난다.
    page.evaluate("() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => true}); document.dispatchEvent(new Event('visibilitychange')); }")
    check('앱을 떠나면 그 판이 끝난다', page.evaluate("() => JumpRun.current().phase") == 'result')
    page.evaluate("() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }")
    page.wait_for_timeout(300)
    page.locator('#home-button').click()
    page.wait_for_timeout(600)
    check('「이전」은 그 마당으로 간다', screen(page) == 'yard' and page.locator('.yard-screen').count() == 1, screen(page))
    check('한도 없음: 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 2. 잡기 한도만: 버튼이 잠기고, 눌러도 열리지 않고 까닭을 말한다.
    context, page, errors = setup(browser, phone, limit={'mode': 'catches', 'amount': 3})
    open_yard(page, 800)
    button = page.locator('[data-yard-action=jump]')
    check('잡기 한도: 버튼이 잠긴 모양이다', 'is-locked' in button.get_attribute('class'), button.get_attribute('aria-label'))
    button.click()
    page.wait_for_timeout(600)
    said = page.evaluate("() => document.querySelector('.yard-line')?.textContent.trim() || ''")
    check('잡기 한도: 눌러도 마당 그대로', screen(page) == 'yard')
    check('잡기 한도: 까닭을 말한다', '쉬는 날' in said, said)
    page.screenshot(path=OUT / 'flow-catches-tapped-390x844.png')
    # 주소·화면 전환으로도 열리지 않는다(달리기 화면 첫머리에서 한 번 더 막는다).
    check('잡기 한도: 규칙 함수가 잠근다', page.evaluate('() => GameRules.jumpRunLocked(GameStorage.state.playLimit)'))
    check('잡기 한도: 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 3. 시간 한도, 달리는 중에 끝남: 도착 깃발 → 「도착!」 결과 → 쉼 화면.
    context, page, errors = setup(browser, pad, limit={'mode': 'time', 'amount': 10})
    open_jump(page)
    check('시간 한도: 달리기 화면이 열린다', screen(page) == 'jump')
    page.evaluate(BOT, 999)
    left = page.evaluate(LEAVE_TIME, 5000)
    page.locator('[data-jump-action=start]').click()
    page.wait_for_function('() => JumpRun.current().flagX !== null', timeout=15000)
    state = page.evaluate("() => ({screen: document.body.dataset.screen, phase: JumpRun.current().phase, left: GameRules.playTimeLeft(GameStorage.state.playLimit)})")
    check('시간 한도: 시간이 끝나도 달리는 중에는 쉬지 않고 깃발을 세운다', state['screen'] == 'jump' and state['phase'] == 'running' and state['left'] == 0, f'남긴 시간 {left}ms, {state}')
    page.wait_for_function("() => JumpRun.current()?.phase === 'result'", timeout=15000)
    card = page.locator('.jump-card').text_content()
    outcome = page.evaluate('() => JumpRun.current().outcome')
    check('시간 한도: 깃발에 닿으면 「도착!」 결과', outcome == 'finish' and '도착!' in card, card)
    check('시간 한도: 결과를 보여 주는 동안은 달리기 화면', screen(page) == 'jump')
    page.screenshot(path=OUT / 'flow-time-finish-768x1024.png')
    page.wait_for_function("() => document.body.dataset.screen === 'rest'", timeout=20000)
    check('시간 한도: 결과 뒤에 쉼 화면', True)
    check('시간 한도: 쉼 화면에서 달리기 화면이 정리된다', page.evaluate('() => JumpRun.current()') is None)
    page.screenshot(path=OUT / 'flow-time-rest-768x1024.png')
    check('시간 한도(달리는 중): 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 4. 시간 한도, 출발선에서 끝남: 바로 쉼 화면.
    context, page, errors = setup(browser, phone, limit={'mode': 'time', 'amount': 10})
    open_jump(page)
    page.evaluate(LEAVE_TIME, 1500)
    page.wait_for_function("() => document.body.dataset.screen === 'rest'", timeout=8000)
    check('시간 한도: 출발선에서 시간이 끝나면 바로 쉼 화면', True)
    check('시간 한도(출발선): 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 5. 친구 고르기: 이 마당 친구가 먼저, 고르면 바뀌고 다음에도 그 친구. 처음부터 다시 하면 기록이 지워진다.
    context, page, errors = setup(browser, phone)
    open_jump(page)
    first = page.evaluate('() => JumpRun.current().runnerId')
    check('처음 달릴 친구는 이 마당의 첫 친구', first == YARD[0], str(first))
    page.locator('[data-jump-action=friend]').click()
    page.locator('.party-picker').wait_for()
    title = page.locator('#modal-title').text_content()
    order = page.evaluate("() => Array.from(document.querySelectorAll('[data-jump-pick]')).slice(0, 6).map(n => Number(n.dataset.jumpPick))")
    check('친구 고르기: 이 마당 친구가 먼저, 나머지는 도감 순', order == YARD + [1, 2], f'{title} {order}')
    page.wait_for_timeout(600)
    page.screenshot(path=OUT / 'flow-friend-390x844.png')
    page.locator('.name-search input').fill('꼬부')
    page.wait_for_timeout(300)
    shown = page.evaluate("() => Array.from(document.querySelectorAll('[data-jump-pick]')).filter(n => !n.hidden && n.offsetParent !== null).map(n => n.textContent.trim())")
    check('친구 고르기: 이름 찾기', shown == ['꼬부기'], str(shown))
    page.locator('[data-jump-pick="7"]').click()
    page.wait_for_timeout(400)
    after = page.evaluate("() => ({runner: JumpRun.current().runnerId, modal: Boolean(document.querySelector('#modal-root')?.firstChild), label: document.querySelector('[data-jump-action=friend]').getAttribute('aria-label')})")
    check('친구 고르기: 고르면 창이 닫히고 달릴 친구가 바뀐다', after['runner'] == 7 and not after['modal'], str(after))
    page.locator('#home-button').click()
    page.wait_for_timeout(500)
    page.locator('[data-yard-action=jump]').click()
    page.locator('.jump-screen').wait_for()
    check('다시 열어도 지난번 친구', page.evaluate('() => JumpRun.current().runnerId') == 7)
    page.evaluate(BOT, 2)
    page.locator('[data-jump-action=start]').click()
    page.wait_for_function("() => JumpRun.current().phase === 'result'", timeout=40000)
    key = 'pokemon-adventure:jump-run:' + NAME
    saved = page.evaluate('(key) => JSON.parse(localStorage.getItem(key))', key)
    check('최고 기록은 기기에만 남는다', saved == {'best': 2, 'runner': 7, 'played': True, 'level': 'slow'}, json.dumps(saved))
    check('수첩 기록에는 달리기 칸이 없다', page.evaluate("() => !JSON.stringify(GameStorage.state).includes('jump')"))
    page.evaluate('(pin) => GameStorage.reset(pin)', PIN)
    page.wait_for_timeout(500)
    check('처음부터 다시 하면 달리기 기록도 지운다', page.evaluate('(key) => localStorage.getItem(key)', key) is None)
    check('친구 고르기: 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 6. 단계 고르기: 처음은 「천천히」, 고르면 그 단계로 달리고 다음에도 그 단계. 달리는 중·결과에 단계 이름이 보인다.
    context, page, errors = setup(browser, phone)
    open_jump(page)
    key = 'pokemon-adventure:jump-run:' + NAME
    pressed = "() => Array.from(document.querySelectorAll('[data-jump-level]')).map(n => [n.textContent.trim(), n.getAttribute('aria-pressed'), n.classList.contains('active')])"
    check('단계: 버튼 셋, 처음은 「천천히」', page.evaluate(pressed) == [['천천히', 'true', True], ['보통', 'false', False], ['빠르게', 'false', False]], str(page.evaluate(pressed)))
    check('단계: 처음 달리는 판은 「천천히」 빠르기', page.evaluate("() => { const s = JumpRun.current(); return s.level === 'slow' && s.run.level === 'slow'; }"))
    page.locator('[data-jump-level=fast]').click()
    page.wait_for_timeout(200)
    check('단계: 「빠르게」를 고르면 그것만 눌린 모양', page.evaluate(pressed) == [['천천히', 'false', False], ['보통', 'false', False], ['빠르게', 'true', True]], str(page.evaluate(pressed)))
    check('단계: 고른 단계를 기기에 기억한다', page.evaluate('(key) => JSON.parse(localStorage.getItem(key)).level', key) == 'fast')
    page.evaluate(BOT, 1)
    page.locator('[data-jump-action=start]').click()
    page.wait_for_timeout(600)
    running = page.evaluate(LEVEL_RUNNING)
    check('단계: 「빠르게」로 달린다(출발 6칸), 달리는 중 단계 이름이 보이고 고르는 버튼은 없다', running == {'level': 'fast', 'speed': 6, 'label': '빠르게', 'shown': True, 'buttons': False}, str(running))
    page.wait_for_function("() => JumpRun.current().phase === 'result'", timeout=40000)
    card = page.locator('.jump-card').inner_text()
    check('단계: 끝 화면에 단계 이름', '빠르게' in card and '1개 넘었어!' in card, ' / '.join(card.split()))
    check('단계: 끝 화면에서도 고를 수 있다', page.locator('.jump-levels').is_visible())
    page.locator('[data-jump-level=normal]').click()
    page.wait_for_timeout(200)
    check('단계: 끝 화면의 단계 이름은 끝난 판의 것 그대로', '빠르게' in page.locator('.jump-card').inner_text())
    page.locator('#home-button').click()
    page.wait_for_timeout(500)
    page.locator('[data-yard-action=jump]').click()
    page.locator('.jump-screen').wait_for()
    check('단계: 다시 열어도 마지막에 고른 단계', page.evaluate("() => JumpRun.current().level") == 'normal')
    saved = page.evaluate('(key) => JSON.parse(localStorage.getItem(key))', key)
    check('단계: 최고 기록은 단계와 상관없이 하나', sorted(saved.keys()) == ['best', 'level', 'played', 'runner'] and saved['best'] == 1, json.dumps(saved))
    check('단계: 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()

    # 7. 움직임 줄이기를 끄고(보통 움직임) 달려도 오류가 없다.
    context, page, errors = setup(browser, pad, reduced=False)
    open_jump(page)
    page.evaluate(BOT, 12)
    page.locator('[data-jump-action=start]').click()
    page.wait_for_function("() => JumpRun.current().phase === 'result'", timeout=60000)
    check('보통 움직임으로 12개를 넘는다', page.evaluate('() => JumpRun.current().cleared') == 12)
    check('보통 움직임: 콘솔 오류 없음', not errors, '; '.join(errors)[:300])
    context.close()


if __name__ == '__main__':
    report = {}
    with sync_playwright() as p:
        browser = p.webkit.launch()
        if 'yard' in PARTS: part_yard(browser, report)
        if 'run' in PARTS: part_run(browser, report)
        if 'flow' in PARTS: part_flow(browser)
        browser.close()
    report['checks'] = RESULTS
    (OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1))
    failed = [row['name'] for row in RESULTS if not row['ok']]
    print(f'확인 {len(RESULTS)}개, 어긋남 {len(failed)}개')
    sys.exit(1 if failed else 0)
