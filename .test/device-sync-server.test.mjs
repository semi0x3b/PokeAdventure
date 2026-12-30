import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, normalizeCode, MAX_BODY } from '../api/sync.mjs';
import { memoryStore, RECORD_LIMIT, RETENTION_DAYS } from '../lib/sync-store.mjs';

const START = Date.parse('2026-11-29T12:00:00Z');
function state(extra = {}) {
  return { caught: [25], stamps: ['2026-11-29'], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings: { sound: true, area: 'mixed', difficulty: 1 }, updatedAt: START - 1000, preferencesUpdatedAt: 0, resetAt: 0, ...extra };
}
function server(options = {}) {
  let now = START, enabled = options.enabled ?? true;
  const store = memoryStore(() => now);
  const handler = createHandler(() => store, () => enabled);
  async function call(method, body, key, raw, format) {
    const headers = { 'content-type': 'application/json' };
    if (key) headers.authorization = 'Bearer ' + key;
    if (format) headers['x-save-format'] = format;
    const text = raw ?? (body === undefined ? '' : JSON.stringify(body));
    headers['content-length'] = String(Buffer.byteLength(text));
    const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.body = JSON.parse(value); } };
    await handler({ method, headers, body: text || undefined }, response);
    return { status: response.statusCode, body: response.body, headers: response.headers };
  }
  return { store, call, setTime(value) { now = value; }, setEnabled(value) { enabled = value; } };
}
async function linked(s, initial = state()) {
  const created = await s.call('POST', { action: 'create', state: initial });
  assert.equal(created.status, 201);
  return created.body.key;
}

test('SYNC_ENABLED 가 꺼져 있으면 모든 요청이 410이고 기록을 만들지 않는다', async () => {
  const s = server({ enabled: false });
  for (const [method, body] of [['GET'], ['PUT', { baseRevision: 1, state: state() }], ['POST', { action: 'create', state: state() }], ['DELETE', { scope: 'all' }]]) {
    const result = await s.call(method, body);
    assert.equal(result.status, 410); assert.equal(result.headers['Cache-Control'], 'no-store');
  }
  assert.equal(s.store.records.size, 0);
  const real = createHandler(() => { throw Error('not used'); });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(v) { this.body = JSON.parse(v); } };
  delete process.env.SYNC_ENABLED; await real({ method: 'GET', headers: {} }, res); assert.equal(res.statusCode, 410, '환경 변수가 없으면 꺼짐');
});

test('기록 만들기·코드 받기·코드 넣기로 두 기기가 같은 기록을 받고 열쇠는 해시로만 저장한다', async () => {
  const s = server();
  const keyA = await linked(s);
  assert.match(keyA, /^[A-Za-z0-9_-]{43}$/);
  assert.equal([...s.store.devices.keys()].some(hash => hash.includes(keyA)), false);
  const pair = await s.call('POST', { action: 'pair' }, keyA);
  assert.equal(pair.status, 201); assert.match(pair.body.code, /^[A-HJ-NP-Z2-9]{8}$/); assert.equal(pair.body.expiresAt, START + 10 * 60000);
  assert.equal([...s.store.pairings.keys()].includes(pair.body.code), false, '코드도 해시로만');
  const joined = await s.call('POST', { action: 'join', code: pair.body.code.toLowerCase().replace(/(....)/, '$1-') });
  assert.equal(joined.status, 201); assert.notEqual(joined.body.key, keyA); assert.deepEqual(joined.body.state.caught, [25]); assert.equal(joined.body.revision, 1);
  const read = await s.call('GET', undefined, joined.body.key);
  assert.equal(read.status, 200); assert.equal(read.body.revision, 1);
});

