// 두 기기(아이폰·아이패드)를 vm 으로 띄워 실제 서버 핸들러(메모리 저장소)에 붙이는 시험 도우미.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createHandler } from '../api/sync.mjs';
import { memoryStore } from '../lib/sync-store.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
export const sources = ['js/data/pokemon.js', 'js/core.js', 'js/storage.js', 'js/device-sync.js'].map(read);
export const yardScene = vm.createContext({ window: {} });
for (const file of ['js/core.js', 'js/yard.js']) vm.runInContext(read(file), yardScene);
export const { swapYards } = yardScene.window.YardScene;
export const plain = value => JSON.parse(JSON.stringify(value));
export const NAME = '부모수첩', PIN = '2468';

export function backend() {
  let late = 0;
  const store = memoryStore(() => Date.now() + late);
  let enabled = true, requests = 0;
  let paused = null;
  const handler = createHandler(() => store, () => enabled, () => 'test-secret');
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
  return { store, fetch, setEnabled(value) { enabled = value; }, later(ms) { late += ms; }, get requests() { return requests; },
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
export function device(server, values = new Map(), code = sources) {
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
    fireTimers() { while (timers.length) timers.shift()(); },
    async runTimers() { while (timers.length) timers.shift()(); await window.DeviceSync.syncNow(); },
    caught() { return plain(window.GameStorage.state.caught); }
  };
}
export async function opened(server, setup = {}, values, code, name = NAME, pin = PIN) {
  const d = device(server, values, code);
  await d.storage.init();
  await d.storage.authenticate(values?.size ? 'login' : 'register', name, pin);
  if (Object.keys(setup).length) d.storage.update(setup, Boolean(setup.companions));
  await d.sync.syncNow();
  return d;
}
// 1.23.0 까지의 앱은 10분짜리 코드를 만들고 코드만 보낸다.
const isOld = d => Boolean(d.sync.createCode);
export async function codeOf(d) {
  if (isOld(d)) return (await d.sync.createCode()).code;
  if (d.sync.needsAccount) assert.deepEqual(plain(await d.sync.enroll(PIN)), {});
  return d.sync.account.code;
}
// 화면처럼: 새 기기가 코드와 비밀번호로 받은 수첩을, 연 수첩에 붙인다.
export async function joinBy(server, d, code) {
  if (isOld(d)) return d.sync.join(code);
  d.sync.attach(await d.sync.join(code, PIN));
  await d.sync.syncNow();
}
export async function pair(server, a, b) {
  const code = await codeOf(a);
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  await joinBy(server, b, code);
  await a.sync.syncNow();
}
