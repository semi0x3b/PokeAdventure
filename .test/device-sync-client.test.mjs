// 두 기기(아이폰·아이패드)와 같은 기기 두 창을 vm 으로 띄워 실제 서버 핸들러(메모리 저장소)와 맞춰 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createHandler } from '../api/sync.mjs';
import { memoryStore } from '../lib/sync-store.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const sources = ['js/data/pokemon.js', 'js/core.js', 'js/storage.js', 'js/device-sync.js'].map(read);
const yardScene = vm.createContext({ window: {} });
for (const file of ['js/core.js', 'js/yard.js']) vm.runInContext(read(file), yardScene);
const { swapYards } = yardScene.window.YardScene;
const plain = value => JSON.parse(JSON.stringify(value));
const NAME = '부모수첩', PIN = '2468';

function backend() {
  const store = memoryStore();
  let enabled = true, requests = 0;
  let paused = null;
  const handler = createHandler(() => store, () => enabled);
  async function fetch(url, options = {}) {
    requests++;
    const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (options.body) headers['content-length'] = String(Buffer.byteLength(options.body));
    const response = { headers: {}, setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await handler({ method: options.method || 'GET', headers, body: options.body }, response);
    if (paused && paused.method === options.method) {
      const wait = paused;
      paused = null;
      wait.arrived();
      await wait.release;
      if (wait.disconnect) throw new TypeError('응답을 받지 못했어요');
    }
    return { status: response.statusCode, json: async () => response.body };
  }
  return { store, fetch, setEnabled(value) { enabled = value; }, get requests() { return requests; },
    pauseNext(method, disconnect = false) {
      let arrived, respond;
      const ready = new Promise(resolve => { arrived = resolve; });
      const release = new Promise(resolve => { respond = resolve; });
      paused = { method, arrived, release, disconnect };
      return { ready, respond };
    }
  };
}

// values: 기기 하나의 localStorage(같은 기기의 두 창은 같은 Map 을 쓴다).
// code: 앱 소스(기본은 지금 소스, 옛 앱 시험은 그 버전 소스).
function device(server, values = new Map(), code = sources) {
  const listeners = new Map(), events = [], timers = [];
  let offline = false;
  const on = (name, fn) => { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); };
  const window = {
    crypto: webcrypto,
    addEventListener: on,
    dispatchEvent(event) { events.push(event); for (const fn of listeners.get(event.type) || []) fn(event); },
    fetch: async (url, options) => { if (offline) throw new TypeError('Failed to fetch'); return server.fetch(url, options); },
    setInterval() {},
    document: { hidden: false, addEventListener: on }
  };
  const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key), get length() { return values.size; }, key: index => [...values.keys()][index] ?? null };
  const context = vm.createContext({ window, localStorage, crypto: webcrypto, TextEncoder, Intl, CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } }, setTimeout: fn => timers.push(fn), clearTimeout() {} });
  for (const source of code) vm.runInContext(source, context);
  return {
    values, events,
    storage: window.GameStorage, sync: window.DeviceSync,
    setOffline(value) { offline = value; },
    fire(name) { for (const fn of listeners.get(name) || []) fn({}); },
    async runTimers() { while (timers.length) timers.shift()(); await window.DeviceSync.syncNow(); },
    caught() { return plain(window.GameStorage.state.caught); }
  };
}
async function opened(server, setup = {}, values, code) {
  const d = device(server, values, code);
  await d.storage.init();
  await d.storage.authenticate(values?.size ? 'login' : 'register', NAME, PIN);
  if (Object.keys(setup).length) d.storage.update(setup, Boolean(setup.companions));
  await d.sync.syncNow();
  return d;
}
async function pair(server, a, b) {
  const { code, expiresAt } = await a.sync.createCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/); assert.ok(expiresAt > Date.now());
  await b.sync.join(code);
  await a.sync.syncNow();
}
// 화면처럼: 묶인 수첩의 「처음부터 다시」는 서버가 먼저 받는다(game.js resetModal).
const startAgain = d => d.storage.reset(PIN, d.sync.linked ? d.sync.resetServer : undefined);
async function setPlayLimit(device, mode, amount) {
  const choice = await device.storage.authenticate('login', NAME, PIN, true);
  choice.start(mode, amount);
}

test('따로 하던 두 기기를 코드로 묶으면 잡은 포켓몬·도장은 합치고 쓴 낱말 수는 더한다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25], wordsWritten: 15, wordRewards: 3 });
  const pad = await opened(server, { caught: [7], wordsWritten: 7, wordRewards: 1 });
  assert.equal(server.requests, 0, '묶기 전에는 서버에 아무것도 보내지 않음');
  await pair(server, phone, pad);
  for (const d of [phone, pad]) { assert.deepEqual(d.caught(), [7, 25]); assert.equal(d.storage.state.wordsWritten, 22); assert.equal(d.sync.status.state, 'synced'); }
  const sent = [...server.store.records.values()][0].state;
  assert.equal(JSON.stringify(sent).includes(NAME), false, '서버에 부모 이름 없음');
  assert.equal(Object.hasOwn(sent, 'credential') || Object.hasOwn(sent, 'user'), false);
});

