"""수학 단계(1.19.0) 화면을 WebKit 으로 찍고 잰다. 로컬 시험 수첩만 쓴다.
사용: python3 .test/math-steps/browser.py <주소> <결과 폴더> <settings|questions|joins|result|rotate|flow|sync|first> [크기,크기…]
주소는 빌드 결과를 띄운 것: npm run build && SERVE_DIST=1 PORT=4510 npm start"""
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault('PW_TEST_SCREENSHOT_NO_FONTS_READY', '1')
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_button, answer_shadow, encounter, screen, sign_in

# 1.18.2 처럼 단계가 없는 앱을 같은 상태로 찍을 때는 BEFORE=1 (찍고 재기만 한다).
NEW = not os.environ.get('BEFORE')
SIZES = [(390, 664), (390, 844), (844, 390), (667, 331), (768, 1024), (768, 964), (1024, 768), (1024, 708), (1180, 820)]
MIXED = {'mathAge': 5, 'mathStep': 2, 'koreanAge': 6, 'englishAge': 5, 'creativeAge': 7}
# 창 스크롤, 글자 넘침(칸 밖), 가려진 글자(글자 가운데를 눌렀을 때 다른 것이 나옴), 작은 버튼, 화면 밖 버튼.
MEASURE = '''() => {
  const modal = document.querySelector('.modal');
  const shown = element => element.getClientRects().length > 0 && !element.closest('details:not([open]) > :not(summary)');
  const textRects = [...document.querySelectorAll('.modal h2, .modal h3, .modal button, .modal output span, .setting-more-note, .setting-more-title, .tutorial-pick button, .tutorial-pick h2, .tutorial-pick output span')].filter(shown);
  const overflowing = [], covered = [];
  for (const element of textRects) {
    const range = document.createRange(); range.selectNodeContents(element);
    const text = range.getBoundingClientRect(), box = element.getBoundingClientRect(), name = element.textContent.trim().slice(0, 14);
    if (!text.width || !name) continue;
    if (element.tagName === 'BUTTON' && (text.left < box.left - 1 || text.right > box.right + 1)) overflowing.push(name);
    if (text.left < -1 || text.right > innerWidth + 1) overflowing.push('화면 밖 ' + name);
    const frame = modal?.getBoundingClientRect() || { top: 0, bottom: innerHeight };
    const y = text.top + text.height / 2;
    if (y < frame.top + 4 || y > Math.min(frame.bottom, innerHeight) - 4) continue;
    for (const x of [text.left + 3, text.left + text.width / 2, text.right - 3]) {
      const hit = document.elementFromPoint(x, y);
      if (hit && !element.contains(hit) && !hit.contains(element)) { covered.push(name + ' ← ' + (hit.textContent.trim().slice(0, 8) || hit.className)); break; }
    }
  }
  const cut = [...document.querySelectorAll('.tutorial-pick button, .tutorial-pick h2')].filter(shown).filter(b => { const r = b.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight + 1; }).map(b => b.textContent.trim());
  const small = [...document.querySelectorAll('.modal button, .tutorial-pick button')].filter(shown).filter(b => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map(b => b.textContent.trim());
  return { page: document.scrollingElement.scrollHeight - innerHeight, scroll: modal ? modal.scrollHeight - modal.clientHeight : 0, overflowing, covered, small, cut };
}'''
QUESTION_MEASURE = '''() => {
  const card = document.querySelector('.go-battle .gb-card'), answers = [...document.querySelectorAll('.go-battle .gb-answer')].map(b => b.getBoundingClientRect());
  const art = document.querySelector('.go-battle .gb-count, .go-battle .gb-split, .go-battle .gb-sum');
  const clip = art?.closest('.gb-art, .gb-question-art, .gb-card'), a = art?.getBoundingClientRect(), c = clip?.getBoundingClientRect();
  return { page: document.scrollingElement.scrollHeight - innerHeight, card: card.scrollHeight - card.clientHeight,
    answersInside: answers.every(r => r.top >= 0 && r.bottom <= innerHeight + .5 && r.right <= innerWidth + .5), smallest: Math.round(Math.min(...answers.map(r => Math.min(r.width, r.height)))),
    artInside: a ? a.top >= c.top - 1 && a.bottom <= c.bottom + 1 && a.left >= c.left - 1 && a.right <= c.right + 1 : null,
    overflowing: [...document.querySelectorAll('.go-battle .gb-answer')].some(b => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1),
    hint: document.querySelector('.go-battle .gb-hint, .go-battle [class*=hint]')?.textContent.trim() || '' };
}'''


