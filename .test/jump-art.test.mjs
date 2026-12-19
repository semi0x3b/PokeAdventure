import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 폴짝 달리기 그림은 마을마다 같은 이름·같은 크기여야 한다(새 그림은 파일만 덮어쓴다, docs/art/jump-art-spec.md).
const context = { window: {} };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/data/yard-boards.js', 'js/yard.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const themes = context.window.YardScene.THEMES.map(theme => theme.id);

function pngSize(file) {
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.toString('latin1', 1, 4), 'PNG', file + ' 는 PNG 여야 한다');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test('폴짝 달리기 그림: 마을 25곳 모두 길 띠 32×48 과 장애물 칸 96×32 가 있다', () => {
  assert.equal(themes.length, 25);
  for (const id of themes) {
    assert.deepEqual(pngSize(`img/jump/lane-${id}.png`), [32, 48], `lane-${id}.png`);
    assert.deepEqual(pngSize(`img/jump/obstacles-${id}.png`), [96, 32], `obstacles-${id}.png`);
  }
});

test('폴짝 달리기 그림: 도착 깃발과 버튼 그림은 32×32', () => {
  assert.deepEqual(pngSize('img/jump/flag.png'), [32, 32]);
  assert.deepEqual(pngSize('img/jump/button.png'), [32, 32]);
});

test('폴짝 달리기 그림: 마을 목록에 없는 파일이 img/jump 에 없다', () => {
  const expected = new Set(['LICENSE.txt', 'flag.png', 'button.png', ...themes.flatMap(id => [`lane-${id}.png`, `obstacles-${id}.png`])]);
  assert.deepEqual(fs.readdirSync('img/jump').filter(file => !expected.has(file)), []);
});