test('번갈아·동시에 해도 덮어쓰지 않고, 오프라인에서 한 것은 연결되면 합친다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server);
  await pair(server, phone, pad);
  phone.storage.update({ caught: [...phone.storage.state.caught, 1] });
  await phone.runTimers(); await pad.sync.syncNow();
  assert.deepEqual(pad.caught(), [1, 25], '번갈아 하기');
  phone.storage.update({ caught: [...phone.storage.state.caught, 4] });
  pad.storage.update({ caught: [...pad.storage.state.caught, 5] });
  await Promise.all([phone.runTimers(), pad.runTimers()]);
  await phone.sync.syncNow(); await pad.sync.syncNow();
  assert.deepEqual(phone.caught(), [1, 4, 5, 25]); assert.deepEqual(pad.caught(), [1, 4, 5, 25], '동시에 해도 둘 다 남음');
  phone.storage.update({ wordsWritten: phone.storage.state.wordsWritten + 1 });
  pad.storage.update({ wordsWritten: pad.storage.state.wordsWritten + 1 });
  await phone.runTimers(); await pad.runTimers(); await phone.sync.syncNow();
  assert.equal(phone.storage.state.wordsWritten, 2); assert.equal(pad.storage.state.wordsWritten, 2, '두 기기에서 하나씩 쓰면 둘');
  pad.setOffline(true);
  pad.storage.update({ caught: [...pad.storage.state.caught, 6], stamps: [...pad.storage.state.stamps] });
  await pad.runTimers();
  assert.equal(pad.sync.status.state, 'offline'); assert.deepEqual(pad.caught(), [1, 4, 5, 6, 25], '오프라인에도 기기에 저장');
  pad.setOffline(false); pad.fire('online'); await pad.sync.syncNow(); await phone.sync.syncNow();
  assert.deepEqual(phone.caught(), [1, 4, 5, 6, 25]);
});

test('같은 기기 두 창과 코드 두 번 누르기에도 기록·연결이 한 벌만 생긴다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const tab = await opened(server, {}, phone.values);
  const [first, second] = await Promise.all([phone.sync.createCode(), phone.sync.createCode()]);
  assert.equal(first.code, second.code, '두 번 눌러도 코드 하나');
  assert.equal(server.store.records.size, 1);
  assert.equal(tab.sync.linked, true, '같은 기기의 다른 창도 연결을 봄');
  tab.storage.update({ caught: [...tab.storage.state.caught, 9] });
  await tab.runTimers(); await phone.sync.syncNow();
  const pad = await opened(server);
  await Promise.all([pad.sync.join(first.code), pad.sync.join(first.code)]);
  assert.equal(server.store.devices.size, 2, '새 기기 열쇠는 하나');
  assert.deepEqual(pad.caught(), [9, 25]);
  await assert.rejects(pad.sync.join(first.code), /이미/);
});

test('한 기기에서 처음부터 다시 하면 다른 기기도 새 기록으로 바뀐다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server, { caught: [7] });
  await pair(server, phone, pad);
  await startAgain(phone);
  assert.deepEqual(phone.caught(), []);
  assert.equal(phone.events.filter(event => event.type === 'progressreset').length, 1);
  await pad.sync.syncNow();
  assert.deepEqual(pad.caught(), []);
  assert.equal(pad.events.filter(event => event.type === 'progressreset').length, 1);
});

test('서버가 꺼지면 기기에만 저장하고, 서버 기록을 지우면 다른 기기 연결도 풀린다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server);
  await pair(server, phone, pad);
  server.setEnabled(false);
  phone.storage.update({ caught: [...phone.storage.state.caught, 3] });
  await phone.runTimers();
  assert.equal(phone.sync.status.state, 'off'); assert.deepEqual(phone.caught(), [3, 25]); assert.equal(phone.sync.linked, true, '꺼져 있어도 연결은 남김');
  server.setEnabled(true); await phone.sync.syncNow(); await pad.sync.syncNow();
  assert.deepEqual(pad.caught(), [3, 25], '서버가 다시 켜지면 꺼져 있던 동안 한 것도 올라감');
  await phone.sync.eraseServer();
  assert.equal(phone.sync.linked, false); assert.equal(server.store.records.size, 0);
  await pad.sync.syncNow();
  assert.equal(pad.sync.status.state, 'unlinked'); assert.equal(pad.sync.linked, false); assert.deepEqual(pad.caught(), [3, 25], '기기 기록은 남음');
});

test('잘못되거나 시간이 지난 코드는 기록을 바꾸지 않는다', async () => {
  const server = backend();
  const pad = await opened(server, { caught: [7] });
  await assert.rejects(pad.sync.join('ABCD-EFGH'), /코드가 맞지 않거나/);
  await assert.rejects(pad.sync.join('12'), /8글자/);
  assert.deepEqual(pad.caught(), [7]); assert.equal(pad.sync.linked, false);
});

