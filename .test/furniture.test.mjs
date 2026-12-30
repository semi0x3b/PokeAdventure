import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { createHandler, MAX_BODY } from '../api/sync.mjs';
import { memoryStore } from '../lib/sync-store.mjs';
import { validState } from '../lib/save-rules.mjs';

const { GameRules: R, POKEMON: all } = globalThis.window;
const day = '2026-12-08';
const firstGenerations = n => all.filter(p => p.gen <= n && p.tier !== 'legend').map(p => p.id);
const ids = all.map(p => p.id);
const order = digit => digit.repeat(32);
const daysSince = (start, offset) => new Date(Date.parse(start) + offset * 86400000).toISOString().slice(0, 10);

test('기존 1·2·3·4세대 수첩을 읽어도 별은 0이며 새 마을과 확장 자격만 바로 계산한다', () => {
  for (let gen = 1; gen <= 4; gen++) {
    const caught = firstGenerations(gen - 1);
    const migrated = validState({ caught, companions: [], yard: caught.slice(0, 10) });
    assert.equal(R.yardGeneration(migrated), gen);
    assert.equal(R.stars(migrated).balance, 0);
    assert.equal(migrated.furniture, undefined);
    assert.equal(R.yardSize(migrated, 'meadow').capacity, 10);
    assert.equal(R.expansionOffer(migrated, 'meadow')?.cost, gen >= 2 ? 21 : undefined);
    for (const [id, yard] of Object.entries(R.GENERATION_YARDS)) {
      assert.equal(R.yardAvailable(id, migrated), gen >= yard.generation);
      assert.equal(Boolean(R.openYard(migrated, id)), gen >= yard.generation);
    }
  }
  const legendOnly = validState({ caught: all.filter(p => p.gen === 1 && p.tier === 'legend').map(p => p.id) });
  assert.equal(R.yardGeneration(legendOnly), 1);
  assert.equal(R.awardWord(legendOnly, day, 'ko-dog'), null);
});

test('포획 번호, 서로 다른 낱말 5개, 오늘의 연습은 기기 간에 각각 한 번 계산한다', () => {
  const caught = firstGenerations(2);
  const a = validState({ caught, furniture: { captures: [7, 8] } });
  const b = validState({ caught, furniture: { captures: [7, 9] } });
  for (const id of ['ko-dog', 'ko-cat', 'ko-cat', 'pk-25']) a.furniture = R.awardWord(a, day, id) || a.furniture;
  for (const id of ['ko-dog', 'en-dog', 'en-cat']) b.furniture = R.awardWord(b, day, id) || b.furniture;
  const merged = R.mergeState(a, b);
  assert.deepEqual(merged.furniture.captures, [7, 8, 9]);
  assert.deepEqual(merged.furniture.words, { [day]: [] });
  assert.deepEqual(R.stars(merged), { balance: 7, earned: 7, spent: 0 });
  assert.equal(R.awardWord(merged, day, 'ko-car'), null);
  assert.equal(R.awardPractice(merged, day), null);
  const complete = validState({ ...merged, caught: ids });
  complete.furniture = R.awardPractice(complete, day);
  assert.equal(R.awardPractice(complete, day), null);
  assert.equal(R.stars(R.mergeState(complete, complete)).balance, 9);
});

test('배치 칸과 단계가 맞고 부딪친 두 가구 중 먼저 확정된 가구만 남긴다', () => {
  const caught = firstGenerations(2);
  const base = validState({ caught, furniture: { captures: caught.slice(0, 50) } });
  const buy = (state, kind, id, requestId, step) => {
    const purchase = R.buyFurniture(state, { kind, id, step, requestId });
    assert.equal(purchase.status, 'bought');
    return { ...state, furniture: purchase.furniture };
  };
  assert.equal(R.furnitureCells(R.YARD_BASE).length, 6);
  const a = buy(base, 'furniture', 'planter', order('a'));
  const b = buy(base, 'furniture', 'tent', order('b'));
  assert.equal(R.moveFurniture(a, 'planter', 'meadow', 1, 2), null, '친구 길');
  assert.equal(R.moveFurniture(b, 'tent', 'snow', 18, 1), null, '테두리 밖');
  a.furniture = R.moveFurniture(a, 'planter', 'meadow', 7, 2);
  b.furniture = R.moveFurniture(b, 'tent', 'meadow', 7, 1);
  const merged = R.mergeState(a, b);
  assert.deepEqual(merged.furniture.moves, { planter: [2, 'meadow', 7], tent: [1] });
  assert.equal(R.moveFurniture(merged, 'tent', 'meadow', 7, 2), null);
  const expanded = buy(merged, 'expansion', 'meadow', order('c'), 1);
  assert.equal(R.furnitureCells(R.yardSize(expanded, 'meadow')).length, 8);
  const expandedAgain = buy(expanded, 'expansion', 'meadow', order('d'), 2);
  assert.equal(R.furnitureCells(R.yardSize(expandedAgain, 'meadow')).length, 10);
  assert.deepEqual(expandedAgain.furniture.moves.planter, [2, 'meadow', 7]);
  const removed = { ...expandedAgain, furniture: R.moveFurniture(expandedAgain, 'planter', null, null, 3) };
  assert.deepEqual(R.mergeState(removed, expandedAgain).furniture.moves.planter, [3]);
  assert.deepEqual(R.mergeState(expandedAgain, removed).furniture.moves.planter, [3]);
});

