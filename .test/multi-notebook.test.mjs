// 여러 수첩(1.13.0, lat.md/multi-notebook-1.13.0-2026-12-13.md): 첫 수첩은 옛 칸 그대로, 둘째부터 새 칸. 수첩 지우기. 이전 버전(1.12.2)으로 되돌려도 첫 수첩이 열린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const NOW = [read('js/core.js'), read('js/storage.js')];
const plain = value => JSON.parse(JSON.stringify(value));
const KEY = 'poke-adventure:device-save:v1';
const DEVICE_KEY = 'poke-adventure:device-id:v1';
const LINK_KEY = 'poke-adventure:sync-link:v1';
const UNLOCK_KEY = 'poke-adventure:unlocked:v1';
const LEGACY = 'pokemon-journey-v1:';
const START = Date.parse('2026-12-13T03:00:00Z');
const HOUR = 60 * 60 * 1000;
const PIN = '2468';

// values: 기기 하나의 localStorage. 같은 Map 을 넘기면 같은 기기의 다른 창(또는 다시 불러온 페이지)이다.
function tab(values = new Map(), code = NOW, clock = { now: START }) {
  let blocked = false;
  const listeners = new Map(), events = [];
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (blocked) throw Error('저장 용량 부족'); values.set(key, String(value)); },
    removeItem: key => values.delete(key),
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null
  };
  const window = { crypto: webcrypto, addEventListener(name, fn) { listeners.set(name, fn); }, dispatchEvent(event) { events.push(event); } };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [clock.now])); } static now() { return clock.now; } }
  const context = vm.createContext({ window, localStorage, crypto: webcrypto, Date: Clock, Intl, TextEncoder, Uint8Array, setTimeout, clearTimeout,
    CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } } });
  vm.runInContext(code[0], context); context.GameRules = window.GameRules; vm.runInContext(code[1], context);
  return { storage: window.GameStorage, values, events, clock, block(value) { blocked = value; }, fire: (name, event) => listeners.get(name)?.(event) };
}
async function device(names, values = new Map()) {
  const t = tab(values);
  await t.storage.init();
  for (const name of names) {
    t.clock.now += 1000;
    await t.storage.authenticate('register', name, PIN);
    await t.storage.logout();
  }
  return t;
}
const slots = values => [...values.keys()].filter(key => key.startsWith(KEY)).sort();

test('수첩이 하나도 없는 기기의 첫 수첩은 옛 칸에, 둘째부터는 새 칸에 만들고 있던 칸은 한 글자도 바꾸지 않는다', async () => {
  const t = await device(['연우']);
  assert.deepEqual(slots(t.values), [KEY]);
  assert.deepEqual(Object.keys(JSON.parse(t.values.get(KEY))).sort(), ['credential', 'failedAttempts', 'lockVersion', 'lockedUntil', 'revision', 'state', 'user', 'version'], '옛 칸 모양 그대로(새 필드 없음)');
  const first = t.values.get(KEY);
  t.clock.now += 1000;
  await t.storage.authenticate('register', '서아', PIN);
  assert.equal(t.values.get(KEY), first);
  assert.equal(slots(t.values).length, 2);
  assert.match(slots(t.values)[1], /^poke-adventure:device-save:v1:[a-z0-9]{16}$/);
  assert.deepEqual(plain(t.storage.notebooks).map(item => item.name), ['연우', '서아'], '만든 순서');
  assert.equal(t.storage.notebooks[0].id, '');
  // 기록은 수첩마다 따로 쌓인다.
  t.storage.update({ caught: [25, 7] });
  await t.storage.logout();
  await t.storage.authenticate('login', '연우', PIN, false, '');
  assert.deepEqual(plain(t.storage.state.caught), []);
  t.storage.update({ caught: [1] });
  await t.storage.logout();
  await t.storage.authenticate('login', '서아', PIN, false, t.storage.notebooks[1].id);
  assert.deepEqual(plain(t.storage.state.caught), [7, 25]);
});

