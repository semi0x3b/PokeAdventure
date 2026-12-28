"""1.14.0 두 가지를 WebKit 으로 확인하고 전후 비교 이미지를 만든다.

1. 처음 화면 알림 자리: 수첩을 지운 뒤·처음부터 다시 한 뒤의 알림이 메뉴·부모용 버튼·출석 카드와 겹치지 않는지.
2. 처음 방문(캐시·서비스 워커 없음) 때 메뉴 카드 그림: 서비스 워커가 페이지를 넘겨받는 순간을 시간 순으로 찍고 그림 요청 수를 센다.

사용: python3 .test/toast-icon-flicker/browser.py <이전 dist 폴더> <고친 dist 폴더> [--out docs/qa/toast-icon-flicker]
두 폴더는 `npm run build` 결과물이다. 운영과 같은 캐시 머리글의 시험 서버(server.mjs)를 localhost 에 띄운다.
시험 별명과 가짜 기록만 쓴다. 운영 주소에는 접속하지 않는다.
"""
import argparse
import importlib.util
import io
import json
import subprocess
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageStat
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
# 수첩 만들기·열기·설정 같은 조작은 1.13.0 확인 스크립트의 것을 그대로 쓴다.
spec = importlib.util.spec_from_file_location('multi_notebook', HERE.parent / 'multi-notebook' / 'browser.py')
assert spec and spec.loader
mn = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mn)

SIZES = ((1024, 768), (390, 844))
# 이미지는 안 만들고 좌표만 보는 크기(아이폰 가로·아이패드 세로).
EXTRA_SIZES = ((844, 390), (768, 1024))
LATENCY_MS = 100
LONG_NOTICE = '다른 기기 기록과 합쳤어요. 이제 두 기기가 같은 기록이에요.'
MENU_ICONS = ('play', 'dex', 'pencil', 'yard')

# 알림 글 상자와 보이는 버튼·링크의 교차. 포켓몬 그림(누르면 울음소리)은 따로 센다.
TOAST_OVERLAP = """() => {
  const toast = document.querySelector('#toast').getBoundingClientRect();
  const hit = selector => [...document.querySelectorAll(selector)].filter(element => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(element).visibility === 'hidden') return false;
    return Math.min(toast.right, box.right) - Math.max(toast.left, box.left) > 0.5 && Math.min(toast.bottom, box.bottom) - Math.max(toast.top, box.top) > 0.5;
  }).map(element => element.dataset.action || element.className || element.tagName);
  return { box: [toast.left, toast.top, toast.right, toast.bottom].map(Math.round), buttons: hit('#main button, #main a, .topbar button'), pokemon: hit('.title-pokemon img').length,
    inside: toast.left >= 0 && toast.top >= 0 && toast.right <= innerWidth && toast.bottom <= innerHeight };
}"""
SHOW_NOTICE = "message => { const toast = document.querySelector('#toast'); toast.textContent = message; toast.classList.add('visible'); }"
ICON_BOXES = "() => [...document.querySelectorAll('.title-menu .ui-icon')].map(element => { const box = element.getBoundingClientRect(); return [box.left, box.top, box.right, box.bottom]; })"


def serve(folder, port):
    server = subprocess.Popen(['node', str(HERE / 'server.mjs'), str(folder), str(port), str(LATENCY_MS)])
    time.sleep(0.8)
    return server


PARTY_LOADED = "() => [...document.querySelectorAll('.title-pokemon img')].every(image => image.complete && image.naturalWidth > 0)"


def toast_shot(page):
    """포켓몬 그림(외부 자료)이 다 뜬 뒤, 사라졌을 수 있는 같은 알림을 그 자리에 다시 보이게 해서 찍는다. 자리는 바꾸지 않는다."""
    try:
        page.wait_for_function(PARTY_LOADED, timeout=8000)
    except Exception:
        pass
    page.evaluate("() => document.querySelector('#toast').classList.add('visible')")
    page.wait_for_timeout(450)
    return mn.shot(page)


def toast_check(page, size, name, expect_clear):
    page.wait_for_timeout(450)
    found = page.evaluate(TOAST_OVERLAP)
    if expect_clear:
        mn.check(size, name + ': 알림이 버튼과 겹치지 않고 화면 안', not found['buttons'] and found['inside'], json.dumps(found, ensure_ascii=False))
    else:
        mn.check(size, name + ': (이전 코드) 알림이 버튼을 덮음 — 재현', bool(found['buttons']), json.dumps(found, ensure_ascii=False))
    return found


