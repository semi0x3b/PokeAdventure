"""폰과 아이패드 크기에서 로그인으로 새 놀이를 열고 화면을 저장한다."""
import argparse
from contextlib import suppress
import json
import os
import re
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright


SIZES = [(390, 844), (844, 390), (768, 1024), (1024, 768)]
SAVE_KEY = 'poke-adventure:device-save:v1'


def screen(page, name):
    expect(page.locator('body')).to_have_attribute('data-screen', name, timeout=12000)


def action(page, name):
    page.locator(f'[data-action="{name}"]:visible').first.tap()


def open_notebook(page, pin, name=None):
    action(page, 'account')
    if name:
        page.locator('#auth-name').fill(name)
    submit_pin(page, pin)
    expect(page.get_by_role('heading', name='이번 놀이 한도')).to_be_visible()
    screen(page, 'locked')


def submit_pin(page, pin):
    for digit in pin:
        page.locator(f'#auth-form [data-pin-key="{digit}"]').tap()
    page.locator('#auth-form [type="submit"]').tap()


def choose(page, mode, amount=None):
    if amount is not None:
        page.locator(f'#play-limit-{mode} input').fill(str(amount))
    page.locator(f'[data-play-mode="{mode}"]').tap()


def settings_logout(page):
    action(page, 'settings')
    expect(page.locator('[data-action="play-limit-open"]')).to_have_count(1)
    page.locator('summary', has_text='수첩·안내').tap()
    action(page, 'logout')
    screen(page, 'locked')


def prepare(browser, localhost, pin, size):
    with browser.new_context(viewport=size, has_touch=True, service_workers='block', reduced_motion='reduce') as context:
        page = context.new_page()
        page.goto(localhost, wait_until='domcontentloaded')
        open_notebook(page, pin, '시험 수첩')
        choose(page, 'none')
        screen(page, 'tutorial')
        page.evaluate('''() => {
          GameStorage.update({caught: [25, 13], companions: [25, 13], companion: 25,
            seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
            settings: {...GameRules.ageSettings(6), sound: false, area: 'math'}}, true);
          localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
          localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
        }''')
        page.reload(wait_until='domcontentloaded')
        screen(page, 'title')
        settings_logout(page)
        return page.evaluate('Object.fromEntries(Object.entries(localStorage))')


def layout(page, selector):
    result = page.locator(selector).evaluate('''panel => {
      const controls = [...panel.querySelectorAll('button, input, summary')]
        .filter(el => el.getClientRects().length && (!el.closest('details:not([open])') || el.closest('summary')));
      const bounds = controls.map(el => el.getBoundingClientRect());
      return {
        viewport: [innerWidth, innerHeight],
        bodyScroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight],
        panelScroll: [panel.scrollWidth - panel.clientWidth, panel.scrollHeight - panel.clientHeight],
        overlap: bounds.some((a, i) => bounds.slice(i + 1).some(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)),
        clipped: bounds.some(r => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight),
        buttons: controls.filter(el => el.tagName === 'BUTTON').map(el => [el.textContent.trim(), el.offsetHeight, getComputedStyle(el).borderRadius])
      };
    }''')
    assert result['bodyScroll'] == result['panelScroll'] == [0, 0], result
    assert not result['overlap'] and not result['clipped'], result
    return result


def catch_one(page):
    action(page, 'start')
    screen(page, 'regions')
    page.locator('[data-region="forest"]').tap()
    screen(page, 'field')
    page.evaluate('GameField.setGrassEncounters(false)')
    page.locator('[data-field-ball][data-gold="false"]').first.tap(force=True)
    silhouette = page.locator('.gb-art-silhouette')
    expect(silhouette).to_be_visible(timeout=16000)
    name = silhouette.evaluate(r'''image => {
      const id = Number((image.dataset.assetSource || image.src).match(/\/(\d+)\.[a-z]+(?:\?|$)/)[1]);
      return POKEMON.find(pokemon => pokemon.id === id).name;
    }''')
    page.locator('.gb-answer').filter(has=page.get_by_text(name, exact=True)).tap()
    page.locator('[data-method="feed"]').tap()
    previous = None
    for _ in range(2):
        question = page.locator('.gb-popup:not(.is-closing) [data-question-id]')
        if previous:
            expect(question).not_to_have_attribute('data-question-id', previous)
        previous = question.get_attribute('data-question-id')
        answer = page.evaluate('id => String(QUESTIONS.find(q => q.id === id).answer)', previous)
        page.locator('.gb-popup:not(.is-closing) .gb-answer').filter(has=page.get_by_text(answer, exact=True)).tap()
    expect(page.locator('.go-battle')).to_have_attribute('data-phase', 'caught', timeout=18000)
    expect(page.locator('.play-limit-value')).to_have_text('1/1')