// 1.8.0(과목 나이 전) 앱 소스. 저장소 기록에서 꺼낸다(git 이 없으면 이 시험은 건너뛴다).
function oldSources(ref = '1e8eb32') {
  try { return ['js/core.js', 'js/storage.js', 'js/device-sync.js'].map(file => execFileSync('git', ['show', `${ref}:${file}`], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
  catch { return null; }
}
test('과목 나이를 모르는 옛 앱(1.8.0)과 같이 해도 맞추기가 깨지지 않고, 새 앱의 과목 나이가 지워지지 않는다', async t => {
  const old = oldSources();
  if (!old) return t.skip('git 기록 없음');
  const server = backend();
  const pad = await opened(server, { caught: [25] });
  const phone = await opened(server, { caught: [7] }, undefined, old);
  await pair(server, pad, phone);
  pad.storage.update({ settings: { mathAge: 8, koreanAge: 6, englishAge: 5, creativeAge: 7 } }, true);
  await pad.runTimers();
  assert.equal([...server.store.records.values()][0].state.settings.mathAge, 8, '서버에 과목 나이');
  await phone.sync.syncNow();
  assert.equal(phone.sync.status.state, 'synced', '옛 앱은 나이가 빠진 기록을 받아 그대로 맞춘다');
  assert.equal(Object.hasOwn(phone.storage.state.settings, 'mathAge'), false);
  // 옛 앱이 나중에 설정을 바꿔 올려도(나이 없음) 서버·새 앱의 과목 나이는 남는다.
  phone.storage.update({ caught: [...phone.storage.state.caught, 4], settings: { sound: false } }, true);
  await phone.runTimers();
  assert.equal(phone.sync.status.state, 'synced');
  await pad.sync.syncNow();
  assert.deepEqual(pad.caught(), [4, 7, 25]);
  assert.deepEqual(plain(pad.storage.state.settings), { sound: false, area: 'mixed', difficulty: 1, mathAge: 8, koreanAge: 6, englishAge: 5, creativeAge: 7 });
  assert.deepEqual([...server.store.records.values()][0].state.settings.mathAge, 8);
});

// 1.18.1(수학 단계 전, 운영에 있던 앱) 소스.
test('수학 단계를 모르는 앱(1.18.1)과 같이 해도 맞추기·가구 사기가 깨지지 않고 단계가 지워지지 않는다', async t => {
  const old = oldSources('29b5e22');
  if (!old) return t.skip('git 기록 없음');
  old.unshift(sources[0]);
  const server = backend();
  const saved = () => [...server.store.records.values()][0].state.settings;
  const context = vm.createContext({ window: {} });
  vm.runInContext(sources[0], context);
  const firstGeneration = context.window.POKEMON.filter(pokemon => pokemon.gen === 1 && pokemon.tier !== 'legend').map(pokemon => pokemon.id);
  const pad = await opened(server, { caught: firstGeneration });
  for (const id of range(152, 157)) pad.storage.completeCapture(id, { learned: true });
  const phone = await opened(server, { caught: [7] }, undefined, old);
  await pair(server, pad, phone);
  pad.storage.update({ settings: { mathAge: 6, mathStep: 5 } }, true);
  await pad.runTimers();
  assert.equal(saved().mathStep, 5, '서버에 단계');
  await phone.sync.syncNow();
  assert.equal(phone.sync.status.state, 'synced', '옛 앱은 단계가 빠진 기록을 받아 그대로 맞춘다');
  assert.equal(phone.storage.state.settings.mathAge, 6);
  assert.equal(Object.hasOwn(phone.storage.state.settings, 'mathStep'), false);
  // 가구 주문 응답(산 것·이미 산 것)도 옛 앱에는 단계를 빼고 보낸다. 빼지 않으면 산 뒤에 맞추기가 멈춘다.
  assert.equal(await phone.sync.purchase('furniture', 'table'), 'bought');
  assert.equal(await phone.sync.purchase('furniture', 'table'), 'owned');
  assert.equal(phone.sync.status.state, 'synced');
  // 옛 앱이 나중에 설정을 바꿔 올려도(단계 없음) 서버와 새 앱의 단계는 남는다.
  phone.storage.update({ settings: { sound: false } }, true);
  await phone.runTimers();
  assert.equal(saved().mathStep, 5);
  await pad.sync.syncNow();
  assert.equal(pad.storage.state.settings.mathStep, 5);
  assert.equal(pad.storage.state.settings.sound, false);
  assert.ok(pad.storage.state.furniture.owned.table);
});

// 1.18.2(단계를 받아서 지키기만 하는 앱) 소스. 1.19.0 을 낸 뒤 한 기기만 늦게 새로 고쳤거나, 이 버전으로 되돌린 때.
test('단계를 지키기만 하는 앱(1.18.2)과 섞어 써도 단계가 남고, 그 앱에서 나이를 바꾸면 그 나이의 첫 단계가 된다', async t => {
  const keeper = oldSources('3790e6d');
  if (!keeper) return t.skip('git 기록 없음');
  keeper.unshift(sources[0]);
  const { GameRules } = yardScene.window;
  const step = d => GameRules.mathStep(d.storage.state.settings);
  const server = backend();
  const pad = await opened(server, { caught: [25] });
  const phone = await opened(server, { caught: [7] }, undefined, keeper);
  await pair(server, pad, phone);
  pad.storage.update({ settings: plain(GameRules.stepSubject({ ...GameRules.ageSettings(6) }, 'math', 1)) }, true);
  await pad.runTimers(); await phone.sync.syncNow();
  assert.equal(phone.sync.status.state, 'synced');
  assert.equal(phone.storage.state.settings.mathStep, 5, '받아서 지킨다');
  // 다른 설정만 바꾸면 단계는 그대로.
  phone.storage.update({ caught: [...phone.caught(), 4], settings: { sound: false } }, true);
  await phone.runTimers(); await pad.sync.syncNow();
  assert.equal(step(pad), 5);
  // 단계를 모르는 화면에서 수학 나이만 7세로: 저장된 단계(5)와 어긋나므로 50까지로 본다.
  phone.storage.update({ settings: { mathAge: 7 } }, true);
  await phone.runTimers(); await pad.sync.syncNow();
  assert.equal(pad.storage.state.settings.mathStep, 5);
  assert.equal(step(pad), 6);
  // 1.19.0 이 쓴 수첩과 백업을 1.18.2 로 다시 열어도 열린다(되돌리기).
  const reopened = device(server, pad.values, keeper);
  await reopened.storage.init();
  await reopened.storage.authenticate('login', NAME, PIN);
  assert.deepEqual(reopened.caught(), [4, 7, 25]);
  assert.equal(reopened.storage.state.settings.mathStep, 5);
  await phone.storage.importBackup(await pad.storage.exportBackup());
  assert.equal(phone.storage.state.settings.mathStep, 5);
});

test('수학 단계는 두 기기에서 나중에 바꾼 쪽으로 맞춰지고, 단계가 없던 수첩과 묶어도 남는다', async () => {
  const server = backend();
  const pad = await opened(server, { caught: [25] });
  const phone = await opened(server, { caught: [7] });
  await pair(server, pad, phone);
  pad.storage.update({ settings: { mathAge: 5, mathStep: 2 } }, true);
  await pad.runTimers(); await phone.sync.syncNow();
  assert.equal(phone.storage.state.settings.mathStep, 2);
  phone.storage.update({ settings: { mathStep: 3 } }, true);
  await phone.runTimers(); await pad.sync.syncNow();
  assert.equal(pad.storage.state.settings.mathStep, 3);
});

// 2026-12-03 세미 님 신고 「타기기연결햇더니 갑자기 열쇠안내뜨면서 마당어쩌고 함」(1.10.4).
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const summary = d => {
  const s = d.storage.state;
  return { caught: s.caught.length, opened: [...(s.yardsOpen || [])].sort(), stamps: s.stamps.length, companions: [...s.companions] };
};

test('묶기 전에 한쪽에서 「처음부터 다시」 한 적이 있어도 묶을 때 다른 쪽 기록을 지우지 않는다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: range(1, 40) });
  const pad = await opened(server);
  await pad.storage.reset(PIN);
  pad.storage.update({ caught: [150] });
  // 아이패드에 창이 하나 더 열려 있었다(묶기 전 초기화 경계를 들고 있음). 묶은 뒤 그 창에서 잡아도 합친 기록을 덮지 않는다.
  const padWindow = device(server, pad.values);
  await padWindow.storage.init();
  await pair(server, phone, pad);
  for (const d of [phone, pad]) assert.deepEqual(d.caught(), [...range(1, 40), 150]);
  padWindow.storage.update({ caught: [...padWindow.caught(), 151] });
  assert.deepEqual(padWindow.caught(), [...range(1, 40), 150, 151]);
  assert.deepEqual(JSON.parse(pad.values.get('poke-adventure:device-save:v1')).state.caught, [...range(1, 40), 150, 151]);
  // 묶은 뒤의 「처음부터 다시」는 지금처럼 다른 기기도 새 기록으로 바꾼다.
  await startAgain(pad);
  await phone.sync.syncNow();
  assert.deepEqual(phone.caught(), []);
});

test('옛 앱(1.22.1)이 로그아웃 전·오프라인에서 한 초기화가 늦게 와도 그사이 잡은 포켓몬이 남는다', async t => {
  let old;
  try { old = ['js/data/pokemon.js', 'js/core.js', 'js/storage.js', 'js/device-sync.js'].map(file => execFileSync('git', ['show', 'd7cce89:' + file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
  catch { t.skip('d7cce89 이 없는 얕은 체크아웃'); return; }
  for (const code of [old, sources]) for (const away of ['로그아웃', '오프라인']) {
    const server = backend();
    const phone = await opened(server, { caught: range(1, 40) }, undefined, code), pad = await opened(server, {}, undefined, old);
    await pair(server, phone, pad);
    phone.storage.update({ yard: [3, 4], companion: 7, companions: [7] }, true);
    await phone.sync.syncNow(); await pad.sync.syncNow();
    pad.setOffline(away === '오프라인');
    await pad.storage.reset(PIN);
    if (away === '로그아웃') await pad.storage.logout();
    phone.storage.update({ caught: range(1, 88) }); await phone.sync.syncNow();
    // 아이폰이 오프라인에서 잡아 아직 못 올린 두 마리도 남아야 한다.
    phone.setOffline(true); phone.storage.update({ caught: range(1, 90) });
    pad.setOffline(false);
    if (away === '로그아웃') await pad.storage.authenticate('login', NAME, PIN);
    pad.storage.update({ caught: [150] });
    await pad.sync.syncNow(); await pad.sync.syncNow();
    phone.setOffline(false);
    await phone.sync.syncNow();
    assert.deepEqual(phone.caught(), [...range(1, 90), 150], away);
    assert.deepEqual(plain(phone.storage.state.yard), [3, 4]); assert.equal(phone.storage.state.companion, 7);
    const row = [...server.store.records.values()][0], revision = row.revision;
    assert.deepEqual(row.state.caught, [...range(1, 90), 150]);
    await pad.sync.syncNow(); await pad.sync.syncNow(); await pad.sync.syncNow();
    assert.equal(row.revision, revision, '초기화한 옛 앱이 되풀이해 올려도 기록 번호가 오르지 않음');
    // 비워 둔 기기가 새 앱을 받으면 서버 기록으로 돌아온다.
    const updated = await opened(server, {}, pad.values);
    assert.deepEqual(updated.caught(), [...range(1, 90), 150]);
    assert.deepEqual(plain(updated.storage.state.yard), [3, 4]);
  }
});

test('처음부터 다시: 연결이 없거나 서버가 못 받으면 아무것도 지우지 않고, 받으면 두 기기가 새로 시작한다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] }), pad = await opened(server, { caught: [7] });
  await pair(server, phone, pad);
  phone.setOffline(true);
  await assert.rejects(startAgain(phone), /인터넷에 연결/);
  assert.deepEqual(phone.caught(), [7, 25]);
  phone.setOffline(false);
  server.setEnabled(false);
  await assert.rejects(startAgain(phone), /지금은 서버 맞추기를 쓸 수 없어요/);
  server.setEnabled(true);
  assert.deepEqual(phone.caught(), [7, 25]);
  // 답이 끊기면 실패로 알리고, 서버가 받았던 초기화는 다음 맞추기에서 따라간다.
  const lost = server.pauseNext('POST', true), resetting = startAgain(phone);
  await lost.ready; lost.respond();
  await assert.rejects(resetting, /인터넷에 연결/);
  await phone.sync.syncNow();
  assert.deepEqual(phone.caught(), []);
  // 다른 기기가 그사이 올렸어도(번호 어긋남) 받아서 다시 보낸다.
  await pad.sync.syncNow();
  pad.storage.update({ caught: [1, 2] }); await pad.sync.syncNow();
  await startAgain(phone); await pad.sync.syncNow();
  for (const d of [phone, pad]) assert.deepEqual(d.caught(), []);
  server.store.devices.clear();
  phone.storage.update({ caught: [9] });
  await assert.rejects(startAgain(phone), /지우지 못했어요/);
  assert.deepEqual(phone.caught(), [9]);
  assert.equal(phone.sync.linked, false);
});

test('같은 열쇠로 두 기기가 다른 마을을 열었어도 묶은 뒤 어느 마을도 닫히지 않고 맞추기가 멈춘다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: range(1, 30) });
  phone.storage.update({ yardsOpen: ['forest', 'sea'] });
  const pad = await opened(server, { caught: range(1, 30) });
  pad.storage.update({ yardsOpen: ['doll'] });
  await pair(server, phone, pad);
  await pad.sync.syncNow(); await phone.sync.syncNow();
  for (const d of [phone, pad]) assert.deepEqual(summary(d).opened, ['doll', 'forest', 'sea']);
  const revision = [...server.store.records.values()][0].revision;
  await pad.sync.syncNow(); await phone.sync.syncNow(); await pad.runTimers(); await phone.runTimers();
  assert.equal([...server.store.records.values()][0].revision, revision, '두 기기가 서로 마을을 번갈아 고치지 않음');
});

test('같은 마을은 한 번, 서로 다른 마을의 비용은 모두 더하고 다음 개방에 반영한다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: range(1, 50) });
  const pad = await opened(server);
  await pair(server, phone, pad);
  for (const d of [phone, pad]) assert.equal(d.storage.openYard('harbor'), true);
  assert.equal(phone.storage.openYard('space'), true);
  assert.equal(pad.storage.openYard('train'), true);
  phone.storage.update({ yards: { harbor: [25], space: [7] } }, true);
  pad.storage.update({ yards: { train: [1] } }, true);
  await Promise.all([phone.sync.syncNow(), pad.sync.syncNow()]);
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  for (const d of [phone, pad]) {
    assert.deepEqual(plain(d.storage.state.yardKeySpent), { harbor: 1, space: 3, train: 2 });
    assert.deepEqual(plain(d.storage.state.yards), { harbor: [25], space: [7], train: [1] });
    assert.equal(d.storage.openYard('pond'), false);
  }
  const row = [...server.store.records.values()][0];
  const revision = row.revision;
  await phone.runTimers();
  await pad.runTimers();
  assert.equal(row.revision, revision, '동시 개방 뒤 양쪽 기록이 다시 올라가지 않음');
  pad.storage.update({ caught: range(1, 79) });
  assert.equal(pad.storage.openYard('pond'), false);
  pad.storage.update({ caught: range(1, 80) });
  assert.equal(pad.storage.openYard('pond'), true);
  await pad.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(phone.storage.state.yardKeySpent.pond, 1);
});

test('마을 가격을 모르는 1.11.16 앱을 연결하고 교차 저장해도 실제 가격과 새 배치가 남는다', async t => {
  const old = oldSources('0707c05');
  if (!old) return t.skip('git 기록 없음');
  const server = backend();
  const pad = await opened(server, { caught: range(1, 90) });
  assert.equal(pad.storage.openYard('cloud'), true);
  assert.equal(pad.storage.openYard('space'), true);
  pad.storage.update({ yards: { space: [4], cloud: [7] } }, true);
  await setPlayLimit(pad, 'catches', 3);
  const phone = await opened(server, { caught: range(1, 70), yardsOpen: ['space', 'gem'], yards: { gem: [25] } }, undefined, old);
  await pair(server, pad, phone);
  assert.equal(phone.sync.status.state, 'synced');
  assert.deepEqual(plain(phone.storage.state.yardsOpen), ['gem', 'space']);
  assert.equal(phone.storage.state.yardKeySpent, undefined);
  // 옛 앱에서 처음 묶을 때는 그 앱의 기존 동작대로 서버에 있던 배치를 읽는다.
  assert.deepEqual(plain(phone.storage.state.yards), { space: [4] });
  assert.equal(phone.storage.state.playLimit.amount, 3);
  phone.storage.update({ yardsOpen: ['gem', 'space', 'dino'], yards: { gem: [], space: [4], dino: [6] } }, true);
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  assert.deepEqual(plain(pad.storage.state.yardKeySpent), { space: 3, cloud: 3, gem: 1, dino: 1 });
  assert.deepEqual(plain(pad.storage.state.yards), { space: [4], cloud: [7], gem: [], dino: [6] });
  assert.equal(pad.storage.openYard('pond'), false, '서버와 같은 실제 지출 8개를 반영');
  assert.equal(phone.sync.status.state, 'synced');
});

test('다른 기기에서 받은 기록은 savechange 에 remote 로 알린다(열쇠 축하 카드는 직접 잡을 때만)', async () => {
  const server = backend();
  const phone = await opened(server, { caught: range(1, 40), companion: 25, companions: [25, 1] });
  const pad = await opened(server, { caught: [150], companion: 150, companions: [150] });
  pad.events.length = 0;
  await pair(server, phone, pad);
  // 새 기기에서 나중에 고른 친구가 처음 쓰던 기기 친구를 덮지 않는다.
  for (const d of [phone, pad]) assert.deepEqual(summary(d).companions, [25, 1]);
  const grew = pad.events.filter(event => event.type === 'savechange' && event.detail?.remote);
  assert.ok(grew.length >= 1, '합친 기록은 remote 표시');
  pad.events.length = 0;
  pad.storage.update({ caught: [...pad.caught(), 151] });
  assert.ok(pad.events.some(event => event.type === 'savechange' && !event.detail?.remote), '직접 잡은 것은 remote 아님');
});

test('다른 기기에서 이어 잡고 오프라인에서 중복 포획해도 한도 도달을 한 번만 맞춘다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server);
  await setPlayLimit(phone, 'catches', 3);
  await pair(server, phone, pad);
  phone.storage.completeCapture(4);
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  assert.deepEqual(Array.from(pad.storage.state.playLimit.caught ?? []), [4]);
  phone.setOffline(true);
  phone.storage.completeCapture(7);
  pad.storage.completeCapture(7);
  pad.storage.completeCapture(1);
  await pad.sync.syncNow();
  phone.setOffline(false);
  await phone.runTimers();
  for (const device of [phone, pad]) assert.deepEqual(plain(device.storage.state.playLimit.caught), [1, 4, 7]);
  assert.deepEqual([...server.store.records.values()][0].state.playLimit.caught, [1, 4, 7]);
});

test('부모가 다시 열면 늦게 온 앞 놀이의 포획은 도감에만 합쳐진다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server);
  await setPlayLimit(phone, 'catches', 1);
  await pair(server, phone, pad);
  pad.setOffline(true);
  pad.storage.completeCapture(7);
  phone.storage.completeCapture(4);
  await phone.sync.syncNow();

  assert.equal(await phone.storage.restartPlayLimit(PIN), true);
  await phone.sync.syncNow();
  pad.setOffline(false);
  await pad.runTimers();
  await phone.sync.syncNow();

  assert.deepEqual(plain(pad.storage.state.playLimit), plain(phone.storage.state.playLimit));
  assert.equal(pad.storage.state.playLimit.amount, 1);
  assert.deepEqual(plain(pad.storage.state.playLimit.caught), []);
  assert.deepEqual(pad.caught(), [4, 7, 25]);
  assert.deepEqual(phone.caught(), [4, 7, 25]);
});

test('새 기기가 연결하면 먼저 연결된 수첩의 놀이를 받고, 묶인 기기의 재로그인은 두 기기에서 새 놀이를 연다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const pad = await opened(server);
  await setPlayLimit(phone, 'catches', 1);
  phone.storage.completeCapture(4);
  await setPlayLimit(pad, 'none', 0);
  await pair(server, phone, pad);
  assert.deepEqual(plain(pad.storage.state.playLimit), plain(phone.storage.state.playLimit));
  assert.deepEqual(plain(pad.storage.state.playLimit.caught), [4]);

  await phone.storage.logout();
  const choice = await phone.storage.authenticate('login', NAME, PIN, true);
  assert.equal(phone.storage.user, null);
  assert.deepEqual(plain(pad.storage.state.playLimit.caught), [4]);
  choice.start('time', 10);
  phone.sync.flush();
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  assert.deepEqual(plain(pad.storage.state.playLimit), plain(phone.storage.state.playLimit));
  assert.equal(pad.storage.state.playLimit.amount, 10);
  assert.deepEqual(plain(pad.storage.state.playLimit.elapsedByDevice), {});
  assert.deepEqual(pad.caught(), [4, 25]);

  const fromSettings = await pad.storage.confirmPlayLimit(PIN);
  assert.deepEqual(plain(fromSettings.limit), { mode: 'time', amount: 10 });
  fromSettings.start('catches', 3);
  pad.sync.flush();
  await pad.sync.syncNow();
  await phone.sync.syncNow();
  assert.deepEqual(plain(phone.storage.state.playLimit), plain(pad.storage.state.playLimit));
  assert.equal(phone.storage.state.playLimit.amount, 3);
  assert.deepEqual(plain(phone.storage.state.playLimit.caught), []);
});

