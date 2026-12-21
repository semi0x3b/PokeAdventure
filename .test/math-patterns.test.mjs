import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 1.7.0 패턴(문제 틀) 단위 출제와 수학 보강(lat.md/math-patterns-1.7.0-2026-12-01.md).
// 새 수학 문제의 정답은 문제 글·그림 값에서 여기서 따로 다시 계산한다.
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
scope.window.PokemonAssets = { image: id => `pokemon/${id}.png` };
vm.runInContext(fs.readFileSync(new URL('js/learning-art.js', root), 'utf8'), scope);
const { QUESTIONS, QuestionBank, LearningArt } = scope.window;
const R = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), context);
  return context.window.GameRules;
})();
const math = QUESTIONS.filter(question => question.area === 'math');
const ofPattern = name => math.filter(question => question.pattern === name);

test('모든 문제에 패턴이 있고, 과목별 패턴 수는 정한 대로다', () => {
  assert.deepEqual([...QUESTIONS.filter(question => typeof question.pattern !== 'string' || !question.pattern).map(question => question.id)], []);
  const counts = Object.fromEntries(QuestionBank.areas.map(area => [area, new Set(QUESTIONS.filter(question => question.area === area).map(question => question.pattern)).size]));
  assert.deepEqual(counts, { math: 60, korean: 56, english: 23, creative: 24 });
});

// 나이 칩(GameRules.AGE_LEVELS) 그대로 고른 설정에서 나올 수 있는 패턴 수.
const patternsFor = (row, area) => {
  const { levels, difficulty, mathStep } = R.learning(row);
  const seen = new Set();
  // pick 의 거르기(fits)를 그대로 타도록 많이 뽑아 모은다.
  let seed = 7;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let recentPatterns = [];
  for (let battle = 0; battle < 400; battle++) {
    const picked = QuestionBank.pick({ area, difficulty, levels, mathStep, count: 4, recentPatterns, random });
    for (const question of picked) seen.add(question.pattern);
    recentPatterns = [...recentPatterns.filter(key => !picked.some(question => QuestionBank.patternKey(question) === key)), ...picked.map(QuestionBank.patternKey)];
  }
  return seen.size;
};

// 2026-12-13: 측정·규칙 8패턴 더함(5세 +3, 6세 +7, 7·8세 +8), 몇 시·30분 시계 4패턴은 6세부터, 세 수 계산 3패턴은 8세부터(6·7세 −3).
// 1.19.0: 수학은 단계로 낸다(lat.md/math-steps-2026-12-21.md).
// 앞이 빈칸인 식 두 틀(□ + 7 = 15·□ − 6 = 7)은 7세부터(lat.md/blank-slots-2026-12-21.md).
test('단계별 수학 패턴 수: 5세 22·26·32 · 6세 42·42 · 7세 48 · 8세 54', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(step => patternsFor(R.mathStepSettings(step), 'math')), [22, 26, 32, 42, 42, 48, 54]);
});

test('한 바퀴: 나올 수 있는 패턴을 다 내기 전에는 같은 패턴을 다시 내지 않는다(나이·과목마다)', () => {
  for (const row of R.AGE_LEVELS) {
    const levels = { math: row.mathMax, korean: row.koreanLevel, english: row.englishLevel };
    for (const area of QuestionBank.areas) {
      let seed = 11 + row.age;
      const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      let recentPatterns = [];
      const shown = [], battleOf = [];
      let repeatedInBattle = false;
      for (let battle = 0; battle < 150; battle++) {
        const picked = QuestionBank.pick({ area, difficulty: row.difficulty, levels, count: battle % 5 ? 2 : 4, exclude: [], recentPatterns, random });
        // 한 판 안에서는 패턴이 겹치지 않는다(나올 패턴이 판 문제 수보다 적을 때만 예외).
        const keys = picked.map(QuestionBank.patternKey);
        // 나올 패턴이 판 문제 수보다 적을 때만 한 판 안에서 겹친다.
        if (new Set(keys).size < keys.length) repeatedInBattle = true;
        shown.push(...keys);
        battleOf.push(...keys.map(() => battle));
        recentPatterns = [...recentPatterns.filter(key => !keys.includes(key)), ...keys];
      }
      // 같은 패턴이 다시 나왔다면, 그 사이에 같은 묶음(셈·그 밖)의 다른 패턴이 모두 한 번씩 나왔어야 한다.
      const all = [...new Set(shown)];
      const kindOf = key => QUESTIONS.find(question => QuestionBank.patternKey(question) === key).kind;
      const base = key => kindOf(key) === undefined || ['add', 'subtract', 'multiply'].includes(kindOf(key));
      const mixedGroups = all.some(base) && all.some(key => !base(key));
      const groupOf = key => all.filter(other => !mixedGroups || base(other) === base(key));
      if (repeatedInBattle) assert.ok(all.length < 4, `${row.age}세 ${area}: 패턴이 ${all.length}개인데 한 판 안에서 겹침`);
      const last = new Map();
      shown.forEach((key, index) => {
        if (last.has(key) && battleOf[last.get(key)] !== battleOf[index]) {
          const between = new Set(shown.slice(last.get(key) + 1, index));
          const missing = groupOf(key).filter(other => other !== key && !between.has(other));
          assert.deepEqual(missing, [], `${row.age}세 ${area}: ${key} 가 한 바퀴 전에 다시 나옴`);
        }
        last.set(key, index);
      });
    }
  }
});

