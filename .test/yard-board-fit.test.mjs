import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { drawnDots, loadGame, overlaps, placedThings, readPng } from './yard-board-fit/pixels.mjs';

// 마을 바닥 그림 속 물건이 어느 화면에서도 반쪽으로 잘리거나 버튼·달리기 길·결과 칸에 가려지지 않는다(2026-12-19, docs/qa/yard-board-fit).
// 자리 계산(boardView)을 믿지 않고 drawGround 가 실제로 그린 조각에서 화면 도트마다 그림의 어느 도트가 놓였는지 되짚는다.
const windows = { 2: loadGame(['js/jump-run.js'], 2), 3: loadGame(['js/jump-run.js'], 3) };
const Y = windows[2].YardScene;
const IDS = Y.THEMES.map(theme => theme.id).filter(id => Y.BOARDS[id]);
const plain = value => JSON.parse(JSON.stringify(value));
const thingsOf = id => plain(Y.BOARD_THINGS[id]);

// [폭, 높이, 안전 영역, 기기 배율]. 주소창이 접히고 펴지는 사이의 높이도 본다.
const heights = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
const PHONES = [[390, 664, {}, 3], [390, 844, {}, 3], [390, 844, { top: 59, bottom: 34 }, 3], [430, 932, { top: 59, bottom: 34 }, 3], ...heights(648, 920, 34).map(height => [402, height, {}, 3])];
const PHONES_WIDE = [[667, 331, {}, 2], [844, 390, {}, 3], [844, 390, { left: 59, right: 59, bottom: 21 }, 3], [932, 430, {}, 3], ...heights(337, 425, 22).map(height => [874, height, {}, 3])];
const TABLETS = [[768, 1024, {}, 2], [768, 964, {}, 2], [820, 1180, {}, 2], ...heights(905, 1015, 22).map(height => [768, height, {}, 2])];
const TABLETS_WIDE = [[1024, 768, {}, 2], [1024, 708, {}, 2], [1180, 820, {}, 2], [1366, 1024, {}, 2], ...heights(643, 765, 22).map(height => [1024, height, {}, 2])];
const SCREENS = [...PHONES, ...PHONES_WIDE, ...TABLETS, ...TABLETS_WIDE];

// css/jump.css .jump-actions 의 자리(버튼 높이 66, 줄 사이 14)
function jumpActions(width, height, safe) {
  const wide = width > height && height <= 500;
  const rows = wide ? 1 : width < height && width <= 720 ? 3 : 2;
  const span = Math.min(width - 44 - (safe.left || 0) - (safe.right || 0), wide ? 780 : 560);
  return { left: (width - span) / 2, right: (width + span) / 2, top: height - (safe.bottom || 0) - 22 - rows * 66 - (rows - 1) * 14 };
}
function inspect(id, [width, height, safe, ratio], jump) {
  const game = windows[ratio];
  const layout = game.YardScene.yardLayout(width, height, safe);
  const covered = jump ? game.JumpRun.coveredBoxes(layout, jumpActions(width, height, safe)) : game.YardScene.controlBoxes(layout).slice(0, 5);
  const drawn = drawnDots(game.YardScene, id, layout, ratio, jump ? null : game.YardScene.controlBoxes(layout), jump ? covered : null);
  const name = `${id} ${width}×${height}${jump ? ' 달리기' : ''}`;
  assert.ok(!drawn.sources.includes(-1), `${name}: 안 그린 자리가 있다`);
  const whole = [];
  const trail = jump ? plain(game.YARD_BOARDS[id]?.trail?.pieces || []).map(([, , w, h, left, top]) => [left, top, left + w, top + h]) : [];
  for (const { boxes, alone, once } of thingsOf(id)) {
    const placed = boxes.map(box => placedThings(drawn, box, trail.filter(([left, top, right, bottom]) => left < box[2] && right > box[0] && top < box[3] && bottom > box[1])));
    if (alone && !placed[0].boxes.length) {
      // 잔교를 덮고 배만 띄웠으면 배는 널판이 붙어 있던 왼쪽 끝을 뺀 나머지가 온전해야 한다.
      const [left, top, right, bottom] = boxes[1];
      placed[0].halves = placed[0].halves.filter(([x, y]) => !placed[1].halves.some(dot => dot[0] === x && dot[1] === y));
      placed[1] = placedThings(drawn, [left + 16, top, right, bottom]);
    }
    for (const { boxes: seen, halves } of placed) {
      assert.deepEqual(halves.slice(0, 1), [], `${name}: 물건(${boxes[0]})이 반쪽만 남았다`);
      whole.push(...seen.map(box => ({ ...box, once, thing: boxes[0] })));
    }
  }
  const edge = { right: width + drawn.dot, bottom: height + drawn.dot };
  for (const box of whole) {
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= edge.right && box.bottom <= edge.bottom, `${name}: 물건(${box.thing})이 화면 끝에서 잘렸다`);
    // 하늘의 지구·토성(once)은 이름 줄 뒤에 있어도 된다. 구름 섬은 물건이 아니라 바닥이다.
    if (!box.once) assert.ok(!covered.some(other => overlaps(box, other)), `${name}: 물건(${box.thing})이 가려졌다`);
  }
  return { whole, dot: drawn.dot, drawn, layout, name };
}

