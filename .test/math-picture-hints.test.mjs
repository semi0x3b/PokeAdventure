import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { loadPokemonAssets } from './load-pokemon-assets.mjs';

// 6세 이하 덧셈·뺄셈 그림 힌트(lat.md/math-picture-hints-2026-12-13.md).
// 그림 값(question.sum)과 그린 그림을 문제 글의 식에서 여기서 따로 다시 계산해 대조한다.
const root = new URL('..', import.meta.url);
const scope = { window: {} };
scope.window.window = scope.window;
vm.createContext(scope);
const run = file => vm.runInContext(fs.readFileSync(new URL(file, root), 'utf8'), scope);
for (const file of ['learn-pictures', 'words', 'questions', 'field-sprites']) run(`js/data/${file}.js`);
loadPokemonAssets(scope);
run('js/learning-art.js');
const { QUESTIONS, LearningArt, FIELD_SPRITES } = scope.window;
const R = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), context);
  return context.window.GameRules;
})();

const calculation = QUESTIONS.filter(question => question.area === 'math' && ['add', 'subtract'].includes(question.kind));
// 수학 나이 한 줄에서 나오는 문제(questions.js fits 의 수학 규칙).
const poolFor = row => calculation.filter(question => !(question.difficulty === 3 && row.difficulty !== 3) &&
  (question.level === row.mathMax || (row.mathMax === 10 && question.level === 5) || (row.mathMax === 100 && question.level === 50)));
const total = values => values.reduce((sum, value) => sum + value, 0);
const count = (html, pattern) => (html.match(pattern) || []).length;

// 식을 따로 읽는다: 더한 수의 합, 뺀 수의 합, 빈칸 자리(더하는 수인지 빼는 수인지).
function readExpression(question) {
  const [left, right] = question.prompt.split(' = ');
  const tokens = left.split(' ');
  const answer = Number(question.answer);
  let added = 0, removed = 0, blank = null;
  for (let index = 0; index < tokens.length; index += 2) {
    const minus = tokens[index - 1] === '−';
    if (tokens[index] === '□') blank = minus ? 'removed' : 'added';
    const value = tokens[index] === '□' ? answer : Number(tokens[index]);
    if (minus) removed += value; else added += value;
  }
  return { added, removed, blank, result: blank ? Number(right) : answer };
}

test('5·6세에 나오는 덧셈·뺄셈 문제는 모두 그림 힌트 값이 있고, 그림의 수가 식과 정답에 맞는다', () => {
  for (const row of R.AGE_LEVELS.filter(level => level.age <= 6)) {
    const pool = poolFor(row);
    assert.ok(pool.length > 100, `${row.age}세 덧셈·뺄셈 문제 수`);
    const patterns = new Set(pool.map(question => question.pattern));
    assert.deepEqual([...patterns].sort(), (row.age === 5
      ? ['add', 'add-blank', 'subtract', 'subtract-blank']
      // 세 수 계산은 8세부터(2026-12-13 세미 님)라 6세에 없다.
      : ['add', 'add-blank', 'blank-add', 'blank-subtract', 'subtract', 'subtract-blank']).sort());
    for (const question of pool) {
      const label = `${question.id} ${question.prompt}`;
      assert.ok(Array.isArray(question.sum), `${label}: 그림 힌트 값`);
      const expression = readExpression(question);
      assert.equal(expression.added - expression.removed, expression.result, `${label}: 식`);
      const drawn = total(question.sum.map(group => group.count));
      const gone = total(question.sum.flatMap(group => group.gone));
      assert.equal(drawn, expression.added, `${label}: 그린 수`);
      assert.equal(gone, expression.removed, `${label}: 떠난 수`);
      assert.ok(drawn <= 20, `${label}: 20마리까지만 그린다`);
      for (const group of question.sum) assert.ok(total(group.gone) <= group.count, `${label}: 무더기보다 많이 떠날 수 없다`);
      if (gone) assert.equal(question.sum.length, 1, `${label}: 떠난 친구가 있으면 한 무리로 그린다(「+」 줄에 X 가 없다)`);
      // 아이가 세어서 얻는 수가 정답이다: 빈칸 무더기 전체, 빈칸만큼 떠난 친구, 또는 남은 친구.
      const asked = question.sum.filter(group => group.ask);
      assert.equal(asked.length, expression.blank ? 1 : 0, `${label}: 빈칸 표시`);
      const counted = !asked.length ? drawn - gone : asked[0].ask === 'all' ? asked[0].count : total(asked[0].gone);
      assert.equal(counted, Number(question.answer), `${label}: 세어서 얻는 수`);
      if (asked.length) assert.equal(asked[0].ask, expression.blank === 'removed' ? 'gone' : 'all', `${label}: 빈칸 자리`);

      const html = LearningArt.sumHtml(question);
      if (!drawn) { assert.equal(html, '', label); continue; }
      assert.equal(count(html, /<i><\/i>/g), drawn, `${label}: 그림 낱개 수`);
      assert.equal(count(html, /<s><i><\/i><\/s>/g), gone, `${label}: X 표 수`);
      assert.equal(count(html, /gb-count-mark/g), asked.length, `${label}: ? 표`);
      assert.equal(count(html, /<b>\+<\/b>/g), question.sum.filter(group => group.count).length - 1, `${label}: + 기호`);
      // 10마리는 한 묶음 상자: 낱개 줄은 아홉을 넘지 않는다.
      for (const ones of html.match(/gb-count-ones[^>]*>(?:<s>)?(?:<i><\/i>(?:<\/s><s>)?)+/g) || []) assert.ok(count(ones, /<i>/g) <= 9, `${label}: 낱개 줄`);
      assert.match(html, /is-sprite/, `${label}: 도트 포켓몬`);
      // 그림이 늘 포켓몬이라 힌트 줄은 「개」로 세지 않는다.
      assert.doesNotMatch(question.sumHint || question.hint, /\d개|몇 개|오른쪽 그림/, `${label}: 힌트 줄`);
    }
  }
});

