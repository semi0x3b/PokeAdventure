"""같은 글자 만들기(syllable-build)를 로컬 시험 수첩의 실제 배틀 문제 창에서 WebKit으로 풀고, 찍고, 잰다(docs/qa/syllable-build).

  python3 browser.py http://127.0.0.1:포트 결과폴더 [--before]

--before: 낱말에서 글자 하나만 만들던 옛 버전(낱말의 첫 받침 글자, 없으면 첫 글자)을 같은 낱말·같은 크기로 찍는다.
shots: 「바나나」(5세) 처음·중간·틀림·끝, 「숟가락」(7세, 8번) 처음·틀림·끝, 「오토바이」(5세, 네 글자 8번) 틀림을 아홉 크기에서.
play:  5·6·7·8세마다 그 나이에 실제로 나오는 낱말 둘을 끝까지 풀어 배틀을 마친다(낱말 둘 → 포획).
miss:  「바나나」에서 글자마다 한 번씩 틀리기(HP 그대로) → 같은 글자 두 번째(HP 100, 창이 다시 떠도 만들던 낱말이 남음) → 끝까지.
flee:  「숟가락」에서 글자마다 두 번씩 틀려 HP 0 → 도망.
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument('url')
parser.add_argument('out', type=Path)
parser.add_argument('--before', action='store_true')
options = parser.parse_args()
OUT = options.out
OUT.mkdir(parents=True, exist_ok=True)
TARGET = 10
# 768×921·1024×665: 아이패드 미니5 사파리에서 주소 줄과 탭 줄이 모두 보일 때. 홈 버튼 아이패드의 화면 높이에서 103px 이 빠진다
# (아이패드 에어 3 실측 834 → 주소 줄만 764, 탭 줄까지 731: developer.apple.com/forums/thread/735055). 미니5 에서 직접 잰 값은 아니다.
SIZES = {name: tuple(map(int, name.split('x'))) for name in
         ['390x664', '390x844', '844x390', '667x331', '768x1024', '768x921', '1024x768', '1024x665', '1180x820']}
TOUCH = 52

# 화면 스크롤·창 밖으로 나감·겹침·버튼 크기.
MEASURE = '''() => {
  const all = selector => [...document.querySelectorAll('.go-battle ' + selector)];
  const card = document.querySelector('.go-battle .gb-card').getBoundingClientRect();
  const within = node => { const b = node.getBoundingClientRect(); return b.left >= card.left - .5 && b.right <= card.right + .5 && b.top >= card.top - .5 && b.bottom <= card.bottom + .5; };
  const parts = [...all('.gb-build-key'), ...all('.gb-build-box'), ...all('.gb-build-text'), ...all('.gb-visual'), ...all('.gb-hint'), ...all('.gb-button'), ...all('.gb-run-away'), ...all('#gb-question')];
  const overlaps = [];
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) {
    const p = parts[a].getBoundingClientRect(), q = parts[b].getBoundingClientRect();
    if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > .5 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > .5) overlaps.push([parts[a].className, parts[b].className]);
  }
  const size = selector => { const boxes = all(selector).map(node => node.getBoundingClientRect()); return boxes.length ? [Math.min(...boxes.map(b => Math.round(b.width))), Math.min(...boxes.map(b => Math.round(b.height)))] : null; };
  const word = document.querySelector('.go-battle .gb-build-text'), art = document.querySelector('.go-battle .gb-art').getBoundingClientRect(), w = word.getBoundingClientRect();
  return {
    pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
    cardInside: card.top >= 0 && card.left >= 0 && card.bottom <= innerHeight + .5 && card.right <= innerWidth + .5,
    outside: parts.filter(node => !within(node)).map(node => node.className || node.id), overlaps,
    wordInArt: w.left >= art.left - .5 && w.right <= art.right + .5 && w.top >= art.top - .5 && w.bottom <= art.bottom + .5,
    key: size('.gb-build-key'), box: size('.gb-build-box'), wordFont: Math.round(parseFloat(getComputedStyle(word).fontSize)),
    ask: Math.round(document.querySelector('.go-battle .gb-ask').clientHeight), questionFont: Math.round(parseFloat(getComputedStyle(document.querySelector('#gb-question')).fontSize)),
  };
}'''
STATE = '''() => ({
  made: document.querySelector('.go-battle .gb-popup .gb-build [role=status]')?.getAttribute('aria-label') ?? null,
  locked: [...document.querySelectorAll('.go-battle .gb-popup .gb-build-key.is-locked')].map(node => node.dataset.jamo),
  hint: document.querySelector('.go-battle .gb-hint')?.textContent || null,
  hp: Number(document.querySelector('.gb-hp--own')?.getAttribute('aria-valuenow')),
  phase: document.querySelector('.go-battle')?.dataset.phase,
})'''
# 그 나이에 실제로 나오는 문제(QuestionBank.pick 그대로)에서만 낱말을 고른다. 나오지 않는 낱말이면 멈춘다.
SETUP = '''([age, words, before]) => {
  GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: 'korean' } }, true);
  const bank = QuestionBank;
  const plan = GameRules.learning(GameStorage.state.settings);
  const offered = before ? QUESTIONS : bank.pick({ area: 'korean', difficulty: plan.difficulty, levels: plan.levels, count: 3000 });
  const made = words.map(word => {
    const same = offered.filter(q => q.pattern === 'syllable-build' && (before ? q.build.name : q.answer) === word);
    return same.find(q => before && q.build.at === 0) || same[0];
  });
  if (made.some(q => !q)) throw Error(age + '세에 나오지 않는 낱말: ' + words);
  window.QuestionBank = { ...bank, pick: () => made.map(q => ({ ...q })) };
  return made.map(q => ({ id: q.id, answer: q.answer, letters: before ? [q.build.parts] : q.build.letters, keys: [...q.build.keys.consonants, ...q.build.keys.vowels] }));
}'''


def battle(browser, size, age, words, target=TARGET):
    context, page = sign_in(browser, options.url, size, 81267, target)
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    questions = page.evaluate(SETUP, [age, words, options.before])
    encounter(page, target, False)
    answer_shadow(page, target)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    return context, page, questions


def ready(page, qid):
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', qid, timeout=20000)
    expect(page.locator(f'{POPUP} .gb-build-key').first).to_be_visible()
    page.evaluate('''() => Promise.all(document.getAnimations()
      .filter(a => Number.isFinite(a.effect?.getComputedTiming().iterations)).map(a => a.finished.catch(() => {})))''')
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(300)


def press(page, jamos, wait=120):
    for jamo in jamos:
        page.locator(f'{POPUP} .gb-build-key[data-jamo="{jamo}"]').tap()
        page.wait_for_timeout(wait)


def wrong_for(question, right, skip=()):
    """지금 칸에서 틀린 자모(정답과 같은 종류). skip: 이미 잠긴 자모."""
    same_kind = question['keys'][:6] if right in question['keys'][:6] else question['keys'][6:]
    return next(jamo for jamo in same_kind if jamo != right and jamo not in skip)


results = {}
problems = []


def shot(page, name):
    page.wait_for_timeout(450)
    page.screenshot(path=str(OUT / f'{name}.png'))
    measured = page.evaluate(MEASURE)
    results[name] = {**measured, **page.evaluate(STATE)}
    fits = not measured['pageScroll'] and measured['cardInside'] and not measured['outside'] and not measured['overlaps'] and measured['wordInArt']
    if not fits or min(measured['key']) < TOUCH:
        problems.append((name, measured))


def shots(browser):
    for size_name, size in SIZES.items():
        for age, word, label in [(5, '바나나', 'banana'), (7, '숟가락', 'spoon'), (5, '오토바이', 'four')]:
            if options.before and word == '오토바이':
                continue  # 옛 5세에는 이 문제가 없다
            context, page, [question, _] = battle(browser, size, age, [word, word])
            ready(page, question['id'])
            name = f'{size_name}-{label}'
            jamos = [jamo for letter in question['letters'] for jamo in letter]
            shot(page, f'{name}-1-start')
            # 중간: 새 버전은 첫 글자를 다 만들고 둘째 글자 첫소리까지, 옛 버전은 첫소리까지.
            middle = 1 if options.before else len(question['letters'][0]) + 1
            # 틀림: 숟가락은 첫 글자 「숟」에서 틀려 가장 긴 힌트(받침 글자)를, 나머지는 둘째 글자에서 틀린 것을 본다.
            wrong_at = 1 if word == '숟가락' else middle
            press(page, jamos[:wrong_at])
            if wrong_at == middle:
                shot(page, f'{name}-2-middle')
            press(page, [wrong_for(question, jamos[wrong_at])])
            shot(page, f'{name}-3-wrong')
            if wrong_at < middle:
                press(page, jamos[wrong_at:middle])
                shot(page, f'{name}-2-middle')
            press(page, jamos[middle:])
            shot(page, f'{name}-4-done')
            page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup .gb-build")', timeout=15000)
            assert not page.errors, page.errors
            context.close()


def play(browser):
    for age, words in {5: ['코', '바나나'], 6: ['고구마', '오토바이'], 7: ['곰', '숟가락'], 8: ['얼룩말', '청소기']}.items():
        context, page, questions = battle(browser, SIZES['1024x768'], age, words)
        for question in questions:
            ready(page, question['id'])
            jamos = [jamo for letter in question['letters'] for jamo in letter]
            seen = []
            for jamo in jamos:
                # 마지막 자모 전까지는 같은 문제 창이 그대로다(공격이 나가지 않는다).
                assert page.locator(QUESTION).get_attribute('data-question-id') == question['id']
                press(page, [jamo], 80)
                seen.append(page.evaluate(STATE)['made'])
            results[f'play-{age}-{question["answer"]}'] = seen
        page.wait_for_function('() => ["throwing", "caught"].includes(document.querySelector(".go-battle")?.dataset.phase)', timeout=30000)
        results[f'play-{age}-end'] = page.evaluate(STATE)['phase']
        assert not page.errors, page.errors
        context.close()


def miss(browser):
    context, page, [question, _] = battle(browser, SIZES['390x844'], 5, ['바나나', '바나나'])
    ready(page, question['id'])
    steps = {}
    def step(name, jamos):
        press(page, jamos, 350)
        steps[name] = page.evaluate(STATE)
    step('1 바: 첫 실수', ['ㅁ'])
    step('2 바 완성', ['ㅂ', 'ㅏ'])
    step('3 나: 첫 실수', ['ㅁ'])
    step('4 나: 첫소리', ['ㄴ'])
    page.locator(f'{POPUP} .gb-build-key[data-jamo="ㅓ"]').tap()
    page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup")', timeout=15000)
    ready(page, question['id'])
    steps['5 나: 둘째 실수 → 창 다시'] = page.evaluate(STATE)
    shot(page, '390x844-banana-5-reopened')
    page.locator(f'{POPUP} [data-action="build-undo"]').tap()
    page.wait_for_timeout(200)
    steps['6 한 칸 지우기'] = page.evaluate(STATE)
    assert page.locator(f'{POPUP} [data-action="build-undo"]').is_disabled(), '다 만든 앞 글자는 지우지 않는다'
    step('7 끝까지', ['ㄴ', 'ㅏ', 'ㄴ', 'ㅏ'])
    results['miss'] = steps
    assert [steps[key]['hp'] for key in list(steps)[:5]] == [300, 300, 300, 300, 200], steps
    page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup .gb-build")', timeout=15000)
    # 과목별 자동 조절 기록에는 이 문제가 한 번, 처음에 못 맞힌 것으로만 남는다.
    results['miss-recorded'] = page.evaluate('''() => Object.fromEntries(Object.keys(localStorage).filter(key => /result|review/.test(key)).map(key => [key.split(':').slice(1, -1).join(':') || key, localStorage[key]]))''')
    assert not page.errors, page.errors
    context.close()


def flee(browser):
    context, page, [question, _] = battle(browser, SIZES['768x1024'], 7, ['숟가락', '숟가락'])
    hearts = []
    for letter in question['letters']:
        ready(page, question['id'])
        first = wrong_for(question, letter[0])
        press(page, [first], 300)
        page.locator(f'{POPUP} .gb-build-key[data-jamo="{wrong_for(question, letter[0], [first])}"]').tap()
        page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup")', timeout=15000)
        page.wait_for_timeout(2500)
        hearts.append(page.evaluate(STATE)['hp'])
        if hearts[-1]:
            ready(page, question['id'])
            press(page, letter)
    page.wait_for_function('() => document.querySelector(".go-battle")?.dataset.phase === "fled"', timeout=15000)
    results['flee'] = hearts
    assert not page.errors, page.errors
    context.close()


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    try:
        shots(browser)
        if not options.before:
            play(browser)
            miss(browser)
            flee(browser)
    finally:
        browser.close()
        (OUT / 'measure.json').write_text(json.dumps(results, ensure_ascii=False, indent=1))
for name, result in results.items():
    print(name, json.dumps(result, ensure_ascii=False))
print('화면 문제', len(problems))
for name, measured in problems:
    print(name, json.dumps(measured, ensure_ascii=False))
assert options.before or not problems
