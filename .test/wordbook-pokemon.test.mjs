import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = { GameStorage: { state: {} } };
const scope = vm.createContext({ window });
for (const file of ['core.js', 'data/pokemon.js', 'wordbook.js']) {
  vm.runInContext(fs.readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8'), scope);
}
const { GameRules, POKEMON, Wordbook } = window;

function pokemonWords(caught) {
  window.GameStorage.state = { caught };
  return Wordbook.practiceWords('pokemon');
}

test('포켓몬 쓰기는 잡은 친구와 열린 세대의 미포획 친구를 세 글자까지 함께 낸다', () => {
  const words = pokemonWords([25]);
  const names = new Map(words.map(entry => [entry.id, entry.word]));
  assert.equal(names.get('pk-25'), '피카츄');
  assert.equal(names.get('pk-28'), '고지');
  assert.equal(names.get('pk-72'), '왕눈해');
  assert.equal(words.filter(entry => entry.id === 'pk-72').length, 1, '물·독 타입은 두 지역에서 만나도 한 문제');
  assert.ok(!names.has('pk-1'), '네 글자 이름은 제외');
  assert.ok(!names.has('pk-155'), '아직 닫힌 2세대는 제외');
  assert.ok(!names.has('pk-393'), '아직 닫힌 4세대는 제외');
  assert.ok(words.every(entry => [...entry.word].length <= 3));
});

test('일반·전설을 각각 모으면 그 그룹의 다음 세대가 출제된다', () => {
  const firstGeneration = POKEMON.filter(pokemon => pokemon.gen === 1);
  const normals = firstGeneration.filter(pokemon => pokemon.tier !== 'legend').map(pokemon => pokemon.id);
  const legends = firstGeneration.filter(pokemon => pokemon.tier === 'legend').map(pokemon => pokemon.id);
  const normalOpen = pokemonWords(normals);
  assert.ok(normalOpen.some(entry => entry.id === 'pk-155'));
  assert.ok(!normalOpen.some(entry => entry.id === 'pk-243'));

  const legendOpen = pokemonWords(legends);
  assert.ok(legendOpen.some(entry => entry.id === 'pk-243'));
  assert.ok(!legendOpen.some(entry => entry.id === 'pk-155'));
});

test('포켓몬 쓰기 선물은 현재 쓰는 포켓몬을 건너뛰고 해금 세대는 그대로 계산한다', () => {
  const pokemon = POKEMON.filter(item => [4, 25, 28, 155].includes(item.id));
  const random = () => 0;
  const first = GameRules.wordGift(pokemon, [25], random);
  assert.equal(first.id, 4);
  assert.equal(GameRules.wordGift(pokemon, [25], random, first).id, 28);
  assert.equal(GameRules.wordGift(pokemon, [25, 28], random, first), null);
});

test('선물을 다시 고를 때 같은 등급에 다른 후보가 있으면 그 등급에서 뽑는다', () => {
  const pokemon = POKEMON.filter(item => [4, 7, 25, 28].includes(item.id));
  const first = GameRules.wordGift(pokemon, [25], () => 0);
  assert.equal(first.id, 4);
  assert.equal(GameRules.wordGift(pokemon, [25], () => 0.99, first).id, 7);
});
