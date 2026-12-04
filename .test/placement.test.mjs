import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 시작 진단(1.11.0, lat.md/placement-1.11.0-2026-12-04.md): 과목마다 계단식 규칙(core.js)과 진단 문제 고르기(questions.js placement).
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
const { QuestionBank } = scope.window;
const R = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), context);
  return context.window.GameRules;
})();

// answers: 차례대로 맞힘(true)·틀림(false). 진단이 낸 나이 차례와 추천 나이.
function run(subject, start, answers) {
  const history = [];
  for (const right of answers) {
    const age = R.placementNext(subject, start, history);
    if (age === null) break;
    history.push({ age, right });
  }
  return { asked: history.map(item => item.age), done: R.placementNext(subject, start, history) === null, result: R.placementResult(history) };
}

test('계단식: 맞히면 한 살 위·틀리면 한 살 아래, 방향이 바뀌면 끝, 최대 3문제, 추천은 맞힌 것 중 가장 높은 나이', () => {
  const cases = [
    [6, [true, false], [6, 7], 6],
    [6, [true, true, false], [6, 7, 8], 7],
    [6, [true, true, true], [6, 7, 8], 8],
    [6, [false, true], [6, 5], 5],
    [7, [false, false, false], [7, 6, 5], 5],
    [8, [false, false, true], [8, 7, 6], 6],
    [8, [true], [8], 8], // 표 끝에서 맞힘
    [5, [false], [5], 5], // 표 끝에서 틀림
    [5, [true, true, true], [5, 6, 7], 7],
  ];
  for (const [start, answers, asked, result] of cases) {
    const outcome = run('math', start, answers);
    assert.deepEqual(outcome.asked, asked, `${start} ${answers}`);
    assert.equal(outcome.done, true, `${start} ${answers} 끝`);
    assert.equal(outcome.result, result, `${start} ${answers} 추천`);
  }
});

test('창의력은 5·6세 문제가 같아 한 칸: 출발 나이가 그 칸이면 그 나이, 위에서 내려오면 6세', () => {
  assert.equal(JSON.stringify(R.placementSteps('creative')), '[[5,6],[7],[8]]');
  assert.equal(JSON.stringify(R.placementSteps('math')), '[[5],[6],[7],[8]]');
  assert.deepEqual(run('creative', 5, [true, false]), { asked: [5, 7], done: true, result: 5 });
  assert.deepEqual(run('creative', 6, [false]), { asked: [6], done: true, result: 6 }, '5·6세 칸 아래는 없다');
  assert.deepEqual(run('creative', 7, [false, true]), { asked: [7, 6], done: true, result: 6 });
  assert.equal(R.placementBelow('creative', 7), 6);
  assert.equal(R.placementBelow('creative', 6), null);
  assert.equal(R.placementBelow('english', 6), 5);
});

const plan = age => R.learning(R.ageSettings(age));

test('진단 문제: 모든 과목×나이 칸에서 3틀 이상, 따라 쓰기 없음, 한 칸 아래 나이에서도 나오는 문제는 안 냄', () => {
  // 한 칸 아래 범위 문제 id 모음: pick 을 여러 번 돌려 모은다(fits 는 내보내지 않는다).
  const poolIds = (area, age) => {
    const ids = new Set();
    for (let turn = 0; turn < 1500; turn++) for (const question of QuestionBank.pick({ area, difficulty: plan(age).difficulty, levels: plan(age).levels, count: 4 })) ids.add(question.id);
    return ids;
  };
  for (const subject of R.SUBJECTS) {
    for (const step of R.placementSteps(subject)) {
      const age = step[step.length - 1];
      const below = R.placementBelow(subject, age);
      const lower = below === null ? new Set() : poolIds(subject, below);
      const patterns = new Set();
      const used = [];
      for (let turn = 0; turn < 60; turn++) {
        const question = QuestionBank.placement({ area: subject, plan: plan(age), below: below === null ? null : plan(below), used });
        assert.ok(question, `${subject} ${age}세 문제 있음`);
        assert.equal(question.area, subject);
        assert.equal(question.trace, undefined, '따라 쓰기 없음');
        assert.ok(question.options.includes(question.answer), '보기에 정답');
        assert.equal(lower.has(question.id), false, `${subject} ${age}세: 한 칸 아래(${below}세)에서도 나오는 문제 ${question.id}`);
        patterns.add(QuestionBank.patternKey(question));
      }
      assert.ok(patterns.size >= 3, `${subject} ${age}세 틀 ${patterns.size}개`);
    }
  }
});

test('진단 문제: 이 진단에서 낸 틀은 피한다', () => {
  const used = [];
  for (let turn = 0; turn < 3; turn++) {
    const question = QuestionBank.placement({ area: 'math', plan: plan(7), below: plan(6), used });
    const key = QuestionBank.patternKey(question);
    assert.equal(used.includes(key), false, '같은 틀을 다시 내지 않음');
    used.push(key);
  }
});
