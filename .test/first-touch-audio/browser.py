"""로컬 시험 수첩과 WebKit 터치로 첫 음악 요청과 복구를 검사한다."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, expect, sync_playwright


TITLE = '1-adventure-begin.mp3'
FOREST = '5-peaceful.mp3'
FIGHT = '34-fight.mp3'
AUTH = '#auth-form'
PROFILES = {'아이폰': (390, 844), '아이패드 미니 5': (768, 1024)}
PROBE = '''(() => {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const probe = window.audioProbe = {
    context: null, loops: [], activeLoops: new Set(), effects: 0, input: [], deferResume: false,
    cries: [], readings: [], gainTargets: [], jingles: [],
  };
  const target = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (value, ...args) {
    probe.gainTargets.push({ value, music: window.Sfx?.playing.music, read: probe.readings.length,
      speaking: window.speechSynthesis?.speaking, time: probe.context?.currentTime });
    return target.call(this, value, ...args);
  };
  let seed = 81267;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const type of ['pointerdown', 'touchend', 'keydown', 'click']) {
    window.addEventListener(type, event => probe.input.push({
      type, trusted: event.isTrusted, active: navigator.userActivation?.isActive ?? null,
    }), true);
  }
  window.AudioContext = class extends AudioContext {
    constructor() { super(); probe.context = this; }
    resume() {
      return probe.deferResume ? Promise.reject(new Error('시험용 재개 지연')) : super.resume();
    }
    createBufferSource() {
      const source = super.createBufferSource();
      const start = source.start.bind(source);
      source.start = (...args) => {
        start(...args);
        if (source.loop) {
          probe.loops.push(args[1]);
          probe.activeLoops.add(source);
          source.addEventListener('ended', () => probe.activeLoops.delete(source), { once: true });
          const analyser = this.createAnalyser();
          source.connect(analyser);
          probe.analyser = analyser;
        } else if (source.buffer?.duration > 1 && Sfx.playing.jingle) {
          probe.jingles.push(Sfx.playing.jingle);
        }
      };
      return source;
    }
    createOscillator() {
      const oscillator = super.createOscillator();
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (...args) => { start(...args); probe.effects++; };
      return oscillator;
    }
  };
  window.Audio = new Proxy(window.Audio, {
    construct(Audio, args) {
      const audio = new Audio(...args);
      audio.addEventListener('timeupdate', () => {
        if (audio.muted || audio.paused || audio.currentTime <= 0 || probe.cries.at(-1)?.source === audio.currentSrc) return;
        probe.cries.push({ source: audio.currentSrc, time: audio.currentTime });
      });
      return audio;
    },
  });
  probe.level = () => {
    if (!probe.analyser) return 0;
    const samples = new Float32Array(probe.analyser.fftSize);
    probe.analyser.getFloatTimeDomainData(samples);
    return Math.max(...samples.map(Math.abs));
  };
})()'''


def screen(page, name):
    expect(page.locator('body')).to_have_attribute('data-screen', name, timeout=12000)


def tap(page, action):
    page.locator(f'[data-action="{action}"]:visible').first.tap()


def pin(page):
    for digit in '2468':
        page.locator(f'{AUTH} [data-pin-key="{digit}"]').tap()


def state(page):
    return page.evaluate('''() => ({
      screen: document.body.dataset.screen, on: Sfx.isOn(), unlocked: Sfx.isUnlocked(),
      context: audioProbe.context?.state ?? null, time: audioProbe.context?.currentTime ?? 0,
      ...Sfx.playing, loops: audioProbe.loops, level: audioProbe.level(),
      activeLoops: audioProbe.activeLoops.size, effects: audioProbe.effects, input: audioProbe.input,
    })''')


def wait_for_music(page, file=TITLE):
    page.wait_for_function('file => Sfx.playing.music === file && audioProbe.context.state === "running"', arg=file)
    before = state(page)
    page.wait_for_function('time => audioProbe.context.currentTime > time + 0.1 && audioProbe.level() > 0.001',
                           arg=before['time'])
    after = state(page)
    assert after['music'] == file and after['loops'][0] > 0, after
    return after


def tap_title(page):
    page.locator('.title-trainer strong').tap()


def create_notebook(page, url):
    page.goto(url)
    screen(page, 'locked')
    tap(page, 'account')
    page.locator('#auth-name').fill('시험수첩')
    pin(page)
    locked = state(page)
    assert not locked['on'] and locked['music'] is None and locked['effects'] == 0, locked
    page.locator(f'{AUTH} [type="submit"]').tap()
    page.locator('[data-play-mode="none"]').tap()
    screen(page, 'tutorial')
    opened = wait_for_music(page)
    assert opened['effects'] > 0, opened
    page.evaluate('''() => {
        GameStorage.update({ caught: [25, 13], companions: [25, 13], companion: 25,
          seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
          settings: { ...GameRules.ageSettings(6), sound: true, area: 'math' } }, true);
        localStorage.setItem('pokemon-adventure:stamp-board:' + GameStorage.user.name, GameStorage.state.stamps.at(-1));
        localStorage.setItem('pokemon-adventure:party-guide:' + GameStorage.user.name, '1');
    }''')
    return {'부모 수첩 만들기 전': locked, '수첩을 만든 뒤': opened}


def first_adventure(page):
    page.reload()
    screen(page, 'title')
    before = state(page)
    assert before['on'] and before['music'] is None and not before['unlocked'], before
    tap(page, 'start')
    screen(page, 'regions')
    after = wait_for_music(page)
    assert after['effects'] > 0 and len(after['loops']) == 1, after
    assert any(event['trusted'] and event['type'] == 'touchend' for event in after['input']), after
    return {'다시 불러온 직후': before, '모험 시작 터치 뒤': after}


def first_music_failure(page):
    requests = []

    def fail_once(route):
        requests.append(TITLE)
        if len(requests) == 1:
            route.abort('failed')
        else:
            route.continue_()

    page.route(f'**/sounds/music/{TITLE}', fail_once)
    page.reload()
    screen(page, 'title')
    before = state(page)
    assert before['on'] and before['music'] is None and requests == [], before
    with page.expect_event('requestfailed', lambda request: request.url.endswith(TITLE)):
        tap_title(page)
    page.wait_for_function('() => audioProbe.context.state === "running"')
    screen(page, 'title')
    failed = state(page)
    assert failed['music'] is None and len(requests) == 1, (failed, requests)
    assert any(event['trusted'] and event['type'] == 'touchend' for event in failed['input']), failed
    tap_title(page)
    try:
        page.wait_for_function('file => Sfx.playing.music === file', arg=TITLE, timeout=6000)
    except PlaywrightTimeoutError as error:
        raise AssertionError(f'첫 요청 실패 후 같은 화면의 다음 터치 · 요청 {len(requests)}건 · {state(page)}') from error
    retried = wait_for_music(page)
    screen(page, 'title')
    assert len(requests) == 2 and len(retried['loops']) == 1, (retried, requests)
    page.unroute(f'**/sounds/music/{TITLE}', fail_once)
    return {'처음': before, '첫 요청 실패': failed, '다음 터치': retried, '요청 수': len(requests)}


def first_keyboard_input(page):
    page.reload()
    screen(page, 'title')
    before = state(page)
    assert before['music'] is None and not before['unlocked'], before
    page.keyboard.press('a')
    after = wait_for_music(page)
    screen(page, 'title')
    assert [event['type'] for event in after['input'] if event['trusted']] == ['keydown'], after
    return {'입력 전': before, '키 입력 뒤': after}


def deferred_first_touch(page):
    page.reload()
    screen(page, 'title')
    requests = []

    def observe(request):
        if request.url.endswith(f'/sounds/music/{TITLE}'):
            requests.append(TITLE)

    page.on('request', observe)
    page.evaluate('''async () => {
      audioProbe.deferResume = true;
      await audioProbe.context.suspend();
    }''')
    tap_title(page)
    deferred = state(page)
    assert deferred['context'] == 'suspended' and deferred['music'] is None and requests == [], deferred
    page.evaluate('audioProbe.deferResume = false')
    tap_title(page)
    resumed = wait_for_music(page)
    screen(page, 'title')
    assert requests == [TITLE] and len(resumed['loops']) == 1, (resumed, requests)
    page.remove_listener('request', observe)
    return {'첫 터치 뒤 재개 지연': deferred, '다음 터치': resumed, '요청 수': len(requests)}


def settings(page):
    if page.locator('body').get_attribute('data-screen') != 'title':
        tap(page, 'menu')
    tap(page, 'settings')


def forest_after_return(page):
    requests = []

    def observe(request):
        if request.url.endswith(f'/sounds/music/{FOREST}'):
            requests.append(FOREST)

    page.on('request', observe)
    tap(page, 'start')
    screen(page, 'regions')
    page.locator('button[data-region="forest"]').tap()
    screen(page, 'field')
    before = wait_for_music(page, FOREST)
    page.evaluate('''() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }''')
    hidden = state(page)
    assert hidden['music'] is None, hidden
    page.wait_for_function('time => audioProbe.context.currentTime > time + 0.1', arg=hidden['time'])
    page.evaluate('''async () => {
      audioProbe.deferResume = true;
      await audioProbe.context.suspend();
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    }''')
    returned = state(page)
    assert returned['context'] == 'suspended' and returned['music'] is None, returned
    page.evaluate('audioProbe.deferResume = false')
    page.locator('.field-place').tap(force=True)
    resumed = wait_for_music(page, FOREST)
    screen(page, 'field')
    assert requests == [FOREST] and resumed['loops'][-1] > before['loops'][-1], (resumed, requests)
    page.remove_listener('request', observe)
    return {'숨기기 전': before, '숨긴 뒤': hidden, '복귀 직후': returned,
            '복귀 터치 뒤': resumed, '필드 곡 요청 수': len(requests)}


def sound_toggle(page):
    settings(page)
    page.locator('button[data-sound="false"]').tap()
    page.wait_for_function('() => !Sfx.isOn() && Sfx.playing.music === null && audioProbe.activeLoops.size === 0')
    muted = state(page)
    tap(page, 'close-modal')
    page.locator('.field-place').tap(force=True)
    during = state(page)
    assert not during['on'] and during['music'] is None and during['effects'] == muted['effects'], during
    settings(page)
    page.locator('button[data-sound="true"]').tap()
    enabled = wait_for_music(page, FOREST)
    screen(page, 'field')
    assert enabled['on'] and enabled['loops'][-1] == 0.25, enabled
    return {'끄고 필드 터치': during, '같은 필드에서 켜기': enabled}


def parent_lock(page):
    page.locator('summary', has_text='수첩·안내').tap()
    tap(page, 'logout')
    screen(page, 'locked')
    page.wait_for_function('() => audioProbe.activeLoops.size === 0')
    locked = state(page)
    assert not locked['on'] and locked['music'] is None and locked['jingle'] is None, locked
    page.reload()
    screen(page, 'locked')
    tap(page, 'account')
    pin(page)
    before = state(page)
    assert not before['on'] and before['music'] is None and before['effects'] == 0, before
    page.locator(f'{AUTH} [type="submit"]').tap()
    page.locator('[data-play-mode="none"]').tap()
    screen(page, 'title')
    opened = wait_for_music(page)
    assert opened['on'] and opened['effects'] > 0, opened
    return {'로그아웃': locked, '잠긴 수첩에 숫자판 터치': before, '수첩 다시 열기': opened}


def edit_play_limit(page, mode):
    if page.locator('body').get_attribute('data-screen') != 'rest':
        settings(page)
        page.locator('summary', has_text='수첩·안내').tap()
    tap(page, 'logout')
    screen(page, 'locked')
    tap(page, 'account')
    pin(page)
    page.locator(f'{AUTH} [type="submit"]').tap()
    if mode == 'time':
        page.locator('#play-limit-time input').fill('1')
    page.locator(f'[data-play-mode="{mode}"]').tap()
    expect(page.locator('.modal--play-limit')).to_have_count(0)


def play_limit_rest(page):
    edit_play_limit(page, 'time')
    page.evaluate('''() => {
      const limit = GameStorage.state.playLimit;
      GameStorage.addPlayTime(limit.id, GameRules.playTimeLeft(limit) - 200);
    }''')
    screen(page, 'rest')
    page.wait_for_function('() => audioProbe.activeLoops.size === 0')
    before = state(page)
    page.get_by_role('heading', name='조금 쉬고 다시 만나자!').tap()
    resting = state(page)
    assert not resting['on'] and resting['music'] is None and resting['jingle'] is None, resting
    assert resting['effects'] == before['effects'], resting
    edit_play_limit(page, 'none')
    screen(page, 'title')
    return {'쉬는 화면의 일반 터치': resting, '부모와 다시 열기': wait_for_music(page)}


def battle_audio(page):
    # 앱의 Narration과 브라우저의 실제 음악은 그대로 실행한다. 음성 엔진의 시작·끝만 일정한 간격으로 돌려준다.
    page.evaluate('''() => {
      let timer;
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        speaking: false,
        getVoices: () => [],
        cancel() { clearTimeout(timer); this.speaking = false; },
        speak(utterance) {
          this.speaking = true;
          audioProbe.readings.push({ text: utterance.text, lang: utterance.lang });
          utterance.onstart?.();
          timer = setTimeout(() => { this.speaking = false; utterance.onend?.(); }, 700);
        },
      }});
    }''')
    before = state(page)
    tap(page, 'start')
    screen(page, 'regions')
    page.locator('button[data-region="forest"]').tap()
    screen(page, 'field')
    page.evaluate('GameField.setGrassEncounters(false)')
    page.locator('[data-field-ball][data-gold="false"]:visible').first.tap(timeout=12000)
    screen(page, 'battle')
    wait_for_music(page, FIGHT)
    silhouette = page.locator('.gb-art-silhouette')
    expect(silhouette).to_be_visible(timeout=16000)
    name = silhouette.evaluate(r'''image => {
      const id = (image.dataset.assetSource || image.src).match(/\/(\d+)\.[a-z]+(?:\?|$)/)[1];
      return POKEMON.find(pokemon => pokemon.id === Number(id)).name;
    }''')
    page.locator('.gb-answer').filter(has=page.get_by_text(name, exact=True)).tap()
    page.locator('[data-method="feed"]').tap(timeout=26000)
    question = page.locator('.gb-popup:not(.is-closing) [data-question-id]')
    expect(question).to_be_visible(timeout=15000)
    page.wait_for_function('() => !speechSynthesis.speaking && audioProbe.gainTargets.at(-1)?.value === 0.224')
    reads = page.evaluate('audioProbe.readings.length')
    tap(page, 'read-question')
    find_ducking = '''reads => audioProbe.gainTargets.find(target => target.read > reads && target.speaking &&
                                            target.music === '34-fight.mp3' && target.value === 0.112)'''
    try:
        ducked = page.wait_for_function(find_ducking, arg=reads, timeout=5500).json_value()
    except PlaywrightTimeoutError as error:
        observed = page.evaluate('''() => ({ phase: document.querySelector('.go-battle')?.dataset.phase,
          music: Sfx.playing.music, readings: audioProbe.readings, gain: audioProbe.gainTargets })''')
        raise AssertionError(f'문제 다시 듣기와 음악 볼륨 · 입력 전 읽기 {reads}건 · {observed}') from error
    during = {**ducked, 'reading': page.evaluate('i => audioProbe.readings[i - 1]', ducked['read'])}
    assert during['reading']['lang'] == 'ko-KR' and '번' in during['reading']['text'], during
    page.wait_for_function('''time => !speechSynthesis.speaking && audioProbe.gainTargets.at(-1)?.value === 0.224 &&
                           audioProbe.context.currentTime > time + 0.1''', arg=during['time'])
    restored = page.evaluate('audioProbe.gainTargets.at(-1).value')

    for step in range(2):
        question_id = question.get_attribute('data-question-id')
        answer = page.evaluate('id => String(QUESTIONS.find(question => question.id === id).answer)', question_id)
        page.locator('.gb-popup:not(.is-closing) .gb-answer').filter(has=page.get_by_text(answer, exact=True)).tap()
        if step == 0:
            expect(question).not_to_have_attribute('data-question-id', question_id)
    expect(page.locator('.go-battle')).to_have_attribute('data-phase', 'caught', timeout=18000)
    page.wait_for_function('() => audioProbe.jingles.includes("success3.mp3")')
    caught = state(page)
    assert caught['music'] is None and caught['effects'] > before['effects'], caught
    cries = page.evaluate('audioProbe.cries.map(cry => ({ scheme: new URL(cry.source).protocol, time: cry.time }))')
    assert cries and all(cry['time'] > 0 for cry in cries), cries
    return {'효과음 시작 수': caught['effects'] - before['effects'], '울음소리 진행': cries,
            '배틀에서 문제 다시 읽기': during, '읽기를 마친 뒤 음악 크기': restored,
            '포획 징글': page.evaluate('audioProbe.jingles.at(-1)')}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--retry-only', action='store_true')
    args = parser.parse_args()
    assert urlsplit(args.url).hostname in ('localhost', '127.0.0.1')
    results = {}
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for name, (width, height) in PROFILES.items():
            context = browser.new_context(viewport={'width': width, 'height': height}, is_mobile=True,
                                          service_workers='block', reduced_motion='reduce', has_touch=True)
            context.set_default_timeout(18000)
            context.add_init_script(PROBE)
            page = context.new_page()
            results[name] = {}
            checks = [('첫 접속과 수첩 만들기', lambda page: create_notebook(page, args.url)),
                      ('첫 요청 실패 후 같은 화면의 다음 터치', first_music_failure)]
            if not args.retry_only:
                checks += [('재접속 후 모험 시작', first_adventure), ('키보드 첫 입력', first_keyboard_input),
                           ('첫 터치에서 오디오 시작 지연', deferred_first_touch), ('필드 복귀 후 터치', forest_after_return),
                           ('필드 소리 끄기와 켜기', sound_toggle), ('부모 잠금과 수첩 열기', parent_lock),
                           ('놀이 한도로 쉬기와 다시 열기', play_limit_rest)]
                if name == '아이폰':
                    checks.append(('배틀 효과음·울음소리·문제 읽기·음악 크기·포획 징글', battle_audio))
            for label, check in checks:
                results[name][label] = check(page)
                print(f'통과 · {name} {width}×{height} · {label}', flush=True)
            context.close()
        browser.close()
    if args.output:
        args.output.write_text(json.dumps(results, indent=2, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main()
