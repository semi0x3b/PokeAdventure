import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { validState } from '../lib/save-rules.mjs';
import { play, shares } from './math-steps/ratio.mjs';

// 수학 단계(1.19.0, lat.md/math-steps-2026-12-21.md): 10까지 → 가르기·모으기 → 10 만들기 → 20까지 → 30까지 → 50까지 → 100까지.
const root = new URL('..', import.meta.url);
function load(read) {
  const context = vm.createContext({ window: {} });
  for (const file of ['js/data/learn-pictures.js', 'js/data/words.js', 'js/data/questions.js', 'js/core.js']) vm.runInContext(read(file), context);
  return context.window;
}
const { QUESTIONS, QuestionBank, GameRules: R } = load(file => fs.readFileSync(new URL(file, root), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
const math = QUESTIONS.filter(question => question.area === 'math');
const NEW_PATTERNS = ['join', 'split-pick', 'ten-pair'];
const pair = text => text.match(/\d+/g).map(Number);
const at = step => plain(R.mathStepSettings(step));

// 6세 이하 빈칸 셈에 더한 이야기·힌트 줄과 21~30 의 그림 값은 .test/math-picture-hints.test.mjs 가 본다.
// 아이에게 어렵거나 어색하다고 해 일부러 바꾼 문제 글(2026-12-25). 이것 말고는 그대로여야 한다.
const reworded = text => text
  .replace(/바로 뒤의 수는/g, '보다 하나 큰 수는').replace(/바로 앞의 수는/g, '보다 하나 작은 수는').replace(/(\d) 보다 하나/g, '$1보다 하나')
  .replace(/([은는]) 어떻게 읽을까요/g, '$1 다르게 어떻게 읽을까요')
  // 「모음을 이 모음으로」→ 화면은 「모음을 ‘ㅣ’로」, 읽는 말은 「모음을 이로」.
  .replace(/("prompt":"[^"]*모음을 )([아오우이]) 모음으로/g, (_, head, name) => `${head}‘${{ 아: 'ㅏ', 오: 'ㅗ', 우: 'ㅜ', 이: 'ㅣ' }[name]}’로`)
  .replace(/(모음을 [아오우이]) 모음으로/g, '$1로');

test('1.18.1 까지의 문제는 번호·보기·답·그림이 바뀌지 않고, 글은 일부러 바꾼 것만 다르다', t => {
  let old;
  try { old = load(file => execFileSync('git', ['show', `29b5e22:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })).QUESTIONS; } catch { return t.skip('git 기록 없음'); }
  const now = new Map(QUESTIONS.map(question => [question.id, question]));
  for (const question of old) {
    const { step, story, ...rest } = now.get(question.id);
    const before = { ...question };
    if (story) { delete rest.sumHint; delete before.sumHint; }
    assert.equal(JSON.stringify(rest), reworded(JSON.stringify(before)), question.id);
  }
  const known = new Set(old.map(question => question.id));
  const added = QUESTIONS.filter(question => !known.has(question.id));
  assert.equal(added.length, 309, '모으기 45 · 가르기 고르기 35 · 10 짝 9 · 빈칸 셈 220');
  assert.ok(added.every(question => question.area === 'math'));
});

test('새 문제의 답은 문제 글과 그림에서 다시 계산해도 맞고, 나머지 보기는 모두 틀리다', () => {
  assert.deepEqual(NEW_PATTERNS.map(name => math.filter(question => question.pattern === name).length), [45, 35, 9]);
  for (const question of math.filter(item => NEW_PATTERNS.includes(item.pattern))) {
    const { prompt, answer, options, counting, pattern } = question;
    if (pattern === 'join') {
      const [left, right] = pair(prompt);
      assert.deepEqual([counting.left, counting.right], [left, right], '그림 두 무더기 = 문제 글');
      assert.equal(Number(answer), left + right, prompt);
      assert.ok(options.every(option => Number(option) >= 1 && Number(option) <= 10), prompt);
    } else {
      const total = pattern === 'ten-pair' ? 10 : pair(prompt)[0];
      assert.equal(counting.left + counting.right, total);
      const fitting = options.filter(option => pair(option)[0] + pair(option)[1] === total);
      assert.deepEqual([...fitting], [answer], `${prompt} ${options}`);
      assert.ok(options.every(option => pair(option).every(value => value >= 1 && value <= 9)), `${options}`);
    }
    assert.equal(new Set(options).size, 4);
    // 답 숫자가 문제 글에 보이지 않는다.
    assert.equal(prompt.includes(answer), false, prompt);
  }
  // 21~50 빈칸 셈(받아올림·받아내림 없음).
  const blanks = math.filter(question => ['add-blank', 'subtract-blank', 'blank-add', 'blank-subtract'].includes(question.pattern) && [5, 6].includes(question.step));
  assert.deepEqual([5, 6].map(step => blanks.filter(question => question.step === step).length), [94, 258]);
  for (const { prompt, answer, options, level } of blanks) {
    if (level === 20) continue; // 7세로 옮긴 11~20 의 앞 빈칸과 30까지로 옮긴 빼기 빈칸은 받아올림·받아내림이 있다.
    const [, first, sign, second, result] = prompt.replace('□', answer).match(/^(\d+) ([+−]) (\d+) = (\d+)$/).map((value, index) => index === 0 || index === 2 ? value : Number(value));
    assert.equal(sign === '+' ? first + second : first - second, result, prompt);
    assert.ok(sign === '+' ? first % 10 + second % 10 < 10 : first % 10 >= second % 10, `받아올림 없음: ${prompt}`);
    assert.equal(options.filter(option => option === answer).length, 1);
  }
});

test('단계마다 새로 나오는 문제 수와 수의 크기가 정한 대로다', () => {
  const steps = [1, 2, 3, 4, 5, 6, 7].map(step => math.filter(question => question.step === step));
  assert.deepEqual(steps.map(list => [list.length, new Set(list.map(question => question.pattern)).size]), [[136, 9], [155, 4], [242, 6], [595, 18], [384, 16], [926, 20], [3821, 29]]);
  const limits = [10, 10, 10, 20, 30, 50, 100];
  steps.forEach((list, index) => {
    for (const question of list) {
      const numbers = [...pair(question.prompt.replace('□', question.answer) + ' 0'), ...(/^\d+$/.test(question.answer) ? [Number(question.answer)] : []), question.counting?.left || 0, question.counting?.right || 0];
      assert.ok(Math.max(...numbers) <= limits[index], `${index + 1}단계 ${question.id} ${question.prompt}`);
      // 식은 10 만들기부터(세미 님 2026-12-21), 21 넘는 짝홀과 21~50 의 받아올림은 100까지에서만.
      if (index < 2) assert.equal(/[+−×=]/.test(question.prompt), false, question.prompt);
      if (question.kind === 'parity' && question.level > 20) assert.equal(question.step, 7);
    }
  });
  assert.ok(math.filter(question => question.level !== undefined).every(question => question.step), '수 범위가 있는 문제는 모두 단계가 있다');
  assert.ok(math.filter(question => question.level === undefined).every(question => question.step === undefined));
});

// 게임과 같은 길로 판을 이어서 뽑아 센다(전체 표는 .test/math-steps/ratio.mjs).
for (let step = 1; step <= 7; step++) {
  test(`${step}단계 출제: 지금 단계와 앞 두 단계만, 지금 단계가 절반쯤 이상, 한 판에 같은 틀 없음`, () => {
    const result = shares(play(step, 400), step);
    result.byStep.forEach((share, index) => { if (index + 1 > step || index + 1 < step - 2) assert.equal(share, 0, `${index + 1}단계 문제`); });
    assert.ok(result.byStep[step - 1] > .44 && result.byStep[step - 1] < .7, `지금 단계 ${result.byStep[step - 1]}`);
    if (step >= 4) assert.ok(Math.abs(result.calculation - .5) < .06, `셈 절반 ${result.calculation}`);
    if (step >= 4) assert.ok(Math.abs(result.nowInCalculation - .75) < .06, `같은 틀이면 넷 중 셋은 지금 단계 ${result.nowInCalculation}`);
    assert.equal(result.repeated, 0);
  });
}
test('6세에도 5세 문제가 나온다(세미 님 「6세여도 5세 문제도 나오지?」): 20까지에는 가르기·모으기와 10 만들기, 30까지에는 10 만들기', () => {
  const four = shares(play(4, 400), 4), five = shares(play(5, 400), 5);
  assert.ok(four.byStep[1] > .01 && four.byStep[2] > .05, JSON.stringify(four.byStep));
  assert.ok(five.byStep[2] > .02, JSON.stringify(five.byStep));
  assert.ok(five.byStep[3] > .1, '30까지에 20까지도');
});

test('지금 쓰는 수첩: 5세는 10까지부터, 6세는 옮긴 빈칸 셈만 빠지고 7·8세는 보던 문제가 하나도 빠지지 않는다. 나이 표 사이 값인 옛 기록은 단계 없이 그대로', () => {
  for (const [age, step] of [[5, 1], [6, 4], [7, 6], [8, 7]]) {
    const { mathStep, ...stored } = plain(R.ageSettings(age)); // 1.18.2 까지의 수첩에는 단계가 없다.
    assert.equal(mathStep, step);
    assert.equal(R.mathStep(stored), step, `${age}세`);
    const oldRow = R.AGE_LEVELS.find(row => row.age === age);
    assert.equal(R.mathStep(oldRow), step, `옛 나이 칩 ${age}세 줄`);
    if (age === 5) continue;
    const pool = (settings, withStep) => {
      const plan = R.learning(settings);
      return new Set(QuestionBank.pick({ area: 'math', ...plan, mathStep: withStep ? plan.mathStep : null, count: 9999 }).map(question => question.id));
    };
    if (age === 8) continue; // 5천 문제를 한 번에 뽑으면 오래 걸려 아래에서 범위로 본다.
    const now = pool(stored, true);
    // 앞이 빈칸인 식은 7세로, 11~20 의 빼기 빈칸은 6세 다음 단계(30까지)로 옮겼다(2026-12-21 세미 님).
    const moved = question => ['blank-add', 'blank-subtract'].includes(question.pattern) || question.pattern === 'subtract-blank' && question.level === 20;
    const lost = [...pool(stored, false)].filter(id => !now.has(id) && !(age === 6 && moved(math.find(question => question.id === id))));
    assert.deepEqual(lost, [], `${age}세에서 빠진 문제`);
  }
  // 8세가 보던 것: 수 범위 21~100 전부와 도전+ 전부 → 5·6·7단계.
  assert.ok(math.filter(question => [50, 100].includes(question.level) || question.level && question.difficulty === 3).every(question => question.step >= 5));
  const between = { mathMax: 50, koreanLevel: 6, englishLevel: 4, difficulty: 3 };
  assert.equal(R.mathStep(between), null);
  assert.equal(R.learning(between).mathStep, null);
  assert.equal(R.mathStep({}), 1, '새 수첩');
});

test('빈칸 셈의 차례: 5세 뒤 빈칸(더하기·빼기 10까지) → 6세 더하기 20까지 → 더하기·빼기 30까지 → 7세 앞 빈칸', () => {
  const stepsOf = (pattern, level) => [...new Set(math.filter(question => question.pattern === pattern && level(question.level)).map(question => question.step))].sort();
  assert.deepEqual(stepsOf('subtract-blank', level => level <= 10), [3], '10까지의 빼기 빈칸은 5세에 그대로');
  assert.deepEqual(stepsOf('add-blank', level => level <= 10), [3]);
  assert.deepEqual(stepsOf('add-blank', level => level === 20), [4]);
  assert.deepEqual(stepsOf('subtract-blank', level => level === 20), [5]);
  assert.deepEqual([...new Set(math.filter(question => ['blank-add', 'blank-subtract'].includes(question.pattern)).map(question => question.step))].sort(), [6, 7]);
  const shown = [1, 2, 3, 4, 5].flatMap(step => play(step, 200).flat());
  assert.ok(shown.some(question => question.pattern === 'subtract-blank' && question.step === 5));
  assert.equal(shown.some(question => /^□/.test(question.prompt)), false, '6세 이하에 앞 빈칸이 나오지 않는다');
});

test('자동 조절은 한 단계씩, 끝에서는 null, 나이 칩은 그 나이 첫 단계(이미 그 나이면 그대로)', () => {
  const walk = [];
  for (let settings = plain(R.ageSettings(5)); settings; settings = R.stepSubject(settings, 'math', 1) && { ...settings, ...plain(R.stepSubject(settings, 'math', 1)) }) walk.push([settings.mathAge, settings.mathStep]);
  assert.deepEqual(walk, [[5, 1], [5, 2], [5, 3], [6, 4], [6, 5], [7, 6], [8, 7]]);
  assert.equal(R.stepSubject(R.ageSettings(5), 'math', -1), null);
  assert.deepEqual(plain(R.stepSubject({ ...R.ageSettings(6) }, 'math', -1)), at(3));
  assert.deepEqual(plain(R.stepSubject({ ...R.ageSettings(6) }, 'korean', 1)), { koreanAge: 7 }, '다른 과목은 전처럼 한 살');
  assert.equal(R.ageSettings(5, { ...R.ageSettings(5), ...at(3) }).mathStep, 3, '이미 5세면 단계 유지');
  assert.equal(R.ageSettings(6, { ...R.ageSettings(5), ...at(3) }).mathStep, 4);
  assert.equal(R.ageSettings(5, { ...R.ageSettings(6), ...at(5) }).mathStep, 1);
  // 1.18.2 까지의 앱이 나이만 바꾸면 단계가 어긋난다. 그 나이의 첫 단계로 본다.
  assert.equal(R.mathStep({ ...R.ageSettings(7), mathStep: 2 }), 6);
  assert.equal(R.mathStep({ ...R.ageSettings(5), mathStep: 99 }), 1);
  // 나이 표 사이 값인 옛 기록: 화면 나이에서 한 단계. 5세는 10까지의 셈까지 다 보던 기록이라 + 가 문제를 쉽게 만들지 않는다.
  const oldFive = { mathMax: 10, koreanLevel: 6, englishLevel: 1, difficulty: 1 };
  assert.equal(R.mathStep(oldFive), null);
  assert.deepEqual([-1, 1].map(step => R.stepSubject(oldFive, 'math', step).mathStep), [2, 4]);
  for (let step = 1; step <= 7; step++) assert.equal(validState({ caught: [], settings: { sound: true, area: 'mixed', ...at(step) } }).settings.mathStep, step);
});

test('설정의 수학 − + 는 한 살씩: + 는 다음 나이의 첫 단계, − 는 앞 나이의 마지막 단계, 5세의 − 와 8세의 + 는 없다', () => {
  const press = (step, direction) => { const patch = R.stepAge({ ...R.ageSettings(R.MATH_STEPS[step - 1].age), ...at(step) }, 'math', direction); return patch && [patch.mathAge, patch.mathStep]; };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(step => press(step, 1)), [[6, 4], [6, 4], [6, 4], [7, 6], [7, 6], [8, 7], null]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(step => press(step, -1)), [null, null, null, [5, 3], [5, 3], [6, 5], [7, 6]]);
  for (const subject of ['korean', 'english', 'creative']) assert.deepEqual(plain(R.stepAge(R.ageSettings(6), subject, 1)), { [R.AGE_KEYS[subject]]: 7 });
  // 과목 나이를 저장한 적 없는 옛 수첩: 보이는 나이에서 한 살. 네 과목 값이 나이 표 한 줄이면 네 과목을 함께 적는다.
  const { mathMax, koreanLevel, englishLevel, difficulty } = R.AGE_LEVELS.find(row => row.age === 6);
  assert.deepEqual(plain(R.stepAge({ mathMax, koreanLevel, englishLevel, difficulty }, 'math', 1)), { mathAge: 7, koreanAge: 6, englishAge: 6, creativeAge: 6, mathStep: 6 });
  assert.deepEqual(plain(R.stepAge({ mathMax: 10, koreanLevel: 6, englishLevel: 1, difficulty: 1 }, 'math', 1)), { mathAge: 6, mathStep: 4 });
});

test('단계 이름은 화면에 쓰지 않는다(2026-12-21 세미 님 「그냥 나이만 남겨」): 자료에도, 화면 코드·스타일에도 없다', () => {
  assert.ok(R.MATH_STEPS.every(step => Object.keys(step).join() === 'age'));
  for (const file of ['js/core.js', 'js/game.js', 'js/tutorial.js', 'js/voice-guide.js', 'css/app.css', 'css/tutorial.css', 'index.html'].filter(file => fs.existsSync(new URL(file, root)))) {
    const shown = fs.readFileSync(new URL(file, root), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    assert.doesNotMatch(shown, /가르기|모으기|10 만들기|\d+까지|subject-step|세에서/, file);
  }
});

const record = (marks, step, results = {}) => [...marks].reduce((all, mark) => R.addResult(all, 'math', mark === 'o', step), results);
test('올리기는 최근 10개 중 9개, 내리기는 6개 틀림. 같은 나이면 조용히, 나이가 바뀌면 카드', () => {
  const quiet = (marks, step) => { const patch = R.quietMathStep(record(marks, step), { ...R.ageSettings(R.MATH_STEPS[step - 1].age), ...at(step) }); return patch && patch.mathStep; };
  const card = (marks, step) => { const suggestion = R.levelSuggestion(record(marks, step), { ...R.ageSettings(R.MATH_STEPS[step - 1].age), ...at(step) }); return suggestion && suggestion.step; };
  assert.equal(quiet('ooooooooo', 1), null, '9개만 풀었으면 아직');
  assert.equal(quiet('xoooooooox', 1), null, '8개 맞음');
  assert.equal(quiet('xooooooooo', 1), 2, '9개 맞음');
  assert.equal(quiet('oooooooooo', 2), 3, '10개 맞음');
  assert.equal(quiet('oooooooooo', 4), 5);
  assert.equal(quiet('xxxxxooooo', 2), null, '5개 틀림은 그대로');
  assert.equal(quiet('xxxxxxoooo', 2), 1);
  assert.equal(quiet('xxxxxxxxxx', 1), null, '첫 단계 아래는 없다');
  // 나이 경계는 카드로: 10 만들기 → 20까지, 30까지 → 50까지, 50까지 → 100까지. 내려갈 때도 같다.
  for (const [marks, step, direction] of [['xooooooooo', 3, 1], ['xooooooooo', 5, 1], ['xooooooooo', 6, 1], ['xxxxxxoooo', 4, -1], ['xxxxxxoooo', 6, -1], ['xxxxxxoooo', 7, -1]]) {
    assert.equal(quiet(marks, step), null, `${step}단계는 조용히 옮기지 않는다`);
    assert.equal(card(marks, step), direction, `${step}단계 카드`);
  }
  assert.equal(card('oooooooooo', 7), null, '마지막 단계 위는 없다');
  // 단계 없는 옛 기록은 전처럼 10개 모두.
  const between = { mathMax: 50, koreanLevel: 6, englishLevel: 4, difficulty: 3 };
  assert.equal(R.levelSuggestion(record('xooooooooo', null), between), null);
  assert.equal(R.levelSuggestion(record('oooooooooo', null), between).step, 1);
  assert.equal(R.quietMathStep(record('oooooooooo', null), between), null);
});

test('단계가 바뀌면(부모의 − +, 다른 기기) 앞 단계 기록으로 다시 옮기지 않고 새로 센다', () => {
  const first = record('ooooooooo', 1);
  const settings = { ...R.ageSettings(5), ...at(2) };
  assert.equal(R.quietMathStep(record('oooooooooo', 1), settings), null, '1단계 기록은 2단계 판단에 쓰지 않는다');
  const moved = R.addResult(first, 'math', true, 2);
  assert.deepEqual(plain(moved), { math: [1], mathStep: 2 });
  assert.equal(R.quietMathStep(record('oooooooo', 2, moved), settings), null, '새로 센 9개');
  assert.equal(R.quietMathStep(record('ooooooooo', 2, moved), settings).mathStep, 3);
  // 1.18.2 가 남긴 기록(단계 표시 없음)도 새로 센다.
  assert.deepEqual(plain(R.addResult({ math: Array(10).fill(0), korean: [1] }, 'math', true, 1)), { math: [1], korean: [1], mathStep: 1 });
});

test('게임 화면: 지금 단계의 새 문제만 세고, 조용히 옮긴 뒤 기록을 비운다', () => {
  const game = fs.readFileSync(new URL('js/game.js', root), 'utf8');
  assert.match(game, /if \(step !== null && question\.step !== step\) return;\n\s+recordResult\('math', firstTry, step\);/);
  assert.match(game, /S\.update\(\{ settings: patch \}, true\);\n\s+clearResults\('math'\);/);
  assert.equal(game.match(/QuestionBank\.pick\(/g).length, game.match(/mathStep: plan\.mathStep/g).length, '문제를 뽑는 곳은 모두 단계를 넘긴다');
});

test('한 틀 안에 단계가 있는 문제와 없는 문제가 섞이지 않는다(섞이면 앞 단계 몫을 고를 때 낼 문제가 없을 수 있다)', () => {
  const kinds = new Map();
  for (const question of math) kinds.set(question.pattern, (kinds.get(question.pattern) || new Set()).add(question.step === undefined));
  assert.deepEqual([...kinds].filter(([, kind]) => kind.size > 1).map(([pattern]) => pattern), []);
});
