import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const caught = count => Array.from({ length: count }, (_, index) => index + 1);
const rulesWindow = {};
vm.runInNewContext(source('js/core.js'), { window: rulesWindow });
const rules = rulesWindow.GameRules;

function storageHarness(values = new Map()) {
  const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const window = { crypto: webcrypto, addEventListener() {}, dispatchEvent() {}, GameRules: rules };
  const context = vm.createContext({ window, GameRules: rules, localStorage, crypto: webcrypto, TextEncoder, Uint8Array, Intl, Date, CustomEvent: class {}, setTimeout, clearTimeout });
  vm.runInContext(source('js/storage.js'), context);
  return { storage: window.GameStorage, values };
}

function gameHarness(count, companions = [1, 2], liveStorage = null) {
  const nodes = new Map();
  function element() {
    return { innerHTML: '', textContent: '', dataset: {}, isConnected: true, attributes: {}, style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {}, removeEventListener() {}, focus() {}, remove() {}, appendChild() {}, append() {},
      setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; },
      getAttribute(name) { return this.attributes[name]; }, querySelector() { return element(); }, querySelectorAll() { return []; },
      getBoundingClientRect() { return { width: 390, height: 844, left: 0, top: 0, right: 390, bottom: 844 }; } };
  }
  const document = { body: element(), documentElement: element(), createElement: element, addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [],
    querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); } };
  const window = { document, innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, scrollTo() {} };
  // 포획 연출의 시간만 생략한다. 저장·대표 선택·배틀 출력은 실제 게임 코드를 실행한다.
  window.AdventureMotion = { cancel() {}, sequence: async () => true, burst() {} };
  const storage = liveStorage || { user: { name: '동행시험' }, state: { caught: caught(count), companions, companion: companions[0], settings: { sound: false }, stamps: [] },
    update(patch) { this.state = { ...this.state, ...patch }; } };
  const context = vm.createContext({ window, document, GameStorage: storage, navigator: {}, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0, Image: class {},
    getComputedStyle: () => ({ display: 'block', opacity: '1' }), DexHint: { say: () => '' }, QuestionBank: { levels: {} } });
  for (const file of ['js/core.js', 'js/data/pokemon.js', 'js/pokemon-assets.js', 'js/companion.js', 'js/field-map.js', 'js/battle-view.js']) {
    vm.runInContext(source(file), context, { filename: file });
    for (const [key, value] of Object.entries(window)) context[key] = value;
  }
  const gameSource = source('js/game.js');
  const startup = gameSource.lastIndexOf('  title();\n');
  assert.ok(startup > 0);
  const exposed = `window.__party = { partyIds, chooseParty, partyPanel, partyPicker, setPartner, clearPartner, updateCompanions, seatCompanions, createField, fieldScreen, battleScreen, throwBall, companionShape, lineSqueeze, fittedCompanionLine,
    get field() { return field; }, set field(value) { field = value; }, get battle() { return battle; }, set battle(value) { battle = value; }, set screen(value) { screen = value; },
    set region(value) { region = value; } };})();`;
  vm.runInContext(gameSource.slice(0, startup) + exposed, context);
  return { party: window.__party, storage, document, context, window };
}

test('동행은 서로 다른 포켓몬을 50마리 잡은 때부터 세 마리까지 열린다', () => {
  for (const [count, capacity] of [[0, 2], [49, 2], [50, 3], [51, 3], [493, 3]]) assert.equal(rules.companionCapacity(caught(count)), capacity);
  assert.equal(rules.companionCapacity([...caught(49), 1]), 2, '같은 포켓몬은 다시 세지 않는다');
});

