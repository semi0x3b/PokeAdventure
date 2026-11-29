// 기기 맞추기(api/sync.mjs) 저장소. 운영·미리보기는 Neon(HTTP SQL을 fetch로, 의존성 없음), 로컬 시험은 메모리.
// 표: sync_records(게임 기록 한 벌) · sync_devices(기기 열쇠 해시 → 기록) · sync_pairings(10분짜리 연결 코드 해시 → 기록).
// 이름·비밀번호는 어느 표에도 없다. 옛 버전의 game_records 표는 건드리지 않는다.
export const RECORD_LIMIT = 500;
export const DEVICE_LIMIT = 8;
export const RETENTION_DAYS = 365;
export const PAIR_MINUTES = 10;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS sync_records (id text PRIMARY KEY, state jsonb NOT NULL, revision bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now())',
  'CREATE TABLE IF NOT EXISTS sync_devices (key_hash text PRIMARY KEY, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS sync_devices_record ON sync_devices (record_id)',
  'CREATE TABLE IF NOT EXISTS sync_pairings (code_hash text PRIMARY KEY, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)'
];

// Neon 서버리스 드라이버와 같은 HTTP 요청(첫 호스트 이름을 api. 로 바꾼 /sql). 값은 글자로 받아 여기서 바꾼다.
export function neonStore(connectionString) {
  const host = new URL(connectionString).hostname;
  const endpoint = 'https://' + host.replace(/^[^.]+\./, 'api.') + '/sql';
  async function post(body) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': connectionString, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
    const data = await response.json().catch(() => ({}));
    // 오류 본문에 연결 정보가 섞일 수 있어 상태 코드만 남긴다.
    if (!response.ok) throw new Error('database ' + response.status);
    return data;
  }
  function rowsOf(result) {
    const names = (result.fields || []).map(field => field.name);
    return (result.rows || []).map(row => Object.fromEntries(names.map((name, index) => [name, row[index]])));
  }
  let ready = null;
  async function query(text, params = []) {
    ready ||= post({ queries: SCHEMA.map(statement => ({ query: statement, params: [] })) }).catch(error => { ready = null; throw error; });
    await ready;
    return rowsOf(await post({ query: text, params }));
  }
  const record = row => row && { recordId: row.id, revision: Number(row.revision), state: JSON.parse(row.state) };
  return {
    async createRecord(recordId, keyHash, state) {
      await query(`DELETE FROM sync_records WHERE updated_at < now() - interval '${RETENTION_DAYS} days'`);
      const rows = await query(
        'WITH r AS (INSERT INTO sync_records (id, state) SELECT $1, $2::jsonb WHERE (SELECT count(*) FROM sync_records) < $4 RETURNING id, revision) ' +
        'INSERT INTO sync_devices (key_hash, record_id) SELECT $3, id FROM r RETURNING (SELECT revision FROM r) AS revision',
        [recordId, JSON.stringify(state), keyHash, RECORD_LIMIT]);
      return rows[0] ? { revision: Number(rows[0].revision) } : null;
    },
    async recordFor(keyHash) {
      const rows = await query('SELECT r.id, r.revision, r.state FROM sync_devices d JOIN sync_records r ON r.id = d.record_id WHERE d.key_hash = $1', [keyHash]);
      return record(rows[0]);
    },
    async writeRecord(recordId, state, baseRevision) {
      const rows = await query('UPDATE sync_records SET state = $2::jsonb, revision = revision + 1, updated_at = now() WHERE id = $1 AND revision = $3 RETURNING revision', [recordId, JSON.stringify(state), baseRevision]);
      if (rows[0]) return { ok: true, revision: Number(rows[0].revision) };
      const current = record((await query('SELECT id, revision, state FROM sync_records WHERE id = $1', [recordId]))[0]);
      return current ? { ok: false, revision: current.revision, state: current.state } : { ok: false, gone: true };
    },
    async addDevice(recordId, keyHash) {
      const rows = await query('INSERT INTO sync_devices (key_hash, record_id) SELECT $1, $2 WHERE (SELECT count(*) FROM sync_devices WHERE record_id = $2) < $3 RETURNING key_hash', [keyHash, recordId, DEVICE_LIMIT]);
      return Boolean(rows[0]);
    },
    async removeDevice(keyHash) { await query('DELETE FROM sync_devices WHERE key_hash = $1', [keyHash]); },
    async deleteRecord(recordId) { await query('DELETE FROM sync_records WHERE id = $1', [recordId]); },
    // 기록마다 살아 있는 코드는 하나: 새 코드를 만들면 앞 코드·만료된 코드는 지운다.
    async createPairing(codeHash, recordId) {
      const rows = await query(
        `WITH gone AS (DELETE FROM sync_pairings WHERE record_id = $2 OR expires_at < now()) INSERT INTO sync_pairings (code_hash, record_id, expires_at) VALUES ($1, $2, now() + interval '${PAIR_MINUTES} minutes') RETURNING (extract(epoch from expires_at) * 1000)::bigint AS expires`,
        [codeHash, recordId]);
      return Number(rows[0].expires);
    },
    // 한 번 쓰면 사라진다: 지우면서 돌려받은 한 요청만 기록을 얻는다. 만료된 코드도 지우고 거절한다.
    async takePairing(codeHash) {
      const rows = await query('DELETE FROM sync_pairings WHERE code_hash = $1 RETURNING record_id, expires_at > now() AS live', [codeHash]);
      return rows[0] && rows[0].live === 't' ? rows[0].record_id : null;
    }
  };
}