test('패턴 안에서는 최근에 낸 문제(숫자 조합)를 피하고, 다 봤으면 가장 오래전 문제', () => {
  // random 0: 셈 묶음을 고르고, 안 낸 패턴은 곱셈구구(times) 하나뿐이게 기록을 채운다.
  const base = [...new Set(math.filter(question => ['add', 'subtract', 'multiply'].includes(question.kind)).map(QuestionBank.patternKey))];
  const recentPatterns = base.filter(key => key !== 'math:times');
  const pool = ofPattern('times');
  const pickOne = exclude => QuestionBank.pick({ area: 'math', difficulty: 3, levels: { math: 100 }, count: 1, exclude, recentPatterns, random: () => 0 })[0];
  assert.equal(pickOne(pool.slice(0, -1).map(question => question.id)).id, pool.at(-1).id, '안 본 조합');
  assert.equal(pickOne(pool.map(question => question.id).reverse()).id, pool.at(-1).id, '다 봤으면 가장 오래전');
});

// ── 새 수학 문제 정답 다시 계산 ──
const NATIVE = { 하나: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스물: 20, 서른: 30, 마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90 };
const SINO = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
function readWord(word) {
  if (word === '백') return 100;
  for (const [tens, value] of Object.entries(NATIVE).filter(([, value]) => value >= 10)) {
    if (word.startsWith(tens)) return value + (word === tens ? 0 : NATIVE[word.slice(tens.length)]);
  }
  if (NATIVE[word]) return NATIVE[word];
  const [before, after] = word.split('십');
  if (after === undefined) return SINO[word];
  return (before ? SINO[before] : 1) * 10 + (after ? SINO[after] : 0);
}

test('수 읽기: 말 → 숫자, 숫자 → 고유어', () => {
  assert.equal(ofPattern('word-to-number').length, 189);
  for (const question of ofPattern('word-to-number')) {
    const word = question.prompt.replace(/[은는] 몇일까요\?$/, '');
    assert.equal(readWord(word), Number(question.answer), question.prompt);
    assert.equal(question.silentOptions, true, '한자어는 보기를 읽으면 답이 들린다');
  }
  assert.equal(ofPattern('number-to-word').length, 99);
  for (const question of ofPattern('number-to-word')) {
    const number = Number(question.prompt.match(/^\d+/)[0]);
    assert.equal(readWord(question.answer), number, question.prompt);
    assert.ok(question.options.every(option => !option.includes('십')), '보기는 고유어만');
    assert.equal(new Set(question.options.map(readWord)).size, 4);
  }
});

const calculate = expression => {
  const tokens = expression.split(' ');
  let value = Number(tokens[0]);
  for (let index = 1; index < tokens.length; index += 2) {
    const number = Number(tokens[index + 1]);
    value = tokens[index] === '+' ? value + number : tokens[index] === '−' ? value - number : value * number;
  }
  return value;
};

test('셈(0 있는 셈·세 수·두 자리 받아올림·곱셈구구)은 식을 계산한 값이 정답이다', () => {
  for (const question of math.filter(item => /^[\d+−× ]+ = 얼마일까요\?$/.test(item.prompt))) {
    assert.equal(calculate(question.prompt.replace(' = 얼마일까요?', '')), Number(question.answer), question.prompt);
  }
  assert.ok(ofPattern('add').some(question => question.prompt === '0 + 4 = 얼마일까요?'));
  assert.ok(ofPattern('subtract').some(question => question.prompt === '6 − 6 = 얼마일까요?' && question.answer === '0'));
  for (const name of ['three-add', 'three-subtract', 'three-mixed']) assert.ok(ofPattern(name).length >= 30, name);
  assert.equal(ofPattern('times').length, 36);
});

test('빈칸 넷(앞·뒤, 더하기·빼기)은 □ 에 답을 넣으면 식이 맞는다', () => {
  for (const name of ['add-blank', 'subtract-blank', 'blank-add', 'blank-subtract']) {
    const list = ofPattern(name);
    assert.ok(list.length >= 90, name);
    for (const question of list) {
      const [left, right] = question.prompt.replace('□', question.answer).split(' = ');
      assert.equal(calculate(left), Number(right), question.prompt);
    }
  }
});