test('50마리 수첩은 세 동행 저장·다시 로그인·백업 복원하며 49마리와 잘못된 동행은 거절한다', async () => {
  const first = storageHarness();
  await first.storage.init();
  await first.storage.authenticate('register', '동행시험', '2468');
  first.storage.update({ caught: caught(49), companions: [1, 2], companion: 1 }, true);
  const oldBackup = await first.storage.exportBackup();
  assert.throws(() => first.storage.update({ companions: [1, 2, 3] }, true), /동행/);
  first.storage.update({ caught: caught(50), companions: [1, 2, 3], companion: 1 }, true);
  const backup = await first.storage.exportBackup();
  const reopened = storageHarness(first.values);
  await reopened.storage.init();
  await reopened.storage.authenticate('login', '동행시험', '2468');
  assert.deepEqual(plain(reopened.storage.state.companions), [1, 2, 3]);
  // 복원은 합치기라 예전 백업의 두 동행보다 나중에 고른 세 동행이 남는다.
  await reopened.storage.importBackup(oldBackup);
  assert.deepEqual(plain(reopened.storage.state.companions), [1, 2, 3]);
  await reopened.storage.importBackup(backup);
  assert.deepEqual(plain(reopened.storage.state.companions), [1, 2, 3]);
  const original = plain(reopened.storage.state);
  for (const patch of [{ caught: caught(49) }, { companions: [1, 2, 51] }, { companions: [1, 2, 2] }, { companions: [1, 2, 3, 4] }, { companion: 2 }]) {
    const invalid = JSON.parse(backup); invalid.state = { ...invalid.state, ...patch };
    await assert.rejects(reopened.storage.importBackup(JSON.stringify(invalid)), /동행|잡은 포켓몬/);
    assert.deepEqual(plain(reopened.storage.state), original);
  }
});

test('도감 친구 줄과 친구 쪽은 열린 동행 칸을 표시하고 셋째와 대표를 서로 바꾸거나 비운다', () => {
  const before = gameHarness(49);
  assert.equal((before.party.partyPanel().match(/data-party-slot=/g) || []).length, 2);
  before.party.setPartner(2, 3);
  assert.deepEqual(plain(before.party.partyIds()), [1, 2]);
  before.party.chooseParty([1, 2, 3]);
  assert.deepEqual(plain(before.party.partyIds()), [1, 2]);
  const after = gameHarness(50);
  assert.equal((after.party.partyPanel().match(/data-party-slot=/g) || []).length, 3);
  // 도감 맨 위 친구 줄: 늘 세 칸, 50마리 전 셋째 칸은 자물쇠(누르는 칸 아님)
  assert.equal((before.party.partyPanel(true).match(/data-party-slot=/g) || []).length, 2);
  assert.equal((before.party.partyPanel(true).match(/party-slot--locked/g) || []).length, 1);
  assert.equal((after.party.partyPanel(true).match(/data-party-slot=/g) || []).length, 3);
  assert.equal((after.party.partyPanel(true).match(/party-slot--locked/g) || []).length, 0);
  after.party.setPartner(2, 3);
  assert.deepEqual(plain(after.party.partyIds()), [1, 2, 3]);
  after.party.setPartner(0, 3);
  assert.deepEqual(plain(after.party.partyIds()), [3, 2, 1]);
  assert.equal(after.storage.state.companion, 3);
  after.party.setPartner(2, 99);
  assert.deepEqual(plain(after.party.partyIds()), [3, 2, 1]);
  after.party.clearPartner(1);
  assert.deepEqual(plain(after.party.partyIds()), [3, 1]);
});

test('필드와 배에서 세 번째 동행도 갱신하며 서로 다른 좌석을 보존한다', () => {
  const env = gameHarness(50, [1, 2, 3]);
  env.party.createField();
  env.party.fieldScreen();
  assert.match(env.document.querySelector('#main').innerHTML, /id="field-companion-3"/);
  const view = { size: 1024, scale: 2 };
  const sizes = { tile: 32, trainer: 60, companion: 2 };
  env.party.updateCompanions(.016, view, sizes, .01);
  assert.deepEqual(plain(env.party.field.followers.map(state => state?.id)), [1, 2, 3]);
  env.party.field.boat = { x: .5, y: .5, direction: 'right' };
  for (const direction of ['right', 'left']) {
    env.party.field.boat.direction = direction;
    env.party.seatCompanions(sizes);
    const states = env.party.field.followers;
    assert.deepEqual(plain(states.map(state => state?.id)), [1, 2, 3]);
    assert.equal(new Set(states.map(state => `${state.x},${state.y}`)).size, 3);
    assert.ok(states.every(state => Number.isFinite(state.x) && Number.isFinite(state.y)));
  }
});

