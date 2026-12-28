"""6세 이하 빈칸 셈(이야기·자리 그림) 화면을 WebKit 으로 찍고 잰다. 로컬 시험 수첩만 쓴다.
사용: python3 .test/blank-slots/browser.py <주소> <결과 폴더> <questions|places|rotate|sweep> [크기,크기…]
주소는 빌드 결과를 띄운 것: npm run build && SERVE_DIST=1 PORT=4510 npm start
questions: 배틀 한 판에 여섯 식을 차례로 낸다(틀린 뒤 힌트까지). places: 시작 진단·오늘의 연습·소리로 읽는 글·7세. sweep: 이야기가 있는 식 전부.
BEFORE=1 이면 바꾸기 전 빌드를 같은 순서로 찍기만 한다."""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault('PW_TEST_SCREENSHOT_NO_FONTS_READY', '1')
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import QUESTION, answer_button, answer_shadow, encounter, screen, sign_in

NEW = not os.environ.get('BEFORE')
SIZES = [(390, 664), (390, 844), (844, 390), (667, 331), (768, 1024), (768, 964), (1024, 768), (1024, 708), (1180, 820)]
# 이름, 식, 틀린 뒤도 찍을지.
ASKED = [('add5', '2 + □ = 5', False), ('add15', '8 + □ = 15', True), ('sub15', '15 − □ = 8', True),
         ('add26', '22 + □ = 26', True), ('add29', '20 + □ = 29', False), ('sub29', '29 − □ = 20', True)]
MEASURE = '''() => {
  const box = selector => document.querySelector('.go-battle ' + selector)?.getBoundingClientRect();
  const card = document.querySelector('.go-battle .gb-card'), prompt = document.querySelector('.go-battle .gb-prompt');
  const answers = [...document.querySelectorAll('.go-battle .gb-answer')].map(b => b.getBoundingClientRect());
  const seen = rect => rect && rect.width ? rect : null;
  const art = box('.gb-art'), picture = box('.gb-count'), story = seen(box('.gb-story')), title = box('.gb-question'), hint = box('.gb-hint'), listen = box('.gb-read-question');
  const parts = [listen, title, story, picture, hint].filter(Boolean);
  const hits = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5;
  const away = box('.gb-run-away'), items = [...document.querySelectorAll('.go-battle .gb-count i')].map(i => i.getBoundingClientRect().width);
  return { page: Math.max(0, document.scrollingElement.scrollHeight - innerHeight), card: card.scrollHeight - card.clientHeight, prompt: prompt.scrollHeight - prompt.clientHeight,
    outside: Boolean(picture && !(picture.top >= art.top - 1 && picture.bottom <= art.bottom + 1 && picture.left >= art.left - 1 && picture.right <= art.right + 1)) || !answers.every(r => r.top >= 0 && r.bottom <= innerHeight + .5 && r.right <= innerWidth + .5),
    overlap: parts.some((a, i) => parts.slice(i + 1).some(b => hits(a, b))) || parts.some(a => answers.some(b => hits(a, b))) || Boolean(away && parts.some(a => hits(a, away))),
    smallAnswer: answers.some(r => Math.min(r.width, r.height) < 44),
    big: Math.round(Math.max(0, ...items)), small: Math.round(Math.min(...items, 99)), slots: document.querySelectorAll('.go-battle .gb-count u').length, gone: document.querySelectorAll('.go-battle .gb-count s').length,
    story: document.querySelector('.go-battle .gb-story')?.innerText || '', storyShown: Boolean(story), hint: document.querySelector('.go-battle .gb-hint')?.innerText || '' };
}'''
PROBLEMS = ('page', 'card', 'prompt', 'outside', 'overlap', 'smallAnswer')
# 도트 포켓몬은 바깥 저장소 그림이라 문제보다 늦게 올 수 있다.
PICTURE = r'''async () => {
  const item = document.querySelector('.go-battle .gb-count i');
  const url = item && /url\("([^"]+)"\)/.exec(getComputedStyle(item).backgroundImage)?.[1];
  if (!url) return;
  const load = () => new Promise((resolve, reject) => { const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = url; });
  for (let turn = 0; ; turn++) {
    try { await load(); return; } catch (error) { if (turn === 4) throw Error('포켓몬 그림을 못 받음'); await new Promise(resolve => setTimeout(resolve, 1500)); }
  }
}'''


def shot(page, out, size, name, report):
    page.evaluate(PICTURE)
    page.wait_for_timeout(900)
    page.screenshot(path=str(out / f'{size[0]}x{size[1]}-{name}.png'))
    report[name] = page.evaluate(MEASURE)


def notebook(playwright, url, size, age, target=10):
    browser = playwright.webkit.launch()
    _, page = sign_in(browser, url, size, 81267, target)
    page.evaluate('age => GameStorage.update({ settings: { ...GameRules.ageSettings(age), sound: false, area: "math" } }, true)', age)
    return browser, page


