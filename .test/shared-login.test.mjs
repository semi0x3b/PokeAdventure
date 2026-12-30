// 이름+비밀번호와 수첩 코드로 모든 기기에서 같은 수첩 열기(1.24.0, lat.md/shared-login-2026-12-30.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, nameKeyOf, nextNames, DAILY_TRIES } from '../api/sync.mjs';
import { memoryStore, DEVICE_LIMIT, RETENTION_DAYS, WRONG_LIMIT } from '../lib/sync-store.mjs';
import { NAME, PIN, backend, device, opened, pair, plain } from './sync-devices.mjs';

const START = Date.parse('2026-12-30T03:00:00Z'), MINUTE = 60000;
const state = extra => ({ caught: [25], stamps: ['2026-12-29'], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings: { sound: true, area: 'mixed', difficulty: 1 }, updatedAt: START - 1000, preferencesUpdatedAt: 0, resetAt: 0, ...extra });
const proof = number => String(number).padStart(64, '0');
function server({ secret = 'secret' } = {}) {
  let now = START;
  const store = memoryStore(() => now), handler = createHandler(() => store, () => true, () => secret);
  async function call(body, { key, from = '203.0.113.7', method = 'POST' } = {}) {
    const headers = { 'x-forwarded-for': from, 'x-save-format': 'math-step', ...(key ? { authorization: 'Bearer ' + key } : {}) };
    const response = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await handler({ method, headers, body: body && JSON.stringify(body) }, response);
    return { status: response.statusCode, body: response.body };
  }
  const register = (name = '별이', pin = 2468, extra, options) => call({ action: 'register', name, proof: proof(pin), state: state(extra) }, options);
  const login = (name = '별이', pin = 2468, options) => call({ action: 'login', name, proof: proof(pin) }, options);
  return { store, call, register, login, wait(ms) { now += ms; } };
}

test('이름은 띄어쓰기·대소문자·전각·자모 나뉨을 같게 보고, 다음 이름은 열여섯 글자를 넘지 않는다', () => {
  for (const same of ['별 이', ' 별이 ', '별이'.normalize('NFD'), '별\u200b이']) assert.equal(nameKeyOf(same), nameKeyOf('별이'));
  assert.equal(nameKeyOf('ＳＥＭＩ'), nameKeyOf('semi')); assert.notEqual(nameKeyOf('별이2'), nameKeyOf('별이'));
  assert.deepEqual(nextNames('별이').slice(0, 2), ['별이2', '별이3']); assert.equal(nextNames('별이2')[0], '별이3');
  assert.equal(nextNames('12')[0], '13');
  const long = nextNames('가나다라마바사아자차카타파하거너');
  assert.equal(long[0], '가나다라마바사아자차카타파하거2'); assert.ok(long.every(name => name.length <= 16));
  assert.ok(nextNames('별'.repeat(14) + '😀').every(name => name.length <= 16 && name.isWellFormed()));
});

test('새 수첩은 이름·코드를 받고, 새 기기에서 이름과 비밀번호로 같은 기록을 연다. 원문은 어디에도 없다', async () => {
  const s = server(), made = await s.register();
  assert.equal(made.status, 201); assert.match(made.body.account.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const opened = await s.login('별 이');
  assert.equal(opened.status, 200); assert.deepEqual(opened.body.state.caught, [25]);
  assert.deepEqual(opened.body.account, { name: '별이', code: made.body.account.code, pinVersion: 1, devices: 2 });
  const stored = JSON.stringify([[...s.store.names], [...s.store.tries], [...s.store.devices]]);
  for (const secret of [proof(2468), '203.0.113.7', made.body.key]) assert.equal(stored.includes(secret), false);
});

test('이미 있는 이름은 비어 있는 다음 이름을 권하고, 동시에 만들어도 한 수첩만 그 이름을 얻는다', async () => {
  const s = server();
  const results = await Promise.all([1, 2, 3].map(pin => s.register('별이', pin)));
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409, 409]);
  const taken = results.find(result => result.status === 409).body;
  assert.deepEqual([taken.taken, taken.next, taken.error], [true, '별이2', '이미 있는 이름이에요.']);
  await s.register('별이2'); assert.equal((await s.register('별 이')).body.next, '별 이3');
  assert.equal(s.store.records.size, 2); assert.equal(s.store.codes.size, 2);
  // 비밀번호까지 같아도 만들기로는 남의 수첩이 열리지 않는다.
  const same = await s.register('별이', 1); assert.equal(same.status, 409); assert.equal(same.body.key, undefined);
});

