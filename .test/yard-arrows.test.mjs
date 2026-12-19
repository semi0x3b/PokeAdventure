// 옆 마당 화살표: 맵 양 끝 세로 가운데, 25곳이 같은 반투명 회색, 흰 꺾쇠와의 명암비.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadGame, readPng, overlaps } from './yard-board-fit/pixels.mjs';

const tokens = fs.readFileSync('css/tokens.css', 'utf8');
const css = fs.readFileSync('css/yard.css', 'utf8');
const Y = loadGame(['js/furniture.js'], 2).YardScene;
const linear = value => value <= .04045 * 255 ? value / 255 / 12.92 : ((value / 255 + .055) / 1.055) ** 2.4;
const luminance = ([red, green, blue]) => .2126 * linear(red) + .7152 * linear(green) + .0722 * linear(blue);

test('흰 꺾쇠와 회색 바탕의 명암비가 모든 마을 바닥에서 3:1 을 넘는다', () => {
  for (const name of ['--c-shade', '--c-shade-press']) {
    const [red, green, blue, alpha] = tokens.match(new RegExp(`${name}: rgba\\(([^)]*)\\)`))[1].split(',').map(Number);
    assert.ok(alpha < 1, '반투명');
    const contrast = floor => 1.05 / (luminance([red, green, blue].map((value, index) => value * alpha + floor[index] * (1 - alpha))) + .05);
    for (const { id } of Y.THEMES.filter(theme => Y.BOARDS[theme.id])) {
      const { channels, rows } = readPng(`img/yard/board-${id}.png`);
      let worst = Infinity;
      for (const row of rows) for (let at = 0; at < row.length; at += channels) worst = Math.min(worst, contrast([row[at], row[at + 1], row[at + 2]]));
      assert.ok(worst >= 3, `${id}: ${worst.toFixed(2)}`);
    }
    assert.ok(contrast([255, 255, 255]) >= 3);
  }
});

test('화살표는 52px 이상이고 자리(controlBoxes)가 이름·놀이 한도·아래 버튼과 겹치지 않는다', () => {
  const rule = css.match(/\.yard-arrow \{[^}]*\}/)[0];
  assert.match(rule, /width: var\(--touch\);\s*height: var\(--touch\)/);
  assert.match(rule, /background: var\(--c-shade\)/);
  assert.match(tokens, /--touch: 52px/);
  for (const [width, height, safe] of [[320, 480, {}], [390, 664, {}], [390, 844, { top: 59, bottom: 34 }], [844, 390, { left: 59, right: 59, bottom: 21 }], [667, 331, {}], [768, 1024, {}], [1024, 708, {}], [1180, 820, {}]]) {
    const boxes = [...Y.controlBoxes(Y.yardLayout(width, height, safe))];
    const arrows = boxes.slice(3, 5);
    assert.deepEqual(arrows.map(box => box.bottom - box.top), [52, 52]);
    for (const arrow of arrows) for (const other of boxes) assert.ok(arrow === other || !overlaps(arrow, other), `${width}×${height}`);
  }
});

test('꺾쇠는 글자가 아니라 그림이고, 이름 줄에는 화살표가 없다', () => {
  const source = fs.readFileSync('js/yard.js', 'utf8');
  assert.match(source, /const CHEVRON = '<svg /);
  assert.doesNotMatch(source, /yard-heading|[‹›]<\//);
});

test('마당 이름 뒤의 포켓몬 수는 지금 있는 수이고 0마리면 비운다', () => {
  const source = fs.readFileSync('js/yard.js', 'utf8');
  // 넣고 뺄 때마다 도는 reconcile 이 함께 바꾼다.
  const reconcile = source.slice(source.indexOf('function reconcile('), source.indexOf('function updateEmpty('));
  assert.match(reconcile, /countElement\.textContent = ids\.length \? ` \$\{ids\.length\}마리` : ''/);
  // .yard-count 는 친구 고르기 창의 「3 / 10」이다. 제목이 같은 이름을 쓰면 글씨가 커지고, 창이 제목의 수를 고친다.
  assert.match(source, /<span class="yard-title-count"><\/span><\/h1>/);
  assert.match(css.match(/\.yard-title \{[^}]*\}/)[0], /white-space: nowrap/);
});