test('둘째 수첩을 저장하지 못하면 만들지 않고, 첫 수첩은 그대로 열린다', async () => {
  const t = await device(['연우']);
  const first = t.values.get(KEY);
  t.block(true);
  await assert.rejects(t.storage.authenticate('register', '서아', PIN), /저장하지 못했어요/);
  assert.equal(t.storage.user, null); assert.deepEqual(slots(t.values), [KEY]); assert.equal(t.values.get(KEY), first);
  t.block(false);
  await t.storage.authenticate('login', '연우', PIN);
  assert.equal(t.storage.user.name, '연우');
});

test('이름을 눌러 열면 그 칸의 비밀번호만 보고, 이름을 적어 열면 이름으로 찾는다. 틀린 답은 1초 늦게 온다', async () => {
  const t = await device(['연우', '서아']);
  const second = t.storage.notebooks[1].id;
  let started = performance.now();
  await assert.rejects(t.storage.authenticate('login', '서아', '0000', true, second), /^Error: 비밀번호가 맞지 않아요\.$/);
  assert.ok(performance.now() - started >= 950);
  started = performance.now();
  await assert.rejects(t.storage.authenticate('login', '없는이름', PIN, true), /^Error: 이름 또는 비밀번호가 맞지 않아요\.$/);
  assert.ok(performance.now() - started >= 950, '없는 이름도 틀린 비밀번호처럼 늦게');
  await assert.rejects(t.storage.authenticate('login', '연우', PIN, true, second), /비밀번호가 맞지 않아요/, '다른 수첩 칸에 이름을 바꿔 넣어도 열리지 않음');
  await assert.rejects(t.storage.authenticate('login', '서아', PIN, true, '../etc'), /다시 골라/);
  const choice = await t.storage.authenticate('login', '서아', PIN, true);
  assert.equal(t.storage.user, null, '한도를 고르기 전에는 열지 않음');
  choice.start('none', 0);
  assert.equal(t.storage.user.name, '서아');
});

test('같은 이름의 수첩과 다섯 번째 수첩은 만들지 않는다', async () => {
  const t = await device(['연우', '서아', '하준']);
  await assert.rejects(t.storage.authenticate('register', '연우', PIN), /이 이름의 수첩이 이미 있어요/);
  await assert.rejects(t.storage.authenticate('register', 'ＡＢ', PIN).then(() => t.storage.logout()).then(() => t.storage.authenticate('register', 'ab', PIN)), /이 이름의 수첩이 이미 있어요|네 개까지/, '전각·대소문자만 다른 이름');
  assert.equal(t.storage.canAddNotebook, false);
  await assert.rejects(t.storage.authenticate('register', '지호', PIN), /네 개까지/);
  assert.equal(slots(t.values).length, 4);
});

test('한 칸이 깨져도 다른 수첩은 열리고, 깨진 칸은 이름 없이 알리며 덮어쓰지 않는다', async () => {
  const t = await device(['연우', '서아']);
  const second = slots(t.values)[1];
  t.values.set(second, '{"broken":true}');
  const next = tab(t.values); await next.storage.init();
  assert.deepEqual(plain(next.storage.notebooks).map(item => item.name), ['연우', null]);
  await next.storage.authenticate('login', '연우', PIN, false, '');
  assert.equal(next.storage.user.name, '연우');
  await next.storage.logout();
  await assert.rejects(next.storage.authenticate('login', '서아', PIN, false, next.storage.notebooks[1].id), /읽지 못했어요/);
  next.clock.now += 1000;
  await next.storage.authenticate('register', '하준', PIN);
  assert.equal(t.values.get(second), '{"broken":true}'); assert.equal(slots(t.values).length, 3);
});

