// 도감에서 찾으러 가기(2026-12-19 세미 님): 그 포켓몬이 사는 지역으로 바로 가고, 희귀·전설을 찾는 동안 금색 볼이 늘 하나 보인다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const SIZES = [[390, 664], [390, 844], [844, 390], [667, 331], [768, 954], [1024, 698], [1180, 820]];

// 씨앗을 바꿔 여러 번 돌린다.
function seeded(seed) {
  let value = seed;
  return () => {
    value = value + 0x6D2B79F5 | 0;
    let mixed = Math.imul(value ^ value >>> 15, 1 | value);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
}
function game({ caught = [25, 19], width = 390, height = 664, seed = 1, age = 6 } = {}) {
  const nodes = new Map(), clicks = [];
  // 필드의 위쪽 버튼 줄과 미니맵(오른쪽 아래) 자리. 화면마다의 실제 자리는 브라우저 확인(.test/dex-hunt/browser.py)에서 본다.
  const hud = [[8, 8, 60, 60], [width - 60, 8, width - 8, 60], [width - 120, height - 120, width - 12, height - 12]]
    .map(([left, top, right, bottom]) => ({ getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }) }));
  function element() {
    return { innerHTML: '', textContent: '', dataset: {}, isConnected: true, style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {}, removeEventListener() {}, focus() {}, remove() {}, appendChild() {}, append() {}, replaceChildren() {},
      setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, querySelector() { return element(); }, querySelectorAll() { return []; },
      getBoundingClientRect() { return { width, height, left: 0, top: 0, right: width, bottom: height }; } };
  }
  const document = { body: element(), documentElement: element(), createElement: element, removeEventListener() {},
    addEventListener(type, listener) { if (type === 'click') clicks.push(listener); },
    querySelectorAll: selector => selector.includes('.field-mini') ? hud : [],
    querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); } };
  const window = { document, innerWidth: width, innerHeight: height, addEventListener() {}, removeEventListener() {}, scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  window.AdventureMotion = { cancel() {}, sequence: async () => true, burst() {} };
  const storage = { user: { name: '찾기시험' }, state: { caught, companions: [25], companion: 25, settings: { sound: false, mathAge: age, koreanAge: age, englishAge: age, creativeAge: age }, stamps: [] },
    update(patch) { this.state = { ...this.state, ...patch }; }, async logout() {} };
  const math = Object.create(Math, Object.getOwnPropertyDescriptors(Math));
  Object.defineProperty(math, 'random', { value: seeded(seed) });
  const context = vm.createContext({ window, document, GameStorage: storage, Math: math, navigator: {}, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: () => 0, Image: class {}, getComputedStyle: () => ({ display: 'block', opacity: '1' }), QuestionBank: { levels: {} }, TitlePoster: { render: () => '' } });
  for (const file of ['js/core.js', 'js/data/pokemon.js', 'js/pokemon-assets.js', 'js/companion.js', 'js/field-map.js', 'js/battle-view.js', 'js/dex-hint.js']) {
    vm.runInContext(source(file), context, { filename: file });
    for (const [key, value] of Object.entries(window)) context[key] = value;
  }
  const gameSource = source('js/game.js');
  const exposed = `window.__hunt = { leaveBy, fieldScreen, startOver, lockSession, refreshCaughtDisplay, fieldView, actorSizes, walkMargin, ballOnScreen, ballUnderHud, hudRects, crowdRects, updateBalls, goldChance, NO_INSETS,
    get field() { return field; }, get region() { return region; }, get target() { return encounterTargetId; }, get screen() { return screen; },
    place(next, made = true) { sessionLocked = false; region = next; field = null; if (made) createField(); screen = 'dex'; },
    // 볼에 닿았을 때 fieldFrame 이 하는 일: 다시 나타날 볼의 색과 자리
    touch(index) { const ball = field.balls[index]; const { view, sizes, margin } = this.measure(); if (!field.hunting) ball.gold = Math.random() < goldChance(); placeBallOnMap(ball, view, margin, sizes); },
    measure() { const view = fieldView(innerSize[0], innerSize[1]); const sizes = actorSizes(view); return { view, sizes, margin: walkMargin(view, sizes, NO_INSETS) }; } };
    const innerSize = [${width}, ${height}];})();`;
  vm.runInContext(gameSource.slice(0, gameSource.lastIndexOf('  title();\n')) + exposed, context);
  const hunt = window.__hunt;
  const click = data => {
    const target = { closest: selector => selector === '[data-action]' ? { dataset: data, closest: () => null } : null };
    return Promise.all(clicks.map(listener => listener({ target, preventDefault() {}, stopPropagation() {} })));
  };
  return { hunt, window, storage, rules: window.GameRules, go: id => click({ action: 'hint-go', targetPokemon: String(id) }) };
}
function assertShown({ hunt, window }, label) {
  const { balls } = hunt.field;
  assert.deepEqual(balls.map(ball => ball.gold), balls.map((_, index) => index === 0), `${label}: 금색 하나, 나머지 빨간색`);
  const { view, sizes, margin } = hunt.measure(), ball = balls[0];
  const map = window.FieldWorld.build(hunt.region);
  assert.equal(ball.water, false, `${label}: 배로만 가는 자리가 아님`);
  assert.ok(window.FieldWorld.isWalkable(map, ball, margin), `${label}: 걸어갈 수 있는 칸`);
  assert.ok(!window.FieldWorld.isCovered(map, ball) && !window.FieldWorld.exitAt(map, ball), `${label}: 나무·지붕·출구에 가리지 않음`);
  assert.ok(hunt.ballOnScreen(view, sizes, ball, hunt.NO_INSETS), `${label}: 화면 안`);
  assert.ok(!hunt.ballUnderHud(view, sizes, ball, hunt.hudRects(view)), `${label}: 버튼·미니맵 밑이 아님`);
}
const goldCount = ({ hunt }) => hunt.field.balls.filter(ball => ball.gold).length;

