// 따라 쓰기 판정 회귀: 대충 따라 쓴 글자는 통과하고 글자 밖 낙서는 통과하지 않는다.
// 실제 획 자료와 연습장이 쓰는 판정 폭(tolerances)으로 손가락 자리를 만들어 진행기·채점(judge)에 넣는다.
// 숫자를 보려면: TRACING_JUDGE_REPORT=1 node --test .test/tracing-judge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const scope = { window: {} };
vm.createContext(scope);
for (const file of ['data/strokes-font', 'data/strokes', 'guided-tracing']) {
  vm.runInContext(fs.readFileSync(new URL('../js/' + file + '.js', import.meta.url), 'utf8'), scope);
}
const letters = scope.window.StrokeLetters;
const { createTracker, judge, tolerances, TRACE_COVERAGE, OFF_LIMIT } = scope.window.GuidedTracingPad;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = path => path.slice(1).reduce((sum, point, index) => sum + distance(path[index], point), 0);
// 글자 배율: 아이패드 한 글자(5.2), 아이패드 두 글자(2.7), 아이폰 두 글자(1.8). 연습장 layout() 과 같은 식으로 놓는다.
const SCALES = [5.2, 2.7, 1.8];
const WORDS = ['공', '꽃', '타', '연필', '꼬렛', 'cat'];

function layout(word, scale) {
  const glyphs = [...word].map(character => letters.glyph(character));
  const limits = tolerances(scale, glyphs.every(glyph => glyph.kind === 'latin'));
  const paths = [];
  let x = 40;
  for (const glyph of glyphs) {
    for (const stroke of glyph.strokes) paths.push(stroke.map(point => ({ x: x + point.x * scale, y: 40 + point.y * scale })));
    x += (glyph.advance + 12) * scale;
  }
  const all = paths.flat();
  const letterBox = { left: Math.min(...all.map(p => p.x)) - 6, right: Math.max(...all.map(p => p.x)) + 6, top: Math.min(...all.map(p => p.y)) - 6, bottom: Math.max(...all.map(p => p.y)) + 6 };
  return { paths, limits, scale, letterBox, pad: { left: 6, top: 6, right: x - 12 * scale + 34, bottom: 100 * scale + 74 } };
}

// 경로를 step 간격으로 나누고 진행 방향의 옆으로 shift(진행 비율) 만큼 옮긴다.
function sample(path, step, shift = () => 0) {
  const points = [], total = lengthOf(path) || 1;
  let walked = 0;
  path.slice(1).forEach((b, index) => {
    const a = path[index], d = distance(a, b), count = Math.max(1, Math.ceil(d / step));
    const nx = d ? -(b.y - a.y) / d : 0, ny = d ? (b.x - a.x) / d : 0;
    for (let j = 0; j < count; j++) {
      const t = j / count, side = shift((walked + d * t) / total);
      points.push({ x: a.x + (b.x - a.x) * t + nx * side, y: a.y + (b.y - a.y) * t + ny * side });
    }
    walked += d;
  });
  const a = path.at(-2) || path[0], b = path.at(-1), d = distance(a, b), side = shift(1);
  points.push({ x: b.x + (d ? -(b.y - a.y) / d : 0) * side, y: b.y + (d ? (b.x - a.x) / d : 0) * side });
  return points;
}
function part(path, from, to) {
  const points = sample(path, 3);
  return points.slice(Math.floor(points.length * from), Math.max(Math.floor(points.length * from) + 2, Math.ceil(points.length * to)));
}
function simplify(points, limit) {
  const a = points[0], b = points.at(-1), length = distance(a, b);
  let far = 0, index = 0;
  points.slice(1, -1).forEach((p, i) => {
    const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2)) : 0;
    const offset = distance(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    if (offset > far) { far = offset; index = i + 1; }
  });
  if (far <= limit) return [a, b];
  return simplify(points.slice(0, index + 1), limit).slice(0, -1).concat(simplify(points.slice(index), limit));
}
// 한 손짓 지그재그. sloppy 면 줄 끝을 바로 잇는 W 모양(줄마다 기울어짐), 아니면 반듯한 줄.
function zigzag(area, gap, vertical = false, sloppy = false) {
  const points = [];
  const [from, to] = vertical ? [area.left, area.right] : [area.top, area.bottom];
  let flip = false;
  for (let at = from; at <= to; at += gap, flip = !flip) {
    const ends = vertical ? [{ x: at, y: area.top }, { x: at, y: area.bottom }] : [{ x: area.left, y: at }, { x: area.right, y: at }];
    if (sloppy) points.push(ends[flip ? 1 : 0]);
    else points.push(...(flip ? ends.reverse() : ends));
  }
  return sample(points, 6);
}
function spiral(area) {
  const points = [], cx = (area.left + area.right) / 2, cy = (area.top + area.bottom) / 2, reach = Math.hypot(area.right - cx, area.bottom - cy);
  for (let r = 4, a = 0; r < reach; a += 6 / Math.max(6, r), r = 4 + a * 14 / (2 * Math.PI)) {
    points.push({ x: Math.max(area.left, Math.min(area.right, cx + r * Math.cos(a))), y: Math.max(area.top, Math.min(area.bottom, cy + r * Math.sin(a))) });
  }
  return points;
}
// 씨앗이 고정된 마구 긋기: 글자 상자 안에서 방향을 조금씩 틀며 돌아다닌다.
function wander(area, steps) {
  let seed = 12345, x = (area.left + area.right) / 2, y = (area.top + area.bottom) / 2, angle = 0;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const points = [{ x, y }];
  for (let i = 0; i < steps; i++) {
    angle += (random() - .5) * 1.6;
    x += Math.cos(angle) * 6; y += Math.sin(angle) * 6;
    if (x < area.left || x > area.right) { angle = Math.PI - angle; x = Math.max(area.left, Math.min(area.right, x)); }
    if (y < area.top || y > area.bottom) { angle = -angle; y = Math.max(area.top, Math.min(area.bottom, y)); }
    points.push({ x, y });
  }
  return points;
}