test('시간은 폰을 닫으며 올리고 패드가 이어 사용한다. 늦게 온 앞 창의 GET은 현재 기록 번호를 당기지 않는다', async () => {
  const server = backend();
  const phone = await opened(server);
  const pad = await opened(server);
  await setPlayLimit(phone, 'time', 10);
  await pair(server, phone, pad);
  const original = phone.storage.state.playLimit.id;
  phone.storage.addPlayTime(original, 599000);
  phone.fire('pagehide');
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  pad.storage.addPlayTime(original, 1000);
  await pad.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(Object.values(phone.storage.state.playLimit.elapsedByDevice).reduce((a, b) => a + b), 600000);

  const late = server.pauseNext('GET');
  const polling = phone.sync.syncNow();
  await late.ready;
  try {
    await setPlayLimit(pad, 'none', 0);
    await pad.sync.syncNow();
    const tab = await opened(server, {}, phone.values);
    assert.equal(tab.storage.state.playLimit.mode, 'none');
    const linkKey = 'poke-adventure:sync-link:v1';
    const updated = phone.values.get(linkKey);
    late.respond();
    await polling;
    assert.equal(phone.values.get(linkKey), updated);
    assert.equal(phone.storage.syncState().playLimit.mode, 'none');
  } finally {
    late.respond();
    await polling;
  }
});