test('「모험하러 가기」는 사는 지역 필드로 바로 가고, 지역이 둘이면 지금 있는 지역을 먼저 고른다', async () => {
  const cases = [
    { id: 10, from: 'sea', to: 'forest', name: '지역 하나(캐터피)' },
    { id: 146, from: 'sea', to: 'forest', name: '지역 둘, 지금은 다른 곳 → 첫째(파이어)' },
    { id: 146, from: 'desert', to: 'desert', name: '지역 둘, 지금 있는 곳(파이어)' },
    { id: 144, from: 'forest', to: 'forest', name: '지역 둘, 지금 있는 곳(프리져)' },
    { id: 131, from: 'forest', to: 'sea', name: '지역 하나(라프라스)' },
  ];
  for (const { id, from, to, name } of cases) {
    const play = game();
    play.hunt.place(from);
    await play.go(id);
    assert.equal(play.hunt.screen, 'field', name);
    assert.equal(play.hunt.region, to, name);
    assert.equal(play.hunt.target, id, name);
  }
  // 아직 들어간 지역이 없으면 첫째 지역
  const fresh = game();
  fresh.hunt.place('desert', false);
  await fresh.go(146);
  assert.equal(fresh.hunt.region, 'forest');
});

test('희귀·전설을 찾는 동안 금색 볼이 늘 하나, 땅 위 보이는 자리에 있다(네 지역·화면 크기 7가지)', async () => {
  const targets = { forest: [142, 144], city: [143, 150], desert: [142, 146], sea: [131, 144] };
  for (const [region, ids] of Object.entries(targets)) for (const id of ids) for (const [width, height] of SIZES) for (let seed = 1; seed <= 6; seed++) {
    const play = game({ width, height, seed });
    play.hunt.place(region);
    await play.go(id);
    assert.equal(play.hunt.region, region);
    const label = `${region} ${id} ${width}×${height} 씨앗 ${seed}`;
    assertShown(play, label);
    // 서 있는 동안 굴러다녀도 화면 밖으로 나가지 않는다
    const { view, sizes, margin } = play.hunt.measure();
    for (let step = 0; step < 300; step++) play.hunt.updateBalls(1 / 30, view, margin, play.hunt.NO_INSETS, sizes);
    assert.ok(play.hunt.ballOnScreen(view, sizes, play.hunt.field.balls[0], play.hunt.NO_INSETS), `${label}: 10초 뒤에도 화면 안`);
    // 금색 볼도 빨간 볼도, 만나고 돌아오면 다시 하나씩 보인다
    for (const index of [0, 1]) { play.hunt.touch(index); play.hunt.fieldScreen(); assertShown(play, `${label} 볼 ${index} 배틀 뒤`); }
  }
});