test('없는 이름·틀린 비밀번호·쉬운 비밀번호', async () => {
  const s = server();
  assert.deepEqual((await s.login('없는이름')).body, { missing: true, error: '없는이름 수첩이 없어요.' });
  assert.equal(s.store.records.size, 0, '열기로는 새 수첩이 생기지 않음');
  for (const [index, pin] of [1234, 1111, 0].entries()) { assert.equal((await s.register('쉬움' + index, pin)).status, 201); assert.equal((await s.login('쉬움' + index, pin)).status, 200); }
  const wrong = await s.login('쉬움0', 9999); assert.deepEqual([wrong.status, wrong.body.error], [403, '비밀번호가 맞지 않아요.']);
  for (const body of [{ name: '별', proof: proof(1) }, { name: '<b>별</b>', proof: proof(1) }, { name: '별이', proof: '2468' }, { name: '별이', proof: proof(1), pin: '2468' }]) assert.equal((await s.call({ action: 'login', ...body })).status, 400);
});

test('5번 틀리면 15분, 10번 1시간, 15번 24시간, 20번이면 코드로만 열리고, 한꺼번에 보내도 5번만 확인한다', async () => {
  const s = server(), { code } = (await s.register()).body.account;
  let address = 0;
  const wrong = () => s.login('별이', 9999, { from: `198.51.100.${++address}` });
  const burst = await Promise.all(Array.from({ length: 40 }, wrong));
  assert.equal([...s.store.names.values()][0].wrong, 5, '확인한 횟수');
  assert.ok(burst.every(result => [403, 429].includes(result.status)));
  for (const [minutes, text] of [[15, '15분'], [60, '1시간'], [1440, '24시간']]) {
    const locked = await s.login('별이', 2468, { from: '192.0.2.1' });
    assert.deepEqual([locked.status, locked.body.locked, locked.body.error], [429, true, `많이 틀렸어요. ${text} 뒤에 열 수 있어요.`], '맞는 비밀번호도 잠긴 동안은 안 열림');
    s.wait(minutes * MINUTE);
    for (let count = 0; count < 5; count++) await wrong();
  }
  assert.equal([...s.store.names.values()][0].wrong, WRONG_LIMIT);
  s.wait(30 * 86400000);
  assert.equal((await s.login()).body.error, '많이 틀렸어요. 이제 코드로만 열 수 있어요.');
  assert.equal((await s.call({ action: 'join', code, proof: proof(2468) })).status, 201, '코드로는 열림');
  assert.equal((await s.login()).status, 200, '코드로 연 뒤에는 이름으로도 다시 열림');
});

test('맞게 열면 틀린 횟수가 0부터이고, 한 주소는 하루 30번까지만 틀릴 수 있다. 다음 날에는 다시 된다', async () => {
  const s = server();
  for (let index = 0; index < 8; index++) await s.register('수첩' + index);
  for (let index = 0; index < 4; index++) await s.login('수첩0', 1);
  assert.equal((await s.login('수첩0')).status, 200); assert.equal([...s.store.names.values()][0].wrong, 0);
  for (let index = 4; index < DAILY_TRIES; index++) assert.notEqual((await s.login('수첩' + (1 + index % 7), 1)).status, 429);
  assert.equal((await s.login('수첩0')).body.error, '오늘은 이름으로 더 열 수 없어요. 코드로 시작해 주세요.');
  assert.equal((await s.login('수첩0', 2468, { from: '203.0.113.8' })).status, 200, '다른 주소는 그대로');
  s.wait(86400000); assert.equal((await s.login('수첩0')).status, 200);
  // IPv6 는 앞 64비트가 같으면 같은 집이다.
  for (let index = 0; index < DAILY_TRIES; index++) await s.call({ action: 'look', code: 'AAAABBBB' }, { from: `2001:db8:1:2::${index}` });
  assert.equal((await s.call({ action: 'look', code: 'AAAABBBB' }, { from: '2001:0db8:0001:0002:ffff::1' })).status, 429);
  assert.equal((await s.call({ action: 'look', code: 'AAAABBBB' }, { from: '2001:db8:1:3::1' })).status, 404);
  for (let index = 0; index <= DAILY_TRIES; index++) assert.equal((await s.register('새것' + index, 1, {}, { from: '192.0.2.9' })).status, index < DAILY_TRIES ? 201 : 429);
});

