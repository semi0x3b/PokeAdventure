import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

// 주사위 판(1.22.0, lat.md/dice-board-2026-12-29.md)
const context = { window: { crypto: webcrypto } };
vm.createContext(context);
for (const file of ['js/dice-sim.js', 'js/dice.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const { DiceSim: S, DiceRoll: D } = context.window;
const plain = value => JSON.parse(JSON.stringify(value));
const roomFor = (count, ratio) => { const area = (3.5 + .42 * count) ** 2 * 1.12, w = Math.sqrt(area * ratio); return { w, d: area / w, front: .3, lid: .97 }; };
function starts(count) {
  const columns = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) => ({ x: (i % columns - (columns - 1) / 2) * 1.35, y: ((rows - 1) / 2 - Math.floor(i / columns)) * 1.35, yaw: .2 }));
}

test('굴러가기: 멈춘 윗면이 뽑은 눈이고, 판 안에서만 구르고, 겹쳐 멈추지 않는다', () => {
  let seed = 1, hitWall = 0;
  for (const count of [1, 2, 5, 8]) for (const ratio of [.8, 1.5, 2.4]) for (let turn = 0; turn < 12; turn++) {
    const room = roomFor(count, ratio), values = Array.from({ length: count }, (_, i) => (turn + i * 5) % 6 + 1);
    const path = S.toss({ room, starts: starts(count), values, style: S.STYLE, aim: turn * .52, power: .75 + turn % 6 * .1, seed: seed += 37 });
    assert.ok(path, `${count}개 ${ratio} 길을 찾는다`);
    assert.ok(path.ms >= 1500 && path.ms <= 3000);
    if (path.hits.some(hit => hit.wall)) hitWall++;
    path.dice.forEach((die, i) => {
      const last = S.pose(die, path.ms);
      assert.equal(S.topFace(last.q), values[i]); assert.equal(S.topFace(die.end), values[i]);
      assert.ok(Math.abs(last.p[2] - S.HALF) < .1, '바닥에 놓인다');
      for (const [x, y, z] of die.frames) assert.ok(Math.abs(x) < room.w / 2 - .4 && Math.abs(y) < room.d / 2 - .4 && z < 3.5, '판 밖으로 나가지 않는다');
      const travelled = die.frames.slice(1).reduce((sum, frame, k) => sum + Math.hypot(frame[0] - die.frames[k][0], frame[1] - die.frames[k][1]), 0);
      assert.ok(travelled > .5, '제자리에서 돌지 않고 굴러간다');
      path.dice.slice(i + 1).forEach(other => assert.ok(Math.hypot(other.x - die.x, other.y - die.y) > 1.1, '겹치지 않는다'));
    });
  }
  assert.ok(hitWall > 100, '벽에 튕긴다');
});

test('굴러가기: 민 쪽으로 간다', () => {
  for (const [aim, axis, sign] of [[0, 0, 1], [Math.PI, 0, -1], [Math.PI / 2, 1, 1]]) {
    const path = S.toss({ room: roomFor(1, 1.4), starts: [{ x: 0, y: 0, yaw: 0 }], values: [3], style: S.STYLE, aim, seed: 5 });
    assert.ok(path.dice[0].frames[5][axis] * sign > .4);
  }
});

test('자리: 화면마다 판·아래 줄·「다음」이 겹치지 않고, 이름은 15px 이상이며 지금 차례가 가장 크다', () => {
  for (const [width, height] of [[390, 664], [390, 844], [360, 640], [844, 390], [667, 331], [768, 1024], [768, 964], [1024, 768], [1024, 708], [1180, 820]]) for (const total of [2, 6]) {
    const at = D.arrange(width, height, { left: 0, top: 0, right: width, bottom: height }, total), label = `${width}×${height}`;
    assert.ok(at.sideName >= 15 && at.name >= 18 && at.name > at.sideName, label);
    assert.ok(at.next.size >= 72 && at.next.left + at.next.size <= width && at.next.top + at.next.size <= height, label);
    assert.ok(at.board.top + at.board.height <= at.floor - at.row, `${label} 판과 아래 줄`);
    assert.ok(at.board.left + at.board.width <= at.next.left || at.board.top + at.board.height <= at.next.top, `${label} 판과 다음`);
    assert.ok(at.center + at.gap + at.stand * .35 <= at.next.left && at.center - at.gap - at.stand * .35 >= 0, `${label} 아래 줄과 다음`);
    // 혼자면 「다음」이 없어도 판 크기는 같다: 버튼 때문에 줄지 않는다.
    assert.deepEqual(plain(D.arrange(width, height, { left: 0, top: 0, right: width, bottom: height }, 1).board), plain(at.board), label);
  }
});

test('자리: 폰 가로에서 놀이 한도 표시가 있으면 판이 비킨다', () => {
  const at = D.arrange(667, 331, { left: 0, top: 0, right: 667, bottom: 331 }, 4, 503);
  assert.ok(at.board.left >= 80 && at.board.left + at.board.width <= 493);
});