test('판 그림의 크기와 물건 자료가 맞고, 그림 속 물건끼리 겹치지 않는다', () => {
  assert.equal(IDS.length, 24);
  for (const id of IDS) {
    const { width, height } = readPng(`img/yard/board-${id}.png`);
    assert.deepEqual(plain(Y.boardSize(id)), [width, height], id);
    const boxes = thingsOf(id).map(thing => thing.boxes);
    for (const all of boxes) for (const [left, top, right, bottom] of all) assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height && left < right && top < bottom, `${id} ${all}`);
    const named = ([left, top, right, bottom]) => ({ left, top, right, bottom });
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      assert.ok(!boxes[a].some(one => boxes[b].some(other => overlaps(named(one), named(other)))), `${id}: ${boxes[a]} 와 ${boxes[b]} 가 겹친다`);
    }
  }
});

test('물건 상자가 그림의 검은 테두리 도트를 빠짐없이 담는다(빠진 물건이 있으면 잘려도 모른다)', () => {
  for (const id of ['pond', 'harbor', 'train']) {
    const { width, channels, rows } = readPng(`img/yard/board-${id}.png`);
    const boxes = thingsOf(id).flatMap(thing => thing.boxes);
    let outlines = 0;
    rows.forEach((row, y) => {
      for (let x = 0; x < width; x++) {
        if (row.toString('hex', x * channels, x * channels + 3) !== '141b1b') continue;
        outlines++;
        assert.ok(boxes.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom), `${id} 테두리 도트 (${x},${y}) 가 어느 상자에도 없다`);
      }
    });
    assert.ok(outlines > 600, id);
  }
});

test('마당: 폰·아이패드, 가로·세로 모두 물건이 잘리거나 버튼에 가려지지 않고 마을의 큰 물건이 보인다', () => {
  for (const id of IDS) for (const screen of SCREENS) {
    const { whole, dot } = inspect(id, screen, false);
    const name = `${id} ${screen[0]}×${screen[1]}`;
    const { landmarks } = Y.BOARDS[id];
    // 망원경·온천·나무집·큰 산호는 어느 화면에서나, 나머지는 세로 화면에서 보인다. 구름 섬은 물건이 아니라 바닥이라 뺀다.
    const marks = Array.isArray(landmarks) ? plain(landmarks).slice(Y.BOARDS[id].underControls ? 1 : 0) : [];
    for (const landmark of screen[0] < screen[1] ? marks : marks.slice(0, 1)) assert.equal(whole.filter(box => box.thing.join() === landmark.join()).length >= 1, true, `${name}: ${landmark} 이 안 보인다`);
    // 마을에 하나뿐인 물건은 남는 폭에 또 나오지 않는다.
    for (const landmark of marks) {
      const rows = new Set(whole.filter(box => box.thing.join() === landmark.join()).map(box => box.top));
      assert.equal(whole.filter(box => box.thing.join() === landmark.join()).length, rows.size, `${name}: ${landmark} 이 옆에 또 나온다`);
    }
    // 세로 화면에서는 양 끝 화살표에 걸린 나무·돌 한둘만 빠진다.
    if (landmarks === 'all') assert.ok(whole.length >= (screen[0] < screen[1] ? thingsOf(id).length - 2 : 3), `${name}: 보이는 물건 ${whole.length}`);
    if (screen[0] < screen[1]) assert.ok(dot >= 2, `${name}: 바닥 도트가 포켓몬 도트(2px)보다 작다`);
  }
});

test('마당: 아이패드에서 배·망원경·온천이 잠깐 뜨는 말풍선 밑에 놓이지 않는다', () => {
  for (const id of ['harbor', 'observatory', 'hotSpring']) for (const screen of [...TABLETS, ...TABLETS_WIDE]) {
    const { whole, layout, name } = inspect(id, screen, false);
    const line = { left: screen[0] / 2 - 110, right: screen[0] / 2 + 110, top: layout.inside.top, bottom: layout.inside.top + 6 + 24 + 9 * layout.scale };
    const marks = plain(Y.BOARDS[id].emblem).map(String);
    assert.ok(!whole.some(box => marks.includes(String(box.thing)) && overlaps(box, line)), `${name}: 말풍선에 가렸다`);
  }
});

