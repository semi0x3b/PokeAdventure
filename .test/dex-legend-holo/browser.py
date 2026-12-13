"""도감 전설 칸 무지개(2026-12-13)를 WebKit 으로 확인하고 전후 비교 이미지를 만든다.

사용: python3 .test/dex-legend-holo/browser.py <main 주소> <고친 코드 주소> [--mock 시안.css] [--out docs/qa/dex-legend-holo]
시험 별명과 가짜 기록만 쓰고 localhost 에서만 돈다. --mock 을 주면 main 화면에 시안 CSS 를 입혀 「시안 대 구현」 이미지도 만든다.
"""
import argparse
import io
import json
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

SIZES = {'1024x768': (1024, 768), '390x844': (390, 844)}
NAME, PIN = '시험 수첩', '2468'
RESULTS = []
# 1세대 끝: 전설 144·150 잡음, 145·146·151 안 잡음. 옆의 일반·희귀 칸도 잡은 것·안 잡은 것을 섞는다.
SEED_GEN1 = [1, 4, 7, 25, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 142, 143, 144, 147, 148, 149, 150]
# 4세대 끝(전설 14칸 연속)을 보려면 1~3세대 일반·희귀를 다 잡아 4세대 탭을 연다. 482·485·486·488~490·492 는 안 잡음.
SEED_GEN4 = "[...POKEMON.filter(p => p.tier !== 'legend' && p.gen <= 3).map(p => p.id), 387, 390, 393, 470, 471, 472, 474, 475, 477, 478, 479, 480, 481, 483, 484, 487, 491, 493]"
STILL_AT = 4700  # 멈춘 그림을 찍을 때 맞추는 애니메이션 시각(ms). 시안을 찍던 시각과 같다.

SETUP = """async ({name, pin, caught}) => {
  await GameStorage.authenticate('register', name, pin);
  localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(new Date()));
  localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
  GameStorage.update({caught, companions: [25], companion: 25, yard: [25], seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
    settings: {sound: false, ...GameRules.ageSettings(7)}}, true);
}"""
IMAGES_READY = """() => [...document.querySelectorAll('.dex-book img')].filter(i => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }).every(i => i.complete && i.naturalWidth > 0)"""
MEASURE = """ids => { const d = document.scrollingElement, g = document.querySelector('.dex-grid'), p = document.querySelector('.dex-page--right');
  const cells = Object.fromEntries(ids.map(id => { const r = document.querySelector('.dex-entry[data-pokemon="' + id + '"]').getBoundingClientRect(); return [id, [r.width, r.height].map(v => Math.round(v * 10) / 10)]; }));
  return {cells, doc: [d.scrollWidth - innerWidth, d.scrollHeight - innerHeight], grid: g.scrollHeight, gridX: g.scrollWidth - g.clientWidth, rightX: p ? p.scrollWidth - p.clientWidth : 0}; }"""
LEGEND_ANIMATIONS = "document.getAnimations().filter(a => (a.animationName || '').includes('legend'))"


def check(tag, name, ok, detail=''):
    RESULTS.append({'size': tag, 'check': name, 'ok': bool(ok), 'detail': detail})
    print('ok  ' if ok else 'FAIL', tag, name, detail, flush=True)


def open_dex(browser, url, tag, caught_js, gen=1, reduced=False):
    width, height = SIZES[tag]
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2, has_touch=True, locale='ko-KR',
                                  service_workers='block', reduced_motion='reduce' if reduced else 'no-preference')
    page = context.new_page()
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    page.goto(url, wait_until='domcontentloaded')
    page.wait_for_function("window.GameStorage && document.body.dataset.screen === 'locked'")
    caught = page.evaluate('() => [...new Set(' + caught_js + ')].sort((a, b) => a - b)')
    page.evaluate(SETUP, {'name': NAME, 'pin': PIN, 'caught': caught})
    page.reload(wait_until='domcontentloaded')
    page.locator('.title-scene:not(.is-locked) .title-menu [data-action=dex]').click()
    page.locator('.dex-screen').wait_for()
    page.wait_for_timeout(1500)
    if gen != 1:
        page.locator(f'.generation-tabs [data-gen="{gen}"]').click()
        page.wait_for_timeout(800)
    return context, page