test('연결 코드는 한 번 쓰면 사라지고, 10분이 지나거나 새 코드를 만들면 거절한다', async () => {
  const s = server();
  const key = await linked(s);
  const first = (await s.call('POST', { action: 'pair' }, key)).body.code;
  const [a, b] = await Promise.all([s.call('POST', { action: 'join', code: first }), s.call('POST', { action: 'join', code: first })]);
  assert.deepEqual([a.status, b.status].sort(), [201, 404], '두 번 눌러도 한 기기만 묶임');
  const old = (await s.call('POST', { action: 'pair' }, key)).body.code;
  const replaced = (await s.call('POST', { action: 'pair' }, key)).body.code;
  assert.equal((await s.call('POST', { action: 'join', code: old })).status, 404, '앞 코드는 새 코드로 무효');
  s.setTime(START + 10 * 60000 + 1);
  assert.equal((await s.call('POST', { action: 'join', code: replaced })).status, 404, '10분 지남');
  assert.equal((await s.call('POST', { action: 'join', code: 'ABC' })).status, 400);
  assert.equal(normalizeCode('kx7p m2qd'), 'KX7PM2QD'); assert.equal(normalizeCode('KX7PM2Q0'), null, '0 은 쓰지 않는 글자');
});

test('revision 이 다르면 409와 최신 기록을 돌려주고 같으면 하나 올린다', async () => {
  const s = server();
  const key = await linked(s);
  const ok = await s.call('PUT', { baseRevision: 1, state: state({ caught: [1, 25] }) }, key);
  assert.deepEqual([ok.status, ok.body.revision], [200, 2]);
  const stale = await s.call('PUT', { baseRevision: 1, state: state({ caught: [7] }) }, key);
  assert.equal(stale.status, 409); assert.equal(stale.body.revision, 2); assert.deepEqual(stale.body.state.caught, [1, 25]);
  const [x, y] = await Promise.all([2, 2].map(base => s.call('PUT', { baseRevision: base, state: state({ caught: [base] }) }, key)));
  assert.deepEqual([x.status, y.status].sort(), [200, 409], '동시에 같은 번호로 올리면 하나만 성공');
});

test('서버는 앞 놀이와 옛 앱이 올린 상태로 새 놀이 한도를 덮지 않는다', async () => {
  const s = server();
  const key = await linked(s);
  const playLimit = { mode: 'catches', amount: 3, startedAt: START + 2, id: 'a'.repeat(20), caught: [1, 4, 7] };
  const updated = state({ caught: [1, 4, 7, 25], playLimit });
  assert.equal((await s.call('PUT', { baseRevision: 1, state: updated }, key)).status, 200);
  const prior = await s.call('GET', undefined, key, undefined, 'subject-age');
  assert.equal(Object.hasOwn(prior.body.state, 'playLimit'), false);
  await s.call('PUT', { baseRevision: 2, state: prior.body.state }, key, undefined, 'subject-age');
  const stale = state({ playLimit: { ...playLimit, startedAt: START, caught: [] } });
  const retried = await s.call('PUT', { baseRevision: 3, state: stale }, key, undefined, 'play-limit');
  assert.equal(retried.status, 200);
  assert.deepEqual(retried.body.playLimit, playLimit);
  const read = await s.call('GET', undefined, key, undefined, 'play-limit');
  assert.deepEqual(read.body.state.playLimit, playLimit);
});

