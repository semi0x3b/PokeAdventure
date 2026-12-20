"""마을 카드·마당 바닥 장식이 서로 겹치거나 버튼에 가려지지 않는지 실제 화면으로 찍고 잰다(docs/qa/yard-decor-overlap).

  python3 browser.py http://127.0.0.1:포트 결과폴더 [크기 이름들] [list,yards] [gen1,gen4]

로컬 게임에 시험 수첩을 만들어 WebKit 으로 연다. 겹침은 칸(32px)이 아니라 소품 그림의 보이는 도트로 잰다.
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1], Path(sys.argv[2])
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
# 주소창이 떠 있는 높이: 세미 님 아이폰(402×874) 캡처에서 마당 화면이 711px 이었다.
SIZES = {'390x844': (390, 844, 3), '390x664': (390, 664, 3), '393x695': (393, 695, 3), '402x711': (402, 711, 3), '402x746': (402, 746, 3),
         '430x775': (430, 775, 3), '768x1024': (768, 1024, 2), '768x954': (768, 954, 2), '1024x768': (1024, 768, 2), '844x390': (844, 390, 3)}
NAMES = sys.argv[3].split(',') if len(sys.argv) > 3 else list(SIZES)
PARTS = sys.argv[4].split(',') if len(sys.argv) > 4 else ['list', 'yards']
GENERATIONS = sys.argv[5].split(',') if len(sys.argv) > 5 else ['gen1', 'gen4']
OUT.mkdir(parents=True, exist_ok=True)

# 1세대 열쇠(13개)로는 다 못 열어, 아직 안 본 마을(want)부터 여는 수첩을 여러 번 만든다.
SETUP = """async ({last, want}) => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  const caught = POKEMON.map(p => p.id).filter(id => id <= last);
  GameStorage.update({caught, companions: [1, 4], companion: 1, yard: [1, 4, 7],
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  const ids = YardScene.THEMES.map(t => t.id);
  for (const id of want || ids) if (!YardScene.themeOpen(id, GameStorage.state)) { const patch = GameRules.openYard(GameStorage.state, id); if (patch) GameStorage.update(patch, true); }
  ids.filter(id => id !== 'meadow' && YardScene.themeOpen(id, GameStorage.state)).forEach((id, i) => GameStorage.update(YardScene.yardPatch(GameStorage.state, id, [10 + i]), true));
  return {open: YardScene.THEMES.filter(t => YardScene.themeOpen(t.id, GameStorage.state)).map(t => t.id), all: ids.filter(id => GameRules.yardAvailable(id, GameStorage.state)), generation: GameRules.yardGeneration(GameStorage.state)};
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"
# 소품 시트에서 칸마다 보이는 도트 범위를 읽고, 화면의 장식 상자를 그 범위로 줄여 겹침을 잰다.
MEASURE = """async () => {
  const pixels = async (url, cell, count) => { const image = new Image(); image.src = url; await image.decode(); const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const g = c.getContext('2d'); g.drawImage(image, 0, 0);
    return Array.from({length: count}, (_, i) => { const d = g.getImageData(cell.x + i * cell.w, cell.y, cell.w, cell.h).data; let l = cell.w, t = cell.h, r = 0, b = 0; for (let y = 0; y < cell.h; y++) for (let x = 0; x < cell.w; x++) if (d[(y * cell.w + x) * 4 + 3] > 0) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); } return {l: l / cell.w, t: t / cell.h, r: r / cell.w, b: b / cell.h}; }); };
  const scene = document.querySelector('.yard-screen'); const theme = scene.dataset.yardTheme;
  const pieces = [];
  const add = (n, label, seen) => { const box = n.getBoundingClientRect(); pieces.push({label, left: box.left + seen.l * box.width, right: box.left + seen.r * box.width, top: box.top + seen.t * box.height, bottom: box.top + seen.b * box.height}); };
  const props = [...document.querySelectorAll('.yard-prop')];
  if (props.length) { const seen = await pixels('img/yard/props-' + theme + '.png', {x: 0, y: 0, w: 32, h: 32}, 6); for (const n of props) { const i = Number(n.style.getPropertyValue('--prop-index')); add(n, '소품' + i, seen[i]); } }
  const daisies = [...document.querySelectorAll('.yard-daisy')], tufts = [...document.querySelectorAll('.yard-tuft')];
  if (daisies.length) { const frames = await pixels('img/yard/plant.png', {x: 0, y: 0, w: 16, h: 16}, 4); const seen = {l: Math.min(...frames.map(f => f.l)), t: Math.min(...frames.map(f => f.t)), r: Math.max(...frames.map(f => f.r)), b: Math.max(...frames.map(f => f.b))}; for (const n of daisies) add(n, '데이지', seen); }
  if (tufts.length) { const [seen] = await pixels('img/yard/tileset-floor-detail.png', {x: 48, y: 32, w: 16, h: 16}, 1); for (const n of tufts) add(n, '풀', seen); }
  const controls = [...document.querySelectorAll('.yard-screen button, .yard-title, .topbar button, .play-limit-status')].filter(n => !n.hidden && !n.dataset.yardId && !n.closest('.yard-empty') && n.getBoundingClientRect().width && getComputedStyle(n).visibility !== 'hidden')
    .map(n => { const b = n.getBoundingClientRect(); return {label: (n.getAttribute('aria-label') || n.textContent.trim()).slice(0, 16), left: b.left, right: b.right, top: b.top, bottom: b.bottom}; });
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5;
  const overlaps = [], covered = [], cut = [];
  pieces.forEach((a, i) => { pieces.slice(i + 1).forEach(b => { if (hit(a, b)) overlaps.push(a.label + '+' + b.label); }); controls.forEach(b => { if (hit(a, b)) covered.push(a.label + '<' + b.label); });
    if (a.left < -.5 || a.right > innerWidth + .5 || a.top < -.5 || a.bottom > innerHeight + .5) cut.push(a.label); });
  return {pieces: pieces.length, overlaps, covered, cut, controls: controls.map(c => [c.label, ...['left', 'top', 'right', 'bottom'].map(k => Math.round(c[k]))])};
}"""

def wait_screen(page, name):
    page.wait_for_function('n => document.body.dataset.screen === n', arg=name, timeout=20000)

report = {}
with sync_playwright() as p:
    browser = p.webkit.launch()
    for name in NAMES:
        width, height, ratio = SIZES[name]
        for generation in GENERATIONS:
            key, want = f'{name}-{generation}', None
            report[key] = {'yards': {}, 'errors': []}
            while want is None or want:
                context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=ratio, reduced_motion='reduce', service_workers='block', has_touch=True)
                page = context.new_page()
                page.on('pageerror', lambda error: report[key]['errors'].append(str(error)))
                page.goto(URL + '/', wait_until='load')
                page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
                info = page.evaluate(SETUP, {'last': {'gen1': 145, 'gen4': 493}[generation], 'want': want})
                page.reload(wait_until='load'); page.wait_for_timeout(1200)
                for _ in range(4):
                    close = page.locator('#modal-root [data-action="close-modal"]:visible')
                    if not close.count(): break
                    close.first.click(); page.wait_for_timeout(400)
                page.evaluate(ACT, 'yard'); wait_screen(page, 'yards'); page.wait_for_load_state('networkidle'); page.wait_for_timeout(700)
                if want is None:
                    report[key].update(generation=info['generation'], all=info['all'], art=page.evaluate("() => { const c = document.querySelector('canvas.yard-tile-art'); return [c.clientWidth, c.clientHeight, c.width, c.height]; }"))
                    # 잠긴 카드 그림이 칸 위 끝에서 얼마나 밀렸는지(Safari 26.0 에서 아래로 밀렸다). 0 이어야 한다.
                    report[key]['lock_gap'] = page.evaluate("() => Math.max(0, ...[...document.querySelectorAll('.yard-tile-lock')].map(n => Math.round(n.querySelector('img').getBoundingClientRect().top - n.getBoundingClientRect().top)))")
                    if 'list' in PARTS:
                        page.screenshot(path=OUT / f'{key}-list-first.png')
                        page.screenshot(path=OUT / f'{key}-list-full.png', full_page=True)
                if 'yards' not in PARTS:
                    context.close(); break
                for theme in info['open']:
                    if theme in report[key]['yards']: continue
                    page.locator(f'.yard-tile[data-yard-theme="{theme}"]').click(); wait_screen(page, 'yard'); page.wait_for_load_state('networkidle'); page.wait_for_timeout(250)
                    report[key]['yards'][theme] = page.evaluate(MEASURE)
                    page.screenshot(path=OUT / f'{key}-yard-{theme}.png')
                    page.evaluate(ACT, 'yard'); wait_screen(page, 'yards')
                want = [theme for theme in info['all'] if theme not in report[key]['yards']]
                context.close()
    browser.close()
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1))
for key, value in report.items():
    print(key, '세대', value['generation'], '본 마당', len(value['yards']), '카드 그림', value['art'], '잠긴 그림 밀림', value['lock_gap'], '오류', value['errors'])
    for theme, result in value['yards'].items():
        if result['overlaps'] or result['covered'] or result['cut']: print('  ', theme, result['pieces'], '개 · 겹침', result['overlaps'], '· 가림', result['covered'], '· 잘림', result['cut'])