// 로컬 개발 서버·시험용. 같은 규칙을 메모리에서 지킨다(시계는 바꿔 끼울 수 있다).
export function memoryStore(clock = () => Date.now()) {
  const records = new Map(), devices = new Map(), pairings = new Map();
  const clone = value => JSON.parse(JSON.stringify(value));
  function prune() {
    for (const [id, row] of records) if (row.updatedAt < clock() - RETENTION_DAYS * 86400000) deleteRecord(id);
  }
  function deleteRecord(recordId) {
    records.delete(recordId);
    for (const [key, id] of devices) if (id === recordId) devices.delete(key);
    for (const [code, row] of pairings) if (row.recordId === recordId) pairings.delete(code);
  }
  return {
    records, devices, pairings,
    async createRecord(recordId, keyHash, state) {
      prune();
      if (records.size >= RECORD_LIMIT) return null;
      records.set(recordId, { state: clone(state), revision: 1, updatedAt: clock() });
      devices.set(keyHash, recordId);
      return { revision: 1 };
    },
    async recordFor(keyHash) {
      const recordId = devices.get(keyHash), row = recordId && records.get(recordId);
      return row ? { recordId, revision: row.revision, state: clone(row.state) } : null;
    },
    async writeRecord(recordId, state, baseRevision) {
      const row = records.get(recordId);
      if (!row) return { ok: false, gone: true };
      if (row.revision !== baseRevision) return { ok: false, revision: row.revision, state: clone(row.state) };
      row.state = clone(state); row.revision++; row.updatedAt = clock();
      return { ok: true, revision: row.revision };
    },
    async addDevice(recordId, keyHash) {
      if ([...devices.values()].filter(id => id === recordId).length >= DEVICE_LIMIT) return false;
      devices.set(keyHash, recordId);
      return true;
    },
    async removeDevice(keyHash) { devices.delete(keyHash); },
    async deleteRecord(recordId) { deleteRecord(recordId); },
    async createPairing(codeHash, recordId) {
      for (const [code, row] of pairings) if (row.recordId === recordId || row.expiresAt < clock()) pairings.delete(code);
      const expiresAt = clock() + PAIR_MINUTES * 60000;
      pairings.set(codeHash, { recordId, expiresAt });
      return expiresAt;
    },
    async takePairing(codeHash) {
      const row = pairings.get(codeHash);
      pairings.delete(codeHash);
      return row && row.expiresAt > clock() ? row.recordId : null;
    }
  };
}