test('다시 불러오면 마지막에 연 수첩을 이어서 열고, 다른 창의 로그아웃은 그 유지 기록을 지우지 않는다', async () => {
  const t = await device(['연우', '서아']);
  const a = tab(t.values); await a.storage.init();
  await a.storage.authenticate('login', '연우', PIN, false, '');
  const b = tab(t.values); b.clock.now = START + 60000; await b.storage.init();
  assert.equal(b.storage.user.name, '연우', '같은 수첩을 이어서');
  await b.storage.logout();
  await b.storage.authenticate('login', '서아', PIN, false, b.storage.notebooks[1].id);
  b.storage.update({ caught: [25] });
  assert.equal(JSON.parse(t.values.get(UNLOCK_KEY)).name, '서아');
  assert.deepEqual(Object.keys(JSON.parse(t.values.get(UNLOCK_KEY))).sort(), ['expiresAt', 'lastActive', 'lockVersion', 'name', 'openedDay'], '유지 칸은 옛 버전이 읽는 네 값에 비밀번호로 연 날짜만 더한다');
  // 연우 창이 잠겨도(다른 창이 로그아웃시킴) 서아 창의 유지 기록은 남는다.
  a.fire('storage', { key: KEY });
  assert.equal(a.storage.user, null);
  assert.equal(JSON.parse(t.values.get(UNLOCK_KEY)).name, '서아');
  const reload = tab(t.values); reload.clock.now = START + 2 * 60000; await reload.storage.init();
  assert.equal(reload.storage.user.name, '서아'); assert.deepEqual(plain(reload.storage.state.caught), [25]);
  const late = tab(t.values); late.clock.now = START + 24 * HOUR; await late.storage.init();
  assert.equal(late.storage.user, null, '다음 날이면 잠금');
});

test('다른 창이 수첩을 만들거나 지우면 잠긴 창은 목록을 다시 그리라고 알리고, 열린 창은 자기 수첩 칸만 따른다', async () => {
  const t = await device(['연우', '서아']);
  const second = slots(t.values)[1];
  const locked = tab(t.values); await locked.storage.init();
  const before = locked.events.length;
  locked.fire('storage', { key: second });
  assert.equal(locked.events.length, before + 1); assert.equal(locked.events.at(-1).type, 'savechange');
  locked.fire('storage', { key: 'pokemon-adventure:field-zoom' });
  assert.equal(locked.events.length, before + 1, '수첩 칸이 아니면 알리지 않음');
  await locked.storage.authenticate('login', '연우', PIN, false, '');
  const other = tab(t.values); await other.storage.init(); await other.storage.logout();
  await other.storage.authenticate('login', '서아', PIN, false, other.storage.notebooks[1].id);
  other.storage.update({ caught: [4] });
  const state = JSON.stringify(locked.storage.state), events = locked.events.length;
  locked.fire('storage', { key: second });
  assert.equal(JSON.stringify(locked.storage.state), state); assert.equal(locked.events.length, events); assert.equal(locked.storage.user.name, '연우');
});

test('기기 id 와 기기 묶음 열쇠 칸은 수첩마다 따로다(첫 수첩은 옛 칸 이름 그대로)', async () => {
  const t = await device(['연우', '서아']);
  const id = t.storage.notebooks[1].id;
  await t.storage.authenticate('login', '연우', PIN, false, '');
  assert.equal(t.storage.linkKey, LINK_KEY);
  const firstDevice = t.storage.adoptDevice();
  assert.equal(t.values.get(DEVICE_KEY), firstDevice);
  await t.storage.logout();
  await t.storage.authenticate('login', '서아', PIN, false, id);
  assert.equal(t.storage.linkKey, LINK_KEY + ':' + id);
  assert.equal(t.storage.state.wordsByDevice, undefined, '앞 수첩의 기기 칸이 넘어오지 않음');
  const secondDevice = t.storage.adoptDevice();
  assert.notEqual(secondDevice, firstDevice);
  assert.equal(t.values.get(DEVICE_KEY + ':' + id), secondDevice); assert.equal(t.values.get(DEVICE_KEY), firstDevice);
});

test('저장하지 못한 수첩 기록이 메모리에 남아 있으면 다른 수첩을 열지 않고, 저장되면 연다', async () => {
  const t = await device(['연우', '서아']);
  const id = t.storage.notebooks[1].id;
  await t.storage.authenticate('login', '연우', PIN, false, '');
  t.block(true);
  t.storage.update({ caught: [25] });
  assert.equal(t.storage.pending, true);
  await assert.rejects(t.storage.authenticate('login', '서아', PIN, false, id), /아직 저장하지 못한 다른 수첩 기록/);
  assert.equal(t.storage.user.name, '연우'); assert.deepEqual(plain(t.storage.state.caught), [25]);
  await assert.rejects(t.storage.authenticate('register', '하준', PIN), /아직 저장하지 못한 다른 수첩 기록/);
  t.block(false);
  await t.storage.authenticate('login', '서아', PIN, false, id);
  assert.equal(t.storage.user.name, '서아'); assert.deepEqual(plain(t.storage.state.caught), []);
  assert.deepEqual(JSON.parse(t.values.get(KEY)).state.caught, [25], '앞 수첩의 진행은 그 칸에 저장됨');
});

