# 글자 쓰기(한글·영어·포켓몬 탭)와 배틀 따라 쓰기를 폰·아이패드 미니 크기로 찍고, 끝까지 따라 써서 초록·다음으로 넘어가는지 본다.
# 쓰기: python3 shoot.py <태그> [포트] [크기,크기…]  — 로컬 dev-server(PORT) 를 띄우고 WebKit 시험 수첩으로 찍는다(배포 데이터 안 씀).
import sys, json, math, time, subprocess, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
tag = sys.argv[1]
port = sys.argv[2] if len(sys.argv) > 2 else '4391'
sizes = [tuple(map(int, s.split('x'))) for s in (sys.argv[3] if len(sys.argv) > 3 else '390x844,844x390,768x1024,1024x768').split(',')]

# Math.random 고정(전·후 같은 낱말), 배틀 문제는 따라 쓰기만, 만든 연습장은 window.__pad 로 잡는다.
INIT = """
(() => {
  let seed = 7; Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let bank, pad;
  Object.defineProperty(window, 'QuestionBank', { configurable: true, get: () => bank, set(value) {
    bank = { ...value, pick(options) {
      const words = { korean: '나비', english: 'cat' };
      const traces = window.QUESTIONS.filter(q => q.trace && (q.trace === words.korean || q.trace === words.english));
      return Array.from({ length: options.count || 3 }, (_, i) => traces[i % traces.length]);
    } };
  } });
  Object.defineProperty(window, 'GuidedTracingPad', { configurable: true, get: () => pad, set(value) {
    pad = { ...value, create(canvas, options) { const made = value.create(canvas, options); window.__pad = made; window.__canvas = canvas; return made; } };
  } });
})();
"""

FIT = """(selector) => {
  const out = [];
  const scroller = document.scrollingElement;
  if (scroller.scrollHeight > innerHeight + 1 || scroller.scrollWidth > innerWidth + 1) out.push(`page ${scroller.scrollWidth}x${scroller.scrollHeight}`);
  for (const el of document.querySelectorAll(selector)) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)) out.push(`${el.className || el.tagName} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
    if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible') out.push(`scroll ${el.className}`);
  }
  return out;
}"""


def trace_to_end(pg):
    """화살표(진행기 marker)를 따라 손가락을 5px 씩 옮겨 끝까지 쓴다. 다른 길 없이 실제 포인터 입력만 쓴다."""
    box = pg.evaluate("(() => { const r = __canvas.getBoundingClientRect(); return [r.left, r.top]; })()")
    stroke = -1
    for _ in range(3000):
        state = pg.evaluate("(() => { const p = __pad.progress; return { s: p.strokeIndex, c: p.complete, x: p.marker.x, y: p.marker.y, a: p.marker.angle }; })()")
        if state['c']:
            pg.mouse.up()
            return True
        if state['s'] != stroke:
            if stroke >= 0: pg.mouse.up()
            stroke = state['s']
            pg.mouse.move(box[0] + state['x'], box[1] + state['y'])
            pg.mouse.down()
        pg.mouse.move(box[0] + state['x'] + 5 * math.cos(state['a']), box[1] + state['y'] + 5 * math.sin(state['a']))
    pg.mouse.up()
    return False


