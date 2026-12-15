import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/yard.js', 'js/jump-run.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const J = context.window.JumpRun;
const R = context.window.GameRules;
const { RULES } = J;
const FRAME = 1 / 60;
const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const reach = (RULES.OBSTACLE_WIDTH + RULES.RUNNER_WIDTH) / 2;

// 장애물 하나를 두고, 누르는 때를 조금씩 바꿔 가며 넘는 때가 얼마나 이어지는지(초) 잰다.
function pressWindow(kind, cleared) {
  const speed = J.speedAt(cleared);
  const obstacleX = 20;
  let cleanPresses = 0;
  const tick = 1 / 240;
  for (let pressAt = 0; pressAt < obstacleX / speed; pressAt += tick) {
    const run = J.newRun();
    run.cleared = cleared;
    run.nextX = Infinity;
    run.obstacles.push({ x: obstacleX, kind, art: 0, passed: false });
    let pressed = false;
    while (!run.over && !run.obstacles[0].passed) {
      if (!pressed && run.time >= pressAt) { J.press(run); pressed = true; }
      J.step(run, tick);
      run.cleared = cleared; // 속도를 고정한다
    }
    if (!run.over) cleanPresses++;
  }
  return cleanPresses * tick;
}

test('속도: 4.5칸에서 시작해 20개를 넘으면 6.5칸, 그 뒤로 더 빨라지지 않는다', () => {
  assert.equal(J.speedAt(0), 4.5);
  assert.equal(J.speedAt(10), 5.5);
  assert.equal(J.speedAt(20), 6.5);
  assert.equal(J.speedAt(500), 6.5);
});

test('누르면 넘어가는 시간의 폭: 낮은 장애물 0.33초·높은 장애물 0.25초 이상(가장 느릴 때)', () => {
  assert.ok(pressWindow('low', 0) >= .33, '낮은 것 ' + pressWindow('low', 0));
  assert.ok(pressWindow('high', 0) >= .25, '높은 것 ' + pressWindow('high', 0));
  // 빨라질수록 장애물이 빨리 지나가 폭이 넓어진다.
  assert.ok(pressWindow('low', 20) > pressWindow('low', 0));
  assert.ok(pressWindow('high', 20) > pressWindow('high', 0));
});

test('누르지 않으면 첫 장애물에 부딪혀 끝난다', () => {
  const run = J.newRun();
  let events = [];
  while (!run.over && run.time < 30) events = J.step(run, FRAME, seeded(1));
  assert.equal(run.over, true);
  assert.deepEqual([...events], ['hit']);
  assert.equal(run.cleared, 0);
  assert.ok(Math.abs(run.distance - (RULES.FIRST_AT - reach)) < J.speedAt(0) * FRAME + 1e-9);
  assert.deepEqual([...J.step(run, FRAME)], [], '끝난 판은 더 나아가지 않는다');
});

test('공중에서는 다시 뛰지 않고, 착지 0.12초 전 누름은 착지하자마자 뛴다', () => {
  const run = J.newRun();
  run.nextX = Infinity;
  assert.equal(J.press(run), 'jump');
  J.step(run, .3);
  assert.equal(J.press(run), '', '떠 있는 중간에 누르면 아무 일도 없다');
  assert.ok(J.jumpHeight(run) > 1.5);
  J.step(run, RULES.AIR_TIME - .3 - .1);
  assert.equal(J.press(run), 'queued');
  const events = J.step(run, .1 + 1e-6);
  assert.deepEqual([...events], ['land', 'jump']);
  assert.ok(Math.abs(run.jumpAt - RULES.AIR_TIME) < 1e-9, '맡아 둔 누름은 착지한 그 순간에 뛴다');
});

test('장애물: 처음 다섯은 낮은 것만, 그 뒤 높은 것이 섞이고, 사이는 착지 뒤 0.6초 넘게 쉴 만큼 벌어진다', () => {
  for (const seed of [1, 7, 99, 12345]) {
    const run = J.newRun();
    const random = seeded(seed);
    const seen = [];
    // 장애물을 다 넘는 것으로 쳐서(판정 없이) 200개가 놓일 때까지 간다.
    while (seen.length < 200) {
      J.step(run, FRAME, random);
      run.over = false;
      run.jumpAt = run.time; // 늘 떠 있다
      for (const obstacle of run.obstacles) if (!seen.includes(obstacle)) seen.push(obstacle);
    }
    assert.deepEqual(seen.slice(0, RULES.EASY_COUNT).map(o => o.kind), Array(RULES.EASY_COUNT).fill('low'));
    assert.ok(seen.some(o => o.kind === 'high'));
    assert.ok(seen.every(o => o.kind === 'high' ? o.art === 2 : o.art === 0 || o.art === 1), '높은 것은 그림 셋째 칸, 낮은 것은 첫째·둘째 칸');
    for (let index = 1; index < seen.length; index++) {
      const gap = seen[index].x - seen[index - 1].x;
      const speed = J.speedAt(index);
      assert.ok(gap >= speed * (RULES.AIR_TIME + RULES.REST_AFTER_LANDING) + 2 * reach - 1e-9, `씨앗 ${seed} ${index}번째 간격 ${gap}`);
    }
  }
});

