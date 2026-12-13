"""6세 이하 덧셈·뺄셈 그림 힌트를 로컬 시험 수첩의 실제 배틀 문제 창에서 WebKit으로 확인한다.

shots: 정한 문제를 배틀에 내고 문제 창(처음, 첫 오답 뒤 힌트 줄)을 찍는다. 변경 전(main)과 후에 같은 문제 id·보기 순서로 찍는다.
sweep: 그림 힌트가 있는 모든 문제를 같은 문제 창에 차례로 넣어 낱개 크기와 넘침을 잰다.
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402

TARGET = 10  # 캐터피(1세대 일반 볼: 두 문제)
SIZES = {'ipad': (1024, 768), 'phone': (390, 844), 'ipad-portrait': (768, 1024), 'phone-landscape': (844, 390)}
# 한 배틀에 낼 두 문제(문제 글로 찾는다).
PAIRS = [
    ('add', '8 + 5 = 얼마일까요?', 'subtract', '13 − 5 = 얼마일까요?'),
    ('add-blank', '8 + □ = 15', 'subtract-blank', '15 − □ = 8'),
    ('blank-add', '□ + 7 = 15', 'blank-subtract', '□ − 6 = 7'),
    ('three-add', '3 + 7 + 4 = 얼마일까요?', 'three-subtract', '15 − 5 − 4 = 얼마일까요?'),
    ('three-mixed', '9 + 2 − 6 = 얼마일까요?', 'subtract-all', '3 − 3 = 얼마일까요?'),
    ('add-ten', '11 + 9 = 얼마일까요?', 'subtract-ten', '20 − 3 = 얼마일까요?'),
    ('three-add-wide', '8 + 2 + 9 = 얼마일까요?', 'blank-subtract-ten', '□ − 9 = 11'),
]
# 더한 뒤 빼는 섞기: 뺄 수가 더한 수보다 큰 것·두 수 어느 쪽보다도 큰 것·남은 친구가 10묶음이 되는 것.
MIXED = [
    ('mixed-9-2-6', '9 + 2 − 6 = 얼마일까요?', 'mixed-6-5-8', '6 + 5 − 8 = 얼마일까요?'),
    ('mixed-2-9-8', '2 + 9 − 8 = 얼마일까요?', 'mixed-5-8-8', '5 + 8 − 8 = 얼마일까요?'),
    ('mixed-8-9-2', '8 + 9 − 2 = 얼마일까요?', 'mixed-9-9-5', '9 + 9 − 5 = 얼마일까요?'),
]
PAIR_SETS = {'all': PAIRS, 'mixed': MIXED}


def open_battle(browser, url, size, age, prompts):
    context, page = sign_in(browser, url, size, 81267, TARGET)
    ids = page.evaluate('''([age, prompts]) => {
      GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: 'math' } }, true);
      const picked = prompts.map(prompt => QUESTIONS.find(question => question.area === 'math' && question.prompt === prompt));
      if (picked.some(question => !question)) throw Error('문제를 찾지 못함: ' + prompts);
      const bank = QuestionBank;
      // 보기 순서도 문제에 적힌 그대로 내서 변경 전후가 같은 화면이 되게 한다.
      window.QuestionBank = { ...bank, pick: () => picked.map(question => ({ ...question })) };
      return picked.map(question => question.id);
    }''', [age, prompts])
    encounter(page, TARGET, False)
    answer_shadow(page, TARGET)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    return context, page, ids


def settled(page, qid):
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', qid, timeout=15000)
    expect(page.locator(f'{POPUP} .gb-answer').first).to_be_visible()
    page.evaluate('''() => Promise.all(document.getAnimations()
      .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().iterations))
      .map(animation => animation.finished.catch(() => {})))''')
    # 아이콘·동행 그림과 도트 포켓몬 걷기 그림(외부 자료)을 다 받은 뒤 찍는다.
    page.wait_for_load_state('networkidle')
    page.evaluate('''async () => {
      const art = document.querySelector('.gb-count.is-sprite');
      const source = art && getComputedStyle(art).getPropertyValue('--count-art').match(/url\\(['"]?(.+?)['"]?\\)/)?.[1];
      if (source) await new Promise(done => { const image = new Image(); image.onload = image.onerror = done; image.src = source; });
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    }''')
    # 다시 그린 창의 아이콘·배경 그림이 화면에 올라올 틈을 준다(전후 픽셀 대조용).
    page.wait_for_timeout(400)


MEASURE = '''() => {
  const box = selector => document.querySelector(selector)?.getBoundingClientRect() || null;
  const card = box('.go-battle .gb-card');
  const art = document.querySelector('.go-battle .gb-art');
  const picture = art?.querySelector('.gb-count');
  const answers = [...document.querySelectorAll('.go-battle .gb-answer')].map(node => node.getBoundingClientRect());
  const inside = frame => frame.top >= 0 && frame.left >= 0 && frame.bottom <= innerHeight + .5 && frame.right <= innerWidth + .5;
  const overlap = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5;
  const pictureBox = picture?.getBoundingClientRect() || null;
  const hint = box('.go-battle .gb-hint');
  const heading = box('#gb-question');
  const scroller = [...document.querySelectorAll('.go-battle .gb-card, .go-battle .gb-card *')].filter(node => {
    const style = getComputedStyle(node);
    return /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
  }).map(node => node.className);
  return {
    ball: picture ? Number(parseFloat(picture.style.getPropertyValue('--ball')).toFixed(1)) : null,
    sum: Boolean(picture?.classList.contains('gb-sum')),
    items: picture ? picture.querySelectorAll('i').length : 0,
    gone: picture ? picture.querySelectorAll('s').length : 0,
    pictureFits: picture ? picture.offsetWidth <= art.clientWidth && picture.offsetHeight <= art.clientHeight : null,
    pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
    cardInside: inside(card),
    answersInside: answers.every(inside),
    minAnswer: [Math.round(Math.min(...answers.map(frame => frame.width))), Math.round(Math.min(...answers.map(frame => frame.height)))],
    pictureOverText: Boolean(overlap(pictureBox, heading) || overlap(pictureBox, hint) || answers.some(frame => overlap(pictureBox, frame))),
    scroller,
    questionFont: Number(parseFloat(getComputedStyle(document.querySelector('#gb-question')).fontSize).toFixed(2)),
    answerFont: Number(parseFloat(getComputedStyle(document.querySelector('.go-battle .gb-answer-label')).fontSize).toFixed(2)),
  };
}'''


def shots(browser, url, out, tag, sizes, ages, pairs):
    results = {}
    for size_name in sizes:
        for age in ages:
            for first_name, first, second_name, second in pairs:
                context, page, ids = open_battle(browser, url, SIZES[size_name], age, [first, second])
                try:
                    for name, qid in ((first_name, ids[0]), (second_name, ids[1])):
                        settled(page, qid)
                        key = f'{size_name}-{age}-{name}'
                        page.screenshot(path=str(out / f'{tag}-{key}.png'))
                        page.locator('.go-battle .gb-card').screenshot(path=str(out / f'{tag}-{key}-card.png'))
                        results[key] = {'id': qid, **page.evaluate(MEASURE)}
                        asked = page.evaluate('id => QUESTIONS.find(question => question.id === id)', qid)
                        labels = page.locator(f'{POPUP} .gb-answer .gb-answer-label').all_text_contents()
                        wrong = next(index for index, label in enumerate(labels) if label != asked['answer'])
                        page.locator(f'{POPUP} .gb-answer').nth(wrong).tap()
                        expect(page.locator(f'{POPUP} .gb-hint')).to_be_visible()
                        settled(page, qid)
                        page.screenshot(path=str(out / f'{tag}-{key}-hint.png'))
                        results[key + '-hint'] = {'id': qid, 'hint': page.locator(f'{POPUP} .gb-hint').inner_text(), **page.evaluate(MEASURE)}
                        page.locator(f'{POPUP} .gb-answer').nth(labels.index(asked['answer'])).tap()
                finally:
                    context.close()
    (out / f'{tag}-measure.json').write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding='utf-8')
    for key, value in results.items():
        print(tag, key, json.dumps(value, ensure_ascii=False))


SWEEP = '''async measureSource => {
  const measure = eval('(' + measureSource + ')');
  const frame = () => new Promise(done => requestAnimationFrame(() => done()));
  const art = document.querySelector('.go-battle .gb-art');
  const heading = document.querySelector('#gb-question');
  const hint = document.querySelector('.go-battle .gb-hint span:last-child');
  const rows = [];
  for (const question of QUESTIONS.filter(item => item.sum)) {
    heading.textContent = PokemonText.questionPrompt(question.prompt, 'math');
    if (hint) hint.textContent = question.sumHint || question.hint;
    art.innerHTML = LearningArt.sumHtml(question);
    // 그림 칸 크기를 한 번 흔들어 game.js 의 맞춤(ResizeObserver → fitCounting)을 다시 돌린다.
    art.style.height = art.offsetHeight - 2 + 'px';
    await frame(); await frame();
    art.style.height = '';
    await frame(); await frame();
    rows.push({ id: question.id, prompt: question.prompt, pattern: question.pattern, level: question.level, ...measure() });
  }
  return rows;
}'''


def sweep(browser, url, out, sizes):
    for size_name in sizes:
        for with_hint in (False, True):
            context, page, ids = open_battle(browser, url, SIZES[size_name], 6, ['3 + 7 + 4 = 얼마일까요?', '8 + 5 = 얼마일까요?'])
            try:
                settled(page, ids[0])
                if with_hint:
                    labels = page.locator(f'{POPUP} .gb-answer .gb-answer-label').all_text_contents()
                    page.locator(f'{POPUP} .gb-answer').nth(next(index for index, label in enumerate(labels) if label != '14')).tap()
                    expect(page.locator(f'{POPUP} .gb-hint')).to_be_visible()
                    settled(page, ids[0])
                rows = page.evaluate(SWEEP, MEASURE)
            finally:
                context.close()
            name = f'sweep-{size_name}-{"hint" if with_hint else "first"}'
            (out / f'{name}.json').write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
            bad = [row for row in rows if not row['pictureFits'] or row['pageScroll'] or not row['cardInside'] or not row['answersInside']
                   or row['pictureOverText'] or row['scroller'] or not row['ball']]
            smallest = min(rows, key=lambda row: row['ball'] or 0)
            print(name, json.dumps({
                'questions': len(rows), 'bad': len(bad), 'badSample': [(row['prompt'], row['ball'], row['scroller']) for row in bad[:5]],
                'smallestBall': [smallest['ball'], smallest['prompt']],
                'ballUnder24': sorted({row['prompt'] for row in rows if (row['ball'] or 0) < 24})[:12],
                'minAnswer': [min(row['minAnswer'][0] for row in rows), min(row['minAnswer'][1] for row in rows)],
            }, ensure_ascii=False))


def placement(browser, url, out):
    """시작 진단은 저장된 나이가 아니라 지금 진단하는 나이로 그림 힌트를 가른다."""
    for start_age, wants_sum in ((6, True), (7, False)):
        context, page = sign_in(browser, url, SIZES['phone'], 81267, with_ages=False)
        try:
            page.evaluate('''() => GameStorage.update({ caught: [25], companion: 25, companions: [25],
                seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { sound: false } }, true)''')
            page.reload(wait_until='domcontentloaded')
            expect(page.locator('body')).to_have_attribute('data-screen', 'startLevel', timeout=15000)
            qid = page.evaluate('''() => {
              const bank = QuestionBank;
              const asked = QUESTIONS.find(question => question.prompt === '13 − 5 = 얼마일까요?');
              window.QuestionBank = { ...bank, placement: options => options.area === 'math' ? { ...asked } : bank.placement(options) };
              return asked.id;
            }''')
            page.locator(f'[data-start-age="{start_age}"]').tap()
            expect(page.locator('body')).to_have_attribute('data-screen', 'placement', timeout=15000)
            settled(page, qid)
            measured = page.evaluate(MEASURE.replace('.go-battle', '.gb-placement'))
            page.screenshot(path=str(out / f'placement-{start_age}.png'))
            assert measured['sum'] == wants_sum, (start_age, measured)
            assert measured['gone'] == (5 if wants_sum else 0) and measured['items'] == (13 if wants_sum else 18), (start_age, measured)
            assert measured['pictureFits'] and not measured['pageScroll'] and measured['cardInside'] and measured['answersInside'], measured
            print('placement', start_age, json.dumps(measured, ensure_ascii=False))
        finally:
            context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['shots', 'sweep', 'placement'])
    parser.add_argument('--url', required=True)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--tag', default='after')
    parser.add_argument('--sizes', default='ipad,phone')
    parser.add_argument('--ages', default='6,7')
    parser.add_argument('--pairs', default='all', choices=sorted(PAIR_SETS))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        try:
            if args.mode == 'shots':
                shots(browser, args.url, args.out, args.tag, args.sizes.split(','), [int(age) for age in args.ages.split(',')], PAIR_SETS[args.pairs])
            elif args.mode == 'sweep':
                sweep(browser, args.url, args.out, args.sizes.split(','))
            else:
                placement(browser, args.url, args.out)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