def ask(page, prompts):
    """출제와 한 판의 문제 수만 정하고 나머지는 실제 배틀 그대로."""
    asked = page.evaluate('''prompts => {
      const picked = prompts.map(prompt => QUESTIONS.find(question => question.prompt === prompt));
      const bank = QuestionBank, newBattle = GameRules.newBattle;
      window.QuestionBank = { ...bank, pick: () => picked.map(question => ({ ...question })) };
      GameRules.newBattle = (pokemon, gold) => ({ ...newBattle(pokemon, gold), total: picked.length });
      return picked;
    }''', prompts)
    encounter(page, 10, False)
    answer_shadow(page, 10)
    page.locator('[data-method="attack"]').tap(timeout=16000)
    return asked


def questions(playwright, url, out, size):
    report = {}
    browser, page = notebook(playwright, url, size, 6)
    asked = ask(page, [prompt for _, prompt, _ in ASKED])
    for index, ((name, _, wrong), question) in enumerate(zip(ASKED, asked)):
        expect(page.locator(QUESTION)).to_have_attribute('data-question-id', question['id'], timeout=20000)
        shot(page, out, size, name, report)
        if wrong:
            answer_button(page, question, wrong=True).tap()
            page.wait_for_timeout(700)
            shot(page, out, size, name + '-hint', report)
            if NEW:
                assert report[name + '-hint']['hint'].strip() == question['sumHint'], report[name + '-hint']
        if NEW:
            assert report[name]['story'].split() == ' '.join(question['story']).split(), report[name]
        if index < len(ASKED) - 1:
            answer_button(page, question).tap()
    browser.close()
    return report


def places(playwright, url, out, size):
    """배틀 밖의 두 문제 창과 소리, 7세에서는 전과 같은지."""
    report = {}
    # 소리: 엔진에 넘기는 글을 가로챈다. 문제가 뜰 때 한 번, 다시 듣기에 한 번.
    browser, page = notebook(playwright, url, size, 6)
    page.evaluate('''() => { GameStorage.update({ settings: { sound: true } }, true); window.said = [];
      speechSynthesis.speak = u => { said.push(u.text); setTimeout(() => { u.onstart?.(); u.onend?.(); }, 10); }; }''')
    question = ask(page, ['8 + □ = 15', '15 − □ = 8'])[0]
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', question['id'], timeout=20000)
    page.wait_for_timeout(2500)
    first = [text for text in page.evaluate('said') if '마리' in text or '15' in text]
    page.evaluate('() => { said.length = 0; }')
    page.locator('.gb-read-question').tap()
    page.wait_for_timeout(1200)
    report['said'] = {'first': first, 'again': page.evaluate('said')}
    browser.close()
    # 7세: 같은 식이 나와도 이야기도 그림도 없다.
    browser, page = notebook(playwright, url, size, 7)
    ask(page, ['8 + □ = 15', '15 − □ = 8'])
    expect(page.locator(QUESTION)).to_be_visible(timeout=20000)
    shot(page, out, size, 'seven', report)
    assert not report['seven']['story'] and not page.locator('.gb-count').count(), report['seven']
    browser.close()
    # 오늘의 연습(도감을 다 모은 수첩의 처음 화면 첫 버튼).
    browser, page = notebook(playwright, url, size, 6)
    page.evaluate("""() => {
      GameStorage.update({ caught: POKEMON.map(pokemon => pokemon.id) }, true);
      const bank = QuestionBank, picked = ['15 − □ = 8', '22 + □ = 26', '8 + □ = 15'].map(prompt => QUESTIONS.find(question => question.prompt === prompt));
      window.QuestionBank = { ...bank, pick: () => picked.map(question => ({ ...question })) };
      document.querySelector('.title-menu [data-action=start]').dataset.action = 'practice';
    }""")
    page.locator('.title-menu [data-action=practice]').first.tap()
    screen(page, 'practice')
    for name in ('practice-sub15', 'practice-add26'):
        question = page.evaluate('id => QUESTIONS.find(question => question.id === id)', page.locator('[data-question-id]').get_attribute('data-question-id'))
        shot(page, out, size, name, report)
        assert report[name]['story'].split() == ' '.join(question['story']).split(), report[name]
        page.locator('.daily-practice .gb-answer').nth(question['options'].index(question['answer'])).tap()
        expect(page.locator('[data-question-id]')).not_to_have_attribute('data-question-id', question['id'], timeout=15000)
    browser.close()
    # 문제로 맞추기(시작 진단과 같은 화면).
    browser, page = notebook(playwright, url, size, 6)
    page.evaluate("""() => {
      const bank = QuestionBank;
      window.QuestionBank = { ...bank, placement: options => options.area === 'math' ? { ...QUESTIONS.find(question => question.prompt === '8 + □ = 15') } : bank.placement(options) };
    }""")
    page.locator('#menu-button').tap()
    page.locator('.menu-grid [data-action=settings]').tap()
    page.locator('details[data-group=subjects] summary').tap()
    page.locator('[data-action=placement-open]').tap()
    screen(page, 'placement')
    shot(page, out, size, 'placement', report)
    assert '8마리 있어.' in report['placement']['story'], report['placement']
    browser.close()
    return report