def toast_flow(browser, url, size, shots, tag, fixed):
    """수첩 만들기 → 처음부터 다시 하기(열린 처음 화면의 알림) → 수첩 지우기(잠긴 처음 화면의 알림)."""
    made, page = mn.context(browser, size)
    page.goto(url, wait_until='domcontentloaded')
    mn.locked(page)
    mn.make(page, '연우', [25, 1, 4])
    mn.logout(page)
    mn.open_notebook(page, '연우')
    mn.home(page)
    # 열린 처음 화면: 긴 알림(실제 문구, 기기 묶은 뒤 뜨는 글)을 알림 칸에 넣어 두 줄일 때도 본다.
    page.evaluate(SHOW_NOTICE, LONG_NOTICE)
    long_open = toast_check(page, size, '열린 처음 화면·두 줄 알림', fixed) if fixed else page.evaluate(TOAST_OVERLAP)
    shots[tag + 'title-long'] = toast_shot(page)
    # 설정 창이 떠 있을 때의 알림(너무 큰 백업 파일을 고르면 뜨는 글)은 포켓몬 자리가 창에 가려 있으니 이전과 같은 자리여야 한다.
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    with page.expect_file_chooser() as chooser:
        page.locator('[data-action=backup-import]').click()
    chooser.value.set_files({'name': 'big.json', 'mimeType': 'application/json', 'buffer': b' ' * (1024 * 1024 + 1)})
    page.wait_for_function("() => document.querySelector('#toast').textContent === '백업 파일이 너무 커요.'")
    page.wait_for_timeout(450)
    over_modal = page.evaluate(TOAST_OVERLAP)['box']
    page.locator('.modal [data-action=close-modal]').first.click()
    # 처음부터 다시 하기 → 「처음부터 다시 시작해요!」
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    page.locator('.modal--settings details[data-group=notebook] summary').click()
    page.locator('[data-action=reset-open]').click()
    page.locator('#reset-form [name=pin]').fill(mn.PIN)
    page.locator('#reset-form [type=submit]').click()
    page.wait_for_function("() => document.querySelector('#toast').textContent === '처음부터 다시 시작해요!' && !document.querySelector('.modal')")
    if fixed:
        toast_check(page, size, '처음부터 다시 한 뒤(열린 처음 화면)', True)
    # 수첩 지우기 → 「수첩을 지웠어요.」(잠긴 처음 화면)
    mn.open_settings_notebook(page)
    page.locator('[data-action=notebook-remove-open]').click()
    page.locator('#remove-form [name=pin]').fill(mn.PIN)
    page.locator('#remove-form [type=submit]').click()
    page.locator('[data-confirm-ok]').click()
    mn.locked(page)
    page.wait_for_function("() => document.querySelector('#toast').textContent === '수첩을 지웠어요.'")
    removed = toast_check(page, size, '수첩을 지운 뒤(잠긴 처음 화면)', fixed) if fixed or size == (390, 844) else page.evaluate(TOAST_OVERLAP)
    shots[tag + 'removed'] = toast_shot(page)
    if fixed:
        page.evaluate(SHOW_NOTICE, LONG_NOTICE)
        toast_check(page, size, '잠긴 처음 화면·두 줄 알림', True)
        mn.check(size, '오류 없음(알림 흐름)', not page.errors, str(page.errors))
    made.close()
    return {'removed': removed, 'title_long': long_open, 'over_modal': over_modal}


# 보이는 아이콘·배틀 뒷모습이 실제로 쓰는 그림 주소(배경·mask). 이전 코드와 고친 코드가 같아야 한다.
ICON_SOURCES = """() => {
  const path = value => (value.match(/url\\("?([^")]+)"?\\)/)?.[1] || value).replace(location.origin, '');
  const out = {};
  for (const element of document.querySelectorAll('.ui-icon, .gb-trainer')) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const style = getComputedStyle(element);
    const name = [...element.classList].filter(item => item.startsWith('icon-') || item === 'gb-trainer').join('.') + (element.closest('.go-battle') ? '@battle' : '');
    out[name] = [path(style.backgroundImage), path(style.webkitMaskImage || style.maskImage || 'none'), Math.round(box.width) + 'x' + Math.round(box.height)];
  }
  return out;
}"""