def settings_flow(page, pin, shot):
    open_notebook(page, pin)
    choose(page, 'catches', 3)
    screen(page, 'title')
    page.evaluate('GameStorage.completeCapture(4)')
    page.reload(wait_until='domcontentloaded')
    screen(page, 'title')
    expect(page.locator('.play-limit-value')).to_have_text('1/3')
    expect(page.locator('.title-trainer > span')).to_have_text('3마리와 모험 중')
    before = page.evaluate('GameStorage.state.playLimit')

    def parent_check():
        action(page, 'settings')
        action(page, 'play-limit-open')
        expect(page.get_by_role('heading', name='부모님 확인')).to_be_visible()
        expect(page.locator('#auth-form [type=submit]')).to_be_disabled()

    parent_check()
    action(page, 'close-modal')
    assert page.evaluate('GameStorage.state.playLimit') == before
    parent_check()
    wrong_pin = f'{(int(pin) + 1) % 10000:04}'
    submit_pin(page, wrong_pin)
    expect(page.locator('#auth-error')).to_have_text('비밀번호가 맞지 않아요.')
    expect(page.locator('.modal--play-limit')).to_have_count(0)
    assert page.evaluate('GameStorage.state.playLimit') == before
    action(page, 'close-modal')

    parent_check()
    submit_pin(page, pin)
    expect(page.locator('#play-limit-catches input')).to_have_value('3')
    action(page, 'close-modal')
    assert page.evaluate('GameStorage.state.playLimit') == before

    action(page, 'settings')
    settings = layout(page, '.modal--settings')
    actions = page.locator('.modal--settings button[data-action]').evaluate_all('buttons => buttons.map(button => button.dataset.action)')
    assert actions.count('play-limit-open') == 1 and len(actions) == len(set(actions)), actions
    shot('settings')
    action(page, 'play-limit-open')
    parent = layout(page, '.modal--form')
    shot('settings-pin')
    submit_pin(page, pin)
    expect(page.locator('#play-limit-catches input')).to_have_value('3')
    selection = layout(page, '.modal--play-limit')
    shot('settings-choice')
    choose(page, 'catches', 2)
    screen(page, 'title')
    expect(page.locator('.play-limit-value')).to_have_text('0/2')
    assert page.evaluate('GameStorage.state.playLimit.id') != before['id']
    assert page.evaluate('GameStorage.state.caught.length') == 3
    shot('settings-done')
    return {'settings': settings, 'parent': parent, 'choice': selection}