test('장애물 한가운데에 맞춰 뛰는 손은 300개를 다 넘는다(못 넘는 배치가 없다)', () => {
  for (const seed of [3, 21, 2026]) {
    const run = J.newRun();
    const random = seeded(seed);
    while (!run.over && run.cleared < 300) {
      const next = run.obstacles.find(obstacle => !obstacle.passed);
      // 뛴 높이가 가장 높을 때 장애물 한가운데를 지나게 누른다.
      if (next && next.x - run.distance <= J.speedAt(run.cleared) * RULES.AIR_TIME / 2) J.press(run);
      J.step(run, FRAME, random);
    }
    assert.equal(run.over, false, `씨앗 ${seed}: ${run.cleared}개에서 부딪힘`);
    assert.equal(run.cleared, 300);
  }
});

test('놀이 시간이 끝나면 보이는 장애물까지만 두고 도착 깃발이 온다', () => {
  const run = J.newRun();
  const random = seeded(5);
  for (let frame = 0; frame < 60; frame++) J.step(run, FRAME, random);
  const ahead = 16;
  J.finish(run, ahead);
  assert.ok(run.obstacles.every(obstacle => obstacle.x <= run.distance + ahead), '화면 밖 장애물은 치운다');
  const flag = run.flagX;
  assert.ok(flag >= run.distance + ahead + 1, '깃발은 화면 밖에서 들어온다');
  assert.ok(run.obstacles.every(obstacle => flag >= obstacle.x + 3), '깃발은 마지막 장애물 뒤에 선다');
  const before = run.obstacles.length;
  let events = [];
  while (!run.finished && !run.over && run.time < 30) {
    const next = run.obstacles.find(obstacle => !obstacle.passed);
    if (next && next.x - run.distance <= J.speedAt(run.cleared) * RULES.AIR_TIME / 2) J.press(run);
    events = J.step(run, FRAME, random);
    assert.ok(run.obstacles.length <= before, '깃발이 오는 동안 새 장애물을 놓지 않는다');
  }
  assert.equal(run.finished, true);
  assert.ok(events.includes('finish'));
  assert.ok(run.time < 8, '깃발까지 8초 안에 닿는다: ' + run.time);
  J.finish(run, ahead);
  assert.equal(run.flagX, flag, '두 번 불러도 깃발 자리는 그대로');
});

test('놀이 한도 세 경우: 잡기 한도만 건 놀이는 잠그고, 시간 한도와 제한 없음은 연다', () => {
  assert.equal(R.jumpRunLocked({ mode: 'catches', amount: 3, caught: [] }), true);
  assert.equal(R.jumpRunLocked({ mode: 'time', amount: 10, elapsedByDevice: {} }), false);
  assert.equal(R.jumpRunLocked({ mode: 'none', amount: 0 }), false);
  assert.equal(R.jumpRunLocked(undefined), false, '한도 칸이 없는 옛 수첩은 제한 없음');
  // 시간 한도는 달린 시간도 같은 시계로 센다: 다 쓰면 한도에 닿는다.
  const limit = { mode: 'time', amount: 1, startedAt: 0, id: 'a', elapsedByDevice: { a: 59_000 } };
  assert.equal(R.playLimitReached(limit), false);
  assert.equal(R.playLimitReached({ ...limit, elapsedByDevice: { a: 60_000 } }), true);
  assert.equal(R.playLimitReached({ mode: 'none', amount: 0 }), false);
});

test('달릴 친구: 지난번 친구 → 이 마당 친구 → 같이 다니는 친구 → 잡은 첫 친구, 놓아준 친구는 건너뛴다', () => {
  const state = { caught: [1, 4, 7, 25], companions: [4, 1] };
  assert.equal(J.defaultRunner(state, [7, 25], 25), 25);
  assert.equal(J.defaultRunner(state, [7, 25], 99), 7, '지금 없는 친구는 건너뛴다');
  assert.equal(J.defaultRunner(state, [], null), 4);
  assert.equal(J.defaultRunner({ caught: [9] }, [], null), 9);
  assert.equal(J.defaultRunner({ caught: [] }, [], null), null);
});

test('달리는 친구 크기: 오른쪽 걷기 장면의 가운데 높이를 목표 px 에 맞추고 기기 픽셀 단위로 반올림한다', () => {
  const sheet = heights => ({ walk: { frameHeight: 64, directionRows: { right: 2 }, frameGeometry: [[], [], heights.map(height => ({ bounds: [0, 0, 20, height], ground: [10, 60] }))] } });
  assert.equal(J.runnerScale(sheet([24, 24, 26]), 72, 2), 3);
  assert.equal(J.runnerScale(sheet([20, 21, 22]), 48, 3), 7 / 3);
  assert.equal(J.runnerScale(sheet([68, 70, 72]), 72, 2), 1);
  assert.ok(J.runnerScale({}, 72, 2) > 0, '장면 정보가 없어도 0 이 아니다');
  // 납작하고 넓은 그림(디그다: 높이 8·폭 30도트)은 폭이 목표의 1.6배를 넘지 않게 줄인다
  const flat = { walk: { frameHeight: 40, directionRows: { right: 0 }, frameGeometry: [[{ bounds: [4, 17, 30, 8], ground: [20, 24] }]] } };
  assert.equal(J.runnerScale(flat, 72, 3), 4, '높이에 맞추면 9배(폭 270px), 폭 상한으로 4배(120px)');
});
