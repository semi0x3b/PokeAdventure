"""로컬 시험 수첩의 세대별 배틀과 변경 전후 화면을 WebKit으로 검사한다."""
import argparse
import json
import math
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


SIZES = [(1024, 768), (768, 1024), (390, 844), (844, 390)]
BATTLE = '.go-battle'
POPUP = '.gb-popup:not(.is-closing)'
QUESTION = f'{POPUP} [data-question-id]'
LIMIT = '#play-limit-status'


def screen(page, name):
    expect(page.locator('body')).to_have_attribute('data-screen', name, timeout=15000)


def click(page, action):
    page.locator(f'[data-action="{action}"]:visible').first.tap()


def sign_in(browser, url, size, seed, target=None, age=5, limit=None, compare=False, *, with_ages=True):
    assert urlsplit(url).hostname in ('localhost', '127.0.0.1')
    width, height = size
    context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True,
                                  service_workers='block', reduced_motion='reduce')
    context.add_init_script('''(() => {
      let seed = SEED;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    })()'''.replace('SEED', str(seed)))
    page = context.new_page()
    page.goto(url, wait_until='domcontentloaded')
    # 1.13.0 부터 잠긴 처음 화면의 「모험 시작」이 새 수첩 만들기를 연다.
    page.locator('.title-scene.is-locked:not([data-waiting=true]) .title-menu [data-action=start]').tap()
    page.locator('#auth-name').fill('시험수첩')
    pin = f'{secrets.randbelow(10000):04}'
    for digit in pin:
        page.locator(f'#auth-form [data-pin-key="{digit}"]').tap()
    page.locator('#auth-form [type="submit"]').tap()
    page.locator('.modal--play-limit, body[data-screen="tutorial"]').wait_for()
    has_play_choice = page.locator('.modal--play-limit').count() > 0
    if has_play_choice:
        mode, amount = limit or ('none', 0)
        if mode != 'none':
            page.locator(f'#play-limit-{mode} input').fill(str(amount))
        page.locator(f'[data-play-mode="{mode}"]').tap()
    screen(page, 'tutorial')
    page.evaluate('''([target, age, withAges]) => {
      const ages = withAges ? { ...GameRules.ageSettings(8), englishAge: age } : {};
      const setup = { settings: { ...ages, sound: false, area: 'english' } };
      if (target) Object.assign(setup, {
        caught: POKEMON.filter(p => p.id !== target).map(p => p.id), companions: [25, 13], companion: 25,
        seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings']
      });
      GameStorage.update(setup, true);
      localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
      localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
    }''', [target, age, with_ages])
    if limit and not has_play_choice:
        page.evaluate('''async ([pin, mode, amount]) => (await GameStorage.confirmPlayLimit(pin))(mode, amount)''', [pin, *limit])
    if target:
        page.reload(wait_until='domcontentloaded')
        screen(page, 'title')
    # 실제 획을 그릴 때 화면에 나오는 화살표 좌표를 읽는다.
    page.evaluate('''() => {
      const guide = GuidedTracingPad;
      window.GuidedTracingPad = { ...guide, create(canvas, options) {
        const pad = guide.create(canvas, options);
        window.qaTrace = { canvas, pad };
        return pad;
      } };
    }''')
    if compare:
        # 두 버전에서 같은 문항과 보기 순서를 만들기 위해 출제 난수만 맞춘다.
        page.evaluate('''() => {
          const bank = QuestionBank;
          window.QuestionBank = { ...bank, pick: options => bank.pick({ ...options, random: () => 0 }) };
          const shuffle = GameRules.shuffle;
          GameRules.shuffle = items => shuffle(items, () => .31);
        }''')
    return context, page


