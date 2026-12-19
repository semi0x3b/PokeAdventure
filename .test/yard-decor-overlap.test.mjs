import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';

// 마을 카드 그림과 마당 바닥 장식이 서로 포개지거나 버튼에 가려지지 않는다(2026-12-19, docs/qa/yard-decor-overlap).
// 32px 칸이 아니라 소품 그림에서 실제로 보이는 도트 범위로 잰다.
const context = vm.createContext({ window: {} });
for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/yard.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const Y = context.window.YardScene;

// 8비트 RGBA PNG 의 칸(size×size)마다 보이는 도트 범위. left 부터 count 칸.
function visibleCells(file, size, count, left = 0, top = 0) {
  const bytes = fs.readFileSync(file);
  const width = bytes.readUInt32BE(16);
  assert.deepEqual([...bytes.subarray(24, 29)], [8, 6, 0, 0, 0], file + ' 는 8비트 RGBA 여야 한다');
  const packed = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') packed.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  }
  const raw = zlib.inflateSync(Buffer.concat(packed));
  const stride = width * 4;
  const rows = [];
  for (let at = 0; at < raw.length; at += stride + 1) {
    const row = Buffer.from(raw.subarray(at + 1, at + 1 + stride));
    const above = rows.at(-1) || Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x < 4 ? 0 : row[x - 4], b = above[x], c = x < 4 ? 0 : above[x - 4];
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      row[x] += [0, a, b, (a + b) >> 1, paeth][raw[at]];
    }
    rows.push(row);
  }
  return Array.from({ length: count }, (_, cell) => {
    const seen = { left: size, top: size, right: 0, bottom: 0 };
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!rows[top + y][(left + cell * size + x) * 4 + 3]) continue;
      seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x + 1);
      seen.top = Math.min(seen.top, y); seen.bottom = Math.max(seen.bottom, y + 1);
    }
    return seen;
  });
}
const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > .9 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .9;
const seenCells = Object.fromEntries(Y.THEMES.filter(theme => theme.props).map(theme => [theme.id, visibleCells(Y.propSheet(theme.id), 32, theme.props)]));
function seenProps(id, layout, scale, options) {
  return Y.propsFor(id, layout, options).map(prop => {
    const seen = seenCells[id][prop.index];
    const left = prop.x - 16 * scale, top = prop.y - 32 * scale;
    return { left: left + seen.left * scale, right: left + seen.right * scale, top: top + seen.top * scale, bottom: top + seen.bottom * scale };
  });
}
function firstOverlap(boxes) {
  // 기기 픽셀로 맞추며 생기는 1px 미만 차이는 겹침이 아니다.
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) if (overlaps(boxes[a], boxes[b])) return [a, b];
  return null;
}

// 풀밭 마당은 흔들리는 데이지·풀 포기와 바닥에 그린 꽃을 함께 본다. 꽃은 보이는 도트보다 넓은 한 칸(16도트) 전체로 재므로 더 엄격하다.
// 나머지 10곳(연못·항구·기차·구름과 2~4세대)은 바닥이 한 장 그림이라 따로 놓는 장식이 없다.
function meadowBoxes(layout, controls) {
  const ground = Y.groundPlan(layout, 3, 'meadow', controls);
  const daisies = visibleCells('img/yard/plant.png', 16, 4);
  const [tuft] = visibleCells('img/yard/tileset-floor-detail.png', 16, 1, 48, 32);
  const daisy = { top: Math.min(...daisies.map(seen => seen.top)), bottom: Math.max(...daisies.map(seen => seen.bottom)) };
  const plants = Y.plantsFor(layout, ground.boxes).map(({ x, y }, index) => {
    const seen = index % 2 === 0 ? daisy : tuft;
    return { left: x, right: x + layout.tile, top: y + seen.top * layout.scale, bottom: y + seen.bottom * layout.scale };
  });
  const bushes = ground.boxes.slice(ground.flowers).filter(box => !box.soft);
  assert.ok(plants.length >= 3 && !plants.some(plant => bushes.some(box => overlaps(plant, box))), `풀밭 ${layout.width}×${layout.height}: 덤불에 겹친 풀`);
  return [...plants, ...ground.boxes.slice(0, ground.flowers).filter(flower => flower.top < layout.height)];
}

// 폰 세로(주소창이 접힘·펴짐, 노치 있음·없음)와 아이패드. 높이는 주소창이 움직이는 동안의 값까지 모두 본다.
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const SCREENS = [390, 393, 402, 430].flatMap(width => range(640, 932).map(height => [width, height, {}]))
  .concat([[390, 844], [393, 852], [402, 874], [430, 932]].map(([width, height]) => [width, height, { top: 59, bottom: 34 }]))
  .concat(range(900, 1024).map(height => [768, height, {}]), range(640, 768).map(height => [1024, height, {}]));

test('마당 25곳: 바닥 장식이 서로 겹치지 않고 위쪽 이름 줄·아래 버튼에 가려지지 않는다', () => {
  assert.equal(Y.THEMES.length, 25);
  for (const [width, height, safe] of SCREENS) {
    const layout = Y.yardLayout(width, height, safe);
    const controls = Y.controlBoxes(layout);
    for (const { id, props } of Y.THEMES) {
      const boxes = props ? seenProps(id, layout, layout.scale - 1) : id === 'meadow' ? meadowBoxes(layout, controls) : [];
      if (props) assert.ok(boxes.length >= 4, `${id} ${width}×${height}: 장식을 빼지 않는다`);
      assert.equal(firstOverlap(boxes), null, `${id} ${width}×${height}: 장식끼리 겹침`);
      assert.ok(!boxes.some(box => controls.some(control => overlaps(box, control))), `${id} ${width}×${height}: 버튼에 가려진 장식`);
    }
  }
});

test('마을 카드: 세미 님 아이폰(카드 그림 240×152)을 포함해 모든 카드 높이에서 장식 셋이 겹치지 않는다', () => {
  for (const height of range(140, 360)) {
    const layout = Y.yardLayout(240, height, { top: -60 });
    for (const { id, props } of Y.THEMES) {
      if (!props) continue;
      const boxes = seenProps(id, layout, layout.scale, { size: 32 * layout.scale, limit: 3, blocked: [] });
      assert.equal(boxes.length, 3);
      assert.equal(firstOverlap(boxes), null, `${id} 카드 높이 ${height}: 장식끼리 겹침`);
    }
  }
});

test('아이패드 미니 세로(768×1024)의 카드와 마당 장식 자리는 고치기 전 그대로다', () => {
  const spots = (layout, options) => JSON.stringify(Y.propsFor('doll', layout, options).map(({ index, x, y }) => [index, x, y]));
  assert.equal(spots(Y.yardLayout(768, 1024)), '[[0,232,602],[1,212,815],[2,175,280],[3,600,191],[4,676,407],[5,342,396],[0,344,891]]');
  assert.equal(spots(Y.yardLayout(240, 282, { top: -60 }), { size: 64, limit: 3, blocked: [] }), '[[0,36,80],[1,93,214],[2,171,214]]');
});
