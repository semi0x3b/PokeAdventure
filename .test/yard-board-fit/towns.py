"""마을 25곳의 마당과 가구를 놓은 마당·꾸미기, 폴짝 달리기(출발선·결과)를 한 판씩 찍는다(docs/qa/yard-board-fit).

  python3 towns.py http://127.0.0.1:포트 결과폴더 크기[,크기…] [yard,furniture,decorate,ready,result,running] [마을,…]

크기는 1024x768, 위쪽 안전 영역이 있으면 1024x768s24, 돌리기는 768x1024>1024x768(앞 크기로 열고 뒤 크기로 돌린 뒤 찍는다).
로컬 게임에 시험 수첩을 만들어 WebKit 으로 연다. 난수를 고정해 판끼리 같은 자리가 나온다.
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT, SIZES = sys.argv[1].rstrip('/'), Path(sys.argv[2]), sys.argv[3].split(',')
PARTS = sys.argv[4].split(',') if len(sys.argv) > 4 else ['yard', 'ready', 'result']
ONLY = sys.argv[5].split(',') if len(sys.argv) > 5 else None
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
SETUP = """async () => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught: POKEMON.map(p => p.id).filter(id => id <= 493), companions: [1, 4], companion: 1, yard: [25, 39],
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  for (const {id} of YardScene.THEMES) {
    const patch = YardScene.themeOpen(id, GameStorage.state) ? null : GameRules.openYard(GameStorage.state, id);
    if (patch) GameStorage.update(patch, true);
    if (id !== 'meadow') GameStorage.update(YardScene.yardPatch(GameStorage.state, id, [25, 39]), true);
  }
  return YardScene.THEMES.filter(theme => YardScene.themeOpen(theme.id, GameStorage.state)).map(theme => theme.id);
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"

# 가구 넷을 이 마을에 놓고 끝까지 넓힌 상태
FURNISH = """theme => {
  const key = () => crypto.randomUUID().replaceAll('-', '');
  const moves = Object.fromEntries([['table', 7], ['planter', 12], ['stoneLamp', 14], ['tent', 17]].map(([id, cell]) => [id, [Date.now(), theme, cell]]));
  GameStorage.update({furniture: {...(GameStorage.state.furniture || {}), owned: Object.fromEntries(Object.keys(moves).map(id => [id, key()])), moves, expansions: {[theme]: [key(), key()]}}}, true);
  return Object.keys(moves).every(id => GameStorage.state.furniture.moves[id][1] === theme);
}"""

def parse(text):
    size, _, safe = text.partition('s')
    width, height = map(int, size.split('x'))
    return {'width': width, 'height': height}, int(safe or 0)

with sync_playwright() as p:
    browser = p.webkit.launch()
    for name in SIZES:
        first, _, turned = name.partition('>')
        size, safe = parse(first)
        ratio = 3 if min(size.values()) < 600 else 2
        context = browser.new_context(viewport=size, device_scale_factor=ratio, reduced_motion='reduce', service_workers='block', has_touch=True)
        context.add_init_script("{ let seed = 7; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; }")
        page = context.new_page()
        page.on('pageerror', lambda error: print('화면 오류', name, error))
        page.goto(URL + '/', wait_until='load')
        page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
        themes = page.evaluate(SETUP)
        page.reload(wait_until='load'); page.wait_for_timeout(1000)
        if safe: page.add_style_tag(content=f':root {{ --safe-top: {safe}px !important }}')
        for _ in range(4):
            close = page.locator('#modal-root [data-action="close-modal"]:visible')
            if not close.count(): break
            close.first.click(); page.wait_for_timeout(300)
        page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
        file = name.replace('>', '-to-')
        def shot(theme, part):
            if turned:
                page.set_viewport_size(parse(turned)[0]); page.wait_for_timeout(350)
            page.screenshot(path=OUT / f'{file}-{part}-{theme}.png')
            if turned:
                page.set_viewport_size(size); page.wait_for_timeout(200)
        for theme in themes:
            if ONLY and theme not in ONLY: continue
            page.locator(f'.yard-tile[data-yard-theme="{theme}"]').click()
            page.wait_for_function("() => document.body.dataset.screen === 'yard'"); page.wait_for_load_state('networkidle'); page.wait_for_timeout(150)
            if 'yard' in PARTS: shot(theme, 'yard')
            if set(PARTS) & {'furniture', 'decorate'}:
                # 저장된 가구로 들어온 것과 같게 목록으로 나갔다가 다시 연다.
                assert page.evaluate(FURNISH, theme), '가구를 놓지 못했다'
                page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
                page.locator(f'.yard-tile[data-yard-theme="{theme}"]').click()
                page.wait_for_function("() => document.body.dataset.screen === 'yard'"); page.wait_for_load_state('networkidle'); page.wait_for_timeout(150)
                if 'furniture' in PARTS: shot(theme, 'furniture')
                if 'decorate' in PARTS:
                    page.locator('[data-yard-action="decorate"]').click(); page.locator('.furniture-grid').wait_for(); page.wait_for_load_state('networkidle'); page.wait_for_timeout(150)
                    shot(theme, 'decorate')
                    page.locator('#home-button').click(); page.wait_for_function("() => document.body.dataset.screen === 'yard'")
            if set(PARTS) & {'ready', 'result', 'running'}:
                page.locator('.yard-jump-button').click()
                page.wait_for_function("() => document.body.dataset.screen === 'jump'"); page.wait_for_load_state('networkidle'); page.wait_for_timeout(150)
                if 'ready' in PARTS: shot(theme, 'ready')
                if set(PARTS) & {'result', 'running'}:
                    page.locator('.jump-start').click()
                    if 'running' in PARTS: page.wait_for_timeout(1500); shot(theme, 'running')
                    if 'result' in PARTS:
                        page.wait_for_function("() => document.querySelector('.jump-screen').dataset.phase === 'result'", timeout=15000); page.wait_for_timeout(150); shot(theme, 'result')
            page.evaluate(ACT, 'yard'); page.wait_for_function("() => document.body.dataset.screen === 'yards'")
        context.close()
        print(name, '찍은 마을', len(ONLY or themes))
    browser.close()