def start(playwright, url, size, settings, target=10):
    browser = playwright.webkit.launch()
    _, page = sign_in(browser, url, size, 81267, target)
    page.evaluate('settings => GameStorage.update({ settings: { area: "mixed", sound: false, ...settings } }, true)', settings)
    page.reload(wait_until='domcontentloaded')
    screen(page, 'title')
    page.wait_for_timeout(1500)
    return browser, page


# 화면 글과 읽어 주는 말(aria-label 등)에 나오면 안 되는 수학 단계 말(2026-12-21 세미 님 「그냥 나이만 남겨」).
STEP_WORDS = r'가르기|모으기|10 만들기|\d+까지|한 단계|세에서'


def only_ages(page):
    words = page.evaluate('''() => [document.querySelector('.modal, .tutorial-pick').innerText, ...[...document.querySelectorAll('.modal *, .tutorial-pick *')].flatMap(e => ['aria-label', 'title', 'alt'].map(name => e.getAttribute(name) || ''))].join('\\n')''')
    assert not re.search(STEP_WORDS, words), re.findall(STEP_WORDS, words)


def math_age(page, root='.modal'):
    return page.locator(f'{root} .subject-age output').first.inner_text().split()[-1]


def shot(page, out, size, name, report, measure=MEASURE):
    page.screenshot(path=str(out / f'{size[0]}x{size[1]}-{name}.png'))
    report[name] = page.evaluate(measure)


def open_settings(page):
    page.locator('#menu-button').tap()
    page.locator('.menu-grid [data-action=settings]').tap()
    page.locator('.modal--settings').wait_for()
    page.wait_for_timeout(400)


def settings(playwright, url, out, size):
    report = {}
    browser, page = start(playwright, url, size, {'mathAge': 5, 'mathStep': 2, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5})
    for name, values in (('closed', None), ('mixed', MIXED)):
        if values:
            page.evaluate('settings => GameStorage.update({ settings }, true)', values)
        open_settings(page)
        shot(page, out, size, name, report)
        page.locator('details[data-group=subjects] summary').tap()
        page.wait_for_timeout(300)
        shot(page, out, size, 'open' if name == 'closed' else 'mixed-open', report)
        if NEW:
            only_ages(page)
        if name == 'closed':
            # 제목 줄 가운데에는 「문제로 맞추기」가 떠 있어 왼쪽 글자를 누른다.
            page.locator('details[data-group=subjects] summary').tap(position={'x': 40, 'y': 14})
            page.locator('details[data-group=notebook] summary').tap()
            page.wait_for_timeout(300)
            shot(page, out, size, 'notebook-open', report)
        page.locator('.modal--settings .close-button').tap()
        page.wait_for_timeout(300)
    browser.close()
    return report