test('반복 덧셈 → 곱셈: 더한 횟수가 답이고 더한 수는 모두 같다', () => {
  assert.equal(ofPattern('repeat-times').length, 16);
  for (const question of ofPattern('repeat-times')) {
    const [sum, product] = question.prompt.split(' = ');
    const terms = sum.split(' + ').map(Number);
    assert.equal(terms.length, Number(question.answer), question.prompt);
    assert.ok(terms.every(term => term === Number(product.split(' × ')[0])));
  }
});

test('세로셈은 그림 값(vertical:38+47)을 계산한 값이 답이고, 받아올림·받아내림이 있다', () => {
  for (const name of ['vertical-add', 'vertical-subtract']) {
    assert.ok(ofPattern(name).length >= 80, name);
    for (const question of ofPattern(name)) {
      const [, top, sign, bottom] = /^vertical:(\d{2})([+-])(\d{2})$/.exec(question.visual);
      const answer = sign === '+' ? Number(top) + Number(bottom) : Number(top) - Number(bottom);
      assert.equal(Number(question.answer), answer, question.visual);
      if (sign === '+') assert.ok(Number(top[1]) + Number(bottom[1]) >= 10, question.visual);
      else assert.ok(Number(top[1]) < Number(bottom[1]), question.visual);
      // 글자로 그린다(그림 파일 아님): 화면 글씨체 그대로.
      const html = LearningArt.html(question.visual);
      assert.match(html, /learning-vertical/);
      assert.ok(html.includes(`<b>${top[0]}</b><b>${top[1]}</b>`) && html.includes(`<b>${bottom[0]}</b><b>${bottom[1]}</b>`));
    }
  }
});

test('가장 큰·작은 수, 짝수·홀수는 보기에서 다시 고른 값이 정답이다', () => {
  for (const question of ofPattern('largest')) assert.equal(Number(question.answer), Math.max(...question.options.map(Number)));
  for (const question of ofPattern('smallest')) assert.equal(Number(question.answer), Math.min(...question.options.map(Number)));
  for (const [name, remainder] of [['even', 0], ['odd', 1]]) {
    assert.ok(ofPattern(name).length >= 40, name);
    for (const question of ofPattern(name)) {
      const matching = [...question.options].filter(option => Number(option) % 2 === remainder);
      assert.deepEqual(matching, [question.answer], question.options.join(','));
    }
  }
  // 두 자리는 자리를 바꾼 수가 함께 있다(47·74).
  const twoDigit = ofPattern('largest').filter(question => question.level === 100);
  const swapped = option => option.length === 2 ? option[1] + option[0] : null;
  assert.ok(twoDigit.length > 0 && twoDigit.every(question => question.options.some(option => question.options.includes(swapped(option)))));
});

test('초2 내용(난이도 3)은 수 범위 100 + 도전+ 에서만, 100까지는 21~50 도 섞인다', () => {
  const secondGrade = math.filter(question => question.difficulty === 3);
  const threeNumbers = ['three-add', 'three-mixed', 'three-subtract'];
  assert.deepEqual([...new Set(secondGrade.map(question => question.pattern))].sort(), ['add', 'repeat-times', 'subtract', 'times', 'vertical-add', 'vertical-subtract', ...threeNumbers].sort());
  // 세 수 계산(8세부터, 2026-12-13 세미 님)만 20·50까지 문제이고, 도전+ 에서는 수 범위 이상이면 나온다.
  assert.ok(secondGrade.every(question => question.level === 100 || threeNumbers.includes(question.pattern)));
  const served = new Set();
  for (let battle = 0; battle < 200; battle++) {
    for (const question of QuestionBank.pick({ area: 'math', difficulty: 3, levels: { math: 100 }, count: 4 })) if (threeNumbers.includes(question.pattern)) served.add(question.level);
    for (const question of QuestionBank.pick({ area: 'math', difficulty: 2, levels: { math: 20 }, count: 4 })) assert.ok(!threeNumbers.includes(question.pattern), '7세에는 세 수 계산 없음');
  }
  assert.deepEqual([...served].sort((a, b) => a - b), [20, 50, 100]);
  let seed = 5;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const seenLevels = new Set();
  let secondGradeServed = 0;
  for (let battle = 0; battle < 300; battle++) {
    for (const question of QuestionBank.pick({ area: 'math', difficulty: 2, levels: { math: 100 }, count: 4, random })) assert.notEqual(question.difficulty, 3, '도전에서는 초2 없음');
    for (const question of QuestionBank.pick({ area: 'math', difficulty: 3, levels: { math: 100 }, count: 4, random })) {
      seenLevels.add(question.level);
      if (question.difficulty === 3) secondGradeServed++;
    }
  }
  assert.ok(seenLevels.has(50) && seenLevels.has(100));
  assert.ok(secondGradeServed > 0);
});
