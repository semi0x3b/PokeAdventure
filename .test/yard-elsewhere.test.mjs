import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/data/yard-boards.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/yard.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/pokemon-text.js', 'utf8'), context);
const Y = context.window.YardScene;
const plain = value => JSON.parse(JSON.stringify(value));
const range = n => Array.from({ length: n }, (_, i) => i + 1);

test('고르기 창에 잡은 친구 모두와 풀어 둔 마당의 이름을 표시한다', () => {
  const state = { caught: range(30), yard: [1, 2], yards: { snow: [2, 3, 31], forest: [4], car: [5] }, yardsOpen: ['forest'] };
  const { choices } = Y.pickerState(state, 'snow');
  assert.deepEqual([...choices.keys()], range(30));
  assert.deepEqual(plain(choices.get(1)), { inYard: false, where: ['풀밭 마당'], destination: 'meadow' });
  assert.deepEqual(plain(choices.get(2)), { inYard: true, where: ['눈의 마을', '풀밭 마당'], destination: null });
  assert.deepEqual(plain(choices.get(3)), { inYard: true, where: ['눈의 마을'], destination: null });
  assert.deepEqual(plain(choices.get(4)), { inYard: false, where: ['숲 마을'], destination: 'forest' });
  assert.deepEqual(plain(choices.get(5)), { inYard: false, where: ['자동차 마을'], destination: 'car' });
  assert.deepEqual(plain(Y.pickerState(state, 'forest').choices.get(4)), { inYard: true, where: ['숲 마을'], destination: null });
});

test('마당 친구는 각 무리 안에서 도감 순서를 지키고 배치가 바뀌면 무리를 옮긴다', () => {
  const pokemon = [3, 7, 1, 6, 5, 2, 4, 8].map(id => ({ id }));
  const state = { caught: [7, 2, 6, 4, 3, 5, 1], yard: [3, 7, 5], yards: { forest: [2, 7], snow: [] }, yardsOpen: ['forest'] };
  const order = input => plain(Y.pickerPokemon(pokemon, Y.pickerState(input, 'forest').choices)).map(friend => friend.id);
  assert.deepEqual(order(state), [7, 1, 6, 2, 4, 3, 5]);

  const change = Y.toggleYard(state, 'forest', 7);
  assert.equal(change.result, 'removed');
  assert.deepEqual(order({ ...state, ...Y.yardPatch(state, 'forest', change.ids) }), [1, 6, 2, 4, 3, 7, 5]);

  const synced = { ...state, yard: [1, 7, 5] };
  assert.deepEqual(order(synced), [3, 7, 6, 2, 4, 1, 5]);
});

test('다른 마당 친구를 누르면 가려는 마당을 돌려주고 배치를 바꾸지 않는다', () => {
  const state = { caught: range(30), yard: [1, 2], yards: { snow: [2, 3], forest: [4], robot: [4, 5] }, yardsOpen: ['robot'] };
  assert.deepEqual(plain(Y.toggleYard(state, 'snow', 1)), { ids: [2, 3], result: 'visit', destination: 'meadow' });
  assert.deepEqual(plain(Y.pickerState(state, 'snow').choices.get(4).where), ['로봇 마을', '숲 마을']);
  assert.deepEqual(plain(Y.toggleYard(state, 'snow', 4)), { ids: [2, 3], result: 'visit', destination: 'robot' });
  assert.deepEqual(plain(Y.toggleYard(state, 'snow', 31)), { ids: [2, 3], result: 'invalid' });
  assert.equal(Y.toggleYard({ ...state, yard: range(10) }, 'meadow', 4).result, 'removed');
  assert.deepEqual(plain(state.yard), [1, 2]);
  assert.deepEqual(plain(state.yards), { snow: [2, 3], forest: [4], robot: [4, 5] });
});

test('잠긴 마당에만 남아 있는 친구도 열쇠로 열 대상 마당을 찾는다', () => {
  const state = { caught: range(30), yard: range(10), yards: { forest: [11] } };
  assert.deepEqual(plain(Y.toggleYard(state, 'meadow', 11)), { ids: range(10), result: 'visit', destination: 'forest' });
  assert.deepEqual(plain(Y.openTheme(state, 'forest')), { yardsOpen: ['forest'], yardKeySpent: { forest: 1 } });
  const keyless = { ...state, caught: range(19) };
  assert.equal(Y.toggleYard(keyless, 'meadow', 11).destination, 'forest');
  assert.equal(Y.openTheme(keyless, 'forest'), null);
});