def result(playwright, url, out, size):
    """문제로 맞추기 결과. 수학만 다 맞힌 상태. 1.19.0 은 안의 단계만 1 → 3 으로 오르고 보이는 나이는 5세 그대로다."""
    report = {}
    browser, page = start(playwright, url, size, {'mathAge': 5, 'mathStep': 1, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5})
    open_settings(page)
    page.locator('details[data-group=subjects] summary').tap()
    page.locator('[data-action=placement-open]').tap()
    screen(page, 'placement')
    asked = []
    while page.evaluate('document.body.dataset.screen') == 'placement':
        page.wait_for_timeout(300)
        qid = page.locator('[data-question-id]').first.get_attribute('data-question-id')
        question = page.evaluate('id => { const q = QUESTIONS.find(q => q.id === id); return { answer: q.answer, area: q.area, step: q.step }; }', qid)
        labels = page.locator('.gb-placement .gb-answer .gb-answer-label').all_text_contents()
        right = labels.index(question['answer']) if question['answer'] in labels else 0
        if question['area'] == 'math':
            asked.append(question['step'])
        page.locator('.gb-placement .gb-answer').nth(right if question['area'] == 'math' else (right + 1) % 4).tap()
        page.wait_for_timeout(900)
    screen(page, 'placementResult')
    page.wait_for_timeout(1500)
    shot(page, out, size, 'result', report)
    if not NEW:
        browser.close()
        return report
    assert asked == [1, 2, 3], asked
    only_ages(page)
    assert math_age(page, '.tutorial-pick') == '5세'
    page.locator('[data-placement-age=math][data-step="1"]').tap()
    page.wait_for_timeout(200)
    shot(page, out, size, 'result-six', report)
    assert math_age(page, '.tutorial-pick') == '6세'
    page.locator('[data-placement-age=math][data-step="-1"]').tap()
    page.locator('[data-action=placement-apply]').tap()
    screen(page, 'title')
    saved = page.evaluate('GameStorage.state.settings')
    assert (saved['mathAge'], saved['mathStep']) == (5, 3), saved
    browser.close()
    return report


# 이름: (단계, 문제 고르는 식). many: 그림이 가장 많은 문제.
CASES = {
    'join': (2, "q.pattern === 'join' && q.prompt.startsWith('3과 4')"),
    'join-many': (2, "q.pattern === 'join' && q.prompt.startsWith('5와 5')"),
    'split-pick': (2, "q.pattern === 'split-pick' && q.prompt.startsWith('7') && q.answer === '3과 4'"),
    'split-pick-many': (2, "q.pattern === 'split-pick' && q.prompt.startsWith('9') && q.answer === '4와 5'"),
    'ten-pair': (3, "q.pattern === 'ten-pair' && q.answer === '3과 7'"),
    'blank-thirty': (5, "q.pattern === 'add-blank' && q.step === 5"),
    'sum-thirty': (5, "q.pattern === 'add' && q.step === 5 && q.answer === '29'"),
}


def ask(page, names):
    """배틀 문제 창에 고른 문제를 차례로 낸다. 출제만 정하고 나머지는 실제 배틀 그대로."""
    step = CASES[names[0]][0]
    page.evaluate('''([step, conditions]) => {
      GameStorage.update({ settings: { ...GameRules.ageSettings(GameRules.MATH_STEPS[step - 1].age), ...GameRules.mathStepSettings(step), sound: false, area: 'math' } }, true);
      const bank = QuestionBank, picked = conditions.map(find => QUESTIONS.find(find));
      window.QuestionBank = { ...bank, pick: () => picked.map(question => ({ ...question })) };
    }'''.replace('conditions.map(find => QUESTIONS.find(find))', '[' + ','.join(f'QUESTIONS.find(q => {CASES[name][1]})' for name in names) + ']'), [step, []])
    encounter(page, 10, False)
    answer_shadow(page, 10)
    page.locator('[data-method="attack"]').tap(timeout=16000)


def picture_ready(page):
    """낱개 그림(바깥 저장소의 도트 포켓몬)이 도착할 때까지 기다린다. 처음 받는 그림은 문제보다 몇 초 늦게 올 수 있다."""
    page.wait_for_timeout(1500)
    page.evaluate('''async () => {
      const item = document.querySelector('.go-battle .gb-count i');
      const url = item && /url\\("([^"]+)"\\)/.exec(getComputedStyle(item).backgroundImage)?.[1];
      if (!url) return;
      const image = new Image(); image.src = url;
      await image.decode();
    }'''.replace('\\\\', '\\'))
    page.wait_for_timeout(700)