test('뺀 차례대로 떠난 친구를 나누고, 빈칸은 정답만큼 그린다', () => {
  const sumOf = prompt => {
    const found = calculation.find(question => question.prompt === prompt);
    assert.ok(found, prompt);
    return JSON.parse(JSON.stringify(found.sum));
  };
  assert.deepEqual(sumOf('3 + 2 = 얼마일까요?'), [{ count: 3, gone: [] }, { count: 2, gone: [] }]);
  assert.deepEqual(sumOf('5 − 2 = 얼마일까요?'), [{ count: 5, gone: [2] }]);
  assert.deepEqual(sumOf('2 + □ = 5'), [{ count: 2, gone: [] }, { count: 3, gone: [], ask: 'all' }]);
  assert.deepEqual(sumOf('5 − □ = 2'), [{ count: 5, gone: [3], ask: 'gone' }]);
  assert.deepEqual(sumOf('□ + 2 = 11'), [{ count: 9, gone: [], ask: 'all' }, { count: 2, gone: [] }]);
  assert.deepEqual(sumOf('□ − 2 = 9'), [{ count: 11, gone: [2], ask: 'all' }]);
  assert.deepEqual(sumOf('1 + 9 + 2 = 얼마일까요?'), [{ count: 1, gone: [] }, { count: 9, gone: [] }, { count: 2, gone: [] }]);
  assert.deepEqual(sumOf('12 − 2 − 1 = 얼마일까요?'), [{ count: 12, gone: [2, 1] }]);
  // 더한 뒤에 빼면 한 무리로 모아 그 끝에서 떠난다. 「+」 줄에 X 가 붙지 않는다.
  assert.deepEqual(sumOf('9 + 2 − 6 = 얼마일까요?'), [{ count: 11, gone: [6] }]);
  // 0 이 있는 셈: 빈 무더기는 그리지 않는다.
  assert.equal(count(LearningArt.sumHtml(calculation.find(question => question.prompt === '0 + 3 = 얼마일까요?')), /<b>\+<\/b>/g), 0);
  assert.equal(count(LearningArt.sumHtml(calculation.find(question => question.prompt === '3 − 3 = 얼마일까요?')), /<s>/g), 3);
});

test('21부터의 셈과 세로셈에는 그림 힌트 값이 없다', () => {
  const big = calculation.filter(question => question.level > 20);
  assert.ok(big.length > 1000);
  assert.deepEqual([...big.filter(question => question.sum).map(question => question.id)], []);
  // 덧셈·뺄셈이 아닌 문제에도 없다.
  assert.deepEqual([...QUESTIONS.filter(question => question.sum && !calculation.includes(question)).map(question => question.id)], []);
});

test('그림 힌트의 도트 포켓몬은 모두 걷기 그림이 있다(없으면 몬스터볼로 바뀐다)', () => {
  assert.ok(LearningArt.countPokemon.length >= 10);
  for (const id of LearningArt.countPokemon) {
    const walk = FIELD_SPRITES[id]?.walk;
    assert.ok(walk && scope.window.PokemonAssets.sprite(walk), `걷기 그림 ${id}`);
    assert.ok(Array.isArray(walk.frameGeometry?.[walk.directionRows?.down]?.[0]?.bounds), `앞모습 칸 ${id}`);
  }
});
