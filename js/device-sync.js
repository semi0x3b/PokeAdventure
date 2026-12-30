// 모든 기기에서 같은 수첩(1.24.0, lat.md/shared-login-2026-12-30.md). 수첩마다 이름·비밀번호 확인값·코드·게임 기록을 /api/sync 에 두고 맞춘다.
// 기기 기록(js/storage.js)이 정본이다. 서버가 꺼져 있거나 오프라인이면 이 기기에 그대로 저장하고 다음 연결 때 합친다.
// 맞추기 실패는 아이 화면에 띄우지 않고 부모 설정의 「수첩 코드」 창에만 보인다. 맞추는 규칙: lat.md/device-sync-design-2026-11-29.md
(function (root) {
  'use strict';
  // 묶음 열쇠 칸은 수첩마다 따로다(1.13.0 여러 수첩). 칸 이름은 js/storage.js 가 지금 열린 수첩 것으로 알려 준다(첫 수첩은 옛 칸 그대로).
  const linkKey = () => root.GameStorage.linkKey;
  const PUSH_DELAY = 2 * 1000;
  const PULL_EVERY = 30 * 1000;
  const REQUEST_LIMIT = 10 * 1000;
  // 서버는 12개월 안 쓴 수첩을 지운다. 마지막으로 맞춘 지 이만큼 지난 뒤 사라졌으면 누가 지운 것이 아니라 오래돼 지워진 것이다.
  const FORGOTTEN_AFTER = 300 * 24 * 3600 * 1000;
  const S = () => root.GameStorage;
  let status = { state: 'idle', message: '', at: 0 };
  let lastSynced = '';
  let pushTimer = null;
  let queue = Promise.resolve();
  let wasUser = false;

  // 수첩 칸 하나의 연결: 열쇠·기록 번호와, 서버에 등록된 이름·코드·연결된 기기 수(devices).
  // pinVersion 은 서버 비밀번호의 번호, pin 은 이 기기 확인값이 맞는 번호다. 다르면 다른 기기에서 비밀번호를 바꾼 것이다.
  // shown: 「내 수첩 코드」를 보여 줬다. at: 마지막으로 맞춘 때. gone: 서버에서 지운 수첩이라 저절로 다시 올리지 않는다.
  function readSaved(at = linkKey()) {
    try { return JSON.parse(localStorage.getItem(at) || 'null') || null; } catch { return null; }
  }
  function readLink(at = linkKey()) {
    const link = readSaved(at);
    return link && /^[A-Za-z0-9_-]{43}$/.test(link.key) && Number.isSafeInteger(link.revision) && link.revision >= 1 ? link : null;
  }
  function writeLink(link, at = linkKey()) {
    if (link) localStorage.setItem(at, JSON.stringify(link));
    else localStorage.removeItem(at);
  }
  // 서버 답에 실린 이름·코드·비밀번호 번호를 연결에 옮긴다.
  function withAccount(link, data) {
    const next = { ...link, revision: data.revision ?? link.revision, at: Date.now() };
    if (!data.account) return next;
    return { ...next, ...data.account, pin: link.pin ?? data.account.pinVersion };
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
  async function call(method, body, key, keepalive = false, signal) {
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
    const response = await root.fetch('/api/sync', { method, headers, body: payload, credentials: 'omit', cache: 'no-store', keepalive, signal });
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    return { status: response.status, data };
  }
  // 응답 상태별 처리. 다시 시도해도 되는 실패는 연결을 그대로 둔다. 서버가 이 기기를 모르면 가진 코드로 다시 잇고, 이었으면 true.
  async function failed(result) {
    if (result.status === 410) { setStatus('off', '지금은 서버 맞추기를 쓰지 않아요. 기록은 이 기기에 저장돼요.'); return false; }
    if (result.status === 401) return reconnect();
    setStatus('error', result.data?.error || '서버에 맞추지 못했어요. 이 기기에는 그대로 저장돼요.');
    return false;
  }
  async function reconnect() {
    const at = linkKey(), link = readLink();
    if (!link) return false;
    const joined = link.code && await call('POST', { action: 'join', code: link.code });
    if (!S()?.user || linkKey() !== at || readLink()?.key !== link.key) return false;
    lastSynced = '';
    if (joined?.status === 201) { writeLink(withAccount({ ...link, key: joined.data.key }, joined.data)); S().applyRemote(joined.data.state); return true; }
    if (joined && joined.status !== 404) { setStatus('error', '서버에 맞추지 못했어요. 이 기기에는 그대로 저장돼요.'); return false; }
    const forgotten = link.code && Date.now() - (link.at || 0) > FORGOTTEN_AFTER;
    writeLink(link.code && !forgotten ? { gone: true, shown: true } : null);
    setStatus('unlinked', '서버에서 지운 수첩이에요. 이 기기에만 있어요.');
    return false;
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
        writeLink(withAccount(link, result.data)); lastSynced = stable(synced); setStatus('synced'); return true;
      }
      if (result.status !== 409) { if (await failed(result)) continue; return false; }
      S().applyRemote(result.data.state);
      writeLink(withAccount(link, result.data));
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
    if (result.status !== 200) { if (await failed(result)) await push(); return; }
    if (result.data.revision !== link.revision) S().applyRemote(result.data.state);
    writeLink(withAccount(link, result.data));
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
  const OFFLINE = '인터넷에 연결한 뒤 다시 해 주세요.';
  async function request(method, body, key) {
    let result;
    try { result = await call(method, body, key, false, root.AbortSignal?.timeout?.(REQUEST_LIMIT)); }
    catch { throw Object.assign(new Error(OFFLINE), { offline: true }); }
    if (result.status === 410) { setStatus('off'); throw Object.assign(new Error('지금은 서버 맞추기를 쓸 수 없어요.'), { offline: true }); }
    return result;
  }
  // 정해진 답이 아니면 서버가 적은 까닭을 그대로 던진다. 화면은 taken·next·missing·locked·different 로 다음에 할 일을 정한다.
  function expect(result, status, message) {
    if (result.status === status) return result.data;
    throw Object.assign(new Error(result.data?.error || message), result.data);
  }
  const post = body => request('POST', body);

  // ---------- 수첩을 열기 전(로그인 창). 받은 답(ticket: 열쇠·기록·이름·코드)은 놀이 한도를 고른 뒤 attach 로 붙인다. ----------
  // 새 수첩의 이름을 서버에 먼저 잡아 둔다. 인터넷이 없거나 서버가 못 받으면 null 이고, 이 기기에만 만든 뒤 다음에 비밀번호로 열 때 올린다.
  async function reserve(name, pin) {
    const proof = await S().pinProof(pin);
    let result;
    try { result = await post({ action: 'register', name, proof, state: S().blankState() }); }
    catch { return null; }
    if (result.status === 201) return result.data;
    if (result.status === 409) return { taken: true, next: result.data.next };
    return null;
  }
  async function login(name, pin) {
    return expect(await post({ action: 'login', name, proof: await S().pinProof(pin) }), 200, '수첩을 열지 못했어요.');
  }
  async function look(code) { return expect(await post({ action: 'look', code }), 200, '수첩을 찾지 못했어요.'); }
  async function join(code, pin, change = false) {
    return expect(await post({ action: 'join', code, proof: await S().pinProof(pin), change }), 201, '수첩을 열지 못했어요.');
  }
  // 열지 않기로 한 수첩: 받은 열쇠를 서버에서 지운다. 실패해도 쓰지 않는 열쇠 하나가 남을 뿐이다.
  function drop(ticket, scope = 'device') { void request('DELETE', { scope }, ticket.key).catch(() => {}); }
  // 이 기기에 같은 코드의 수첩이 벌써 있으면 그 칸 id 와 이름.
  function notebookOf(code) { return S().notebooks.find(item => item.name && readLink(S().linkKeyOf(item.id))?.code === code) || null; }
  // 막 연 수첩에 서버 답을 붙인다. 서버에 있던 수첩이면 그 기록을 받아 합친다.
  function attach(ticket) {
    needUser();
    S().adoptDevice();
    if (ticket.state) S().applyRemote(ticket.state, true);
    writeLink(withAccount({ key: ticket.key, shown: Boolean(ticket.state) }, ticket));
    lastSynced = '';
    flush();
  }

  // ---------- 비밀번호 ----------
  // js/storage.js verified 가 묻는다. 이 기기에서 맞았고 바뀐 것도 모르면 묻지 않는다. 답: 서버 것과 같음(true)·다름(false)·알 수 없음(null).
  async function checkPin(id, pin, matches) {
    const at = S().linkKeyOf(id), link = readLink(at);
    if (!link?.code || (matches && link.pin === link.pinVersion)) return null;
    let result;
    try { result = await request('POST', { action: 'claim', name: link.name, proof: await S().pinProof(pin) }, link.key); }
    catch { return null; }
    if (result.status !== 200 || !result.data.account) return null;
    const latest = readLink(at);
    if (result.data.same && latest?.key === link.key) writeLink({ ...latest, ...result.data.account, pin: result.data.account.pinVersion }, at);
    return result.data.same;
  }
  function changePin(pin) {
    return once('pin', async () => {
      needUser();
      const at = linkKey(), link = readLink();
      if (!link?.code) throw new Error('먼저 수첩 코드를 만들어 주세요.');
      const data = expect(await request('POST', { action: 'claim', name: link.name, proof: await S().pinProof(pin), change: true }, link.key), 200, '비밀번호를 바꾸지 못했어요.');
      sameNotebook(at);
      await S().setPin(pin);
      writeLink({ ...readLink(), ...data.account, pin: data.account.pinVersion });
    });
  }

  // ---------- 이 기기에 있던 수첩을 서버에 등록하기(비밀번호를 넣어 열 때) ----------
  // 같은 이름·같은 비밀번호의 수첩이 서버에 이미 있으면 { twin } 을 돌려주고 화면이 합칠지 묻는다. 비밀번호가 다르면 남의 수첩이라 번호를 붙여 등록한다.
  async function register(name, proof, lookForTwin) {
    const at = linkKey();
    for (let attempt = 0; attempt < 5; attempt++) {
      const link = readLink();
      let state = null, result;
      if (link) result = await request('POST', { action: 'claim', name, proof }, link.key);
      else {
        S().adoptDevice();
        state = S().syncState();
        result = await post({ action: 'register', name, proof, state });
      }
      sameNotebook(at);
      if (result.status === 401 && await failed(result)) continue;
      if (result.status === 200 || result.status === 201) {
        writeLink(withAccount(link ? readLink() || link : { key: result.data.key }, result.data));
        if (state) { lastSynced = stable(state); setStatus('synced'); }
        await push();
        return {};
      }
      if (!result.data?.taken || !result.data.next) expect(result, 200, '수첩 코드를 만들지 못했어요.');
      if (lookForTwin) {
        const twin = await post({ action: 'login', name, proof });
        sameNotebook(at);
        if (twin.status === 200) {
          const { state: other, key, account } = twin.data;
          // 등록 답을 못 받고 끊겼던 이 수첩의 사본(이 기기 칸이 들어 있음)이거나 아직 빈 수첩이면 묻지 않고 잇는다.
          const own = Object.hasOwn(other.wordsByDevice || {}, S().adoptDevice());
          if (!own && other.caught.length) return { twin: { ...twin.data, proof, next: result.data.next } };
          if (link) { await mergeWith(account.code); drop({ key }); }
          else { writeLink(withAccount({ key }, twin.data)); lastSynced = ''; await push(); }
          return {};
        }
        lookForTwin = false;
      }
      name = result.data.next;
    }
    throw new Error('수첩 코드를 만들지 못했어요. 잠시 뒤 다시 해 주세요.');
  }
  function enroll(pin) {
    return once('enroll', async () => {
      needUser();
      if (readSaved()?.gone) writeLink(null);
      return register(S().user.name, await S().pinProof(pin), true);
    });
  }
  // 같은 이름·비밀번호인 두 수첩을 합치거나(join) 따로 두고 번호 붙은 이름으로 등록한다.
  function settleTwin(twin, together) {
    return once('twin', async () => {
      needUser();
      const at = linkKey(), link = readLink();
      if (!together) { drop(twin); return register(twin.next, twin.proof, false); }
      if (link) { await mergeWith(twin.account.code); drop(twin); return {}; }
      S().adoptDevice();
      S().applyRemote(twin.state, true);
      sameNotebook(at);
      writeLink(withAccount({ key: twin.key }, twin));
      lastSynced = '';
      await push();
      return {};
    });
  }
  async function mergeWith(code) {
    const at = linkKey();
    if (!await push()) throw new Error(OFFLINE);
    const link = readLink();
    const data = expect(await request('POST', { action: 'merge', code }, link.key), 200, '두 수첩을 합치지 못했어요.');
    sameNotebook(at);
    S().applyRemote(data.state);
    writeLink(withAccount(readLink() || link, data));
    lastSynced = stable(S().validState(data.state));
    setStatus('synced');
  }
  const merge = code => once('merge', () => { needUser(); return mergeWith(code); });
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
        if (result.status !== 200 && result.status !== 409) { if (await failed(result)) continue; break; }
        S().applyRemote(result.data.state);
        writeLink(withAccount(link, result.data));
        if (result.status === 200) { lastSynced = stable(S().validState(result.data.state)); setStatus('synced'); return; }
      }
      throw new Error('기록을 지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    });
  }
  // 수첩 지우기에서: 이 기기만 빼기(서버 기록과 다른 기기는 그대로) / 서버에서도 지우기(이름·코드·기록 모두, 다른 기기의 기기 기록은 남음).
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
          if (result.status !== 200 && result.status !== 409) { await failed(result); return 'offline'; }
          S().applyRemote(result.data.state);
          writeLink(withAccount(link, result.data));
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
  // 기기가 하나뿐인 수첩은 물을 것이 없다. 화면으로 돌아오거나 올릴 때 받은 기기 수가 늘었으면 그때부터 묻는다.
  root.setInterval?.(() => { if (!root.document?.hidden && S()?.user && (readLink()?.devices ?? 2) > 1) void syncNow(); }, PULL_EVERY);

  root.DeviceSync = {
    reserve, login, look, join, drop, notebookOf, attach, checkPin, changePin, enroll, settleTwin, merge,
    resetServer, syncNow, flush, shopAvailable, purchase,
    // 로그아웃 직전: 올릴 것이 있으면 한 번 올려 보고, 오래 걸리면 기다리지 않는다(다음에 열 때 올린다).
    async settle(limit) {
      if (!readLink() || !S()?.user || stable(S().state) === lastSynced) return;
      await Promise.race([guarded(() => push(true)), new Promise(resolve => setTimeout(resolve, limit))]);
    },
    codeShown() { const link = readLink(); if (link) writeLink({ ...link, shown: true }); },
    unlinkDevice: () => unlink('device'),
    eraseServer: () => unlink('all'),
    get linked() { return Boolean(readLink()); },
    // 서버에 등록된 이름·코드·기기 수. 아직 없으면 null.
    get account() { const link = readLink(); return link?.code ? { name: link.name, code: link.code, devices: link.devices, shown: Boolean(link.shown) } : null; },
    // 비밀번호로 열 때 등록할 수첩인지. 서버에서 지운 수첩은 부모가 설정에서 다시 만들 때만 올린다.
    get needsAccount() { return Boolean(S()?.user) && !readSaved()?.gone && !readLink()?.code; },
    get status() { return { ...status }; }
  };
})(window);