def questions(playwright, url, out, size, groups=(('join', 'join-many'), ('split-pick', 'split-pick-many'), ('ten-pair',), ('blank-thirty', 'sum-thirty'))):
    report = {}
    for names in groups:
        browser, page = start(playwright, url, size, {'mathAge': 5})
        ask(page, names)
        for index, name in enumerate(names):
            expected = page.evaluate(f'QUESTIONS.find(q => {CASES[name][1]})')
            expect(page.locator(QUESTION)).to_have_attribute('data-question-id', expected['id'], timeout=20000)
            picture_ready(page)
            shot(page, out, size, name, report, QUESTION_MEASURE)
            if index == len(names) - 1 or name in ('join', 'split-pick'):
                # 틀린 뒤: 고른 보기가 잠기고 문제 아래에 힌트 줄이 생긴다.
                answer_button(page, expected, wrong=True).tap()
                page.wait_for_timeout(1200)
                shot(page, out, size, name + '-hint', report, QUESTION_MEASURE)
            if index < len(names) - 1:
                answer_button(page, expected).tap()
        browser.close()
    return report


def joins(playwright, url, out, size):
    return questions(playwright, url, out, size, groups=(('join', 'join-many'),))


def saved(page):
    return page.evaluate('''() => ({ age: GameStorage.state.settings.mathAge, step: GameStorage.state.settings.mathStep,
      results: JSON.parse(localStorage.getItem('pokemon-adventure:subject-results:' + GameStorage.user.name) || '{}') })''')


def battle(page, step, marks, answers):
    """그 단계 결과를 marks(o·x)까지 채워 둔 수첩으로 배틀 한 판을 실제로 푼다. answers: 문제마다 처음에 맞힐지. 끝나면 「계속」까지 누른다."""
    conditions = {1: "q.pattern === 'count'", 2: "q.pattern === 'split'", 3: "q.pattern === 'ten-pair'", 4: "q.pattern === 'before'"}
    page.evaluate('''([step, marks]) => {
      GameStorage.update({ settings: { ...GameRules.ageSettings(GameRules.MATH_STEPS[step - 1].age), ...GameRules.mathStepSettings(step), sound: false, area: 'math' } }, true);
      localStorage.setItem('pokemon-adventure:subject-results:' + GameStorage.user.name, JSON.stringify({ math: marks.map(mark => mark === 'o' ? 1 : 0), mathStep: step }));
      const bank = window.realBank ||= QuestionBank;
      window.QuestionBank = { ...bank, pick: () => QUESTIONS.filter(q => q.area === 'math' && q.step === step && (FIND)).slice(2, 4).map(question => ({ ...question })) };
    }'''.replace('FIND', conditions[step]), [step, list(marks)])
    encounter(page, 10, False)
    answer_shadow(page, 10)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    previous = None
    for right in answers:
        prompt = page.locator(QUESTION)
        if previous:
            expect(prompt).not_to_have_attribute('data-question-id', previous, timeout=15000)
        expect(prompt).to_be_visible(timeout=15000)
        previous = prompt.get_attribute('data-question-id')
        asked = page.evaluate('id => QUESTIONS.find(q => q.id === id)', previous)
        if not right:
            answer_button(page, asked, wrong=True).tap()
            page.wait_for_timeout(900)
        answer_button(page, asked).tap()
    page.locator('.gb-result-actions [data-action]').first.wait_for(timeout=20000)


