import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/yard.js', 'utf8'), context);
const Y = context.window.YardScene;
const R = context.window.GameRules;
const plain = value => JSON.parse(JSON.stringify(value));
const ten = [1, 4, 7, 10, 13, 16, 19, 21, 23, 25];

test('마당 여러 개: 풀밭 마당은 옛 yard, 눈의 마을은 yards.snow 에 따로 저장한다', () => {
  const state = { caught: ten, companions: [25], yard: [1, 4], yards: { snow: [7, 99] } };
  assert.deepEqual(plain(Y.yardIds(state)), [1, 4]);
  assert.deepEqual(plain(Y.yardIds(state, 'snow')), [7]);
  assert.deepEqual(plain(Y.yardIds({ caught: ten }, 'snow')), []);
  assert.deepEqual(plain(Y.yardPatch(state, 'meadow', [25])), { yard: [25] });
  assert.deepEqual(plain(Y.yardPatch(state, 'snow', [25])), { yards: { snow: [25] } });
});

const range = n => Array.from({ length: n }, (_, i) => i + 1);
test('눈의 마을은 10마리에 저절로 열리고, 그 뒤 10마리마다 열쇠 하나로 아이가 고른 마을을 연다', () => {
  assert.equal(Y.themeOpen('meadow', { caught: [25] }), true);
  assert.equal(Y.themeOpen('snow', { caught: range(9) }), false);
  assert.equal(Y.themeOpen('snow', { caught: range(10) }), true);
  assert.equal(Y.keysLeft({ caught: range(19) }), 0);
  assert.equal(Y.openTheme({ caught: range(19) }, 'robot'), null);
  const twenty = { caught: range(20) };
  assert.equal(Y.keysLeft(twenty), 1);
  assert.deepEqual(plain(Y.openTheme(twenty, 'robot')), { yardsOpen: ['robot'] });
  const opened = { caught: range(20), yardsOpen: ['robot'] };
  assert.equal(Y.themeOpen('robot', opened), true);
  assert.equal(Y.themeOpen('doll', opened), false);
  assert.equal(Y.keysLeft(opened), 0);
  assert.equal(Y.openTheme(opened, 'doll'), null);
  assert.equal(Y.openTheme({ caught: range(40) }, 'snow'), null);
  assert.equal(Y.nextUnlockIn({ caught: range(7) }), 3);
  assert.equal(Y.nextUnlockIn({ caught: range(23) }), 7);
});

test('축하 카드: 10마리를 넘으면 눈의 마을, 그 뒤 10마리마다 열쇠', () => {
  assert.deepEqual(plain(Y.unlocksBetween(9, 10)), ['snow']);
  assert.deepEqual(plain(Y.unlocksBetween(10, 19)), []);
  assert.deepEqual(plain(Y.unlocksBetween(19, 20)), ['key']);
  assert.deepEqual(plain(Y.unlocksBetween(8, 31)), ['snow', 'key', 'key']);
});

test('마을은 10개 넘게 있고, 열쇠 마을은 모두 저장 검사(js/storage.js)와 같은 id', () => {
  assert.ok(Y.THEMES.length >= 12);
  const storage = fs.readFileSync('js/storage.js', 'utf8');
  for (const id of Y.CHOOSABLE) assert.match(storage, new RegExp(`'${id}'`));
  for (const name of ['인형 마을', '로봇 마을', '자동차 마을', '공룡 마을', '숲 마을', '바다 마을']) assert.ok(Y.THEMES.some(item => item.name === name), name);
});

test('기록을 합칠 때 yards 도 나중에 바꾼 쪽을 따른다', () => {
  const older = { caught: ten, stamps: [], settings: {}, yards: { snow: [1] }, preferencesUpdatedAt: 1 };
  const newer = { caught: ten, stamps: [], settings: {}, yards: { snow: [4, 7] }, preferencesUpdatedAt: 2 };
  assert.deepEqual(plain(R.mergeState(older, newer).yards), { snow: [4, 7] });
  assert.deepEqual(plain(R.mergeState(newer, older).yards), { snow: [4, 7] });
});

test('「열까?」 창 열쇠 수: 가진 수와 열면 남는 수, 모자라면 더 잡을 수', () => {
  assert.deepEqual(plain(Y.keyStatus({ caught: range(40) })), { have: 3, canOpen: true, line: '열면 열쇠 2개가 남아요.' });
  assert.deepEqual(plain(Y.keyStatus({ caught: range(20) })), { have: 1, canOpen: true, line: '이 열쇠가 마지막이에요.' });
  assert.deepEqual(plain(Y.keyStatus({ caught: range(23), yardsOpen: ['robot'] })), { have: 0, canOpen: false, line: '포켓몬 7마리 더 잡으면 열쇠를 받아요.' });
});

test('마을 목록은 열린 마을이 위, 잠긴 마을이 아래(각 무리 안은 원래 순서)', () => {
  const ids = state => plain(Y.sortedThemes(state)).map(item => item.id);
  const all = plain(Y.THEMES).map(item => item.id);
  assert.deepEqual(ids({ caught: range(5) }), all);
  const later = Y.CHOOSABLE.at(-1);
  const sorted = ids({ caught: range(30), yardsOpen: [later] });
  assert.deepEqual(sorted.slice(0, 3), ['meadow', 'snow', later]);
  assert.deepEqual(sorted.slice(3), all.filter(id => !['meadow', 'snow', later].includes(id)));
});

test('옆 마당은 목록 순서대로 열린 마당만 찾고 처음·끝에서 멈춘다', () => {
  const neighbors = (state, id) => {
    const { previous, next } = Y.adjacentThemes(state, id);
    return [previous?.id, next?.id];
  };
  const one = { caught: range(9) };
  assert.deepEqual(neighbors(one, 'meadow'), [undefined, undefined]);
  const two = { caught: range(10) };
  assert.deepEqual(neighbors(two, 'meadow'), [undefined, 'snow']);
  assert.deepEqual(neighbors(two, 'snow'), ['meadow', undefined]);

  const several = { caught: range(40), yardsOpen: ['car', 'forest'] };
  assert.deepEqual(neighbors(several, 'snow'), ['meadow', 'forest']);
  assert.deepEqual(neighbors(several, 'forest'), ['snow', 'car']);
  assert.deepEqual(neighbors(several, 'car'), ['forest', undefined]);
  assert.deepEqual(neighbors(several, 'sea'), [undefined, undefined]);
});
