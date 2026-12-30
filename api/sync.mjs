// 아이폰·아이패드 같은 기록(기기 맞추기). 기기 localStorage 가 정본이고, 이 서버는 묶인 기기끼리 기록을 주고받는 우편함이다.
// 1.24.0 부터 새 기기는 이름과 비밀번호, 또는 바뀌지 않는 수첩 코드로 같은 수첩을 연다(lat.md/shared-login-2026-12-30.md).
// 비밀번호 원문은 받지 않는다. 기기가 바꾼 값(proof)을 서버 비밀값(SYNC_PIN_SECRET)과 섞어 한 번 더 바꾼 확인값만 둔다.
// 이어진 기기는 무작위 열쇠(Bearer)로 맞춘다. 1.23.0 까지의 앱이 쓰는 10분짜리 연결 코드도 그대로 받는다.
// SYNC_ENABLED=1 이 아니면 모든 요청에 410(기기는 기기 저장만으로 계속한다). 설계: lat.md/device-sync-design-2026-11-29.md
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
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

class Refusal extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const refuse = (status, message, extra) => { throw new Refusal(status, message, extra); };

// 이름은 띄어쓰기·대소문자·전각·자모 나뉨을 맞춰 비교한다. 보이는 이름은 적은 그대로 둔다. 글자 규칙은 js/storage.js nameOf 와 같다.
const NAME_LENGTH = 16;
export const nameKeyOf = name => name.normalize('NFKC').toLocaleLowerCase('en').replace(/[\s\p{Cf}]/gu, '');
function checkedName(value) {
  const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (name.length < 2 || name.length > NAME_LENGTH || /[<>\x00-\x1f\x7f]/.test(name) || !nameKeyOf(name)) refuse(400, '이름은 두 글자부터 열여섯 글자까지 별명으로 적어 주세요.');
  return name;
}
// 이미 있는 이름 뒤에 붙일 번호들: 별이 → 별이2, 별이3 … / 별이2 → 별이3 …. 열여섯 글자를 넘으면 끝 글자를 줄인다.
export function nextNames(name) {
  const [, stem, digits] = /^(.+?)([1-9]\d?)?$/su.exec(name);
  const first = Number(digits || 1) + 1;
  return Array.from({ length: 50 }, (_, index) => {
    const number = String(first + index), letters = [...stem];
    while (letters.join('').length + number.length > NAME_LENGTH) letters.pop();
    return letters.join('') + number;
  });
}
const PROOF_PATTERN = /^[a-f0-9]{64}$/;
function checkedProof(value) { if (typeof value !== 'string' || !PROOF_PATTERN.test(value)) refuse(400, '비밀번호를 확인해 주세요.'); return value; }
const scryptHash = promisify(scrypt);
const hmac = (secret, value) => createHmac('sha256', secret).update(value).digest('hex');
async function pinRow(secret, proof) {
  // 비밀값이 없는 배포에서는 확인값을 비워 둔다. 이름으로는 못 열고 코드로는 열린다.
  if (!secret) return { pinSalt: null, pinHash: null };
  const pinSalt = randomBytes(16).toString('hex');
  return { pinSalt, pinHash: (await scryptHash(hmac(secret, 'pin:' + proof), pinSalt, 32)).toString('hex') };
}
async function samePin(secret, proof, row) {
  const computed = await scryptHash(hmac(secret, 'pin:' + proof), row.pinSalt, 32);
  return timingSafeEqual(computed, Buffer.from(row.pinHash, 'hex'));
}

