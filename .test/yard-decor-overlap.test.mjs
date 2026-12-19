import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame, readPng } from './yard-board-fit/pixels.mjs';

// 마을 카드 그림과 마당 바닥 장식이 서로 포개지거나 버튼에 가려지지 않는다(2026-12-19, docs/qa/yard-decor-overlap).
// 32px 칸이 아니라 소품 그림에서 실제로 보이는 도트 범위로 잰다.
const Y = loadGame([], 3).YardScene;

// 그림 칸(size×size)마다 보이는 도트 범위. left 부터 count 칸.
function visibleCells(file, size, count, left = 0, top = 0) {
  const { channels, rows } = readPng(file);
  assert.equal(channels, 4, file + ' 는 투명한 그림이어야 한다');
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
const plain = value => JSON.parse(JSON.stringify(value));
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
// 연못·항구·기차·구름과 2~4세대 마을은 장식이 바닥 그림 안에 있다(.test/yard-board-fit.test.mjs 가 잰다).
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
  .concat(range(900, 1024).map(height => [768, height, {}]), range(640, 768).map(height => [1024, height, {}]))
  .concat([[844, 390], [667, 331], [932, 430], [1180, 820], [820, 1180], [1366, 1024]].map(([width, height]) => [width, height, {}]), [[844, 390, { left: 59, right: 59, bottom: 21 }]]);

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
      // 바닥 그림에 있는 나무·웅덩이·쿠키와도 겹치지 않는다.
      const things = props ? plain(Y.boardObstacles(layout, id)).filter(thing => !thing.soft) : [];
      const hit = boxes.find(box => things.some(thing => overlaps(box, thing)));
      assert.ok(!hit, `${id} ${width}×${height}: 바닥 그림의 물건에 겹친 장식 ${JSON.stringify(hit)}`);
    }
  }
});

test('마을 카드: 세미 님 아이폰(카드 그림 240×152)을 포함해 모든 카드 높이에서 장식 셋이 겹치지 않는다', () => {
  for (const height of range(140, 360)) {
    const layout = Y.yardLayout(240, height, { top: -60 });
    for (const { id, props } of Y.THEMES) {
      if (!props) continue;
      const boxes = seenProps(id, layout, layout.scale, { size: 32 * layout.scale, limit: 3, blocked: Y.boardObstacles(layout, id, []) });
      assert.equal(boxes.length, 3);
      assert.equal(firstOverlap(boxes), null, `${id} 카드 높이 ${height}: 장식끼리 겹침`);
      assert.ok(!boxes.some(box => plain(Y.boardObstacles(layout, id, [])).filter(thing => !thing.soft).some(thing => overlaps(box, thing))), `${id} 카드 높이 ${height}: 바닥 그림의 물건에 겹친 장식`);
    }
  }
});
