import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/data/pokemon.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/data/yard-boards.js', 'utf8'), context);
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
  assert.deepEqual(plain(Y.openTheme(twenty, 'robot')), { yardsOpen: ['robot'], yardKeySpent: { robot: 1 } });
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

test('마을 25곳의 전체 비용은 37개이고 380종에서 지급 상한에 닿는다', () => {
  assert.equal(Y.THEMES.length, 25);
  assert.deepEqual(plain(R.YARD_KEY_COSTS), {
    forest: 1, sea: 1, doll: 1, robot: 1, car: 1, dino: 2, sweets: 2, cherry: 1,
    space: 3, gem: 2, desert: 2, autumn: 2, flower: 1, pond: 1, harbor: 1, train: 2, cloud: 3,
    picnic: 1, treehouse: 2, coral: 1, hotSpring: 2, lantern: 1, observatory: 3
  });
  assert.deepEqual(plain(Y.CHOOSABLE).sort(), Object.keys(R.YARD_KEY_COSTS).sort());
  assert.equal(Y.keysEarned({ caught: range(279) }), 26);
  assert.equal(Y.keysEarned({ caught: range(280) }), 27);
  assert.equal(Y.keysEarned({ caught: range(379) }), 36);
  assert.equal(Y.keysEarned({ caught: range(380) }), 37);
  assert.equal(Y.keysEarned({ caught: range(493) }), 37);
  assert.deepEqual(plain(Y.unlocksBetween(379, 400)), ['key']);
  assert.deepEqual(plain(Y.unlocksBetween(279, 290)), ['key', 'key']);
  for (const name of ['인형 마을', '로봇 마을', '자동차 마을', '공룡 마을', '숲 마을', '바다 마을']) assert.ok(Y.THEMES.some(item => item.name === name), name);
});

test('기록을 합칠 때 yards 도 나중에 바꾼 쪽을 따른다', () => {
  const older = { caught: ten, stamps: [], settings: {}, yards: { snow: [1] }, preferencesUpdatedAt: 1 };
  const newer = { caught: ten, stamps: [], settings: {}, yards: { snow: [4, 7] }, preferencesUpdatedAt: 2 };
  assert.deepEqual(plain(R.mergeState(older, newer).yards), { snow: [4, 7] });
  assert.deepEqual(plain(R.mergeState(newer, older).yards), { snow: [4, 7] });
});

test('「열까?」 창 열쇠 수: 가진 수와 열면 남는 수, 모자라면 더 잡을 수', () => {
  assert.deepEqual(plain(Y.keyStatus({ caught: range(40) }, 'train')), { have: 3, need: 2, remaining: 1, missing: 0, more: 0 });
  assert.deepEqual(plain(Y.keyStatus({ caught: range(26) }, 'cloud')), { have: 1, need: 3, remaining: 0, missing: 2, more: 14 });
  const state = { caught: range(40), yardsOpen: ['space', 'train'], yardKeySpent: { space: 3, train: 2 } };
  assert.equal(Y.keysLeft(state), 0);
  assert.equal(Y.keyStatus(state, 'forest').more, 30, '동시 개방으로 생긴 지출도 먼저 충당');
  assert.equal(Y.openTheme(state, 'forest'), null);
  assert.deepEqual(plain(Y.openTheme({ ...state, caught: range(70) }, 'forest')),
    { yardsOpen: ['space', 'train', 'forest'], yardKeySpent: { space: 3, train: 2, forest: 1 } });
});

test('마을 목록은 열린 마을이 위, 잠긴 마을은 가격 묶음 끝에 새 마을', () => {
  const ids = state => plain(Y.sortedThemes(state)).map(item => item.id);
  const all = ['meadow', 'snow', 'forest', 'sea', 'doll', 'robot', 'car', 'cherry', 'flower', 'pond', 'harbor', 'dino', 'sweets', 'gem', 'desert', 'autumn', 'train', 'space', 'cloud'];
  assert.deepEqual(ids({ caught: range(5) }), all);
  const later = 'space';
  const sorted = ids({ caught: range(30), yardsOpen: [later] });
  assert.deepEqual(sorted.slice(0, 3), ['meadow', 'snow', later]);
  assert.deepEqual(sorted.slice(3), all.filter(id => !['meadow', 'snow', later].includes(id)));
});

test('이전 수첩의 개방은 각 1개로 세고 140종 이후 열쇠도 지급한다', () => {
  const seventy = { caught: range(70), yardsOpen: ['forest', 'sweets', 'space'] };
  assert.equal(Y.keysLeft(seventy), 3);
  assert.deepEqual(plain(Y.openTheme(seventy, 'train')).yardKeySpent, { forest: 1, sweets: 1, space: 1, train: 2 });
  assert.equal(Y.keysLeft({ caught: range(160), yardsOpen: Y.CHOOSABLE.slice(0, 13) }), 2);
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