test('가구 주문 응답이 끊겨도 다시 연결하면 결제 한 건을 받고 오프라인 배치는 이어진다', async () => {
  const server = backend();
  const phone = await opened(server);
  const pad = await opened(server);
  const context = vm.createContext({ window: {} });
  vm.runInContext(sources[0], context);
  const caught = context.window.POKEMON.filter(pokemon => pokemon.gen === 1 && pokemon.tier !== 'legend').map(pokemon => pokemon.id);
  phone.storage.update({ caught });
  for (const id of [152, 153, 154, 155, 156, 157]) phone.storage.completeCapture(id, { learned: true });
  await pair(server, phone, pad);
  const lostResponse = server.pauseNext('POST', true);
  const submitted = phone.sync.purchase('furniture', 'planter');
  await lostResponse.ready;
  assert.equal(await pad.sync.purchase('furniture', 'bench'), 'bought');
  lostResponse.respond();
  assert.equal(await submitted, 'offline');
  await phone.sync.syncNow();
  await pad.sync.syncNow();
  assert.deepEqual(Object.keys(phone.storage.state.furniture.owned).sort(), ['bench', 'planter']);
  assert.deepEqual(plain(phone.storage.state.furniture), plain(pad.storage.state.furniture));
  pad.setOffline(true);
  assert.equal(await pad.sync.purchase('furniture', 'stoneLamp'), 'offline');
  assert.equal(pad.storage.placeFurniture('planter', 'meadow', 7), true);
  await pad.sync.syncNow();
  assert.equal(Object.hasOwn(pad.storage.state.furniture.owned, 'stoneLamp'), false);
  pad.setOffline(false);
  await pad.sync.syncNow();
  await phone.sync.syncNow();
  assert.equal(phone.storage.state.furniture.moves.planter[2], 7);
  const backup = await phone.storage.exportBackup();
  assert.equal(pad.storage.placeFurniture('planter', null, null), true);
  await pad.sync.syncNow();
  await phone.sync.syncNow();
  await phone.storage.importBackup(backup);
  assert.equal(phone.storage.state.furniture.moves.planter.length, 1);
});

