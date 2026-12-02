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
const sources = ['js/core.js', 'js/storage.js', 'js/device-sync.js'].map(read);
const plain = value => JSON.parse(JSON.stringify(value));
const NAME = '부모수첩', PIN = '2468';

function backend() {
  const store = memoryStore();
  let enabled = true, requests = 0;
  const handler = createHandler(() => store, () => enabled);
  async function fetch(url, options = {}) {
    requests++;
    const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (options.body) headers['content-length'] = String(Buffer.byteLength(options.body));
    const response = { headers: {}, setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await handler({ method: options.method || 'GET', headers, body: options.body }, response);
    return { status: response.statusCode, json: async () => response.body };
  }
  return { store, fetch, setEnabled(value) { enabled = value; }, get requests() { return requests; } };
}

// values: 기기 하나의 localStorage(같은 기기의 두 창은 같은 Map 을 쓴다).
// code: 앱 소스(기본은 지금 소스, 옛 앱 시험은 1.8.0 소스).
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
  const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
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
  await phone.storage.reset(PIN);
  await phone.sync.syncNow(); await pad.sync.syncNow();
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
function oldSources() {
  try { return ['js/core.js', 'js/storage.js', 'js/device-sync.js'].map(file => execFileSync('git', ['show', `1e8eb32:${file}`], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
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
