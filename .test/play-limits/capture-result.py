"""포획 카드가 음성을 마친 뒤 쉼 화면으로 넘어가는 순서를 WebKit으로 검사한다."""
import argparse
import importlib.util
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


spec = importlib.util.spec_from_file_location(
    'battle_flows', Path(__file__).resolve().parents[1] / 'generation-quiz-counts' / 'browser.py')
flows = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(flows)

SPEECH = '''outcome => {
  window.qaCatch = { started: 0, ended: 0, cancelled: 0 };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => [], pending: false, speaking: false,
    cancel() {
      if (this.speaking && qaCatch.started && !qaCatch.ended) qaCatch.cancelled = performance.now();
      this.speaking = false;
    },
    speak(utterance) {
      utterance.onstart?.();
      const result = document.querySelector('.gb-result-title');
      if (!result || !utterance.text.includes(result.textContent.trim())) {
        queueMicrotask(() => utterance.onend?.());
        return;
      }
      this.speaking = true;
      qaCatch.started = performance.now();
      const end = event => {
        this.speaking = false;
        qaCatch.ended = performance.now();
        utterance[event]?.();
      };
      if (outcome === 'ends') qaCatch.finish = () => end('onend');
      if (outcome === 'error') queueMicrotask(() => end('onerror'));
    }
  } });
  GameStorage.update({ settings: { sound: true } }, true);
}'''


def check_capture(browser, url, outcome):
    target = 10
    time_limit = outcome == 'error'
    limit = ('time', 10) if time_limit else ('catches', 1)
    context, page = flows.sign_in(browser, url, (390, 844), 81267, target, limit=limit)
    try:
        page.emulate_media(reduced_motion='no-preference')
        page.evaluate(SPEECH, outcome)
        flows.encounter(page, target, False)
        flows.answer_shadow(page, target)
        page.locator('[data-method="feed"]').tap()
        first = flows.question(page)
        flows.answer(page, first)
        last = flows.question(page, first['id'])
        if time_limit:
            flows.approach_time_limit(page)
        flows.answer(page, last)
        card = page.locator('.gb-result')
        expect(card).to_be_visible(timeout=20000)
        assert page.evaluate('id => GameStorage.state.caught.includes(id)', target)
        assert page.evaluate('GameRules.playLimitReached(GameStorage.state.playLimit)')
        page.wait_for_function('() => qaCatch.started > 0')

        if outcome == 'ends':
            # 이전 1.6초 유예보다 길게 읽는 동안에는 Space로도 카드를 닫을 수 없다.
            page.keyboard.press('Space')
            page.wait_for_timeout(1800)
            expect(card).to_be_visible(timeout=500)
            expect(card.locator('button:visible')).to_have_count(0)
            page.evaluate('qaCatch.finish()')

        expect(page.locator('body')).to_have_attribute('data-screen', 'rest', timeout=13000)
        timing = page.evaluate('''() => ({ ended: qaCatch.ended > 0,
          cancelled: qaCatch.cancelled ? Math.round(qaCatch.cancelled - qaCatch.started) : 0 })''')
        if outcome == 'stuck':
            assert not timing['ended'] and 11000 < timing['cancelled'] <= 13000, timing
        else:
            assert timing == {'ended': True, 'cancelled': 0}, timing
        print(f'통과 · {outcome}: {timing}', flush=True)
    finally:
        context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--case', choices=['ends', 'error', 'stuck'])
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for outcome in (args.case,) if args.case else ('ends', 'error', 'stuck'):
            check_capture(browser, args.url, outcome)
