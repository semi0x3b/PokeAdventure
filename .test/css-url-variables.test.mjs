// 그림 주소를 CSS 변수에 담으면 WebKit 은 스타일을 다시 계산할 때마다 그 그림을 새로 요청한다. 처음 방문 때 서비스 워커가 페이지를
// 넘겨받는 순간 처음 화면 메뉴 카드 그림이 비던 원인이다(1.13.1, lat.md/toast-icon-flicker-1.13.1-2026-12-13.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 아직 변수로 남은 것: 몬스터볼 그림은 game.js useBallArt 가 변수로 바꿔 끼운다(배틀·만남 화면에서만 보인다).
const REMAINING = ['battle-view.css --gb-ball-img', 'battle-view.css --gb-ball-img'];

test('CSS 파일은 그림 주소를 변수에 담지 않는다', () => {
  const found = [];
  for (const file of fs.readdirSync('css').filter(name => name.endsWith('.css')).sort()) {
    const css = fs.readFileSync('css/' + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of css.matchAll(/(--[\w-]+)\s*:[^;{}]*url\(/g)) found.push(file + ' ' + match[1]);
  }
  assert.deepEqual(found, REMAINING);
});

test('공통 아이콘은 이름마다 그림 주소를 바로 적는다', () => {
  const css = fs.readFileSync('css/app.css', 'utf8');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /var\(--icon\)/);
  for (const name of ['play', 'dex', 'pencil', 'yard', 'settings', 'back']) {
    assert.match(css, new RegExp(`\\.icon-${name} \\{ background-image: url\\('\\.\\./img/art/icons/${name}\\.png'\\); \\}`));
  }
});