def icon_sources(browser, url, size):
    """화면마다 아이콘 그림 주소를 모은다: 잠긴·열린 처음 화면, 설정(모두 펼침), 도감 상세, 지역 고르기, 튜토리얼 첫 배틀(남·여)."""
    found = {}
    made, page = mn.context(browser, size)
    page.goto(url, wait_until='domcontentloaded')
    mn.locked(page)
    found['잠긴 처음 화면'] = page.evaluate(ICON_SOURCES)
    mn.make(page, '연우', [25, 1, 4])
    found['튜토리얼 첫 카드'] = page.evaluate(ICON_SOURCES)
    mn.logout(page)
    mn.open_notebook(page, '연우')
    page.wait_for_function("() => ['regions', 'title'].includes(document.body.dataset.screen)")
    found['수첩을 연 뒤 화면'] = page.evaluate(ICON_SOURCES)
    mn.home(page)
    found['열린 처음 화면'] = page.evaluate(ICON_SOURCES)
    page.locator('#menu-button').click()
    page.locator('.menu-grid [data-action=settings]').click()
    page.locator('.modal--settings').wait_for()
    page.evaluate("() => document.querySelectorAll('.modal--settings details').forEach(group => { group.open = true; })")
    found['설정(모두 펼침)'] = page.evaluate(ICON_SOURCES)
    page.locator('.modal [data-action=close-modal]').first.click()
    page.locator('.title-menu [data-action=dex]').click()
    page.locator('.dex-entry[data-pokemon="25"]').click()
    page.locator('.dex-detail').wait_for()
    page.wait_for_timeout(600)
    found['도감 상세'] = page.evaluate(ICON_SOURCES)
    made.close()
    for look in ('boy', 'girl'):
        made, page = mn.context(browser, size)
        page.goto(url, wait_until='domcontentloaded')
        mn.locked(page)
        mn.press_start(page)
        page.locator('#auth-name').fill('시험수첩')
        mn.digits(page)
        page.locator('#auth-form [type=submit]').click()
        mn.choose_limit(page)
        page.wait_for_function("() => document.body.dataset.screen === 'tutorial'")
        for _ in range(3):
            page.locator('[data-tutorial-next]').click()
            page.wait_for_timeout(350)
        page.locator(f'[data-tutorial-look={look}]').click()
        page.wait_for_function("() => document.body.dataset.screen === 'battle'")
        page.locator('.go-battle .gb-popup').wait_for(timeout=20000)
        page.wait_for_timeout(600)
        found[f'튜토리얼 첫 배틀({look})'] = page.evaluate(ICON_SOURCES)
        made.close()
    return found


def icons_shown(image, boxes, scale):
    """메뉴 카드 그림 자리가 한 가지 색(빈 카드)이 아닌 칸 수."""
    shown = 0
    for left, top, right, bottom in boxes:
        crop = image.crop((round(left * scale), round(top * scale), round(right * scale), round(bottom * scale))).convert('L')
        shown += ImageStat.Stat(crop).stddev[0] > 12
    return shown


def first_visit_flow(browser, url, size, shots, tag, fixed):
    """빈 브라우저로 처음 열어, 서비스 워커가 페이지를 넘겨받는 앞뒤를 시간 순으로 찍는다."""
    scale = 2
    # 톡톡 등장·숨쉬기 움직임은 끈다(움직임 중에는 그림 자리가 바뀌어 빈 칸을 셀 수 없다). 서비스 워커는 막지 않는다.
    made = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=scale, has_touch=True, locale='ko-KR', reduced_motion='reduce')
    page = made.new_page()
    requests = []
    page.on('request', lambda request: requests.append(request.url.rsplit('/', 1)[-1]) if '/img/art/icons/' in request.url else None)
    started = time.time()
    page.goto(url, wait_until='domcontentloaded')
    mn.locked(page)
    boxes = page.evaluate(ICON_BOXES)
    frames = []
    taken_at = None
    while time.time() - started < 40:
        controlled = page.evaluate('Boolean(navigator.serviceWorker.controller)')
        image = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
        now = time.time()
        if controlled and taken_at is None:
            taken_at = now
        frames.append({'controlled': controlled, 'after': None if taken_at is None else now - taken_at, 'image': image, 'icons': icons_shown(image, boxes, scale)})
        if taken_at is not None and now - taken_at > 2.2:
            break
        page.wait_for_timeout(60)
    made.close()
    before = [frame for frame in frames if not frame['controlled']]
    after = [frame for frame in frames if frame['controlled']]
    mn.check(size, tag + '서비스 워커가 처음 방문 중에 페이지를 넘겨받음', bool(before) and bool(after))
    if not before or not after:
        return {}
    menu_requests = [name for name in requests if name[:-4] in MENU_ICONS]
    missing = [frame for frame in after if frame['icons'] < len(boxes)]
    mn.check(size, tag + '넘겨받기 전에는 메뉴 그림 넷이 보임', before[-1]['icons'] == len(boxes), str(before[-1]['icons']))
    if fixed:
        mn.check(size, '처음 방문: 넘겨받은 뒤에도 메뉴 그림이 비는 캡처 없음', not missing, f'{len(missing)}/{len(after)}장')
        mn.check(size, '처음 방문: 메뉴 그림 넷을 한 번씩만 요청', sorted(menu_requests) == sorted(name + '.png' for name in MENU_ICONS), str(menu_requests))
    else:
        mn.check(size, '(이전 코드) 넘겨받은 직후 메뉴 그림이 빔 — 재현', bool(missing), f'{len(missing)}/{len(after)}장')
        mn.check(size, '(이전 코드) 메뉴 그림 넷을 한 번 넘게 요청 — 재현', len(menu_requests) > len(MENU_ICONS), str(menu_requests))
    late = min(after, key=lambda frame: abs(frame['after'] - 2))
    shots[tag + 'visit'] = [('넘겨받기 직전', before[-1]), ('넘겨받은 직후', after[0])] + [(f"{frame['after']:.1f}초 뒤", frame) for frame in (after[1:2] + [late])]
    return {'frames_after': len(after), 'frames_missing': len(missing), 'menu_icon_requests': len(menu_requests)}