test('옛 앱의 조회와 409에는 아는 마을만 내려 주고 교차 저장에서 서버 지출을 유지한다', async () => {
  const s = server();
  const caught = Array.from({ length: 80 }, (_, i) => i + 1);
  const key = await linked(s, state({
    caught, yardsOpen: ['cloud', 'space'], yardKeySpent: { cloud: 3, space: 3 },
    yards: { cloud: [7], space: [25] }, settings: { sound: true, area: 'mixed', difficulty: 1, mathAge: 7 }
  }));
  for (const format of [undefined, 'subject-age', 'play-limit']) {
    const read = await s.call('GET', undefined, key, undefined, format);
    const conflict = await s.call('PUT', { baseRevision: 2, state: read.body.state }, key, undefined, format);
    assert.equal(conflict.status, 409);
    for (const { body } of [read, conflict]) {
      assert.deepEqual(body.state.yardsOpen, ['space']);
      assert.deepEqual(body.state.yards, { space: [25] });
      assert.equal(body.state.yardKeySpent, undefined);
    }
  }
  const legacy = state({ caught, yardsOpen: ['gem', 'space'], yards: { gem: [4] }, preferencesUpdatedAt: START });
  const written = await s.call('PUT', { baseRevision: 1, state: legacy }, key, undefined, 'play-limit');
  assert.equal(written.status, 200);
  const now = await s.call('GET', undefined, key, undefined, 'yard-keys');
  assert.deepEqual(now.body.state.yardKeySpent, { cloud: 3, gem: 1, space: 3 });
  assert.deepEqual(now.body.state.yards, { cloud: [7], gem: [4], space: [25] });
  assert.equal(now.body.state.settings.mathAge, 7);
  const reset = await s.call('POST', { action: 'reset', baseRevision: now.body.revision, state: state({ caught: [], resetAt: START + 1 }) }, key, undefined, 'yard-keys');
  assert.equal(reset.status, 200);
  assert.equal(reset.body.state.yardKeySpent, undefined);
  const delayed = await s.call('PUT', { baseRevision: reset.body.revision, state: legacy }, key, undefined, 'play-limit');
  assert.equal(delayed.status, 409);
  assert.equal(delayed.body.state.yardsOpen, undefined, '초기화 이전에 열었던 마을을 다시 붙이지 않는다');
});

