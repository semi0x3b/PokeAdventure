import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';

// 연못·항구·기차·구름 마을의 바닥 그림 속 물건이 반쪽으로 잘리거나 버튼에 가려지지 않는다(2026-12-19, docs/qa/yard-board-fit).
// 자리 계산(boardView)을 믿지 않고 drawGround 가 실제로 그린 조각에서 그림의 줄·칸이 화면 어디에 놓였는지 되짚는다.
const context = vm.createContext({ window: {} });
for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/yard.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const Y = context.window.YardScene;
const WIDTH = 160, HEIGHT = 256;
const IDS = ['pond', 'harbor', 'train', 'cloud'];
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

function draw(id, layout, ratio) {
  const calls = [];
  const canvas = { getContext: () => ({ setTransform() {}, drawImage(image, ...numbers) { calls.push([image.name, ...numbers]); } }) };
  const { unit } = Y.drawGround(canvas, { board: { name: 'board', width: WIDTH, height: HEIGHT }, nature: { name: 'nature' } }, layout, ratio, id);
  // 화면의 도트 줄·칸마다 놓인 원본 줄·칸
  const rows = [], columns = [];
  for (const [name, sx, sy, sw, sh, dx, dy, dw, dh] of calls) {
    assert.deepEqual([dw, dh], [sw * unit, sh * unit], '도트는 늘 같은 크기의 정사각형');
    if (name !== 'board') continue;
    for (let step = 0; step < sw; step++) columns[dx / unit + step] = sx + step;
    for (let step = 0; step < sh; step++) rows[dy / unit + step] = sy + step;
  }
  return { unit, rows, columns, mends: calls.filter(([name]) => name === 'nature'), calls };
}
// 원본 [from, to) 가 화면에 끊김 없이 놓인 첫 자리. 가운데 도트를 찾아 양쪽으로 이어 본다. 없으면 null, 끊겼으면 NaN.
function placed(line, from, to, length) {
  const middle = Math.floor((from + to) / 2);
  const at = line.indexOf(middle);
  if (at < 0) return null;
  const start = at - middle + from;
  for (let source = Math.max(0, from); source < Math.min(length, to); source++) if (line[start + source - from] !== source) return NaN;
  return start;
}
function problems(id, width, height, safe, ratio) {
  const layout = Y.yardLayout(width, height, safe);
  const { unit, rows, columns } = draw(id, layout, ratio);
  const dot = unit / ratio;
  const board = Y.BOARDS[id];
  const controls = board.underControls ? [] : Y.controlBoxes(layout).slice(0, 3);
  const found = [];
  let shown = 0;
  for (const [left, top, right, bottom] of board.things) {
    const name = `${id} ${width}×${height} 물건(${left},${top})`;
    const x = placed(columns, left, right, WIDTH), y = placed(rows, top, bottom, HEIGHT);
    if (y === null && width > height && !rows.slice(0, Math.floor(height / dot)).includes(top)) continue; // 가로 화면: 아래쪽 물건이 통째로 화면 밖
    if (!Number.isInteger(x) || !Number.isInteger(y)) { found.push(name + ' 이 잘렸다'); continue; }
    const box = { left: x * dot, right: (x + right - left) * dot, top: y * dot, bottom: (y + bottom - top) * dot };
    if (width > height && box.top >= height) continue;
    shown++;
    if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) found.push(name + ' 이 화면 끝에서 잘렸다');
    if (controls.some(control => box.left < control.right && box.right > control.left && box.top < control.bottom && box.bottom > control.top)) found.push(name + ' 이 버튼에 가려졌다');
  }
  return { found, shown, dot };
}

const PHONES = [390, 393, 402, 430].flatMap(width => range(640, 932).map(height => [width, height, {}, 3]))
  .concat([[390, 844], [393, 852], [402, 874], [430, 932]].map(([width, height]) => [width, height, { top: 59, bottom: 34 }, 3]));