// 하루 동안 한 접속 주소에서 할 수 있는 횟수(이름 틀림·코드 틀림·새로 만들기 따로)와 서버 전체 횟수.
export const DAILY_TRIES = 30;
export const DAILY_TRIES_ALL = 1000;
const TRY_MESSAGES = {
  name: '오늘은 이름으로 더 열 수 없어요. 코드로 시작해 주세요.',
  code: '오늘은 코드를 더 넣을 수 없어요. 내일 다시 해 주세요.',
  make: '오늘은 수첩을 더 만들 수 없어요. 내일 다시 해 주세요.'
};
// 접속 주소. Vercel 이 x-forwarded-for 를 직접 적으므로 보내는 쪽이 꾸밀 수 없다. IPv6 는 한 집이 통째로 쓰는 앞 64비트만 본다.
function addressOf(req) {
  const address = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  if (!address.includes(':')) return address;
  const [head, tail] = address.split('::').map(part => part ? part.split(':') : []);
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map(group => group.replace(/^0+(?=.)/, '')).join(':');
}
// ponytail: 비밀값이 없으면 뜬 함수마다 다른 값으로 주소를 바꿔, 주소별 횟수가 함수마다 따로 세진다. 비밀값을 넣으면 하나로 세진다.
const ADDRESS_FALLBACK = randomBytes(32);
const waiting = seconds => { const minutes = Math.ceil(seconds / 60); return minutes >= 60 ? `${Math.ceil(minutes / 60)}시간` : `${minutes}분`; };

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
// 두 수첩을 하나로: 진행은 모두 더하고 설정·동행·마당은 남는 수첩 것을 쓴다. 초기화 시각은 앞선 쪽에 맞춘다.
// 나중 쪽에 맞추면 앞선 쪽 기기가 아직 못 올린 기록이 버려진다.
function mergedNotebook(kept, gone) {
  const resetAt = Math.min(kept.resetAt, gone.resetAt);
  const preferencesUpdatedAt = Math.max(1, kept.preferencesUpdatedAt, gone.preferencesUpdatedAt);
  const { playLimit, ...progress } = gone;
  return validState({ ...rules().mergeState({ ...progress, resetAt, preferencesUpdatedAt: 0 }, { ...kept, resetAt, preferencesUpdatedAt }), updatedAt: Math.max(kept.updatedAt, gone.updatedAt), preferencesUpdatedAt });
}