def settle(page, top_id=None):
    """수첩까지 내리고(바깥 스크롤) top_id 칸이 목록 맨 윗줄에 오게 한 뒤(안 스크롤) 보이는 그림이 다 뜰 때까지 기다린다."""
    page.evaluate("() => { document.querySelector('.dex-screen').scrollTop = 99999; }")
    # 쪽을 넘기는 움직임이 끝나기 전에는 칸 자리가 어긋나게 재어져, 한 번 맞춘 뒤 다시 맞춘다.
    for _ in range(2 if top_id else 0):
        page.evaluate("""id => { const g = document.querySelector('.dex-grid'); const e = g.querySelector('[data-pokemon="' + id + '"]');
          g.scrollTop += e.getBoundingClientRect().top - g.getBoundingClientRect().top - 10; }""", top_id)
        page.wait_for_timeout(900)
    page.wait_for_function(IMAGES_READY, timeout=30000)
    page.wait_for_timeout(900)


def freeze(page, at=STILL_AT):
    """전설 애니메이션을 멈추고 정해 둔 시각으로 맞춘다(찍을 때마다 같은 그림)."""
    page.evaluate("t => " + LEGEND_ANIMATIONS + ".forEach(a => { a.pause(); a.currentTime = t; })", at)
    page.wait_for_timeout(150)


def cells_box(page, ids):
    return page.evaluate("""ids => { const r = ids.map(id => document.querySelector('.dex-entry[data-pokemon="' + id + '"]').getBoundingClientRect());
      const x = Math.min(...r.map(b => b.left)) - 10, y = Math.min(...r.map(b => b.top)) - 14;
      return {x, y, width: Math.max(...r.map(b => b.right)) + 10 - x, height: Math.max(...r.map(b => b.bottom)) + 10 - y}; }""", ids)


def shot(page, clip=None):
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert('RGB')


def luminance(rgb):
    channels = [value / 255 for value in rgb[:3]]
    linear = [value / 12.92 if value <= .03928 else ((value + .055) / 1.055) ** 2.4 for value in channels]
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]


def text_contrast(page, selector, times=(STILL_AT,)):
    """글자와 스티커 그림을 잠깐 감추고 글자 자리 바탕에서 가장 어두운 점을 찾아 글자색과의 대비를 낸다(무지개가 흐르는 동안의 최솟값).
    글자 칸 가장자리 3px 은 뺀다(등급 표의 남색 테두리). 스티커가 이름에 걸치는 것은 전설 칸만의 일이 아니라 여기서 재지 않는다."""
    color = page.evaluate("s => getComputedStyle(document.querySelector(s)).color.match(/[\\d.]+/g).slice(0, 3).map(Number)", selector)
    page.evaluate("s => document.querySelector(s).scrollIntoView({block: 'center'})", selector)
    box = page.locator(selector).bounding_box()
    box = {'x': box['x'] + 3, 'y': box['y'] + 3, 'width': box['width'] - 6, 'height': box['height'] - 6}
    hide = page.add_style_tag(content=selector + ' { color: transparent !important; } .dex-entry img { visibility: hidden !important; }')
    darkest = 1
    for at in times:
        freeze(page, at)
        pixels = shot(page, clip=box)
        darkest = min(darkest, min(luminance(pixels.getpixel((x, y))) for x in range(pixels.width) for y in range(pixels.height)))
    hide.evaluate('e => e.remove()')
    return round((darkest + .05) / (luminance(color) + .05), 2)


