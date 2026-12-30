// 아이폰·아이패드 같은 기록(기기 맞추기). 기기 localStorage 가 정본이고, 이 서버는 묶인 기기끼리 기록을 주고받는 우편함이다.
// 이름·비밀번호는 받지 않는다. 기기는 무작위 열쇠(Bearer)로, 새 기기는 10분짜리 한 번용 연결 코드로 묶는다.
// SYNC_ENABLED=1 이 아니면 모든 요청에 410(기기는 기기 저장만으로 계속한다). 설계: lat.md/device-sync-design-2026-11-29.md
import { createHash, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { neonStore } from '../lib/sync-store.mjs';
import { validState } from '../lib/save-rules.mjs';

export const MAX_BODY = 64 * 1024;
// 헷갈리는 0·O·1·I 를 뺀 32글자. 8글자 = 40비트라 10분 안에 맞힐 수 없다(시도 횟수 표가 필요 없다).
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const sha256 = value => createHash('sha256').update(value).digest('hex');
function newCode() { return Array.from(randomBytes(CODE_LENGTH), byte => CODE_ALPHABET[byte & 31]).join(''); }
// 입력은 너그럽게: 소문자·띄어쓰기·하이픈을 정리한 뒤 8글자만 받는다.
export function normalizeCode(value) {
  const code = typeof value === 'string' ? value.toUpperCase().replace(/[\s-]/g, '') : '';
  return code.length === CODE_LENGTH && [...code].every(letter => CODE_ALPHABET.includes(letter)) ? code : null;
}

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const refuse = (status, message) => { throw new Refusal(status, message); };

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  if (Number(req.headers?.['content-length'] || 0) > MAX_BODY) refuse(413, '기록이 너무 커요.');
  let raw;
  if (req.body !== undefined) raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
  else {
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) refuse(413, '기록이 너무 커요.'); chunks.push(chunk); }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.byteLength(raw || '') > MAX_BODY) refuse(413, '기록이 너무 커요.');
  if (!raw) return {};
  let body;
  try { body = JSON.parse(raw); } catch { refuse(400, '요청을 읽지 못했어요.'); }
  if (body && typeof body.packed === 'string' && Object.keys(body).length === 1) {
    try {
      body = JSON.parse(gunzipSync(Buffer.from(body.packed, 'base64'), { maxOutputLength: 512 * 1024 }));
    } catch { refuse(400, '압축한 기록을 읽지 못했어요.'); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) refuse(400, '요청을 읽지 못했어요.');
  return body;
}
// 요청마다 정해진 필드만 받는다(이름·비밀번호·user 같은 필드는 여기서 거절).
function onlyFields(body, allowed) {
  if (Object.keys(body).some(key => !allowed.includes(key))) refuse(400, '알 수 없는 필드가 있어요.');
}
function checkedState(value) {
  try { return validState(value); }
  catch (error) { refuse(400, String(error.message || '기록이 올바르지 않아요.').replace('백업에 ', '기록에 ').replace('백업 ', '')); }
}
async function deviceOf(req, store) {
  const match = /^Bearer (\S+)$/.exec(String(req.headers?.authorization || ''));
  if (!match || !KEY_PATTERN.test(match[1])) refuse(401, '이 기기 연결을 찾지 못했어요.');
  const keyHash = sha256(match[1]);
  const found = await store.recordFor(keyHash);
  if (!found) refuse(401, '이 기기 연결을 찾지 못했어요.');
  return { keyHash, ...found };
}
const newKey = () => randomBytes(32).toString('base64url');
const rules = () => globalThis.window.GameRules;
// 앱이 읽을 수 있는 필드와 마을만 내려 보낸다.
const supportsMathStep = req => req.headers?.['x-save-format'] === 'math-step';
const supportsFurniture = req => supportsMathStep(req) || req.headers?.['x-save-format'] === 'yard-furniture';
const supportsYardKeys = req => supportsFurniture(req) || req.headers?.['x-save-format'] === 'yard-keys';
const supportsPlayLimit = req => supportsYardKeys(req) || req.headers?.['x-save-format'] === 'play-limit';
function forClient(req, saved) {
  if (supportsMathStep(req)) return saved;
  const state = rules().withoutMathStep(saved);
  if (supportsFurniture(req)) return state;
  const { furniture, ...legacy } = state;
  const visible = id => !Object.hasOwn(rules().GENERATION_YARDS, id) &&
    (supportsYardKeys(req) || !Object.hasOwn(rules().NEW_YARD_KEY_COSTS, id));
  legacy.yard = legacy.yard.slice(0, 10);
  if (legacy.yardsOpen) legacy.yardsOpen = legacy.yardsOpen.filter(visible);
  if (legacy.yards) legacy.yards = Object.fromEntries(Object.entries(legacy.yards).filter(([id]) => visible(id)).map(([id, ids]) => [id, ids.slice(0, 10)]));
  if (legacy.yardKeySpent) legacy.yardKeySpent = Object.fromEntries(Object.entries(legacy.yardKeySpent).filter(([id]) => visible(id)));
  if (supportsYardKeys(req)) return legacy;
  const { playLimit, yardKeySpent, ...progress } = legacy;
  if (supportsPlayLimit(req)) return { ...progress, ...(playLimit ? { playLimit } : {}) };
  return req.headers?.['x-save-format'] === 'subject-age' ? progress : rules().withoutSubjectAges(progress);
}