test('코드: 이름과 마릿수를 보고, 비밀번호가 다르면 되물은 뒤에만 바꾼다. 옛 앱처럼 코드만 보내도 이어진다', async () => {
  const s = server(), { key, account } = (await s.register()).body, code = account.code;
  assert.deepEqual((await s.call({ action: 'look', code: code.toLowerCase().replace(/(....)/, '$1-') })).body, { name: '별이', code, caught: 1 });
  assert.deepEqual((await s.call({ action: 'look', code: 'AAAABBBB' })).body, { missing: true, error: '코드가 맞지 않아요.' });
  assert.equal((await s.call({ action: 'look', code: '12' })).status, 400);
  const different = await s.call({ action: 'join', code, proof: proof(1357) });
  assert.deepEqual([different.status, different.body.different, different.body.key], [409, true, undefined]);
  assert.equal((await s.login()).status, 200, '되묻기만 하고 바꾸지 않음');
  const changed = await s.call({ action: 'join', code, proof: proof(1357), change: true });
  assert.equal(changed.status, 201); assert.equal(changed.body.account.pinVersion, 2);
  assert.equal((await s.login()).status, 403); assert.equal((await s.login('별이', 1357)).status, 200);
  assert.equal((await s.call(undefined, { key, method: 'GET' })).body.account.pinVersion, 2, '쓰던 기기도 바뀐 것을 안다');
  assert.equal((await s.call({ action: 'join', code })).status, 201);
  for (let index = 0; index < DEVICE_LIMIT; index++) await s.call({ action: 'join', code });
  assert.equal(s.store.devices.size, DEVICE_LIMIT, '가장 오래된 기기부터 뺀다');
  assert.equal((await s.call(undefined, { key, method: 'GET' })).status, 401);
});

test('서버 비밀값이 없으면 이름으로는 못 열고 코드로는 열린다', async () => {
  const s = server({ secret: '' }), made = await s.register();
  assert.equal(made.status, 201); assert.equal([...s.store.names.values()][0].pinHash, null);
  const named = await s.login(); assert.deepEqual([named.status, named.body.locked], [503, true]);
  assert.equal((await s.call({ action: 'join', code: made.body.account.code, proof: proof(1) })).status, 201);
  assert.equal((await s.call({ action: 'claim', name: '별이', proof: proof(1), change: true }, { key: made.body.key })).status, 503);
});

