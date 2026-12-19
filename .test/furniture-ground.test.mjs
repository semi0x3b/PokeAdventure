// 마당에서 가구는 마을 바닥에 바로 놓인다: 칸의 자리는 전과 같고, 겹치는 나무·꽃·장식은 사라지고, 버튼에 가리지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadGame, overlaps } from './yard-board-fit/pixels.mjs';

const windows = { 2: loadGame(['js/furniture.js'], 2), 3: loadGame(['js/furniture.js'], 3) };
const SCREENS = [[390, 664, 3], [390, 844, 3], [402, 716, 3], [844, 390, 3], [667, 331, 2], [768, 1024, 2], [768, 964, 2], [1024, 768, 2], [1024, 708, 2], [1180, 820, 2], [1366, 1024, 2]];
const themes = windows[2].YardScene.THEMES.map(theme => theme.id);
const BIG = 2000;

// 한 칸짜리 화분을 cell 칸에 놓았을 때의 그림 상자
function placedAt(game, layout, id, cell, item = 'planter') {
  const state = { furniture: { moves: { [item]: [1, id, cell] } } };
  return JSON.parse(JSON.stringify(game.FurnitureScene.placeInYard(layout, state, id, {})));
}
function open(id, [width, height, ratio]) {
  const game = windows[ratio];
  const layout = game.YardScene.yardLayout(width, height, {});
  game.YardScene.keepOnIsland(layout, id);
  return { game, layout, name: `${id} ${width}×${height}` };
}

test('놓은 가구의 칸은 1.17.0 과 같은 자리(구름 섬 둘은 섬 위)이고 버튼과 겹치지 않는다', () => {
  for (const id of themes) for (const screen of SCREENS) {
    const { game, layout, name } = open(id, screen);
    const { cell, left, top } = game.FurnitureScene.yardCells(layout);
    const island = id === 'cloud' || id === 'observatory';
    const view = island && game.YardScene.boardView(layout, screen[2], id);
    const dot = island && view.unit / screen[2];
    if (!island) {
      // 1.17.0 furniture.js yardPlot 의 식
      const { walk } = layout;
      const size = Math.max(1, Math.floor(Math.min((walk.right - walk.left) * .64 / 5, (walk.bottom - walk.top) * .67 / 5)));
      assert.deepEqual([cell, left, top], [size, Math.round((walk.left + walk.right - size * 4) / 2), Math.round(walk.top + (walk.bottom - walk.top - size * 5) * .44)], name);
    }
    for (const spot of game.GameRules.furnitureCells({ rows: 5, columns: 5 })) {
      const [box] = placedAt(game, layout, id, spot);
      assert.ok(box.left >= left + spot % 5 * cell && box.right <= left + (spot % 5 + 1) * cell, name);
      // 구름 섬의 밝은 윗면: 그림의 36~124 열, 44~204 줄
      if (island) {
        const seen = [box.left / dot + view.left, box.right / dot + view.left, box.top / dot + view.top, box.bottom / dot + view.top];
        assert.ok(seen[0] >= 34 && seen[1] <= 126 && seen[2] >= 44 && seen[3] <= 204, `${name}: ${spot}번 칸 가구가 섬 밖에 있다(${seen.map(Math.round)})`);
      }
      for (const control of game.YardScene.controlBoxes(layout)) assert.ok(!overlaps(box, control), `${name}: ${spot}번 칸 가구가 버튼에 가린다`);
    }
  }
});

test('가구와 겹치는 작은 물건은 바닥으로 덮고, 연못·집·배처럼 큰 물건은 남긴다', () => {
  const area = thing => thing.boxes.reduce((sum, [left, top, right, bottom]) => sum + (right - left) * (bottom - top), 0);
  let covered = 0;
  for (const id of themes.filter(theme => windows[2].YardScene.BOARDS[theme])) for (const screen of SCREENS) {
    const { game, layout, name } = open(id, screen);
    const Y = game.YardScene;
    const blocked = Y.controlBoxes(layout).slice(0, 3);
    const things = JSON.parse(JSON.stringify(Y.BOARD_THINGS[id]));
    const before = Y.boardPlan(layout, screen[2], id, { blocked });
    const dot = before.view.unit / screen[2];
    for (const spot of game.GameRules.furnitureCells({ rows: 5, columns: 5 })) {
      const furniture = placedAt(game, layout, id, spot);
      const after = Y.boardPlan(layout, screen[2], id, { blocked, furniture });
      assert.deepEqual({ ...after.view }, { ...before.view }, `${name}: 가구 때문에 바닥이 움직였다`);
      covered += before.boxes.length - after.boxes.length;
      for (const box of after.boxes) {
        if (!overlaps(box, furniture[0])) continue;
        const size = (box.right - box.left) * (box.bottom - box.top) / dot / dot;
        const same = things.filter(thing => thing.boxes.some(([left, top, right, bottom]) => Math.abs((right - left) * (bottom - top) - size) < 1));
        assert.ok(same.some(thing => area(thing) >= BIG), `${name}: ${spot}번 칸 가구가 작은 물건과 겹친다`);
      }
    }
  }
  assert.ok(covered > 50, `덮은 물건 ${covered}`);
});

test('풀밭의 꽃은 가구와 겹치면 빠지고 나머지 자리는 그대로다', () => {
  let dropped = 0;
  for (const screen of SCREENS) {
    const { game, layout } = open('meadow', screen);
    const plan = furniture => game.YardScene.groundPlan(layout, screen[2], 'meadow', game.YardScene.controlBoxes(layout), null, furniture).pieces.map(String);
    const before = plan([]);
    for (const spot of game.GameRules.furnitureCells({ rows: 5, columns: 5 })) {
      const after = plan(placedAt(game, layout, 'meadow', spot));
      assert.ok(after.every(piece => before.includes(piece)));
      dropped += before.length - after.length;
    }
  }
  assert.ok(dropped > 0);
});

test('마당에는 네모 판이 없고, 칸과 넓힌 자리는 꾸미기에서만 나온다', () => {
  const css = fs.readFileSync('css/furniture.css', 'utf8');
  const ground = css.match(/\.furniture-on-ground \{\s*position[^}]*\}/)[0];
  assert.doesNotMatch(ground, /background|outline|border|box-shadow/);
  assert.doesNotMatch(css, /furniture-ground-plot/);
  const { game, layout } = open('pond', SCREENS[5]);
  const layer = {};
  const opened = { furniture: { moves: {}, expansions: { pond: ['a', 'b'] } } };
  assert.equal(game.FurnitureScene.placeInYard(layout, opened, 'pond', layer).length, 0);
  assert.equal(layer.innerHTML, '', '넓히기만 한 마당에는 아무것도 그리지 않는다');
});