def flow(playwright, url, out, size):
    report = {}
    # 1) 같은 나이 안에서 올라가기: 9개 중 8개 맞은 기록 + 이번 판 하나 맞음 → 조용히 다음 단계, 카드 없음.
    browser, page = start(playwright, url, size, {'mathAge': 5})
    battle(page, 1, 'xoooooooo', (True, True))
    after = saved(page)
    assert (after['age'], after['step'], after['results']['math']) == (5, 2, []), after
    page.locator('.gb-result-actions [data-action]').first.tap()
    page.wait_for_timeout(1500)
    assert page.evaluate('document.body.dataset.screen') != 'levelGuide', '같은 나이면 카드 없음'
    report['quiet-up'] = after
    browser.close()
    # 2) 내려가기: 이미 5개 틀림 + 이번 판 틀림(처음 답이 틀리고 두 번째에 맞음) → 조용히 앞 단계.
    browser, page = start(playwright, url, size, {'mathAge': 5})
    battle(page, 2, 'xxxxxoooo', (False, True))
    after = saved(page)
    assert (after['age'], after['step']) == (5, 1), after
    report['quiet-down'] = after
    browser.close()
    # 3) 나이가 바뀌는 단계: 10 만들기 → 20까지는 카드로 묻고, 「어렵게 하기」를 눌러야 바뀐다.
    browser, page = start(playwright, url, size, {'mathAge': 5})
    battle(page, 3, 'xoooooooo', (True, True))
    assert (saved(page)['age'], saved(page)['step']) == (5, 3), '카드 전에는 그대로'
    page.locator('.gb-result-actions [data-action]').first.tap()
    screen(page, 'levelGuide')
    page.wait_for_timeout(1500)
    shot(page, out, size, 'card-up', report)
    page.locator('[data-level-yes]').tap()
    page.wait_for_timeout(800)
    after = saved(page)
    assert (after['age'], after['step'], after['results']['math']) == (6, 4, []), after
    report['card-yes'] = after
    browser.close()
    # 4) 내리기 카드에서 「그대로 하기」면 단계는 그대로, 기록만 비운다.
    browser, page = start(playwright, url, size, {'mathAge': 6})
    battle(page, 4, 'oxxxxxooo', (False, True))
    page.locator('.gb-result-actions [data-action]').first.tap()
    screen(page, 'levelGuide')
    page.wait_for_timeout(1500)
    shot(page, out, size, 'card-down', report)
    page.locator('[data-guide="level"] button').filter(has_text='그대로').tap()
    page.wait_for_timeout(800)
    after = saved(page)
    assert (after['age'], after['step'], after['results']['math']) == (6, 4, []), after
    report['card-keep'] = after
    browser.close()
    return report


def sync(playwright, url, out, size):
    """기기 두 대(따로 된 저장소)를 실제 서버 코드로 묶어, 한쪽 설정 − + 가 다른 쪽 설정 창에 그대로 나오는지 본다."""
    report = {}
    first, phone = start(playwright, url, size, {'mathAge': 5, 'mathStep': 1, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5})
    second, pad = start(playwright, url, (1024, 768), {})
    code = phone.evaluate('DeviceSync.createCode()')['code']
    pad.evaluate('code => DeviceSync.join(code)', code)
    phone.evaluate('DeviceSync.syncNow()')
    open_settings(phone)
    phone.locator('details[data-group=subjects] summary').tap()
    plus = '[data-subject-age=math][data-step="1"]'
    minus = '[data-subject-age=math][data-step="-1"]'

    def now():
        return math_age(phone), phone.evaluate('GameStorage.state.settings.mathStep')
    walk = []
    assert phone.locator(minus).is_disabled(), '5세에서 − 는 꺼짐'
    for _ in range(3):
        phone.locator(plus).tap()
        walk.append(now())
    assert walk == [('6세', 4), ('7세', 6), ('8세', 7)], walk
    assert phone.locator(plus).is_disabled(), '8세에서 + 는 꺼짐'
    walk = []
    for _ in range(3):
        phone.locator(minus).tap()
        walk.append(now())
    assert walk == [('7세', 6), ('6세', 5), ('5세', 3)], walk
    # 나이 버튼: 이미 5세면 단계 그대로, 다른 나이를 누르면 그 나이의 첫 단계.
    walk = []
    for age in (5, 5, 6, 5):
        phone.locator(f'[data-age="{age}"]').tap()
        walk.append(now())
    assert walk == [('5세', 3), ('5세', 3), ('6세', 4), ('5세', 1)], walk
    only_ages(phone)
    # 잇달아 두 번 누르면 두 살.
    phone.evaluate('selector => { document.querySelector(selector).click(); document.querySelector(selector).click(); }', plus)
    open_settings(pad)
    pad.locator('details[data-group=subjects] summary').tap()
    phone.evaluate('DeviceSync.syncNow()')
    pad.evaluate('DeviceSync.syncNow()')
    pad.wait_for_timeout(500)
    report['phone'], report['pad'] = saved(phone), saved(pad)
    assert (report['phone']['age'], report['phone']['step']) == (7, 6) == (report['pad']['age'], report['pad']['step']), report
    assert math_age(pad) == '7세', '열려 있던 설정 창도 바뀐다'
    shot(pad, out, (1024, 768), 'sync-pad', report)
    first.close()
    second.close()
    return report


