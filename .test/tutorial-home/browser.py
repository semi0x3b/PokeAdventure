"""튜토리얼에서 「처음 화면」으로 나가는 길을 WebKit 으로 확인하고, 고치기 전·후 비교 이미지를 만든다.

사용: python3 .test/tutorial-home/browser.py <고치기 전 주소> <고친 뒤 주소> [--out docs/qa/tutorial-home]
시험 별명과 가짜 기록만 쓰고 localhost 에서만 돌린다.
"""
import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

SIZES = ((390, 844), (844, 390), (768, 1024), (1024, 768))
POPUP = '.gb-popup:not(.is-closing)'
ROWS = (
    '설명 카드에서 왼쪽 위 「처음 화면」을 누른 뒤',
    '캐릭터 고르기에서 왼쪽 위 「처음 화면」을 누른 뒤',
    '첫 배틀 · 누구일까? 창',
    '첫 배틀 · 문제 창',
    '첫 배틀에서 「처음 화면」을 누른 뒤',
)
INFO = '''() => {
  const visible = element => Boolean(element && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  const home = document.querySelector('#home-button');
  const link = document.querySelector('.gb-popup:not(.is-closing) .gb-run-away');
  const box = element => { const r = element.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
  const others = [...document.querySelectorAll('.gb-popup:not(.is-closing) button')].filter(button => button !== link && visible(button)).map(box);
  const linkBox = visible(link) ? box(link) : null;
  return {
    screen: document.body.dataset.screen,
    step: document.querySelector('.tutorial-screen')?.dataset.step || null,
    home: visible(home) ? home.getAttribute('aria-label') : null,
    menu: visible(document.querySelector('#menu-button')),
    settings: visible(document.querySelector('#settings-button')),
    skip: visible(document.querySelector('#tutorial-skip')),
    link: visible(link) ? link.textContent.trim() : null,
    linkBox,
    linkOverlaps: linkBox ? others.filter(o => o.left < linkBox.right && linkBox.left < o.right && o.top < linkBox.bottom && linkBox.top < o.bottom).length : 0,
    linkInside: linkBox ? linkBox.left >= 0 && linkBox.top >= 0 && linkBox.right <= innerWidth && linkBox.bottom <= innerHeight : null,
    caught: GameStorage.state.caught.join(','),
    limit: GameStorage.state.playLimit ? GameStorage.state.playLimit.mode + ':' + (GameStorage.state.playLimit.caught || []).length + '/' + GameStorage.state.playLimit.amount : null,
    scrolls: document.documentElement.scrollHeight > innerHeight + 1
  };
}'''


def shot(page):
    return Image.open(io.BytesIO(page.screenshot())).convert('RGB')


def info(page):
    return page.evaluate(INFO)


def register(page, url):
    page.goto(url, wait_until='domcontentloaded')
    page.locator('[data-action=account]').tap()
    page.locator('#auth-name').fill('시험수첩')
    for digit in '2468':
        page.locator(f'[data-pin-key="{digit}"]').tap()
    page.locator('#auth-form [type=submit]').tap()
    page.locator('.modal--play-limit').wait_for()
    page.locator('#play-limit-catches input').fill('3')
    page.locator('[data-play-mode=catches]').tap()
    page.wait_for_function('() => document.body.dataset.screen === "tutorial"')
    page.evaluate('() => GameStorage.update({ settings: { sound: false, area: "math" } }, true)')


def cards(page, count):
    for _ in range(count):
        page.locator('[data-tutorial-next]').tap()
        page.wait_for_timeout(250)


def press_home(page):
    page.locator('#home-button').tap()
    page.wait_for_timeout(1800)


# 처음 화면이면 「시작」으로 튜토리얼에 다시 들어간다(고치기 전에는 이미 튜토리얼 첫 카드).
def back_to_first_card(page):
    if page.evaluate('() => document.body.dataset.screen') == 'title':
        page.locator('.title-menu [data-action="start"]').tap()
    page.wait_for_function('() => document.body.dataset.screen === "tutorial" && document.querySelector(".tutorial-screen")?.dataset.step === "1"')
    page.wait_for_timeout(600)


