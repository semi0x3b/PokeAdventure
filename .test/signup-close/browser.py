"""새 수첩을 만드는 중 「이번 놀이 한도」 창이 닫힐 때를 WebKit 으로 확인하고, 고치기 전·후 비교 이미지를 만든다.

사용: python3 .test/signup-close/browser.py <고치기 전 주소> <고친 뒤 주소> [--out docs/qa/signup-close]
시험 별명과 가짜 기록만 쓰고 localhost 에서만 돌린다.
"""
import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

SIZES = ((390, 844), (844, 390), (768, 1024), (1024, 768))
SAVE_KEY = 'poke-adventure:device-save:v1'
STATES = ('「내 수첩 만들기」 자리를 한 번 더 누른 뒤', '한도 창을 닫기(X)로 닫은 뒤', '수첩이 있는 기기에서 다른 이름으로')
MADE_UNLIMITED = '제한 없음으로 새 수첩을 만들었어요!'
# 1.12.2 는 잠금 카드의 버튼, 1.13.0 부터는 처음 화면의 「모험 시작」으로 이름·비밀번호 창을 연다.
ENTRY = '[data-action=account], .title-scene.is-locked:not([data-waiting=true]) .title-menu [data-action=start]'


def state(page):
    return page.evaluate('''key => ({
      saved: Boolean(localStorage.getItem(key)),
      limitOpen: Boolean(document.querySelector('.modal--play-limit')),
      toast: document.querySelector('#toast.visible')?.textContent || '',
      error: document.querySelector('#auth-error')?.textContent || '',
      user: GameStorage.user?.name || null,
      limit: GameStorage.user ? GameStorage.state.playLimit?.mode || null : null
    })''', SAVE_KEY)


def fill(page, name, pin):
    page.locator(ENTRY).first.tap()
    page.locator('#auth-form, .modal--notebooks').first.wait_for()
    if page.locator('.modal--notebooks').count():
        page.locator('[data-action=notebook-new]').tap()
    page.locator('#auth-name').fill(name)
    for digit in pin:
        page.locator(f'[data-pin-key="{digit}"]').tap()


def submit_to_limit(page):
    box = page.locator('#auth-form [type=submit]').bounding_box()
    point = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.touchscreen.tap(*point)
    page.locator('.modal--play-limit').wait_for()
    return point


def shot(page):
    return Image.open(io.BytesIO(page.screenshot())).convert('RGB')


def run(browser, url, size):
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ko-KR')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    requests = []
    page.on('request', lambda request: requests.append(request.url) if '/api/' in request.url else None)
    page.goto(url, wait_until='domcontentloaded')
    page.locator(ENTRY).first.wait_for()
    shots, states = [], []
    # 1. 창이 바뀐 뒤 같은 자리를 한 번 더 누른다.
    fill(page, '시험수첩', '2468')
    point = submit_to_limit(page)
    page.touchscreen.tap(*point)
    page.wait_for_timeout(250)
    states.append(state(page)); shots.append(shot(page))
    # 2. 한도 창을 닫기 버튼으로 닫는다.
    if not states[0]['limitOpen']:
        fill(page, '시험수첩', '2468')
        submit_to_limit(page)
    page.locator('.modal--play-limit [data-action=close-modal]').tap()
    page.wait_for_timeout(250)
    states.append(state(page))
    # 고친 뒤에는 튜토리얼 첫 카드가 다 뜬 뒤(알림이 아직 보일 때) 찍는다.
    page.wait_for_timeout(900)
    shots.append(shot(page))
    # 고치기 전에는 닫아도 수첩이 없으니 한도를 골라 끝까지 만든다(고친 뒤에는 닫을 때 「제한 없음」으로 이미 만들어졌다).
    if not states[1]['user']:
        fill(page, '시험수첩', '2468')
        submit_to_limit(page)
        page.locator('[data-play-mode=none]').tap()
        page.wait_for_function('() => GameStorage.user')
    made = state(page)
    # 3. 수첩이 있는 기기에서 다른 이름으로 연다.
    page.evaluate('() => GameStorage.logout()')
    page.locator(ENTRY).first.wait_for()
    fill(page, '둘째수첩', '1357')
    page.locator('#auth-form [type=submit]').tap()
    # 1.12.3 까지는 「…수첩이 하나만 있어요.」로 거절했고, 1.13.0 부터는 둘째 수첩을 만드는 한도 창이 뜬다.
    page.wait_for_function("() => document.querySelector('#auth-error')?.textContent || document.querySelector('.modal--play-limit')")
    states.append(state(page)); shots.append(shot(page))
    context.close()
    return {'shots': shots, 'states': states, 'made': made, 'errors': errors, 'apiRequests': requests}


def label_font(size):
    for path in ('/System/Library/Fonts/AppleSDGothicNeo.ttc', '/usr/share/fonts/truetype/nanum/NanumGothic.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def compare(before, after, size, out):
    width, height = before[0].size
    pad, head = 24, 64
    sheet = Image.new('RGB', (width * 2 + pad * 3, (height + head + pad) * 3 + pad), '#ffffff')
    draw = ImageDraw.Draw(sheet)
    font = label_font(30)
    for row, title in enumerate(STATES):
        top = pad + row * (height + head + pad)
        for column, (label, image) in enumerate((('고치기 전 1.12.2', before[row]), ('고친 뒤', after[row]))):
            left = pad + column * (width + pad)
            draw.text((left, top + 14), f'{label} · {title}', fill='#3c2f4f', font=font)
            sheet.paste(image, (left, top + head))
    path = out / f'compare-{size[0]}x{size[1]}.webp'
    sheet.save(path, 'WEBP', quality=82)
    return path


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before')
    parser.add_argument('after')
    parser.add_argument('--out', default='docs/qa/signup-close')
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    result = {}
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for size in SIZES:
            before, after = run(browser, args.before, size), run(browser, args.after, size)
            name = f'{size[0]}x{size[1]}'
            # 고친 뒤: 같은 자리를 다시 눌러도 창이 남고, 닫으면 「제한 없음」으로 수첩을 만들고 그렇게 알리며, 다른 이름이면 둘째 수첩을 만들 한도 창이 뜬다(1.13.0).
            assert after['states'][0]['limitOpen'] and not after['states'][0]['saved'], (name, after['states'][0])
            assert after['states'][1] == {'saved': True, 'limitOpen': False, 'toast': MADE_UNLIMITED, 'error': '', 'user': '시험수첩', 'limit': 'none'}, (name, after['states'][1])
            assert after['made']['saved'] and after['made']['user'] == '시험수첩', (name, after['made'])
            assert after['states'][2]['limitOpen'] and not after['states'][2]['error'] and after['states'][2]['user'] is None, (name, after['states'][2])
            assert not after['errors'] and not after['apiRequests'], (name, after['errors'], after['apiRequests'])
            compare(before['shots'], after['shots'], size, out)
            result[name] = {kind: {'states': data['states'], 'made': data['made'], 'errors': data['errors'], 'apiRequests': data['apiRequests']} for kind, data in (('before', before), ('after', after))}
        browser.close()
    (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps({name: {'before': [s['limitOpen'] or s['toast'] or s['error'] for s in data['before']['states']], 'after': [s['limitOpen'] or s['toast'] or s['error'] for s in data['after']['states']]} for name, data in result.items()}, ensure_ascii=False, indent=1))