const LANDSCAPE = [667, 740, 844, 874, 932].flatMap(width => range(331, 430).map(height => [width, height, {}, 3]))
  .concat([[844, 390], [874, 402], [932, 430]].map(([width, height]) => [width, height, { left: 59, right: 59, bottom: 21 }, 3]));
const TABLETS = range(900, 1023).map(height => [768, height, {}, 2]).concat(range(640, 768).map(height => [1024, height, {}, 2]));

test('판 그림 속 물건 상자(things)가 그림의 검은 테두리 도트를 빠짐없이 담는다', () => {
  for (const id of ['pond', 'harbor', 'train']) {
    const bytes = fs.readFileSync(`img/yard/board-${id}.png`);
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20), ...bytes.subarray(24, 29)], [WIDTH, HEIGHT, 8, 2, 0, 0, 0]);
    const packed = [];
    for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
      if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') packed.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
    }
    const raw = zlib.inflateSync(Buffer.concat(packed));
    const stride = WIDTH * 3;
    let above = Buffer.alloc(stride), outlines = 0;
    for (let y = 0; y < HEIGHT; y++) {
      const at = y * (stride + 1);
      const row = Buffer.from(raw.subarray(at + 1, at + 1 + stride));
      for (let x = 0; x < stride; x++) {
        const a = x < 3 ? 0 : row[x - 3], b = above[x], c = x < 3 ? 0 : above[x - 3];
        const p = a + b - c;
        const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
        row[x] += [0, a, b, (a + b) >> 1, paeth][raw[at]];
      }
      for (let x = 0; x < WIDTH; x++) {
        if (row.toString('hex', x * 3, x * 3 + 3) !== '141b1b') continue;
        outlines++;
        assert.ok(Y.BOARDS[id].things.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom), `${id} 테두리 도트 (${x},${y}) 가 어느 상자에도 없다`);
      }
      above = row;
    }
    assert.ok(outlines > 600, id);
  }
});

test('폰 세로: 물건이 모두 온전히 보이고 이름 줄·아래 버튼에 가려지지 않는다', () => {
  for (const id of IDS) for (const screen of PHONES) {
    const { found, shown, dot } = problems(id, ...screen);
    assert.deepEqual(found, []);
    assert.equal(shown, Y.BOARDS[id].things.length);
    assert.ok(dot >= 2, `${id} ${screen[0]}×${screen[1]}: 바닥 도트가 포켓몬 도트(2px)보다 작다`);
  }
});

test('폰 가로·높이가 낮은 아이패드: 잘리거나 가려진 물건이 없다', () => {
  for (const id of IDS) for (const screen of [...LANDSCAPE, ...TABLETS]) {
    const { found, shown } = problems(id, ...screen);
    assert.deepEqual(found, []);
    assert.ok(shown >= Math.min(3, Y.BOARDS[id].things.length), `${id} ${screen[0]}×${screen[1]}: 보이는 물건 ${shown}`);
  }
});

test('연못 마을: 원본에서 잘려 있던 나무 다섯 그루를 같은 자리의 온전한 그림으로 잇는다', () => {
  for (const [width, height] of [[390, 664], [390, 844], [844, 390]]) {
    const { unit, rows, columns, mends } = draw('pond', Y.yardLayout(width, height), 3);
    const left = columns.indexOf(80) - 80, top = rows.indexOf(100) - 100;
    assert.deepEqual(mends.map(([, sx, sy, sw, sh, dx, dy]) => [sx, sy, sw, sh, dx / unit - left, dy / unit - top]), JSON.parse(JSON.stringify(Y.BOARDS.pond.mends)));
  }
});

test('아이패드 미니 세로(768×1024)의 바닥은 고치기 전 그대로다', () => {
  for (const id of IDS) {
    const { unit, calls } = draw(id, Y.yardLayout(768, 1024), 2);
    assert.equal(unit, 8);
    assert.deepEqual(calls.sort((a, b) => a[5] - b[5]), [['board', 0, 0, 16, 256, 0, 0, 128, 2048], ['board', 0, 0, 160, 256, 128, 0, 1280, 2048], ['board', 144, 0, 16, 256, 1408, 0, 128, 2048]]);
  }
});