def to_first_battle(page):
    cards(page, 3)
    page.locator('[data-tutorial-look="boy"]').tap()
    page.locator(f'{POPUP} .gb-answer').first.wait_for(timeout=30000)
    page.wait_for_timeout(900)


def to_first_question(page):
    page.locator(f'{POPUP} .gb-answer').filter(has=page.get_by_text('피카츄', exact=True)).tap()
    page.locator(f'{POPUP} [data-method], {POPUP} [data-question-id]').first.wait_for(timeout=20000)
    if page.locator(f'{POPUP} [data-method]').count():
        page.locator(f'{POPUP} [data-method="feed"]').tap()
    page.locator(f'{POPUP} [data-question-id]').wait_for(timeout=20000)
    page.wait_for_timeout(900)


def catch_pikachu(page):
    previous = None
    for _ in range(8):
        page.wait_for_function('previous => { const q = document.querySelector(".gb-popup:not(.is-closing) [data-question-id]"); return (q && q.dataset.questionId !== previous) || document.querySelector(".gb-result-actions"); }', arg=previous, timeout=20000)
        if page.locator('.gb-result-actions').count():
            break
        question_id = page.locator(f'{POPUP} [data-question-id]').get_attribute('data-question-id')
        answer = str(page.evaluate('id => QUESTIONS.find(q => q.id === id).answer', question_id))
        labels = page.locator(f'{POPUP} .gb-answer .gb-answer-label').all_text_contents()
        page.locator(f'{POPUP} .gb-answer').nth(labels.index(answer)).tap()
        previous = question_id
    page.locator('.gb-result-actions button').first.wait_for(timeout=30000)


def run(browser, url, size, fixed):
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ko-KR', service_workers='block', reduced_motion='reduce')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    register(page, url)
    shots, states = [], {}
    states['card1'] = info(page)
    # 1. 둘째 설명 카드에서 왼쪽 위 버튼
    cards(page, 1)
    press_home(page)
    states['afterCardHome'] = info(page); shots.append(shot(page))
    back_to_first_card(page)
    # 2. 캐릭터 고르기에서 왼쪽 위 버튼
    cards(page, 3)
    page.locator('[data-tutorial-look="boy"]').wait_for()
    states['pick'] = info(page)
    press_home(page)
    states['afterPickHome'] = info(page); shots.append(shot(page))
    back_to_first_card(page)
    # 3·4. 첫 배틀의 두 창
    to_first_battle(page)
    states['shadow'] = info(page); shots.append(shot(page))
    to_first_question(page)
    states['question'] = info(page); shots.append(shot(page))
    if not fixed:
        context.close()
        return {'shots': shots, 'states': states, 'errors': errors}
    # 5. 첫 배틀에서 「처음 화면」
    page.locator(f'{POPUP} .gb-run-away').tap()
    page.wait_for_timeout(1800)
    states['afterBattleHome'] = info(page); shots.append(shot(page))
    # 새로고침해도 수첩은 열려 있고 잡은 친구는 없다.
    page.reload(wait_until='domcontentloaded')
    page.wait_for_function('() => GameStorage.user && ["title", "tutorial"].includes(document.body.dataset.screen)')
    page.wait_for_timeout(800)
    states['afterReload'] = info(page)
    # 다시 들어가 피카츄를 잡는다: 한 번만 저장되고 놀이 한도에는 세지 않는다.
    back_to_first_card(page)
    to_first_battle(page)
    to_first_question(page)
    catch_pikachu(page)
    page.wait_for_timeout(1200)
    states['caught'] = info(page)
    context.close()
    return {'shots': shots, 'states': states, 'errors': errors}


