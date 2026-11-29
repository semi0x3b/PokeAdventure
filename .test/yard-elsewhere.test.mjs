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

test('마을 판 그림 늘이기: 둘레는 두 끝에 그대로, 안쪽은 가운데 원본 + 양 끝 주기 반복, 작으면 가운데를 자른다', () => {
  const cover = (spans, length) => {
    const hit = Array(length).fill(0);
    for (const [, size, at] of spans) for (let i = at; i < at + size; i++) hit[i]++;
    return hit.every(count => count === 1);
  };
  // 그림 128, 화면 131(폰): 안쪽 원본 + 왼쪽 1·오른쪽 2 도트 반복
  const phone = plain(Y.boardSpans(128, 131, 20, 20, 16));
  assert.ok(cover(phone, 131));
  assert.deepEqual(phone.find(span => span[2] === 0), [0, 20, 0]);
  assert.deepEqual(phone.find(span => span[2] === 111), [108, 20, 111]);
  assert.deepEqual(phone.find(span => span[1] === 88), [20, 88, 21]);
  // 화면이 훨씬 크면(태블릿 가로 256) 반복 조각은 모두 주기 이하이고 빈틈·겹침이 없다
  const wide = plain(Y.boardSpans(128, 256, 20, 20, 16));
  assert.ok(cover(wide, 256));
  assert.ok(wide.every(([, size]) => size <= 88));
  // 화면이 작으면(가로 폰 높이 131 < 192) 안쪽 가운데만 잘라 쓴다
  const short = plain(Y.boardSpans(192, 131, 30, 20, 16));
  assert.ok(cover(short, 131));
  assert.deepEqual(short.find(span => span[2] === 30), [60, 81, 30]);
});
