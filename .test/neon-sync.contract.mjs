// 실제 Neon(미리보기 전용 DB)에 api/sync.mjs 를 붙여 보는 계약 시험. npm test 에는 들어가지 않는다.
// 실행: vercel env run -e preview -- node .test/neon-sync.contract.mjs  (SYNC_DATABASE_URL 을 출력하지 않는다)
// 운영 DB(DATABASE_URL)로는 돌지 않게 SYNC_DATABASE_URL 만 쓴다. 만든 기록은 끝에 지운다.
import assert from 'node:assert/strict';
import { createHandler } from '../api/sync.mjs';
import { neonStore } from '../lib/sync-store.mjs';

const url = process.env.SYNC_DATABASE_URL;
if (!url) { console.log('SYNC_DATABASE_URL 없음 — 미리보기 환경으로 실행하세요'); process.exit(2); }
const store = neonStore(url);
const handler = createHandler(() => store, () => true);
async function call(method, body, key) {
  const headers = { 'content-type': 'application/json' };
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
let failed = 0;
for (const [name, fn] of steps) {
  const started = Date.now();
  try { await fn(); console.log('통과', name, (Date.now() - started) + 'ms'); }
  catch (error) { failed++; console.log('실패', name, String(error.message).replace(/postgres(ql)?:\/\/\S+/g, '<url>')); break; }
}
if (keyA && failed) await call('DELETE', { scope: 'all' }, keyA).catch(() => {});
process.exit(failed ? 1 : 0);
