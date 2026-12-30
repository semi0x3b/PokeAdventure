// 기기 맞추기(api/sync.mjs) 저장소. 운영·미리보기는 Neon(HTTP SQL을 fetch로, 의존성 없음), 로컬 시험은 메모리.
// 표: sync_records(게임 기록 한 벌) · sync_devices(기기 열쇠 해시 → 기록) · sync_pairings(10분짜리 연결 코드 해시 → 기록).
// 1.24.0 부터 sync_codes(바뀌지 않는 수첩 코드 → 기록) · sync_names(이름과 비밀번호 확인값 → 기록) · sync_tries(하루 동안 틀린 횟수).
// 비밀번호 원문과 접속 주소 원문은 어느 표에도 없다. 옛 버전의 game_records 표는 건드리지 않는다.
export const RECORD_LIMIT = 5000;
export const DEVICE_LIMIT = 8;
export const RETENTION_DAYS = 365;
export const PAIR_MINUTES = 10;
// 이름마다 모두 이만큼 틀리면 코드로만 열린다. 5·10·15번째에는 15분·1시간·24시간 잠근다.
export const WRONG_LIMIT = 20;
const LOCK_MINUTES = { 5: 15, 10: 60, 15: 1440 };

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS sync_records (id text PRIMARY KEY, state jsonb NOT NULL, revision bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now())',
  'CREATE TABLE IF NOT EXISTS sync_devices (key_hash text PRIMARY KEY, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now())',
  'CREATE INDEX IF NOT EXISTS sync_devices_record ON sync_devices (record_id)',
  'CREATE TABLE IF NOT EXISTS sync_pairings (code_hash text PRIMARY KEY, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sync_codes (code text PRIMARY KEY, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, main boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now())',
  'CREATE UNIQUE INDEX IF NOT EXISTS sync_codes_main ON sync_codes (record_id) WHERE main',
  'CREATE INDEX IF NOT EXISTS sync_codes_record ON sync_codes (record_id)',
  'CREATE TABLE IF NOT EXISTS sync_names (name_key text PRIMARY KEY, name text NOT NULL, record_id text NOT NULL REFERENCES sync_records(id) ON DELETE CASCADE, main boolean NOT NULL, pin_salt text, pin_hash text, pin_version int NOT NULL DEFAULT 1, wrong int NOT NULL DEFAULT 0, locked_until timestamptz)',
  'CREATE UNIQUE INDEX IF NOT EXISTS sync_names_main ON sync_names (record_id) WHERE main',
  'CREATE INDEX IF NOT EXISTS sync_names_record ON sync_names (record_id)',
  'CREATE TABLE IF NOT EXISTS sync_tries (source text NOT NULL, day date NOT NULL, count int NOT NULL, PRIMARY KEY (source, day))',
  // 함수가 새로 뜰 때마다 어제까지의 횟수를 지운다(횟수를 셀 때도 지운다).
  'DELETE FROM sync_tries WHERE day < current_date'
];
// 기록 한 줄에 그 수첩의 이름·코드·비밀번호 번호·연결된 기기 수를 붙여 읽는다.
const RECORD = `SELECT r.id, r.revision, r.state, n.name, n.pin_salt, n.pin_hash, n.pin_version, c.code,
  (SELECT count(*) FROM sync_devices x WHERE x.record_id = r.id) AS devices
  FROM sync_records r LEFT JOIN sync_names n ON n.record_id = r.id AND n.main LEFT JOIN sync_codes c ON c.record_id = r.id AND c.main`;