test('수첩 지우기: 비밀번호가 맞아야 하고, 돌려받은 함수를 불러야 지워지며, 그 수첩의 칸만 지운다', async () => {
  const t = await device(['연우', '서아']);
  const id = t.storage.notebooks[1].id;
  t.values.set(LEGACY + 'save:' + encodeURIComponent('서아'), JSON.stringify({ state: {} }));
  await t.storage.authenticate('login', '연우', PIN, false, '');
  t.storage.adoptDevice(); t.values.set(LINK_KEY, JSON.stringify({ key: 'k'.repeat(43), revision: 1 }));
  await t.storage.logout();
  await t.storage.authenticate('login', '서아', PIN, false, id);
  t.storage.adoptDevice(); t.values.set(LINK_KEY + ':' + id, JSON.stringify({ key: 'j'.repeat(43), revision: 1 }));
  const first = t.values.get(KEY);
  const started = performance.now();
  await assert.rejects(t.storage.confirmRemove('0000'), /^Error: 비밀번호가 맞지 않아요\.$/);
  assert.ok(performance.now() - started >= 950);
  assert.equal(slots(t.values).length, 2);
  const remove = await t.storage.confirmRemove(PIN);
  assert.equal(slots(t.values).length, 2, '확인만으로는 지우지 않음');
  assert.equal(remove(), '서아');
  assert.equal(t.storage.user, null);
  assert.deepEqual([...t.values.keys()].filter(key => key.includes(id) || key.startsWith(LEGACY)), [], '수첩·기기 id·묶음 열쇠·옛 임시 기록');
  assert.equal(t.values.get(KEY), first); assert.equal(t.values.has(DEVICE_KEY), true); assert.equal(t.values.has(LINK_KEY), true);
  assert.deepEqual(plain(t.storage.notebooks), [{ id: '', name: '연우' }]);
  assert.throws(() => remove(), /잠금|로그인/, '지운 뒤 다시 부르면 아무것도 지우지 않음');
});

test('수첩 지우기: 확인한 뒤 잠기거나 다른 수첩으로 바뀌었으면 지우지 않는다', async () => {
  const t = await device(['연우', '서아']);
  await t.storage.authenticate('login', '연우', PIN, false, '');
  const remove = await t.storage.confirmRemove(PIN);
  await t.storage.logout();
  await t.storage.authenticate('login', '서아', PIN, false, t.storage.notebooks[1].id);
  assert.throws(() => remove(), /다시 확인/);
  assert.equal(slots(t.values).length, 2);
  const again = await t.storage.confirmRemove(PIN);
  t.clock.now += HOUR + 1000;
  assert.throws(() => again(), /다시 확인/, '1시간이 지난 확인');
  assert.equal(slots(t.values).length, 2);
});

test('첫 수첩(옛 칸)을 지워도 다른 수첩은 제자리에서 열리고, 새 수첩은 수첩이 하나도 없을 때만 옛 칸에 만든다', async () => {
  const t = await device(['연우', '서아']);
  const second = slots(t.values)[1], saved = t.values.get(second);
  await t.storage.authenticate('login', '연우', PIN, false, '');
  (await t.storage.confirmRemove(PIN))();
  assert.deepEqual(slots(t.values), [second]); assert.equal(t.values.get(second), saved, '남은 수첩을 옛 칸으로 옮기지 않음');
  assert.equal(t.values.has(UNLOCK_KEY), false);
  t.clock.now += 1000;
  await t.storage.authenticate('register', '하준', PIN);
  assert.equal(t.values.has(KEY), false, '수첩이 남아 있으면 새 칸');
  (await t.storage.confirmRemove(PIN))();
  await t.storage.authenticate('login', '서아', PIN);
  (await t.storage.confirmRemove(PIN))();
  assert.deepEqual(slots(t.values), []); assert.equal(t.storage.hasAccount, false);
  await t.storage.authenticate('register', '연우', PIN);
  assert.deepEqual(slots(t.values), [KEY], '하나도 없으면 다시 옛 칸');
  assert.deepEqual(plain(t.storage.state.caught), [], '지운 이름으로 다시 만들어도 옛 기록이 살아나지 않음');
});