test('독립 수첩의 지출 부족분을 유지하고 중복 구입은 한 번만 차감한다', () => {
  const caught = firstGenerations(1);
  const captures = caught.slice(0, 5);
  const a = validState({ caught, furniture: { captures, owned: { table: order('a') } } });
  const b = validState({ caught, furniture: { captures, owned: { bench: order('b'), table: order('c') } } });
  const combined = R.mergeState(a, b);
  assert.deepEqual(R.stars(combined), { balance: 0, earned: 10, spent: 15 });
  assert.deepEqual(Object.keys(combined.furniture.owned).sort(), ['bench', 'table']);
  combined.furniture.captures = caught.slice(0, 8);
  assert.equal(R.stars(combined).balance, 1, '새 별은 부족분을 먼저 갚는다');
  assert.equal(R.mergeState(combined, { ...a, resetAt: 3, furniture: undefined }).furniture, undefined);
});

function setupServer(store = memoryStore()) {
  const handler = createHandler(() => store, () => true);
  async function request(method, body, key, format = 'yard-furniture') {
    const headers = { 'x-save-format': format };
    if (key) headers.authorization = 'Bearer ' + key;
    const res = { setHeader() {}, end(raw) { this.body = JSON.parse(raw); } };
    await handler({ method, headers, body }, res);
    return { status: res.statusCode, ...res.body };
  }
  return request;
}

