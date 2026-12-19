"""도감에서 찾으러 가기 화면 확인(docs/qa/dex-hunt): 로컬 게임을 WebKit 으로 열어 힌트 창 → 「모험하러 가기」 → 도착한 필드를 찍고 잰다.

  python3 browser.py http://127.0.0.1:포트 결과폴더 [shots,flow] [크기 이름 목록]

shots: 크기마다 힌트 창과 네 지역 도착 화면. 금색 볼이 화면 안에 보이고 눌리는지, 말풍선·동행에 가리지 않는지 잰다.
flow: 누른 뒤 순서, 금색 볼 배틀에서 도망친 뒤, 다른 지역으로 걸어갔다 돌아온 뒤.
지역 고르기로 가던 옛 판(1.17.0)에서도 돌아간다(전후 비교).
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1], Path(sys.argv[2])
PARTS = sys.argv[3].split(',') if len(sys.argv) > 3 else ['shots', 'flow']
assert URL.startswith('http://127.0.0.1:'), '시험 수첩은 로컬에서만'
OUT.mkdir(parents=True, exist_ok=True)
SIZES = {'390x664': (390, 664), '390x844': (390, 844), '844x390': (844, 390), '667x331': (667, 331),
         '768x1024': (768, 1024), '768x954': (768, 954), '1024x768': (1024, 768), '1024x698': (1024, 698), '1180x820': (1180, 820)}
NAMES = sys.argv[4].split(',') if len(sys.argv) > 4 else list(SIZES)
# 지역마다 찾을 포켓몬: 프테라(숲·사막 중 첫째)·뮤츠·미뇽·라프라스
TARGETS = {'forest': 142, 'city': 150, 'desert': 147, 'sea': 131}
SEED = """(() => { let a = %d; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })();"""
RESET = """async ({pin, caughtAll}) => {
  const name = '시험 수첩';
  await GameStorage.authenticate('register', name, pin);
  // 동행 셋(50마리부터)인 수첩. caughtAll 이면 1세대 일반·희귀를 다 잡아 2세대가 열린 수첩.
  const caught = POKEMON.filter(p => p.gen === 1 && p.tier !== 'legend' && (caughtAll || p.id < 100 && p.id !== 10)).map(p => p.id);
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date());
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, day);
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught, companions:[25, 6, 95], companion:25, seen:['toured','stamps','wordbook','yard','settings'],
    settings:{sound:false, ...GameRules.ageSettings(7)}}, true);
}"""
PROBE = """() => {
  const s = GameField.snapshot(); if (!s) return null;
  const box = n => { if (!n || n.hidden) return null; const b = n.getBoundingClientRect(); return {left: b.left, top: b.top, right: b.right, bottom: b.bottom}; };
  const hit = n => { if (n.hidden) return false; const b = n.getBoundingClientRect(); const e = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2); return e === n || n.contains(e); };
  const buttons = Array.from(document.querySelectorAll('.field-ball-target')).map(n => ({gold: n.dataset.gold === 'true', hidden: n.hidden, box: box(n), hit: hit(n)}));
  return {region: s.region, say: s.say, balls: s.balls, buttons, sayBox: box(document.querySelector('.field-say')), companions: s.companions.map(c => c.drawn), trainer: s.trainerBox};
}"""


def overlaps(a, b):
    return a and b and a['left'] < b['right'] and a['right'] > b['left'] and a['top'] < b['bottom'] and a['bottom'] > b['top']


def start(browser, size, caught_all=False, seed=20261219):
    width, height = SIZES[size]
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2, has_touch=True)
    context.add_init_script(SEED % seed)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(URL + '/', wait_until='domcontentloaded')
    page.wait_for_function("() => window.GameStorage && document.body.dataset.screen === 'locked'")
    page.evaluate(RESET, {'pin': '4827', 'caughtAll': caught_all})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-menu').wait_for()
    return context, page, errors


def settled(page):
    page.wait_for_function("() => !window.SceneFX?.active", timeout=20000)


def hint_drawn(page):
    page.wait_for_function("() => { const images = [...document.querySelectorAll('.dex-hint img')]; return images.length && images.every(image => image.complete && image.naturalWidth); }", timeout=20000)
    page.wait_for_timeout(700)


def open_hint(page, pokemon, gen=1):
    if page.evaluate("() => document.body.dataset.screen") == 'field':
        page.locator('.topbar [data-action=menu]').first.click()
        page.locator('.menu-grid [data-action=dex]').click()
    else:
        page.locator('.title-menu [data-action=dex]').click()
    page.locator('.dex-screen').wait_for()
    settled(page)
    if gen > 1:
        page.locator(f'[data-gen="{gen}"]').first.click()
    page.locator(f'.dex-entry[data-pokemon="{pokemon}"]').click()
    page.locator('.dex-hint-go').wait_for()
    hint_drawn(page)


def go(page):
    """옛 판은 지역 고르기에 선다. 그러면 False."""
    page.locator('.dex-hint-go').click()
    page.wait_for_function("() => ['field', 'regions'].includes(document.body.dataset.screen)", timeout=20000)
    settled(page)
    return page.evaluate("() => document.body.dataset.screen") == 'field'


def arrive(page):
    page.wait_for_function("() => window.GameField?.snapshot?.()?.ready === true", timeout=40000)
    page.evaluate("() => GameField.setGrassEncounters(false)")
    page.wait_for_timeout(700)
    return page.evaluate(PROBE)


def judge(probe):
    gold = [button for button in probe['buttons'] if button['gold']]
    ball = gold[0] if gold else None
    others = [('말풍선', probe['sayBox']), ('트레이너', probe['trainer'])] + [('동행', box) for box in probe['companions']]
    covered = [name for name, box in others if ball and overlaps(ball['box'], box)]
    return {'region': probe['region'], 'gold': len(gold), 'red': len(probe['buttons']) - len(gold),
            'seen': bool(ball and not ball['hidden']), 'hit': bool(ball and ball['hit']), 'covered': covered, 'say': probe['say']}


def shots(browser, size, results):
    rows = results[size] = {}
    context, page, errors = start(browser, size)
    for region, pokemon in TARGETS.items():
        open_hint(page, pokemon)
        if region in ('city', 'sea'):
            page.screenshot(path=str(OUT / f'{size}-hint-{region}.png'))
        if not go(page):
            if region == 'forest':
                page.screenshot(path=str(OUT / f'{size}-regions.png'))
            page.locator(f'.region-card[data-region={region}]').click()
            page.locator('#field-canvas').wait_for()
            settled(page)
        rows[region] = judge(arrive(page))
        page.screenshot(path=str(OUT / f'{size}-field-{region}.png'))
        print(size, region, json.dumps(rows[region], ensure_ascii=False), flush=True)
    open_hint(page, 10)
    page.screenshot(path=str(OUT / f'{size}-hint-red.png'))
    rows['errors'] = errors
    context.close()
    context, page, errors = start(browser, size, caught_all=True)
    open_hint(page, 196, gen=2)
    page.screenshot(path=str(OUT / f'{size}-hint-gen2.png'))
    # 잠긴 세대(2세대 전설, 1세대 전설을 아직 못 만남): 안내만 하고 찾으러 가지 않는다
    page.locator('.close-button').click()
    page.locator('.dex-entry[data-pokemon="249"]').click()
    page.locator('.dex-hint.is-locked').wait_for()
    hint_drawn(page)
    page.screenshot(path=str(OUT / f'{size}-hint-locked.png'))
    rows['errors2'] = errors
    context.close()


def flow(browser, size, results):
    context, page, errors = start(browser, size)
    open_hint(page, 150)
    page.screenshot(path=str(OUT / f'{size}-flow-0.png'))
    page.locator('.dex-hint-go').click()
    for step, wait in enumerate([600, 500, 1600], 1):
        page.wait_for_timeout(wait)
        page.screenshot(path=str(OUT / f'{size}-flow-{step}.png'))
    if page.evaluate("() => document.body.dataset.screen") != 'field':
        print(size, 'flow: 지역 고르기에 섬', flush=True)
        context.close()
        return
    rows = results[size + '-flow'] = {}
    arrive(page)
    for turn in range(2):
        page.locator('.field-ball-target[data-gold=true]').dispatch_event('pointerdown')
        page.wait_for_function("() => document.body.dataset.screen === 'battle'", timeout=20000)
        settled(page)
        page.locator('[data-action=run-away]').click(timeout=20000)
        page.wait_for_function("() => document.body.dataset.screen === 'field'", timeout=20000)
        settled(page)
        rows[f'배틀 뒤 {turn + 1}'] = judge(arrive(page))
        page.screenshot(path=str(OUT / f'{size}-flow-battle{turn + 1}.png'))
    # 도시 아래 출구로 이어지는 흙길 위에서 걷도록 다시 들어온 뒤, 사막으로 갔다가 돌아온다.
    open_hint(page, 150)
    go(page)
    arrive(page)
    for label, region, key in [('사막으로', 'desert', 'ArrowDown'), ('도시로 돌아옴', 'city', 'ArrowUp')]:
        page.keyboard.down(key)
        page.wait_for_function("region => window.GameField.snapshot()?.region === region", arg=region, timeout=20000)
        page.keyboard.up(key)
        settled(page)
        rows[label] = judge(arrive(page))
        page.screenshot(path=str(OUT / f'{size}-flow-{region}.png'))
    rows['errors'] = errors
    print(size, json.dumps(rows, ensure_ascii=False), flush=True)
    context.close()


with sync_playwright() as playwright:
    browser = playwright.webkit.launch()
    results = {}
    for size in NAMES:
        if 'shots' in PARTS:
            shots(browser, size, results)
        if 'flow' in PARTS:
            flow(browser, size, results)
    browser.close()
    (OUT / 'results.json').write_text(json.dumps(results, ensure_ascii=False, indent=1))