def label_font(size):
    for path in ('/System/Library/Fonts/AppleSDGothicNeo.ttc', '/usr/share/fonts/truetype/nanum/NanumGothic.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def sheet(columns, path, zoom=1):
    """columns: [(제목, 이미지)]. 같은 크기 화면을 옆으로 나란히 붙인다."""
    images = [image.resize((image.width * zoom, image.height * zoom), Image.LANCZOS) if zoom != 1 else image for _, image in columns]
    width, height = max(image.width for image in images), max(image.height for image in images)
    pad, head = 24, 64
    board = Image.new('RGB', ((width + pad) * len(columns) + pad, height + head + pad * 2), '#ffffff')
    draw = ImageDraw.Draw(board)
    for column, ((title, _), image) in enumerate(zip(columns, images)):
        left = pad + column * (width + pad)
        draw.text((left, pad + 12), title, fill='#3c2f4f', font=label_font(30))
        board.paste(image, (left, pad + head))
    board.save(path, 'WEBP', quality=86)


def gen1(browser, url, tag, mock=None):
    """1세대 끝줄(142~151)에서 뮤츠(150)를 고른 화면. 목록·칸 확대·(폰) 상세 쪽과 치수를 돌려준다."""
    context, page = open_dex(browser, url, tag, json.dumps(SEED_GEN1))
    if mock:
        page.add_style_tag(content=mock)
    settle(page, 142)
    page.locator('.dex-entry[data-pokemon="150"]').click()
    page.wait_for_timeout(900)
    found = {}
    if tag == '390x844':
        settle(page)
        freeze(page)
        found['detail'] = shot(page)
        found['detail-measure'] = page.evaluate(MEASURE, [150])
        page.locator('.dex-page-back').click()
        page.wait_for_timeout(700)
    settle(page, 142)
    freeze(page)
    found['list'] = shot(page)
    found['cells'] = shot(page, clip=cells_box(page, [142, 150]))
    found['measure'] = page.evaluate(MEASURE, [143, 144, 145, 150])
    # 못 잡은 칸은 칸 안이 비쳐 모눈 선이 가장 어두운 점이다. 4.5:1 이 아니라 main 과 같은지를 본다.
    found['unknown'] = text_contrast(page, '.dex-entry[data-pokemon="145"] .dex-number')
    settle(page, 142)
    return context, page, found


def gen4(browser, url, tag):
    context, page = open_dex(browser, url, tag, SEED_GEN4, gen=4)
    settle(page, 480)
    freeze(page)
    image, measure = shot(page), page.evaluate(MEASURE, [480, 483, 485])
    # 줄 가운데가 아니라 첫 칸이지만 오른쪽 이웃(펄기아)도 잡은 전설이라, 이웃의 무지개 층이 NEW 표를 덮지 않는지 본다.
    covered = page.evaluate(BADGE, 483)
    freeze(page)
    badge = shot(page, clip=cells_box(page, [483, 484]))
    context.close()
    return image, measure, covered, badge


# 칸에 NEW 표를 붙이고 표의 네 귀와 위 가운데를 눌러, 그 칸이 아닌 것이 잡히는 점을 돌려준다.
BADGE = """id => { const cell = document.querySelector('.dex-entry[data-pokemon="' + id + '"]'); cell.insertAdjacentHTML('beforeend', '<span class="dex-new">NEW</span>');
  const badge = cell.querySelector('.dex-new'); badge.style.animation = 'none'; const r = badge.getBoundingClientRect(); const missed = [];
  for (const [x, y] of [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.right - 2, r.bottom - 2], [r.left + 2, r.bottom - 2], [(r.left + r.right) / 2, r.top + 2]]) {
    const hit = document.elementFromPoint(x, y); if (!hit || hit.closest('.dex-entry') !== cell) missed.push([Math.round(x), Math.round(y), hit && hit.closest('.dex-entry')?.dataset.pokemon]); }
  return missed; }"""


def states(page, tag):
    """고친 코드에서만: 글자 대비·움직이는 속성·NEW 표. 못 잡은 칸은 누르면 「어디서 만날까?」 창이 열려 고른 상태가 없다."""
    flow = range(0, 5001, 250)
    for selector, name in (('.dex-entry[data-pokemon="144"] .dex-number', '잡은 전설 번호'), ('.dex-entry[data-pokemon="144"] strong', '잡은 전설 이름'),
                           ('.dex-entry[data-pokemon="150"] .dex-number', '고른 전설 번호'), ('.dex-entry[data-pokemon="150"] strong', '고른 전설 이름')):
        ratio = text_contrast(page, selector, flow)
        check(tag, f'대비 4.5:1 이상 — {name}', ratio >= 4.5, f'{ratio}:1')
    properties = page.evaluate("() => [...new Set(" + LEGEND_ANIMATIONS + ".flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k))))].filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).sort()")
    check(tag, '움직이는 속성은 background-position·opacity·scale 뿐', set(properties) <= {'backgroundPosition', 'backgroundPositionX', 'backgroundPositionY', 'opacity', 'scale'}, ', '.join(properties))
    # NEW 표: 줄 끝 잡은 전설 칸(프리져)에 게임과 같은 마크업을 붙이고, 이웃 칸이 표를 덮지 않는지 본다.
    settle(page, 142)
    covered = page.evaluate(BADGE, 144)
    check(tag, 'NEW 표가 이웃 칸에 가려지지 않음(줄 끝, 프리져)', not covered, json.dumps(covered))
    freeze(page)
    new_badge = shot(page, clip=cells_box(page, [142, 147]))
    page.evaluate("() => document.querySelector('.dex-entry[data-pokemon=\"144\"] .dex-new').remove()")
    return new_badge


KEYBOARD = {'1024x768': 400, '390x844': 336}  # .test/name-search/browser.py 와 같은 화면 키보드 높이
SEARCH = '.dex-tools [data-name-search]'


def search(browser, url, tag):
    """이름 찾기(1.14.0)와 같이: 「뮤」로 찾은 결과에 잡은 전설(뮤츠)이 나온 화면, 화면 키보드가 올라온 화면(visualViewport 높이를 줄여 흉내)."""
    context, page = open_dex(browser, url, tag, json.dumps(SEED_GEN1))
    page.evaluate("() => { document.querySelector('.dex-screen').scrollTop = 99999; }")
    page.locator(SEARCH).fill('뮤')
    page.wait_for_timeout(600)
    page.wait_for_function(IMAGES_READY, timeout=30000)
    freeze(page)
    found = {'names': page.locator('.dex-grid .dex-entry strong').all_inner_texts(), 'result': shot(page)}
    found['layer'] = page.evaluate("() => getComputedStyle(document.querySelector('.dex-entry[data-pokemon=\"150\"]'), '::before').animationName")
    found['overlap'] = page.evaluate("""s => { const f = document.querySelector(s).getBoundingClientRect(), c = document.querySelector('.dex-entry[data-pokemon="150"]').getBoundingClientRect();
      return Math.min(f.right, c.right) > Math.max(f.left, c.left) && Math.min(f.bottom, c.bottom) > Math.max(f.top, c.top); }""", SEARCH)
    height = SIZES[tag][1] - KEYBOARD[tag]
    page.evaluate("""height => { Object.defineProperty(visualViewport, 'height', {configurable: true, get: () => height}); visualViewport.dispatchEvent(new Event('resize'));
      const cover = document.createElement('div'); cover.textContent = '화면 키보드 자리(흉내)';
      cover.style.cssText = `position:fixed;z-index:9999;left:0;right:0;top:${height}px;bottom:0;display:grid;place-items:center;background:#cfd3da;color:#4b3a5a;font:700 18px sans-serif;pointer-events:none`;
      document.body.append(cover); }""", height)
    page.locator(SEARCH).focus()
    page.wait_for_timeout(600)
    page.evaluate("() => { document.querySelector('.dex-screen').scrollTop = 99999; }")
    page.wait_for_timeout(300)
    freeze(page)
    found['keyboard'] = shot(page)
    found['cell'] = page.evaluate(MEASURE, [150])['cells']
    context.close()
    return found


def motion(browser, url, tag, reduced):
    """애니메이션을 멈추지 않고 2초 뒤 도는 전설 애니메이션 수를 센다."""
    context, page = open_dex(browser, url, tag, json.dumps(SEED_GEN1), reduced=reduced)
    settle(page, 142)
    page.locator('.dex-entry[data-pokemon="150"]').click()
    page.wait_for_timeout(2000)
    running = page.evaluate("() => " + LEGEND_ANIMATIONS + ".filter(a => a.playState === 'running').length")
    context.close()
    return running


def film(page, path, ids):
    """흐르는 무지개 한 바퀴(5초 갔다 5초 돌아옴)를 20장으로 찍어 움직이는 그림으로 만든다."""
    box, frames = cells_box(page, ids), []
    for step in range(20):
        freeze(page, step * 500)
        frames.append(shot(page, clip=box))
    frames[0].save(path, 'WEBP', save_all=True, append_images=frames[1:], duration=500, loop=0, quality=80)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('old')
    parser.add_argument('new')
    parser.add_argument('--mock', help='시안 CSS 파일(main 화면에 입혀 구현과 나란히 놓는다)')
    parser.add_argument('--out', default='docs/qa/dex-legend-holo')
    parsed = parser.parse_args()
    for url in (parsed.old, parsed.new):
        assert urlsplit(url).hostname in ('localhost', '127.0.0.1'), '시험 수첩은 localhost 에서만 만든다'
    mock = Path(parsed.mock).read_text() if parsed.mock else None
    out = Path(parsed.out)
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as play:
        browser = play.webkit.launch()
        for tag in SIZES:
            old_context, _, old = gen1(browser, parsed.old, tag)
            old_context.close()
            new_context, page, new = gen1(browser, parsed.new, tag)
            check(tag, '칸 크기·목록 길이·가로 넘침이 main 과 같음(1세대)', old['measure'] == new['measure'], json.dumps(new['measure']))
            check(tag, '못 잡은 전설 칸 번호의 대비가 main 과 같음', abs(old['unknown'] - new['unknown']) <= .05, f"main {old['unknown']}:1 · 고친 코드 {new['unknown']}:1")
            check(tag, '문서·목록·상세 쪽 가로 넘침 0', new['measure']['doc'][0] <= 0 and new['measure']['gridX'] <= 0 and new['measure']['rightX'] <= 0, json.dumps(new['measure']))
            sheet([('전(main) · 1세대 끝줄, 뮤츠 고름', old['list']), ('후 · 1세대 끝줄, 뮤츠 고름', new['list'])], out / f'list-{tag}.webp')
            sheet([('전(main) · 잡은 전설·못 잡은 전설 칸', old['cells']), ('후 · 잡은 전설·못 잡은 전설 칸', new['cells'])], out / f'cells-{tag}.webp')
            if 'detail' in new:
                check(tag, '상세 쪽 가로 넘침이 main 과 같음', old['detail-measure'] == new['detail-measure'], json.dumps(new['detail-measure']))
                sheet([('전(main) · 뮤츠 상세', old['detail']), ('후 · 뮤츠 상세', new['detail'])], out / f'detail-{tag}.webp')
            if mock:
                mock_context, _, mocked = gen1(browser, parsed.old, tag, mock)
                mock_context.close()
                sheet([('시안 C · 1세대 끝줄, 뮤츠 고름', mocked['list']), ('구현 · 1세대 끝줄, 뮤츠 고름', new['list'])], out / f'mock-list-{tag}.webp')
                sheet([('시안 C · 잡은 전설·못 잡은 전설 칸', mocked['cells']), ('구현 · 잡은 전설·못 잡은 전설 칸', new['cells'])], out / f'mock-cells-{tag}.webp')
                if 'detail' in new:
                    sheet([('시안 C · 뮤츠 상세', mocked['detail']), ('구현 · 뮤츠 상세', new['detail'])], out / f'mock-detail-{tag}.webp')
            if tag == '1024x768':
                ratio = text_contrast(page, '.dex-detail[data-grade="legend"] .dex-plate-grade')
                check(tag, '대비 4.5:1 이상 — 상세 등급 표 글자', ratio >= 4.5, f'{ratio}:1')
                film(page, out / 'motion-1024x768.webp', [142, 150])
            new_badge = states(page, tag)
            check(tag, '화면 오류 없음', not page.errors, json.dumps(page.errors, ensure_ascii=False))
            new_context.close()

            old_dense, old_measure, _, _ = gen4(browser, parsed.old, tag)
            new_dense, new_measure, covered, dense_badge = gen4(browser, parsed.new, tag)
            check(tag, 'NEW 표가 이웃 칸에 가려지지 않음(오른쪽 이웃도 잡은 전설, 디아루가)', not covered, json.dumps(covered))
            check(tag, '칸 크기·목록 길이·가로 넘침이 main 과 같음(4세대)', old_measure == new_measure, json.dumps(new_measure))
            sheet([('전(main) · 4세대 끝(전설 14칸)', old_dense), ('후 · 4세대 끝(전설 14칸)', new_dense)], out / f'gen4-{tag}.webp')
            sheet([('후 · 프리져에 NEW 표', new_badge), ('후 · 디아루가에 NEW 표', dense_badge)], out / f'new-badge-{tag}.webp')

            old_search, new_search = search(browser, parsed.old, tag), search(browser, parsed.new, tag)
            check(tag, '이름 찾기 「뮤」: 결과는 main 과 같고(뮤츠) 무지개 층이 그려짐', new_search['names'] == old_search['names'] == ['뮤츠'] and new_search['layer'] == 'dex-legend-flow', json.dumps([new_search['names'], new_search['layer']], ensure_ascii=False))
            check(tag, '이름 찾기: 찾기 칸과 결과 칸이 겹치지 않고, 키보드가 올라온 동안의 칸 크기가 main 과 같음', not new_search['overlap'] and new_search['cell'] == old_search['cell'], json.dumps(new_search['cell']))
            sheet([('전(main) · 「뮤」로 찾기', old_search['result']), ('후 · 「뮤」로 찾기', new_search['result']), ('전(main) · 화면 키보드(흉내)', old_search['keyboard']), ('후 · 화면 키보드(흉내)', new_search['keyboard'])], out / f'search-{tag}.webp')

            running = motion(browser, parsed.new, tag, reduced=False)
            check(tag, '보통 설정: 전설 애니메이션이 돈다', running > 0, str(running))
            running = motion(browser, parsed.new, tag, reduced=True)
            check(tag, '움직임 줄이기: 도는 전설 애니메이션 0', running == 0, str(running))
        browser.close()
    (out / 'result.json').write_text(json.dumps(RESULTS, ensure_ascii=False, indent=1) + '\n')
    failed = [item for item in RESULTS if not item['ok']]
    print(f'확인 {len(RESULTS)}개, 실패 {len(failed)}개')
    raise SystemExit(1 if failed else 0)


if __name__ == '__main__':
    main()