test('빨간 볼 포켓몬을 찾거나 찾지 않을 때 금색 볼 확률은 그대로(쉬움 3%·도전 6%)', async () => {
  for (const [age, expected] of [[6, 0.03], [7, 0.06]]) {
    const play = game({ age, seed: 7 });
    const chance = play.hunt.goldChance();
    assert.equal(chance, expected);
    for (const id of [null, 10]) {
      let gold = 0;
      for (let round = 0; round < 3000; round++) {
        if (id) await play.go(id); else { play.hunt.place('forest'); play.hunt.fieldScreen(); }
        gold += goldCount(play);
      }
      assert.ok(Math.abs(gold / 3000 - expected) < 0.015, `${id}: ${gold / 3000}`);
    }
  }
});

test('나올 수 없는 지역으로 걸어가면 보장하지 않고, 돌아오면 다시 보장한다', async () => {
  let elsewhere = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const play = game({ seed });
    play.hunt.place('city');
    await play.go(150);
    assertShown(play, '도시');
    play.hunt.leaveBy({ to: 'desert' });
    assert.equal(play.hunt.region, 'desert');
    assert.equal(play.hunt.target, 150);
    elsewhere += goldCount(play);
    play.hunt.leaveBy({ to: 'city' });
    assertShown(play, '돌아온 도시');
  }
  assert.ok(elsewhere <= 8, `사막의 금색 볼 ${elsewhere}/60`);
});

test('찾던 포켓몬을 잡으면 끝나고, 남은 금색 볼도 원래 확률로 돌아간다', async () => {
  let left = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const play = game({ seed });
    play.hunt.place('sea');
    await play.go(131);
    play.hunt.touch(0);
    play.storage.update({ caught: [25, 19, 131] });
    play.hunt.refreshCaughtDisplay({});
    assert.equal(play.hunt.target, null);
    play.hunt.fieldScreen();
    left += goldCount(play);
  }
  assert.ok(left <= 8, `잡은 뒤 금색 볼 ${left}/60`);
});

test('잠그기·처음부터 하기에서 찾는 포켓몬이 지워지고, 잠긴 세대는 금색 볼을 보장하지 않는다', async () => {
  const play = game();
  play.hunt.place('city');
  await play.go(150);
  await play.hunt.lockSession();
  assert.equal(play.hunt.target, null);
  const over = game();
  over.hunt.place('city');
  await over.go(150);
  over.hunt.startOver('찾기시험');
  assert.equal(over.hunt.target, null);
  const locked = game();
  locked.hunt.place('sea');
  await locked.go(249); // 루기아(2세대 전설): 1세대 전설을 아직 못 만남
  assert.equal(locked.hunt.field.hunting, false);
});

test('힌트 창은 실제 문제 수를 말하고 이름을 드러내지 않는다', () => {
  const { window, rules } = game();
  const all = window.POKEMON;
  for (const [id, total] of [[131, 4], [150, 4], [249, 5], [384, 6], [483, 7]]) {
    const pokemon = all.find(item => item.id === id);
    const html = window.DexHint.render(pokemon, all, [25]);
    assert.equal(rules.newBattle(pokemon, true).total, total);
    assert.match(html, new RegExp(`문제 ${total}개를 맞히면`));
    assert.ok(!html.includes(pokemon.name));
  }
  const hint = id => window.DexHint.render(all.find(item => item.id === id), all, [25]);
  assert.match(hint(150), /data-action="hint-go" data-target-pokemon="150"/);
  assert.match(hint(249), /data-action="close-modal"/);
  assert.ok(!hint(249).includes('data-target-pokemon'));
  assert.ok(!hint(10).includes('맞히면'), '빨간 볼 안내에는 문제 수가 없다');
  assert.ok(all.every(pokemon => window.DexHint.describe(pokemon, all, []).regions.length), '모든 포켓몬에 사는 지역이 있다');
});
