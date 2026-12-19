"""연못·항구·기차·구름 마을 바닥을 고치기 전·후 앱에서 같은 조건으로 찍고, 768×1024 는 픽셀까지 같은지 본다(docs/qa/yard-board-fit).

  python3 browser.py 고치기전주소 고친주소 결과폴더 [크기 이름들]

주소는 http://127.0.0.1:포트. 로컬 게임에 시험 수첩을 만들어 WebKit 으로 연다. 768×1024 가 다르면 종료 코드 1.
"""
import io, sys
from pathlib import Path
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

URLS, OUT = {'before': sys.argv[1].rstrip('/'), 'after': sys.argv[2].rstrip('/')}, Path(sys.argv[3])
assert all(url.startswith('http://127.0.0.1:') for url in URLS.values()), '시험 수첩은 로컬에서만'
SIZES = {'390x664': (390, 664, 3), '402x711': (402, 711, 3), '390x844': (390, 844, 3), '768x1024': (768, 1024, 2), '844x390': (844, 390, 3), '667x331': (667, 331, 3)}
NAMES = sys.argv[4].split(',') if len(sys.argv) > 4 else list(SIZES)
THEMES = ['pond', 'harbor', 'train', 'cloud']
OUT.mkdir(parents=True, exist_ok=True)

SETUP = """async themes => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught: POKEMON.map(p => p.id).filter(id => id <= 493), companions: [1, 4], companion: 1,
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  for (const id of themes) { GameStorage.update(GameRules.openYard(GameStorage.state, id), true); GameStorage.update(YardScene.yardPatch(GameStorage.state, id, [25, 39]), true); }
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"

different = []
with sync_playwright() as p:
    browser = p.webkit.launch()
    for name in NAMES:
        width, height, ratio = SIZES[name]
        shots = {}
        for label, url in URLS.items():
            context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=ratio, reduced_motion='reduce', service_workers='block', has_touch=True)
            # 포켓몬 자리·멘트가 두 판에서 같게 난수를 고정한다.
            context.add_init_script("{ let seed = 7; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; }")
            page = context.new_page()
            page.on('pageerror', lambda error: different.append(f'{name} {label} 오류 {error}'))
            page.goto(url + '/', wait_until='load')
            page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
            page.evaluate(SETUP, THEMES)
            page.reload(wait_until='load'); page.wait_for_timeout(1200)
            for _ in range(4):
                close = page.locator('#modal-root [data-action="close-modal"]:visible')
                if not close.count(): break
                close.first.click(); page.wait_for_timeout(400)
            page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'"); page.wait_for_load_state('networkidle')
            for theme in THEMES:
                page.locator(f'.yard-tile[data-yard-theme="{theme}"]').click()
                page.wait_for_function("() => document.body.dataset.screen === 'yard'"); page.wait_for_load_state('networkidle'); page.wait_for_timeout(300)
                page.screenshot(path=OUT / f'{name}-{theme}-{label}.png')
                # 걸어 다니는 포켓몬과 멘트를 뺀 화면으로 비교한다.
                page.evaluate("() => document.querySelectorAll('.yard-field, .yard-line').forEach(node => { node.style.visibility = 'hidden'; })")
                page.add_style_tag(content='.yard-field[style*=hidden] * { visibility: hidden !important }')
                shots[theme, label] = Image.open(io.BytesIO(page.screenshot())).convert('RGB'), page.evaluate("() => document.querySelector('.yard-ground').toDataURL()")
                page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
            context.close()
        for theme in THEMES:
            (before, ground_before), (after, ground_after) = shots[theme, 'before'], shots[theme, 'after']
            box = ImageChops.difference(before, after).getbbox()
            print(name, theme, '바닥 같음' if ground_before == ground_after else '바닥 다름', '화면 같음' if box is None else f'화면 다름 {box}')
            if name == '768x1024' and (ground_before != ground_after or box): different.append(f'{name} {theme}')
    browser.close()
print('어긋남', different)
sys.exit(1 if different else 0)
