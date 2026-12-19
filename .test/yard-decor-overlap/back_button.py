"""왼쪽 위 뒤로 버튼이 모든 화면에서 같은 크기·그림·자리이고 글씨가 없는지 찍고 잰다(docs/qa/yard-decor-overlap).

  python3 back_button.py http://127.0.0.1:포트 결과폴더
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1], Path(sys.argv[2])
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
SETUP = """async () => {
  const name = '시험';
  await GameStorage.authenticate('register', name, '1234');
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught: POKEMON.map(p => p.id), companions: [1, 4], companion: 1, yard: [1, 4, 7],
    seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: {sound: false, ...GameRules.ageSettings(6)}}, true);
  for (const id of ['doll']) GameStorage.update(GameRules.openYard(GameStorage.state, id), true);
}"""
ACT = "a => { const b = document.createElement('button'); b.dataset.action = a; b.hidden = true; document.body.append(b); b.click(); b.remove(); }"
BUTTON = """() => { const b = document.querySelector('#home-button'), i = b.querySelector('.ui-icon'); const r = n => { const x = n.getBoundingClientRect(); return [x.x, x.y, x.width, x.height].map(Math.round); };
  return {screen: document.body.dataset.screen, label: b.getAttribute('aria-label'), text: b.innerText.trim(), button: r(b), icon: r(i), kind: i.className}; }"""
report = {}
with sync_playwright() as p:
    browser = p.webkit.launch()
    for name, (width, height, ratio) in {'390x844': (390, 844, 3), '768x1024': (768, 1024, 2)}.items():
        page = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=ratio, reduced_motion='reduce', service_workers='block').new_page()
        page.goto(URL + '/', wait_until='load'); page.wait_for_function('() => window.YardScene && window.GameStorage && window.POKEMON')
        page.evaluate(SETUP); page.reload(wait_until='load'); page.wait_for_timeout(1200)
        for _ in range(4):
            close = page.locator('#modal-root [data-action="close-modal"]:visible')
            if not close.count(): break
            close.first.click(); page.wait_for_timeout(400)
        def shot(screen):
            page.wait_for_function('n => document.body.dataset.screen === n', arg=screen, timeout=20000)
            page.wait_for_load_state('networkidle'); page.wait_for_timeout(700)
            report[f'{name}-{screen}'] = page.evaluate(BUTTON)
            page.screenshot(path=OUT / f'{name}-{screen}.png')
        page.evaluate(ACT, 'dex'); shot('dex')
        page.locator('#home-button').click(); page.wait_for_timeout(500)
        page.evaluate(ACT, 'yard'); shot('yards')
        page.locator('[data-yard-theme=doll]').click(); shot('yard')
        page.locator('[data-yard-action=jump]').click(); shot('jump')
        page.locator('#home-button').click(); page.wait_for_timeout(500)
        page.locator('[data-yard-action=decorate]').click(); shot('furniture')
        page.locator('#home-button').click(); page.wait_for_timeout(500); page.locator('#home-button').click(); page.wait_for_timeout(500); page.locator('#home-button').click(); page.wait_for_timeout(500)
        page.evaluate(ACT, 'practice'); shot('practice')
    browser.close()
(OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1))
for key, value in report.items(): print(key, value)
