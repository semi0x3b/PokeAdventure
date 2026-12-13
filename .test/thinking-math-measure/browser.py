"""수학 측정·규칙 문제를 로컬 시험 수첩의 실제 배틀 문제 창에서 WebKit 으로 찍고 잰다(lat.md/thinking-math-measure-2026-12-13.md).

변경 전(main)과 후를 각각 띄워 같은 문제를 같은 나이·크기로 찍는다. 전에는 새 패턴이 없어 지금 덧셈·시계 문제만 찍힌다.
  python3 .test/thinking-math-measure/browser.py --url http://127.0.0.1:4391/ --tag after --out <폴더>
결과: <폴더>/<tag>-<크기>-<이름>.png(화면), -card.png(문제 창), <tag>-measure.json(넘침·겹침·크기).
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402

TARGET = 10  # 캐터피(1세대 일반 볼: 두 문제)
SIZES = {'ipad': (1024, 768), 'phone': (390, 844), 'ipad-portrait': (768, 1024), 'phone-landscape': (844, 390)}
# (이름, 나이, 찾는 조건 JS: question => bool). 한 배틀에 두 문제씩 낸다.
SHOTS = [
    ('add', 7, "q => q.prompt === '8 + 5 = 얼마일까요?'"),
    ('clock-half-6', 6, "q => q.pattern === 'clock-half' && q.answer === '3시 30분'"),
    ('clock-hour-pick-6', 6, "q => q.pattern === 'clock-hour-pick' && q.answer === 'clock:4:00'"),
    ('clock-later-6', 6, "q => q.pattern === 'clock-later' && q.answer === '4시'"),
    ('clock-later-7', 7, "q => q.pattern === 'clock-later' && q.answer === '3시 30분'"),
    ('clock-minutes', 7, "q => q.pattern === 'clock-minutes' && q.answer === '3시 25분'"),
    ('clock-minutes-pick', 7, "q => q.pattern === 'clock-minutes-pick' && q.answer === 'clockm:4:35'"),
    ('length-compare', 5, "q => q.pattern === 'length-compare' && q.difficulty === 1 && /긴/.test(q.prompt)"),
    ('length-compare-hard', 7, "q => q.pattern === 'length-compare' && q.difficulty === 2 && /짧은/.test(q.prompt)"),
    ('capacity', 5, "q => q.pattern === 'capacity-compare' && q.difficulty === 1"),
    ('capacity-hard', 7, "q => q.pattern === 'capacity-compare' && q.difficulty === 2"),
    ('shape-gap', 5, "q => q.pattern === 'shape-gap' && q.difficulty === 1"),
    ('length-units', 6, "q => q.pattern === 'length-units' && q.answer === '6개'"),
    ('length-ruler-6', 6, "q => q.pattern === 'length-ruler' && q.visual.includes('\"s\":0') && q.answer === '5cm'"),
    ('length-ruler-7', 7, "q => q.pattern === 'length-ruler' && q.visual.includes('\"s\":2') && q.answer === '5cm'"),
]
# 오답 뒤 힌트 줄이 뜬 상태도 찍는 문제(창이 가장 높아지는 상태).
WITH_HINT = {'clock-minutes', 'length-ruler-7', 'clock-later-6'}


def open_battle(browser, url, size, age, finders):
    context, page = sign_in(browser, url, size, 81267, TARGET)
    found = page.evaluate('''([age, finders]) => {
      GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: 'math' } }, true);
      const picked = finders.map(source => QUESTIONS.find(question => question.area === 'math' && eval(source)(question)) || null);
      const bank = QuestionBank;
      const ready = picked.filter(Boolean);
      window.QuestionBank = { ...bank, pick: () => ready.map(question => ({ ...question })) };
      return picked.map(question => question && question.id);
    }''', [age, finders])
    if not any(found):
        context.close()
        return None, None, found
    encounter(page, TARGET, False)
    answer_shadow(page, TARGET)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    return context, page, found


def settled(page, qid):
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', qid, timeout=15000)
    expect(page.locator(f'{POPUP} .gb-answer').first).to_be_visible()
    page.evaluate('''() => Promise.all(document.getAnimations()
      .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().iterations))
      .map(animation => animation.finished.catch(() => {})))''')
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(400)


MEASURE = '''() => {
  const box = node => node?.getBoundingClientRect() || null;
  const card = box(document.querySelector('.go-battle .gb-card'));
  const picture = box(document.querySelector('.go-battle .gb-art .learning-picture, .go-battle .gb-art .learning-sequence, .go-battle .gb-art .gb-count'));
  const answers = [...document.querySelectorAll('.go-battle .gb-answer')].map(node => node.getBoundingClientRect());
  const answerPictures = [...document.querySelectorAll('.go-battle .gb-answer-picture')].map(node => node.getBoundingClientRect());
  const inside = frame => frame.top >= 0 && frame.left >= 0 && frame.bottom <= innerHeight + .5 && frame.right <= innerWidth + .5;
  const overlap = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5;
  const texts = ['#gb-question', '.go-battle .gb-hint', '.go-battle .gb-read-question', '.gb-run-away'].map(selector => box(document.querySelector(selector))).filter(Boolean);
  const scroller = [...document.querySelectorAll('.go-battle .gb-card, .go-battle .gb-card *')].filter(node => {
    const style = getComputedStyle(node);
    return /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
  }).map(node => node.className);
  const heading = document.querySelector('#gb-question');
  const lineHeight = parseFloat(getComputedStyle(heading).lineHeight) || parseFloat(getComputedStyle(heading).fontSize) * 1.2;
  return {
    pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
    cardInside: Boolean(card && inside(card)),
    answersInside: answers.every(inside),
    minAnswer: [Math.round(Math.min(...answers.map(frame => frame.width))), Math.round(Math.min(...answers.map(frame => frame.height)))],
    picture: picture ? [Math.round(picture.width), Math.round(picture.height)] : null,
    pictureOverText: Boolean(picture && [...texts, ...answers].some(frame => overlap(picture, frame))),
    // 보기 그림이 보기 칸 가로를 얼마나 쓰는지(막대·시계).
    answerPictureShare: answerPictures.length ? Number((Math.min(...answerPictures.map(frame => frame.width)) / Math.min(...answers.map(frame => frame.width))).toFixed(2)) : null,
    answerPicture: answerPictures.length ? [Math.round(answerPictures[0].width), Math.round(answerPictures[0].height)] : null,
    scroller,
    questionLines: Math.round(heading.getBoundingClientRect().height / lineHeight),
    questionText: heading.innerText,
    questionFont: Number(parseFloat(getComputedStyle(heading).fontSize).toFixed(2)),
    answerFont: Number(parseFloat(getComputedStyle(document.querySelector('.go-battle .gb-answer-label')).fontSize).toFixed(2)),
  };
}'''


def run(browser, url, out, tag, sizes):
    results = {}
    pairs = [SHOTS[index:index + 2] for index in range(0, len(SHOTS), 2)]
    for size_name in sizes:
        for pair in pairs:
            ages = {age for _, age, _ in pair}
            # 한 배틀은 한 나이로 연다. 나이가 다르면 한 문제씩.
            groups = [pair] if len(ages) == 1 else [[item] for item in pair]
            for group in groups:
                context, page, ids = open_battle(browser, url, SIZES[size_name], group[0][1], [finder for _, _, finder in group])
                if not page:
                    continue
                try:
                    for (name, age, _), qid in zip(group, ids):
                        if not qid:
                            continue
                        settled(page, qid)
                        key = f'{size_name}-{name}'
                        page.screenshot(path=str(out / f'{tag}-{key}.png'))
                        results[key] = {'id': qid, 'age': age, **page.evaluate(MEASURE)}
                        asked = page.evaluate('id => QUESTIONS.find(question => question.id === id)', qid)
                        values = page.locator(f'{POPUP} .gb-answer .gb-answer-label').all_text_contents()
                        if name in WITH_HINT:
                            wrong = next(index for index, value in enumerate(values) if value != asked['answer'])
                            page.locator(f'{POPUP} .gb-answer').nth(wrong).tap()
                            expect(page.locator(f'{POPUP} .gb-hint')).to_be_visible()
                            settled(page, qid)
                            page.screenshot(path=str(out / f'{tag}-{key}-hint.png'))
                            results[key + '-hint'] = {'id': qid, 'age': age, **page.evaluate(MEASURE)}
                        page.locator(f'{POPUP} .gb-answer').nth(values.index(asked['answer'])).tap()
                finally:
                    context.close()
    (out / f'{tag}-measure.json').write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding='utf-8')
    for key, value in results.items():
        bad = value['pageScroll'] or not value['cardInside'] or not value['answersInside'] or value['pictureOverText'] or value['scroller']
        print(tag, key, 'BAD' if bad else 'ok', json.dumps({k: value[k] for k in ('picture', 'answerPicture', 'answerPictureShare', 'minAnswer', 'questionLines', 'questionText', 'questionFont', 'answerFont')}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url', required=True)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--sizes', default=','.join(SIZES))
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        try:
            run(browser, args.url, out, args.tag, args.sizes.split(','))
        finally:
            browser.close()
