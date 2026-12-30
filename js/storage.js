// 개인 기기 수첩. 게임 기록과 부모 잠금은 수첩마다 localStorage 한 레코드에 남기고 이 기록이 정본이다.
// 여러 수첩(1.13.0, lat.md/multi-notebook-1.13.0-2026-12-13.md): 첫 수첩은 옛 칸(KEY) 그대로 두고 옮기지 않는다 — 이전 버전으로
// 되돌려도 첫 수첩이 그대로 열린다. 둘째부터는 `KEY:<칸 id>` 에 둔다. 색인 칸 없이 키를 훑어 목록을 만든다.
// 게임 기록은 js/device-sync.js 가 서버를 거쳐 다른 기기 기록과 합친다. 이 기기의 비밀번호 확인값은 서버로 보내지 않는다.
// 서버 인증이 아니므로 개발자 도구·기기 소유자를 막는 보안 경계로 쓰지 않는다.
(function (root) {
  'use strict';
  const KEY = 'poke-adventure:device-save:v1';
  const LEGACY = 'pokemon-journey-v1:';
  const VERSION = 1;
  const ITERATIONS = 600000;
  const MAX_BACKUP = 256 * 1024;
  // 틀린 이름·비밀번호는 잠그지 않는다(2026-12-03 사용자 「15분 잠금 없애, 다른 계정인데 같이 잠김」). 틀린 답만 1초 늦게 돌려줘
  // 화면에서 비밀번호를 빠르게 맞혀 보지 못하게 한다. 기기에 아무것도 세지 않으므로 다음 시도·다른 이름에는 남지 않는다.
  // ponytail: 기기 안 확인이라 개발자 도구는 막지 못한다(이 파일 머리말). 서버 인증을 붙이면 그쪽에서 계정별로 늦춘다.
  const WRONG_PIN_DELAY_MS = 1000;
  // 낱말 수와 놀이 시간을 기기별로 세는 이 기기의 id. 처음 묶거나 놀이 시간을 정할 때 만든다.
  const DEVICE_KEY = 'poke-adventure:device-id:v1';
  // 기기 묶음 열쇠 칸(js/device-sync.js 가 읽고 쓴다). 수첩마다 따로 묶으므로 칸 이름을 여기서 정하고 수첩을 지울 때 같이 지운다.
  const LINK_KEY = 'poke-adventure:sync-link:v1';
  // 서버에서 비밀번호를 확인할 때 보내는 값의 소금값. 한 수첩에 이름이 여럿일 수 있어(합친 수첩) 이름과 상관없이 하나를 쓴다.
  // 서버가 수첩마다 다른 소금값과 서버만 아는 비밀값으로 한 번 더 바꿔 보관한다(api/sync.mjs pinRow).
  const PROOF_SALT = '706f6b652d616476656e747572652d31';
  // 칸 id: 만든 시각(36진수 9자) + 무작위 7자. 정렬하면 만든 순서이고 첫 수첩('')이 맨 앞이다.
  const SLOT_ID = /^[a-z0-9]{16}$/;
  const MAX_NOTEBOOKS = 4;
  const PROGRESS_KEYS = ['caught', 'stamps', 'companion', 'companions', 'yard', 'yards', 'yardsOpen', 'yardKeySpent', 'seen', 'stampRewards', 'wordsWritten', 'wordRewards', 'wordsByDevice', 'moods', 'settings', 'updatedAt', 'preferencesUpdatedAt', 'resetAt', 'furniture'];
  const OPTIONAL_PROGRESS_KEYS = ['yards', 'yardsOpen', 'yardKeySpent', 'moods', 'wordsByDevice', 'furniture'];
  const STATE_KEYS = [...PROGRESS_KEYS, 'playLimit'];
  const DEVICE_ID = /^[a-z0-9]{8,32}$/;
  // 과목별 나이(mathAge·koreanAge·englishAge·creativeAge, 1.9.0)는 옛 값(mathMax·koreanLevel·englishLevel·difficulty)과 함께 둔다(js/core.js subjectLearning).
  // 수학 단계(mathStep 1~7)는 1.18.2 부터 받아서 지키기만 한다(lat.md/math-step-save-2026-12-21.md). 이 칸을 모르는 앱은 기록을 통째로 거절한다.
  const SETTINGS_KEYS = ['sound', 'area', 'difficulty', 'readAloud', 'music', 'voiceGuide', 'trainerLook', 'mathMax', 'koreanLevel', 'englishLevel', 'mathAge', 'koreanAge', 'englishAge', 'creativeAge', 'mathStep'];
  const { YARD_KEY_COSTS, NEW_YARD_KEY_COSTS, GENERATION_YARDS, FURNITURE } = root.GameRules;
  const YARD_KEY_THEMES = Object.keys(YARD_KEY_COSTS);
  const YARD_THEMES = ['snow', ...YARD_KEY_THEMES];
  const ORDER_ID = /^[a-f0-9]{32}$/;
  const SEEN = ['toured', 'stamps', 'wordbook', 'yard', 'settings'];
  // 잠금 해제 유지(lat.md/password-once-a-day-2026-12-20.md): 비밀번호로 연 날(한국 시간)에는 얼마나 쉬었다 와도 이어서 연다.
  // 날짜가 바뀌면 마지막으로 쓴 시각(조작·화면 내림)에서 1시간이 지났을 때 잠근다(자정을 넘겨 노는 중에 끊지 않게).
  // iOS 가 내려 둔 탭을 다시 불러와도 이어지게 이 기기에 「누구·잠금 세대·마지막 시각·만료 시각·비밀번호로 연 날짜」만 둔다.
  // 비밀번호·해시는 넣지 않는다. 값이 없거나 깨졌거나 시계가 마지막 시각보다 뒤로 가면 잠근다. 로그아웃(lockVersion+1)은 이 값을 무효로 한다.
  const IDLE_LOCK_MS = 60 * 60 * 1000;
  const UNLOCK_KEY = 'poke-adventure:unlocked:v1';
  // ponytail: 조작마다 쓰지 않고 30초에 한 번. 그 사이에 앱이 죽으면 최대 30초 일찍 잠긴다(보수적인 쪽).
  const UNLOCK_WRITE_MS = 30 * 1000;
  let user = null;
  let state = emptyState();
  let record = null;
  // 지금 열려 있는(또는 마지막으로 열었던) 수첩의 칸 id. 첫 수첩은 ''.
  let slot = '';
  let pending = false;
  let sessionLockVersion = 0;
  let accountEpoch = 0;
  let authQueue = Promise.resolve();
  let damaged = false;
  let status = '부모님이 수첩 잠금을 열어 주세요';
  let lastActive = 0;
  // 비밀번호로 연 날. 1.18.0 까지의 앱이 남긴 값을 이어 열었으면 null 이고 1시간 기준만 쓴다.
  let openedDay = null;
  let unlockWrittenAt = -Infinity;

  function emptyState() {
    return { caught: [], stamps: [], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings: { sound: true, area: 'mixed', difficulty: 1 }, updatedAt: 0, preferencesUpdatedAt: 0, resetAt: 0 };
  }
  function dayOf(at) { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(at)); }
  function today() { return dayOf(Date.now()); }
  // detail.remote: 다른 기기·다른 창이 이미 한 일을 받아 합친 것(js/game.js 가 열쇠 축하 카드를 다시 띄우지 않는다).
  const REMOTE = { remote: true };
  function emit(detail) { root.dispatchEvent(new CustomEvent('savechange', { detail })); }
  function setStatus(message, detail) { status = message; emit(detail); }
  function resetEvent(name) { root.dispatchEvent(new CustomEvent('progressreset', { detail: { name } })); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function check(condition, message) { if (!condition) throw new Error(message); }
  function limitedKeys(value, keys) { check(object(value) && Object.keys(value).every(key => keys.includes(key)), '백업에 알 수 없는 필드가 있어요.'); }
  function safeTree(value, depth = 0) {
    if (!value || typeof value !== 'object') return;
    check(depth <= 24, '백업 기록의 구조가 너무 복잡해요.');
    for (const key of Object.keys(value)) {
      check(!['__proto__', 'prototype', 'constructor'].includes(key), '백업 필드가 올바르지 않아요.');
      safeTree(value[key], depth + 1);
    }
  }
  function nameOf(value) {
    const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
    check(name.length >= 2 && name.length <= 16 && !/[<>\x00-\x1f\x7f]/.test(name), '이름은 두 글자부터 열여섯 글자까지 별명으로 적어 주세요.');
    return name;
  }
  function sameName(a, b) { return a.normalize('NFKC').toLocaleLowerCase() === b.normalize('NFKC').toLocaleLowerCase(); }
  function integer(value, max) { return Number.isSafeInteger(value) && value >= 0 && value <= max; }
  function time(value) { return Number.isFinite(value) && value >= 0 && value <= Date.now() + 300000; }
  function date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '2020-01-01' || value > today()) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }
  function idList(value, maximum, label) {
    check(Array.isArray(value) && value.length <= maximum && value.every(id => Number.isInteger(id) && id >= 1 && id <= 493) && new Set(value).size === value.length, label + ' 기록이 올바르지 않아요.');
    return [...value];
  }
  function validatedPlayLimit(value) {
    check(object(value), '놀이 한도 기록이 올바르지 않아요.');
    const { mode, amount, startedAt, id } = value;
    const rules = root.GameRules;
    check(rules.validPlayLimitAmount(mode, amount) && Number.isSafeInteger(startedAt) && startedAt > 0 && time(startedAt) && typeof id === 'string' && /^[a-f0-9]{20}$/.test(id), '놀이 한도 기록이 올바르지 않아요.');
    const limit = { mode, amount, startedAt, id };
    const keys = Object.keys(limit);
    if (mode === 'catches') {
      limitedKeys(value, [...keys, 'caught']);
      return { ...limit, caught: idList(value.caught, rules.PLAY_LIMIT_MAX.catches, '포획').sort((a, b) => a - b) };
    }
    if (mode === 'time') {
      limitedKeys(value, [...keys, 'elapsedByDevice']);
      const entries = object(value.elapsedByDevice) && Object.entries(value.elapsedByDevice);
      check(entries && entries.length <= 128 && entries.every(([device, elapsed]) => DEVICE_ID.test(device) && integer(elapsed, amount * rules.PLAY_MINUTE_MS)), '놀이 한도 시간 기록이 올바르지 않아요.');
      return { ...limit, elapsedByDevice: Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : 1)) };
    }
    limitedKeys(value, keys);
    return limit;
  }
  function validatedFurniture(value, state) {
    const rules = root.GameRules;
    const message = '가구와 별 기록이 올바르지 않아요.';
    limitedKeys(value, ['captures', 'words', 'practice', 'owned', 'expansions', 'moves']);
    const { captures = [], words = {}, practice = [], owned = {}, expansions = {}, moves = {} } = value;
    const awarded = idList(captures, 493, '가구 별');
    check(awarded.every(id => state.caught.includes(id)), message);
    check(object(words) && Object.entries(words).every(([day, ids]) =>
      date(day) && Array.isArray(ids) && ids.length <= 4 && new Set(ids).size === ids.length &&
      ids.every(id => typeof id === 'string' && (/^(en|ko)-[a-z]{1,24}$/.test(id) ||
        (/^pk-[1-9]\d{0,2}$/.test(id) && Number(id.slice(3)) <= 493)))), message);
    check(Array.isArray(practice) && practice.every(date) && new Set(practice).size === practice.length &&
      (!practice.length || state.caught.length === 493), message);
    const validOrder = order => typeof order === 'string' && ORDER_ID.test(order);
    check(object(owned) && Object.entries(owned).every(([id, order]) => Object.hasOwn(FURNITURE, id) && validOrder(order)), message);
    check(object(expansions) && Object.entries(expansions).every(([id, steps]) =>
      (id === 'meadow' || YARD_THEMES.includes(id)) && rules.yardOpened(state, id) &&
      Array.isArray(steps) && steps.length > 0 && steps.length <= 2 && steps.every(validOrder)), message);
    check(object(moves) && Object.entries(moves).every(([id, move]) =>
      Object.hasOwn(owned, id) && Array.isArray(move) && time(move[0]) &&
      (move.length === 1 || (move.length === 3 && typeof move[1] === 'string' &&
        (move[1] === 'meadow' || YARD_THEMES.includes(move[1])) && integer(move[2], 24)))), message);
    const gen = rules.yardGeneration(state);
    check(gen >= 2 && Object.keys(owned).every(id => FURNITURE[id].generation <= gen) &&
      Object.values(expansions).every(steps => gen >= rules.YARD_EXPANSIONS[steps.length - 1].generation), message);
    return rules.mergeFurniture({ captures: awarded, words, practice, owned, expansions, moves }, undefined, state);
  }
  function validatedState(value, strict = true) {
    safeTree(value);
    if (strict) limitedKeys(value, STATE_KEYS);
    check(object(value), '저장 기록이 올바르지 않아요.');
    const defaults = emptyState();
    const result = { ...defaults, ...value };
    result.caught = idList(result.caught, 493, '포켓몬').sort((a, b) => a - b);
    check(Array.isArray(result.stamps) && result.stamps.length <= 15000 && result.stamps.every(date) && new Set(result.stamps).size === result.stamps.length, '출석 기록이 올바르지 않아요.');
    result.stamps = [...result.stamps].sort();
    if (!Object.hasOwn(value, 'companions')) result.companions = result.companion ? [result.companion] : [];
    result.companions = idList(result.companions, root.GameRules.companionCapacity(result.caught), '동행');
    check(result.companion === (result.companions[0] ?? null) && result.companions.every(id => result.caught.includes(id)), '잡은 포켓몬 중에서 동행을 다시 골라 주세요.');
    result.yard = idList(result.yard, root.GameRules.yardSize(result, 'meadow').capacity, '마당');
    check(result.yard.every(id => result.caught.includes(id)), '잡은 포켓몬만 마당에 둘 수 있어요.');
    // 기본 풀밭 마당 말고 다른 마당(눈의 마을 등)의 친구 목록. 마당마다 10마리.
    // 다른 마당을 한 번도 고르지 않았으면 yards 를 저장하지 않는다(이 필드를 모르는 옛 앱 탭도 기록을 읽게).
    if (result.yards === undefined) delete result.yards;
    else {
      check(object(result.yards) && Object.keys(result.yards).every(key => YARD_THEMES.includes(key)), '마당 기록이 올바르지 않아요.');
      result.yards = Object.fromEntries(Object.entries(result.yards).map(([key, ids]) => [key, idList(ids, root.GameRules.yardSize(result, key).capacity, '마당')]));
      check(Object.values(result.yards).every(ids => ids.every(id => result.caught.includes(id))), '잡은 포켓몬만 마당에 둘 수 있어요.');
    }
    // 열쇠로 연 마을. 한 번 연 마을은 닫지 않는다: 두 기기·두 창이 같은 열쇠로 다른 마을을 열었으면 합친 기록은 열쇠 수보다 많을 수 있다
    // (1.10.4 전에는 앞에서부터 잘라 한 기기의 마을이 닫히고 두 기기가 서로 고쳐 쓰기를 되풀이했다).
    if (result.yardsOpen === undefined) delete result.yardsOpen;
    else check(Array.isArray(result.yardsOpen) && result.yardsOpen.every(id => YARD_KEY_THEMES.includes(id)) && new Set(result.yardsOpen).size === result.yardsOpen.length, '마을 기록이 올바르지 않아요.');
    const opened = result.yardsOpen || [];
    if (result.yardKeySpent !== undefined) {
      check(object(result.yardKeySpent) && Object.entries(result.yardKeySpent).every(([id, cost]) =>
        opened.includes(id) && (cost === YARD_KEY_COSTS[id] || (cost === 1 && !Object.hasOwn(NEW_YARD_KEY_COSTS, id) && !Object.hasOwn(GENERATION_YARDS, id)))), '마을 열쇠 기록이 올바르지 않아요.');
    }
    check(opened.every(id => (!Object.hasOwn(NEW_YARD_KEY_COSTS, id) && !Object.hasOwn(GENERATION_YARDS, id)) ||
      (Object.hasOwn(result.yardKeySpent || {}, id) && root.GameRules.yardAvailable(id, result))), '마을 열쇠 기록이 빠져 있어요.');
    // 옛 기록에 가격이 없으면 그때의 값 1개를 사용한다. 다음 저장·백업·전송에 이 가격이 담긴다.
    if (opened.length) result.yardKeySpent = root.GameRules.yardKeySpending(result);
    else delete result.yardKeySpent;
    if (result.furniture !== undefined) result.furniture = validatedFurniture(result.furniture, result);
    // 하루 기분 스티커(날짜 → 기분). 처음 고르기 전에는 저장하지 않는다(yards 와 같은 이유).
    if (result.moods === undefined) delete result.moods;
    else {
      const entries = object(result.moods) ? Object.entries(result.moods) : null;
      check(entries && entries.length <= 15000 && entries.every(([day, mood]) => date(day) && root.GameRules.MOODS.includes(mood)), '기분 스티커 기록이 올바르지 않아요.');
      result.moods = Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : 1));
    }
    // 쓴 낱말 수의 기기별 칸(js/core.js mergeState). 다른 기기와 맞추기 전에는 저장하지 않는다(yards 와 같은 이유).
    if (result.wordsByDevice === undefined) delete result.wordsByDevice;
    else {
      const entries = object(result.wordsByDevice) ? Object.entries(result.wordsByDevice) : null;
      check(entries && entries.length <= 64 && entries.every(([device, count]) => DEVICE_ID.test(device) && integer(count, 100000)), '글자 쓰기 기록이 올바르지 않아요.');
      result.wordsByDevice = Object.fromEntries(entries.sort(([a], [b]) => a < b ? -1 : 1));
      result.wordsWritten = Math.min(100000, root.GameRules.wordsTotal(result));
    }
    check(Array.isArray(result.seen) && result.seen.length <= SEEN.length && result.seen.every(name => SEEN.includes(name)) && new Set(result.seen).size === result.seen.length, '안내 기록이 올바르지 않아요.');
    result.seen = [...result.seen].sort();
    check(integer(result.stampRewards, 3000) && integer(result.wordsWritten, 100000) && integer(result.wordRewards, 20000), '선물 보상 기록이 올바르지 않아요.');
    const stampLimit = Math.floor(result.stamps.length / 5), wordLimit = Math.floor(result.wordsWritten / 5);
    if (strict) check(result.stampRewards <= stampLimit && result.wordRewards <= wordLimit, '선물 보상 기록이 올바르지 않아요.');
    result.stampRewards = Math.min(result.stampRewards, stampLimit);
    result.wordRewards = Math.min(result.wordRewards, wordLimit);
    check(object(result.settings), '게임 설정이 올바르지 않아요.');
    if (strict) limitedKeys(result.settings, SETTINGS_KEYS);
    const settings = { ...defaults.settings, ...result.settings };
    check(typeof settings.sound === 'boolean' && ['mixed', 'math', 'korean', 'english', 'creative'].includes(settings.area) && [1, 2, 3].includes(settings.difficulty), '게임 설정이 올바르지 않아요.');
    for (const key of ['readAloud', 'music', 'voiceGuide']) if (Object.hasOwn(settings, key)) check(typeof settings[key] === 'boolean', '소리 설정이 올바르지 않아요.');
    const ages = root.GameRules.AGE_LEVELS.map(row => row.age);
    for (const [key, allowed] of [['mathMax', [5, 10, 20, 50, 100]], ['koreanLevel', [1, 2, 3, 4, 5, 6, 7]], ['englishLevel', [1, 2, 3, 4]], ['mathStep', [1, 2, 3, 4, 5, 6, 7]], ...Object.values(root.GameRules.AGE_KEYS).map(key => [key, ages])]) {
      if (Object.hasOwn(settings, key)) check(allowed.includes(settings[key]), '학습 설정이 올바르지 않아요.');
    }
    if (Object.hasOwn(settings, 'trainerLook')) check(['boy', 'girl'].includes(settings.trainerLook), '캐릭터 설정이 올바르지 않아요.');
    result.settings = Object.fromEntries(SETTINGS_KEYS.filter(key => Object.hasOwn(settings, key)).map(key => [key, settings[key]]));
    if (result.playLimit !== undefined) result.playLimit = validatedPlayLimit(result.playLimit);
    check(time(result.updatedAt) && time(result.preferencesUpdatedAt) && time(result.resetAt), '기록 날짜와 기기 시간을 확인해 주세요.');
    return Object.fromEntries(STATE_KEYS.map(key => [key, result[key]]));
  }
  function validatedRecord(value) {
    safeTree(value);
    limitedKeys(value, ['version', 'revision', 'user', 'credential', 'state', 'failedAttempts', 'lockedUntil', 'lockVersion']);
    check(value.version === VERSION && integer(value.revision, Number.MAX_SAFE_INTEGER) && integer(value.lockVersion, Number.MAX_SAFE_INTEGER), '기기 수첩 버전을 확인해 주세요.');
    limitedKeys(value.user, ['name']);
    const name = nameOf(value.user.name);
    limitedKeys(value.credential, ['algorithm', 'iterations', 'salt', 'hash']);
    const credential = value.credential;
    check(credential.algorithm === 'PBKDF2-SHA256' && credential.iterations === ITERATIONS && /^[a-f0-9]{32}$/.test(credential.salt) && /^[a-f0-9]{64}$/.test(credential.hash), '기기 잠금 정보가 올바르지 않아요.');
    // failedAttempts·lockedUntil 은 옛 15분 잠금 칸이다. 남아 있던 잠금은 읽을 때 버리고, 옛 앱이 읽어도 깨지지 않게 0으로만 쓴다.
    return { version: VERSION, revision: value.revision, user: { name }, credential: { ...credential }, state: validatedState(value.state), failedAttempts: 0, lockedUntil: 0, lockVersion: value.lockVersion };
  }
  function slotKey(base, id = slot) { return id ? base + ':' + id : base; }
  function slotIds() {
    const ids = localStorage.getItem(KEY) === null ? [] : [''];
    const prefix = KEY + ':';
    for (let index = 0; index < localStorage.length; index++) {
      const id = localStorage.key(index)?.startsWith(prefix) ? localStorage.key(index).slice(prefix.length) : '';
      if (SLOT_ID.test(id)) ids.push(id);
    }
    return ids.sort();
  }
  function newSlotId() {
    return Date.now().toString(36).padStart(9, '0').slice(-9) + hex(root.crypto.getRandomValues(new Uint8Array(4))).slice(0, 7);
  }
  function readSlot(id) {
    const raw = localStorage.getItem(slotKey(KEY, id));
    return raw === null ? null : validatedRecord(JSON.parse(raw));
  }
  // 고르기 화면에 쓸 목록: 칸 id 와 이름만. 읽지 못하는 칸은 이름 없이(null) 알려 주고 덮어쓰지 않는다.
  // 이전 버전으로 되돌렸다 돌아오면 네 개를 넘을 수 있다. 그래도 전부 보여 주고 새로 만들기만 막는다.
  function notebooks() {
    return slotIds().map(id => {
      try { return { id, name: readSlot(id).user.name }; } catch { return { id, name: null }; }
    });
  }
  function findSlot(name) {
    return notebooks().find(item => item.name && sameName(item.name, name)) || null;
  }
  function stored() { return readSlot(slot); }
  function save(next) {
    const serialized = JSON.stringify(next);
    try { localStorage.setItem(slotKey(KEY), serialized); }
    catch { throw new Error('이 기기에 저장하지 못했어요. 저장 공간을 확인하고 기록을 백업해 주세요.'); }
    record = next;
    return next;
  }
  function nextRecord(base, changes) { return { ...base, ...changes, revision: base.revision + 1 }; }
  function deviceId() {
    try { const id = localStorage.getItem(slotKey(DEVICE_KEY)); return DEVICE_ID.test(id || '') ? id : null; } catch { return null; }
  }
  function newDeviceId() {
    const existing = deviceId();
    if (existing) return existing;
    const id = hex(root.crypto.getRandomValues(new Uint8Array(10)));
    localStorage.setItem(slotKey(DEVICE_KEY), id);
    return id;
  }
  // 묶인 적 있는 기기에서 낱말 수가 늘면 그 기기 칸만 늘린다(js/core.js mergeState 가 칸마다 큰 값으로 합친다).
  // 칸 합보다 큰 옛 수(칸을 모르는 창이 센 몫)는 이 기기 칸으로 옮겨 잃지 않는다.
  function withDeviceWords(patch) {
    const id = deviceId();
    if (!id || !state.wordsByDevice || !Object.hasOwn(patch, 'wordsWritten')) return patch;
    const counts = { ...(state.wordsByDevice || {}) };
    const sum = Object.values(counts).reduce((total, count) => total + count, 0);
    if (patch.wordsWritten <= sum) return patch;
    counts[id] = (counts[id] || 0) + patch.wordsWritten - sum;
    return { ...patch, wordsByDevice: counts };
  }
  function needLogin() { check(Boolean(user), '부모님이 수첩 잠금을 열고 로그인해 주세요.'); }
  function data() { return { user: user ? { ...user } : null, state: copy(state) }; }
  function locked() { forgetUnlock(); user = null; state = emptyState(); pending = false; accountEpoch++; setStatus('부모님이 수첩 잠금을 열어 주세요'); }
  function activeWithin(at, expiresAt, now) { return Number.isFinite(at) && Number.isFinite(expiresAt) && at <= now && now < Math.min(expiresAt, at + IDLE_LOCK_MS); }
  function stillOpen(session, now) {
    if (activeWithin(session.lastActive, session.expiresAt, now)) return true;
    return Boolean(session.openedDay) && session.lastActive <= now && session.openedDay === dayOf(now);
  }
  function writeUnlock() {
    try {
      // expiresAt 은 1.18.0 까지의 앱이 읽는 1시간 만료 시각이다. 그 앱은 openedDay 를 모르고 1시간 기준으로 잠근다.
      localStorage.setItem(UNLOCK_KEY, JSON.stringify({ name: user.name, lockVersion: sessionLockVersion, lastActive, expiresAt: lastActive + IDLE_LOCK_MS, openedDay: openedDay || undefined }));
      unlockWrittenAt = lastActive;
    } catch { /* 못 남기면 다시 불러올 때 부모님이 다시 연다 */ }
  }
  // 남은 값을 읽는다. 깨졌거나 시계가 뒤로 갔으면 없는 것으로 본다.
  function readUnlock() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(UNLOCK_KEY)); } catch { return null; }
    if (!object(saved) || typeof saved.name !== 'string' || !Number.isFinite(saved.lastActive) || !Number.isFinite(saved.expiresAt) || saved.lastActive > Date.now()) return null;
    const hasDay = Object.hasOwn(saved, 'openedDay');
    if (hasDay && !(date(saved.openedDay) && saved.openedDay <= dayOf(saved.lastActive))) return null;
    return saved;
  }
  // 같은 수첩을 같은 잠금 세대로 연 다른 창이 남긴 값.
  function sharedUnlock() {
    const saved = readUnlock();
    return saved && sameName(saved.name, user.name) && saved.lockVersion === sessionLockVersion ? saved : null;
  }
  // 잠금 유지 칸은 기기에 하나다. 다른 창이 다른 수첩을 열었거나 로그아웃 뒤 비밀번호로 새로 열어 남긴 것이면 지우지 않는다
  // (이 창의 로그아웃·잠금이 그 창을 잠그지 않게).
  function forgetUnlock() {
    lastActive = 0; openedDay = null; unlockWrittenAt = -Infinity;
    try {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(UNLOCK_KEY)); } catch { /* 깨진 값은 지운다 */ }
      if (user && typeof saved?.name === 'string' && (!sameName(saved.name, user.name) || saved.lockVersion !== sessionLockVersion)) return;
      localStorage.removeItem(UNLOCK_KEY);
    } catch { /* 저장소가 막혀 있으면 남은 값도 못 읽는다 */ }
  }
  // 비밀번호를 확인하고 수첩을 열었을 때만 부른다.
  function opened() { lastActive = Date.now(); openedDay = today(); writeUnlock(); return data(); }
  // 화면을 만지거나 내릴 때(game.js). flush 는 화면을 내릴 때 바로 남긴다. 시계가 뒤로 가도 마지막 시각을 당기지 않는다(idle 이 잠근다).
  function touch(flush = false) {
    if (!user) return;
    const now = Date.now();
    lastActive = Math.max(lastActive, now);
    if (!flush && now - unlockWrittenAt < UNLOCK_WRITE_MS) return;
    // 다른 창에서 오늘 비밀번호로 다시 열었으면 그 날짜를 어제 날짜로 덮지 않는다.
    const sharedDay = sharedUnlock()?.openedDay;
    if (sharedDay && sharedDay > (openedDay || '')) openedDay = sharedDay;
    writeUnlock();
  }
  // 이 창만 오래 안 썼고 같은 수첩을 연 다른 창은 쓰고 있으면, 잠그지 않고 그 창이 남긴 시각을 따른다(잠그면 쓰는 창까지 잠긴다).
  function idle(now = Date.now()) {
    if (!user || stillOpen({ lastActive, expiresAt: lastActive + IDLE_LOCK_MS, openedDay }, now)) return false;
    const shared = sharedUnlock();
    if (!shared || !stillOpen(shared, now)) return true;
    lastActive = shared.lastActive; openedDay = shared.openedDay || null;
    return false;
  }
  // 새로 불러온 페이지: 같은 수첩·같은 잠금 세대이고, 비밀번호로 연 날이거나 1시간 안에 쓴 기록일 때만 이어서 연다.
  function resumeUnlock() {
    const saved = readUnlock();
    let found = null, latest = null;
    // 잠금 유지 칸에는 칸 id 가 없어 이름으로 그 수첩의 칸을 찾는다.
    if (!damaged && saved) {
      try { found = findSlot(saved.name); latest = found && readSlot(found.id); } catch { /* 못 읽으면 잠금 */ }
    }
    const valid = latest && saved.lockVersion === latest.lockVersion && stillOpen(saved, Date.now());
    if (!valid) { forgetUnlock(); return false; }
    slot = found.id; record = latest;
    user = { ...record.user }; state = copy(record.state); sessionLockVersion = record.lockVersion; pending = false;
    lastActive = saved.lastActive; openedDay = saved.openedDay || null; unlockWrittenAt = saved.lastActive;
    return true;
  }
  function freshRecord(at = slot) {
    let latest;
    try { latest = readSlot(at); } catch { throw new Error('기기 저장 기록을 읽지 못했어요. 기록을 백업하고 저장 공간을 확인해 주세요.'); }
    check(Boolean(latest), '기기 수첩을 찾지 못했어요.');
    if (user && at === slot && latest.lockVersion !== sessionLockVersion) { record = latest; locked(); throw new Error('수첩이 잠겼어요. 부모님이 다시 로그인해 주세요.'); }
    return latest;
  }
  function mergeState(saved, current) {
    const merged = root.GameRules.mergeState(saved, current);
    const newer = current.preferencesUpdatedAt > saved.preferencesUpdatedAt ? current : saved;
    merged.settings = root.GameRules.keepSubjectAges(newer.settings, (newer === current ? saved : current).settings);
    merged.companion = newer.companion;
    merged.companions = [...(newer.companions || [])];
    merged.updatedAt = Math.max(saved.updatedAt, current.updatedAt);
    merged.preferencesUpdatedAt = Math.max(saved.preferencesUpdatedAt, current.preferencesUpdatedAt);
    return validatedState(merged, false);
  }
  function noticeReset(latest) {
    // 다른 창이 기기를 묶으며 초기화 경계를 서버 기록에 맞췄으면(applyRemote joining) 그 합친 기록에 이 창 기록을 더해 이어 간다.
    if (latest.state.resetAt < state.resetAt) {
      record = latest; state = mergeState(latest.state, { ...state, resetAt: latest.state.resetAt }); emit(REMOTE); return false;
    }
    if (latest.state.resetAt === state.resetAt) return false;
    const limit = root.GameRules.mergePlayLimit(latest.state.playLimit, state.playLimit);
    record = latest; state = copy(latest.state);
    if (limit) state.playLimit = limit;
    pending = JSON.stringify(state.playLimit) !== JSON.stringify(latest.state.playLimit);
    setStatus('이 기기의 새 기록으로 바뀌었어요'); resetEvent(user.name); return true;
  }
  function attendance(value) {
    const day = today();
    return value.stamps.includes(day) ? value : { ...value, stamps: [...value.stamps, day].sort(), updatedAt: Date.now() };
  }
  function hex(bytes) { return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join(''); }
  function bytes(value) { return Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16)); }
  async function pinHash(pin, salt) {
    check(typeof pin === 'string' && /^\d{4}$/.test(pin), '비밀번호는 숫자 네 자리로 입력해 주세요.');
    check(root.crypto?.subtle && root.crypto?.getRandomValues, '이 브라우저에서는 안전한 잠금을 만들 수 없어요. 보안 연결로 열어 주세요.');
    const key = await root.crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return hex(new Uint8Array(await root.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytes(salt), iterations: ITERATIONS, hash: 'SHA-256' }, key, 256)));
  }
  function sameHash(a, b) {
    let different = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) different |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return different === 0;
  }
  async function wrongAnswer(mismatch) {
    await new Promise(resolve => setTimeout(resolve, WRONG_PIN_DELAY_MS));
    throw new Error(mismatch);
  }
  function withPin(latest, salt, hash) {
    return nextRecord(latest, { credential: { algorithm: 'PBKDF2-SHA256', iterations: ITERATIONS, salt, hash } });
  }
  // 다른 기기에서 비밀번호를 바꿨으면 이 기기의 확인값이 옛것이다. 여기서 틀렸거나 바뀐 것을 알고 있을 때만 서버에 묻고(DeviceSync.checkPin),
  // 서버 것과 같으면 이 기기 확인값도 새 비밀번호로 바꾼다. 서버에 물을 수 없으면(null) 이 기기 확인값만 따른다.
  async function verified(pin, name, epoch, mismatch = '이름 또는 비밀번호가 맞지 않아요.', at = slot) {
    const base = freshRecord(at);
    const computed = await pinHash(pin, base.credential.salt);
    check(epoch === accountEpoch, '수첩 상태가 바뀌었어요. 다시 로그인해 주세요.');
    let latest = freshRecord(at);
    check(sameName(name, latest.user.name), mismatch);
    const matches = sameHash(computed, latest.credential.hash);
    const onServer = await root.DeviceSync?.checkPin?.(at, pin, matches) ?? null;
    if (onServer === null ? !matches : !onServer) await wrongAnswer(matches ? '비밀번호가 바뀌었어요. 새 비밀번호를 눌러 주세요.' : mismatch);
    if (!matches) {
      check(epoch === accountEpoch, '수첩 상태가 바뀌었어요. 다시 로그인해 주세요.');
      latest = freshRecord(at);
      latest = withPin(latest, latest.credential.salt, computed);
      const previousSlot = slot, previousRecord = record;
      slot = at;
      try { save(latest); } finally { if (previousSlot !== at) { slot = previousSlot; record = previousRecord; } }
    }
    return latest;
  }
  // 지금 연 수첩의 비밀번호만 확인한다.
  async function confirmPin(pin) { needLogin(); await verified(pin, user.name, accountEpoch, '비밀번호가 맞지 않아요.'); }
  // 서버가 새 비밀번호를 받은 뒤 이 기기 확인값을 바꾼다(js/device-sync.js changePin).
  async function setPin(pin) {
    needLogin();
    const at = slot, salt = hex(root.crypto.getRandomValues(new Uint8Array(16))), hash = await pinHash(pin, salt);
    check(user && at === slot, '수첩이 바뀌었어요. 다시 해 주세요.');
    save(withPin(freshRecord(), salt, hash));
  }
  function legacyState(name) {
    try {
      // 옛 화면에서 로그아웃했다면 session은 없어도 이름별 임시 기록은 남아 있다.
      // 부모님이 지금 등록한 이름의 캐시만 읽고 다른 이름의 진행을 섞지 않는다.
      const key = LEGACY + 'save:' + encodeURIComponent(name.normalize('NFKC').toLocaleLowerCase());
      const previous = JSON.parse(localStorage.getItem(key));
      if (!previous?.state) return emptyState();
      const raw = Object.fromEntries(STATE_KEYS.filter(key => Object.hasOwn(previous.state, key)).map(key => [key, previous.state[key]]));
      return validatedState(raw, false);
    } catch { throw new Error('이전 기기 기록을 읽지 못했어요. 기록을 확인한 뒤 수첩을 만들어 주세요.'); }
  }
  async function init() {
    user = null; state = emptyState(); pending = false; accountEpoch++; slot = ''; record = null;
    // 저장소 자체를 읽지 못할 때만 막는다. 한 칸만 깨졌으면 그 수첩만 「읽지 못한 수첩」이고 다른 수첩은 열린다.
    try { slotIds(); damaged = false; }
    catch { damaged = true; setStatus('기기 저장 기록을 읽지 못했어요. 저장 공간을 확인해 주세요.'); }
    if (resumeUnlock()) {
      setStatus('이 기기에 저장되어 있어요');
      // 로그인할 때처럼 오늘 도장을 찍고 다른 창 기록과 맞춘다.
      try { await refresh(); } catch (error) { setStatus(error.message); }
    }
    else if (!damaged) setStatus('부모님이 수첩 잠금을 열어 주세요');
    emit();
  }
  function openNotebook() {
    user = { ...record.user }; state = copy(record.state); sessionLockVersion = record.lockVersion; pending = false;
    const result = opened();
    setStatus('이 기기에 저장되어 있어요');
    return result;
  }
  function playChoice(previous, epoch, commit) {
    const verifiedAt = Date.now();
    return {
      limit: previous ? { mode: previous.mode, amount: previous.amount } : { mode: 'none', amount: 0 },
      start(mode, amount) {
        check(epoch === accountEpoch && activeWithin(verifiedAt, verifiedAt + IDLE_LOCK_MS, Date.now()), '부모님이 다시 로그인해 주세요.');
        check(root.GameRules.validPlayLimitAmount(mode, amount), '놀이 한도는 범위 안의 숫자로 정해 주세요.');
        const result = commit({ mode, amount });
        accountEpoch++;
        return result;
      }
    };
  }
  function reopenNotebook(latest, play, at = slot) {
    // 저장하지 못한 다른 수첩의 진행이 메모리에 남아 있으면 한 번 더 저장해 보고, 그래도 남으면 이 수첩을 열지 않는다(열면 그 진행을 잃는다).
    if (pending && user && at !== slot) {
      try { update({}); } catch { /* 잠겼거나 못 읽으면 아래에서 가른다 */ }
      check(!(pending && user), '아직 저장하지 못한 다른 수첩 기록이 있어요. 그 수첩을 먼저 열어 백업해 주세요.');
    }
    // 배경 잠금이 저장 공간 부족으로 끝나지 못한 경우, 인증한 같은 부모에게만
    // 메모리에 남은 새 진행을 돌려준다. 다른 창의 잠금/초기화 경계는 넘지 않는다.
    const retainedPending = pending && user && at === slot && sameName(user.name, latest.user.name) &&
      sessionLockVersion === latest.lockVersion && state.resetAt === latest.state.resetAt;
    const previousSlot = slot;
    slot = at;
    const current = attendance(retainedPending ? mergeState(latest.state, state) : latest.state);
    let next;
    try {
      next = play ? withNewPlayLimit(current, play.mode, play.amount) : current;
      save(nextRecord(latest, { state: next }));
    }
    catch (error) {
      if (!retainedPending || play) { slot = previousSlot; throw error; }
      record = latest; user = { ...latest.user }; state = copy(next);
      sessionLockVersion = latest.lockVersion; pending = true;
      setStatus(error.message);
      return opened();
    }
    return openNotebook();
  }
  async function authenticateNow(action, name, pin, epoch, choosePlayLimit, at) {
    name = nameOf(name);
    check(['register', 'login'].includes(action), '수첩 열기 방법을 확인해 주세요.');
    check(!damaged, '기기 저장 기록을 확인해 주세요. 기존 수첩을 덮어쓰지 않았어요.');
    if (action === 'register') {
      // 수첩은 기기에 네 개까지, 같은 이름은 하나만(이름별 기기 기록이 섞이지 않게). 저장 직전에 한 번 더 본다(다른 창이 먼저 만들었을 수 있다).
      const others = () => {
        const list = notebooks();
        check(list.length < MAX_NOTEBOOKS, '이 기기에는 수첩을 네 개까지 만들 수 있어요.');
        check(!list.some(item => item.name && sameName(item.name, name)), '이 이름의 수첩이 이미 있어요.');
        return list;
      };
      others();
      const original = legacyState(name);
      check(root.crypto?.getRandomValues, '이 브라우저에서는 안전한 잠금을 만들 수 없어요.');
      const salt = hex(root.crypto.getRandomValues(new Uint8Array(16)));
      const hash = await pinHash(pin, salt);
      check(epoch === accountEpoch, '수첩 상태가 바뀌었어요. 다시 해 주세요.');
      const register = play => {
        // 옛 칸은 이 기기에 수첩이 하나도 없을 때만 쓴다(읽지 못하는 칸도 있는 수첩으로 센다). 그 밖에는 늘 새 칸이라 있던 수첩을 덮지 않는다.
        const target = others().length ? newSlotId() : '';
        check(!(pending && user), '아직 저장하지 못한 다른 수첩 기록이 있어요. 그 수첩을 먼저 열어 백업해 주세요.');
        const previousSlot = slot;
        slot = target;
        try {
          const current = attendance(original);
          const initial = play ? withNewPlayLimit(current, play.mode, play.amount) : current;
          save({ version: VERSION, revision: 1, user: { name }, credential: { algorithm: 'PBKDF2-SHA256', iterations: ITERATIONS, salt, hash }, state: initial, failedAttempts: 0, lockedUntil: 0, lockVersion: 0 });
        } catch (error) { slot = previousSlot; throw error; }
        return openNotebook();
      };
      return choosePlayLimit ? playChoice(original.playLimit, epoch, register) : register();
    }
    // 고르기 화면에서 이름을 눌렀으면 그 칸(at)의 비밀번호만 본다. 이름을 직접 적었으면 이름으로 칸을 찾고,
    // 없는 이름도 틀린 비밀번호와 똑같이 1초 늦게 같은 문구로 답한다(이름·비밀번호 중 어느 쪽이 틀렸는지 가르지 않는다).
    const picked = typeof at === 'string';
    const mismatch = picked ? '비밀번호가 맞지 않아요.' : '이름 또는 비밀번호가 맞지 않아요.';
    if (!picked) {
      check(typeof pin === 'string' && /^\d{4}$/.test(pin), '비밀번호는 숫자 네 자리로 입력해 주세요.');
      at = findSlot(name)?.id;
      if (at === undefined) await wrongAnswer(mismatch);
    }
    check(at === '' || SLOT_ID.test(at), '수첩을 다시 골라 주세요.');
    const verifiedRecord = await verified(pin, name, epoch, mismatch, at);
    if (!choosePlayLimit) return reopenNotebook(verifiedRecord, undefined, at);
    // 선택하기 전에는 로그인 상태를 남기지 않는다. 선택 직전에 다시 읽어 다른 창에서 저장한 진행을 보존한다.
    return playChoice(verifiedRecord.state.playLimit, epoch, play => {
      const latest = freshRecord(at);
      check(latest.lockVersion === verifiedRecord.lockVersion && sameHash(latest.credential.hash, verifiedRecord.credential.hash), '수첩이 바뀌었어요. 부모님이 다시 로그인해 주세요.');
      return reopenNotebook(latest, play, at);
    });
  }
  // at: 고르기 화면에서 누른 수첩의 칸 id(첫 수첩은 ''). 없으면 이름으로 찾는다.
  function authenticate(action, name, pin, choosePlayLimit = false, at) {
    const epoch = accountEpoch;
    const job = authQueue.catch(() => {}).then(() => authenticateNow(action, name, pin, epoch, choosePlayLimit, at));
    authQueue = job;
    return job;
  }
  function update(patch, preferences = false) {
    needLogin();
    check(object(patch), '저장할 기록을 확인해 주세요.');
    check(!Object.hasOwn(patch, 'playLimit'), '부모님이 놀이 한도를 다시 정해 주세요.');
    limitedKeys(patch, PROGRESS_KEYS);
    patch = withDeviceWords(patch);
    return updateProgress(() => ({ patch, preferences }));
  }
  function updateProgress(change, detail) {
    needLogin();
    let latest, readFailure = null;
    try { latest = freshRecord(); }
    catch (error) { if (!user) throw error; latest = record; readFailure = error; }
    if (noticeReset(latest)) return false;
    const current = mergeState(latest.state, state);
    const changes = change(current);
    if (!changes) {
      const changed = JSON.stringify(current) !== JSON.stringify(state);
      state = current;
      if (changed) emit(REMOTE);
      return false;
    }
    const { patch, preferences } = changes;
    const now = Date.now();
    // 한도만 저장하는 동안에는 기분 스티커 등 다른 기록의 최신 시각이 바뀌지 않는다.
    const updatedAt = changes.playTime ? current.updatedAt : now;
    const candidate = validatedState({ ...current, ...patch, settings: { ...current.settings, ...patch.settings }, updatedAt, preferencesUpdatedAt: preferences ? Math.max(now, current.preferencesUpdatedAt + 1) : current.preferencesUpdatedAt }, false);
    const event = detail || { caughtBefore: current.caught.length, generationBefore: root.GameRules.yardGeneration(current) };
    const next = mergeState(latest.state, candidate);
    // 읽을 수 없는 디스크를 오래된 메모리 사본으로 덮어쓰지 않는다.
    let failure = readFailure;
    if (!failure) {
      try { save(nextRecord(latest, { state: copy(next) })); }
      catch (error) { failure = error; }
    }
    if (failure) {
      // 모험 진행은 백업할 수 있게 메모리에 둔다. 마을 개방은 저장에 성공할 때까지 다시 시도할 수 있다.
      if (!changes.requireSave) { state = next; pending = true; }
      setStatus(failure.message, event);
      return false;
    }
    state = next;
    pending = false;
    setStatus('이 기기에 저장했어요', event);
    return true;
  }
  function openYard(id) {
    return updateProgress(current => {
      const patch = root.GameRules.openYard(current, id);
      return patch && { patch, requireSave: true };
    });
  }
  // 배틀에서 볼이 닫힌 뒤 한 번. 포획과 자동 동행, 이 놀이의 마릿수를 한 번에 저장한다.
  function completeCapture(id, { learned = false, tutorial = false } = {}) {
    return updateProgress(current => {
      const rules = root.GameRules;
      const capture = rules.captureProgress(current, id, { tutorial });
      if (capture && learned && !tutorial && rules.yardGeneration({ caught: capture.patch.caught }) >= 2) {
        capture.patch.furniture = { ...current.furniture, captures: [...(current.furniture?.captures || []), id] };
      }
      return capture;
    });
  }
  function recordFurnitureWord(id) {
    return updateProgress(current => {
      const furniture = root.GameRules.awardWord(current, today(), id);
      return furniture && { patch: { furniture } };
    });
  }
  function completeDailyPractice(day) {
    if (day !== today()) return false;
    return updateProgress(current => {
      const furniture = root.GameRules.awardPractice(current, day);
      return furniture && { patch: { furniture } };
    });
  }
  function buyFurniture(order) {
    let result;
    const saved = updateProgress(current => {
      result = root.GameRules.buyFurniture(current, order);
      return result.furniture && { patch: { furniture: result.furniture }, requireSave: true };
    });
    return result?.furniture && !saved ? 'save' : result?.status || 'locked';
  }
  function placeFurniture(id, yard, cell) {
    return updateProgress(current => {
      const furniture = root.GameRules.moveFurniture(current, id, yard, cell, Date.now());
      return furniture && { patch: { furniture }, requireSave: true };
    });
  }
  // 두 마당을 함께 바꾸는 저장(js/yard.js swapYards). 다른 창이 먼저 저장한 기록까지 합친 최신 기록으로 계산하고,
  // 저장하지 못하면 아무 마당도 바꾸지 않는다. change 가 바꿀 것이 없다고 하면(null) 저장하지 않는다.
  function updateYards(change) {
    return updateProgress(current => {
      const patch = change(current);
      return patch && { patch, preferences: true, requireSave: true };
    });
  }
  function addPlayTime(playId, elapsed) {
    return updateProgress(current => {
      const limit = current.playLimit;
      if (limit?.mode !== 'time' || limit.id !== playId) return null;
      const next = root.GameRules.recordPlayTime(limit, newDeviceId(), elapsed);
      return next === limit ? null : { patch: { playLimit: next }, playTime: true };
    });
  }
  function withNewPlayLimit(current, mode, amount) {
    const startedAt = Math.max(Date.now(), (current.playLimit?.startedAt || 0) + 1);
    const playLimit = { mode, amount, startedAt, id: hex(root.crypto.getRandomValues(new Uint8Array(10))) };
    if (mode === 'catches') playLimit.caught = [];
    if (mode === 'time') { newDeviceId(); playLimit.elapsedByDevice = {}; }
    return validatedState({ ...current, playLimit });
  }
  function savePlayLimit(latest, current, mode, amount) {
    const next = withNewPlayLimit(current, mode, amount);
    save(nextRecord(latest, { state: next }));
    state = copy(next); pending = false;
  }
  async function confirmPlayLimit(pin) {
    needLogin();
    const epoch = accountEpoch;
    const verifiedRecord = await verified(pin, user.name, epoch, '비밀번호가 맞지 않아요.');
    const previous = root.GameRules.mergePlayLimit(verifiedRecord.state.playLimit, state.playLimit);
    return playChoice(previous, epoch, ({ mode, amount }) => {
      needLogin();
      check(!idle(), '부모님이 다시 로그인해 주세요.');
      const latest = freshRecord();
      const current = mergeState(latest.state, state);
      savePlayLimit(latest, current, mode, amount);
      setStatus('이 기기에 저장했어요');
    });
  }
  async function restartPlayLimit(pin) {
    needLogin();
    const previous = state.playLimit;
    if (!root.GameRules.playLimitReached(previous)) return false;
    const epoch = accountEpoch;
    await verified(pin, user.name, epoch, '비밀번호가 맞지 않아요.');
    check(epoch === accountEpoch && !idle(), '부모님이 다시 확인해 주세요.');
    const latest = freshRecord();
    const current = mergeState(latest.state, state);
    const limit = current.playLimit;
    // 비밀번호를 확인하는 사이 다른 창이나 기기에서 시작한 놀이는 그대로 이어 간다.
    if (limit.id !== previous.id) return false;
    savePlayLimit(latest, current, limit.mode, limit.amount);
    setStatus('이 기기에 저장했어요');
    return true;
  }
  async function sync() {
    if (!user) return;
    if (pending) update({});
  }
  async function refresh() {
    if (!user) return;
    const latest = freshRecord();
    if (noticeReset(latest)) return;
    state = mergeState(latest.state, state);
    record = latest;
    const next = attendance(state);
    if (pending || JSON.stringify(next) !== JSON.stringify(latest.state)) {
      state = next;
      updateProgress(() => ({ patch: {} }), REMOTE);
    } else setStatus('이 기기에 저장되어 있어요', REMOTE);
  }
  async function logout() {
    accountEpoch++;
    if (!user) { setStatus('부모님이 수첩 잠금을 열어 주세요'); return; }
    await sync();
    check(!pending, '아직 이 기기에 저장하지 못한 기록이 있어요. 먼저 백업해 주세요.');
    const latest = freshRecord();
    save(nextRecord(latest, { lockVersion: latest.lockVersion + 1 }));
    locked();
  }
  // send: 다른 기기와 묶인 수첩이면 서버가 먼저 새 기록을 받아야 한다(js/device-sync.js resetServer). 못 받으면 오류가 나고 이 기기 기록도 그대로다.
  async function reset(pin, send) {
    needLogin();
    const epoch = accountEpoch, latest = await verified(pin, user.name, epoch), next = emptyState();
    next.settings = { ...latest.state.settings }; delete next.settings.trainerLook;
    const limit = root.GameRules.mergePlayLimit(latest.state.playLimit, state.playLimit);
    if (limit) next.playLimit = limit;
    next.resetAt = Math.max(Date.now(), latest.state.resetAt + 1);
    next.updatedAt = next.resetAt; next.preferencesUpdatedAt = next.resetAt; next.stamps = [today()];
    if (send) { await send(validatedState(next)); setStatus('기록을 새로 시작했어요'); return data(); }
    save(nextRecord(latest, { state: next }));
    const name = user.name; state = copy(next); pending = false; setStatus('이 기기의 기록을 새로 시작했어요'); resetEvent(name); return data();
  }
  // 수첩 지우기(1.13.0): 지금 열린 수첩만. 비밀번호를 다시 확인하면 지우는 함수를 돌려주고, 화면이 한 번 더 물은 뒤 그 함수를 부른다.
  // 이 수첩의 기록·기기 id·기기 묶음 열쇠 칸과, 같은 이름으로 다시 만들 때 되살아날 옛 버전 임시 기록을 지운다.
  // 첫 수첩(옛 칸)을 지워도 다른 수첩을 옛 칸으로 옮기지 않는다(옮기다 실패하면 기록을 잃는다). 다른 수첩은 건드리지 않는다.
  async function confirmRemove(pin) {
    needLogin();
    const epoch = accountEpoch, at = slot;
    await verified(pin, user.name, epoch, '비밀번호가 맞지 않아요.');
    const verifiedAt = Date.now();
    return () => {
      needLogin();
      // 수첩은 하루 동안 열려 있어도, 띄워 둔 「정말 지울까요?」는 비밀번호를 확인한 지 1시간까지만 받는다.
      check(epoch === accountEpoch && at === slot && activeWithin(verifiedAt, verifiedAt + IDLE_LOCK_MS, Date.now()), '부모님이 다시 확인해 주세요.');
      freshRecord();
      const name = user.name;
      try {
        for (const base of [KEY, DEVICE_KEY, LINK_KEY]) localStorage.removeItem(slotKey(base));
        localStorage.removeItem(LEGACY + 'save:' + encodeURIComponent(name.normalize('NFKC').toLocaleLowerCase()));
      } catch { throw new Error('이 기기에서 수첩을 지우지 못했어요. 저장 공간을 확인해 주세요.'); }
      record = null;
      locked();
      slot = '';
      return name;
    };
  }
  async function exportBackup() {
    needLogin();
    return JSON.stringify({ format: 'poke-adventure-device-backup', version: VERSION, exportedAt: Date.now(), state: validatedState(state) }, null, 2);
  }
  async function importBackup(raw) {
    needLogin();
    check(typeof raw === 'string' && raw.length <= MAX_BACKUP, '백업 파일이 너무 크거나 올바르지 않아요.');
    let backup;
    try { backup = JSON.parse(raw); } catch { throw new Error('백업 파일을 읽지 못했어요. JSON 파일을 골라 주세요.'); }
    safeTree(backup); limitedKeys(backup, ['format', 'version', 'exportedAt', 'state']);
    check(backup.format === 'poke-adventure-device-backup' && backup.version === VERSION && time(backup.exportedAt), '백업 파일 버전과 날짜를 확인해 주세요.');
    check(object(backup.state) && PROGRESS_KEYS.every(key => OPTIONAL_PROGRESS_KEYS.includes(key) || Object.hasOwn(backup.state, key)), '백업에 필요한 진행 기록이 빠져 있어요. 원래 백업 파일을 골라 주세요.');
    // 지금 기록과 합친다(2026-11-29 결정): 잡은 포켓몬·도장·기분은 더하고 설정·친구·마당은 나중에 바꾼 쪽.
    // 백업이 예전 「처음부터 다시」 앞의 것이어도 버려지지 않게 초기화 경계를 지금 기록에 맞춘다.
    const incoming = validatedState(backup.state), latest = freshRecord();
    const current = mergeState(latest.state, state);
    incoming.resetAt = current.resetAt;
    delete incoming.playLimit; // 백업은 게임 기록을 합치는 용도다. 지금 놀이를 바꾸려면 부모 확인이 필요하다.
    const next = mergeState(current, incoming);
    next.updatedAt = Math.max(Date.now(), current.updatedAt + 1);
    save(nextRecord(latest, { state: next }));
    state = copy(next); pending = false; setStatus('백업 기록을 이 기기 기록과 합쳤어요', REMOTE); return data();
  }
  // 기기 맞추기(js/device-sync.js): 서버가 준 기록을 이 기기 기록과 합쳐 저장한다. 늦게 「처음부터 다시」한 쪽이 통째로 이긴다.
  // joining(코드를 넣어 처음 묶을 때): 묶기 전 이 기기의 「처음부터 다시」가 다른 기기 기록을 통째로 지우지 않게(1.10.4 전 사고 경로)
  // 이 기기의 초기화 경계를 서버 기록에 맞춰 두 쪽을 다 합친다. 묶은 뒤의 초기화는 지금처럼 통째로 이긴다.
  // 놀이 한도는 여는 기기에서 방금 고른 것이 가장 나중이라 그대로 이어진다(GameRules.mergePlayLimit).
  // 설정·같이 다닐 친구·마당 배치는 코드를 만든 「처음 쓰던 기기」 것을 따른다(새 기기에서 막 만든 설정이 나중 것이라 이기던 것을 막음).
  // 바뀌었으면 true. 저장 공간이 막히면 합친 기록은 메모리에 두고(pending) 기존 저장 실패 안내를 따른다.
  function applyRemote(remote, joining = false) {
    needLogin();
    const incoming = validatedState(remote, false), latest = freshRecord();
    if (noticeReset(latest)) return true;
    const before = JSON.stringify(state), local = mergeState(latest.state, state);
    // 서버의 초기화 시각이 앞이면 서버가 받지 않은 초기화다(1.22.1 까지의 앱이 이 기기만 비운 것). 서버 기록에 맞춰 되돌린다.
    if (joining || incoming.resetAt < local.resetAt) {
      local.resetAt = incoming.resetAt;
      local.preferencesUpdatedAt = 0;
    }
    const resetting = incoming.resetAt > local.resetAt;
    state = mergeState(incoming, local);
    const changed = JSON.stringify(state) !== before;
    try { save(nextRecord(latest, { state: copy(state) })); pending = false; }
    catch (error) { pending = true; status = error.message; }
    if (resetting) status = '다른 기기의 새 기록으로 바뀌었어요';
    if (resetting || changed || pending) emit(REMOTE);
    if (resetting) resetEvent(user.name);
    return changed;
  }
  // 서버로 보낼 기록: 다른 창이 막 저장한 것까지 합친 사본.
  function syncState() {
    needLogin();
    const latest = freshRecord();
    if (!noticeReset(latest)) state = mergeState(latest.state, state);
    return validatedState(copy(state));
  }
  // 처음 묶을 때: 이 기기에서 지금까지 쓴 낱말 수를 이 기기 칸으로 옮긴다(다른 기기 수와 더해지게).
  function adoptDevice() {
    needLogin();
    const id = newDeviceId();
    if (!state.wordsByDevice) update({ wordsByDevice: { [id]: state.wordsWritten } });
    return id;
  }
  root.addEventListener('storage', event => {
    // 다른 창이 수첩을 만들거나 지우면 잠긴 화면의 수첩 목록을 다시 그리게 알린다. 열려 있는 창은 자기 수첩 칸만 따른다.
    if (event.key !== KEY && !event.key?.startsWith(KEY + ':')) return;
    if (!user) { emit(); return; }
    if (event.key !== slotKey(KEY)) return;
    try {
      const latest = stored();
      if (!latest) { record = null; locked(); return; }
      if (latest.lockVersion !== sessionLockVersion) { record = latest; locked(); return; }
      if (noticeReset(latest)) return;
      const merged = mergeState(latest.state, state);
      record = latest; state = merged;
      if (JSON.stringify(merged) !== JSON.stringify(latest.state)) { save(nextRecord(latest, { state: copy(merged) })); }
      pending = false; status = '이 기기의 다른 창과 기록을 맞췄어요'; emit(REMOTE);
    } catch { setStatus('기기 저장 기록을 읽지 못했어요. 먼저 백업해 주세요.'); }
  });
  root.addEventListener('online', () => { void refresh().catch(() => {}); });
  // 뒤로 가기로 되살아난 화면은 그 사이의 storage 알림을 받지 못한다. 다른 창에서 로그아웃했으면 여기서 잠근다(freshRecord).
  root.addEventListener('pageshow', event => { if (event.persisted) void refresh().catch(() => {}); });
  root.addEventListener('pagehide', () => { if (user && pending) void sync().catch(() => {}); });
  root.GameStorage = { init, authenticate, update, updateYards, sync, refresh, logout, reset, confirmRemove, exportBackup, importBackup, touch, idle, IDLE_LOCK_MS, confirmPlayLimit, restartPlayLimit, completeCapture, addPlayTime, openYard, recordFurnitureWord, completeDailyPractice, buyFurniture, placeFurniture,
    // 서버(lib/save-rules.mjs)가 기기와 같은 검사로 받은 기록을 거른다. 모르는 필드(이름·비밀번호 포함)는 거절한다.
    validState: value => validatedState(value, true), confirmPin, setPin, applyRemote,
    // 새 수첩을 서버에 먼저 만들 때 보내는 빈 기록과, 비밀번호 원문 대신 보내는 값.
    blankState: () => validatedState(emptyState()), pinProof: pin => pinHash(pin, PROOF_SALT),
    hasNotebook: name => { try { return Boolean(findSlot(nameOf(name))); } catch { return false; } }, syncState, adoptDevice,
    // 잠금 해제 없이 고르기 화면에 쓸 칸 id·별명만 읽는다. 인증 정보와 진행 기록은 노출하지 않는다.
    get notebooks() { try { return notebooks(); } catch { return []; } },
    get canAddNotebook() { try { return !damaged && slotIds().length < MAX_NOTEBOOKS; } catch { return false; } },
    // 지금 수첩의 기기 묶음 열쇠 칸 이름(js/device-sync.js).
    get linkKey() { return slotKey(LINK_KEY); },
    linkKeyOf: id => slotKey(LINK_KEY, id),
    get user() { return user; }, get state() { return state; }, get status() { return status; }, get pending() { return pending; }, get needsLogin() { return !user; },
    get hasAccount() { try { return damaged || slotIds().length > 0; } catch { return true; } } };
})(window);