// 되돌림: 1.13.0 으로 수첩 두 개를 만든 기기에서 운영에 있던 1.12.2 코드(main 6590494)를 그대로 돌려 본다.
test('이전 버전(1.12.2)으로 되돌려도 첫 수첩이 열리고 둘째 수첩 칸은 건드리지 않으며, 다시 올리면 둘 다 그대로다', async t => {
  let old;
  try { old = ['js/core.js', 'js/storage.js'].map(file => execFileSync('git', ['show', '65904944ff2d8bc2f007904e8f724fec966af174:' + file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
  catch { t.skip('1.12.2 커밋(6590494)을 읽을 수 없는 체크아웃'); return; }
  const now = await device(['연우', '서아']);
  const second = slots(now.values)[1];
  await now.storage.authenticate('login', '연우', PIN, false, '');
  now.storage.update({ caught: [25, 7] });
  const secondSaved = now.values.get(second);
  // 1시간 안에 옛 버전으로 다시 불러오면 열려 있던 첫 수첩을 이어서 연다(옛 버전은 유지 칸의 openedDay 를 읽지 않는다).
  const resumed = tab(now.values, old); resumed.clock.now = START + 5 * 60000; await resumed.storage.init();
  assert.equal(resumed.storage.user?.name, '연우'); assert.deepEqual(plain(resumed.storage.state.caught), [7, 25]);
  await resumed.storage.logout();
  const back = tab(now.values, old); back.clock.now = START + 6 * 60000; await back.storage.init();
  assert.equal(back.storage.hasAccount, true); assert.equal(back.storage.loginName, '연우');
  await back.storage.authenticate('login', '연우', PIN);
  assert.deepEqual(plain(back.storage.state.caught), [7, 25]);
  back.storage.update({ caught: [7, 25, 1] });
  await back.storage.logout();
  assert.equal(now.values.get(second), secondSaved, '옛 버전은 둘째 수첩 칸을 모른다');
  const forward = tab(now.values); forward.clock.now = START + 10 * 60000; await forward.storage.init();
  assert.deepEqual(plain(forward.storage.notebooks).map(item => item.name), ['연우', '서아']);
  await forward.storage.authenticate('login', '연우', PIN, false, '');
  assert.deepEqual(plain(forward.storage.state.caught), [1, 7, 25], '옛 버전에서 잡은 것도 남음');
  await forward.storage.logout();
  await forward.storage.authenticate('login', '서아', PIN);
  assert.equal(forward.storage.user.name, '서아');
});

// 되돌린 동안 옛 버전이 빈 옛 칸에 새 수첩을 만들면 네 개를 넘거나 같은 이름이 둘이 될 수 있다. 전부 보여 주고 만들기만 막는다.
test('수첩이 네 개를 넘어도 전부 보여 주고 열 수 있으며, 새로 만들기만 막는다', async () => {
  const t = await device(['연우', '서아', '하준', '지호']);
  const source = slots(t.values)[1];
  t.values.set(KEY + ':zzzzzzzzzzzzzzzz', t.values.get(source));
  const next = tab(t.values); await next.storage.init();
  assert.equal(next.storage.notebooks.length, 5); assert.equal(next.storage.canAddNotebook, false);
  const twin = next.storage.notebooks[4];
  await next.storage.authenticate('login', twin.name, PIN, false, twin.id);
  next.storage.update({ caught: [4] });
  assert.deepEqual(JSON.parse(t.values.get(KEY + ':zzzzzzzzzzzzzzzz')).state.caught, [4], '같은 이름이어도 누른 칸을 연다');
  assert.deepEqual(JSON.parse(t.values.get(source)).state.caught, []);
});
