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

test('고르기 창: 다른 열린 마을에 둔 포켓몬은 안 보이고, 지금 마을에 있거나 빼면 보인다', () => {
  const state = { caught: range(30), yard: [1, 2], yards: { snow: [2, 3], robot: [4], car: [5] }, yardsOpen: ['robot'] };
  const inSnow = plain(Y.pickableIds(state, 'snow'));
  // 풀밭 마당의 1·로봇 마을의 4 는 숨김, 지금 마을(눈)에도 있는 2 는 보임, 잠긴 자동차 마을(yardsOpen 에 없음)의 옛 기록 5 는 세지 않는다.
  assert.deepEqual(inSnow.slice(0, 3), [2, 3, 5]);
  assert.equal(inSnow.length, 30 - 2);
  // 로봇 마을에서 빼면 다시 보인다.
  assert.ok(Y.pickableIds({ ...state, yards: { ...state.yards, robot: [] } }, 'snow').includes(4));
  assert.deepEqual(plain(Y.pickableIds(state, 'meadow')).slice(0, 3), [1, 2, 5]);
  // 풀밭 마당을 고른 적 없으면 기본으로 보이는 10마리가 풀밭 마당에 있는 것으로 센다.
  assert.equal(Y.pickableIds({ caught: range(12), yards: { snow: [] } }, 'snow').length, 2);
  // 잡은 포켓몬이 모두 다른 마을에 있으면 빈 목록(창은 안내 한 줄).
  assert.equal(Y.pickableIds({ caught: [1, 2], yard: [1, 2], yards: { snow: [] } }, 'snow').length, 0);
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
