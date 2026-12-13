"""같은 글자 만들기 — 비교 이미지에 없는 분기와 가장 빠듯한 화면을 실제 배틀에서 태운다(WebKit, 로컬 시험 수첩).

  python3 branches.py http://127.0.0.1:포트 결과폴더

tight: 세 글자 낱말 + 두 줄 힌트(가장 빠듯한 문제 창)를 1024×768·390×844 에서 6·7·8세로 재고 찍는다.
second: 「달」 — 첫소리에서 틀린 ㄹ(첫 오답, 잠금) → ㄷ(ㄹ 풀림) → 틀린 ㅑ(둘째 오답, 내 HP 300 → 200, 창이 다시 뜸) →
        다시 뜬 창에 ㄷ·ㅑ 잠금이 남는지 → ㅏ → ㄹ(받침에서 다시 맞음) → 바로 공격.
flee: 네 문제 배틀(3세대)에서 문제마다 둘째 오답을 내 내 HP 0 → 도망.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent))

URL, OUT = sys.argv[1], Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
SIZES = {'1024x768': (1024, 768), '390x844': (390, 844)}
STATE = '''() => ({
  box: document.querySelector('.go-battle .gb-popup .gb-build-letter')?.textContent ?? null,
  disabled: [...document.querySelectorAll('.go-battle .gb-popup .gb-build-key:disabled')].map(n => n.dataset.jamo),
  locked: [...document.querySelectorAll('.go-battle .gb-popup .gb-build-key.is-locked')].map(n => n.dataset.jamo),
  hint: document.querySelector('.go-battle .gb-hint')?.textContent || null,
  ownHp: Number(document.querySelector('.gb-hp--own')?.getAttribute('aria-valuenow')),
  phase: document.querySelector('.go-battle')?.dataset.phase,
})'''
FIT = '''() => {
  const inside = b => b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight + .5 && b.right <= innerWidth + .5;
  const card = document.querySelector('.go-battle .gb-card').getBoundingClientRect();
  const within = b => b.left >= card.left - .5 && b.right <= card.right + .5 && b.top >= card.top - .5 && b.bottom <= card.bottom + .5;
  const parts = [...document.querySelectorAll('.go-battle .gb-build-key, .go-battle .gb-build-box, .go-battle [data-action="build-undo"], .go-battle .gb-build-text, .go-battle .gb-hint, #gb-question')].map(n => n.getBoundingClientRect());
  const overflow = [...document.querySelectorAll('.go-battle .gb-card, .go-battle .gb-card *')].filter(n => /auto|scroll|hidden/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1 && n.clientHeight > 0).map(n => n.className);
  const keys = [...document.querySelectorAll('.go-battle .gb-build-key')].map(n => n.getBoundingClientRect());
  const word = document.querySelector('.go-battle .gb-build-text').getBoundingClientRect();
  const art = document.querySelector('.go-battle .gb-art').getBoundingClientRect();
  return { pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1, cardInside: inside(card), allInCard: parts.every(within), overflow,
    wordInArt: word.left >= art.left - .5 && word.right <= art.right + .5, keyMin: Math.round(Math.min(...keys.map(b => Math.min(b.width, b.height)))),
    hintLines: Math.round(document.querySelector('.go-battle .gb-hint').getBoundingClientRect().height / parseFloat(getComputedStyle(document.querySelector('.go-battle .gb-hint')).lineHeight || 20)) };
}'''


def battle(browser, size, age, picks, target=10):
    context, page = sign_in(browser, URL, size, 81267, target)
    ids = page.evaluate('''([age, picks]) => {
      GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: 'korean' } }, true);
      const made = picks.map(([word, letter]) => QUESTIONS.find(q => q.pattern === 'syllable-build' && q.build.name === word && q.answer === letter));
      if (made.some(q => !q)) throw Error('문제를 찾지 못함');
      const bank = QuestionBank;
      window.QuestionBank = { ...bank, pick: () => made.map(q => ({ ...q })) };
      return made.map(q => q.id);
    }''', [age, picks])
    encounter(page, target, False)
    answer_shadow(page, target)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    return context, page, ids


def ready(page, qid):
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', qid, timeout=20000)
    expect(page.locator(f'{POPUP} .gb-build-key').first).to_be_visible()
    page.evaluate('''() => Promise.all(document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().iterations)).map(a => a.finished.catch(() => {})))''')
    page.wait_for_timeout(300)


def key(page, jamo, wait=450):
    page.locator(f'{POPUP} .gb-build-key[data-jamo="{jamo}"]').tap()
    page.wait_for_timeout(wait)


results = {}
with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    try:
        # tight: 6세 「호랑이」의 「호」(긴 힌트), 7세 「숟가락」의 「락」, 8세 「운동화」의 「동」. 처음 누른 모음이 틀려(차례) 힌트 줄이 뜬 상태.
        for size_name, size in SIZES.items():
            for age, word, letter, vowel in [(6, '호랑이', '호', 'ㅗ'), (7, '숟가락', '락', 'ㅏ'), (8, '운동화', '동', 'ㅗ')]:
                context, page, ids = battle(browser, size, age, [[word, letter], [word, letter]])
                ready(page, ids[0])
                key(page, vowel, 800)
                name = f'tight-{size_name}-{age}'
                page.screenshot(path=str(OUT / f'{name}.png'))
                results[name] = {**page.evaluate(FIT), **page.evaluate(STATE)}
                context.close()
        # second
        context, page, ids = battle(browser, SIZES['390x844'], 7, [['달걀', '달'], ['달걀', '달']])
        ready(page, ids[0])
        steps = {}
        key(page, 'ㄹ'); steps['1 ㄹ 첫소리 오답'] = page.evaluate(STATE)
        key(page, 'ㄷ'); steps['2 ㄷ'] = page.evaluate(STATE)
        key(page, 'ㅑ', 200)
        page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup")', timeout=15000)
        ready(page, ids[0]); steps['3 ㅑ 둘째 오답 → 창 다시'] = page.evaluate(STATE)
        page.screenshot(path=str(OUT / 'second-reopened-390x844.png'))
        key(page, 'ㅏ'); steps['4 ㅏ'] = page.evaluate(STATE)
        key(page, 'ㄹ', 300); steps['5 ㄹ 받침'] = page.evaluate(STATE)
        page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup .gb-build")', timeout=15000)
        steps['6 뒤'] = page.evaluate(STATE)
        results['second'] = steps
        context.close()
        # flee: 3세대 일반 볼(네 문제). 문제마다 틀린 자음 둘 → HP 100 씩.
        context, page, ids = battle(browser, SIZES['1024x768'], 6, [['오리', '리'], ['나비', '나'], ['가지', '가'], ['우유', '우']], target=252)
        flee = []
        for index, qid in enumerate(ids[:3]):
            ready(page, qid)
            parts, keys = page.evaluate('id => { const q = QUESTIONS.find(q => q.id === id); return [q.build.parts, q.build.keys.consonants]; }', qid)
            wrong = [jamo for jamo in keys if jamo != parts[0]][:2]
            key(page, wrong[0])
            key(page, wrong[1], 200)
            page.wait_for_timeout(2500)
            flee.append(page.evaluate(STATE))
            if index < 2:
                ready(page, qid)
                for jamo in parts:
                    key(page, jamo, 250)
        page.wait_for_timeout(2000)
        flee.append(page.evaluate(STATE))
        page.screenshot(path=str(OUT / 'flee-1024x768.png'))
        results['flee'] = flee
        context.close()
    finally:
        browser.close()
(OUT / 'branches.json').write_text(json.dumps(results, ensure_ascii=False, indent=1))
print(json.dumps(results, ensure_ascii=False, indent=1))