# 처음 화면에서 설정 → 로그아웃 → 잠금 화면에 보이는 버튼(수첩 바꾸기·새 수첩 만들기로 갈 수 있는지).
def lock_screen_after_logout(browser, url, size, out):
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ko-KR', service_workers='block', reduced_motion='reduce')
    page = context.new_page()
    register(page, url)
    cards(page, 1)
    press_home(page)
    page.locator('#settings-button').tap()
    page.locator('.modal').wait_for()
    logout = page.locator('.modal [data-action=logout]')
    if not logout.is_visible():
        page.locator('.modal summary').filter(has_text='수첩').tap()
    logout.tap()
    page.locator('.parent-lock [data-action=account]').wait_for()
    page.wait_for_timeout(500)
    buttons = page.locator('.parent-lock button').all_text_contents()
    page.locator('.parent-lock [data-action=account]').tap()
    page.locator('#auth-form').wait_for()
    form = {'title': page.locator('.modal h2').first.text_content(), 'submit': page.locator('#auth-form [type=submit]').text_content().strip()}
    Image.open(io.BytesIO(page.screenshot())).convert('RGB').save(out / f'after-logout-{size[0]}x{size[1]}.webp', 'WEBP', quality=82)
    context.close()
    return {'lockButtons': buttons, 'form': form}


def label_font(size):
    for path in ('/System/Library/Fonts/AppleSDGothicNeo.ttc', '/usr/share/fonts/truetype/nanum/NanumGothic.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def compare(before, after, size, out):
    width, height = after[0].size
    pad, head = 24, 64
    sheet = Image.new('RGB', (width * 2 + pad * 3, (height + head + pad) * len(ROWS) + pad), '#ffffff')
    draw = ImageDraw.Draw(sheet)
    font = label_font(30)
    for row, title in enumerate(ROWS):
        top = pad + row * (height + head + pad)
        for column, (label, images) in enumerate((('고치기 전 1.12.1', before), ('고친 뒤', after))):
            left = pad + column * (width + pad)
            draw.text((left, top + 14), f'{label} · {title}' if not column else label, fill='#3c2f4f', font=font)
            if row < len(images):
                sheet.paste(images[row], (left, top + head))
            else:
                draw.text((left, top + head + 14), '이 버튼이 없음', fill='#3c2f4f', font=font)
    path = out / f'compare-{size[0]}x{size[1]}.webp'
    sheet.save(path, 'WEBP', quality=72)
    return path


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before')
    parser.add_argument('after')
    parser.add_argument('--out', default='docs/qa/tutorial-home')
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    result = {}
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for size in SIZES:
            name = f'{size[0]}x{size[1]}'
            before, after = run(browser, args.before, size, False), run(browser, args.after, size, True)
            states = after['states']
            # 고친 뒤: 카드·캐릭터 고르기의 왼쪽 위 버튼은 처음 화면으로 간다(잡은 친구 없음).
            for key in ('afterCardHome', 'afterPickHome', 'afterBattleHome'):
                assert states[key]['screen'] == 'title' and states[key]['caught'] == '', (name, key, states[key])
            assert states['card1']['home'] == '처음 화면' and states['pick']['home'] == '처음 화면', (name, states['card1'], states['pick'])
            # 첫 배틀 두 창: 왼쪽 아래 글씨 하나, 다른 버튼과 겹치지 않고 화면 안에 있다.
            for key in ('shadow', 'question'):
                assert states[key]['link'] == '처음 화면' and states[key]['linkOverlaps'] == 0 and states[key]['linkInside'], (name, key, states[key])
            # 나갔다가 다시 들어와 잡으면 피카츄 하나, 놀이 한도(잡기 3마리)에는 세지 않는다.
            assert states['afterReload']['caught'] == '' and states['afterReload']['screen'] in ('title', 'tutorial'), (name, states['afterReload'])
            assert states['caught']['caught'] == '25' and states['caught']['limit'] == 'catches:0/3', (name, states['caught'])
            assert not after['errors'], (name, after['errors'])
            compare(before['shots'], after['shots'], size, out)
            lock = lock_screen_after_logout(browser, args.after, size, out)
            assert lock['lockButtons'][0] == '수첩 열기', (name, lock)
            result[name] = {'before': {'states': before['states'], 'errors': before['errors']}, 'after': {'states': states, 'errors': after['errors']}, 'afterLogout': lock}
        browser.close()
    (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps({name: {
        'before': {key: [state['screen'], state['step'], state['link']] for key, state in data['before']['states'].items()},
        'after': {key: [state['screen'], state['step'], state['link'], state['caught'], state['limit']] for key, state in data['after']['states'].items()},
        'afterLogout': data['afterLogout'],
    } for name, data in result.items()}, ensure_ascii=False, indent=1))