test('이름·비밀번호·모르는 필드·잘못된 기록·64KB 넘는 요청·잘못된 열쇠는 거절한다', async () => {
  const s = server();
  const key = await linked(s);
  for (const body of [{ action: 'create', state: state(), name: '부모' }, { action: 'create', state: state(), pin: '1234' }, { action: 'create', state: { ...state(), user: { name: '부모' } } }, { action: 'create', state: { ...state(), credential: {} } }, { action: 'create', state: { ...state(), caught: [999] } }, { action: 'create', state: { ...state(), stamps: ['2099-01-01'] } }, { action: 'create' }]) {
    assert.equal((await s.call('POST', body)).status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal((await s.call('PUT', { baseRevision: 1, state: state(), user: 'x' }, key)).status, 400);
  assert.equal((await s.call('PUT', { baseRevision: 0, state: state() }, key)).status, 400);
  const big = JSON.stringify({ action: 'create', state: state(), pad: 'x'.repeat(MAX_BODY) });
  assert.equal((await s.call('POST', undefined, undefined, big)).status, 413);
  assert.equal((await s.call('POST', undefined, undefined, '{not json')).status, 400);
  assert.equal((await s.call('GET', undefined, 'x'.repeat(43))).status, 401);
  assert.equal((await s.call('GET', undefined, 'short')).status, 401);
  assert.equal((await s.call('GET')).status, 401);
  assert.equal((await s.call('PATCH', {})).status, 405);
  assert.equal(s.store.records.size, 1, '거절한 요청은 기록을 만들지 않음');
});

test('처음부터 다시는 reset 요청으로만 되고, 옛 번호·잡은 것이 든 기록은 거절한다', async () => {
  const s = server();
  const key = await linked(s, state({ caught: [1, 25], yard: [25], wordsWritten: 5, wordRewards: 1 }));
  const empty = extra => state({ caught: [], stamps: ['2026-11-29'], resetAt: START - 500, ...extra });
  const late = await s.call('PUT', { baseRevision: 1, state: empty({ caught: [7], stamps: ['2026-11-28'] }) }, key, undefined, 'math-step');
  assert.equal(late.status, 200);
  assert.deepEqual([late.body.state.caught, late.body.state.stamps, late.body.state.yard, late.body.state.resetAt, late.body.state.wordRewards], [[1, 7, 25], ['2026-11-28', '2026-11-29'], [25], 0, 1]);
  for (const body of [{ baseRevision: 2, state: empty({ caught: [7] }) }, { baseRevision: 0, state: empty() }, { baseRevision: 2, state: empty(), name: '별이' }]) {
    assert.equal((await s.call('POST', { action: 'reset', ...body }, key)).status, 400);
  }
  const stale = await s.call('POST', { action: 'reset', baseRevision: 1, state: empty() }, key);
  assert.equal(stale.status, 409); assert.deepEqual(stale.body.state.caught, [1, 7, 25]);
  assert.equal((await s.call('POST', { action: 'reset', baseRevision: 2, state: empty() })).status, 401);
  const done = await s.call('POST', { action: 'reset', baseRevision: 2, state: empty({ resetAt: 0 }) }, key);
  assert.equal(done.status, 200); assert.equal(done.body.revision, 3);
  assert.deepEqual(done.body.state.caught, []); assert.ok(done.body.state.resetAt > 0, '초기화 시각은 앞 기록보다 늘 나중');
  // 같은 번호로 올려도 앞서 올라간 도장은 줄지 않는다.
  const stamps = await s.call('PUT', { baseRevision: 3, state: empty({ resetAt: done.body.state.resetAt, stamps: ['2026-11-27'] }) }, key, undefined, 'math-step');
  assert.deepEqual(stamps.body.state.stamps, ['2026-11-27', '2026-11-29']);
});

test('이 기기 빼기는 그 열쇠만, 서버 기록 지우기는 기록과 모든 기기를 지운다', async () => {
  const s = server();
  const keyA = await linked(s);
  const code = (await s.call('POST', { action: 'pair' }, keyA)).body.code;
  const keyB = (await s.call('POST', { action: 'join', code })).body.key;
  assert.equal((await s.call('DELETE', { scope: 'device' }, keyB)).status, 200);
  assert.equal((await s.call('GET', undefined, keyB)).status, 401);
  assert.equal((await s.call('GET', undefined, keyA)).status, 200);
  assert.equal((await s.call('DELETE', { scope: 'all' }, keyA)).status, 200);
  assert.equal((await s.call('GET', undefined, keyA)).status, 401);
  assert.equal(s.store.records.size + s.store.devices.size, 0);
  assert.equal((await s.call('DELETE', { scope: 'everything' }, keyA)).status, 400);
});

test('기록 수 상한을 넘으면 새 연결을 거절하고, 12개월 안 쓴 기록은 다음 만들기 때 지운다', async () => {
  const s = server();
  const old = await linked(s);
  for (let i = 1; i < RECORD_LIMIT; i++) await s.store.createRecord('r' + i, 'h' + i, state());
  assert.equal((await s.call('POST', { action: 'create', state: state() })).status, 503);
  s.setTime(START + (RETENTION_DAYS + 1) * 86400000);
  assert.equal((await s.call('POST', { action: 'create', state: state({ stamps: [] }) })).status, 201);
  assert.equal((await s.call('GET', undefined, old)).status, 401, '오래된 기록은 지워짐');
  assert.equal(s.store.records.size, 1);
});

test('저장소 오류는 503 과 일반 문구만 돌려주고 연결 정보를 응답에 싣지 않는다', async () => {
  const handler = createHandler(() => { throw new Error('postgres://user:secret@host/db'); }, () => true);
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(v) { this.body = v; } };
  const original = console.error; const logged = []; console.error = (...args) => logged.push(args.join(' '));
  try { await handler({ method: 'GET', headers: { authorization: 'Bearer ' + 'a'.repeat(43) } }, res); } finally { console.error = original; }
  assert.equal(res.statusCode, 503); assert.equal(res.body.includes('secret'), false); assert.equal(logged.join('').includes('secret'), false);
});