test('50번째 포획은 새 동행 칸을 자동으로 채우며 배틀에는 첫 대표 한 마리만 나간다', async () => {
  for (const [count, id, expected] of [[48, 49, [1, 2]], [49, 50, [1, 2, 50]]]) {
    const { storage } = storageHarness();
    await storage.init();
    await storage.authenticate('register', '동행시험', '2468');
    storage.update({ caught: caught(count), companions: [1, 2], companion: 1, settings: { sound: false } }, true);
    const env = gameHarness(count, [1, 2], storage);
    const pokemon = env.context.POKEMON.find(item => item.id === id);
    env.party.battle = { ...rules.newBattle(pokemon, false), phase: 'capture', missed: true };
    env.party.screen = 'battle';
    await env.party.throwBall();
    assert.deepEqual(plain(env.storage.state.companions), expected);
    assert.equal(env.storage.state.companion, 1);
    assert.equal(env.party.battle.phase, 'caught');
    if (count === 49) assert.match(env.document.querySelector('#toast').textContent, /50마리.*세 마리/);
    env.party.battle.phase = 'capture';
    env.party.battleScreen();
    const html = env.document.querySelector('#main').innerHTML;
    assert.equal((html.match(/class="gb-own-pokemon"/g) || []).length, 1);
    assert.match(html, /back\/1\./);
    assert.doesNotMatch(html, /back\/(?:2|50)\./);
  }
});

test('필드 동행 크기는 선 높이로 맞춘다: 날개를 편 폭이 넓어도 작아지지 않는다', () => {
  const env = gameHarness(50, [1, 2, 3]);
  const frame = (width, height) => ({ frameWidth: 96, frameHeight: 96, frameGeometry: [[{ ground: [48, 80], bounds: [48 - width / 2, 80 - height, width, height] }]] });
  // 1: 날개 넓은 새(폭 61·높이 45도트, 파이어와 같은 비율), 2: 폭과 높이가 비슷한 포켓몬(30×30), 3: 납작한 포켓몬(22×16)
  env.window.FIELD_SPRITES = { 1: { walk: frame(61, 45) }, 2: { walk: frame(30, 30) }, 3: { walk: frame(22, 16) } };
  env.window.devicePixelRatio = 2;
  const [bird, round, flat] = [1, 2, 3].map(id => env.party.companionShape(id, 4, 64));
  assert.equal(bird.scale, 1.5, '19도트×4배 ÷ 높이 45 = 1.69 → 기기 배율 단위 1.5배(폭 61로 재던 때는 1배)');
  assert.equal(round.scale, 2.5);
  assert.equal(flat.scale, 5);
  // 선 높이(px)는 서로 비슷하다(모두 같은 크기, 2026-11-14).
  for (const [shape, height] of [[bird, 45], [round, 30], [flat, 16]]) assert.ok(Math.abs(shape.scale * height - 76) <= 9, String(shape.scale * height));
  assert.equal(bird.right - bird.left, 61 * 1.5, '몸통 상자 가로는 그림 폭의 중앙값');
});

test('세로 폰에서 동행 줄 당기기: 끝 동행의 그림 끝이 화면 반쪽 안에 들어오는 비율을 고른다', () => {
  const env = gameHarness(50, [1, 2, 3]);
  const shape = (half, tip) => ({ left: -half, right: half, draw: { left: -tip, right: tip } });
  const trio = [shape(27, 45), shape(40, 52), shape(27, 42)];
  const trainerHalf = 18, slack = 4.8;
  assert.equal(env.party.lineSqueeze(trio, trainerHalf, slack, 512 - 6), 1, '아이패드 가로는 그대로');
  assert.equal(env.party.lineSqueeze(trio, trainerHalf, slack, NaN), 1, '화면 폭을 모르면 그대로');
  assert.equal(env.party.lineSqueeze([], trainerHalf, slack, 189), 1);
  const squeeze = env.party.lineSqueeze(trio, trainerHalf, slack, 189);
  assert.ok(squeeze > .6 && squeeze < 1, String(squeeze));
  // 좁힌 발밑 상자로 줄을 세웠을 때 동행마다 그림 끝(가운데 + tip)이 189px 안.
  let center = trainerHalf;
  let previousHalf = 0;
  for (const item of trio) {
    const half = item.right * squeeze;
    center += previousHalf + slack + half;
    previousHalf = half;
    assert.ok(center + item.draw.right <= 189 + 1e-6, String(center + item.draw.right));
  }
  assert.equal(env.party.lineSqueeze([shape(60, 90), shape(60, 90), shape(60, 90)], trainerHalf, slack, 189), .4, '옆으로 아주 긴 셋은 0.4에서 멈춘다');
});