def play_flow(browser, url, localhost, size, output, access_token, settings_only=False):
    pin = f'{secrets.randbelow(10000):04}'
    seed = prepare(browser, localhost, pin, size)
    label = f'{size["width"]}x{size["height"]}'
    with browser.new_context(viewport=size, has_touch=True, service_workers='block', reduced_motion='reduce') as context:
        if access_token:
            def authenticate_preview(route):
                headers = {**route.request.headers, 'x-vercel-trusted-oidc-idp-token': access_token}
                try:
                    route.fulfill(response=route.fetch(headers=headers, max_redirects=0, timeout=15000))
                except Error:
                    # 페이지가 닫힐 때 남은 이미지 요청에서 헤더가 오류 로그에 찍히지 않게 한다.
                    with suppress(Error):
                        route.abort()
            context.route(url + '**', authenticate_preview)
        context.add_init_script(f'''(() => {{
          if (location.origin !== {json.dumps(url.rstrip('/'))} || localStorage.getItem({json.dumps(SAVE_KEY)})) return;
          for (const [key, value] of Object.entries({json.dumps(seed)})) localStorage.setItem(key, value);
          let seed = 81267;
          Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        }})()''')
        page = context.new_page()
        page.goto(url, wait_until='domcontentloaded')
        screen(page, 'locked')

        def shot(stage):
            if stage in ('relogin', 'new-play', 'settings', 'settings-pin', 'settings-done'):
                page.evaluate(r'''async () => {
                  const assets = [...document.images].filter(image => image.getClientRects().length).map(image => image.decode());
                  const backgrounds = [...document.querySelectorAll('.ui-icon, .title-backdrop')]
                    .filter(element => element.getClientRects().length)
                    .map(element => getComputedStyle(element).backgroundImage.match(/^url\("(.+)"\)$/)?.[1])
                    .filter(Boolean);
                  for (const url of new Set(backgrounds)) {
                    const image = new Image();
                    image.src = url;
                    assets.push(image.decode());
                  }
                  await Promise.race([Promise.allSettled(assets), new Promise(resolve => setTimeout(resolve, 6000))]);
                }''')
            page.screenshot(path=output / f'{label}-{stage}.jpg', animations='disabled', quality=84)

        if settings_only:
            result = settings_flow(page, pin, shot)
            if access_token:
                context.unroute_all(behavior='ignoreErrors')
            return result

        action(page, 'account')
        expect(page.locator('#auth-form')).to_be_visible()
        shot('login')
        action(page, 'close-modal')
        open_notebook(page, pin)
        first = layout(page, '.modal--play-limit')
        expect(page.locator('[data-play-mode="none"]')).not_to_have_class(re.compile('secondary'))
        shot('choose')
        choose(page, 'catches', 1)
        screen(page, 'title')
        expect(page.locator('.play-limit-value')).to_have_text('0/1')
        catch_one(page)
        shot('caught')
        screen(page, 'rest')
        reached = page.evaluate('GameStorage.state.playLimit.id')
        page.reload(wait_until='domcontentloaded')
        screen(page, 'rest')
        rest = layout(page, '.play-rest-card')
        shot('rest')

        action(page, 'logout')
        screen(page, 'locked')
        shot('relogin')
        open_notebook(page, pin)
        action(page, 'close-modal')
        screen(page, 'locked')
        open_notebook(page, pin)
        page.reload(wait_until='domcontentloaded')
        screen(page, 'locked')
        assert page.evaluate(f'JSON.parse(localStorage.getItem({json.dumps(SAVE_KEY)})).state.playLimit.id') == reached
        open_notebook(page, pin)
        expect(page.locator('#play-limit-catches input')).to_have_value('1')
        expect(page.locator('[data-play-mode="catches"]')).not_to_have_class(re.compile('secondary'))
        shot('rechoose')
        choose(page, 'time', 10)
        screen(page, 'title')
        expect(page.locator('.play-limit-label')).to_have_text('남은 시간')
        assert page.evaluate('GameStorage.state.playLimit.id') != reached
        assert page.evaluate('GameStorage.state.caught.length') == 3
        shot('new-play')
        action(page, 'settings')
        expect(page.locator('[data-action="play-limit-open"]')).to_have_count(1)
        shot('settings')
        action(page, 'close-modal')
        action(page, 'start')
        screen(page, 'regions')
        page.locator('[data-region="forest"]').tap()
        screen(page, 'field')
        expect(page.locator('#field-canvas')).to_have_attribute('data-ready', 'true', timeout=15000)
        shot('play')
        if access_token:
            context.unroute_all(behavior='ignoreErrors')
        return {'choice': first, 'rest': rest}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('localhost')
    parser.add_argument('output', type=Path)
    parser.add_argument('--size', choices=[f'{w}x{h}' for w, h in SIZES], action='append')
    parser.add_argument('--settings-only', action='store_true')
    args = parser.parse_args()
    localhost = args.localhost.rstrip('/') + '/'
    url = args.url.rstrip('/') + '/'
    assert urlsplit(localhost).hostname in ('127.0.0.1', 'localhost')
    token = None
    if url != localhost:
        assert re.fullmatch(r'https://pokemon-quiz-[a-z0-9]+-businesssemik-gmailcoms-projects\.vercel\.app/', url)
        token = os.environ.get('VERCEL_OIDC_TOKEN')
        if not token:
            parser.error('보호 미리보기 인증 환경이 필요합니다.')
    args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for width, height in SIZES:
            if args.size and f'{width}x{height}' not in args.size:
                continue
            result = play_flow(browser, url, localhost, {'width': width, 'height': height}, args.output, token, args.settings_only)
            print(json.dumps(result, ensure_ascii=False), flush=True)
