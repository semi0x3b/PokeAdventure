import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const file = new URL('../js/guided-tracing.js', import.meta.url);
const sandbox = {};
vm.createContext(sandbox);
if (fs.existsSync(file)) vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox);
const tracker = (...args) => sandbox.GuidedTracingPad.createTracker(...args);
const p = (x, y = 0) => ({ x, y });
const line = [p(0), p(100)];
function trace(target, points) {
  target.begin(points[0]);
  for (const point of points.slice(1)) target.move(point);
  target.end();
}

test('현재 획의 시작부터 따라 쓸 때 화살표가 실제 입력 위치로 전진한다', () => {
  const target = tracker([line], { tolerance: 5 });
  target.begin(p(0));
  target.move(p(10));
  assert.equal(target.progress.marker.x, 10);
  assert.equal(target.progress.progress, .1);
  assert.equal(target.progress.complete, false);
});

test('끝점을 꼭 찍지 않아도 마지막 12%·최대16px 안이면 다음 획으로 간다', () => {
  const target = tracker([line, [p(0, 20), p(100, 20)]], { tolerance: 24, maxStep: 36 });
  trace(target, Array.from({ length: 18 }, (_, i) => p(i * 5)));
  assert.equal(target.progress.strokeIndex, 0);
  trace(target, [p(85), p(89)]);
  assert.equal(target.progress.strokeIndex, 1);
  assert.equal(target.progress.marker.y, 20);
  const long = tracker([[p(0), p(300)]], { tolerance: 24, maxStep: 36 });
  trace(long, Array.from({ length: 29 }, (_, i) => p(i * 10)));
  assert.equal(long.progress.complete, false, '긴 획의 20px 남은 상태는 아직 아님');
  trace(long, [p(280), p(285)]);
  assert.equal(long.progress.complete, true);
});

test('짧은 점획은 시작점을 누르거나 반만 그어서는 끝나지 않는다', () => {
  const dot = tracker([[p(0), p(2)]], { tolerance: 24, maxStep: 36 });
  trace(dot, [p(0), p(0)]);
  assert.equal(dot.progress.complete, false);
  trace(dot, [p(0), p(1)]);
  assert.equal(dot.progress.complete, false);
  trace(dot, [p(1), p(1.9)]);
  assert.equal(dot.progress.complete, true);
});

test('꺾이는 지점에 도착한 화살표는 다음 선의 방향을 가리킨다', () => {
  const target = tracker([[p(0), p(10), p(10, 20)]], { tolerance: 5 });
  target.begin(p(0));
  target.move(p(5));
  target.move(p(10));
  assert.equal(target.progress.marker.x, 10);
  assert.equal(target.progress.marker.y, 0);
  assert.equal(target.progress.marker.angle, Math.PI / 2);
});

test('중간과 끝에서 시작하거나 끝으로 순간이동하면 전진하지 않는다', () => {
  const target = tracker([line], { tolerance: 5 });
  trace(target, [p(70), p(80), p(100)]);
  assert.equal(target.progress.progress, 0);
  trace(target, [p(0), p(100)]);
  assert.equal(target.progress.progress, 0);
});

test('벗어나거나 역방향으로 써도 진행이 늘지 않고 현재 위치에서 이어 쓴다', () => {
  const target = tracker([line], { tolerance: 5 });
  trace(target, [p(0), p(10), p(20)]);
  trace(target, [p(20), p(15), p(10)]);
  assert.equal(target.progress.marker.x, 20);
  trace(target, [p(20), p(25, 20), p(35, 20), p(40)]);
  assert.equal(target.progress.marker.x, 20);
  trace(target, [p(20), p(30)]);
  assert.equal(target.progress.marker.x, 30);
});

test('손을 떼도 유지하며 끝까지 쓰면 다음 획 시작점으로 이동한다', () => {
  const target = tracker([{ points: line, glyphIndex: 0 }, { points: [p(20, 20), p(20, 40)], glyphIndex: 1 }], { tolerance: 5 });
  trace(target, [p(0), p(10), p(20)]);
  assert.equal(target.progress.progress, .2);
  trace(target, Array.from({ length: 9 }, (_, i) => p(20 + i * 10)));
  assert.equal(target.progress.strokeIndex, 1);
  assert.equal(target.progress.glyphIndex, 1);
  assert.equal(target.progress.marker.x, 20);
  assert.equal(target.progress.marker.y, 20);
  trace(target, [p(20, 20), p(20, 30), p(20, 40)]);
  assert.equal(target.progress.complete, true);
  assert.equal(target.progress.progress, 1);
});

