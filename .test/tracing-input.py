"""사용법: python3 .test/tracing-input.py http://127.0.0.1:4398 /tmp/tracing-result [--check | --captures-only]"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

SIZES = [(768, 1024), (1024, 768), (390, 844)]
WORDS = ('공', '연필', '꼬렛', 'cat')
CASES = ('slow', 'fast', 'wobbly', 'out_of_order', 'backward', 'missing', 'taps', 'scribble')
INIT = """() => {
  for (const name of ['setPointerCapture', 'releasePointerCapture']) {
    const original = HTMLCanvasElement.prototype[name];
    HTMLCanvasElement.prototype[name] = function (id) {
      // 이 파일에서 만든 synthetic pointer ID만 실제 OS 캡처를 생략한다.
      if (id < 1000) return original.call(this, id);
    };
  }
  const addPath = Path2D.prototype.addPath;
  Path2D.prototype.addPath = function (path, matrix) {
    if (window.fixture?.recordLayout && matrix) fixture.matrices.push(matrix);
    return addPath.apply(this, arguments);
  };
  let factory;
  Object.defineProperty(window, 'GuidedTracingPad', {
    get: () => factory,
    set(value) {
      factory = { ...value, create(canvas, options) {
        fixture.matrices = [];
        fixture.recordLayout = true;
        const made = value.create(canvas, options);
        fixture.recordLayout = false;
        Object.assign(fixture, { canvas, pad: made, word: options.text });
        return made;
      }};
    }
  });
  window.fixture = { matrices: [] };
  const schedule = window.setTimeout;
  window.setTimeout = (handler, delay, ...args) =>
    schedule(handler, fixture.keepResult && delay === 500 ? 10000 : delay, ...args);
}"""

SETUP = """word => {
  fixture.book?.destroy();
  const main = document.querySelector('#main');
  document.querySelector('#modal-root').replaceChildren();
  document.body.dataset.screen = 'wordbook';
  fixture.words ||= WORDBOOK_WORDS;
  const entry = fixture.words.find(item => item.word === word)
    || { id: 'fixture', word, language: 'ko', visual: '✏' };
  const language = /[A-Za-z]/.test(word) ? 'en' : word.length > 2 ? 'pokemon' : 'ko';
  WORDBOOK_WORDS = language === 'en' ? [fixture.words.find(item => item.word === '공'), entry] : [{ ...entry, language }];
  fixture.book = Wordbook.mount(main);
  if (language !== 'ko') main.querySelector(`[data-wordbook-value="${language}"]`).click();
  if (language === 'pokemon') {
    // 세 글자 고정 시험 낱말을 실제 포켓몬 탭에서 연다.
    main.querySelector('[data-wordbook-action="list"]').click();
    main.querySelector('[aria-label="꼬렛"]').click();
  }
  document.querySelector('.wordbook-intro')?.remove();
  return { canvas: [fixture.canvas.clientWidth, fixture.canvas.clientHeight],
    touchAction: getComputedStyle(fixture.canvas).touchAction,
    coalesced: typeof PointerEvent.prototype.getCoalescedEvents === 'function' };
}"""

INPUT = """async ({kind, partial = false}) => {
  const { canvas, pad, matrices, word } = fixture;
  const box = canvas.getBoundingClientRect();
  const paths = [...word].flatMap((character, i) => {
    const {a: scale, e: x, f: y} = matrices[i];
    return StrokeLetters.glyph(character).strokes.map(points => points.map(point =>
      ({ x: x + point.x * scale, y: y + point.y * scale, scale })));
  });
  const context = canvas.getContext('2d');
  const rgb = (p) => Array.from(context.getImageData(
    Math.round(p.x / box.width * canvas.width), Math.round(p.y / box.height * canvas.height), 1, 1).data);
  const blue = ([r, g, b, a]) => a > 100 && b > r + 35 && b > g + 15;
  const green = ([r, g, b, a]) => a > 100 && g > r + 35 && g > b + 25;
  const gray = ([r, g, b, a]) => a > 128 && r > 175 && Math.abs(r - g) < 15 && Math.abs(g - b) < 20;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const dispatch = (type, p, id = 1000, primary = true) => canvas.dispatchEvent(new PointerEvent(type, {
    pointerId: id, pointerType: 'touch', isPrimary: primary, cancelable: true, bubbles: true,
    clientX: box.left + p.x, clientY: box.top + p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1
  }));
  const frame = () => new Promise(requestAnimationFrame);
  function widthAtFirstLine(color) {
    const {a: scale, e: x, f: y} = matrices[0];
    let covered = 0;
    for (let dy = -7 * scale; dy <= 7 * scale; dy += .5) {
      if (color(rgb({x: x + 40 * scale, y: y + 10 * scale + dy}))) covered += .5;
    }
    return covered;
  }
  if (kind === 'guide') return widthAtFirstLine(gray);
  const lengths = path => path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);
  function sample(path, step, wobble = false) {
    const points = [];
    let walked = 0;
    path.slice(1).forEach((b, i) => {
      const a = path[i], length = distance(a, b), n = Math.max(1, Math.ceil(length / step));
      for (let j = 0; j < n; j++) {
        const phase = walked / a.scale / 8;
        const spread = Math.min(4.5 * a.scale, lengths(path) * .12);
        const t = j / n;
        points.push({x: a.x + (b.x - a.x) * t + (wobble ? spread * Math.cos(phase) : 0),
          y: a.y + (b.y - a.y) * t + (wobble ? spread * (1 + Math.sin(phase) * .45) : 0)});
        walked += length / n;
      }
    });
    points.push(path.at(-1));
    return points;
  }
  function simplify(points, tolerance) {
    const a = points[0], b = points.at(-1), total = distance(a, b);
    let far = 0, index = 0;
    points.slice(1, -1).forEach((p, i) => {
      const t = total ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / total ** 2)) : 0;
      const offset = distance(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      if (offset > far) { far = offset; index = i + 1; }
    });
    if (far <= tolerance) return [a, b];
    return simplify(points.slice(0, index + 1), tolerance).slice(0, -1).concat(simplify(points.slice(index), tolerance));
  }
  if (kind === 'lag') {
    // 곧은 세로획 옆에서 잰다. ㄱ처럼 가로로 시작하는 획을 고르면 화살표가 손가락을 따라와 잉크 자리를 가린다.
    const upright = path => Math.abs(path.at(-1).y - path[0].y) - Math.abs(path.at(-1).x - path[0].x);
    const vertical = [...paths].sort((a, b) => upright(b) - upright(a))[0];
    const times = [];
    const handlers = [];
    let maxMove = 0;
    let trackPixels = 0;
    for (let trial = 0; trial < 10; trial++) {
      pad.clear();
      const [start, middle] = [vertical[0], vertical[Math.floor(vertical.length / 2)]];
      const offset = Math.max(4, 11 * start.scale);
      const first = {x: start.x + offset, y: start.y};
      const target = {x: middle.x + offset, y: middle.y};
      maxMove = Math.round(distance(first, target));
      dispatch('pointerdown', first);
      await frame();
      const time = performance.now();
      dispatch('pointermove', target);
      handlers.push(performance.now() - time);
      // 합성 직전 rAF에서 캔버스 픽셀을 읽는다.
      for (let i = 0; i < 4; i++) {
        await frame();
        if (blue(rgb(target))) { times.push(performance.now() - time); break; }
      }
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        if (blue(rgb({x: first.x + (target.x - first.x) * t, y: first.y + (target.y - first.y) * t}))) trackPixels++;
      }
      dispatch('pointercancel', target);
    }
    return { times, handlers, maxMove, trackPixels };
  }

  let gestures;
  if (kind === 'scribble') {
    gestures = [Array.from({length: 15}, (_, i) => ({
      x: box.width * (i % 2 ? .85 : .15), y: box.height * (.12 + i * .05)
    }))];
  } else {
    const selected = kind === 'missing' ? paths.slice(0, -1) : kind === 'out_of_order' ? paths.slice().reverse() : paths;
    gestures = selected.map(path => {
      if (kind === 'taps') return [path[0]];
      if (kind === 'fast') return simplify(path, path[0].scale * 2);
      if (kind === 'backward') return sample(path.slice().reverse(), 3);
      return sample(path, 3, kind === 'wobbly');
    });
  }
  for (const [index, points] of gestures.entries()) {
    const last = points.at(-1);
    dispatch('pointerdown', points[0]);
    for (const point of points.slice(1)) {
      dispatch('pointermove', point);
      if (kind === 'fast' || partial) await frame();
    }
    if (partial && index === 0) return widthAtFirstLine(blue);
    dispatch('pointerup', last);
  }
  const result = pad.score();
  return { auto: pad.progress.complete, manual: result.pass,
    ...(result.inside === undefined ? {} : {inside: result.inside, coverage: result.coverage, outside: result.outside}),
    ...(kind === 'slow' && word === '공' ? { green: widthAtFirstLine(green), blue: widthAtFirstLine(blue) } : {}) };
}"""

# 시험 입력은 로컬에서만 실행한다.
origin, output, *options = sys.argv[1:]
if not origin.startswith('http://127.0.0.1:'):
    raise SystemExit('로컬 주소가 필요합니다.')
out = Path(output)
out.mkdir(parents=True, exist_ok=True)
summary = {}
with sync_playwright() as automation:
    browser = automation.webkit.launch()
    for width, height in SIZES:
        size = f'{width}x{height}'
        page = browser.new_page(viewport={'width': width, 'height': height}, device_scale_factor=2,
                                is_mobile=True, has_touch=True, service_workers='block',
                                reduced_motion='reduce', bypass_csp=True)
        page.add_init_script(f'({INIT})()')
        page.goto(origin, wait_until='domcontentloaded')
        page.wait_for_function('window.Wordbook && window.GuidedTracingPad')
        page.evaluate('document.fonts.ready')
        results = {}
        if '--captures-only' not in options:
            for word in WORDS:
                results[word] = {}
                for kind in CASES:
                    layout = page.evaluate(SETUP, word)
                    if 'layout' not in results[word]:
                        results[word]['layout'] = layout
                    results[word][kind] = page.evaluate(INPUT, {'kind': kind})
            page.evaluate(SETUP, '공')
            results['lag'] = page.evaluate(INPUT, {'kind': 'lag'})
        results['widths'] = {}
        for stage in ('guide', 'ink', 'done'):
            page.evaluate(SETUP, '공')
            # 전후 모두 도장 연출 직전의 정답 글자를 찍는다.
            page.evaluate('(keep) => { fixture.keepResult = keep; }', stage == 'done')
            measure = page.evaluate(INPUT, {'kind': 'guide' if stage == 'guide' else 'slow', 'partial': stage == 'ink'})
            results['widths'][stage] = measure
            page.screenshot(path=out / f'{size}-{stage}.png', scale='css', animations='disabled')
        summary[size] = results
        print(size, json.dumps(results, ensure_ascii=False), flush=True)
        page.close()
    print('WebKit', browser.version)
(out / 'results.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2))
if '--check' in options:
    for size, result in summary.items():
        for word in WORDS:
            cases = result[word]
            assert all(cases[kind]['auto'] for kind in ('slow', 'fast')), (size, word, cases)
            assert all(cases[kind]['manual'] for kind in ('wobbly', 'out_of_order', 'backward')), (size, word, cases)
            assert all(not cases[kind]['manual'] and not cases[kind]['auto'] for kind in ('taps', 'scribble')), (size, word, cases)
        lag = result['lag']
        assert len(lag['times']) == 10 and lag['trackPixels'] == 90, (size, lag)
        assert result['widths']['done']['green'] > 0, (size, result['widths'])