def encounter(page, target, gold):
    click(page, 'start')
    screen(page, 'regions')
    page.evaluate('''gold => {
      // 필드에 들어갈 때 금색 볼을 정하는 난수 한 번만 지정한다. 나머지는 원래 난수와 필드 이동을 쓴다.
      const random = Math.random;
      Math.random = () => {
        if (!(new Error().stack || '').includes('createField@')) return random();
        Math.random = random;
        return gold ? 0 : .5;
      };
    }''', gold)
    page.locator('[data-region="forest"]').tap()
    screen(page, 'field')
    page.evaluate('GameField.setGrassEncounters(false); GameField.setExits(false);')
    ball = page.locator(f'[data-field-ball="{int(gold)}"][data-gold="{str(gold).lower()}"]')
    expect(ball).to_have_count(1)
    if not gold:
        # 필드 애니메이션이 누르는 위치를 프레임마다 갱신한다.
        expect(ball).to_be_visible()
        ball.tap(force=True)
    else:
        # 금색 볼은 지도 멀리 생성될 수 있다. 대상 볼의 키보드 이동 경로로 걸어간다.
        ball.dispatch_event('keydown', {'key': 'Enter'})
    expect(page.locator('.gb-art-silhouette')).to_be_visible(timeout=25000)
    expect(page.locator(BATTLE)).to_have_class('go-battle is-gold' if gold else 'go-battle')
    assert page.locator('.gb-art-silhouette').evaluate(r'''image =>
      Number((image.dataset.assetSource || image.src).match(/\/(\d+)\.[a-z]+(?:\?|$)/)[1])''') == target


def answer_shadow(page, target):
    assert page.locator(QUESTION).count() == 0
    name = page.evaluate('id => POKEMON.find(pokemon => pokemon.id === id).name', target)
    answers = page.locator(f'{POPUP} .gb-answer')
    answers.filter(has=page.get_by_text(name, exact=True)).tap()


def question(page, previous=None):
    prompt = page.locator(QUESTION)
    if previous:
        expect(prompt).not_to_have_attribute('data-question-id', previous, timeout=12000)
    expect(prompt).to_be_visible(timeout=12000)
    qid = prompt.get_attribute('data-question-id')
    details = page.evaluate('id => QUESTIONS.find(q => q.id === id)', qid)
    assert details
    return details


def answer_button(page, asked, wrong=False):
    answers = page.locator(f'{POPUP} .gb-answer')
    labels = answers.locator('.gb-answer-label').all_text_contents()
    assert str(asked['answer']) in labels, (asked['id'], asked['answer'], labels)
    index = next(index for index, label in enumerate(labels) if (label != str(asked['answer'])) == wrong)
    return answers.nth(index)


def answer(page, asked):
    if not asked.get('trace'):
        answer_button(page, asked).tap()
        return
    page.wait_for_function('''() => window.qaTrace?.canvas === document.querySelector('#trace-canvas')''')
    x, y = page.evaluate('''() => {
      const frame = qaTrace.canvas.getBoundingClientRect();
      return [frame.x, frame.y];
    }''')
    stroke = -1
    for _ in range(1000):
        index, complete, marker = page.evaluate('''() => {
          const { strokeIndex, complete, marker } = qaTrace.pad.progress;
          return [strokeIndex, complete, marker];
        }''')
        if complete:
            page.mouse.up()
            return
        if index != stroke:
            if stroke >= 0:
                page.mouse.up()
            stroke = index
            page.mouse.move(x + marker['x'], y + marker['y'])
            page.mouse.down()
        page.mouse.move(x + marker['x'] + 5 * math.cos(marker['angle']), y + marker['y'] + 5 * math.sin(marker['angle']))
    raise AssertionError(f"따라 쓰기 실패 {asked['id']}")


