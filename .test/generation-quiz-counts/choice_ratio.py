"""같은 문제를 실제 배틀로 열어 보기 크기와 여백을 기록한다."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

import browser as flows
import quiz_layout as layout


CASES = {
    'numbers': ('math-4202', 4),
    'shapes-and-text': ('math-4009', 4),
    'jamo': ('korean-001', 4),
    'long-korean': ('korean-451', 4),
    'long-english': ('english-376', 4),
    'emoji-pictures': ('english-377', 4),
    'pictures': ('creative-565', 4),
    'long-story': ('creative-200', 4),
    'two': ('math-4202', 2),
    'three': ('creative-565', 3),
}
SCREENS = [(w, h, (0, 44, 21, 44) if w > h and h < 521 else (0, 0, 0, 0)) for w, h in flows.SIZES]
SHORT_SCREENS = [(320, 568, (47, 0, 34, 0)), (852, 343, (0, 44, 21, 44))]

def adjust_first_question(page, count):
    page.evaluate('''count => {
      const bank = QuestionBank;
      window.QuestionBank = { ...bank, pick: options => {
        const [first, ...rest] = bank.pick(options);
        const choices = first.options.filter(option => option !== first.answer).slice(0, count - 1);
        return [{ ...first, options: [first.answer, ...choices] }, ...rest];
      } };
    }''', count)


def verify(data, count, label, size):
    boxes, answers, spacing = (data[key] for key in ('boxes', 'answers', 'spacing'))
    assert len(answers) == count, label
    assert max(data['cardScroll'] + data['choicesScroll'] + data['documentScroll']) <= 1, label
    assert data['promptScroll'][0] <= 1 and data['boxes']['prompt'][3] > 1, label
    if size in flows.SIZES:
        assert data['promptScroll'][1] <= 1, (label, data['promptScroll'])
    assert not flows.overlap(boxes['ask'], boxes['choices']), label
    assert len(data['actions']) == len(set(data['actions'])), label
    assert max(spacing['card']) - min(spacing['card']) < .1, (label, spacing['card'])
    assert abs(spacing['grid'][0] - spacing['grid'][1]) < .1, (label, spacing['grid'])
    for index, answer in enumerate(answers, 1):
        _, _, width, height = answer['box']
        assert min(width, height) >= 51.99, (label, answer['box'])
        assert 1 / 1.8 <= width / height <= 1.8, (label, answer['box'])
        assert answer['loaded'] and (answer['hit'] or answer['disabled']), (label, index)
        assert answer['shortcut'] == str(index), (label, index)
        assert layout.inside(answer['box'], boxes['choices']), (label, answer['box'], boxes['choices'])
        children = [answer[key] for key in ('label', 'picture') if answer[key]] + answer['labelText']
        assert all(layout.inside(child, answer['box']) for child in children), (label, answer['value'], children)
        if answer['label'] and answer['picture']:
            assert not flows.overlap(answer['label'], answer['picture']), (label, answer['value'])

    # 답의 수만큼 행을 쓰고 세 번째 보기의 폭과 높이는 앞선 둘과 같다.
    first, second = (answer['box'][1] - (5 if answer['disabled'] else 0) for answer in answers[:2])
    assert abs(first - second) < 1, label
    if count > 2:
        assert answers[2]['box'][1] > answers[0]['box'][1], label
    if count == 3:
        a, b, c = (answer['box'] for answer in answers)
        assert abs(c[0] - (a[0] + b[0]) / 2) < 1 and abs(c[2] - a[2]) < 1, label
    assert all(min(picture) > 0 for picture in spacing['pictures']), label


def capture(page, name, count, output, baseline):
    collected = {}
    for width, height, safe in [*SCREENS, *SHORT_SCREENS]:
        label = f'{name}-{width}x{height}'
        image = output / f'{label}.png' if (width, height) in flows.SIZES else None
        data = layout.capture(page, (width, height), safe, image)
        if not baseline:
            verify(data, count, label, (width, height))
        collected[f'{width}x{height}'] = data
    return collected


def sweep_picture(page, baseline):
    sizes = [(390, h) for h in (660, 699, 700, 701, 740)] + [(w, 1024) for w in (719, 720, 721, 722)]
    pictures = {f'{w}x{h}': max(layout.capture(page, (w, h), (0, 0, 0, 0))['spacing']['pictures'][0])
                for w, h in sizes}
    if not baseline:
        assert pictures['390x660'] < pictures['390x740'], pictures
        for reading in ([pictures[f'390x{h}'] for h in (699, 700, 701)],
                        [pictures[f'{w}x1024'] for w in (719, 720, 721, 722)]):
            assert all(abs(b - a) < 2 for a, b in zip(reading, reading[1:])), pictures
    return pictures


def battle(browser, url, name, output, baseline):
    qid, count = CASES[name]
    context, page = flows.sign_in(browser, url, (390, 844), 81267, target=10, limit=('catches', 3))
    try:
        layout.choose(page, [qid, 'math-001'], False)
        if count != 4:
            adjust_first_question(page, count)
        flows.encounter(page, 10, False)
        if name == 'pictures':
            shadow = capture(page, 'shadow', 4, output, baseline)
            (output / 'shadow.json').write_text(json.dumps(shadow, ensure_ascii=False, indent=2) + '\n')
            layout.geometry(page, (390, 844), (0, 0, 0, 0))
        flows.answer_shadow(page, 10)
        page.locator('[data-method="attack"]').tap(timeout=18000)
        problem = flows.question(page)
        assert problem['id'] == qid
        if count == 4:
            flows.answer_button(page, problem, wrong=True).tap()
            page.locator('.gb-hint').wait_for(state='visible')
            page.locator('#battle-speech').wait_for(state='hidden', timeout=7000)
        result = capture(page, name, count, output, baseline)
        if name == 'pictures':
            pictures = sweep_picture(page, baseline)
            (output / 'picture-sweep.json').write_text(json.dumps(pictures, indent=2) + '\n')
        # 키보드 번호가 같은 칸을 고르고 문항이 넘어간다.
        page.keyboard.press(flows.answer_button(page, problem).get_attribute('aria-keyshortcuts'))
        assert flows.question(page, previous=qid)['id'] == 'math-001'
        return result
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('url')
    parser.add_argument('output', type=Path)
    parser.add_argument('--cases', nargs='+', choices=CASES, default=list(CASES))
    parser.add_argument('--baseline', action='store_true', help='수정 전 측정과 캡처만 한다')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.webkit.launch()
        for name in args.cases:
            result = battle(browser, args.url, name, args.output, args.baseline)
            (args.output / f'{name}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            print(name, flush=True)


if __name__ == '__main__':
    main()