test('폴짝 달리기: 길·버튼·결과 칸에 걸리는 물건은 통째로 빠지고, 마을을 나타내는 물건 하나는 온전히 보인다', () => {
  // 길 조각 자리에 있는 흙색 도트
  const dirt = Object.fromEntries(['pond', 'treehouse'].map(id => {
    const { width, channels, rows } = readPng(`img/yard/board-${id}.png`);
    const dots = new Set();
    for (const [, , w, h, left, top] of plain(windows[2].YARD_BOARDS[id].trail.pieces)) for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) {
      const [red, green, blue] = rows[y].subarray(x * channels, x * channels + 3);
      if (red > green + 30 && red > 110 && blue < 130) dots.add(y * width + x);
    }
    assert.ok(dots.size > 500, id);
    return [id, dots];
  }));
  for (const id of IDS) for (const screen of SCREENS) {
    const { whole, drawn, dot, name } = inspect(id, screen, true);
    for (const marks of [Y.BOARDS[id].emblem].filter(Boolean).map(plain)) {
      // 항구의 배는 잔교 없이 떠 있을 수 있어 널판이 붙어 있던 왼쪽 끝을 빼고 본다.
      const found = id === 'harbor' ? placedThings(drawn, [74, 50, 126, 86]).boxes : whole.filter(box => marks.map(String).includes(String(box.thing)));
      assert.ok(found.length >= 1, `${name}: 마을을 나타내는 물건이 없다`);
    }
    if (Y.BOARDS[id].underControls) {
      // 별을 덮은 줄에는 빠진 칸이 있어 섬 전체 줄에서 센다.
      const [left, top, right, bottom] = plain(Y.BOARDS[id].landmarks)[0];
      const columns = new Set(Array.from(drawn.sources).filter(source => source >= top * drawn.boardWidth && source < bottom * drawn.boardWidth).map(source => source % drawn.boardWidth).filter(column => column >= left && column < right));
      assert.equal(columns.size, 117, `${name}: 구름 섬이 화면 옆에서 잘렸다`);
    }
    // 잘린 흙길 토막이 남지 않는다(연못·나무집).
    if (dirt[id]) assert.ok(!drawn.sources.some(source => dirt[id].has(source)), `${name}: 흙길이 남았다`);
    assert.ok(dot >= 1, name);
  }
});

// 나란히 놓인 두 도트가 그림에서는 이웃이 아닐 때, 이어지는 것처럼 보이는지 색으로 잰다. 전에는 길·나무가 여기서 어긋났다.
test('바닥을 늘이고 되풀이한 이음매에서 색이 튀지 않는다', () => {
  for (const id of IDS) {
    const { channels, rows } = readPng(`img/yard/board-${id}.png`);
    const boardWidth = rows[0].length / channels;
    const gap = (a, b) => {
      const [ax, ay, bx, by] = [a % boardWidth, Math.floor(a / boardWidth), b % boardWidth, Math.floor(b / boardWidth)];
      return Math.abs(rows[ay][ax * channels] - rows[by][bx * channels]) + Math.abs(rows[ay][ax * channels + 1] - rows[by][bx * channels + 1]) + Math.abs(rows[ay][ax * channels + 2] - rows[by][bx * channels + 2]);
    };
    const near = (at, step) => Math.max(...[at - step, at + step].filter(other => other >= 0 && other < boardWidth * rows.length).map(other => gap(at, other)));
    for (const [width, height, , ratio] of [[390, 664, {}, 3], [390, 844, {}, 3], [844, 390, {}, 3], [768, 1024, {}, 2], [1024, 768, {}, 2], [1180, 820, {}, 2]]) {
      const game = windows[ratio];
      const layout = game.YardScene.yardLayout(width, height, {});
      for (const jump of [false, true]) {
      const drawn = drawnDots(game.YardScene, id, layout, ratio, game.YardScene.controlBoxes(layout), jump ? game.JumpRun.coveredBoxes(layout, jumpActions(width, height, {})) : null);
      const { sources } = drawn;
      // 이음매에서 색이 뚜렷이(60 넘게) 튀는 도트의 비율. 나무와 잔디처럼 그림에서도 원래 색이 바뀌는 자리는 그만큼 뺀다.
      const seam = (pairs, step) => {
        const seams = pairs.filter(([a, b]) => Math.abs(sources[b] - sources[a]) !== step);
        if (seams.length <= pairs.length / 2) return 0;
        return seams.filter(([a, b]) => gap(sources[a], sources[b]) > 60 + Math.max(near(sources[a], step), near(sources[b], step))).length / pairs.length;
      };
      for (let x = 0; x + 1 < drawn.width; x++) {
        const worst = seam(Array.from({ length: drawn.height }, (_, y) => [y * drawn.width + x, y * drawn.width + x + 1]), 1);
        assert.ok(worst < .12, `${id} ${width}×${height}: ${x}째 세로 이음매가 어긋났다(${Math.round(worst * 100)}%)`);
      }
      for (let y = 0; y + 1 < drawn.height; y++) {
        const worst = seam(Array.from({ length: drawn.width }, (_, x) => [y * drawn.width + x, (y + 1) * drawn.width + x]), boardWidth);
        assert.ok(worst < .12, `${id} ${width}×${height}: ${y}째 가로 이음매가 어긋났다(${Math.round(worst * 100)}%)`);
      }
      }
    }
  }
});

test('마당을 여는 화면이 바닥 자료를 js/yard.js 보다 먼저 읽는다', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.ok(html.indexOf('js/data/yard-boards.js') > 0 && html.indexOf('js/data/yard-boards.js') < html.indexOf('js/yard.js'));
});