def bar(page, method, total, completed):
    heart = (300 * completed + total // 2) // total
    points = heart if method == 'feed' else max(1, 300 - heart)
    meter = page.locator(f'.gb-hp--{"heart" if method == "feed" else "enemy"}')
    expect(meter).to_have_attribute('aria-valuenow', str(points))
    expect(meter).to_have_attribute('aria-valuemax', '300')
    expect(meter.locator('xpath=following-sibling::strong')).to_have_text(f'{"마음" if method == "feed" else "HP"} {points}/300')
    scale = meter.locator('.gb-hp-fill').evaluate('element => Number(element.style.getPropertyValue("--hp-scale"))')
    assert abs(scale - points / 300) < .00006


def rest(page):
    screen(page, 'rest')
    expect(page.get_by_role('heading', name='조금 쉬고 다시 만나자!')).to_be_visible()
    expect(page.locator(LIMIT)).to_be_hidden()
    expect(page.locator('main button:visible')).to_have_text('부모님과 다시 열기')


def approach_time_limit(page):
    page.evaluate('''() => {
      const limit = GameStorage.state.playLimit;
      GameStorage.addPlayTime(limit.id, Math.max(0, GameRules.playTimeLeft(limit) - 180));
    }''')
    expect(page.locator(f'{LIMIT} .play-limit-value')).to_have_text('00:00', timeout=4000)
    screen(page, 'battle')


def play(browser, url, target, gold, gen, total, method, age, *, expire_at=None, miss=False):
    context, page = sign_in(browser, url, (390, 844), 81267, target, age,
                            ('time', 10) if expire_at else ('catches', 1))
    try:
        encounter(page, target, gold)
        answer_shadow(page, target)
        page.locator(f'[data-method="{method}"]').tap(timeout=16000)
        seen = []
        missed = None
        for completed in range(total):
            asked = question(page, seen[-1]['id'] if seen else None)
            seen.append(asked)
            assert asked['area'] == 'english' and asked['level'] == age - 4
            bar(page, method, total, completed)
            if miss and missed is None and completed > 0 and not asked.get('trace'):
                missed = completed
                answer_button(page, asked, wrong=True).tap()
                expect(page.locator(f'{POPUP} .gb-answer:disabled')).to_have_count(1)
                expect(page.locator('.gb-hp--own')).to_have_attribute('aria-valuenow', '300')
                page.locator(f'{POPUP} .gb-answer:enabled').filter(
                    has_not=page.get_by_text(str(asked['answer']), exact=True)).first.tap()
                expect(page.locator('.gb-hp--own')).to_have_attribute('aria-valuenow', '200')
                expect(page.locator(QUESTION)).to_have_attribute('data-question-id', asked['id'])
                bar(page, method, total, completed)
            if not expire_at:
                expect(page.locator(f'{LIMIT} .play-limit-value')).to_have_text('0/1')
            if expire_at == len(seen):
                approach_time_limit(page)
            answer(page, asked)
            if expire_at == len(seen) and len(seen) < total:
                expect(page.locator('.gb-answer.is-right, .gb-trace-box.is-right')).to_be_visible()
                rest(page)
                assert page.evaluate('id => !GameStorage.state.caught.includes(id)', target)
                break
        else:
            expect(page.locator(BATTLE)).to_have_attribute('data-phase', 'caught', timeout=20000)
            bar(page, method, total, total)
            assert page.evaluate('id => GameStorage.state.caught.filter(found => found === id).length', target) == 1
            if not expire_at:
                expect(page.locator(f'{LIMIT} .play-limit-value')).to_have_text('1/1')
                assert page.evaluate('GameStorage.state.playLimit.caught') == [target]
            expect(page.locator('.gb-result-title')).to_be_visible()
            expect(page.locator('.gb-result-actions button:visible')).to_have_count(0)
            rest(page)
        ids = [asked['id'] for asked in seen]
        patterns = [f"english:{asked['pattern']}" for asked in seen]
        period = 5 if age == 5 else 4
        assert len(set(ids)) == len(ids)
        for offset in range(0, len(patterns), period):
            cycle = patterns[offset:offset + period]
            assert len(set(cycle)) == len(cycle)
            if offset:
                assert patterns[offset - 1] != cycle[0]
        planned, history = page.evaluate('''() => ['recent-questions', 'recent-patterns'].map(key =>
          JSON.parse(localStorage.getItem('pokemon-adventure:' + key + ':' + GameStorage.user.name)))''')
        assert len(planned) == len(set(planned)) == total and planned[:len(ids)] == ids
        assert len(history) == len(set(history)) and set(patterns).issubset(history)
        if len(seen) == total:
            assert history[-1] == patterns[-1]
        results = page.evaluate('JSON.parse(localStorage.getItem("pokemon-adventure:subject-results:" + GameStorage.user.name)).english')
        expected = [1] * len(seen)
        if miss:
            assert missed is not None
            expected[missed] = 0
        assert results == expected
        if miss:
            assert page.evaluate('JSON.parse(localStorage.getItem("pokemon-adventure:review-questions:" + GameStorage.user.name))') == [ids[missed]]
        print(f'{gen}세대 {"금색" if gold else "일반"} {method} · {age}세 영어 {len(seen)}/{total} · '
              f'{"시간 도달" if expire_at else "포획 1마리"} · {", ".join(patterns)}', flush=True)
    finally:
        context.close()


def tutorial(browser, url):
    context, page = sign_in(browser, url, (390, 844), 81267, limit=('catches', 3))
    try:
        for _ in range(3):
            page.locator('[data-tutorial-next]').tap()
        page.locator('[data-tutorial-look="boy"]').tap()
        expect(page.locator('.gb-art-silhouette')).to_be_visible(timeout=15000)
        expect(page.locator('[data-action="run-away"]')).to_have_count(0)
        answer_shadow(page, 25)
        previous = None
        for completed in range(2):
            asked = question(page, previous)
            bar(page, 'feed', 2, completed)
            expect(page.locator('[data-method]')).to_have_count(0)
            expect(page.locator('[data-action="run-away"]')).to_have_count(0)
            answer(page, asked)
            previous = asked['id']
        expect(page.locator(BATTLE)).to_have_attribute('data-phase', 'caught', timeout=20000)
        assert page.evaluate('GameStorage.state.caught') == [25]
        expect(page.locator('.play-limit-value')).to_have_text('0/3')
        print('피카츄 튜토리얼 · 그림자와 2문제 뒤 포획', flush=True)
    finally:
        context.close()


MEASURE = '''() => {
  const selector = '.gb-status--enemy, .gb-status--own, #play-limit-status, .gb-card';
  const rect = element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height].map(value => Math.round(value * 100) / 100);
  };
  const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
  const cards = [...document.querySelectorAll(selector)].filter(visible);
  const controls = [...document.querySelectorAll('.go-battle button, .topbar button')].filter(visible);
  const runAway = controls.filter(control => control.dataset.action === 'run-away');
  return {
    boxes: Object.fromEntries(cards.map(element => [element.id || element.className, rect(element)])),
    buttons: controls.map(rect),
    actions: controls.map(element => element.dataset.action || element.dataset.method || element.dataset.answer),
    hits: controls.filter(element => !element.disabled).every(element => {
      const [x, y, width, height] = rect(element);
      return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }),
    inView: [...cards, ...controls].every(element => {
      const [x, y, width, height] = rect(element);
      return x >= 0 && y >= 0 && x + width <= innerWidth + .02 && y + height <= innerHeight + .02;
    }),
    scroll: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1 ||
      document.querySelector('.gb-card').scrollHeight > document.querySelector('.gb-card').clientHeight + 1,
    runAway: runAway.map(rect),
    heading: document.querySelector('.gb-card h1').textContent,
    choices: [...document.querySelectorAll('.gb-answer-label')].map(element => element.textContent),
    question: document.querySelector('[data-question-id]')?.dataset.questionId || null,
    status: document.querySelector('.gb-status--enemy .gb-hp-number').textContent,
    limit: document.querySelector('#play-limit-status .play-limit-value').textContent,
  };
}'''


def overlap(a, b):
    return min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]) > .5 and min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]) > .5