test('연결 기기 두 곳에서 같은 별로 주문해도 잔액과 구매 한 건만 확정한다', async () => {
  const req = setupServer();
  const caught = firstGenerations(1);
  const { key: phone } = await req('POST', { action: 'create', state: { caught, furniture: { captures: caught.slice(0, 3) } } });
  const { code } = await req('POST', { action: 'pair' }, phone);
  const { key: tablet } = await req('POST', { action: 'join', code });
  const buy = (key, id, requestId, baseRevision) => req('POST', { action: 'purchase', kind: 'furniture', id, requestId, baseRevision, resetAt: 0 }, key);
  const results = await Promise.all([buy(phone, 'bench', order('a'), 1), buy(tablet, 'stoneLamp', order('b'), 1)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const winner = results[0].status === 200 ? 0 : 1;
  const items = ['bench', 'stoneLamp'];
  const keys = [phone, tablet];
  const orders = [order('a'), order('b')];
  const retry = await buy(keys[winner], items[winner], orders[winner], 2);
  assert.equal(retry.purchase, 'owned');
  assert.equal(retry.revision, 2);
  const short = await buy(keys[1 - winner], items[1 - winner], orders[1 - winner], 2);
  assert.equal(short.purchase, 'short');
  assert.equal(short.revision, 2);
  assert.deepEqual(R.stars(short.state), { balance: 0, earned: 6, spent: 6 });
  const bad = await buy(phone, 'bad-id', order('d'), 2);
  assert.equal(bad.status, 400);
  const reset = await req('POST', { action: 'reset', baseRevision: 2, state: { resetAt: 5 } }, phone);
  assert.equal(reset.state.furniture, undefined);
  assert.equal((await buy(tablet, items[winner], orders[winner], 3)).status, 409);
});

test('옛 앱에서 친구 자리와 가격을 고쳐도 확장된 뒷자리와 새 마을·가구는 남는다', async () => {
  const req = setupServer();
  const caught = firstGenerations(3);
  const years = validState({ caught, yard: caught.slice(0, 14),
    yardsOpen: ['picnic', 'forest'], yardKeySpent: { picnic: 1, forest: 1 },
    yards: { picnic: [12], forest: caught.slice(0, 12) }, furniture: {
      captures: caught.slice(0, 60), owned: { planter: order('a') }, moves: { planter: [1, 'picnic', 7] },
      expansions: { meadow: [order('b'), order('c')], forest: [order('d')] }
    } });
  const { key } = await req('POST', { action: 'create', state: years });
  const old = await req('GET', undefined, key, 'yard-keys');
  assert.equal(old.state.furniture, undefined);
  assert.deepEqual(old.state.yardsOpen, ['forest']);
  assert.equal(old.state.yard.length, 10);
  assert.equal(old.state.yards.forest.length, 10);
  old.state.yard = [25, 7];
  old.state.yards.forest = [];
  old.state.preferencesUpdatedAt++;
  assert.equal((await req('PUT', { baseRevision: 1, state: old.state }, key, 'yard-keys')).status, 200);
  const { state } = await req('GET', undefined, key);
  assert.deepEqual(state.yard, [25, 7, ...years.yard.slice(10)]);
  assert.deepEqual(state.yards.forest, years.yards.forest.slice(10));
  assert.deepEqual(state.yards.picnic, [12]);
  assert.deepEqual(state.furniture.moves.planter, [1, 'picnic', 7]);
  assert.equal(R.yardSize(state, 'meadow').capacity, 14);
});

test('완성 도감·모든 가구와 마당·여러 해의 날짜 기록을 64KiB 아래로 전송한다', async () => {
  const req = setupServer();
  const stamps = Array.from({ length: 2520 }, (_, index) => daysSince('2020-01-01', index));
  const words = Object.fromEntries(stamps.map((date, index) => [date, index % 3 ? [] : [
    'ko-dog', 'en-cat', 'pk-' + ((index * 33) % 493 + 1), 'pk-' + ((index * 72 + 1) % 493 + 1)
  ].filter((id, index, list) => list.indexOf(id) === index)]));
  const owned = Object.fromEntries(Object.keys(R.FURNITURE).map((id, index) => [id, index.toString(16).padStart(32, '0')]));
  const yardsOpen = Object.keys(R.YARD_KEY_COSTS);
  const expansions = Object.fromEntries(['meadow', 'snow', ...yardsOpen].map((id, index) => [
    id, [index.toString(16).padStart(32, '1'), index.toString(16).padStart(32, '2')]
  ]));
  const moods = Object.fromEntries(stamps.map((date, index) => [date, R.MOODS[index % R.MOODS.length]]));
  const state = { caught: ids, stamps, moods, yardsOpen, yardKeySpent: R.YARD_KEY_COSTS,
    yards: Object.fromEntries(yardsOpen.map(id => [id, ids.slice(0, 14)])),
    furniture: { captures: ids, practice: stamps, words, owned, expansions } };
  const raw = JSON.stringify({ action: 'create', state });
  assert.ok(Buffer.byteLength(raw) > MAX_BODY);
  const compressed = { packed: gzipSync(raw).toString('base64') };
  assert.ok(Buffer.byteLength(JSON.stringify(compressed)) < MAX_BODY);
  const { key, status } = await req('POST', compressed);
  assert.equal(status, 201);
  const saved = (await req('GET', undefined, key)).state;
  assert.equal(saved.furniture.practice.length, 2520);
  assert.equal(Object.keys(saved.furniture.owned).length, 12);
  assert.equal(Object.keys(saved.furniture.expansions).length, 25);
  assert.equal((await req('POST', { packed: 'a'.repeat(MAX_BODY) })).status, 413);
  assert.equal((await req('POST', { packed: 'invalid' })).status, 400);
});

test('가구 주문 응답 네 갈래 모두 수학 단계를 모르는 앱에는 단계를 빼고 보낸다', async () => {
  const caught = firstGenerations(1);
  const initial = { caught, settings: { mathAge: 6, mathStep: 5 }, furniture: { captures: caught.slice(0, 5) } };
  for (const [format, step] of [['yard-furniture', undefined], ['math-step', 5]]) {
    const store = memoryStore();
    const req = setupServer(store);
    const { key } = await req('POST', { action: 'create', state: initial }, undefined, format);
    const buy = (id, requestId, baseRevision) => req('POST', { action: 'purchase', kind: 'furniture', id, requestId, baseRevision, resetAt: 0 }, key, format);
    const answers = [await buy('bench', order('a'), 9), await buy('tent', order('b'), 1), await buy('bench', order('c'), 1)];
    // 주문을 확정하는 순간 다른 기기가 먼저 썼을 때.
    const write = store.writeRecord;
    store.writeRecord = async () => ({ ok: false, revision: 3, state: (await store.recordFor([...store.devices.keys()][0])).state });
    answers.push(await buy('planter', order('d'), 2));
    store.writeRecord = write;
    assert.deepEqual(answers.map(answer => [answer.status, answer.purchase]), [[409, undefined], [200, 'short'], [200, 'bought'], [409, undefined]]);
    for (const answer of answers) {
      assert.equal(answer.state.settings.mathStep, step, format);
      assert.equal(answer.state.settings.mathAge, 6);
    }
    assert.equal([...store.records.values()][0].state.settings.mathStep, 5, '서버 기록은 그대로');
  }
});