def first(playwright, url, out, size):
    """새 수첩의 처음 실력 확인: 고른 나이의 첫 단계에서 출발해 틀릴 때마다 한 단계씩 내려가고, 결과를 저장한다. 건너뛰면 고른 나이의 첫 단계."""
    report = {}
    for ending in ('apply', 'skip'):
        browser = playwright.webkit.launch()
        _, page = sign_in(browser, url, size, 81267, None, with_ages=False)
        page.evaluate("GameStorage.update({ caught: [25], companion: 25, companions: [25], seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'] }, true)")
        # 피카츄만 잡고 나이를 고른 적이 없는 수첩은 다시 열면 바로 「아이가 몇 살이에요?」가 나온다.
        page.reload(wait_until='domcontentloaded')
        screen(page, 'startLevel')
        page.locator('button', has_text='6세').tap()
        screen(page, 'placement')
        asked = []
        while ending == 'apply' and page.evaluate('document.body.dataset.screen') == 'placement':
            page.wait_for_timeout(300)
            question = page.evaluate("""() => { const id = document.querySelector('[data-question-id]').dataset.questionId, q = QUESTIONS.find(q => q.id === id); return { answer: q.answer, area: q.area, step: q.step }; }""")
            labels = page.locator('.gb-placement .gb-answer .gb-answer-label').all_text_contents()
            if question['area'] == 'math':
                asked.append(question['step'])
            page.locator('.gb-placement .gb-answer').nth((labels.index(question['answer']) + 1) % 4 if question['answer'] in labels else 0).tap()
            page.wait_for_timeout(900)
        if ending == 'apply':
            screen(page, 'placementResult')
            page.wait_for_timeout(1500)
            shot(page, out, size, 'first-result', report)
            if not NEW:
                break
            assert asked == [4, 3, 2], asked
            only_ages(page)
            assert math_age(page, '.tutorial-pick') == '5세'
        page.locator(f'[data-action=placement-{ending}]').tap()
        page.wait_for_timeout(1500)
        report[ending] = saved(page)
        assert (report[ending]['age'], report[ending]['step']) == ((5, 2) if ending == 'apply' else (6, 4)), report
        browser.close()
    return report


def rotate(playwright, url, out, size):
    """세로 ↔ 가로로 돌린다. 돌리는 순간(한 프레임 뒤)과 자리 잡은 뒤를 모두 찍는다."""
    report = {}
    browser, page = start(playwright, url, size, {'mathAge': 5, 'mathStep': 2, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5})
    turned = {'width': size[1], 'height': size[0]}
    open_settings(page)
    page.locator('details[data-group=subjects] summary').tap()
    page.wait_for_timeout(300)
    page.set_viewport_size(turned)
    shot(page, out, size, 'turn-settings-now', report)
    page.wait_for_timeout(700)
    shot(page, out, size, 'turn-settings', report)
    page.locator('.modal--settings .close-button').tap()
    page.set_viewport_size({'width': size[0], 'height': size[1]})
    page.wait_for_timeout(400)
    ask(page, ('split-pick-many',))
    expect(page.locator(QUESTION)).to_be_visible(timeout=20000)
    page.wait_for_timeout(2500)
    page.set_viewport_size(turned)
    shot(page, out, size, 'turn-question-now', report, QUESTION_MEASURE)
    page.wait_for_timeout(700)
    shot(page, out, size, 'turn-question', report, QUESTION_MEASURE)
    browser.close()
    return report


def main():
    url, out, mode = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    out.mkdir(parents=True, exist_ok=True)
    sizes = [tuple(map(int, item.split('x'))) for item in sys.argv[4].split(',')] if len(sys.argv) > 4 else SIZES

    def one(size):
        with sync_playwright() as playwright:
            return f'{size[0]}x{size[1]}', globals()[mode](playwright, url, out, size)
    with ThreadPoolExecutor(5) as pool:
        reports = dict(pool.map(one, sizes))
    (out / f'{mode}.json').write_text(json.dumps(reports, ensure_ascii=False, indent=1))
    for size, report in reports.items():
        for name, values in report.items():
            print(size, name, {key: value for key, value in values.items() if value not in (0, [], '', None)})


if __name__ == '__main__':
    main()