// 따라 쓴 경우: 아이가 화살표 순서대로 대충 비슷하게 쓴다. 손을 떼지 않아도 화살표가 끝까지 가야 한다(자동 통과).
const FOLLOWED = {
  '그대로': ({ paths }) => paths.map(path => sample(path, 3)),
  '허용 폭의 0.7배 왼쪽으로 비껴서': ({ paths, limits }) => paths.map(path => sample(path, 3, () => limits.tolerance * .7)),
  '허용 폭의 0.7배 오른쪽으로 비껴서': ({ paths, limits }) => paths.map(path => sample(path, 3, () => -limits.tolerance * .7)),
  '삐뚤빼뚤': ({ paths, limits }) => paths.map(path => sample(path, 3, t => Math.min(limits.tolerance * .8, lengthOf(path) * .2) * Math.sin(t * lengthOf(path) / 22))),
  // 작은 글자는 허용 폭 두 배가 글자 크기와 맞먹어 낙서와 같아진다. 벗어나는 거리는 글자 14단위까지만 본다.
  '획 가운데서 허용 폭 두 배(글자 14단위까지)만큼 벗어났다 돌아와서': ({ paths, limits, scale }) => paths.map(path => sample(path, 3, t => t > .35 && t < .55 && lengthOf(path) > limits.tolerance * 3 ? Math.min(limits.tolerance * 2, 14 * scale) : 0)),
  // 아이폰 크기의 40px 남짓한 짧은 획은 손가락 자리 한 칸이 획의 5분의 1이라, 건너뛸 수 있는 35%보다 넉넉히 적게 빼먹는다.
  '획마다 조금 늦게 시작하고 일찍 떼며': ({ paths }) => paths.map((path, index) => part(path, .06, index === paths.length - 1 ? 1 : .86)),
  '모서리를 둥글게 질러서': ({ paths }) => paths.map(path => sample(simplify(path, (distance(paths[0][0], paths[0].at(-1)) || 1) * .04), 3)),
  '빠르게(손가락 자리가 드문드문)': ({ paths }) => paths.map(path => simplify(path, 2))
};
// 순서·방향만 바꿔 쓴 경우: 화살표는 끝까지 가지 않지만 「다 썼어요」로 통과한다.
const REORDERED = {
  '획 순서를 거꾸로': ({ paths }) => paths.slice().reverse().map(path => sample(path, 3)),
  '획 방향을 거꾸로': ({ paths }) => paths.map(path => sample(path.slice().reverse(), 3))
};
// 낙서: 화살표가 끝까지 가서도 안 되고 「다 썼어요」로도 통과하면 안 된다.
// 작은 글자를 빽빽하게 덮는 마구 긋기만은 화살표가 끝까지 갈 수 있지만(허용 폭이 글자를 다 덮는다) 벗어남으로 걸러 초록이 되지 않는다.
const SCRIBBLES = {
  '점만 찍기': ({ paths }) => paths.map(path => [path[0]]),
  '가로 한 줄': ({ pad }) => [sample([{ x: pad.left, y: (pad.top + pad.bottom) / 2 }, { x: pad.right, y: (pad.top + pad.bottom) / 2 }], 6)],
  '대각선 한 줄': ({ pad }) => [sample([{ x: pad.left, y: pad.top }, { x: pad.right, y: pad.bottom }], 6)],
  '칸 전체 성긴 지그재그': ({ pad }) => [zigzag(pad, (pad.bottom - pad.top) * .05)],
  '칸 전체 가로 칠하기': ({ pad }) => [zigzag(pad, 12)],
  '칸 전체 세로 칠하기': ({ pad }) => [zigzag(pad, 12, true)],
  '칸 전체 가로세로 칠하기': ({ pad }) => [zigzag(pad, 12), zigzag(pad, 12, true)],
  '칸 전체 소용돌이': ({ pad }) => [spiral(pad)],
  '글자 위 가로 칠하기': ({ letterBox }) => [zigzag(letterBox, 10)],
  '글자 위 세로 칠하기': ({ letterBox }) => [zigzag(letterBox, 10, true)],
  '글자 위 가로세로 칠하기': ({ letterBox }) => [zigzag(letterBox, 10), zigzag(letterBox, 10, true)],
  '글자 위 W 모양 지그재그': ({ letterBox }) => [zigzag(letterBox, 14, false, true)],
  '글자 위 세로 W 모양 지그재그': ({ letterBox }) => [zigzag(letterBox, 14, true, true)],
  '글자 위 마구 긋기': ({ letterBox }) => [wander(letterBox, 1500)]
};

