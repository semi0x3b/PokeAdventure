// 실제 Neon(미리보기 전용 DB)에 api/sync.mjs 를 붙여 보는 계약 시험. npm test 에는 들어가지 않는다.
// 실행: vercel env run -e preview -- node .test/neon-sync.contract.mjs  (SYNC_DATABASE_URL 을 출력하지 않는다)
// 운영 DB(DATABASE_URL)로는 돌지 않게 SYNC_DATABASE_URL 만 쓴다. 만든 기록은 끝에 지운다.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createHandler } from '../api/sync.mjs';
import { neonStore } from '../lib/sync-store.mjs';

const url = process.env.SYNC_DATABASE_URL;
if (!url) { console.log('SYNC_DATABASE_URL 없음 — 미리보기 환경으로 실행하세요'); process.exit(2); }
const store = neonStore(url);
// 돌릴 때마다 다른 이름·주소를 써서 앞선 시험의 횟수 제한에 걸리지 않게 한다.
const run = randomBytes(4).toString('hex'), address = '10.' + [...randomBytes(3)].join('.');
const handler = createHandler(() => store, () => true, () => 'contract-only');
async function call(method, body, key, from = address) {
  const headers = { 'content-type': 'application/json', 'x-forwarded-for': from, 'x-save-format': 'math-step' };
  if (key) headers.authorization = 'Bearer ' + key;
  const text = body === undefined ? undefined : JSON.stringify(body);
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(v) { this.body = JSON.parse(v); } };
  await handler({ method, headers, body: text }, res);
  return { status: res.statusCode, body: res.body };
}
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const state = extra => ({ caught: [25], stamps: [today], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings: { sound: true, area: 'mixed', difficulty: 1 }, updatedAt: Date.now() - 1000, preferencesUpdatedAt: 0, resetAt: 0, ...extra });
const steps = [];
const step = (name, fn) => steps.push([name, fn]);
let keyA, keyB, code;
step('기록 만들기(표 자동 생성 포함)', async () => { const r = await call('POST', { action: 'create', state: state() }); assert.equal(r.status, 201, JSON.stringify(r.body)); keyA = r.body.key; assert.equal(r.body.revision, 1); });
step('코드 만들기', async () => { const r = await call('POST', { action: 'pair' }, keyA); assert.equal(r.status, 201); code = r.body.code; assert.ok(r.body.expiresAt > Date.now() + 9 * 60000 && r.body.expiresAt <= Date.now() + 10 * 60000 + 5000, String(r.body.expiresAt)); });
step('코드 넣기·동시에 두 번이면 하나만', async () => { const rs = await Promise.all([call('POST', { action: 'join', code }), call('POST', { action: 'join', code })]); assert.deepEqual(rs.map(r => r.status).sort(), [201, 404]); keyB = rs.find(r => r.status === 201).body.key; assert.deepEqual(rs.find(r => r.status === 201).body.state.caught, [25]); });
step('읽기', async () => { const r = await call('GET', undefined, keyB); assert.equal(r.status, 200); assert.equal(r.body.revision, 1); assert.deepEqual(r.body.state.stamps, [today]); });
step('올리기·옛 번호는 409·동시 올리기는 하나만', async () => {
  const ok = await call('PUT', { baseRevision: 1, state: state({ caught: [1, 25] }) }, keyA); assert.deepEqual([ok.status, ok.body.revision], [200, 2]);
  const stale = await call('PUT', { baseRevision: 1, state: state({ caught: [7] }) }, keyB); assert.equal(stale.status, 409); assert.deepEqual(stale.body.state.caught, [1, 25]);
  const rs = await Promise.all([keyA, keyB].map(key => call('PUT', { baseRevision: 2, state: state({ caught: [3] }) }, key))); assert.deepEqual(rs.map(r => r.status).sort(), [200, 409]);
});
step('늦은 초기화는 줄이지 못하고 reset 요청으로만 새로 시작', async () => {
  const old = state({ caught: [9], resetAt: Date.now() });
  const late = await call('PUT', { baseRevision: 3, state: old }, keyB); assert.equal(late.status, 200);
  const kept = await call('GET', undefined, keyA); assert.deepEqual(kept.body.state.caught, [1, 3, 9, 25]); assert.equal(kept.body.state.resetAt, 0);
  // jsonb 가 키 순서를 바꿔도 같은 기록으로 알아보고 번호를 올리지 않는다.
  const again = await call('PUT', { baseRevision: late.body.revision, state: old }, keyB); assert.equal(again.body.revision, late.body.revision);
  const fresh = baseRevision => call('POST', { action: 'reset', baseRevision, state: state({ caught: [], resetAt: Date.now() }) }, keyA);
  assert.equal((await fresh(1)).status, 409);
  const done = await fresh(late.body.revision); assert.equal(done.status, 200);
  assert.deepEqual((await call('GET', undefined, keyB)).body.state.caught, []);
});
step('새 코드는 앞 코드를 무효로', async () => { const first = (await call('POST', { action: 'pair' }, keyA)).body.code; await call('POST', { action: 'pair' }, keyA); assert.equal((await call('POST', { action: 'join', code: first })).status, 404); });
step('이 기기 빼기', async () => { assert.equal((await call('DELETE', { scope: 'device' }, keyB)).status, 200); assert.equal((await call('GET', undefined, keyB)).status, 401); assert.equal((await call('GET', undefined, keyA)).status, 200); });
step('서버 기록 지우기', async () => { assert.equal((await call('DELETE', { scope: 'all' }, keyA)).status, 200); assert.equal((await call('GET', undefined, keyA)).status, 401); });
// ---- 1.24.0 표 셋(sync_codes·sync_names·sync_tries) ----
// 이름이 숫자로 끝나면 다음 번호가 그 숫자에서 이어지므로 글자로 끝낸다.
const proof = pin => String(pin).padStart(64, '0'), name = '시험' + run + '별', keys = [];
const register = (label, pin, extra) => call('POST', { action: 'register', name: label, proof: proof(pin), state: state(extra) });
const login = (label, pin, from) => call('POST', { action: 'login', name: label, proof: proof(pin) }, undefined, from);
let one, two;
step('같은 이름을 동시에 만들면 한 수첩만', async () => {
  const rs = await Promise.all([1, 1, 1, 1].map(pin => register(name, pin, { caught: [1, 2], companion: 1, companions: [1] })));
  for (const r of rs) if (r.status === 201) keys.push(r.body.key);
  assert.deepEqual(rs.map(r => r.status).sort(), [201, 409, 409, 409]); assert.equal(rs.find(r => r.status === 409).body.next, name + '2');
  one = rs.find(r => r.status === 201).body;
  const full = await call('GET', undefined, one.key); assert.deepEqual(full.body.account, { name, code: one.account.code, pinVersion: 1, devices: 1 });
});
step('이름으로 열기·없는 이름·코드 보기', async () => {
  const r = await login(name, 1); assert.equal(r.status, 200); assert.deepEqual(r.body.state.caught, [1, 2]); assert.equal(r.body.account.devices, 2);
  assert.equal((await login('없음' + run, 1)).status, 404);
  assert.deepEqual((await call('POST', { action: 'look', code: one.account.code })).body, { name, code: one.account.code, caught: 2 });
});
step('틀린 비밀번호를 한꺼번에 30번 보내도 5번만 확인하고 잠김', async () => {
  const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => login(name, 9, `10.99.${i}.${parseInt(run.slice(0, 2), 16)}`)));
  assert.equal(rs.filter(r => r.status === 403).length <= 5, true); assert.ok(rs.every(r => [403, 429].includes(r.status)));
  const locked = await login(name, 1); assert.equal(locked.status, 429); assert.match(locked.body.error, /15분 뒤/);
  const opened = await call('POST', { action: 'join', code: one.account.code, proof: proof(1) }); assert.equal(opened.status, 201);
  assert.equal((await login(name, 1)).status, 200, '코드로 연 뒤 다시 열림');
});
step('한 주소는 하루 30번', async () => {
  const from = '10.98.1.' + parseInt(run.slice(2, 4), 16) + run, rs = await Promise.all(Array.from({ length: 40 }, () => call('POST', { action: 'look', code: 'AAAABBBB' }, undefined, from)));
  assert.equal(rs.filter(r => r.status === 404).length, 30); assert.equal(rs.filter(r => r.status === 429).length, 10);
});
step('이어진 기기가 이름을 나중에 등록·비밀번호 바꾸기', async () => {
  two = (await call('POST', { action: 'create', state: state({ caught: [7] }) })).body; keys.push(two.key);
  const claim = (label, pin, change) => call('POST', { action: 'claim', name: label, proof: proof(pin), change }, two.key);
  assert.equal((await claim(name, 2)).body.next, name + '2');
  const rs = await Promise.all([claim(name + '2', 2), claim(name + '2', 2)]); assert.deepEqual(rs.map(r => r.status), [200, 200]); assert.equal(rs[0].body.account.code, rs[1].body.account.code);
  two.account = rs[0].body.account;
  assert.equal((await claim(name, 3)).body.same, false); assert.equal((await claim(name, 3, true)).body.account.pinVersion, 2); assert.equal((await login(name + '2', 3)).status, 200);
});
step('합치기 도중 번호가 바뀌면 아무것도 바뀌지 않고, 다시 하면 합쳐짐', async () => {
  const kept = await store.recordByCode(one.account.code), gone = await store.recordByCode(two.account.code);
  assert.equal(await store.mergeRecords({ ...kept, revision: 999 }, gone, kept.state), null); assert.equal(await store.mergeRecords(kept, { ...gone, revision: 999 }, kept.state), null);
  assert.equal((await store.recordByCode(two.account.code)).recordId, gone.recordId, '되돌려짐');
  const merged = await call('POST', { action: 'merge', code: two.account.code }, one.key); assert.equal(merged.status, 200); assert.deepEqual(merged.body.state.caught, [1, 2, 7]);
  assert.equal((await call('GET', undefined, two.key)).body.account.code, one.account.code);
  assert.equal((await login(name + '2', 3)).body.account.name, name); assert.equal((await call('POST', { action: 'look', code: two.account.code })).body.code, one.account.code);
});
step('기기 8대를 넘으면 오래된 기기부터 빠짐', async () => {
  for (let i = 0; i < 9; i++) await call('POST', { action: 'join', code: one.account.code });
  assert.equal((await call('GET', undefined, one.key)).status, 401);
  one.key = (await call('POST', { action: 'join', code: one.account.code })).body.key; keys.push(one.key);
  assert.equal((await call('GET', undefined, one.key)).body.account.devices, 8);
});
step('지우면 이름·코드도 사라짐', async () => {
  assert.equal((await call('DELETE', { scope: 'all' }, one.key)).status, 200);
  assert.equal((await login(name, 1)).status, 404); assert.equal((await login(name + '2', 3)).status, 404); assert.equal((await call('POST', { action: 'look', code: one.account.code })).status, 404);
});
let failed = 0;
for (const [name, fn] of steps) {
  const started = Date.now();
  try { await fn(); console.log('통과', name, (Date.now() - started) + 'ms'); }
  catch (error) { failed++; console.log('실패', name, String(error.message).replace(/postgres(ql)?:\/\/\S+/g, '<url>')); break; }
}
if (failed) for (const key of [keyA, ...keys].filter(Boolean)) await call('DELETE', { scope: 'all' }, key).catch(() => {});
process.exit(failed ? 1 : 0);