test('세로 폰에서만 동행 셋을 같이 작게 그리되 1.14.0 때 크기 밑으로는 줄이지 않는다', () => {
  const env = gameHarness(50, [1, 2, 3]);
  const frame = (width, height) => ({ frameWidth: 96, frameHeight: 96, frameGeometry: [[{ ground: [48, 80], bounds: [48 - width / 2, 80 - height, width, height] }]] });
  env.window.devicePixelRatio = 3;
  const tile = 48, trainerHalf = tile * 6 / 16, slack = tile * .1;
  const full = 19 * 3;
  const fit = width => env.party.fittedCompanionLine({ scale: 3, width, height: 844 }, tile);
  const shapesAt = line => env.storage.state.companions.map(id => env.party.companionShape(id, 3, tile, line));
  const squeezeAt = (width, line) => env.party.lineSqueeze(shapesAt(line), trainerHalf, slack, width / 2 - 6);
  // 1.14.0 배율: 폭·높이 중 큰 쪽으로 19도트 × 지도 배율에 맞추고 1배 아래로 안 내림
  const legacy = (width, height) => Math.max(1, Math.round(full / Math.max(width, height) * 3) / 3);
  // 키 큰 둘 + 옆으로 넓은 하나: 넓은 쪽만 1안이 1.14.0 보다 커서 줄일 여유가 있다 → 바닥까지 줄여 들어간다
  const tall = [[20, 26], [20, 26], [40, 30]];
  env.window.FIELD_SPRITES = Object.fromEntries(tall.map(([w, h], index) => [index + 1, { walk: frame(w, h) }]));
  assert.equal(fit(1024), full, '넓은 화면은 그대로');
  assert.equal(env.party.companionShape(1, 3, tile, fit(1024)).scale, env.party.companionShape(1, 3, tile).scale, '넓은 화면의 배율은 전과 같다');
  assert.ok(squeezeAt(390, full) < 1, '시험 셋은 원래 크기로는 390px 에 안 들어간다');
  let line = fit(390);
  assert.ok(line < full, String(line));
  assert.equal(squeezeAt(390, line), 1, '줄인 크기에서는 줄을 당기지 않는다');
  assert.ok(squeezeAt(390, line + 1) < 1, '들어가는 가장 큰 높이를 고른다');
  assert.ok(shapesAt(line)[2].scale < env.party.companionShape(3, 3, tile).scale, '넓은 쪽이 작아진다');
  shapesAt(line).forEach((shape, index) => assert.ok(shape.scale >= legacy(...tall[index]), '1.14.0 크기 밑으로는 안 간다'));
  env.storage.state.companions = [1, 2];
  assert.ok(fit(390) > line, '동행 둘이면 덜 줄인다');
  // 날개 넓은 셋(파이어·만타인과 비슷한 비율): 1.14.0 크기까지 줄여도 안 들어가면 거기서 멈추고 줄을 당긴다(조금 겹침).
  // 그림 크기는 id 마다 기억하므로 다른 id 로 시험한다.
  env.storage.state.companions = [4, 5, 6];
  const wide = [[61, 45], [64, 34], [56, 40]];
  env.window.FIELD_SPRITES = Object.fromEntries(wide.map(([w, h], index) => [index + 4, { walk: frame(w, h) }]));
  line = fit(390);
  shapesAt(line).forEach((shape, index) => assert.equal(shape.scale, legacy(...wide[index]), '1.14.0 크기에서 멈춘다'));
  assert.ok(squeezeAt(390, line) < 1 && squeezeAt(390, line) > .4, String(squeezeAt(390, line)));
  assert.equal(fit(1024), full, '넓은 화면은 그대로');
});