function keepYardTail(saved, incoming) {
  return [...incoming, ...saved.slice(10).filter(id => !incoming.includes(id))];
}

// 「처음부터 다시」는 reset 요청으로만 받는다(1.23.0). 올린 기록의 초기화 시각이 더 나중이면 옛 앱이 오프라인에서 한 초기화가 늦게 온 것이다.
// 그대로 받으면 그사이 다른 기기가 잡은 것까지 모두 사라지므로, 서버의 초기화 시각·설정·동행·마당 배치를 지키고 진행만 더한다.
// 초기화 시각을 올리지도 않는다. 올리면 아직 못 올린 다른 기기 기록이 버려진다.
function keepRecord(saved, late) {
  const { settings, companion, companions, yard, resetAt, preferencesUpdatedAt } = saved;
  const merged = rules().mergeState(saved, { ...late, settings, companion, companions, yard, resetAt, preferencesUpdatedAt: 0 });
  return { ...merged, preferencesUpdatedAt, updatedAt: Math.max(saved.updatedAt, late.updatedAt) };
}

export function createHandler(getStore, enabled = () => process.env.SYNC_ENABLED === '1') {
  return async function sync(req, res) {
    if (!enabled()) return send(res, 410, { error: '지금은 다른 기기와 맞추기를 쓰지 않아요.' });
    try {
      const store = getStore();
      const method = req.method;
      if (method === 'GET') {
        const device = await deviceOf(req, store);
        return send(res, 200, { revision: device.revision, state: forClient(req, device.state) });
      }
      const body = await readBody(req);
      if (method === 'PUT') {
        onlyFields(body, ['baseRevision', 'state']);
        if (!Number.isSafeInteger(body.baseRevision) || body.baseRevision < 1) refuse(400, '기록 번호가 올바르지 않아요.');
        const checked = checkedState(body.state);
        const device = await deviceOf(req, store);
        const saved = device.state;
        const serverReset = saved.resetAt || 0;
        if (body.baseRevision !== device.revision || checked.resetAt < serverReset) return send(res, 409, { revision: device.revision, state: forClient(req, saved) });
        // 옛 앱은 새 마을·배치·비용을 올리지 않는다. 같은 초기화 시각이면 서버 기록과 합쳐 보존한다.
        const late = checked.resetAt > serverReset;
        const state = late ? keepRecord(saved, checked) : { ...checked, settings: rules().keepSubjectAges(checked.settings, saved.settings) };
        if (checked.resetAt === serverReset) {
          Object.assign(state, rules().mergeYardProgress(saved, checked));
          state.caught = [...new Set([...saved.caught, ...checked.caught])].sort((a, b) => a - b);
          state.stamps = [...new Set([...saved.stamps, ...checked.stamps])].sort();
          const furniture = rules().mergeFurniture(saved.furniture, checked.furniture, state);
          if (furniture) state.furniture = furniture;
          if (!supportsFurniture(req)) {
            state.yard = keepYardTail(saved.yard, checked.yard);
            for (const [id, friends] of Object.entries(checked.yards || {})) {
              if (saved.yards?.[id]?.length > 10) state.yards[id] = keepYardTail(saved.yards[id], friends);
            }
          }
        }
        const playLimit = rules().mergePlayLimit(saved.playLimit, checked.playLimit);
        if (playLimit) state.playLimit = playLimit;
        // 초기화한 채 남은 옛 앱은 30초마다 같은 기록을 다시 올린다. 더할 것이 없으면 번호를 올리지 않는다.
        const unchanged = late && isDeepStrictEqual(state, saved);
        const result = unchanged ? { ok: true, revision: device.revision } : await store.writeRecord(device.recordId, state, body.baseRevision);
        if (result.ok && supportsYardKeys(req)) return send(res, 200, { revision: result.revision, state: forClient(req, state) });
        if (result.ok) return send(res, 200, { revision: result.revision, playLimit: supportsPlayLimit(req) ? playLimit : undefined });
        if (result.gone) refuse(401, '이 기기 연결을 찾지 못했어요.');
        return send(res, 409, { revision: result.revision, state: forClient(req, result.state) });
      }
      if (method === 'DELETE') {
        onlyFields(body, ['scope']);
        if (!['device', 'all'].includes(body.scope)) refuse(400, '무엇을 지울지 확인해 주세요.');
        const device = await deviceOf(req, store);
        if (body.scope === 'all') await store.deleteRecord(device.recordId);
        else await store.removeDevice(device.keyHash);
        return send(res, 200, { ok: true });
      }
      if (method !== 'POST') { res.setHeader('Allow', 'GET, PUT, POST, DELETE'); refuse(405, '지원하지 않는 요청이에요.'); }
      if (body.action === 'purchase') {
        onlyFields(body, ['action', 'kind', 'id', 'step', 'requestId', 'baseRevision', 'resetAt']);
        const { kind, id, step, requestId, baseRevision, resetAt } = body;
        const catalog = kind === 'furniture' ? rules().FURNITURE : rules().YARD_KEY_COSTS;
        if (!supportsFurniture(req) || !['furniture', 'expansion'].includes(kind) ||
            typeof id !== 'string' || !(Object.hasOwn(catalog, id) || kind === 'expansion' && ['meadow', 'snow'].includes(id)) ||
            (kind === 'furniture' ? step !== undefined : ![1, 2].includes(step)) ||
            typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId) ||
            !Number.isSafeInteger(baseRevision) || baseRevision < 1 || !Number.isFinite(resetAt)) {
          refuse(400, '가구 주문을 확인해 주세요.');
        }
        const device = await deviceOf(req, store);
        const { state, revision } = device;
        if (baseRevision !== revision || resetAt !== state.resetAt) return send(res, 409, { revision, state: forClient(req, state) });
        const order = rules().buyFurniture(state, { kind, id, step, requestId });
        if (order.status !== 'bought') return send(res, 200, { revision, state: forClient(req, state), purchase: order.status });
        const next = { ...state, furniture: order.furniture };
        const written = await store.writeRecord(device.recordId, next, revision);
        if (written.ok) return send(res, 200, { revision: written.revision, state: forClient(req, next), purchase: order.status });
        if (written.gone) refuse(401, '이 기기 연결을 찾지 못했어요.');
        return send(res, 409, { revision: written.revision, state: forClient(req, written.state) });
      }
      // 처음부터 다시: 지금 번호를 아는 기기의 요청만 받아, 늦게 도착한 요청이 그 뒤에 잡은 것을 지우지 못하게 한다.
      if (body.action === 'reset') {
        onlyFields(body, ['action', 'baseRevision', 'state']);
        if (!Number.isSafeInteger(body.baseRevision) || body.baseRevision < 1) refuse(400, '기록 번호가 올바르지 않아요.');
        const fresh = checkedState(body.state);
        if (fresh.caught.length) refuse(400, '새로 시작하는 기록이 아니에요.');
        const device = await deviceOf(req, store);
        const { state: saved, revision } = device;
        if (body.baseRevision !== revision) return send(res, 409, { revision, state: forClient(req, saved) });
        const playLimit = rules().mergePlayLimit(saved.playLimit, fresh.playLimit);
        const next = { ...fresh, resetAt: Math.max(fresh.resetAt, saved.resetAt + 1), ...(playLimit ? { playLimit } : {}) };
        const written = await store.writeRecord(device.recordId, next, revision);
        if (written.ok) return send(res, 200, { revision: written.revision, state: forClient(req, next) });
        if (written.gone) refuse(401, '이 기기 연결을 찾지 못했어요.');
        return send(res, 409, { revision: written.revision, state: forClient(req, written.state) });
      }
      if (body.action === 'create') {
        onlyFields(body, ['action', 'state']);
        const state = checkedState(body.state);
        const key = newKey();
        const created = await store.createRecord(randomBytes(16).toString('hex'), sha256(key), state);
        if (!created) refuse(503, '지금은 새 연결을 만들 수 없어요. 나중에 다시 해 주세요.');
        return send(res, 201, { key, revision: created.revision });
      }
      if (body.action === 'pair') {
        onlyFields(body, ['action']);
        const device = await deviceOf(req, store);
        const code = newCode();
        const expiresAt = await store.createPairing(sha256(code), device.recordId);
        return send(res, 201, { code, expiresAt });
      }
      if (body.action === 'join') {
        onlyFields(body, ['action', 'code']);
        const code = normalizeCode(body.code);
        if (!code) refuse(400, '연결 코드는 영어·숫자 8글자예요.');
        const recordId = await store.takePairing(sha256(code));
        if (!recordId) refuse(404, '코드가 맞지 않거나 시간이 지났어요. 처음 기기에서 코드를 새로 만들어 주세요.');
        const key = newKey();
        if (!(await store.addDevice(recordId, sha256(key)))) refuse(409, '이 기록에 연결할 수 있는 기기 수를 넘었어요.');
        const device = await store.recordFor(sha256(key));
        return send(res, 201, { key, revision: device.revision, state: forClient(req, device.state) });
      }
      refuse(400, '요청 종류를 확인해 주세요.');
    } catch (error) {
      if (error instanceof Refusal) return send(res, error.status, { error: error.message });
      // 저장소 오류 내용(연결 정보가 섞일 수 있음)은 응답·로그에 그대로 남기지 않는다.
      console.error('sync failed:', error?.name || 'Error');
      return send(res, 503, { error: '서버에 잠시 연결하지 못했어요. 이 기기에는 그대로 저장돼요.' });
    }
  };
}

// 미리보기 배포는 시험 전용 Neon(SYNC_DATABASE_URL, Preview 환경에만 연결)을 쓰고, 운영은 기존 Neon(DATABASE_URL)에 새 표만 둔다.
let store = null;
export default createHandler(() => {
  const url = process.env.SYNC_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('database url missing');
  store ||= neonStore(url);
  return store;
});