test('고르기 창에서 뺐다 넣으면 지금 마당만 갱신한다', () => {
  let state = { caught: range(30), yard: [1, 2], yards: { snow: [2, 3], forest: [4] }, yardsOpen: ['forest'] };

  function toggle(id, result) {
    const change = Y.toggleYard(state, 'snow', id);
    assert.equal(change.result, result);
    state = { ...state, ...Y.yardPatch(state, 'snow', change.ids) };
  }
  toggle(3, 'removed');
  assert.deepEqual(plain(Y.pickerState(state, 'snow').choices.get(3).where), []);
  toggle(3, 'added');
  assert.deepEqual(plain(Y.pickerState(state, 'snow').choices.get(3).where), ['눈의 마을']);
  toggle(2, 'removed');
  assert.deepEqual(plain(Y.pickerState(state, 'snow').choices.get(2)), { inYard: false, where: ['풀밭 마당'], destination: 'meadow' });
  assert.equal(Y.toggleYard(state, 'snow', 2).result, 'visit');
  assert.deepEqual(plain(state.yard), [1, 2]);
  assert.deepEqual(plain(state.yards), { snow: [3], forest: [4] });
  const full = { ...state, yard: range(10) };
  assert.deepEqual(plain(Y.toggleYard(full, 'meadow', 11)), { ids: range(10), result: 'full' });
  assert.equal(Y.toggleYard(full, 'meadow', 10).result, 'removed');
});

test('옛 수첩의 기본 풀밭 마당과 비어 있는 수첩에서 같은 배치 규칙을 쓴다', () => {
  const legacy = { caught: range(12), companion: 12 };
  const { choices } = Y.pickerState(legacy, 'snow');
  assert.equal(choices.size, 12);
  assert.deepEqual(plain(choices.get(12)), { inYard: false, where: ['풀밭 마당'], destination: 'meadow' });
  assert.deepEqual(plain(choices.get(11)), { inYard: false, where: [], destination: null });
  const allPlaced = { caught: range(10), yard: range(10) };
  assert.ok([...Y.pickerState(allPlaced, 'snow').choices.values()].every(choice => choice.destination === 'meadow'));
  assert.equal(Y.pickerState(allPlaced, 'snow').choices.size, 10);
  const empty = { caught: [], yard: [] };
  assert.equal(Y.pickerState(empty, 'meadow').choices.size, 0);
  assert.equal(Y.toggleYard(empty, 'meadow', 1).result, 'invalid');
});

test('마당에 갈 때 받침에 맞춰 「으로」와 「로」를 붙인다', () => {
  const { PokemonText } = context.window;
  assert.equal(PokemonText.josa('풀밭 마당', '으로/로'), '풀밭 마당으로');
  assert.equal(PokemonText.josa('눈의 마을', '으로/로'), '눈의 마을로');
  assert.equal(PokemonText.josa('보석 동굴', '으로/로'), '보석 동굴로');
  assert.equal(PokemonText.josa('바다', '으로/로'), '바다로');
});

test('마을 판 그림 늘이기: 둘레는 두 끝에 그대로, 안쪽은 가운데 원본 + 양 끝 주기 반복, 작으면 가운데를 자른다', () => {
  const cover = (spans, length) => {
    const hit = Array(length).fill(0);
    for (const [, size, at] of spans) for (let i = at; i < at + size; i++) hit[i]++;
    return hit.every(count => count === 1);
  };
  // 그림 128, 화면 131(폰): 안쪽 원본 + 왼쪽 1·오른쪽 2 도트 반복
  const phone = plain(Y.boardSpans(128, 131, 20, 20, 16));
  assert.ok(cover(phone, 131));
  assert.deepEqual(phone.find(span => span[2] === 0), [0, 20, 0]);
  assert.deepEqual(phone.find(span => span[2] === 111), [108, 20, 111]);
  assert.deepEqual(phone.find(span => span[1] === 88), [20, 88, 21]);
  // 화면이 훨씬 크면(태블릿 가로 256) 반복 조각은 모두 주기 이하이고 빈틈·겹침이 없다
  const wide = plain(Y.boardSpans(128, 256, 20, 20, 16));
  assert.ok(cover(wide, 256));
  assert.ok(wide.every(([, size]) => size <= 88));
  // 화면이 작으면(가로 폰 높이 131 < 192) 안쪽 가운데만 잘라 쓴다
  const short = plain(Y.boardSpans(192, 131, 30, 20, 16));
  assert.ok(cover(short, 131));
  assert.deepEqual(short.find(span => span[2] === 30), [60, 81, 30]);
});