test('합치기: 두 기록이 더해지고 두 이름과 두 코드가 모두 한 수첩을 연다. 비밀번호를 바꾸면 두 이름에 함께 바뀐다', async () => {
  const s = server();
  const a = (await s.register('별이', 1, { caught: [1, 2], companion: 1, companions: [1], resetAt: START - 500, yard: [2], preferencesUpdatedAt: START - 900 })).body;
  const b = (await s.register('하늘', 2, { caught: [3], companion: 3, companions: [3], preferencesUpdatedAt: START - 100 })).body;
  for (let index = 0; index < 3; index++) await s.call({ baseRevision: 1 + index, state: state({ caught: [3, 4 + index], stamps: ['2026-12-28'] }) }, { key: b.key, method: 'PUT' });
  const own = await s.call({ action: 'merge', code: a.account.code }, { key: a.key }); assert.deepEqual([own.status, own.body.error], [400, '이 수첩의 코드예요.']);
  assert.equal((await s.call({ action: 'merge', code: 'AAAABBBB' }, { key: a.key })).status, 404);
  assert.equal((await s.call({ action: 'merge', code: b.account.code })).status, 401);
  const merged = await s.call({ action: 'merge', code: b.account.code }, { key: a.key });
  assert.equal(merged.status, 200); assert.deepEqual(merged.body.state.caught, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([merged.body.state.companions, merged.body.state.yard, merged.body.state.resetAt], [[1], [2], 0]);
  assert.deepEqual([merged.body.account.name, merged.body.account.code, merged.body.account.devices], ['별이', a.account.code, 2]);
  assert.equal(merged.body.revision, 5, '두 기기가 알던 번호보다 늘 큼');
  assert.equal(s.store.records.size, 1);
  assert.deepEqual((await s.call(undefined, { key: b.key, method: 'GET' })).body.state.caught, [1, 2, 3, 4, 5, 6]);
  assert.equal((await s.login('하늘', 2)).body.account.name, '별이'); assert.equal((await s.call({ action: 'look', code: b.account.code })).body.code, a.account.code);
  await s.call({ action: 'claim', name: '별이', proof: proof(7), change: true }, { key: a.key });
  assert.equal((await s.login('하늘', 2)).status, 403); assert.equal((await s.login('하늘', 7)).status, 200); assert.equal((await s.login('별이', 7)).status, 200);
});

test('지우면 이름·코드·기록이 모두 사라지고, 12개월 안 쓴 수첩도 함께 지워져 이름을 다시 쓸 수 있다', async () => {
  const s = server(), a = (await s.register('별이')).body;
  await s.call({ scope: 'all' }, { key: a.key, method: 'DELETE' });
  assert.equal(s.store.records.size + s.store.names.size + s.store.codes.size + s.store.devices.size, 0);
  assert.equal((await s.login()).status, 404); assert.equal((await s.call({ action: 'look', code: a.account.code })).status, 404);
  await s.register('하늘'); s.wait((RETENTION_DAYS + 1) * 86400000);
  assert.equal((await s.register('새별')).status, 201);
  assert.deepEqual([...s.store.names.values()].map(row => row.name), ['새별']);
});

// ---------- 기기 쪽 ----------
const cloud = d => plain(d.sync.account);
async function openHere(d, pin, name = NAME) { return d.storage.authenticate('login', name, pin, false, d.storage.notebooks.find(item => item.name === name).id); }

// 틀린 답은 1초 늦게 온다. 가짜 시계를 돌려 바로 받는다.
async function refusedPin(d, pin, message) {
  let done = false;
  const trying = assert.rejects(openHere(d, pin), message).finally(() => { done = true; });
  while (!done) { d.fireTimers(); await new Promise(resolve => setTimeout(resolve, 5)); }
  await trying;
}

test('쓰던 수첩은 비밀번호로 열 때 등록되고, 이미 이어진 두 기기는 같은 이름과 코드를 받는다', async () => {
  const s = backend(), phone = await opened(s, { caught: [25] });
  assert.equal(phone.sync.needsAccount, true);
  await phone.sync.enroll(PIN);
  assert.equal(phone.sync.needsAccount, false); assert.equal(cloud(phone).name, NAME);
  // 1.23.0 에서 이어 둔 기기(이름·코드 없음)
  const pad = await opened(s, { caught: [7] });
  s.store.names.clear(); s.store.codes.clear();
  const link = 'poke-adventure:sync-link:v1', { key, revision } = JSON.parse(phone.values.get(link));
  phone.values.set(link, JSON.stringify({ key, revision }));
  await phone.sync.enroll(PIN); await pair(s, phone, pad);
  assert.equal(cloud(pad).code, cloud(phone).code); assert.deepEqual(pad.caught(), [7, 25]);
});

test('같은 이름이 서버에 있을 때: 비밀번호가 다르면 번호를 붙이고, 같으면 합칠지 묻는다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1, 2] }); await phone.sync.enroll(PIN);
  const other = await opened(s, { caught: [3] }, undefined, undefined, NAME, '9999');
  assert.deepEqual(plain(await other.sync.enroll('9999')), {}); assert.equal(cloud(other).name, NAME + '2'); assert.equal(other.storage.user.name, NAME, '이 기기에 보이는 이름은 그대로');
  assert.deepEqual(other.caught(), [3]);
  const pad = await opened(s, { caught: [4] }), { twin } = await pad.sync.enroll(PIN);
  assert.deepEqual(plain(twin.state.caught), [1, 2]); assert.equal(pad.sync.linked, false, '답하기 전에는 잇지 않음');
  await pad.sync.settleTwin(twin, true); await phone.sync.syncNow();
  for (const d of [phone, pad]) assert.deepEqual(d.caught(), [1, 2, 4]);
  const apart = await opened(s, { caught: [5] });
  await apart.sync.settleTwin((await apart.sync.enroll(PIN)).twin, false);
  assert.equal(cloud(apart).name, NAME + '3'); assert.deepEqual(apart.caught(), [5]);
});

