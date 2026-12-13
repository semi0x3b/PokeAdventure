"""localhost의 메모리 저장 서버에서 보호자 놀이 한도를 WebKit으로 확인한다."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4181/'
assert urlsplit(URL).hostname in ('localhost', '127.0.0.1')
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else None
AUTH = '#auth-form'
CASES = []


def report(name):
    CASES.append(name)
    print(f'통과 {len(CASES)} · {name}', flush=True)


def screen(page, name):
    expect(page.locator('body')).to_have_attribute('data-screen', name, timeout=12000)


def display(page, value=None, ratio=None):
    status = page.locator('#play-limit-status')
    expect(status).to_have_count(1)
    if value is None:
        expect(status).to_be_hidden()
        return
    expect(status).to_be_visible()
    expect(status).to_have_attribute('aria-live', 'off')
    expect(status.locator('.play-limit-value')).to_have_text(value)
    assert status.evaluate('element => getComputedStyle(element).pointerEvents') == 'none'
    actual = status.evaluate('''element => {
        const track = element.querySelector('.play-limit-track');
        return parseFloat(getComputedStyle(track, '::before').width) / track.clientWidth;
    }''')
    assert abs(actual - ratio) < .002, (value, actual, ratio)


def rest_screen(page):
    screen(page, 'rest')
    heading = page.get_by_role('heading', name='조금 쉬고 다시 만나자!', exact=True)
    expect(heading).to_be_visible()
    expect(page.get_by_text('같이 모험해서 즐거웠어.', exact=True)).to_be_visible()
    buttons = page.locator('main button:visible')
    expect(buttons).to_have_text(['다시 놀기', '로그아웃'])
    expect(page.get_by_label('부모님 비밀번호')).to_be_visible()
    expect(page.locator('.topbar')).to_be_hidden()
    display(page)


def click(page, action):
    page.locator(f'[data-action="{action}"]:visible').first.click()


def pin(page, number='2468'):
    for digit in number:
        page.locator(f'{AUTH} [data-pin-key="{digit}"]').click()


def open_device(browser, width=390, height=844, trace_pass=False):
    context = browser.new_context(viewport={'width': width, 'height': height}, service_workers='block', reduced_motion='reduce', has_touch=True)
    context.add_init_script('''(() => {
      let seed = 81267;
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    })()''')
    page = context.new_page()
    if trace_pass:
        # 낱말의 획 채점은 별도 회귀에서 검증한다. 여기서는 결과·도장·선물·다음 낱말의 경계만 검사한다.
        page.route('**/js/guided-tracing.js', lambda route: route.fulfill(
            response=route.fetch(), body=Path('js/guided-tracing.js').read_text() +
            '\nwindow.GuidedTracingPad = {create: () => ({strokes: 1, score: () => ({pass: true}), clear(){}, destroy(){}, replay(){}, resize(){}})};'))
    page.goto(URL)
    # 수첩이 없는 기기: 처음 화면의 「모험 시작」이 바로 새 수첩 만들기를 연다(1.13.0).
    page.locator('.title-scene.is-locked:not([data-waiting=true]) [data-action="start"]').click()
    page.locator('#auth-name').fill('시험수첩')
    pin(page)
    page.locator(f'{AUTH} [type="submit"]').click()
    choose(page, 'none')
    screen(page, 'tutorial')
    page.evaluate('''() => {
        GameStorage.update({ caught: [25, 13], companions: [25, 13], companion: 25,
          seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
          settings: { ...GameRules.ageSettings(6), sound: false, area: 'math' } }, true);
        localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
        localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
    }''')
    page.reload()
    screen(page, 'title')
    return context, page


def usage(page):
    return page.evaluate('GameRules.playLimitUsed(GameStorage.state.playLimit)')


def logout(page):
    if page.locator('body').get_attribute('data-screen') != 'rest':
        click(page, 'settings')
        expect(page.locator('[data-action="play-limit-open"]')).to_have_count(1)
        page.locator('summary', has_text='수첩·안내').click()
    click(page, 'logout')
    screen(page, 'locked')


def sign_in(page, wrong_first=False):
    # 「모험 시작」 → 「누구 수첩을 열까요?」 → 이름 → 비밀번호(1.13.0).
    click(page, 'start')
    click(page, 'notebook-open')
    submit = page.locator(f'{AUTH} [type="submit"]')
    if wrong_first:
        pin(page, '0000')
        submit.click()
        expect(page.locator('#auth-error')).to_have_text('비밀번호가 맞지 않아요.')
        expect(page.locator('.modal--play-limit')).to_have_count(0)
        # 올바른 비밀번호를 입력하기 전에 네 자리 입력을 비운다.
        for _ in range(4):
            page.locator(f'{AUTH} [data-pin-key="erase"]').click()
    pin(page)
    # 같은 제출 버튼에 빠르게 두 번 입력해도 PIN 확인과 저장 화면은 한 번 열린다.
    submit.evaluate('(button) => { button.click(); button.click(); }')
    expect(page.locator('.modal--play-limit')).to_be_visible()
    screen(page, 'locked')
    display(page)


def choose(page, mode, amount=None):
    opening = page.locator('body').get_attribute('data-screen') == 'locked'
    if amount is not None:
        page.locator(f'#play-limit-{mode} input').fill(str(amount))
    page.locator(f'[data-play-mode="{mode}"]').evaluate('(button) => { button.click(); button.click(); }')
    expect(page.locator('.modal--play-limit')).to_have_count(0)
    if not opening:
        return
    # 「모험 시작」으로 연 수첩은 곧바로 지역 고르기에 내린다(1.13.0). 이 검사들은 처음 화면에서 이어 간다.
    page.wait_for_function("() => document.body.dataset.screen !== 'locked'")
    if page.locator('body').get_attribute('data-screen') == 'regions':
        page.locator('#home-button').click()
        screen(page, 'title')


def edit(page, mode, amount=None):
    logout(page)
    sign_in(page)
    choose(page, mode, amount)


def restart_play(page, wrong_first=False):
    rest_screen(page)
    field = page.get_by_label('부모님 비밀번호')
    submit = page.get_by_role('button', name='다시 놀기', exact=True)
    expect(submit).to_be_disabled()
    if wrong_first:
        field.fill('0000')
        submit.click()
        expect(page.locator('#play-rest-error')).to_have_text('비밀번호가 맞지 않아요.')
        expect(field).to_have_value('')
        rest_screen(page)
    field.fill('2468')
    field.press('Enter')
    screen(page, 'title')
    expect(page.locator('#modal-root .modal')).to_have_count(0)


def near_time_limit(page, left=400):
    page.evaluate('''left => {
        const limit = GameStorage.state.playLimit;
        GameStorage.addPlayTime(limit.id, GameRules.playTimeLeft(limit) - left);
    }''', left)


def field(page):
    click(page, 'start')
    screen(page, 'regions')
    page.locator('button[data-region="forest"]').click()
    screen(page, 'field')
    page.evaluate('GameField.setGrassEncounters(false)')


def start_battle(page):
    red = page.locator('[data-field-ball][data-gold="false"]:visible').first
    red.wait_for(state='visible', timeout=8000)
    # 필드의 버튼은 카메라와 함께 움직이므로 키보드 이동 경로로 연다.
    red.dispatch_event('keydown', {'key': 'Enter'})
    expect(page.locator('.gb-art-silhouette')).to_be_visible(timeout=16000)
    name = page.locator('.gb-art-silhouette').evaluate(r'''image => {
      const match = (image.dataset.assetSource || image.src).match(/\/(\d+)\.[a-z]+(?:\?|$)/);
      return POKEMON.find(pokemon => pokemon.id === Number(match[1])).name;
    }''')
    page.locator('.gb-answer').filter(has=page.locator('.gb-answer-label', has_text=name)).first.click()
    page.locator('[data-method="feed"]').click(timeout=12000)


def correct_answer(page):
    prompt = page.locator('.gb-popup:not(.is-closing) [data-question-id]')
    qid = prompt.get_attribute('data-question-id')
    answer = page.evaluate('id => String(QUESTIONS.find(question => question.id === id).answer)', qid)
    for button in page.locator('.gb-popup:not(.is-closing) .gb-answer').all():
        if button.locator('.gb-answer-label').text_content() == answer:
            return qid, button
    raise AssertionError(f'정답 보기가 없는 문제 {qid}')


def set_visible(page, visible):
    # 실제 경과 시간을 쓰되 브라우저의 가시성 수명 주기만 재현한다.
    page.evaluate('''visible => {
      Object.defineProperty(document, 'hidden', {configurable: true, get: () => !visible});
      document.dispatchEvent(new Event('visibilitychange'));
    }''', visible)


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    ctx, phone = open_device(browser)
    assert phone.evaluate('GameStorage.state.playLimit.mode') == 'none'
    display(phone)
    report('새 수첩에서 제한 없음 선택으로 시작')

    logout(phone)
    sign_in(phone, wrong_first=True)
    phone.locator('#play-limit-catches input').fill('0')
    phone.locator('[data-play-mode="catches"]').click()
    expect(phone.locator('#play-limit-error')).to_contain_text('493')
    choose(phone, 'catches', ' ３ ')
    assert phone.evaluate('GameStorage.state.playLimit.amount') == 3 and usage(phone) == 0
    display(phone, '0/3', 0)
    expect(phone.locator('.play-limit-description')).to_have_text('잡은 수 0마리, 목표 3마리')
    report('틀린 PIN·잘못된 수량 거절, 빠른 재입력과 전각 숫자 3 저장')

    field(phone)
    for i in range(3):
        start_battle(phone)
        before = usage(phone)
        for step in range(2):
            qid, answer = correct_answer(phone)
            answer.click()
            if step == 0:
                expect(phone.locator('.gb-popup:not(.is-closing) [data-question-id]')).not_to_have_attribute('data-question-id', qid)
                assert usage(phone) == before
        expect(phone.locator('.go-battle')).to_have_attribute('data-phase', 'caught', timeout=18000)
        assert usage(phone) == i + 1
        display(phone, f'{i + 1}/3', (i + 1) / 3)
        if i < 2:
            click(phone, 'regions')
            screen(phone, 'regions')
            phone.locator('button[data-region="forest"]').click()
            screen(phone, 'field')
        else:
            expect(phone.locator('.gb-result-title')).to_be_visible()
            expect(phone.locator('.gb-result-actions button:visible')).to_have_count(0)
    rest_screen(phone)
    assert phone.evaluate('GameStorage.state.caught.length') == 5
    report('소리를 끄고 세 번 실제 포획. 세 번째 결과 카드 연출 뒤 저절로 쉼')

    phone.reload()
    rest_screen(phone)
    assert usage(phone) == 3
    restart_play(phone, wrong_first=True)
    assert phone.evaluate('GameStorage.state.caught.length') == 5
    display(phone, '0/3', 0)
    phone.reload()
    screen(phone, 'title')
    display(phone, '0/3', 0)
    report('새로고침과 틀린 PIN 뒤엔 계속 쉬고, 맞는 PIN 뒤엔 도감을 유지하고 0/3으로 다시 놂')

    edit(phone, 'time', '75')
    screen(phone, 'title')
    display(phone, '1:15:00', 1)
    expect(phone.locator('.play-limit-description')).to_have_text('남은 시간 1시간 15분 0초')
    near_time_limit(phone, 444000)
    display(phone, '07:24', 444 / (75 * 60))
    report('한 시간 넘는 한도와 분·초 표기를 같은 남은 비율로 표시')

    edit(phone, 'time', '10')
    screen(phone, 'title')
    display(phone, '10:00', 1)
    display(phone, '09:59', 599 / 600)
    assert usage(phone) > 0
    set_visible(phone, False)
    frozen = usage(phone)
    frozen_text = phone.locator('.play-limit-value').text_content()
    phone.wait_for_timeout(1400)
    assert usage(phone) == frozen
    display(phone, frozen_text, 1 - frozen / 600000)
    set_visible(phone, True)
    click(phone, 'settings')
    paused = usage(phone)
    phone.wait_for_timeout(1250)
    assert usage(phone) == paused
    click(phone, 'close-modal')
    phone.reload()
    screen(phone, 'title')
    assert usage(phone) >= paused
    restored = usage(phone)
    seconds = (600000 - restored + 999) // 1000
    display(phone, f'{seconds // 60:02}:{seconds % 60:02}', 1 - restored / 600000)
    report('전경에선 숫자와 바가 함께 감소. 숨김과 부모 확인에서 정지하고 새로고침 뒤 이어 표시')

    logout(phone)
    display(phone)
    locked = phone.evaluate('GameRules.playLimitUsed(JSON.parse(localStorage.getItem("poke-adventure:device-save:v1")).state.playLimit)')
    phone.wait_for_timeout(1150)
    sign_in(phone)
    expect(phone.locator('#play-limit-time input')).to_have_value('10')
    assert phone.evaluate('GameRules.playLimitUsed(JSON.parse(localStorage.getItem("poke-adventure:device-save:v1")).state.playLimit)') == locked
    choose(phone, 'time')
    screen(phone, 'title')
    assert usage(phone) == 0
    report('로그아웃과 비밀번호 확인만으로는 시간이 바뀌지 않고 지난 선택을 누르면 10분부터 시작')

    field(phone)
    near_time_limit(phone)
    rest_screen(phone)
    assert usage(phone) == 600000
    assert phone.locator('#field-canvas').count() == 0
    restart_play(phone)
    display(phone, '10:00', 1)
    report('필드에서 10분 도달 뒤 부모 PIN으로 같은 10분과 가득 찬 막대부터 다시 놂')
    click(phone, 'settings')
    phone.locator('summary', has_text='과목별로 다르게').click()
    click(phone, 'placement-open')
    screen(phone, 'placement')
    expect(phone.locator('.gb-placement .gb-answer').first).to_be_visible()
    near_time_limit(phone)
    phone.wait_for_timeout(580)
    assert usage(phone) == 600000
    screen(phone, 'placement')
    display(phone, '00:00', 0)
    phone.locator('.gb-placement .gb-answer').first.click()
    expect(phone.locator('.gb-answer.is-chosen, .gb-answer.is-right')).to_be_visible()
    rest_screen(phone)
    report('진단에서 도달 후 이미 보이던 보기의 결과만 표시하고 다음 문제 없이 쉼')

    restart_play(phone)
    field(phone)
    start_battle(phone)
    _, answer = correct_answer(phone)
    near_time_limit(phone)
    phone.wait_for_timeout(550)
    assert usage(phone) == 600000
    screen(phone, 'battle')
    display(phone, '00:00', 0)
    answer.click()
    expect(phone.locator('.gb-answer.is-right')).to_be_visible()
    rest_screen(phone)
    assert phone.evaluate('JSON.parse(localStorage.getItem("pokemon-adventure:subject-results:" + GameStorage.user.name)).math.at(-1)') == 1
    report('배틀에서 도달 후 현재 정답 표시와 채점 기록을 저장하고 다음 문제 없이 쉼')

    pad_ctx, pad = open_device(browser, 768, 1024, trace_pass=True)
    edit(pad, 'time', '10')
    pad.evaluate('GameStorage.update({wordsWritten: 4})')
    click(pad, 'wordbook')
    screen(pad, 'wordbook')
    word = pad.locator('.wordbook').get_attribute('data-word-id')
    near_time_limit(pad)
    pad.wait_for_timeout(550)
    pad.locator('[data-wordbook-action="complete"]').click()
    expect(pad.locator('.wordbook-stamp')).to_be_visible()
    expect(pad.locator('.gift-scene')).to_be_visible(timeout=6000)
    expect(pad.locator('.wordbook')).to_have_attribute('data-word-id', word)
    assert pad.evaluate('GameStorage.state.wordsWritten') == 5 and pad.evaluate('GameStorage.state.wordRewards') == 1
    rest_screen(pad)
    report('글자 쓰기에서 도달 후 도장과 선물을 마치고 새 낱말 없이 쉼')

    restart_play(phone)
    click(phone, 'settings')
    click(phone, 'sync-open')
    click(phone, 'sync-code')
    code = phone.locator('.sync-code').inner_text(timeout=10000)
    click(phone, 'close-modal')
    phone.wait_for_timeout(1500)
    set_visible(phone, False)
    prior = usage(phone)
    restart_play(pad)
    edit(pad, 'none')
    click(pad, 'settings')
    click(pad, 'sync-open')
    pad.locator('#sync-join [name="code"]').fill(code)
    pad.locator('#sync-join [type="submit"]').click()
    screen(pad, 'title')
    # 새 기기를 묶으면 먼저 연결돼 있던 수첩의 놀이를 이어 받는다.
    assert pad.evaluate('GameStorage.state.playLimit.mode') == 'time'
    set_visible(phone, True)
    edit(phone, 'time', '10')
    phone.wait_for_timeout(1500)
    set_visible(phone, False)
    assert usage(phone) > 0 and prior > 0
    set_visible(pad, False)
    set_visible(pad, True)
    for _ in range(25):
        if pad.evaluate('GameStorage.state.playLimit?.mode') == 'time' and usage(pad) > 0:
            break
        pad.wait_for_timeout(200)
    assert usage(pad) >= usage(phone)
    received = usage(pad)
    seconds = (600000 - received + 999) // 1000
    display(pad, f'{seconds // 60:02}:{seconds % 60:02}', 1 - received / 600000)
    near_time_limit(pad)
    rest_screen(pad)
    set_visible(phone, True)
    rest_screen(phone)
    assert usage(phone) == usage(pad) == 600000
    report('연결 코드로 묶은 폰·패드가 사용량과 도달 상태를 이어 받음')

    edit(pad, 'catches', '3')
    display(pad, '0/3', 0)
    expect(phone.locator('.play-limit-value')).to_have_text('0/3', timeout=62000)
    screen(phone, 'title')
    display(phone, '0/3', 0)
    assert phone.evaluate('GameStorage.state.playLimit.id') == pad.evaluate('GameStorage.state.playLimit.id')
    report('두 기기 모두 쉰 뒤 패드에서 다시 로그인해 3마리를 고르자 폰도 같은 0/3 놀이를 시작함')
    click(phone, 'dex')
    screen(phone, 'dex')
    target = phone.evaluate('POKEMON.find(p => p.gen === 1 && !GameStorage.state.caught.includes(p.id)).id')
    entry = phone.locator(f'.dex-entry[data-pokemon="{target}"]')
    expect(entry).to_have_class('dex-entry unknown')
    entry.focus()
    progress = phone.locator('.dex-progress b')
    old_count = int(progress.text_content())
    assert pad.evaluate('id => GameStorage.completeCapture(id) && !GameStorage.completeCapture(id)', target)
    expect(progress).to_have_text(str(old_count + 1), timeout=62000)
    expect(entry).not_to_have_class('dex-entry unknown')
    expect(entry).to_be_focused()
    expect(entry.locator('.dex-new')).to_have_count(0)
    display(phone, '1/3', 1 / 3)
    report('자동 도착한 포획으로 열린 도감의 수와 카드, 한도 막대가 바뀌고 초점이 유지됨')

    total = pad.evaluate('GameStorage.state.caught.length')
    click(pad, 'dex')
    click(pad, 'nav-back')
    screen(pad, 'title')
    home_count = pad.locator('.title-trainer > span')
    expect(home_count).to_have_text(f'{total}마리와 모험 중')
    assert phone.evaluate('GameStorage.completeCapture(200)')
    expect(home_count).to_have_text(f'{total + 1}마리와 모험 중', timeout=62000)
    display(pad, '2/3', 2 / 3)
    report('반대 방향 포획도 자동 도착해 열린 처음 화면의 마릿수와 한도 막대를 바꿈')

    click(phone, 'nav-back')
    screen(phone, 'title')
    field(phone)
    start_battle(phone)
    _, answer = correct_answer(phone)
    pad.evaluate('''() => {
        for (const id of [201, 202]) GameStorage.completeCapture(id);
    }''')
    rest_screen(pad)
    expect(phone.locator('.play-limit-value')).to_have_text('4/3', timeout=62000)
    display(phone, '4/3', 1)
    answer.click()
    expect(phone.locator('.gb-answer.is-right')).to_be_visible()
    rest_screen(phone)
    report('받아 합친 수가 목표를 넘으면 막대는 가득 찬 채로 현재 문제 결과까지 표시')

    restart_play(pad)
    edit(pad, 'none')
    screen(pad, 'title')
    assert pad.evaluate('GameStorage.state.playLimit.mode') == 'none'
    display(pad)
    report('부모 재확인으로 한도 해제')

    click(pad, 'settings')
    click(pad, 'play-limit-open')
    pin(pad)
    pad.locator(f'{AUTH} [type="submit"]').click()
    choose(pad, 'catches', 2)
    expect(phone.locator('.play-limit-value')).to_have_text('0/2', timeout=62000)
    assert phone.evaluate('GameStorage.state.playLimit.id') == pad.evaluate('GameStorage.state.playLimit.id')
    assert phone.evaluate('GameStorage.state.playLimit.amount') == 2
    report('패드의 설정에서 바꾼 2마리 한도가 폰에도 같은 놀이로 반영됨')
    ctx.close()
    pad_ctx.close()
    browser.close()

if OUT:
    OUT.write_text(json.dumps(CASES, ensure_ascii=False, indent=2) + '\n')
