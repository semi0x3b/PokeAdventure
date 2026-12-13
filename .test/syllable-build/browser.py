"""같은 글자 만들기(syllable-build) 화면을 로컬 시험 수첩의 실제 배틀 문제 창에서 WebKit으로 찍고 잰다(docs/qa/syllable-build).

  python3 browser.py http://127.0.0.1:포트 결과폴더

한 배틀(캐터피, 두 문제)에 지금 있는 글자 합치기 문제와 새 문제를 차례로 낸다.
6세: 「ㄱ + ㅏ = 어떤 글자일까요?」 → 「오리」의 「리」. 7세: 「가 + ㅁ = 어떤 글자일까요?」 → 「달걀」의 「달」.
새 문제는 처음(빈 칸)·자모 하나 누른 중간·틀린 자모를 누른 뒤(힌트 줄)·다 만든 상태를 찍는다.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402

URL, OUT = sys.argv[1], Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
TARGET = 10
SIZES = {'1024x768': (1024, 768), '390x844': (390, 844)}
CASES = {
    'open': (6, 'ㄱ + ㅏ = 어떤 글자일까요?', '오리', '리'),
    'final': (7, '가 + ㅁ = 어떤 글자일까요?', '달걀', '달'),
}

MEASURE = '''() => {
  const inside = b => b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight + .5 && b.right <= innerWidth + .5;
  const rect = node => { const b = node.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const keys = [...document.querySelectorAll('.go-battle .gb-build-key, .go-battle .gb-answer')];
  const card = document.querySelector('.go-battle .gb-card');
  const choices = document.querySelector('.go-battle .gb-choices');
  const box = document.querySelector('.go-battle .gb-build-box');
  const undo = document.querySelector('.go-battle [data-action="build-undo"]');
  const word = document.querySelector('.go-battle .gb-build-text');
  const overflow = [...document.querySelectorAll('.go-battle .gb-card, .go-battle .gb-card *')].filter(node => {
    const style = getComputedStyle(node);
    return /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
  }).map(node => node.className);
  const overlaps = [];
  for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
    const p = keys[a].getBoundingClientRect(), q = keys[b].getBoundingClientRect();
    if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > .5 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > .5) overlaps.push([a, b]);
  }
  return {
    pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
    cardInside: inside(card.getBoundingClientRect()), keysInside: keys.every(node => inside(node.getBoundingClientRect())),
    overflow, overlaps, card: rect(card), choices: choices && rect(choices),
    keys: keys.length, keyMin: keys.length ? [Math.min(...keys.map(n => Math.round(n.getBoundingClientRect().width))), Math.min(...keys.map(n => Math.round(n.getBoundingClientRect().height)))] : null,
    keyFont: keys[0] ? parseFloat(getComputedStyle(keys[0].querySelector('span')).fontSize) : null,
    box: box && rect(box), boxFont: box ? parseFloat(getComputedStyle(box.querySelector('.gb-build-letter')).fontSize) : null, boxText: box?.textContent,
    undo: undo && { ...rect(undo), disabled: undo.disabled }, word: word && { ...rect(word), font: parseFloat(getComputedStyle(word).fontSize) },
    heading: document.querySelector('#gb-question').textContent, hint: document.querySelector('.go-battle .gb-hint')?.textContent || null,
    disabledKeys: [...document.querySelectorAll('.go-battle .gb-build-key:disabled')].map(n => n.dataset.jamo),
  };
}'''


def settle(page, qid, selector):
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', qid, timeout=15000)
    expect(page.locator(f'{POPUP} {selector}').first).to_be_visible()
    page.evaluate('''() => Promise.all(document.getAnimations()
      .filter(a => Number.isFinite(a.effect?.getComputedTiming().iterations)).map(a => a.finished.catch(() => {})))''')
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(300)


def run(browser):
    results = {}
    for size_name, size in SIZES.items():
        for case, (age, old_prompt, word, letter) in CASES.items():
            context, page = sign_in(browser, URL, size, 81267, TARGET)
            ids = page.evaluate('''([age, oldPrompt, word, letter]) => {
              GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: 'korean' } }, true);
              const old = QUESTIONS.find(q => q.area === 'korean' && q.prompt === oldPrompt);
              const made = QUESTIONS.find(q => q.pattern === 'syllable-build' && q.build.name === word && q.answer === letter);
              if (!old || !made) throw Error('문제를 찾지 못함');
              const bank = QuestionBank;
              window.QuestionBank = { ...bank, pick: () => [{ ...old }, { ...made }] };
              return [old.id, made.id];
            }''', [age, old_prompt, word, letter])
            encounter(page, TARGET, False)
            answer_shadow(page, TARGET)
            page.locator('[data-method="attack"]').tap(timeout=16000)
            # 1. 지금 있는 글자 합치기 문제
            settle(page, ids[0], '.gb-answer')
            key = f'{size_name}-{case}'
            page.screenshot(path=str(OUT / f'{key}-0-old.png'))
            results[f'{key}-0-old'] = {'id': ids[0], **page.evaluate(MEASURE)}
            answer = page.evaluate('id => QUESTIONS.find(q => q.id === id).answer', ids[0])
            page.locator(f'{POPUP} .gb-answer').filter(has_text=answer).first.tap()
            # 2. 새 문제: 처음
            settle(page, ids[1], '.gb-build-key')
            page.screenshot(path=str(OUT / f'{key}-1-start.png'))
            results[f'{key}-1-start'] = {'id': ids[1], **page.evaluate(MEASURE)}
            parts = page.evaluate('id => QUESTIONS.find(q => q.id === id).build.parts', ids[1])
            # 3. 자모 하나 누른 중간
            page.locator(f'{POPUP} .gb-build-key[data-jamo="{parts[0]}"]').tap()
            page.wait_for_timeout(400)
            page.screenshot(path=str(OUT / f'{key}-2-middle.png'))
            results[f'{key}-2-middle'] = page.evaluate(MEASURE)
            # 4. 틀린 자모(모음 자리에 다른 모음) → 힌트 줄·그 자모 잠금
            wrong_vowel = page.evaluate('''([id, right]) => QUESTIONS.find(q => q.id === id).build.keys.vowels.find(v => v !== right)''', [ids[1], parts[1]])
            page.locator(f'{POPUP} .gb-build-key[data-jamo="{wrong_vowel}"]').tap()
            page.wait_for_timeout(700)
            page.screenshot(path=str(OUT / f'{key}-3-wrong.png'))
            results[f'{key}-3-wrong'] = page.evaluate(MEASURE)
            # 5. 한 칸 지우기 → 빈 칸, 다시 처음부터 다 만들기
            page.locator(f'{POPUP} [data-action="build-undo"]').tap()
            page.wait_for_timeout(200)
            results[f'{key}-4-undo'] = page.evaluate(MEASURE)
            for index, jamo in enumerate(parts):
                page.locator(f'{POPUP} .gb-build-key[data-jamo="{jamo}"]').tap()
                if index < len(parts) - 1:
                    page.wait_for_timeout(150)
            page.wait_for_timeout(550)
            page.screenshot(path=str(OUT / f'{key}-5-done.png'))
            results[f'{key}-5-done'] = page.evaluate(MEASURE)
            # 다 만들면 바로 공격(포획 단계로)
            page.wait_for_function('() => !document.querySelector(".go-battle .gb-popup .gb-build")', timeout=15000)
            results[f'{key}-6-after'] = page.evaluate('() => ({ phase: document.querySelector(".go-battle")?.dataset.phase })')
            context.close()
    (OUT / 'measure.json').write_text(json.dumps(results, ensure_ascii=False, indent=1))
    print(json.dumps(results, ensure_ascii=False))


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    try:
        run(browser)
    finally:
        browser.close()