// 연습장 follow() 와 같은 방식으로 손짓을 진행기에 넣는다.
function write(placed, gestures) {
  const tracker = createTracker(placed.paths, placed.limits);
  for (const points of gestures) {
    if (tracker.progress.complete) break;
    tracker.begin(points[0]);
    for (let i = 1; i < points.length && !tracker.progress.complete; i++) {
      const from = points[i - 1], to = points[i];
      const before = tracker.progress.strokeIndex, steps = Math.min(128, Math.ceil(distance(from, to) / placed.limits.sampleStep));
      for (let j = 1; j <= steps && tracker.progress.strokeIndex === before; j++) tracker.move({ x: from.x + (to.x - from.x) * j / steps, y: from.y + (to.y - from.y) * j / steps });
    }
    tracker.end();
  }
  const auto = tracker.progress.complete;
  return { auto, arrow: tracker.progress, ...judge(placed.paths, gestures, { ...placed.limits, complete: auto }) };
}
const each = run => { for (const word of WORDS) for (const scale of SCALES) run(word, scale, layout(word, scale)); };
const soft = Boolean(process.env.TRACING_JUDGE_REPORT);
const report = soft ? (...values) => console.log(...values) : () => {};
// 숫자를 볼 때는 실패해도 끝까지 돈다.
const check = soft ? { ok() {}, equal() {} } : assert;

test('판정 기준 숫자가 상수로 드러나 있다', () => {
  assert.equal(TRACE_COVERAGE, .65);
  assert.equal(OFF_LIMIT, .5);
});

for (const [name, make] of Object.entries(FOLLOWED)) {
  test('따라 쓴 경우 — ' + name + ': 화살표가 끝까지 가고 통과한다', () => each((word, scale, placed) => {
    const result = write(placed, make(placed));
    report(name, word, scale, result.auto, result.pass, result.off.toFixed(2), result.arrow.strokeIndex + '/' + result.arrow.strokeCount);
    check.ok(result.auto, `${word} ×${scale}: 화살표가 ${result.arrow.strokeIndex + 1}획 ${Math.round(result.arrow.progress * 100)}%에서 멈춤`);
    check.ok(result.pass, `${word} ×${scale}: 벗어남 ${result.off.toFixed(2)}`);
  }));
}
for (const [name, make] of Object.entries(REORDERED)) {
  test('따라 쓴 경우 — ' + name + ': 「다 썼어요」로 통과한다', () => each((word, scale, placed) => {
    const result = write(placed, make(placed));
    report(name, word, scale, result.auto, result.pass, result.off.toFixed(2));
    check.ok(result.pass, `${word} ×${scale}: followed ${result.followed}, 벗어남 ${result.off.toFixed(2)}`);
  }));
}
for (const [name, make] of Object.entries(SCRIBBLES)) {
  test('낙서 — ' + name + ': 통과하지 않는다', () => each((word, scale, placed) => {
    const result = write(placed, make(placed));
    report(name, word, scale, result.auto, result.pass, result.off.toFixed(2), result.followed ? 'F' : '');
    if (name !== '글자 위 마구 긋기') check.equal(result.auto, false, `${word} ×${scale}: 낙서로 화살표가 끝까지 감`);
    check.equal(result.pass, false, `${word} ×${scale}: 낙서가 통과함 (벗어남 ${result.off.toFixed(2)})`);
  }));
}

test('글자를 제대로 따라 쓴 뒤 글자 밖에 낙서를 더하면 통과하지 않는다', () => each((word, scale, placed) => {
  const traced = placed.paths.map(path => sample(path, 3));
  assert.ok(judge(placed.paths, traced, { ...placed.limits, complete: true }).pass);
  const result = judge(placed.paths, [...traced, zigzag(placed.pad, 12)], { ...placed.limits, complete: true });
  assert.ok(result.off > OFF_LIMIT, `${word} ×${scale}: 벗어남 ${result.off.toFixed(2)}`);
  assert.equal(result.pass, false);
}));