// 여러 수첩(1.13.0): 기기 묶음은 수첩마다 따로다. 수첩을 바꿔도 앞 수첩의 기록·열쇠가 뒤 수첩으로 넘어가지 않는다.
const LINK = 'poke-adventure:sync-link:v1';
// settle: 맞추기 요청이 줄 서 있는 동안(멈춰 둔 응답을 기다리는 중)에는 false 로 불러 기다리지 않는다.
async function second(d, name = '둘째수첩', settle = true) {
  await d.storage.logout();
  await d.storage.authenticate('register', name, PIN);
  if (settle) await d.sync.syncNow();
  return d.storage.notebooks.find(item => item.name === name).id;
}

test('수첩마다 따로 묶는다: 묶인 수첩을 닫고 다른 수첩을 열면 서버와 주고받지 않고, 그 수첩은 자기 열쇠로 따로 묶인다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  await phone.sync.createCode();
  const firstLink = phone.values.get(LINK);
  const id = await second(phone);
  assert.equal(phone.sync.linked, false); assert.equal(phone.sync.status.state, 'idle');
  const before = server.requests;
  phone.storage.update({ caught: [7] });
  await phone.runTimers(); phone.fire('pagehide');
  await phone.sync.syncNow();
  assert.equal(server.requests, before, '안 묶인 수첩은 서버에 아무것도 보내지 않음');
  assert.equal(phone.values.get(LINK), firstLink);
  const code = await phone.sync.createCode();
  const secondLink = JSON.parse(phone.values.get(LINK + ':' + id));
  assert.notEqual(secondLink.key, JSON.parse(firstLink).key);
  assert.equal(phone.values.get(LINK), firstLink, '첫 수첩의 열쇠 칸은 그대로');
  // 둘째 수첩 코드로 묶은 다른 기기는 둘째 수첩 기록만 받는다.
  const pad = await opened(server);
  await pad.sync.join(code.code);
  assert.deepEqual(pad.caught(), [7]);
  // 첫 수첩으로 돌아오면 첫 수첩 열쇠로 다시 맞춘다.
  await phone.storage.logout();
  await phone.storage.authenticate('login', NAME, PIN, false, '');
  await phone.sync.syncNow();
  assert.equal(phone.sync.linked, true); assert.equal(phone.sync.status.state, 'synced'); assert.deepEqual(phone.caught(), [25]);
});

