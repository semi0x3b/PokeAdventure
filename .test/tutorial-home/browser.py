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
# 피카츄를 잡은 뒤 단계(둘째 비교 이미지 compare-after-catch-*.webp).
AFTER_CATCH_ROWS = (
    '피카츄 잡았다 카드',
    '나이 고르기',
    '시작 진단 · 문제 창',
    '시작 진단 · 결과',
    '나이 고르기에서 「처음 화면」을 누른 뒤',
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
    settings: visible(document.querySelector('#menu-button')),
    skip: visible(document.querySelector('#tutorial-skip')),
    link: visible(link) ? link.textContent.trim() : null,
    linkBox,
    linkOverlaps: linkBox ? others.filter(o => o.left < linkBox.right && linkBox.left < o.right && o.top < linkBox.bottom && linkBox.top < o.bottom).length : 0,
    linkInside: linkBox ? linkBox.left >= 0 && linkBox.top >= 0 && linkBox.right <= innerWidth && linkBox.bottom <= innerHeight : null,
    // 창 아래 글씨가 둘일 때(시작 진단): 낱낱의 글자·자리, 서로·다른 버튼과 겹침, 화면 안.
    pair: (() => {
      const links = [...document.querySelectorAll('.gb-popup:not(.is-closing) .gb-run-away--pair > button')].filter(visible);
      if (!links.length) return null;
      const boxes = links.map(box);
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return {
        labels: links.map(link => link.textContent.trim()), boxes,
        overlaps: boxes.filter((a, i) => boxes.some((b, j) => i < j && hit(a, b))).length + boxes.filter(a => [...document.querySelectorAll('.gb-popup:not(.is-closing) button')].filter(button => !links.includes(button) && visible(button)).map(box).some(o => hit(a, o))).length,
        inside: boxes.every(b => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight)
      };
    })(),
    // 잡았다 카드의 버튼: 글자·자리, 카드와 화면 안.
    result: (() => {
      const buttons = [...document.querySelectorAll('.gb-result-actions button')].filter(visible);
      if (!buttons.length) return null;
      const card = box(document.querySelector('.gb-result-card')), boxes = buttons.map(box);
      return {
        labels: buttons.map(button => button.textContent.trim()), boxes, card,
        inside: boxes.every(b => b.left >= card.left && b.right <= card.right && b.top >= card.top && b.bottom <= card.bottom) && card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight,
        overlaps: boxes.filter((a, i) => boxes.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length
      };
    })(),
    limitChip: (() => { const chip = document.querySelector('.play-limit-status'); return visible(chip) ? box(chip) : null; })(),
    homeBox: visible(home) ? box(home) : null,
    modal: document.querySelector('#modal-root .modal')?.className || null,
    stamps: (GameStorage.state.stamps || []).length,
    ages: ['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => GameStorage.state.settings[key] ?? null).join(','),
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
    # 1.12.2 는 잠금 카드의 버튼, 1.13.0 부터는 처음 화면의 「모험 시작」.
    page.locator('[data-action=account], .title-scene.is-locked:not([data-waiting=true]) .title-menu [data-action=start]').first.tap()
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


def wait_screen(page, name):
    page.wait_for_function('name => document.body.dataset.screen === name', arg=name, timeout=20000)
    page.wait_for_timeout(1200)


# 피카츄를 잡은 뒤의 처음 화면은 여느 날처럼 출석 도장 창을 띄운다. 닫고 「모험 시작」을 누른다.
def start_from_title(page):
    if page.locator('#modal-root [data-action="close-modal"]').count():
        page.locator('#modal-root [data-action="close-modal"]').first.tap()
        page.wait_for_function('() => !document.querySelector("#modal-root").firstChild')
    page.locator('.title-menu [data-action="start"]').tap()
    wait_screen(page, 'startLevel')


def pick_age(page, age):
    page.locator(f'[data-start-age="{age}"]').tap()
    page.locator(f'{POPUP} [data-question-id]').wait_for(timeout=20000)
    page.wait_for_timeout(900)


# 진단 문제를 끝까지 푼다(첫 보기만 누른다 — 맞고 틀림은 이 확인의 관심 밖).
def answer_placement(page):
    for _ in range(14):
        if page.evaluate('() => document.body.dataset.screen') != 'placement':
            break
        question_id = page.locator(f'{POPUP} [data-question-id]').get_attribute('data-question-id')
        page.locator(f'{POPUP} .gb-answer').first.tap()
        page.wait_for_function('previous => document.body.dataset.screen !== "placement" || document.querySelector(".gb-popup:not(.is-closing) [data-question-id]")?.dataset.questionId !== previous', arg=question_id, timeout=20000)
        page.wait_for_timeout(300)
    wait_screen(page, 'placementResult')


# 피카츄를 잡은 뒤 단계: 잡았다 카드 → 나이 고르기 → 시작 진단 문제 → 결과. 고친 뒤(fixed)에는 단계마다 「처음 화면」으로 나갔다가 다시 들어온다.
def after_catch(page, fixed, shots, states):
    states['caughtCard'] = info(page); shots.append(shot(page))
    if fixed:
        page.locator('.gb-result-actions [data-action="tutorial-home"]').tap()
        wait_screen(page, 'title')
        states['afterCaughtHome'] = info(page)
        start_from_title(page)
    else:
        page.locator('.gb-result-actions [data-action="regions"]').tap()
        wait_screen(page, 'startLevel')
    states['startLevel'] = info(page); shots.append(shot(page))
    home_shot = None
    if fixed:
        press_home(page)
        wait_screen(page, 'title')
        states['afterStartHome'] = info(page); home_shot = shot(page)
        start_from_title(page)
    pick_age(page, 7)
    states['placement'] = info(page); shots.append(shot(page))
    if fixed:
        page.locator(f'{POPUP} [data-action="tutorial-home"]').tap()
        wait_screen(page, 'title')
        states['afterPlacementHome'] = info(page)
        start_from_title(page)
        pick_age(page, 7)
    answer_placement(page)
    states['placementResult'] = info(page); shots.append(shot(page))
    if fixed:
        press_home(page)
        wait_screen(page, 'title')
        states['afterResultHome'] = info(page)
        shots.append(home_shot)
        # 새로고침하면 처음 화면 유지가 풀려 나이 고르기부터 다시 한다.
        page.reload(wait_until='domcontentloaded')
        page.wait_for_function('() => GameStorage.user && ["title", "startLevel"].includes(document.body.dataset.screen)')
        page.wait_for_timeout(800)
        states['afterCatchReload'] = info(page)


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
    later = []
    if not fixed:
        catch_pikachu(page)
        page.wait_for_timeout(1200)
        after_catch(page, False, later, states)
        context.close()
        return {'shots': shots, 'later': later, 'states': states, 'errors': errors}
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
    after_catch(page, True, later, states)
    context.close()
    return {'shots': shots, 'later': later, 'states': states, 'errors': errors}


# 처음 화면에서 설정 → 로그아웃 → 잠긴 처음 화면의 「모험 시작」이 여는 창(수첩 바꾸기·새 수첩 만들기로 갈 수 있는지, 1.13.0).
def lock_screen_after_logout(browser, url, size, out):
    context = browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ko-KR', service_workers='block', reduced_motion='reduce')
    page = context.new_page()
    register(page, url)
    cards(page, 1)
    press_home(page)
    page.locator('#menu-button').tap()
    page.locator('.menu-grid [data-action=settings]').tap()
    page.locator('.modal').wait_for()
    logout = page.locator('.modal [data-action=logout]')
    if not logout.is_visible():
        page.locator('.modal summary').filter(has_text='수첩').tap()
    logout.tap()
    start = page.locator('.title-scene.is-locked .title-menu [data-action=start]')
    start.wait_for()
    page.wait_for_timeout(500)
    buttons = [text.strip() for text in page.locator('.title-scene.is-locked button').all_text_contents()]
    start.tap()
    page.locator('.modal--notebooks').wait_for()
    page.wait_for_timeout(300)
    form = {'title': page.locator('.modal h2').first.text_content(), 'buttons': [text.strip() for text in page.locator('.modal--notebooks .notebook-list button').all_text_contents()]}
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


def compare(before, after, size, out, rows=ROWS, name='compare'):
    width, height = after[0].size
    pad, head = 24, 64
    sheet = Image.new('RGB', (width * 2 + pad * 3, (height + head + pad) * len(rows) + pad), '#ffffff')
    draw = ImageDraw.Draw(sheet)
    font = label_font(30)
    for row, title in enumerate(rows):
        top = pad + row * (height + head + pad)
        for column, (label, images) in enumerate((('고치기 전 1.12.2', before), ('고친 뒤', after))):
            left = pad + column * (width + pad)
            draw.text((left, top + 14), f'{label} · {title}' if not column else label, fill='#3c2f4f', font=font)
            if row < len(images):
                sheet.paste(images[row], (left, top + head))
            else:
                draw.text((left, top + head + 14), '이 버튼이 없음', fill='#3c2f4f', font=font)
    path = out / f'{name}-{size[0]}x{size[1]}.webp'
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
            # 피카츄를 잡은 뒤 단계: 잡았다 카드는 버튼 둘(카드·화면 안, 겹침 없음), 나이 고르기·결과는 왼쪽 위 「처음 화면」만(☰ 없음, 한도 칩과 안 겹침),
            # 진단 문제 창은 글씨 둘(겹침 없음, 화면 안). 어디서 나가도 처음 화면이고 피카츄는 그대로, 과목 나이는 정해지지 않는다.
            card = states['caughtCard']['result']
            assert card['labels'] == ['모험 떠나기', '처음 화면'] and card['inside'] and card['overlaps'] == 0, (name, card)
            for key in ('startLevel', 'placementResult'):
                state = states[key]
                chip, home = state['limitChip'], state['homeBox']
                assert state['home'] == '처음 화면' and not state['menu'] and not state['settings'] and not state['scrolls'], (name, key, state)
                assert chip is None or home['right'] <= chip['left'] or home['bottom'] <= chip['top'], (name, key, home, chip)
            pair = states['placement']['pair']
            assert pair['labels'] == ['건너뛰기', '처음 화면'] and pair['overlaps'] == 0 and pair['inside'] and states['placement']['home'] is None, (name, states['placement'])
            for key in ('afterCaughtHome', 'afterStartHome', 'afterPlacementHome', 'afterResultHome'):
                assert states[key]['screen'] == 'title' and states[key]['caught'] == '25' and states[key]['ages'] == ',,,', (name, key, states[key])
            assert states['afterCatchReload']['screen'] == 'startLevel' and states['afterCatchReload']['caught'] == '25', (name, states['afterCatchReload'])
            assert not after['errors'], (name, after['errors'])
            compare(before['shots'], after['shots'], size, out)
            compare(before['later'], after['later'], size, out, AFTER_CATCH_ROWS, 'compare-after-catch')
            lock = lock_screen_after_logout(browser, args.after, size, out)
            assert lock['form'] == {'title': '누구 수첩을 열까요?', 'buttons': ['시험수첩', '+ 새 수첩 만들기']}, (name, lock)
            result[name] = {'before': {'states': before['states'], 'errors': before['errors']}, 'after': {'states': states, 'errors': after['errors']}, 'afterLogout': lock}
        browser.close()
    (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps({name: {
        'before': {key: [state['screen'], state['step'], state['link']] for key, state in data['before']['states'].items()},
        'after': {key: [state['screen'], state['step'], state['link'], state['caught'], state['limit']] for key, state in data['after']['states'].items()},
        'afterLogout': data['afterLogout'],
    } for name, data in result.items()}, ensure_ascii=False, indent=1))