const PRUNE = `DELETE FROM sync_records WHERE updated_at < now() - interval '${RETENTION_DAYS} days'`;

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
  const record = row => row && { recordId: row.id, revision: Number(row.revision), state: JSON.parse(row.state),
    ...(row.code ? { account: { name: row.name, code: row.code, pinVersion: Number(row.pin_version), devices: Number(row.devices) }, pinSalt: row.pin_salt, pinHash: row.pin_hash } : {}) };
  return {
    async createRecord(recordId, keyHash, state) {
      await query(PRUNE);
      const rows = await query(
        'WITH r AS (INSERT INTO sync_records (id, state) SELECT $1, $2::jsonb WHERE (SELECT count(*) FROM sync_records) < $4 RETURNING id, revision) ' +
        'INSERT INTO sync_devices (key_hash, record_id) SELECT $3, id FROM r RETURNING (SELECT revision FROM r) AS revision',
        [recordId, JSON.stringify(state), keyHash, RECORD_LIMIT]);
      return rows[0] ? { revision: Number(rows[0].revision) } : null;
    },
    async recordFor(keyHash) {
      const rows = await query(RECORD + ' WHERE r.id = (SELECT record_id FROM sync_devices WHERE key_hash = $1)', [keyHash]);
      return record(rows[0]) || null;
    },
    async recordByCode(code) {
      const rows = await query(RECORD + ' WHERE r.id = (SELECT record_id FROM sync_codes WHERE code = $1)', [code]);
      return record(rows[0]) || null;
    },
    // 새 수첩: 이름이 비어 있을 때만 이름·기록·기기·코드를 한 번에 넣는다. 같은 이름을 동시에 만들면 한 요청만 줄을 얻는다.
    async register({ recordId, keyHash, state, code, name, nameKey, pinSalt, pinHash }) {
      await query(PRUNE);
      const rows = await query(
        `WITH n AS (INSERT INTO sync_names (name_key, name, record_id, main, pin_salt, pin_hash) SELECT $1, $2, $3, true, $4, $5 WHERE (SELECT count(*) FROM sync_records) < $9 ON CONFLICT DO NOTHING RETURNING record_id),
         r AS (INSERT INTO sync_records (id, state) SELECT record_id, $6::jsonb FROM n RETURNING id, revision),
         d AS (INSERT INTO sync_devices (key_hash, record_id) SELECT $7, id FROM r),
         c AS (INSERT INTO sync_codes (code, record_id, main) SELECT $8, id, true FROM r)
         SELECT revision FROM r`,
        [nameKey, name, recordId, pinSalt, pinHash, JSON.stringify(state), keyHash, code, RECORD_LIMIT]);
      return Boolean(rows[0]);
    },
    // 이미 연결된 수첩에 이름과 코드를 붙인다. 이름이 남의 것이거나 이 수첩에 벌써 이름이 있으면 아무것도 넣지 않는다.
    async claimName({ recordId, code, name, nameKey, pinSalt, pinHash }) {
      const rows = await query(
        `WITH n AS (INSERT INTO sync_names (name_key, name, record_id, main, pin_salt, pin_hash) VALUES ($1, $2, $3, true, $4, $5) ON CONFLICT DO NOTHING RETURNING record_id),
         c AS (INSERT INTO sync_codes (code, record_id, main) SELECT $6, record_id, true FROM n)
         SELECT record_id FROM n`,
        [nameKey, name, recordId, pinSalt, pinHash, code]);
      return Boolean(rows[0]);
    },
    async takenNames(nameKeys) {
      const rows = await query('SELECT name_key FROM sync_names WHERE name_key IN (SELECT jsonb_array_elements_text($1::jsonb))', [JSON.stringify(nameKeys)]);
      return rows.map(row => row.name_key);
    },
    // 비밀번호를 바꾸면 합친 옛 이름까지 모두 바뀌고 틀린 횟수도 0부터 센다.
    async setPin(recordId, pinSalt, pinHash) {
      await query('UPDATE sync_names SET pin_salt = $2, pin_hash = $3, wrong = 0, locked_until = NULL, pin_version = (SELECT max(pin_version) + 1 FROM sync_names WHERE record_id = $1) WHERE record_id = $1', [recordId, pinSalt, pinHash]);
    },
    // 비밀번호를 확인하기 전에 횟수부터 올린다. 한꺼번에 많이 보내도 잠기기 전 몇 번만 확인값을 받는다.
    async tryName(nameKey) {
      const steps = Object.entries(LOCK_MINUTES).map(([wrong, minutes]) => `WHEN ${wrong} THEN now() + interval '${minutes} minutes'`).join(' ');
      const rows = await query(
        `UPDATE sync_names SET wrong = wrong + 1, locked_until = CASE wrong + 1 ${steps} ELSE locked_until END
         WHERE name_key = $1 AND wrong < ${WRONG_LIMIT} AND (locked_until IS NULL OR locked_until <= now()) RETURNING record_id, pin_salt, pin_hash`, [nameKey]);
      if (rows[0]) return { recordId: rows[0].record_id, pinSalt: rows[0].pin_salt, pinHash: rows[0].pin_hash };
      return { refused: await this.nameLock(nameKey) };
    },
    async nameLock(nameKey) {
      const [row] = await query('SELECT wrong, greatest(0, ceil(extract(epoch FROM locked_until - now())))::int AS seconds FROM sync_names WHERE name_key = $1', [nameKey]);
      return row ? { closed: Number(row.wrong) >= WRONG_LIMIT, seconds: Number(row.seconds || 0) } : { missing: true };
    },
    async clearWrong(recordId) { await query('UPDATE sync_names SET wrong = 0, locked_until = NULL WHERE record_id = $1 AND wrong > 0', [recordId]); },
    // 이 주소의 오늘 횟수를 올리고, 그다음 서버 전체 횟수를 올린다. 어느 쪽이든 상한이면 false. 막힌 주소는 전체 횟수를 더 쓰지 못한다.
    async spendTry(source, limit, everyone, everyoneLimit) {
      const [row] = await query(
        `WITH old AS (DELETE FROM sync_tries WHERE day < current_date),
         mine AS (INSERT INTO sync_tries (source, day, count) VALUES ($1, current_date, 1) ON CONFLICT (source, day) DO UPDATE SET count = sync_tries.count + 1 WHERE sync_tries.count < $2 RETURNING count),
         everyone AS (INSERT INTO sync_tries (source, day, count) SELECT $3, current_date, 1 FROM mine ON CONFLICT (source, day) DO UPDATE SET count = sync_tries.count + 1 WHERE sync_tries.count < $4 RETURNING count)
         SELECT count(*) AS ok FROM everyone`, [source, limit, everyone, everyoneLimit]);
      return Number(row.ok) === 1;
    },
    async refundTry(source, everyone) { await query('UPDATE sync_tries SET count = count - 1 WHERE day = current_date AND count > 0 AND source IN ($1, $2)', [source, everyone]); },
    // 두 수첩 합치기: 기기·코드·이름을 남는 기록으로 옮기고 다른 기록을 지운다. 남는 쪽에 코드가 이미 있으면 옮긴 코드는 화면에 보이지 않는 코드가 된다. 그사이 어느 쪽이든 바뀌었으면 0으로 나누기 오류로 전부 되돌린다.
    async mergeRecords(kept, gone, state) {
      try {
        const [row] = await query(
          `WITH gone AS (DELETE FROM sync_records WHERE id = $2 AND revision = $4 RETURNING id),
           kept AS (UPDATE sync_records SET state = $5::jsonb, revision = $6, updated_at = now() WHERE id = $1 AND revision = $3 AND EXISTS (SELECT 1 FROM gone) RETURNING revision),
           d AS (UPDATE sync_devices SET record_id = $1 WHERE record_id = $2),
           c AS (UPDATE sync_codes SET record_id = $1, main = main AND NOT EXISTS (SELECT 1 FROM sync_codes WHERE record_id = $1) WHERE record_id = $2),
           n AS (UPDATE sync_names SET record_id = $1, main = main AND NOT EXISTS (SELECT 1 FROM sync_names WHERE record_id = $1) WHERE record_id = $2)
           SELECT (SELECT revision FROM kept) AS revision, 1 / (SELECT count(*) FROM kept) AS done`,
          [kept.recordId, gone.recordId, kept.revision, gone.revision, JSON.stringify(state), Math.max(kept.revision, gone.revision) + 1]);
        return Number(row.revision);
      } catch (error) {
        if (error.message === 'database 400') return null;
        throw error;
      }
    },
    async writeRecord(recordId, state, baseRevision) {
      const rows = await query('UPDATE sync_records SET state = $2::jsonb, revision = revision + 1, updated_at = now() WHERE id = $1 AND revision = $3 RETURNING revision', [recordId, JSON.stringify(state), baseRevision]);
      if (rows[0]) return { ok: true, revision: Number(rows[0].revision) };
      const current = record((await query('SELECT id, revision, state FROM sync_records WHERE id = $1', [recordId]))[0]);
      return current ? { ok: false, revision: current.revision, state: current.state } : { ok: false, gone: true };
    },
    async addDevice(recordId, keyHash) {
      // 기기 수가 차면 가장 오래전에 이은 기기를 뺀다. 빠진 기기는 가진 코드로 스스로 다시 잇는다(js/device-sync.js).
      const rows = await query('WITH old AS (DELETE FROM sync_devices WHERE key_hash IN (SELECT key_hash FROM sync_devices WHERE record_id = $2 ORDER BY created_at DESC, key_hash OFFSET $3 - 1)) INSERT INTO sync_devices (key_hash, record_id) SELECT $1, id FROM sync_records WHERE id = $2 RETURNING key_hash', [keyHash, recordId, DEVICE_LIMIT]);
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
  const records = new Map(), devices = new Map(), pairings = new Map(), codes = new Map(), names = new Map(), tries = new Map();
  const clone = value => JSON.parse(JSON.stringify(value));
  function prune() {
    for (const [id, row] of records) if (row.updatedAt < clock() - RETENTION_DAYS * 86400000) deleteRecord(id);
  }
  function deleteRecord(recordId) {
    records.delete(recordId);
    for (const [key, id] of devices) if (id === recordId) devices.delete(key);
    for (const table of [pairings, codes, names]) for (const [key, row] of table) if (row.recordId === recordId) table.delete(key);
  }
  function read(recordId) {
    const row = records.get(recordId);
    if (!row) return null;
    const mine = table => [...table].find(([, item]) => item.recordId === recordId && item.main);
    const code = mine(codes)?.[0], name = mine(names)?.[1];
    return { recordId, revision: row.revision, state: clone(row.state),
      ...(code ? { account: { name: name.name, code, pinVersion: name.pinVersion, devices: [...devices.values()].filter(id => id === recordId).length }, pinSalt: name.pinSalt, pinHash: name.pinHash } : {}) };
  }
  function nameRow({ recordId, code, name, nameKey, pinSalt, pinHash }) {
    if (names.has(nameKey) || [...names.values()].some(row => row.recordId === recordId)) return false;
    names.set(nameKey, { recordId, name, main: true, pinSalt, pinHash, pinVersion: 1, wrong: 0, lockedUntil: 0 });
    codes.set(code, { recordId, main: true });
    return true;
  }
  const namesOf = recordId => [...names.values()].filter(row => row.recordId === recordId);
  const today = () => new Date(clock()).toISOString().slice(0, 10);
  const spent = source => tries.get(source)?.day === today() ? tries.get(source).count : 0;
  return {
    records, devices, pairings, codes, names, tries,
    async createRecord(recordId, keyHash, state) {
      prune();
      if (records.size >= RECORD_LIMIT) return null;
      records.set(recordId, { state: clone(state), revision: 1, updatedAt: clock() });
      devices.set(keyHash, recordId);
      return { revision: 1 };
    },
    async recordFor(keyHash) {
      return read(devices.get(keyHash));
    },
    async recordByCode(code) { return read(codes.get(code)?.recordId); },
    async register({ recordId, keyHash, state, ...row }) {
      prune();
      if (records.size >= RECORD_LIMIT || !nameRow({ recordId, ...row })) return false;
      records.set(recordId, { state: clone(state), revision: 1, updatedAt: clock() });
      devices.set(keyHash, recordId);
      return true;
    },
    async claimName(row) { return nameRow(row); },
    async takenNames(nameKeys) { return nameKeys.filter(key => names.has(key)); },
    async setPin(recordId, pinSalt, pinHash) {
      const rows = namesOf(recordId), pinVersion = Math.max(...rows.map(row => row.pinVersion)) + 1;
      for (const row of rows) Object.assign(row, { pinSalt, pinHash, pinVersion, wrong: 0, lockedUntil: 0 });
    },
    async tryName(nameKey) {
      const row = names.get(nameKey);
      if (!row || row.wrong >= WRONG_LIMIT || row.lockedUntil > clock()) return { refused: await this.nameLock(nameKey) };
      row.wrong++;
      if (LOCK_MINUTES[row.wrong]) row.lockedUntil = clock() + LOCK_MINUTES[row.wrong] * 60000;
      return { recordId: row.recordId, pinSalt: row.pinSalt, pinHash: row.pinHash };
    },
    async nameLock(nameKey) {
      const row = names.get(nameKey);
      return row ? { closed: row.wrong >= WRONG_LIMIT, seconds: Math.max(0, Math.ceil((row.lockedUntil - clock()) / 1000)) } : { missing: true };
    },
    async clearWrong(recordId) { for (const row of namesOf(recordId)) Object.assign(row, { wrong: 0, lockedUntil: 0 }); },
    async spendTry(source, limit, everyone, everyoneLimit) {
      for (const [key, row] of tries) if (row.day !== today()) tries.delete(key);
      if (spent(source) >= limit) return false;
      tries.set(source, { day: today(), count: spent(source) + 1 });
      if (spent(everyone) >= everyoneLimit) return false;
      tries.set(everyone, { day: today(), count: spent(everyone) + 1 });
      return true;
    },
    async refundTry(source, everyone) { for (const key of [source, everyone]) if (spent(key)) tries.get(key).count--; },
    async mergeRecords(kept, gone, state) {
      const row = records.get(kept.recordId);
      if (row?.revision !== kept.revision || records.get(gone.recordId)?.revision !== gone.revision) return null;
      for (const [key, id] of devices) if (id === gone.recordId) devices.set(key, kept.recordId);
      const named = namesOf(kept.recordId).length > 0;
      for (const table of [codes, names]) for (const item of table.values()) if (item.recordId === gone.recordId) Object.assign(item, { recordId: kept.recordId, main: item.main && !named });
      deleteRecord(gone.recordId);
      Object.assign(row, { state: clone(state), revision: Math.max(kept.revision, gone.revision) + 1, updatedAt: clock() });
      return row.revision;
    },
    async writeRecord(recordId, state, baseRevision) {
      const row = records.get(recordId);
      if (!row) return { ok: false, gone: true };
      if (row.revision !== baseRevision) return { ok: false, revision: row.revision, state: clone(row.state) };
      row.state = clone(state); row.revision++; row.updatedAt = clock();
      return { ok: true, revision: row.revision };
    },
    async addDevice(recordId, keyHash) {
      if (!records.has(recordId)) return false;
      const mine = [...devices].filter(([, id]) => id === recordId);
      for (const [key] of mine.slice(0, Math.max(0, mine.length - DEVICE_LIMIT + 1))) devices.delete(key);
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