test('올리는 중에 수첩을 바꾸면 늦게 온 답을 새 수첩에 쓰지 않는다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  await phone.sync.createCode();
  const pad = await opened(server);
  await pad.sync.join((await phone.sync.createCode()).code);
  pad.storage.update({ caught: [25, 4] });
  await pad.sync.syncNow();
  // 폰이 올리는 동안(서버는 409 로 패드 기록을 돌려준다) 부모가 로그아웃하고 다른 수첩을 연다.
  phone.storage.update({ caught: [25, 7] });
  const put = server.pauseNext('PUT');
  phone.sync.flush();
  await put.ready;
  const firstLink = phone.values.get(LINK);
  const id = await second(phone, '둘째수첩', false);
  put.respond();
  await phone.sync.syncNow();
  assert.deepEqual(phone.caught(), [], '앞 수첩 기록이 새 수첩에 합쳐지지 않음');
  assert.equal(phone.values.has(LINK + ':' + id), false, '새 수첩에 열쇠가 생기지 않음');
  assert.equal(phone.values.get(LINK), firstLink, '앞 수첩 열쇠의 판 번호도 그대로');
  await phone.storage.logout();
  await phone.storage.authenticate('login', NAME, PIN, false, '');
  await phone.sync.syncNow();
  assert.deepEqual(phone.caught(), [4, 7, 25], '앞 수첩은 다시 열 때 이어서 맞춘다');
});