test('닫힌 획의 시작과 끝이 같아도 한 바퀴를 실제 순서대로 써야 한다', () => {
  const square = [p(0), p(20), p(20, 20), p(0, 20), p(0)];
  const target = tracker([square], { tolerance: 3 });
  trace(target, [p(0), p(0, 5), p(0)]);
  assert.equal(target.progress.complete, false);
  target.reset();
  const points = [p(0), p(5), p(10), p(15), p(20), p(20, 5), p(20, 10), p(20, 15), p(20, 20), p(15, 20), p(10, 20), p(5, 20), p(0, 20), p(0, 15), p(0, 10), p(0, 5), p(0)];
  trace(target, points);
  assert.equal(target.progress.complete, true);
});

test('교차점에서 나중 구간으로 건너뛸 수 없다', () => {
  const target = tracker([[p(0), p(40, 40), p(0, 40), p(40)]], { tolerance: 3 });
  trace(target, [p(0), p(4, 4), p(8, 8), p(12, 12), p(16, 16), p(20, 20)]);
  const before = target.progress.progress;
  trace(target, [p(20, 20), p(24, 16), p(28, 12)]);
  assert.equal(target.progress.progress, before);
});

test('지운 위치의 진행을 복원하고 빈 자료는 안전하게 완료 상태를 돌려준다', () => {
  const target = tracker([line], { tolerance: 5 });
  trace(target, Array.from({ length: 11 }, (_, i) => p(i * 10)));
  target.restore({ strokeIndex: 0, progress: .3 });
  assert.equal(target.progress.complete, false);
  assert.equal(target.progress.marker.x, 30);
  trace(target, [p(30), p(40)]);
  assert.equal(target.progress.progress, .4);
  assert.equal(tracker([]).progress.complete, true);
});

// Node에는 Canvas가 없으므로 여기서는 브라우저 자원 경계만 대역으로 둔다.
// 픽셀 채점과 실제 화면 비교는 브라우저 회귀에서 확인한다.
function environment() {
  const frames = new Map();
  const holes = [];
  const contexts = [];
  let frameId = 0;
  const context = () => new Proxy({
    getImageData: (_x, _y, width, height) => {
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      for (const hole of holes) for (let y = hole.y - 2; y <= hole.y + 2; y++) for (let x = hole.x - 2; x <= hole.x + 2; x++) {
        data[(Math.round(y) * width + Math.round(x)) * 4 + 3] = 0;
      }
      return { data };
    }
  }, { get: (object, key) => object[key] ?? (() => {}) });
  const makeCanvas = () => {
    const listeners = new Map();
    const ctx = context();
    ctx.images = [];
    ctx.drawImage = (...args) => ctx.images.push(args);
    ctx.lines = [];
    ctx.lineTo = (x, y) => ctx.lines.push({ x, y });
    contexts.push(ctx);
    return { width: 0, height: 0, style: {}, listeners, getContext: () => ctx,
      bounds: { left: 0, top: 0, width: 320, height: 200 },
      getBoundingClientRect() { return this.bounds; },
      addEventListener(type, handler) { listeners.set(type, handler); },
      removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); },
      emit(type, point, pointerId = 1) { listeners.get(type)?.({ type, clientX: point.x, clientY: point.y, pointerId, preventDefault() {} }); },
      setPointerCapture() {}, releasePointerCapture() {}
    };
  };
  const env = {
    document: { createElement: makeCanvas }, devicePixelRatio: 3,
    getComputedStyle: () => ({ getPropertyValue: () => '', fontFamily: 'sans-serif' }),
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
    StrokeLetters: { glyph: () => ({ strokes: [[p(0, 40), p(100, 40)]], advance: 100, kind: 'latin' }) }
  };
  vm.createContext(env);
  vm.runInContext(fs.readFileSync(file, 'utf8'), env);
  return { env, canvas: makeCanvas(), frames, holes, contexts };
}

test('보여 주기는 사용자 진행을 바꾸지 않으며 입력과 destroy에서 예약을 해제한다', () => {
  const { env, canvas, frames } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  pad.replay();
  assert.equal(frames.size, 1);
  assert.equal(pad.progress.progress, 0);
  canvas.emit('pointerdown', pad.progress.marker);
  assert.equal(frames.size, 0);
  assert.equal(canvas.width, 640);
  pad.replay();
  pad.destroy();
  assert.equal(frames.size, 0);
  assert.equal(canvas.listeners.size, 0);
});

