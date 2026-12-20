import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
for (const file of ['js/core.js', 'js/yard.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const Y = context.window.YardScene;
const R = context.window.GameRules;
const plain = value => JSON.parse(JSON.stringify(value));
const range = n => Array.from({ length: n }, (_, i) => i + 1);
const base = { caught: range(30), yard: [1, 2], yards: { snow: [3, 4, 5], forest: [6, 7] }, yardsOpen: ['forest'] };

function swapped(state, here, id, otherId) {
  const change = Y.swapYards(state, here, id, otherId);
  assert.ok(change, '바꿀 수 있어야 한다');
  return plain({ ...state, ...change.patch });
}
// 포켓몬 → 그 포켓몬이 있는 마당 수
function places(state, id) {
  return ['meadow', ...Object.keys(state.yards || {})].filter(key => Y.yardIds(state, key).includes(id)).length;
}

test('두 친구가 서로의 자리로 가고 두 마당의 수와 나머지 친구는 그대로다', () => {
  const before = plain(base);
  const villages = swapped(base, 'forest', 4, 7);
  assert.deepEqual(villages.yards, { snow: [3, 7, 5], forest: [6, 4] });
  assert.deepEqual(villages.yard, [1, 2]);
  const fromMeadow = swapped(base, 'snow', 2, 3);
  assert.deepEqual([fromMeadow.yard, fromMeadow.yards.snow], [[1, 3], [2, 4, 5]]);
  const toMeadow = swapped(base, 'meadow', 6, 1);
  assert.deepEqual([toMeadow.yard, toMeadow.yards.forest], [[6, 2], [1, 7]]);
  assert.deepEqual(plain(base), before, '받은 기록은 고치지 않는다');
});

test('꽉 찬 두 마당끼리도 바꾸고, 바꾼 친구를 다시 바꾸면 처음으로 돌아온다', () => {
  const full = { ...base, yard: range(10), yards: { snow: range(20).slice(10) } };
  const once = swapped(full, 'meadow', 15, 4);
  assert.equal(once.yard.length, 10);
  assert.equal(once.yards.snow.length, 10);
  const twice = swapped(once, 'meadow', 4, 15);
  assert.deepEqual([twice.yard, twice.yards.snow], [full.yard, full.yards.snow]);
});

test('빈 마당에는 데려오기만 하고 그 마을에서는 빠진다', () => {
  const empty = { ...base, yards: { ...base.yards, forest: [] } };
  const brought = swapped(empty, 'forest', 4, null);
  assert.deepEqual(brought.yards, { snow: [3, 5], forest: [4] });
  const emptyMeadow = swapped({ ...base, yard: [] }, 'meadow', 3, null);
  assert.deepEqual([emptyMeadow.yard, emptyMeadow.yards.snow], [[3], [4, 5]]);
  assert.equal(Y.swapYards(base, 'forest', 4, null), null, '친구가 있는 마당에는 데려오기가 없다');
});

test('한 번도 고르지 않은 기본 풀밭과도 바꾼다', () => {
  const fresh = { caught: range(30), companion: 12, yards: { snow: [20] } };
  assert.deepEqual(plain(Y.yardIds(fresh)), [12, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const here = swapped(fresh, 'meadow', 20, 12);
  assert.deepEqual([here.yard, here.yards.snow], [[20, 1, 2, 3, 4, 5, 6, 7, 8, 9], [12]]);
  const there = swapped(fresh, 'snow', 5, 20);
  assert.deepEqual([there.yard, there.yards.snow], [[12, 1, 2, 3, 4, 20, 6, 7, 8, 9], [5]]);
});

test('옛 기록에서 여러 마당에 있던 친구도 바꾼 뒤에는 저마다 한 마당에만 있다', () => {
  const old = { ...base, yard: [1, 4, 6], yards: { snow: [3, 4], forest: [6, 7], robot: [4, 6] }, yardsOpen: ['forest'] };
  const next = swapped(old, 'forest', 4, 6);
  for (const id of [1, 3, 4, 6, 7]) assert.equal(places(next, id), 1, `${id}번`);
  assert.deepEqual(next.yards.forest, [4, 7]);
});

test('잠긴 마을·그새 바뀐 목록·어디에도 없는 친구는 바꾸지 않는다', () => {
  const locked = { ...base, yards: { ...base.yards, robot: [9] } };
  assert.equal(Y.toggleYard(locked, 'meadow', 9).destination, 'robot');
  assert.equal(Y.swapYards(locked, 'meadow', 9, 1), null, '잠긴 마을');
  assert.equal(Y.swapYards({ ...locked, yard: [] }, 'meadow', 9, null), null, '잠긴 마을에서 데려오기');
  assert.equal(Y.swapYards(base, 'forest', 4, 9), null, '여기 없는 친구');
  assert.equal(Y.swapYards(base, 'forest', 20, 6), null, '어디에도 없는 친구');
  const once = swapped(base, 'forest', 4, 7);
  assert.equal(Y.swapYards(once, 'forest', 4, 7), null, '같은 바꾸기가 두 번 들어와도 한 번만');
});

test('나중 쪽이 이미 다른 마당에 둔 친구는 먼저 쪽에만 있던 마당에서 뺀다', () => {
  const older = { ...base, preferencesUpdatedAt: 1, yard: [1, 3], yards: { snow: [2], forest: [4, 6] } };
  const newer = { ...base, preferencesUpdatedAt: 2, yard: [1, 2], yards: { snow: [3, 4] } };
  for (const merged of [R.mergeState(older, newer), R.mergeState(newer, older)]) {
    assert.deepEqual(plain(merged.yard), [1, 2]);
    assert.deepEqual(plain(merged.yards), { snow: [3, 4], forest: [6] });
  }
  const { yard, ...neverPicked } = newer;
  for (const merged of [R.mergeState(older, neverPicked), R.mergeState(neverPicked, older)]) {
    assert.deepEqual(plain(merged.yard), [1]);
    assert.deepEqual(plain(merged.yards), { snow: [3, 4], forest: [6] });
  }
});