test('코드를 만드는 중에 수첩을 바꾸면 받은 열쇠를 새 수첩에 쓰지 않는다', async () => {
  const server = backend();
  const phone = await opened(server, { caught: [25] });
  const post = server.pauseNext('POST');
  const creating = phone.sync.createCode();
  await post.ready;
  const id = await second(phone, '둘째수첩', false);
  post.respond();
  await assert.rejects(creating, /수첩이 바뀌었어요/);
  assert.equal(phone.values.has(LINK + ':' + id), false); assert.equal(phone.values.has(LINK), false);
  assert.equal(phone.sync.linked, false);
});

test('두 마당에서 바꾼 친구는 다른 기기와 다시 연 앱에 그대로 남고, 같은 바꾸기가 두 번 들어와도 한 번만 바뀐다', async () => {
  const server = backend();
  const caught = Array.from({ length: 30 }, (_, i) => i + 1);
  const phone = await opened(server, { caught, companions: [1], companion: 1, yard: [1, 2], yards: { snow: [3, 4] } });
  const pad = await opened(server);
  await pair(server, phone, pad);
  const swap = (d, here, id, otherId) => d.storage.updateYards(state => swapYards(state, here, id, otherId)?.patch);
  const yards = d => plain([d.storage.state.yard, d.storage.state.yards]);

  assert.equal(swap(phone, 'meadow', 4, 1), true);
  assert.equal(swap(phone, 'meadow', 4, 1), false, '두 번째 누르기');
  assert.deepEqual(yards(phone), [[4, 2], { snow: [3, 1] }]);
  await phone.runTimers(); await pad.sync.syncNow();
  assert.deepEqual(yards(pad), [[4, 2], { snow: [3, 1] }]);

  // 패드에서 잡기만 한 기록은 설정보다 늦어도 폰에서 바꾼 자리를 되돌리지 않는다.
  pad.setOffline(true);
  pad.storage.update({ caught: [...caught, 40] });
  swap(phone, 'snow', 2, 3);
  await phone.runTimers();
  pad.setOffline(false);
  await pad.runTimers(); await phone.sync.syncNow();
  for (const d of [phone, pad]) assert.deepEqual(yards(d), [[4, 3], { snow: [2, 1] }]);

  const reopened = await opened(server, {}, phone.values);
  assert.deepEqual(yards(reopened), [[4, 3], { snow: [2, 1] }]);
});
