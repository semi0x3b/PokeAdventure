// 다른 기기와 같이 하기(아이폰·아이패드 같은 기록). 부모가 설정에서 묶은 기기만 /api/sync 와 기록을 주고받는다.
// 기기 기록(js/storage.js)이 정본이다. 서버가 꺼져 있거나 오프라인이면 이 기기에 그대로 저장하고 다음 연결 때 합친다.
// 실패는 아이 화면에 띄우지 않고 부모 설정의 「다른 기기와 같이 하기」 창에만 보인다. 설계: lat.md/device-sync-design-2026-11-29.md
(function (root) {
  'use strict';
  // 묶음 열쇠 칸은 수첩마다 따로다(1.13.0 여러 수첩). 칸 이름은 js/storage.js 가 지금 열린 수첩 것으로 알려 준다(첫 수첩은 옛 칸 그대로).
  const linkKey = () => root.GameStorage.linkKey;
  const PUSH_DELAY = 20 * 1000;
  const PULL_EVERY = 30 * 1000;
  const S = () => root.GameStorage;
  let status = { state: 'idle', message: '', at: 0 };
  let lastSynced = '';
  let pushTimer = null;
  let queue = Promise.resolve();
  let wasUser = false;

  function readLink() {
    try {
      const link = JSON.parse(localStorage.getItem(linkKey()) || 'null');
      return link && /^[A-Za-z0-9_-]{43}$/.test(link.key) && Number.isSafeInteger(link.revision) && link.revision >= 1 ? link : null;
    } catch { return null; }
  }
  function writeLink(link) {
    if (link) localStorage.setItem(linkKey(), JSON.stringify({ key: link.key, revision: link.revision }));
    else localStorage.removeItem(linkKey());
  }
  // 서버(jsonb)가 객체 키 순서를 바꾸므로 비교는 키를 정렬해 한다.
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }
  function setStatus(state, message = '') {
    status = { state, message, at: state === 'synced' ? Date.now() : status.at };
    root.dispatchEvent(new CustomEvent('syncchange'));
  }
  // 한 창 안의 맞추기 요청은 한 줄로 세운다(두 번 누르기·자동 맞추기가 겹쳐도 차례로).
  function run(job) {
    const next = queue.catch(() => {}).then(job);
    queue = next;
    return next;
  }
  async function call(method, body, key, keepalive = false) {
    const headers = { 'X-Save-Format': 'math-step' };
    if (body) headers['Content-Type'] = 'application/json';
    if (key) headers.Authorization = 'Bearer ' + key;
    let payload = body ? JSON.stringify(body) : undefined;
    if (payload?.length > 40000 && root.CompressionStream) {
      const gzip = new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(gzip).arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const packed = JSON.stringify({ packed: btoa(binary) });
      if (packed.length < payload.length) payload = packed;
    }
    const response = await root.fetch('/api/sync', { method, headers, body: payload, credentials: 'omit', cache: 'no-store', keepalive });
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    return { status: response.status, data };
  }
  // 응답 상태별 처리. 다시 시도해도 되는 실패는 연결을 그대로 두고, 서버가 이 기기를 모르면 연결을 지운다.
  function failed(result) {
    if (result.status === 410) { setStatus('off', '지금은 서버 맞추기를 쓰지 않아요. 기록은 이 기기에 저장돼요.'); return; }
    if (result.status === 401) { writeLink(null); lastSynced = ''; setStatus('unlinked', '다른 기기와의 연결이 끊겼어요. 필요하면 다시 연결해 주세요.'); return; }
    setStatus('error', result.data?.error || '서버에 맞추지 못했어요. 이 기기에는 그대로 저장돼요.');
  }
  function offline() { setStatus('offline', '인터넷에 연결되면 다른 기기와 맞춰요. 이 기기에는 그대로 저장돼요.'); }

  // 요청을 기다리는 동안 다른 창이 이미 맞췄거나 연결이 바뀌면 뒤늦은 응답으로 되돌리지 않는다.
  function currentResponse(link, result) {
    const current = readLink();
    if (!S()?.user || current?.key !== link.key) return false;
    return (result.data.revision ?? link.revision) >= current.revision;
  }

  // 서버에 올린다. 그사이 다른 기기가 올렸으면(409) 받아서 합친 뒤 다시 올린다.
  async function push(keepalive = false) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const link = readLink();
      if (!link || !S()?.user) return false;
      const local = S().syncState();
      if (stable(local) === lastSynced) return true;
      const result = await call('PUT', { baseRevision: link.revision, state: local }, link.key, keepalive);
      if (!currentResponse(link, result)) return false;
      if (result.status === 200) {
        const synced = result.data.state ?? (result.data.playLimit ? { ...local, playLimit: result.data.playLimit } : local);
        if (stable(synced) !== stable(local)) S().applyRemote(synced);
        writeLink({ ...link, revision: result.data.revision }); lastSynced = stable(synced); setStatus('synced'); return true;
      }
      if (result.status !== 409) { failed(result); return false; }
      S().applyRemote(result.data.state);
      writeLink({ ...link, revision: result.data.revision });
    }
    setStatus('error', '다른 기기와 동시에 바뀌고 있어요. 잠시 뒤 다시 맞춰요.');
    return false;
  }
  // 서버 것을 받아 합친다. 이 기기에만 있는 기록이 남으면 바로 올린다.
  async function pull() {
    const link = readLink();
    if (!link || !S()?.user) return;
    const result = await call('GET', null, link.key);
    if (!currentResponse(link, result)) return;
    if (result.status !== 200) return failed(result);
    if (result.data.revision !== link.revision) {
      S().applyRemote(result.data.state);
      writeLink({ ...link, revision: result.data.revision });
    }
    lastSynced = stable(S().validState(result.data.state));
    if (stable(S().syncState()) !== lastSynced) await push();
    else setStatus('synced');
  }
  function guarded(job) {
    return run(async () => {
      try { await job(); }
      catch (error) {
        if (error?.name === 'TypeError') offline();
        else setStatus('error', error.message || '서버에 맞추지 못했어요.');
      }
    });
  }
  const syncNow = () => guarded(pull);
  function schedulePush() {
    if (pushTimer || !readLink() || !S()?.user) return;
    pushTimer = setTimeout(() => { pushTimer = null; void guarded(() => push()); }, PUSH_DELAY);
  }
  function flush(keepalive = false) {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (readLink() && S()?.user) void guarded(() => push(keepalive));
  }

  // 부모 설정에서 쓰는 동작. 성공·실패를 문구로 돌려주고, 같은 동작을 두 번 눌러도 한 번만 한다.
  const busy = new Map();
  function once(name, job) {
    if (!busy.has(name)) busy.set(name, run(job).finally(() => busy.delete(name)));
    return busy.get(name);
  }
  function needUser() { if (!S()?.user) throw new Error('부모님이 수첩을 열어 주세요.'); }
  // 서버 답을 기다리는 사이 수첩이 바뀌었으면(로그아웃 뒤 다른 수첩) 받은 열쇠·기록을 그 수첩에 쓰지 않는다.
  function sameNotebook(at) { if (!S()?.user || linkKey() !== at) throw new Error('수첩이 바뀌었어요. 다시 해 주세요.'); }
  async function request(method, body, key) {
    let result;
    try { result = await call(method, body, key); }
    catch { throw new Error('인터넷에 연결한 뒤 다시 해 주세요.'); }
    if (result.status === 410) { setStatus('off'); throw new Error('지금은 서버 맞추기를 쓸 수 없어요.'); }
    return result;
  }
  // 처음 쓰던 기기: (아직 안 묶였으면) 이 기기 기록을 올리고, 새 기기가 넣을 10분짜리 코드를 받는다.
  function createCode() {
    return once('code', async () => {
      needUser();
      const at = linkKey();
      let link = readLink();
      if (!link) {
        S().adoptDevice();
        const state = S().syncState();
        const created = await request('POST', { action: 'create', state });
        if (created.status !== 201) throw new Error(created.data?.error || '연결을 만들지 못했어요.');
        sameNotebook(at);
        link = { key: created.data.key, revision: created.data.revision };
        writeLink(link); lastSynced = stable(state); setStatus('synced');
      } else await push();
      sameNotebook(at);
      const paired = await request('POST', { action: 'pair' }, readLink()?.key);
      if (paired.status === 401) { failed(paired); throw new Error('연결이 끊겨 있었어요. 다시 눌러 주세요.'); }
      if (paired.status !== 201) throw new Error(paired.data?.error || '코드를 만들지 못했어요.');
      return { code: paired.data.code, expiresAt: paired.data.expiresAt };
    });
  }
  // 새 기기: 코드를 넣으면 서버 기록과 이 기기 기록을 합친다(어느 쪽 포켓몬도 남는다).
  function join(code) {
    return once('join', async () => {
      needUser();
      const at = linkKey();
      if (readLink()) throw new Error('이 기기는 이미 다른 기기와 같이 하고 있어요.');
      const joined = await request('POST', { action: 'join', code });
      if (joined.status !== 201) throw new Error(joined.data?.error || '연결하지 못했어요.');
      sameNotebook(at);
      S().adoptDevice();
      S().applyRemote(joined.data.state, true);
      writeLink({ key: joined.data.key, revision: joined.data.revision });
      lastSynced = stable(S().validState(joined.data.state));
      await push();
      if (status.state !== 'error') setStatus('synced');
    });
  }
  // 처음부터 다시: 서버가 새 기록을 받은 뒤에야 이 기기도 새로 시작한다. 연결이 없으면 아무것도 지우지 않는다.
  function resetServer(state) {
    return once('reset', async () => {
      const at = linkKey();
      for (let attempt = 0; attempt < 4; attempt++) {
        sameNotebook(at);
        const link = readLink();
        if (!link) break;
        const result = await request('POST', { action: 'reset', baseRevision: link.revision, state }, link.key);
        sameNotebook(at);
        if (!currentResponse(link, result)) continue;
        if (result.status !== 200 && result.status !== 409) { failed(result); break; }
        S().applyRemote(result.data.state);
        writeLink({ ...link, revision: result.data.revision });
        if (result.status === 200) { lastSynced = stable(S().validState(result.data.state)); setStatus('synced'); return; }
      }
      throw new Error('기록을 지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    });
  }
  // 이 기기만 빼기(서버 기록과 다른 기기는 그대로) / 서버 기록 지우기(모든 기기 연결이 끊김, 기기 기록은 남음).
  function unlink(scope) {
    return once('unlink', async () => {
      const link = readLink();
      if (!link) return;
      const result = await request('DELETE', { scope }, link.key);
      if (result.status !== 200 && result.status !== 401) throw new Error(result.data?.error || '연결을 끊지 못했어요.');
      if (readLink()?.key !== link.key) return;
      writeLink(null); lastSynced = ''; setStatus('idle');
    });
  }

  function shopAvailable() {
    return !readLink() || (root.navigator?.onLine !== false && !['off', 'offline'].includes(status.state));
  }
  function purchase(kind, id, step) {
    return once('purchase', async () => {
      needUser();
      const resetAt = S().state.resetAt;
      const requestId = Array.from(root.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
      const order = { kind, id, step, requestId };
      const linked = readLink();
      if (!linked) {
        const buy = () => {
          if (readLink() || S().state.resetAt !== resetAt) return 'locked';
          return S().buyFurniture(order);
        };
        return root.navigator?.locks ? root.navigator.locks.request(linkKey() + ':purchase', buy) : buy();
      }
      if (!shopAvailable()) return 'offline';
      try {
        if (!await push()) return 'offline';
        for (let attempt = 0; attempt < 4; attempt++) {
          const link = readLink();
          if (!S()?.user || link?.key !== linked.key || S().state.resetAt !== resetAt) return 'locked';
          const result = await call('POST', { action: 'purchase', ...order, resetAt, baseRevision: link.revision }, link.key);
          if (!currentResponse(link, result)) continue;
          if (result.status !== 200 && result.status !== 409) { failed(result); return 'offline'; }
          S().applyRemote(result.data.state);
          writeLink({ ...link, revision: result.data.revision });
          lastSynced = stable(S().validState(result.data.state));
          if (S().state.resetAt !== resetAt) return 'locked';
          if (result.status === 200) { setStatus('synced'); return result.data.purchase; }
          if (!await push()) return 'offline';
        }
      } catch (error) {
        if (error?.name !== 'TypeError') throw error;
        offline();
      }
      return 'offline';
    });
  }

  root.addEventListener('savechange', () => {
    const user = Boolean(S()?.user);
    // 수첩을 닫으면 맞추기 상태를 비운다. 다음에 여는 수첩이 다른 수첩이어도 앞 수첩의 비교 기준·예약·안내 문구가 넘어가지 않는다.
    if (!user && wasUser) {
      lastSynced = '';
      if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
      status = { state: 'idle', message: '', at: 0 };
    }
    if (user && !wasUser) void syncNow();
    wasUser = user;
    if (user && readLink() && S().syncState && stable(S().state) !== lastSynced) schedulePush();
  });
  root.addEventListener('online', () => void syncNow());
  root.addEventListener('offline', () => { if (readLink()) offline(); });
  root.addEventListener('pagehide', () => flush(true));
  root.document?.addEventListener('visibilitychange', () => { if (root.document.hidden) flush(true); else void syncNow(); });
  root.setInterval?.(() => { if (!root.document?.hidden && readLink() && S()?.user) void syncNow(); }, PULL_EVERY);

  root.DeviceSync = {
    createCode, join, resetServer, syncNow, flush, shopAvailable, purchase,
    unlinkDevice: () => unlink('device'),
    eraseServer: () => unlink('all'),
    get linked() { return Boolean(readLink()); },
    get status() { return { ...status }; }
  };
})(window);