test('회전하면 진행 위치와 잉크를 상대 좌표로 보존하며 pointercancel 뒤 입력을 멈춘다', () => {
  const { env, canvas } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', { x: start.x + 10, y: start.y });
  const progress = pad.progress.progress;
  assert.ok(progress > 0);
  canvas.emit('pointercancel', start);
  canvas.emit('pointermove', { x: start.x + 20, y: start.y });
  assert.equal(pad.progress.progress, progress);
  canvas.bounds.width = 640;
  canvas.bounds.height = 400;
  pad.resize();
  assert.equal(pad.progress.progress, progress);
  assert.equal(pad.progress.marker.x, (start.x + 10) * 2);
  assert.equal(pad.score().pass, false, '획 앞부분만 쓴 글자는 통과가 아니다');
  pad.clear();
  assert.equal(pad.progress.progress, 0);
  pad.destroy();
});

test('되돌리기는 마지막 손짓과 그 손짓의 진행만 지우고 전체 지우기는 처음으로 돌린다', () => {
  const { env, canvas } = environment();
  let notified = 0;
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a', onProgress: () => { notified++; } });
  const start = pad.progress.marker;
  const stroke = (from, to) => {
    canvas.emit('pointerdown', { x: start.x + from, y: start.y });
    canvas.emit('pointermove', { x: start.x + to, y: start.y });
    canvas.emit('pointerup', { x: start.x + to, y: start.y });
  };
  stroke(0, 30);
  const first = pad.progress.progress;
  stroke(30, 60);
  assert.equal(pad.strokes, 2);
  assert.ok(pad.progress.progress > first);
  pad.undo();
  assert.equal(pad.strokes, 1);
  assert.equal(pad.progress.progress, first, '화살표도 그 손짓 전 자리로');
  pad.undo();
  assert.equal(pad.strokes, 0);
  assert.equal(pad.progress.progress, 0);
  const before = notified;
  pad.undo();
  assert.equal(notified, before, '지울 손짓이 없으면 아무 일도 없다');
  stroke(0, 160);
  assert.ok(pad.progress.complete);
  assert.ok(pad.score().pass);
  pad.undo();
  assert.equal(pad.progress.complete, false, '다 쓴 뒤 되돌리면 판정도 처음으로');
  assert.equal(pad.score().pass, false);
  stroke(0, 60);
  pad.clear();
  assert.equal(pad.strokes, 0);
  assert.equal(pad.progress.progress, 0);
  assert.equal(pad.score().pass, false);
  pad.destroy();
});

// 안내는 가로세로 비율을 유지하므로 잉크도 글자 좌표로 이동해야 한다.
test('세로에서 낮은 가로로 회전해도 실제 잉크 끝이 화살표 위치에 붙는다', () => {
  const { env, canvas, contexts } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', { x: start.x + 10, y: start.y });
  canvas.emit('pointerup', { x: start.x + 10, y: start.y });
  const saved = pad.progress.progress;
  canvas.bounds = { left: 0, top: 0, width: 640, height: 150 };
  pad.resize();
  const ink = contexts.at(-1);
  const end = ink.lines.at(-1);
  assert.equal(pad.progress.progress, saved);
  assert.ok(Math.abs(end.x - pad.progress.marker.x) < .1, JSON.stringify({ end, marker: pad.progress.marker }));
  assert.ok(Math.abs(end.y - pad.progress.marker.y) < .1);
  pad.destroy();
});

test('같은 낱말이어도 계정이 달라지면 앞 아이의 잉크와 화살표를 가져오지 않는다', () => {
  const { env, canvas } = environment();
  const first = env.GuidedTracingPad.create(canvas, { text: 'a', owner: 'first' });
  const start = first.progress.marker;
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', { x: start.x + 10, y: start.y });
  canvas.emit('pointerup', start);
  first.destroy();
  const second = env.GuidedTracingPad.create(canvas, { text: 'a', owner: 'second' });
  assert.equal(second.strokes, 0);
  assert.equal(second.progress.progress, 0);
  second.destroy();
});

test('완성 직후나 채점 뒤 추가 획을 써도 다시 연 같은 낱말은 빈 연습장이다', () => {
  for (const extraStroke of [false, true]) {
    const { env, canvas } = environment();
    const first = env.GuidedTracingPad.create(canvas, { text: 'a', owner: 'first' });
    const start = first.progress.marker;
    canvas.emit('pointerdown', start);
    for (let offset = 10; offset <= 160; offset += 10) canvas.emit('pointermove', { x: start.x + offset, y: start.y });
    canvas.emit('pointerup', start);
    assert.ok(first.progress.complete);
    if (extraStroke) {
      assert.ok(first.score().pass);
      canvas.emit('pointerdown', start);
      canvas.emit('pointerup', start);
    }
    first.destroy();
    const second = env.GuidedTracingPad.create(env.document.createElement('canvas'), { text: 'a', owner: 'first' });
    assert.equal(second.strokes, 0);
    assert.equal(second.progress.complete, false);
    second.destroy();
  }
});

