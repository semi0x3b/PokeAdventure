"""소리 꺼짐 영어 6세 배틀의 실제 출제를 변경 전후 localhost 에서 WebKit 으로 찍는다(2026-12-13 「5세 알파벳 문제도 섞기」).

출제는 바꾸지 않는다. 최근 패턴 기록에 6세 두 패턴(more·cvc-vowel)을 넣어 두면, 후에는 아직 안 낸 5세 알파벳 패턴이 먼저 나오고
전에는 6세 두 패턴 가운데 가장 오래전 것이 나온다(QuestionBank.pick 의 한 바퀴 규칙 그대로).
사용: python3 browser.py <전 주소> <후 주소> <출력 폴더>
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'generation-quiz-counts'))
from browser import POPUP, QUESTION, answer_shadow, encounter, sign_in  # noqa: E402

TARGET = 10  # 캐터피(1세대 일반 볼: 두 문제)
SIZES = {'390x844': (390, 844), '1024x768': (1024, 768)}

PREPARE = '''() => {
  localStorage.setItem('pokemon-adventure:recent-patterns:' + GameStorage.user.name, JSON.stringify(['english:more', 'english:cvc-vowel']));
  const bank = QuestionBank;
  window.qaPicks = [];
  window.QuestionBank = { ...bank, pick: options => {
    const picked = bank.pick(options);
    const probe = QUESTIONS.find(question => question.area === 'english' && question.listen);
    qaPicks.push({ levels: options.levels, canListen: options.canListen ? options.canListen(probe) : null,
      picked: picked.map(question => ({ id: question.id, pattern: question.pattern, level: question.level, borrowed: Boolean(question.borrowed) })) });
    return picked;
  } };
}'''

MEASURE = '''() => {
  const answers = [...document.querySelectorAll('.go-battle .gb-answer')].map(node => node.getBoundingClientRect());
  const card = document.querySelector('.go-battle .gb-card').getBoundingClientRect();
  const inside = frame => frame.top >= 0 && frame.left >= 0 && frame.bottom <= innerHeight + .5 && frame.right <= innerWidth + .5;
  return {
    heading: document.querySelector('#gb-question').innerText,
    answers: [...document.querySelectorAll('.go-battle .gb-answer .gb-answer-label')].map(node => node.innerText),
    pageScroll: document.scrollingElement.scrollHeight > innerHeight + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
    cardInside: inside(card), answersInside: answers.every(inside),
    answerBox: [Math.round(Math.min(...answers.map(frame => frame.width))), Math.round(Math.min(...answers.map(frame => frame.height)))],
  };
}'''


def capture(browser, url, size, out, tag):
    context, page = sign_in(browser, url, size, 81267, TARGET, age=6)
    try:
        page.evaluate(PREPARE)
        encounter(page, TARGET, False)
        answer_shadow(page, TARGET)
        page.locator('[data-method="attack"]').tap(timeout=16000)
        expect(page.locator(QUESTION)).to_be_visible(timeout=15000)
        expect(page.locator(f'{POPUP} .gb-answer').first).to_be_visible()
        page.evaluate('''() => Promise.all(document.getAnimations()
          .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().iterations))
          .map(animation => animation.finished.catch(() => {})))''')
        page.wait_for_load_state('networkidle')
        page.wait_for_timeout(400)
        page.screenshot(path=str(out / f'{tag}.png'))
        qid = page.locator(QUESTION).get_attribute('data-question-id')
        shown = page.evaluate(MEASURE)
        # 첫 문제를 처음에 맞히고 다음 문제가 뜬 뒤 과목별 자동 조절 기록(GameRules.addResult)을 읽는다.
        answer = page.evaluate('id => QUESTIONS.find(question => question.id === id).answer', qid)
        page.locator(f'{POPUP} .gb-answer').nth(shown['answers'].index(answer)).tap()
        expect(page.locator(QUESTION)).not_to_have_attribute('data-question-id', qid, timeout=15000)
        results = page.evaluate("() => JSON.parse(localStorage.getItem('pokemon-adventure:subject-results:' + GameStorage.user.name) || '{}')")
        return {'id': qid, 'picks': page.evaluate('qaPicks'), **shown, 'subjectResultsAfterFirst': results}
    finally:
        context.close()


def main():
    before, after, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    results = {}
    with sync_playwright() as playwright:
        browser = playwright.webkit.launch()
        for size_name, size in SIZES.items():
            for side, url in (('before', before), ('after', after)):
                tag = f'{side}-{size_name}'
                results[tag] = capture(browser, url, size, out, tag)
                print(tag, json.dumps(results[tag], ensure_ascii=False))
        browser.close()
    (out / 'measure.json').write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()