def compare_version(browser, url, tag, size, total, directory):
    measurements = {}
    target = 492
    for method in ['attack', 'feed']:
        context, page = sign_in(browser, url, size, 81267, target, 6, ('catches', 3), compare=True)
        try:
            def capture(stage):
                page.evaluate('document.fonts.ready.then(() => true)')
                page.wait_for_function('''() => [...document.querySelectorAll('.go-battle img')]
                    .every(image => image.complete && image.naturalWidth > 0)''', timeout=16000)
                page.screenshot(path=directory / f'{tag}-{size[0]}x{size[1]}-{stage}.png', animations='disabled')
                measured = page.evaluate(MEASURE)
                assert measured['inView'] and measured['hits'] and not measured['scroll'], measured
                assert len(measured['runAway']) == 1
                assert len(set(measured['actions'])) == len(measured['actions'])
                for index, button in enumerate(measured['buttons']):
                    assert not any(overlap(button, other) for other in measured['buttons'][index + 1:])
                boxes = measured['boxes']
                card = next(box for name, box in boxes.items() if 'gb-card' in name)
                enemy = next((box for name, box in boxes.items() if 'gb-status--enemy' in name), None)
                assert not overlap(boxes['play-limit-status'], card)
                if enemy:
                    assert not overlap(enemy, boxes['play-limit-status']) and not overlap(enemy, card)
                measurements[stage] = measured

            encounter(page, target, True)
            if method == 'attack':
                capture('shadow')
            answer_shadow(page, target)
            expect(page.locator(f'[data-method="{method}"]')).to_be_visible(timeout=16000)
            if method == 'attack':
                capture('method')
            page.locator(f'[data-method="{method}"]').tap()
            previous = None
            for completed in range(4):
                asked = question(page, previous)
                bar(page, method, total, completed)
                if completed == 3:
                    capture(method)
                    break
                answer(page, asked)
                previous = asked['id']
            page.locator(f'{POPUP} [data-action="run-away"]').tap()
            screen(page, 'field')
            assert page.evaluate('GameStorage.state.playLimit.caught.length') == 0
        finally:
            context.close()
    return measurements