test('글씨 화면은 안내 옆에서도 실제 손가락 위치에 획을 그린다', () => {
  const { env, canvas, contexts } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', { x: start.x + 10, y: start.y });
  canvas.emit('pointerup', start);
  assert.ok(pad.progress.progress > 0);
  assert.equal(pad.strokes, 1, '채점·되돌리기용 입력 기록은 유지');
  assert.ok(contexts[0].images.some(([source]) => source.getContext('2d') === contexts.at(-1)), '실제 잉크 레이어를 화면에 그린다');
  pad.destroy();
});

test('안내선에서 조금 벗어나도 화살표가 손가락을 따라 전진한다', () => {
  const { env, canvas } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', { x: start.x, y: start.y + 15 });
  canvas.emit('pointermove', { x: start.x + 10, y: start.y + 15 });
  canvas.emit('pointerup', start);
  assert.ok(pad.progress.progress > 0);
  assert.equal(pad.progress.marker.y, start.y, '화살표는 안내 경로 위에 유지');
  pad.destroy();
});

test('어린이가 안내 옆 24px에서 시작해도 이어 쓰고 먼 곳으로 벗어나면 진행하지 않는다', () => {
  const { env, canvas } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', { x: start.x, y: start.y + 24 });
  canvas.emit('pointermove', { x: start.x + 10, y: start.y + 24 });
  assert.ok(pad.progress.progress > 0, '24px 흔들림도 전진');
  canvas.emit('pointerup', start);
  pad.clear();
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', { x: start.x + 70, y: start.y + 100 });
  assert.ok(pad.progress.progress < .3, '실제 이동 경로가 획을 벗어나면 진행을 멈춘다');
  pad.destroy();
});

test('빨리 쓸 때 한 화면에 모인 손가락 자리(getCoalescedEvents)를 모두 따라간다', () => {
  const { env, canvas } = environment();
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  const at = dx => ({ clientX: start.x + dx, clientY: start.y, pointerId: 1, preventDefault() {} });
  // 화면 한 번(1/60초)에 70px: 그사이 실제 손가락 자리 10개가 모여 온다. 예전에는 마지막 자리 하나만 봐서 순간이동으로 버렸다.
  const samples = Array.from({ length: 10 }, (_, i) => at((i + 1) * 7));
  canvas.emit('pointerdown', start);
  canvas.listeners.get('pointermove')({ ...samples.at(-1), getCoalescedEvents: () => samples });
  assert.ok(Math.abs(pad.progress.marker.x - (start.x + 70)) < 1, JSON.stringify(pad.progress.marker));
  canvas.emit('pointerup', start);
  pad.clear();
  // 중간 자리를 못 받은 브라우저에서도 관측된 두 입력점 사이 직선을 연속으로 쓴다.
  canvas.emit('pointerdown', start);
  canvas.listeners.get('pointermove')({ ...samples.at(-1), getCoalescedEvents: () => [] });
  assert.ok(Math.abs(pad.progress.marker.x - (start.x + 70)) < 1);
  pad.destroy();
});

test('중간 이동 이벤트 없이 손을 떼어도 끝 좌표까지 쓰며 두 번째 손가락은 무시한다', () => {
  const { env, canvas } = environment();
  let completions = 0;
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a', onProgress: progress => {
    if (progress.complete) completions++;
  } });
  const start = pad.progress.marker;
  const end = p(start.x + 160, start.y);
  canvas.emit('pointerdown', start);
  canvas.emit('pointermove', end, 2);
  canvas.emit('pointerup', end, 2);
  assert.equal(pad.progress.progress, 0);
  canvas.emit('pointerup', end);
  assert.equal(pad.progress.complete, true);
  assert.equal(completions, 1);
  pad.destroy();
});

test('꺾이는 획을 가로지르는 빠른 이동은 끝 좌표까지 왔더라도 완료하지 않는다', () => {
  const { env, canvas } = environment();
  env.StrokeLetters.glyph = () => ({ strokes: [[p(0, 10), p(0, 90), p(100, 90)]], advance: 100, kind: 'latin' });
  const pad = env.GuidedTracingPad.create(canvas, { text: 'a' });
  const start = pad.progress.marker;
  canvas.emit('pointerdown', start);
  canvas.emit('pointerup', p(start.x + 160, start.y + 128));
  assert.equal(pad.progress.complete, false);
  pad.destroy();
});