def rotate(playwright, url, out, size):
    """세로 ↔ 가로: 돌린 뒤와 다시 돌아온 뒤, 틀린 뒤 힌트가 있는 채로도 돌린다."""
    report = {}
    turned = {'width': size[1], 'height': size[0]}
    browser, page = notebook(playwright, url, size, 6)
    question = ask(page, ['22 + □ = 26', '15 − □ = 8'])[0]
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', question['id'], timeout=20000)
    shot(page, out, size, 'rotate-start', report)
    page.set_viewport_size(turned)
    shot(page, out, size, 'rotate-turned', report)
    answer_button(page, question, wrong=True).tap()
    page.wait_for_timeout(700)
    shot(page, out, size, 'rotate-turned-hint', report)
    page.set_viewport_size({'width': size[0], 'height': size[1]})
    shot(page, out, size, 'rotate-back-hint', report)
    browser.close()
    return report


def sweep(playwright, url, out, size):
    """이야기가 있는 식 전부를 같은 문제 창에 차례로 넣어 잰다. 틀린 뒤 힌트가 있는 채로도."""
    report = {}
    browser, page = notebook(playwright, url, size, 6)
    question = ask(page, ['8 + □ = 15', '15 − □ = 8'])[0]
    expect(page.locator(QUESTION)).to_have_attribute('data-question-id', question['id'], timeout=20000)
    page.wait_for_timeout(1500)
    for name in ('sweep', 'sweep-hint'):
        if name == 'sweep-hint':
            answer_button(page, question, wrong=True).tap()
            page.wait_for_timeout(1500)
        rows = page.evaluate("""async problems => {
          const measure = MEASURE;
          const frame = () => new Promise(done => requestAnimationFrame(done));
          const pick = selector => document.querySelector('.go-battle ' + selector);
          const art = pick('.gb-art'), rows = [];
          // 배치는 더하기·빼기, 전체 수, 있는 수의 자릿수로만 달라진다. 같은 배치는 한 문제만 잰다.
          const shapes = new Map(QUESTIONS.filter(item => item.story).map(item => [[item.pattern, item.story.join(' ').replace(/\\d/g, '0'), Math.max(...item.prompt.match(/\\d+/g))].join(), item]));
          for (const question of shapes.values()) {
            pick('#gb-question').textContent = question.prompt;
            pick('.gb-story').innerHTML = question.story.map(part => `<span>${part}</span>`).join(' ');
            if (pick('.gb-hint')) pick('.gb-hint').lastElementChild.textContent = question.sumHint;
            art.innerHTML = LearningArt.sumHtml(question);
            // 칸 크기를 흔들어 game.js 의 맞춤(ResizeObserver → fitCounting)을 다시 돌린다.
            art.style.height = art.offsetHeight - 2 + 'px';
            await frame(); await frame();
            art.style.height = '';
            await frame(); await frame();
            rows.push({ ...measure(), asked: question.prompt });
          }
          return rows;
        }""".replace('MEASURE', MEASURE), None)
        bad = [row['asked'] for row in rows if any(row[key] for key in PROBLEMS)]
        smallest = min(rows, key=lambda row: row['big'])
        report[name] = {**smallest, **{key: any(row[key] for row in rows) for key in PROBLEMS}}
        print(f'{size[0]}x{size[1]}', name, f"배치 {len(rows)}가지 · 문제 있는 식 {len(bad)} {bad[:4]} · 셀 낱개가 가장 작은 식 {smallest['asked']} {smallest['big']}px")
    browser.close()
    return report


def main():
    url, out, mode = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    out.mkdir(parents=True, exist_ok=True)
    sizes = [tuple(map(int, item.split('x'))) for item in sys.argv[4].split(',')] if len(sys.argv) > 4 else SIZES

    def one(size):
        with sync_playwright() as playwright:
            return f'{size[0]}x{size[1]}', globals()[mode](playwright, url, out, size)
    with ThreadPoolExecutor(int(os.environ.get('BROWSERS', 4))) as pool:
        reports = dict(pool.map(one, sizes))
    (out / f'{mode}.json').write_text(json.dumps(reports, ensure_ascii=False, indent=1))
    bad = 0
    for size, report in reports.items():
        for name, values in report.items():
            problems = {key: values[key] for key in PROBLEMS if values.get(key)}
            bad += bool(problems)
            print(size, name, *([values] if name == 'said' else [f"낱개 {values['big']}/{values['small']}px 빈자리 {values['slots']} 떠남 {values['gone']} 이야기 {'보임' if values['storyShown'] else '안 보임'}", f'문제: {problems}' if problems else '']))
    print('문제 있는 화면', bad)
    if NEW and bad:
        sys.exit(1)


if __name__ == '__main__':
    main()
