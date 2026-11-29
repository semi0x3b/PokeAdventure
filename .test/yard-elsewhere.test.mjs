import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/yard.js', 'utf8'), context);
const Y = context.window.YardScene;
const plain = value => JSON.parse(JSON.stringify(value));
const range = n => Array.from({ length: n }, (_, i) => i + 1);

test('고르기 창 흐림: 지금 마을 말고 열린 다른 마을에 둔 포켓몬만 그 마을 이름을 단다', () => {
  const state = { caught: range(30), yard: [1, 2], yards: { snow: [2, 3], robot: [4], car: [5] }, yardsOpen: ['robot'] };
  const inSnow = Y.otherYardNames(state, 'snow');
  assert.deepEqual(plain(Object.fromEntries(inSnow)), { 1: ['풀밭 마당'], 2: ['풀밭 마당'], 4: ['로봇 마을'] });
  // 잠긴 자동차 마을(yardsOpen 에 없음)의 옛 기록은 세지 않는다.
  assert.equal(inSnow.has(5), false);
  assert.deepEqual(plain(Object.fromEntries(Y.otherYardNames(state, 'meadow'))), { 2: ['눈의 마을'], 3: ['눈의 마을'], 4: ['로봇 마을'] });
  // 풀밭 마당을 고른 적 없으면 기본으로 보이는 10마리가 풀밭 마당에 있는 것으로 센다.
  assert.equal(Y.otherYardNames({ caught: range(12), yards: { snow: [] } }, 'snow').size, 10);
});