out = {}
os.makedirs(HERE, exist_ok=True)
server = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL)
time.sleep(1.2)
try:
    with sync_playwright() as p:
        for vw, vh in sizes:
            name = f'{vw}x{vh}'
            browser = p.webkit.launch()
            pg = browser.new_page(viewport={'width': vw, 'height': vh}, service_workers='block', device_scale_factor=2, bypass_csp=True)
            pg.add_init_script(INIT)
            # 시험 도구(wait_for_function)가 문자열 평가를 쓰므로 로컬 응답의 CSP 머리말만 뺀다. 앱 코드는 그대로.
            def no_csp(route):
                response = route.fetch()
                headers = {k: v for k, v in response.headers.items() if k.lower() != 'content-security-policy'}
                route.fulfill(response=response, headers=headers)
            pg.route(f'http://localhost:{port}/**', no_csp)
            pg.goto(f'http://localhost:{port}/'); pg.wait_for_timeout(1500)
            pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
            pg.locator('input:visible').first.fill('시험')
            for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
            pg.locator('.modal button:visible:has-text("만들기")').first.click()
            pg.wait_for_function("document.body.dataset.screen!=='locked'", timeout=30000); pg.wait_for_timeout(1200)
            pg.evaluate("GameStorage.update({caught:[1,4,7,10,13,16,19,21,23,25,27,29,32,35,37], companion:25, companions:[25,1], seen:['toured','stamps','wordbook','yard','settings'], settings:{...GameStorage.state.settings, sound:false, mathAge:7, koreanAge:7, englishAge:7, creativeAge:7}})")
            pg.reload(); pg.wait_for_timeout(3000)
            close = pg.locator('.modal [data-action="close-modal"]:visible')
            if close.count(): close.first.click(); pg.wait_for_timeout(600)

            # 글자 쓰기: 탭마다 첫 낱말
            for _ in range(3):
                close = pg.locator('.modal [data-action="close-modal"]:visible')
                if close.count(): close.first.click(); pg.wait_for_timeout(700)
            pg.locator('.title-scene [data-action="wordbook"]').first.click(); pg.wait_for_timeout(2500)
            for language in ['ko', 'en', 'pokemon']:
                pg.locator(f'[data-wordbook-value="{language}"]').click(); pg.wait_for_timeout(600)
                if pg.locator('.wordbook[data-view="list"]').count():
                    pg.locator('.wordbook-card').first.click()
                pg.wait_for_timeout(2600)
                shot = f'{HERE}/{tag}-{name}-wordbook-{language}.png'
                pg.screenshot(path=shot)
                out[f'{name} 글자 쓰기 {language} 넘침'] = pg.evaluate(FIT, '.wordbook-stage, .wordbook-actions, .wordbook-header, .wordbook-sample')
                word = pg.evaluate("document.querySelector('.wordbook')?.dataset.wordId")
                done = trace_to_end(pg)
                pg.wait_for_timeout(250)
                pg.screenshot(path=f'{HERE}/{tag}-{name}-wordbook-{language}-done.png')
                pg.wait_for_timeout(700)
                passed = pg.evaluate("document.querySelector('[data-wordbook-action=complete]')?.disabled")
                pg.wait_for_timeout(4000)
                moved = pg.evaluate("document.querySelector('.wordbook')?.dataset.wordId")
                out[f'{name} 글자 쓰기 {language} 끝까지 씀·통과·다음 낱말'] = [done, passed, word, moved]

            # 배틀 따라 쓰기
            pg.locator('[data-action="menu"]:visible').first.click(); pg.wait_for_timeout(500)
            pg.locator('.menu-tile[data-action="regions"]').click(); pg.wait_for_timeout(2500)
            pg.locator('button.region-card[data-region]').first.click()
            pg.wait_for_function("window.GameField&&GameField.snapshot()?.ready&&document.body.dataset.screen==='field'", timeout=30000); pg.wait_for_timeout(1500)
            pg.evaluate("()=>{GameField.setGrassEncounters?.(false);GameField.setExits?.(false);}")
            pg.locator('.field-ball-target[data-gold=false]:not([hidden])').first.click(force=True)
            pg.locator('.go-battle[data-phase=silhouette] .gb-popup .gb-answer').first.wait_for(state='visible', timeout=30000); pg.wait_for_timeout(1200)
            wild = pg.evaluate("()=>{const img=document.querySelector('.gb-pokemon');const src=img.dataset.assetSource||img.src;const id=Number(src.match(/\\/(\\d+)\\.(?:webp|png)/)?.[1]);return POKEMON.find(v=>v.id===id).name;}")
            pg.locator('.gb-answer').filter(has_text=wild).first.click()
            pg.wait_for_function("document.querySelector('[data-method=attack]')||document.querySelector('.go-battle[data-phase=question] .gb-trace-pad')", timeout=40000); pg.wait_for_timeout(1200)
            if pg.locator('[data-method=attack]:visible').count():
                pg.locator('[data-method=attack]').click(force=True)
            for round in range(2):
                pg.locator('.go-battle[data-phase=question] .gb-trace-pad').wait_for(state='visible', timeout=30000); pg.wait_for_timeout(1800)
                text = pg.evaluate("document.querySelector('.gb-question')?.textContent || ''")
                pg.screenshot(path=f'{HERE}/{tag}-{name}-battle-{round + 1}.png')
                out[f'{name} 배틀 {round + 1} 넘침'] = pg.evaluate(FIT, '.gb-popup .gb-card, .gb-trace-box, .gb-trace-buttons')
                done = trace_to_end(pg)
                pg.wait_for_timeout(200)
                green = pg.evaluate("document.querySelector('.gb-trace-box')?.classList.contains('is-right')")
                pg.screenshot(path=f'{HERE}/{tag}-{name}-battle-{round + 1}-done.png')
                pg.wait_for_timeout(2500)
                hp = pg.evaluate("document.querySelector('.go-battle')?.dataset.phase")
                out[f'{name} 배틀 {round + 1} {text.strip()[:20]} 끝까지 씀·초록·다음 단계'] = [done, green, hp]
                if not pg.locator('.go-battle[data-phase=question] .gb-trace-pad').count():
                    pg.wait_for_timeout(2500)
                if not pg.locator('.go-battle[data-phase=question] .gb-trace-pad').count():
                    break
            browser.close()
finally:
    server.terminate()
json.dump(out, open(f'{HERE}/{tag}.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
