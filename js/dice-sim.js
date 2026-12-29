// 주사위가 판 안에서 굴러가는 길을 계산한다(js/dice.js 가 쓴다, lat.md/dice-board-2026-12-29.md). 그리기·소리·화면은 여기 없다.
// 나온 눈을 먼저 정하고 → 멈출 때까지의 길을 다 계산한 뒤 → 멈췄을 때 위에 온 면에 그 눈이 오도록 눈을 붙인다. 그래서 멈춘 면과 나온 눈이 늘 같다.
// 단위: 주사위 한 변 = 1, 시간은 초. x 오른쪽, y 뒤쪽(화면 위), z 위. 자세는 쿼터니언 [w, x, y, z].
(function (global) {
  'use strict';
  const HALF = .5, ROUND = .17, INNER = HALF - ROUND; // 모서리가 둥근 정육면체 = 작은 정육면체의 꼭짓점 여덟 곳에 반지름 ROUND 인 공
  const REACH = INNER * Math.sqrt(3) + ROUND; // 가운데에서 가장 먼 곳까지. 벽이 이보다 멀면 부딪히지 않는다.
  const GRAVITY = 30, STEP = 1 / 240, KEEP = 4, APART = 1.2; // KEEP: 네 걸음마다(60분의 1초) 자리를 남긴다. APART: 주사위끼리 이만큼은 떨어진다.
  const TOO_HIGH = 3.4, TRIES = 60;
  const QUARTER = Math.PI / 2;
  const CORNERS = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => [x * INNER, y * INNER, z * INNER])));

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const multiply = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
  const inverse = q => [q[0], -q[1], -q[2], -q[3]];
  const unit = q => { const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(value => value / length); };
  const around = (axis, angle) => { const s = Math.sin(angle / 2); return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s]; };
  function rotate(q, v) {
    const u = [q[1], q[2], q[3]], t = cross(u, v).map(value => 2 * value), c = cross(u, t);
    return [v[0] + q[0] * t[0] + c[0], v[1] + q[0] * t[1] + c[1], v[2] + q[0] * t[2] + c[2]];
  }
  function blend(a, b, t) {
    const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    return unit(a.map((value, i) => value * (1 - t) + b[i] * sign * t));
  }
  // 눈마다 그 면이 보는 쪽(마주 보는 눈의 합은 7)과, 그 면을 위로 오게 하는 자세.
  const NORMAL = Object.freeze({ 1: [0, 0, 1], 6: [0, 0, -1], 2: [0, -1, 0], 5: [0, 1, 0], 3: [1, 0, 0], 4: [-1, 0, 0] });
  const UP = Object.freeze({ 1: [1, 0, 0, 0], 6: around([1, 0, 0], Math.PI), 2: around([1, 0, 0], -QUARTER), 5: around([1, 0, 0], QUARTER), 3: around([0, 1, 0], -QUARTER), 4: around([0, 1, 0], QUARTER) });
  const topFace = q => [1, 2, 3, 4, 5, 6].reduce((best, value) => rotate(q, NORMAL[value])[2] > rotate(q, NORMAL[best])[2] ? value : best);
  function seeded(seed) {
    return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  // 바닥에 누운 정도(tilt 0 이면 한 면이 바닥에 딱 붙음)와 위에서 본 돌아간 각(-45~45도).
  function lying(q) {
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(axis => rotate(q, axis));
    const up = axes.reduce((best, axis, i) => Math.abs(axis[2]) > Math.abs(axes[best][2]) ? i : best, 0), side = axes[(up + 1) % 3];
    const yaw = Math.atan2(side[1], side[0]);
    return { tilt: Math.acos(Math.min(1, Math.abs(axes[up][2]))), yaw: yaw - Math.round(yaw / QUARTER) * QUARTER };
  }

  // 부딪힌 자리(가운데에서 arm 만큼)에 dir 쪽으로 힘을 준다. 6 은 한 변이 1인 정육면체의 회전 관성 1/6 의 역수.
  function push(body, arm, dir, amount) {
    const turn = cross(arm, dir);
    for (let i = 0; i < 3; i++) { body.v[i] += dir[i] * amount; body.w[i] += 6 * turn[i] * amount; }
  }
  // 한 면(바닥·벽)에 닿은 모서리마다 튕기고 미끄러짐을 막는다. 가장 세게 부딪힌 빠르기를 돌려준다(안 닿으면 -1).
  function hitPlane(body, corners, plane, style) {
    const { n, at, floor } = plane, away = dot(n, body.p) - at;
    if (away > REACH) return -1;
    let deepest = 0, hardest = -1;
    for (const corner of corners) {
      const gap = away + dot(n, corner) - ROUND;
      if (gap >= 0) continue;
      deepest = Math.min(deepest, gap); hardest = Math.max(hardest, 0);
      const arm = [corner[0] - n[0] * ROUND, corner[1] - n[1] * ROUND, corner[2] - n[2] * ROUND];
      const spin = cross(body.w, arm), into = spin[0] * n[0] + spin[1] * n[1] + spin[2] * n[2] + dot(body.v, n);
      if (into >= 0) continue;
      hardest = Math.max(hardest, -into);
      const lever = cross(arm, n), bounce = into < -1.2 ? floor ? style.bounce : style.wall : 0;
      const amount = -(1 + bounce) * into / (1 + 6 * dot(lever, lever));
      push(body, arm, n, amount);
      const moving = cross(body.w, arm); for (let i = 0; i < 3; i++) moving[i] += body.v[i];
      const straight = dot(moving, n), slide = [moving[0] - n[0] * straight, moving[1] - n[1] * straight, moving[2] - n[2] * straight], speed = Math.hypot(slide[0], slide[1], slide[2]);
      if (speed < 1e-5) continue;
      const against = [-slide[0] / speed, -slide[1] / speed, -slide[2] / speed], grip = cross(arm, against);
      push(body, arm, against, Math.min((floor ? .7 : .25) * amount, speed / (1 + 6 * dot(grip, grip))));
    }
    for (let i = 0; i < 3; i++) body.p[i] -= n[i] * deepest * .5;
    return hardest;
  }
  // 주사위끼리는 공처럼 부딪힌다. 겹치면 옆으로만 밀어내 위로 쌓이지 않는다.
  function hitEachOther(a, b) {
    const d = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]], length = Math.hypot(d[0], d[1], d[2]);
    if (length >= APART || length < 1e-6) return -1;
    const n = [d[0] / length, d[1] / length, d[2] / length], into = dot(b.v, n) - dot(a.v, n), half = (APART - length) / 2;
    for (let i = 0; i < 2; i++) { a.p[i] -= n[i] * half; b.p[i] += n[i] * half; }
    if (into >= 0) return 0;
    for (let i = 0; i < 3; i++) { a.v[i] += n[i] * .725 * into; b.v[i] -= n[i] * .725 * into; }
    return -into;
  }
  function cornersOf(q) {
    const x = rotate(q, [INNER, 0, 0]), y = rotate(q, [0, INNER, 0]), z = rotate(q, [0, 0, INNER]), list = [];
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) list.push([i * x[0] + j * y[0] + k * z[0], i * x[1] + j * y[1] + k * z[1], i * x[2] + j * y[2] + k * z[2]]);
    return list;
  }
  // 멈출 때까지 굴린다. 너무 높이 튀거나 정한 시간 안에 멈추지 않으면 null.
  function run(room, bodies, style) {
    const planes = [
      { n: [0, 0, 1], at: 0, floor: true },
      { n: [1, 0, 0], at: -room.w / 2 }, { n: [-1, 0, 0], at: -room.w / 2 },
      { n: [0, 1, 0], at: -room.d / 2 + room.front }, { n: [0, -1, 0], at: -room.d / 2 },
      // 뒤쪽 벽 위로 앞으로 기운 보이지 않는 면: 높이 튀어도 화면에서 판 위로 벗어나지 않는다(보는 각도 60도).
      { n: [0, -.866, -.5], at: -.866 * room.d / 2 - .5 * room.lid }
    ];
    const frames = bodies.map(body => [[...body.p, ...body.q]]), hits = [];
    let calm = 0;
    for (let step = 1; step * STEP * 1000 <= style.max; step++) {
      const ms = step * STEP * 1000;
      for (const body of bodies) {
        const { p, v, w } = body;
        v[2] -= GRAVITY * STEP;
        for (let i = 0; i < 3; i++) p[i] += v[i] * STEP;
        const turning = Math.hypot(w[0], w[1], w[2]);
        if (turning > 1e-6) body.q = unit(multiply(around([w[0] / turning, w[1] / turning, w[2] / turning], turning * STEP), body.q));
        const corners = cornersOf(body.q);
        let onFloor = false;
        for (const plane of planes) {
          const hard = hitPlane(body, corners, plane, style);
          if (hard < 0) continue;
          if (plane.floor) onFloor = true;
          if (hard > 1.5) hits.push({ ms, hard, wall: !plane.floor, p: [...p], n: plane.n });
        }
        if (onFloor) { const slow = Math.exp(-style.drag * STEP); w[0] *= slow; w[1] *= slow; w[2] *= slow; v[0] *= slow; v[1] *= slow; }
        if (p[2] > TOO_HIGH) return null;
      }
      for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
        const hard = hitEachOther(bodies[i], bodies[j]);
        if (hard > 1.5) hits.push({ ms, hard, wall: false, p: bodies[i].p.map((value, k) => (value + bodies[j].p[k]) / 2), n: [0, 0, 1] });
      }
      if (step % KEEP === 0) bodies.forEach((body, i) => frames[i].push([...body.p, ...body.q]));
      // 다른 주사위에 얹혀 멈춘 것은 멈춘 것으로 치지 않는다.
      calm = bodies.every(body => body.p[2] < HALF + .1 && Math.hypot(...body.v) < .3 && Math.hypot(...body.w) < .5 && lying(body.q).tilt < .03) ? calm + 1 : 0;
      if (calm > 10) return ms < style.min ? null : { frames, hits, ms };
    }
    return null;
  }

  // starts: 지금 놓인 자리 [{ x, y, yaw }]. aim: 던지는 쪽(라디안, 0 오른쪽·90도 뒤쪽). power: 1 이 보통.
  // 길을 못 찾으면 null 이고, 그때는 굴리지 않고 나온 눈만 보인다.
  function toss({ room, starts, values, style, aim = QUARTER, power = 1, seed = 1 }) {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      // 여럿이 부딪혀 길이 자꾸 버려지면 조금씩 살살 던져 계산이 길어지지 않게 한다.
      const random = seeded(seed + attempt * 977), softer = Math.max(.6, 1 - attempt * .03);
      const bodies = starts.map((start, i) => {
        const way = (style.spread ? i / starts.length * 2 * Math.PI + aim : aim) + (random() - .5) * (style.spread ? .7 : .5);
        const speed = style.speed * power * softer * (.9 + random() * .2), dir = [Math.cos(way), Math.sin(way), 0];
        const spin = cross([0, 0, 1], dir).map(value => value * speed * style.spin + (random() - .5) * 5);
        return { p: [start.x, start.y, HALF + .02], q: around([0, 0, 1], start.yaw), v: [dir[0] * speed, dir[1] * speed, style.lift * softer * (.9 + random() * .2)], w: spin };
      });
      const path = run(room, bodies, style);
      if (!path) continue;
      const dice = bodies.map((body, i) => {
        const { yaw } = lying(body.q), end = multiply(around([0, 0, 1], yaw), UP[values[i]]);
        return { value: values[i], x: body.p[0], y: body.p[1], yaw, end, frames: path.frames[i], label: unit(multiply(inverse(body.q), end)) };
      });
      return { ms: path.ms, hits: path.hits.sort((a, b) => a.ms - b.ms), dice, attempt };
    }
    return null;
  }
  // 던진 지 ms 뒤의 자리와 자세(눈을 붙인 것)
  function pose(die, ms) {
    const at = Math.max(0, ms) / 1000 / STEP / KEEP, last = die.frames.length - 1, i = Math.min(last, Math.floor(at)), k = Math.min(1, at - i);
    const a = die.frames[i], b = die.frames[Math.min(last, i + 1)];
    return { p: [0, 1, 2].map(j => a[j] + (b[j] - a[j]) * k), q: multiply(blend(a.slice(3), b.slice(3), k), die.label) };
  }
  // 낮고 길게 굴러가 벽에 튕긴다. min·max 는 멈출 때까지 걸리는 시간(ms).
  const STYLE = Object.freeze({ speed: 14, lift: 3, spin: 1.8, bounce: .25, wall: .8, drag: .3, min: 1500, max: 3000 });
  // [고르기용, 머지 전에 지움] B 는 높이 통통, C 는 사방으로 흩어진다.
  const TRIAL = Object.freeze({
    b: { speed: 8, lift: 9, spin: 1.9, bounce: .52, wall: .7, drag: .6, min: 1500, max: 3000 },
    c: { speed: 9, lift: 5, spin: 1.7, bounce: .4, wall: .7, drag: .6, min: 1200, max: 2600, spread: true }
  });
  global.DiceSim = Object.freeze({ TRIAL, HALF, ROUND, CORNERS, NORMAL, UP, STYLE, dot, multiply, around, rotate, blend, topFace, toss, pose });
})(typeof window === 'undefined' ? globalThis : window);