test('등록 답을 못 받고 끊겨도 다음에 열 때 묻지 않고 같은 수첩으로 이어진다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1] }), lost = s.pauseNext('POST', true), trying = phone.sync.enroll(PIN);
  await lost.ready; lost.respond(); await assert.rejects(trying, /인터넷/);
  phone.storage.update({ caught: [1, 2] });
  assert.deepEqual(plain(await phone.sync.enroll(PIN)), {});
  assert.equal(s.store.records.size, 1); assert.equal(cloud(phone).name, NAME); assert.deepEqual([...s.store.records.values()][0].state.caught, [1, 2]);
  phone.setOffline(true); assert.equal(await phone.sync.reserve('오프라인', PIN), null); await assert.rejects(phone.sync.login('별이', PIN), /인터넷에 연결한 뒤/);
});

test('한 기기에서 비밀번호를 바꾸면 다른 기기는 새 비밀번호로 열린다. 모르거나 오프라인이면 전 비밀번호로 열린다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1] }), pad = await opened(s, { caught: [2] });
  await pair(s, phone, pad);
  await phone.sync.changePin('1357');
  await phone.storage.logout(); await openHere(phone, '1357'); await phone.storage.logout();
  await refusedPin(phone, PIN, /비밀번호가 맞지 않아요/);
  await pad.sync.syncNow(); await pad.storage.logout();
  await refusedPin(pad, PIN, /비밀번호가 바뀌었어요/);
  pad.setOffline(true); await openHere(pad, PIN); await pad.storage.logout(); pad.setOffline(false);
  await openHere(pad, '1357'); assert.deepEqual(pad.caught(), [1, 2]);
  pad.setOffline(true); await pad.storage.logout(); await openHere(pad, '1357'); await pad.storage.logout();
  await refusedPin(pad, PIN, /비밀번호가 맞지 않아요/);
});

test('이름으로 연 새 기기는 고른 놀이 한도를 지키고, 서버가 기기를 잊으면 가진 코드로 스스로 다시 잇는다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1, 2, 3] }); await phone.sync.enroll(PIN);
  const pad = device(s); await pad.storage.init();
  const ticket = await pad.sync.login(NAME, PIN), choice = await pad.storage.authenticate('register', ticket.account.name, PIN, true);
  choice.start('catches', 5); pad.sync.attach(ticket); await pad.sync.syncNow();
  assert.deepEqual(pad.caught(), [1, 2, 3]); assert.equal(pad.storage.state.playLimit.amount, 5); assert.equal(cloud(pad).shown, true);
  assert.equal(pad.sync.notebookOf(cloud(phone).code).name, NAME);
  s.store.devices.clear();
  pad.storage.update({ caught: [1, 2, 3, 4] }); await pad.sync.syncNow(); await phone.sync.syncNow();
  assert.equal(pad.sync.status.state, 'synced'); assert.deepEqual(phone.caught(), [1, 2, 3, 4]);
});

test('다른 기기에서 서버까지 지운 수첩은 저절로 다시 올라가지 않고, 부모가 다시 만들면 새 코드를 받는다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1] }), pad = await opened(s, { caught: [2] });
  await pair(s, phone, pad); const before = cloud(pad).code;
  await phone.sync.eraseServer(); await pad.sync.syncNow();
  assert.equal(pad.sync.status.state, 'unlinked'); assert.equal(pad.sync.needsAccount, false); assert.deepEqual(pad.caught(), [1, 2]);
  await pad.runTimers(); assert.equal(s.store.records.size, 0);
  await pad.sync.enroll(PIN); assert.notEqual(cloud(pad).code, before); assert.equal(s.store.records.size, 1);
});

test('코드 합치기: 두 기기의 수첩이 하나가 되고 틀린 코드·끊김에는 아무것도 바뀌지 않는다', async () => {
  const s = backend(), phone = await opened(s, { caught: [1] }), pad = await opened(s, { caught: [2] }, undefined, undefined, '하늘');
  await phone.sync.enroll(PIN); await pad.sync.enroll(PIN);
  await assert.rejects(phone.sync.merge('AAAABBBB'), /코드가 맞지 않아요/);
  phone.setOffline(true); await assert.rejects(phone.sync.merge(cloud(pad).code)); phone.setOffline(false);
  assert.equal(s.store.records.size, 2);
  await phone.sync.merge(cloud(pad).code); await pad.sync.syncNow();
  for (const d of [phone, pad]) assert.deepEqual(d.caught(), [1, 2]);
  assert.equal(cloud(pad).code, cloud(phone).code); assert.equal(s.store.records.size, 1);
});
