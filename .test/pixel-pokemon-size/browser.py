"""픽셀 포켓몬 크기 확인(docs/qa/pixel-pokemon-size): 로컬 게임을 WebKit 으로 열어 같은 시험 수첩·같은 씨앗으로 찍고 잰다.

  python3 browser.py http://127.0.0.1:포트 결과폴더 [static,walk,yardmove,tap,feed] [동행 id 목록] [마당 id 목록]

static: 마당·필드 첫 화면(움직임 줄이기). walk: 필드에서 네 방향으로 걷고 멈추며 매 프레임 동행 자리.
yardmove: 마당 40초 표본. tap: 마당 버튼·이름표·먹이 누르기. feed: 걷는 칸 네 귀퉁이에 놓은 먹이를 다 먹는지.
static·walk·yardmove 수치는 analyze.py 가 읽는다.
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1], Path(sys.argv[2])
PARTS = sys.argv[3].split(',') if len(sys.argv) > 3 else ['static', 'walk', 'yardmove', 'tap', 'feed']
PARTY = json.loads(sys.argv[4]) if len(sys.argv) > 4 else [25, 146, 150]
YARD = json.loads(sys.argv[5]) if len(sys.argv) > 5 else [146, 150, 25, 50, 144, 95, 143, 6, 133, 249]
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
DEVICES = {'pad': dict(viewport={'width': 1024, 'height': 768}, device_scale_factor=2),
           'phone': dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3)}
SEED = """(() => { let a = 20261213; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })();"""
RESET = """async ({pin, yard, party}) => {
  const name = '시험 수첩';
  await GameStorage.authenticate('register', name, pin);
  const caught = POKEMON.map(p => p.id).filter(id => id < 400 || id > 410);
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  // 마당 친구가 10마리를 넘으면 별로 자리를 넓힌 마당(12·14마리)으로 만든다
  const steps = yard.length > 12 ? 2 : yard.length > 10 ? 1 : 0;
  const furniture = steps ? {furniture: {expansions: {meadow: ['a', 'b'].slice(0, steps).map(mark => mark.repeat(32))}}} : {};
  GameStorage.update({caught, companions:party, companion:party[0], yard, ...furniture, seen:['toured','stamps','wordbook','yard','settings'],
    settings:{sound:false, ...GameRules.ageSettings(7)}}, true);
}"""
HUD = """() => Array.from(document.querySelectorAll('.topbar button, .field-place, .play-limit-status, .field-mini')).filter(n => n.offsetParent !== null && !n.hidden).map(n => { const b = n.getBoundingClientRect(); return {cls: n.className, left: b.left, top: b.top, right: b.right, bottom: b.bottom}; })"""
YARD_UI = """() => Array.from(document.querySelectorAll('.yard-screen .corner-button, .yard-screen .topbar button, .yard-title, .yard-decorate-note, [data-yard-direction]')).filter(n => !n.hidden && n.getBoundingClientRect().width).map(n => { const b = n.getBoundingClientRect(); return {cls: n.className, left: b.left, top: b.top, right: b.right, bottom: b.bottom}; })"""
# 매 프레임 필드 상태를 모은다
RECORD = """() => { window.__rec = []; const tick = () => { const s = window.GameField?.snapshot?.(); if (s) window.__rec.push({t: performance.now(), cam: s.camera, player: s.player, tb: s.trainerBox, c: s.companions.map(c => ({id: c.id, x: c.x, y: c.y, box: c.box, drawn: c.drawn, moving: c.moving}))}); window.__recId = requestAnimationFrame(tick); }; tick(); }"""
YARD_SAMPLE = """() => { const s = YardScene.current(); return s ? s.actors.map(a => ({id: a.id, x: a.x, y: a.y, mode: a.mode, v: a.visible})) : null; }"""

# 마당 누르기: 모서리 버튼 가운데를 누르면 그 버튼인지, 포켓몬 누르는 상자 크기
TAP_PROBE = """() => {
  const scene = YardScene.current();
  const buttons = Array.from(document.querySelectorAll('.yard-screen .corner-button, .topbar button')).filter(n => !n.hidden && n.getBoundingClientRect().width).map(n => { const b = n.getBoundingClientRect(); const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2); return {cls: n.className, ok: hit === n || n.contains(hit)}; });
  const nodes = Array.from(document.querySelectorAll('.yard-pokemon')).map(n => { const b = n.getBoundingClientRect(); return {id: Number(n.dataset.yardId), w: b.width, h: b.height, left: b.left, top: b.top, right: b.right, bottom: b.bottom}; });
  return {buttons, nodes, top: scene.layout.inside.top};
}"""
NAME_TAG = """(id) => { const n = document.querySelector('.yard-pokemon[data-yard-id="' + id + '"] .yard-name'); if (!n) return null; const b = n.getBoundingClientRect(); return {text: n.textContent, left: b.left, top: b.top, right: b.right, bottom: b.bottom}; }"""
HIT = """([x, y]) => { const e = document.elementFromPoint(x, y); return e && (e.closest('.yard-pokemon') ? 'pokemon' : e.className || e.tagName); }"""

def setup(browser, options, reduced):
    context = browser.new_context(**options, reduced_motion='reduce' if reduced else 'no-preference', has_touch=True)
    context.add_init_script(SEED)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto(URL + '/', wait_until='domcontentloaded')
    page.wait_for_function("() => window.GameStorage && document.body.dataset.screen === 'locked'")
    page.evaluate(RESET, {'pin': '4827', 'yard': YARD, 'party': PARTY})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()
    return context, page, errors

def open_yard(page):
    page.locator('.title-menu [data-action=yard]').click()
    page.locator('.yard-list').wait_for()
    page.locator('[data-yard-theme=meadow]').click()
    page.locator('.yard-screen').wait_for()
    page.wait_for_function("""(count) => document.querySelectorAll('.yard-pokemon[data-sprite-kind=pixel]').length >= count""", arg=len(YARD), timeout=40000)

def open_field(page):
    page.locator('.title-menu [data-action=start]').click()
    page.locator('button.region-card[data-region]').first.wait_for()
    page.locator('button.region-card[data-region]').first.click()
    page.locator('#field-canvas').wait_for()
    page.wait_for_function("() => window.GameField?.snapshot?.()?.ready === true && window.GameField.snapshot().companions.length >= 1", timeout=40000)

with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    results = {}
    for device, options in DEVICES.items():
        result = results[device] = {}
        if 'static' in PARTS:
            context, page, errors = setup(browser, options, True)
            open_yard(page)
            page.wait_for_timeout(700)
            result['yard'] = page.evaluate('() => YardScene.current()')
            result['yardUi'] = page.evaluate(YARD_UI)
            result['yardNodes'] = page.evaluate("""() => Array.from(document.querySelectorAll('.yard-pokemon')).map(n => { const b = n.getBoundingClientRect(); return {id: Number(n.dataset.yardId), left: b.left, top: b.top, right: b.right, bottom: b.bottom}; })""")
            page.screenshot(path=str(OUT / f'{device}-yard.png'), animations='disabled')
            page.reload(wait_until='domcontentloaded')
            page.locator('.title-menu').wait_for()
            open_field(page)
            page.wait_for_timeout(1500)
            result['field0'] = page.evaluate('() => GameField.snapshot()')
            result['hud'] = page.evaluate(HUD)
            page.screenshot(path=str(OUT / f'{device}-field0.png'), animations='disabled')
            result['errors_static'] = errors
            context.close()
        if 'walk' in PARTS:
            context, page, errors = setup(browser, options, False)
            open_field(page)
            page.wait_for_timeout(1200)
            page.evaluate(RECORD)
            marks = []
            for key in ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowLeft', 'ArrowRight']:
                page.keyboard.down(key)
                page.wait_for_timeout(1500)
                marks.append({'key': key, 'phase': 'walking', 'at': page.evaluate('() => window.__rec.length - 1')})
                page.screenshot(path=str(OUT / f'{device}-walk-{len(marks):02d}-{key}.png'))
                page.keyboard.up(key)
                page.wait_for_timeout(900)
                marks.append({'key': key, 'phase': 'stopped', 'at': page.evaluate('() => window.__rec.length - 1')})
                page.screenshot(path=str(OUT / f'{device}-walk-{len(marks):02d}-{key}-stop.png'))
            result['walk'] = {'marks': marks, 'rec': page.evaluate('() => (cancelAnimationFrame(window.__recId), window.__rec)'), 'hud': page.evaluate(HUD)}
            result['errors_walk'] = errors
            context.close()
        if 'yardmove' in PARTS:
            context, page, errors = setup(browser, options, False)
            open_yard(page)
            page.wait_for_timeout(6000)
            samples = []
            for index in range(160):
                samples.append(page.evaluate(YARD_SAMPLE))
                page.wait_for_timeout(250)
                if index in (40, 100, 159):
                    page.screenshot(path=str(OUT / f'{device}-yardmove-{index:03d}.png'))
            result['yardmove'] = {'samples': samples, 'ui': page.evaluate(YARD_UI), 'layout': page.evaluate('() => YardScene.current().layout')}
            result['errors_yardmove'] = errors
            context.close()
        if 'tap' in PARTS:
            context, page, errors = setup(browser, options, True)
            open_yard(page)
            page.wait_for_timeout(600)
            probe = page.evaluate(TAP_PROBE)
            nodes = probe['nodes']
            assert all(button['ok'] for button in probe['buttons']), probe['buttons']
            print(device, '모서리 버튼', len(probe['buttons']), '개 모두 눌림 · 누르는 상자', [(n['id'], round(n['w']), round(n['h'])) for n in nodes])
            # 맨 위·맨 왼쪽·맨 오른쪽·가장 작은 포켓몬을 눌러 이름표가 화면 안(버튼 줄 아래)인지
            picks = {'top': min(nodes, key=lambda n: n['top']), 'left': min(nodes, key=lambda n: n['left']), 'right': max(nodes, key=lambda n: n['right']), 'small': min(nodes, key=lambda n: n['w'] * n['h'])}
            for name, node in picks.items():
                page.mouse.click((node['left'] + node['right']) / 2, (node['top'] + node['bottom']) / 2)
                page.wait_for_timeout(450)
                tag = page.evaluate(NAME_TAG, node['id'])
                assert tag and tag['left'] >= 0 and tag['right'] <= options['viewport']['width'] and tag['top'] >= probe['top'] - 1, (name, node['id'], tag)
                print('  이름표', name, tag['text'], round(tag['left']), round(tag['top']), round(tag['right']), round(tag['bottom']))
                if name == 'top':
                    page.screenshot(path=str(OUT / f'{device}-name-top.png'))
                page.wait_for_timeout(1500)
            # 그림이 44px 보다 작은 포켓몬은 그림 바로 바깥(44px 안)을 눌러도 그 포켓몬이다
            tiny = picks['small']
            if tiny['h'] < 44:
                above = page.evaluate(HIT, [(tiny['left'] + tiny['right']) / 2, tiny['top'] - (44 - tiny['h']) / 2 + 1])
                assert above == 'pokemon', above
                print('  작은 포켓몬', tiny['id'], f"그림 {round(tiny['w'])}×{round(tiny['h'])}px, 그림 위 {round((44 - tiny['h']) / 2 - 1)}px 를 눌러도", above)
            # 먹이 모드: 가장 큰 포켓몬의 누르는 상자 바로 옆은 땅이다
            page.locator('[data-yard-action=feed]').click()
            big = max(nodes, key=lambda n: n['w'] * n['h'])
            spot = [big['right'] + 6 if big['right'] + 6 < options['viewport']['width'] - 50 else big['left'] - 6, (big['top'] + big['bottom']) / 2]
            hit = page.evaluate(HIT, spot)
            assert hit != 'pokemon', hit
            print('  먹이 모드: 큰 포켓몬', big['id'], '옆을 누르면', hit)
            result['errors_tap'] = errors
            context.close()
        if 'feed' in PARTS:
            # 큰 포켓몬은 설 자리가 걷는 칸보다 좁다. 걷는 칸 귀퉁이(설 자리 밖)에 놓은 먹이도 가까이 가서 먹어야 한다
            context, page, errors = setup(browser, options, False)
            open_yard(page)
            page.locator('[data-yard-action=feed]').click()
            walk = page.evaluate('() => YardScene.current().layout.walk')
            middle = (walk['top'] + walk['bottom']) / 2
            dropped = 0
            for spot in [[walk['left'] + 2, walk['top'] + 2], [walk['right'] - 2, walk['top'] + 2], [walk['left'] + 2, middle], [walk['right'] - 2, middle]]:
                if 'yard-ground' not in str(page.evaluate(HIT, spot)):
                    continue
                page.mouse.click(*spot)
                dropped += 1
                page.wait_for_timeout(300)
            assert dropped >= 2, dropped
            page.wait_for_function("() => document.querySelectorAll('.yard-berry').length === 0", timeout=30000)
            print(device, '먹이', dropped, '개를 걷는 칸 귀퉁이에 놓았고 모두 먹음')
            result['errors_feed'] = errors
            context.close()
    browser.close()
    (OUT / 'data.json').write_text(json.dumps(results, ensure_ascii=False))
    for device, result in results.items():
        print(device, {key: value for key, value in result.items() if key.startswith('errors')})
