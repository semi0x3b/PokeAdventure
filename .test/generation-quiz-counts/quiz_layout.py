"""로컬 시험 수첩으로 배틀·시작 진단의 문제 창과 회전 전후를 WebKit에서 검사한다."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

import browser as flows

SIZES = [*flows.SIZES, (390, 690), (375, 667), (375, 620), (320, 568), (844, 343), (852, 343)]
CASES = ['creative-565', 'creative-177', 'math-4202', 'korean-342', 'korean-503', 'english-103',
         'math-5953', 'korean-1046', 'english-376', 'creative-200', 'english-052', 'math-4430',
         'creative-076', 'math-4154', 'korean-630', 'english-452', 'placement']
ONE_SCREEN = {f'{w}x{h}' for w, h in flows.SIZES} | {'390x844-safe'}
TOUCH_SCREENS = ONE_SCREEN - {'390x844-safe'} | {'375x620-safe', '852x343'}
TYPE_SWEEPS = {
    'width': [(350, 790), (375, 790), (400, 790), (425, 790)],
    'height': [(390, 690), (390, 730), (390, 770), (390, 810)]
}

MEASURE = r'''() => {
  const rect = element => {
    if (!element || !element.getClientRects().length || getComputedStyle(element).visibility === 'hidden') return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height].map(value => Math.round(value * 100) / 100);
  };
  const card = document.querySelector('.gb-card');
  const node = selector => card.querySelector(selector);
  const selectors = { card: '.gb-card', ask: '.gb-ask', prompt: '.gb-prompt', read: '.gb-read-question', question: '.gb-question',
    art: '.gb-art', hint: '.gb-hint', choices: '.gb-choices', footer: '.gb-run-away', enemy: '.gb-status--enemy',
    own: '.gb-status--own', limit: '#play-limit-status', bubble: '.gb-speech', steps: '.placement-steps' };
  const boxes = Object.fromEntries(Object.entries(selectors).map(([key, selector]) => [key, rect(document.querySelector(selector))]));
  const range = element => { const range = document.createRange(); range.selectNodeContents(element); return [...range.getClientRects()].map(item => [item.x, item.y, item.width, item.height]); };
  const hit = element => {
    const [x, y, width, height] = rect(element);
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  };
  const answers = [...card.querySelectorAll('.gb-answer')].map(button => {
    const box = rect(button);
    const label = button.querySelector('.gb-answer-label');
    const image = button.querySelector('img');
    return { box, hit: hit(button), disabled: button.disabled,
      label: rect(label), labelText: label.hidden ? [] : range(label), picture: rect(image), loaded: !image || image.naturalWidth > 0,
      value: label.textContent, no: button.querySelector('.gb-answer-no').textContent, shortcut: button.getAttribute('aria-keyshortcuts') };
  });
  const visual = [...card.querySelectorAll('.gb-art-silhouette, .gb-visual, .gb-visual.is-letter > span, .learning-picture, .learning-blank, .learning-vertical, .gb-count')].map(el => ({
    kind: el.getAttribute('class'), box: rect(el), loaded: el.tagName !== 'IMG' || el.naturalWidth > 0
  }));
  const scrolling = selector => { const el = node(selector); return el ? [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight] : null; };
  const text = { question: node('.gb-question'), answer: node('.gb-answer-label:not([hidden])'), hint: node('.gb-hint > span:last-child'), footer: node('.gb-run-away') };
  const pixels = Object.fromEntries(Object.entries(text).map(([key, element]) => [key, element && parseFloat(getComputedStyle(element).fontSize)]));
  const cardStyle = getComputedStyle(card);
  const grid = node('.gb-answers');
  const gap = element => ['columnGap', 'rowGap'].map(key => parseFloat(getComputedStyle(element)[key]));
  const padding = element => ['Top', 'Right', 'Bottom', 'Left'].map(side => parseFloat(getComputedStyle(element)['padding' + side]));
  const insets = (outer, inner) => [inner.top - outer.top, outer.right - inner.right,
    outer.bottom - inner.bottom, inner.left - outer.left].map(value => Math.round(value * 100) / 100);
  const spacing = grid && {
    outer: insets(card.closest('.gb-popup').getBoundingClientRect(), card.getBoundingClientRect()),
    card: padding(card), panes: gap(card), question: gap(node('.gb-prompt')),
    choices: insets(node('.gb-choices').getBoundingClientRect(), grid.getBoundingClientRect()),
    grid: gap(grid), button: padding(node('.gb-answer-content') || node('.gb-answer')),
    pictures: [...grid.querySelectorAll('.gb-answer-picture')].map(image => {
      const { width, height } = image.getBoundingClientRect();
      const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
      return [image.naturalWidth * scale, image.naturalHeight * scale].map(value => Math.round(value * 100) / 100);
    })
  };
  return { boxes, visual, answers, cardScroll: [card.scrollWidth - card.clientWidth, card.scrollHeight - card.clientHeight],
    cardInsetLeft: parseFloat(cardStyle.paddingLeft) + parseFloat(cardStyle.borderLeftWidth),
    askScroll: scrolling('.gb-ask'), promptScroll: scrolling('.gb-prompt'), choicesScroll: scrolling('.gb-choices'),
    documentScroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight],
    heading: node('.gb-question').textContent, hint: node('.gb-hint')?.textContent || '',
    pixels, spacing, questionLines: range(text.question), hintLines: text.hint ? range(text.hint) : [],
    footerHit: text.footer && hit(text.footer), listenHit: hit(node('.gb-read-question')),
    listenDisabled: node('.gb-read-question').disabled,
    actions: [...card.querySelectorAll('[data-action]')].map(el => el.dataset.action),
    corners: [...document.querySelectorAll('.topbar button, .gb-corner')].map(rect).filter(Boolean),
    trace: rect(node('#trace-canvas')), traceActions: [...card.querySelectorAll('.gb-trace-buttons button')].map(rect),
    traceReady: Boolean(window.qaTrace?.canvas?.isConnected) };
}'''


def geometry(page, size, safe):
    width, height = size
    page.set_viewport_size({'width': width, 'height': height})
    page.evaluate('''([top, right, bottom, left]) => {
      const root = document.documentElement;
      for (const [side, css] of Object.entries({top, right, bottom, left})) root.style.setProperty('--safe-' + side, css + 'px');
    }''', safe)
    page.wait_for_timeout(270)


def geometry_cases():
    for w, h in SIZES:
        safe = (0, 44, 21, 44) if w > h and h < 521 else (0, 0, 0, 0)
        yield f'{w}x{h}', (w, h), safe
    yield '390x844-safe', (390, 844), (47, 0, 34, 0)
    yield '375x620-safe', (375, 620), (44, 0, 34, 0)
    yield '390x667-safe', (390, 667), (59, 0, 34, 0)
    yield '320x568-safe', (320, 568), (47, 0, 34, 0)


def capture(page, size, safe, img=None):
    geometry(page, size, safe)
    page.evaluate('document.fonts.ready.then(() => true)')
    page.wait_for_function('''() => Array.from(document.querySelectorAll('.gb-card img'))
        .every(image => image.complete && image.naturalWidth > 0)''', timeout=24000)
    if img:
        page.screenshot(path=img, animations='disabled')
    return page.evaluate(MEASURE)


def inside(box, boundary):
    x, y, w, h = box
    left, top, width, height = boundary
    return x >= left - 1 and y >= top - 1 and x + w <= left + width + 1 and y + h <= top + height + 1


def visible_part(box, viewport):
    x, y, w, h = box
    left, top, width, height = viewport
    return [x, max(y, top), w, max(0, min(y + h, top + height) - max(y, top))]


def verify(measured, label, size, safe):
    boxes = measured['boxes']
    card, prompt = boxes['card'], boxes['prompt']
    found = (label, measured['heading'])
    w, h = size
    top, right, bottom, left = safe
    assert inside(card, [left, top, w - left - right, h - top - bottom]), found
    assert max(measured['documentScroll'] + measured['cardScroll']) <= 1, found
    assert max(measured['choicesScroll']) <= 1, (found, measured['choicesScroll'])
    assert measured['promptScroll'][0] <= 1 and prompt[3] > 1, (found, prompt, measured['promptScroll'])
    assert not measured['corners'], found
    if label in ONE_SCREEN:
        assert measured['promptScroll'][1] <= 1, (found, measured['promptScroll'])
    for name in ('enemy', 'limit', 'steps', 'bubble'):
        if boxes[name]:
            assert not flows.overlap(boxes[name], card), (found, name, boxes[name], card)
    if boxes['enemy'] and boxes['limit']:
        assert not flows.overlap(boxes['enemy'], boxes['limit']), found
    if boxes['steps'] and boxes['limit']:
        assert not flows.overlap(boxes['steps'], boxes['limit']), found

    controls = [boxes[name] for name in ('read', 'choices', 'footer') if boxes[name]]
    for box in controls:
        assert inside(box, card), (found, box, card)
    assert measured['listenDisabled'] or measured['listenHit'], found
    assert measured['footerHit'] and boxes['footer'][3] >= 36, found
    assert abs(boxes['footer'][0] - card[0] - measured['cardInsetLeft']) <= 1, found
    if w > h:
        assert boxes['ask'][0] + boxes['ask'][2] <= boxes['choices'][0] + 1, found
    else:
        assert boxes['ask'][1] + boxes['ask'][3] <= boxes['choices'][1] + 1, found
        assert boxes['choices'][1] + boxes['choices'][3] <= boxes['footer'][1] + 1, found
    for key in ('question', 'hint'):
        if boxes[key]:
            assert all(inside(line, boxes[key]) for line in measured[f'{key}Lines']), (found, key)
    lower_bounds = {'question': 18, 'answer': 18, 'hint': 15, 'footer': 15}
    for key, minimum in lower_bounds.items():
        pixels = measured['pixels'][key]
        assert pixels is None or pixels >= minimum, (found, key, pixels)
    assert len(measured['actions']) == len(set(measured['actions'])), found
    assert measured['actions'].count('read-question') == 1, found
    assert sum(action in ['placement-skip', 'run-away'] for action in measured['actions']) == 1, found
    layers = controls + [visible_part(boxes[name], prompt) for name in ('question', 'art', 'hint') if boxes[name]]
    for i, layer in enumerate(layers):
        assert not any(flows.overlap(layer, other) for other in layers[i + 1:]), (found, layers)

    for art in measured['visual']:
        assert art['loaded'] and inside(art['box'], boxes['art']), (found, art, boxes['art'])
    if measured['trace']:
        assert measured['traceReady'] and inside(measured['trace'], boxes['choices']), found
        assert all(inside(button, boxes['choices']) for button in measured['traceActions']), found
        assert not any(flows.overlap(measured['trace'], button) for button in measured['traceActions']), found
        return
    assert len(measured['answers']) == 4, found
    for index, answer in enumerate(measured['answers'], 1):
        assert answer['no'] == answer['shortcut'] == str(index), found
        assert answer['disabled'] or answer['hit'], (found, index, answer['box'])
        assert answer['loaded'] and inside(answer['box'], boxes['choices']), (found, index, answer['box'])
        assert answer['box'][3] >= (44 if w > h else 52) - 1, (found, index, answer['box'])
        children = [answer[name] for name in ('label', 'picture') if answer[name]] + answer['labelText']
        assert all(inside(child, answer['box']) for child in children), (found, index, answer['box'], children)
        if answer['label'] and answer['picture']:
            assert not flows.overlap(answer['label'], answer['picture']), (found, index)


def capture_sizes(page, prefix, directory, regression):
    cases = {}
    for label, size, safe in geometry_cases():
        img = directory / f'{prefix}-{label}.png' if directory else None
        measured = capture(page, size, safe, img)
        if regression:
            verify(measured, label, size, safe)
        cases[label] = measured
    return cases


def measure_type(page, regression):
    result = {}
    for axis, sizes in TYPE_SWEEPS.items():
        readings = [capture(page, size, (0, 0, 0, 0)) for size in sizes]
        result[axis] = {
            f'{w}x{h}': {key: reading[key] for key in ('pixels', 'boxes')}
            for (w, h), reading in zip(sizes, readings)
        }
        if regression:
            for text, (low, high) in {'question': (18, 38), 'answer': (26, 38), 'hint': (15, 18)}.items():
                values = [reading['pixels'][text] for reading in readings]
                assert all(low <= value <= high for value in values), (axis, text, values)
                steps = [b - a for a, b in zip(values, values[1:])]
                assert all(abs(step) < 3 for step in steps) and max(values) - min(values) > .05, (axis, text, values)
                if text != 'answer':
                    assert all(step >= 0 for step in steps), (axis, text, values)
    return result


def scroll_hint(page, image=None):
    geometry(page, (320, 568), (47, 0, 34, 0))
    prompt = page.locator('.gb-prompt')
    box = prompt.bounding_box()
    fixed = ['read', 'choices', 'footer']
    before = page.evaluate(MEASURE)['boxes']
    assert prompt.evaluate('el => el.scrollHeight > el.clientHeight && el.scrollTop === 0')
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.mouse.wheel(0, 300)
    page.wait_for_function('''() => {
      const prompt = document.querySelector('.gb-prompt');
      const hint = document.querySelector('.gb-hint');
      return prompt.scrollTop > 0 && hint.getBoundingClientRect().bottom <= prompt.getBoundingClientRect().bottom + 1;
    }''')
    after = page.evaluate(MEASURE)['boxes']
    assert all(before[name] == after[name] for name in fixed)
    if image:
        page.screenshot(path=image, animations='disabled')


def choose(page, ids, audio):
    page.evaluate('''([ids, speech]) => {
      const bank = QuestionBank;
      // 실제 데이터와 렌더 경로를 쓰고 출제 순서만 고정한다.
      window.QuestionBank = { ...bank, pick: () => ids.map(id => QUESTIONS.find(q => q.id === id)) };
      const shuffle = GameRules.shuffle;
      GameRules.shuffle = items => shuffle(items, () => .31);
      if (speech) {
        // 헤드리스에는 기기 음성이 없어 브라우저 음성 API의 호출만 확인한다.
        window.qaSpoken = [];
        const voices = [{lang: 'en-US', name: 'QA English'}, {lang: 'ko-KR', name: 'QA Korean'}];
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
        Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
          getVoices: () => voices, cancel() {}, speaking: false, pending: false,
          speak(utterance) {
            qaSpoken.push({ text: utterance.text, lang: utterance.lang });
            utterance.onstart?.();
            queueMicrotask(() => utterance.onend?.());
          }
        } });
        GameStorage.update({ settings: { ...GameStorage.state.settings, sound: true } }, true);
      }
    }''', [ids, audio])


def battle(browser, url, qid, directory, *, audio=False, regression=True, touch_screen=None):
    target = 10
    initial = (390, 844)
    second = 'math-4202' if qid != 'math-4202' else 'creative-177'
    context, page = flows.sign_in(browser, url, initial, 81267, target, 8, ('catches', 3))
    try:
        choose(page, [qid, second], audio)
        flows.encounter(page, target, False)
        measurements = {}
        if qid == 'creative-565' and not touch_screen:
            measurements['shadow'] = capture_sizes(page, 'shadow', directory, regression)
            geometry(page, initial, (0,0,0,0))
        flows.answer_shadow(page, target)
        page.locator('[data-method="attack"]').tap(timeout=18000)
        problem = flows.question(page)
        assert problem['id'] == qid, problem
        label, size, safe = touch_screen or ('390x844', initial, (0, 0, 0, 0))
        if touch_screen:
            geometry(page, size, safe)
        if audio:
            speaker = page.get_by_role('button', name='문제 다시 듣기')
            expect(speaker).to_be_enabled()
            spoken_count = page.evaluate('qaSpoken.length')
            speaker.tap()
            page.wait_for_function('count => qaSpoken.length > count', arg=spoken_count)
            if problem.get('listen'):
                assert problem['listen'] not in page.locator('.gb-question').inner_text()
                lang = 'en-US' if problem['area'] == 'english' else 'ko-KR'
                page.wait_for_function('''([word, lang]) => {
                    const withoutPunctuation = text => text.trim().replace(/[.!?]+$/, '');
                    return qaSpoken.some(u => u.lang === lang && withoutPunctuation(u.text).endsWith(withoutPunctuation(word)));
                }''', arg=[problem['listen'], lang])
        else:
            expect(page.get_by_role('button', name='문제 다시 듣기')).to_be_disabled()
            if problem.get('listen'):
                assert problem['listen'] in page.locator('.gb-question').inner_text()
        if qid == 'creative-565' and not touch_screen:
            measurements['question'] = {'390x844': capture(page, initial, (0,0,0,0))}
        if not problem.get('trace'):
            page.evaluate('''() => {
              document.addEventListener('click', () => {
                const clickAt = performance.now();
                const hint = new MutationObserver(() => {
                  if (!document.querySelector('.gb-hint')) return;
                  window.qaHintMs = performance.now() - clickAt;
                  hint.disconnect();
                });
                hint.observe(document.querySelector('#main'), { childList: true, subtree: true });
              }, { capture: true, once: true });
            }''')
            flows.answer_button(page, problem, wrong=True).tap()
            expect(page.locator('.gb-hint')).to_be_visible()
            expect(page.locator('.gb-answer:disabled')).to_have_count(1)
            if regression:
                page.evaluate('document.fonts.ready.then(() => true)')
                page.wait_for_function('''() => Array.from(document.querySelectorAll('.gb-card img'))
                    .every(image => image.complete && image.naturalWidth > 0)''', timeout=24000)
                verify(page.evaluate(MEASURE), label, size, safe)
            expect(page.locator('#battle-speech')).not_to_be_visible(timeout=7000)
            measurements['hintMs'] = page.evaluate('qaHintMs')
        key = 'trace' if problem.get('trace') else 'hint'
        if touch_screen:
            measurements[key] = capture(page, size, safe)
            verify(measurements[key], label, size, safe)
        else:
            measurements[key] = capture_sizes(page, f'{qid}-{"on" if audio else "off"}', directory, regression)
            if regression and qid == 'english-452' and not audio:
                for short in ('375x620-safe', '852x343'):
                    lines = {line[1] for line in measurements[key][short]['questionLines']}
                    assert len(lines) >= 2, (short, lines)
            if qid == 'creative-177':
                measurements['typeSweeps'] = measure_type(page, regression)
            if regression and qid in ['creative-565', 'creative-200']:
                scroll_hint(page, directory / f'{qid}-scrolled-320x568-safe.png' if directory else None)
            geometry(page, (375, 620), (0,0,0,0))
        if problem.get('trace'):
            eraser = page.locator('[data-action="eraser-trace"]')
            flows.click(page, 'eraser-trace')
            expect(eraser).to_have_attribute('aria-pressed', 'true')
            flows.click(page, 'eraser-trace')
            expect(eraser).to_have_attribute('aria-pressed', 'false')
        if qid == 'creative-177' and not touch_screen:
            shortcut = flows.answer_button(page, problem).get_attribute('aria-keyshortcuts')
            page.keyboard.press(shortcut)
        else:
            flows.answer(page, problem)
        measurements['next'] = flows.question(page, previous=qid)['id']
        assert measurements['next'] == second
        if not touch_screen:
            geometry(page, (844, 390), (0,44,21,44))
        flows.click(page, 'run-away')
        flows.screen(page, 'field')
        return measurements
    finally:
        context.close()


def placement(browser, url, directory, regression, touch_screen=None):
    size = (390, 844)
    context, page = flows.sign_in(browser, url, size, 81267, with_ages=False)
    try:
        page.evaluate('''() => GameStorage.update({ caught: [25], companion: 25, companions: [25],
            seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { sound: false } }, true)''')
        page.reload(wait_until='domcontentloaded')
        flows.screen(page, 'startLevel')
        page.evaluate('''() => {
          const bank = QuestionBank;
          const ids = { math: ['math-4202', 'math-5953'], korean: ['korean-342', 'korean-503'],
            english: ['english-103', 'english-376'], creative: ['creative-565', 'creative-200'] };
          window.QuestionBank = { ...bank, placement: ({area, used}) => ids[area].map(id => QUESTIONS.find(q => q.id === id))
            .find(q => !used.includes(bank.patternKey(q))) };
        }''')
        page.locator('[data-start-age="7"]').tap()
        flows.screen(page, 'placement')
        if touch_screen:
            label, size, safe = touch_screen
        results = {}
        previous = None
        for i in range(8):
            asked = flows.question(page, previous)
            if asked['area'] not in results:
                if touch_screen:
                    measured = capture(page, size, safe)
                    verify(measured, label, size, safe)
                    results[asked['area']] = measured
                else:
                    results[asked['area']] = capture_sizes(page, f'placement-{asked["area"]}', directory, regression)
            if len(results) == 4:
                flows.click(page, 'placement-skip')
                flows.screen(page, 'title')
                assert page.evaluate('GameStorage.state.settings.mathAge') == 7
                return results
            if i == 0:
                key = flows.answer_button(page, asked).get_attribute('aria-keyshortcuts')
                page.keyboard.press(key)
            else:
                flows.answer_button(page, asked, wrong=bool(i % 2)).tap()
            previous = asked['id']
        raise AssertionError(results.keys())
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('url')
    parser.add_argument('output', type=Path)
    parser.add_argument('--cases', nargs='+', default=CASES, choices=CASES)
    parser.add_argument('--capture', action='store_true')
    parser.add_argument('--audio', action='store_true')
    parser.add_argument('--baseline', action='store_true', help='수정 전 화면을 기록하고 겹침 검사는 생략한다')
    parser.add_argument('--touch-matrix', action='store_true', help='기준 화면과 짧은 폰에서 보기와 도망가기·건너뛰기를 직접 누른다')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.webkit.launch()
        if args.touch_matrix:
            result = {}
            for case in geometry_cases():
                if case[0] in TOUCH_SCREENS:
                    result[case[0]] = {
                        'battle': battle(browser, args.url, 'creative-177', None, audio=True, touch_screen=case),
                        'placement': placement(browser, args.url, None, True, touch_screen=case)
                    }
                    print(case[0], flush=True)
            (args.output / 'touch-matrix.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            return
        for name in args.cases:
            directory = args.output if args.capture else None
            if name == 'placement':
                result = placement(browser, args.url, directory, not args.baseline)
            else:
                result = battle(browser, args.url, name, directory, audio=args.audio, regression=not args.baseline)
            tag = '-on' if args.audio else ''
            (args.output / f'{name}{tag}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            print(name, flush=True)


if __name__ == '__main__':
    main()