export function createHandler(getStore, enabled = () => process.env.SYNC_ENABLED === '1', secret = () => process.env.SYNC_PIN_SECRET || '') {
  const sourceOf = (req, kind) => `${kind}:${hmac(secret() || ADDRESS_FALLBACK, 'address:' + addressOf(req))}`;
  // 확인하기 전에 횟수를 쓰고, 틀린 것이 아니었으면 돌려준다.
  async function spend(req, store, kind) {
    const source = sourceOf(req, kind), everyone = 'all:' + kind;
    if (!(await store.spendTry(source, DAILY_TRIES, everyone, kind === 'make' ? 1e9 : DAILY_TRIES_ALL))) refuse(429, TRY_MESSAGES[kind], { locked: true });
    return () => store.refundTry(source, everyone);
  }
  // 이 기기에 새 열쇠를 주고 기록을 돌려준다.
  async function connect(req, store, recordId) {
    const key = newKey();
    if (!(await store.addDevice(recordId, sha256(key)))) refuse(404, '수첩을 찾지 못했어요.');
    const device = await store.recordFor(sha256(key));
    if (!device) refuse(404, '수첩을 찾지 못했어요.');
    return { key, revision: device.revision, state: forClient(req, device.state), account: device.account };
  }
  async function refuseTaken(store, name) {
    const candidates = nextNames(name), taken = new Set(await store.takenNames(candidates.map(nameKeyOf)));
    refuse(409, '이미 있는 이름이에요.', { taken: true, next: candidates.find(item => !taken.has(nameKeyOf(item))) });
  }
  function refuseLocked({ closed, seconds }) {
    refuse(429, closed ? '많이 틀렸어요. 이제 코드로만 열 수 있어요.' : `많이 틀렸어요. ${waiting(seconds)} 뒤에 열 수 있어요.`, { locked: true });
  }
  const accountRow = async (body, name) => ({ code: newCode(), name, nameKey: nameKeyOf(name), ...(await pinRow(secret(), checkedProof(body.proof))) });

  const ACCOUNT_ACTIONS = {
    // 새 수첩: 이름·비밀번호 확인값·기록을 받아 코드를 준다.
    async register(req, store, body) {
      onlyFields(body, ['action', 'name', 'proof', 'state']);
      const name = checkedName(body.name), state = checkedState(body.state);
      checkedProof(body.proof);
      await spend(req, store, 'make');
      if ((await store.takenNames([nameKeyOf(name)])).length) await refuseTaken(store, name);
      const key = newKey(), row = await accountRow(body, name);
      if (!(await store.register({ recordId: randomBytes(16).toString('hex'), keyHash: sha256(key), state, ...row }))) {
        // 확인한 뒤 다른 기기가 같은 이름을 먼저 만들었거나, 수첩 수가 찼다.
        if ((await store.takenNames([row.nameKey])).length) await refuseTaken(store, name);
        refuse(503, '지금은 새 수첩을 서버에 만들 수 없어요. 나중에 다시 해 주세요.');
      }
      return [201, { key, revision: 1, account: { name, code: row.code, pinVersion: 1, devices: 1 } }];
    },
    async login(req, store, body) {
      onlyFields(body, ['action', 'name', 'proof']);
      const name = checkedName(body.name), nameKey = nameKeyOf(name), proof = checkedProof(body.proof);
      if (!secret()) refuse(503, '지금은 이름으로 열 수 없어요. 코드로 시작해 주세요.', { locked: true });
      const refund = await spend(req, store, 'name');
      const tried = await store.tryName(nameKey);
      if (tried.refused?.missing) refuse(404, `${name} 수첩이 없어요.`, { missing: true });
      if (tried.refused) { await refund(); refuseLocked(tried.refused); }
      if (!tried.pinHash) { await refund(); await store.clearWrong(tried.recordId); refuse(503, '지금은 이름으로 열 수 없어요. 코드로 시작해 주세요.', { locked: true }); }
      if (!(await samePin(secret(), proof, tried))) {
        const lock = await store.nameLock(nameKey);
        if (lock.closed || lock.seconds) refuseLocked(lock);
        refuse(403, '비밀번호가 맞지 않아요.', { wrong: true });
      }
      await Promise.all([refund(), store.clearWrong(tried.recordId)]);
      return [200, await connect(req, store, tried.recordId)];
    },
    // 코드가 어느 수첩인지만 알려 준다. 아직 연결하지 않는다.
    async look(req, store, body) {
      onlyFields(body, ['action', 'code']);
      const found = await recordOfCode(req, store, body.code);
      return [200, { name: found.account.name, code: found.account.code, caught: found.state.caught.length }];
    },
    // 이미 연결된 기기가 이름과 비밀번호를 등록하거나(이름이 아직 없을 때) 비밀번호를 바꾼다(change).
    // 이미 이름이 있으면 비밀번호가 서버 것과 같은지만 알려 준다. 다른 기기에서 바꾼 새 비밀번호를 받아들일 때 쓴다.
    async claim(req, store, body) {
      onlyFields(body, ['action', 'name', 'proof', 'change']);
      const name = checkedName(body.name), proof = checkedProof(body.proof);
      if (body.change !== undefined && typeof body.change !== 'boolean') refuse(400, '요청을 확인해 주세요.');
      const device = await deviceOf(req, store);
      let same = true;
      if (!device.account) {
        if (await store.claimName({ recordId: device.recordId, ...(await accountRow(body, name)) })) return [200, { same, account: (await store.recordFor(device.keyHash)).account }];
        const now = await store.recordFor(device.keyHash);
        if (!now?.account) await refuseTaken(store, name);
        Object.assign(device, now);
      }
      if (body.change || !device.pinHash) {
        const row = await pinRow(secret(), proof);
        if (body.change && !row.pinHash) refuse(503, '지금은 비밀번호를 바꿀 수 없어요. 나중에 다시 해 주세요.');
        if (row.pinHash) await store.setPin(device.recordId, row.pinSalt, row.pinHash);
      } else same = Boolean(secret()) && await samePin(secret(), proof, device);
      return [200, { same, account: (await store.recordFor(device.keyHash))?.account }];
    },
    // 다른 수첩의 코드를 넣어 이 수첩과 합친다. 두 코드와 두 이름 모두 이 수첩을 연다.
    async merge(req, store, body) {
      onlyFields(body, ['action', 'code']);
      for (let attempt = 0; attempt < 4; attempt++) {
        const device = await deviceOf(req, store);
        const other = await recordOfCode(req, store, body.code);
        if (other.recordId === device.recordId) refuse(400, '이 수첩의 코드예요.');
        const state = mergedNotebook(device.state, other.state);
        if (!(await store.mergeRecords(device, other, state))) continue;
        const merged = await store.recordFor(device.keyHash);
        return [200, { revision: merged.revision, state: forClient(req, merged.state), account: merged.account }];
      }
      return refuse(409, '두 수첩이 바뀌고 있어요. 잠시 뒤 다시 해 주세요.');
    }
  };
  async function recordOfCode(req, store, value) {
    const code = normalizeCode(value);
    if (!code) refuse(400, '코드는 영어와 숫자 8글자예요.');
    const refund = await spend(req, store, 'code');
    const found = await store.recordByCode(code);
    if (!found) refuse(404, '코드가 맞지 않아요.', { missing: true });
    await refund();
    return found;
  }

  return async function sync(req, res) {
    if (!enabled()) return send(res, 410, { error: '지금은 다른 기기와 맞추기를 쓰지 않아요.' });
    try {
      const store = getStore();
      const method = req.method;
      if (method === 'GET') {
        const device = await deviceOf(req, store);
        return send(res, 200, { revision: device.revision, state: forClient(req, device.state), account: device.account });
      }
      const body = await readBody(req);
      if (method === 'PUT') {
        onlyFields(body, ['baseRevision', 'state']);
        if (!Number.isSafeInteger(body.baseRevision) || body.baseRevision < 1) refuse(400, '기록 번호가 올바르지 않아요.');
        const checked = checkedState(body.state);
        const device = await deviceOf(req, store);
        const saved = device.state;
        const serverReset = saved.resetAt || 0;
        if (body.baseRevision !== device.revision || checked.resetAt < serverReset) return send(res, 409, { revision: device.revision, state: forClient(req, saved), account: device.account });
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
        if (result.ok && supportsYardKeys(req)) return send(res, 200, { revision: result.revision, state: forClient(req, state), account: device.account });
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
        await spend(req, store, 'make');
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
        onlyFields(body, ['action', 'code', 'proof', 'change']);
        if (body.proof === undefined) {
          // 옛 앱과 조용한 다시 잇기는 코드만 보낸다. 10분짜리 연결 코드를 먼저 보고, 아니면 수첩 코드를 본다.
          const code = normalizeCode(body.code);
          if (!code) refuse(400, '연결 코드는 영어·숫자 8글자예요.');
          const refund = await spend(req, store, 'code');
          const recordId = await store.takePairing(sha256(code)) || (await store.recordByCode(code))?.recordId;
          if (!recordId) refuse(404, '코드가 맞지 않거나 시간이 지났어요. 처음 기기에서 코드를 새로 만들어 주세요.', { missing: true });
          await refund();
          return send(res, 201, await connect(req, store, recordId));
        }
        const proof = checkedProof(body.proof), found = await recordOfCode(req, store, body.code);
        // 전과 다른 비밀번호면 바꿀지 화면이 한 번 묻는다. 코드를 아는 사람은 바꿀 수 있다.
        const pin = secret() ? found.pinHash && await samePin(secret(), proof, found) : true;
        if (!pin && found.pinHash && body.change !== true) refuse(409, '전에 쓰던 비밀번호와 달라요.', { different: true });
        if (!pin) { const row = await pinRow(secret(), proof); await store.setPin(found.recordId, row.pinSalt, row.pinHash); }
        await store.clearWrong(found.recordId);
        return send(res, 201, await connect(req, store, found.recordId));
      }
      if (Object.hasOwn(ACCOUNT_ACTIONS, body.action)) return send(res, ...(await ACCOUNT_ACTIONS[body.action](req, store, body)));
      refuse(400, '요청 종류를 확인해 주세요.');
    } catch (error) {
      if (error instanceof Refusal) return send(res, error.status, { ...error.extra, error: error.message });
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