def compare(browser, before, after, directory):
    from PIL import Image, ImageOps

    directory.mkdir(parents=True, exist_ok=True)
    layout = {}
    for size in SIZES:
        key = f'{size[0]}x{size[1]}'
        left = compare_version(browser, before, 'before', size, 4, directory)
        right = compare_version(browser, after, 'after', size, 7, directory)
        width, height = size
        combined = Image.new('RGB', (width * 2 + 8, (height + 8) * 4 - 8), '#4b3a5a')
        for row, stage in enumerate(left):
            for prop in ['heading', 'choices', 'question', 'limit', 'actions']:
                assert left[stage][prop] == right[stage][prop], (key, stage, prop)
            for x, side in [(0, 'before'), (width + 8, 'after')]:
                with Image.open(directory / f'{side}-{key}-{stage}.png') as image:
                    combined.paste(ImageOps.exif_transpose(image), (x, row * (height + 8)))
        combined.save(directory / f'{key}.jpg', quality=86, optimize=True)
        layout[key] = {'before': left, 'after': right}
        (directory / 'layout.json').write_text(json.dumps(layout, ensure_ascii=False, indent=2) + '\n')
        print(f'{key} · 그림자, 포획 방법, 네 번째 문제의 HP·마음 비교', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--before')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--flows', action='store_true')
    parser.add_argument('--case', type=int, help='지정한 세대의 포획만 재검사')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        if args.before and args.output:
            compare(browser, args.before, args.url, args.output)
        if args.flows or args.case:
            for gen, normal, gold in [(1, 10, 144), (2, 152, 249), (3, 252, 384), (4, 387, 492)]:
                if args.case and gen != args.case:
                    continue
                for method in ['attack', 'feed']:
                    play(browser, args.url, normal, False, gen, gen + 1, method, 5)
                    play(browser, args.url, gold, True, gen, gen + 3, method, 6 if method == 'feed' else 5,
                         miss=gen == 3 and method == 'attack')
            if not args.case:
                for step in [6, 7]:
                    play(browser, args.url, 492, True, 4, 7, 'feed', 6, expire_at=step)
                tutorial(browser, args.url)


if __name__ == '__main__':
    main()