def grid(rows, path, width):
    """rows: [(줄 제목, [(칸 제목, 이미지)])]. 줄마다 같은 크기 화면을 옆으로 붙인다."""
    first = rows[0][1][0][1]
    height = round(first.height * width / first.width)
    pad, head = 20, 46
    columns = max(len(cells) for _, cells in rows)
    board = Image.new('RGB', ((width + pad) * columns + pad, (height + head + pad) * len(rows) + pad), '#ffffff')
    draw = ImageDraw.Draw(board)
    for line, (title, cells) in enumerate(rows):
        top = pad + line * (height + head + pad)
        for column, (label, image) in enumerate(cells):
            left = pad + column * (width + pad)
            draw.text((left, top + 6), f'{title} · {label}', fill='#3c2f4f', font=mn.label_font(24))
            board.paste(image.resize((width, height), Image.Resampling.LANCZOS), (left, top + head))
    board.save(path, 'WEBP', quality=84)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('old')
    parser.add_argument('new')
    parser.add_argument('--out', default='docs/qa/toast-icon-flicker')
    parsed = parser.parse_args()
    out = Path(parsed.out)
    out.mkdir(parents=True, exist_ok=True)
    servers = [serve(parsed.old, 4871), serve(parsed.new, 4872)]
    old, new = 'http://localhost:4871/', 'http://localhost:4872/'
    measured = {}
    try:
        with sync_playwright() as playwright:
            browser = playwright.webkit.launch()
            for size in SIZES + EXTRA_SIZES:
                tag = f'{size[0]}x{size[1]}'
                shots = {}
                measured[tag] = {'toast_old': toast_flow(browser, old, size, shots, 'old-', False), 'toast_new': toast_flow(browser, new, size, shots, '', True)}
                mn.check(size, '설정 창이 떠 있을 때의 알림 자리는 이전과 같음', measured[tag]['toast_new']['over_modal'] == measured[tag]['toast_old']['over_modal'],
                         json.dumps({'전': measured[tag]['toast_old']['over_modal'], '후': measured[tag]['toast_new']['over_modal']}))
                if size not in SIZES:
                    continue
                measured[tag]['visit_old'] = first_visit_flow(browser, old, size, shots, 'old-', False)
                measured[tag]['visit_new'] = first_visit_flow(browser, new, size, shots, '', True)
                width = 512 if size[0] > size[1] else 390
                grid([('전 1.13.0', [('수첩을 지운 뒤', shots['old-removed']), ('열린 처음 화면·두 줄 알림', shots['old-title-long'])]),
                      ('후', [('수첩을 지운 뒤', shots['removed']), ('열린 처음 화면·두 줄 알림', shots['title-long'])])], out / f'toast-{tag}.webp', width * 2 if size[0] > size[1] else width)
                if 'old-visit' in shots and 'visit' in shots:
                    grid([('전 1.13.0', [(label, frame['image']) for label, frame in shots['old-visit']]), ('후', [(label, frame['image']) for label, frame in shots['visit']])], out / f'first-visit-{tag}.webp', width)
            # 그림을 그리는 방식만 바꿨으니(변수 → 직접 주소) 화면마다 아이콘이 쓰는 그림·크기는 이전과 같아야 한다.
            size = SIZES[0]
            before, after = icon_sources(browser, old, size), icon_sources(browser, new, size)
            for screen, icons in after.items():
                mn.check(size, f'아이콘 그림이 이전과 같음: {screen}({len(icons)}개)', bool(icons) and icons == before.get(screen), json.dumps({'전': before.get(screen), '후': icons}, ensure_ascii=False))
            measured['icon_sources'] = after
            browser.close()
    finally:
        for server in servers:
            server.terminate()
    failed = [result for result in mn.RESULTS if not result['ok']]
    (out / 'result.json').write_text(json.dumps({'checks': len(mn.RESULTS), 'failed': failed, 'latency_ms': LATENCY_MS, 'measured': measured, 'results': mn.RESULTS}, ensure_ascii=False, indent=2) + '\n')
    print(f'{len(mn.RESULTS)}개 확인, 실패 {len(failed)}개')
    raise SystemExit(1 if failed else 0)


if __name__ == '__main__':
    main()
