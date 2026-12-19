import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';

export function loadGame(files, ratio) {
  const context = vm.createContext({ window: { devicePixelRatio: ratio } });
  for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/data/yard-boards.js', 'js/yard.js', ...files]) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
  return context.window;
}

// 8비트 RGB·RGBA PNG → { width, height, channels, rows: [Buffer] }
export function readPng(file) {
  const bytes = fs.readFileSync(file);
  const [width, height, depth, color, , , interlace] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20), ...bytes.subarray(24, 29)];
  if (depth !== 8 || ![2, 6].includes(color) || interlace) throw new Error(file + ' 는 8비트 RGB·RGBA 여야 한다');
  const channels = color === 2 ? 3 : 4;
  const packed = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') packed.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  }
  const raw = zlib.inflateSync(Buffer.concat(packed));
  const stride = width * channels;
  const rows = [];
  let above = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    const row = Buffer.from(raw.subarray(at + 1, at + 1 + stride));
    for (let x = 0; x < stride; x++) {
      const a = x < channels ? 0 : row[x - channels], b = above[x], c = x < channels ? 0 : above[x - channels];
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      row[x] += [0, a, b, (a + b) >> 1, paeth][raw[at]];
    }
    rows.push(row);
    above = row;
  }
  return { width, height, channels, rows };
}

// drawGround 가 실제로 그린 조각을 차례대로 겹쳐, 화면 도트마다 그림의 어느 도트가 놓였는지 되짚는다(안 그린 도트는 -1).
export function drawnDots(Y, id, layout, ratio, controls, blocked) {
  const [boardWidth] = Y.boardSize(id);
  const calls = [];
  const canvas = { getContext: () => ({ setTransform() {}, drawImage(image, ...numbers) { calls.push(numbers); } }) };
  const { unit } = Y.drawGround(canvas, { board: {} }, layout, ratio, id, controls, blocked);
  const width = Math.ceil(Math.round(layout.width * ratio) / unit), height = Math.ceil(Math.round(layout.height * ratio) / unit);
  const sources = new Int32Array(width * height).fill(-1);
  for (const [sx, sy, sw, sh, dx, dy, dw, dh] of calls) {
    if (dw !== sw * unit || dh !== sh * unit || dx % unit || dy % unit) throw new Error(`${id}: 도트가 정수배 정사각형이 아니다`);
    for (let y = 0; y < sh; y++) {
      const row = dy / unit + y;
      if (row < 0 || row >= height) continue;
      for (let x = 0; x < sw; x++) {
        const column = dx / unit + x;
        if (column >= 0 && column < width) sources[row * width + column] = (sy + y) * boardWidth + sx + x;
      }
    }
  }
  return { unit, dot: unit / ratio, width, height, sources, boardWidth };
}

// holes: 그 상자에서 일부러 덮은 자리(달리기에서 빼는 흙길). 세지 않는다.
// 화면에 놓인 물건 상자 [왼, 위, 오른, 아래] 하나하나: 온전하면 boxes(CSS px), 조각만 남았으면 halves(화면 도트 자리).
export function placedThings({ dot, width, height, sources, boardWidth }, [left, top, right, bottom], holes = []) {
  const inHole = (x, y) => holes.some(([l, t, r, b]) => x >= l && x < r && y >= t && y < b);
  let full = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if (!inHole(x, y)) full++;
  const straight = new Map(), mirrored = new Map();
  const dots = [];
  for (let at = 0; at < sources.length; at++) {
    if (sources[at] < 0) continue;
    const sx = sources[at] % boardWidth;
    if (sx < left || sx >= right) continue;
    const sy = Math.floor(sources[at] / boardWidth);
    if (sy < top || sy >= bottom || inHole(sx, sy)) continue;
    const x = at % width, y = Math.floor(at / width) - (sy - top);
    const plain = `${x - (sx - left)},${y}`, flipped = `${x - (right - 1 - sx)},${y}`;
    straight.set(plain, (straight.get(plain) || 0) + 1);
    mirrored.set(flipped, (mirrored.get(flipped) || 0) + 1);
    dots.push([at, plain, flipped]);
  }
  const boxes = [...new Set([...straight, ...mirrored].filter(([, count]) => count === full).map(([key]) => key))].map(key => {
    const [x, y] = key.split(',').map(Number);
    return { left: x * dot, top: y * dot, right: (x + right - left) * dot, bottom: (y + bottom - top) * dot };
  });
  const halves = dots.filter(([, plain, flipped]) => straight.get(plain) !== full && mirrored.get(flipped) !== full).map(([at]) => [at % width, Math.floor(at / width)]);
  return { boxes, halves };
}
export const overlaps = (a, b, slack = .01) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack;
