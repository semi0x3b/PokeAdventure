import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createHandler } from '../api/sync.mjs';
import { memoryStore } from '../lib/sync-store.mjs';

const sources = ['core.js', 'storage.js'].map(file => fs.readFileSync(new URL('../js/' + file, import.meta.url), 'utf8'));
const NAME = '시험 수첩', PIN = '2468';
const START = Date.now();
const DEVICE = '00000000000000000001', OTHER_DEVICE = '00000000000000000002';
const KEY = 'poke-adventure:device-save:v1';
const plain = value => JSON.parse(JSON.stringify(value));
const catches = (caught = []) => ({ mode: 'catches', amount: 3, startedAt: START, id: DEVICE, caught });
const minutes = (elapsedByDevice = {}) => ({ mode: 'time', amount: 10, startedAt: START, id: DEVICE, elapsedByDevice });

function notebook(values = new Map()) {
  const window = { crypto: webcrypto, addEventListener() {}, dispatchEvent() {} };
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const context = vm.createContext({ window, localStorage, TextEncoder, CustomEvent, setTimeout });
  for (const source of sources) vm.runInContext(source, context);
  return { rules: window.GameRules, storage: window.GameStorage, values, disk: () => JSON.parse(values.get(KEY)) };
}
async function opened() {
  const h = notebook();
  await h.storage.init();
  await h.storage.authenticate('register', NAME, PIN);
  return h;
}
async function setLimit(storage, mode, amount) {
  const choice = await storage.authenticate('login', NAME, PIN, true);
  choice.start(mode, amount);
}

test('한도 칸이 없는 기존·새 수첩은 제한 없이 열리고 합쳐진다', async () => {
  const { rules, storage, disk } = await opened();
  const oldSave = disk().state;
  assert.equal(Object.hasOwn(oldSave, 'playLimit'), false);
  assert.equal(rules.playLimitReached(storage.validState(oldSave).playLimit), false);
  assert.equal(rules.playLimitReached(rules.mergeState(oldSave, oldSave).playLimit), false);
});

test('두 마리에서 세 마리째 잡으면 도달하고 같은 포획은 두 번 세지 않는다', () => {
  const { rules } = notebook();
  const before = catches([4, 7]);
  assert.equal(rules.playLimitReached(before), false);
  assert.deepEqual(plain(rules.recordPlayCatch(before, 7)), before);
  const after = rules.recordPlayCatch(before, 133);
  assert.equal(rules.playLimitReached(after), true);
  assert.deepEqual(plain(rules.mergePlayLimit(after, catches([4, 7, 133]))), plain(after));
});

test('튜토리얼에서 얻은 첫 친구는 도감에 남고, 한도는 일반 배틀 세 번째 포획에서 찬다', async () => {
  const { rules, storage, values } = await opened();
  await setLimit(storage, 'catches', 3);
  assert.equal(storage.completeCapture(25, { tutorial: true }), true);
  assert.deepEqual(plain(storage.state.caught), [25]);
  assert.equal(rules.playLimitUsed(storage.state.playLimit), 0);
  storage.completeCapture(4);
  storage.completeCapture(7);
  const reloaded = notebook(values);
  await reloaded.storage.init();
  assert.equal(rules.playLimitUsed(reloaded.storage.state.playLimit), 2);
  assert.equal(rules.playLimitReached(reloaded.storage.state.playLimit), false);
  assert.equal(reloaded.storage.completeCapture(7), false);
  assert.equal(reloaded.storage.completeCapture(1), true);
  assert.equal(rules.playLimitUsed(reloaded.storage.state.playLimit), 3);
  assert.equal(rules.playLimitReached(reloaded.storage.state.playLimit), true);
});

test('열린 수첩에서 한도를 바꾸려면 맞는 부모 비밀번호를 확인하고 한 번 골라야 한다', async () => {
  const { rules, storage, disk } = await opened();
  await setLimit(storage, 'catches', 3);
  storage.completeCapture(4);
  const before = disk();
  await assert.rejects(storage.confirmPlayLimit('0000'), /비밀번호/);
  const choice = await storage.confirmPlayLimit(PIN);
  assert.deepEqual(plain(choice.limit), { mode: 'catches', amount: 3 });
  assert.deepEqual(disk(), before);
  assert.throws(() => choice.start('time', 1441), /한도/);
  assert.deepEqual(disk(), before);

  choice.start('catches', 3);
  assert.throws(() => choice.start('none', 0), /부모님/);
  assert.equal(storage.user.name, NAME);
  assert.notEqual(storage.state.playLimit.id, before.state.playLimit.id);
  assert.equal(rules.playLimitUsed(storage.state.playLimit), 0);
  assert.deepEqual(plain(storage.state.caught), [4]);

  const stale = await storage.confirmPlayLimit(PIN);
  await storage.logout();
  assert.throws(() => stale.start('none', 0), /부모님/);
  assert.equal(storage.user, null);
});

test('599초에서 600초에 도달하며 다른 기기와 더하고 같은 기기는 큰 값만 남긴다', () => {
  const { rules } = notebook();
  const before = minutes({ [DEVICE]: 599000 });
  assert.equal(rules.playLimitReached(before), false);
  const after = rules.recordPlayTime(before, DEVICE, 1000);
  assert.equal(rules.playLimitReached(after), true);
  assert.equal(rules.playLimitUsed(rules.mergePlayLimit(after, before)), 600000);
  const handedOff = rules.mergePlayLimit(before, minutes({ [OTHER_DEVICE]: 1000 }));
  assert.equal(rules.playLimitReached(handedOff), true);
  assert.equal(rules.playLimitUsed(handedOff), 600000);
});

test('전경 구간만 이어 세고 멈추거나 중단된 구간은 건너뛴다', () => {
  const { rules } = notebook();
  const samples = [[0, 750], [750, 1000], [1000, 20000], [20000, 21000], [21000, 20000]];
  const played = samples.reduce((limit, [start, end]) => rules.recordPlayTime(limit, DEVICE, rules.playTimeDelta(start, end)), minutes());
  assert.equal(rules.playLimitUsed(played), 2000);
});

test('순서가 바뀐 진행과 초기화 기록은 새 놀이의 시작이나 해제를 되돌리지 않는다', () => {
  const { rules } = notebook();
  const first = catches([1, 4, 7]);
  const next = { ...minutes(), startedAt: START + 1 };
  const noLimit = { mode: 'none', amount: 0, startedAt: START + 2, id: DEVICE };
  for (const [a, b] of [[first, next], [next, first]]) assert.deepEqual(plain(rules.mergePlayLimit(a, b)), next);
  for (const [a, b] of [[first, noLimit], [noLimit, first]]) assert.deepEqual(plain(rules.mergePlayLimit(a, b)), noLimit);
  assert.deepEqual(plain(rules.mergeState({ resetAt: 300 }, { resetAt: 200, playLimit: first }).playLimit), first);
});

test('잘못된 한도 종류·수량·세션·기기별 값은 기기와 서버가 같은 규칙으로 거절한다', async () => {
  const { storage } = notebook();
  const handler = createHandler(() => memoryStore(), () => true);
  const invalid = [null, { ...catches(), mode: 'mixed' }, { ...catches(), amount: 0 }, { ...catches(), amount: '3' },
    { ...catches(), amount: 494 }, { ...catches(), startedAt: -1 }, { ...catches(), id: 'bad' }, catches([7, 7]),
    { ...catches(), elapsedByDevice: {} }, minutes({ bad: 100 }), minutes({ [DEVICE]: -100 }), minutes({ [DEVICE]: 600001 }),
    { ...minutes(), amount: 2.5 }, { ...minutes(), amount: 1441 }];
  for (const playLimit of invalid) {
    assert.throws(() => storage.validState({ playLimit }), /한도|포획|필드/);
    const res = { setHeader() {}, end() {} };
    await handler({ method: 'POST', body: { action: 'create', state: { playLimit } } }, res);
    assert.equal(res.statusCode, 400);
  }
});

test('놀이 시작 전에 잡은 것과 일반 저장은 세지 않고 실제 포획과 도달 상태만 새로고침 뒤에도 남는다', async () => {
  const { rules, storage, values } = await opened();
  storage.update({ caught: [25] });
  await setLimit(storage, 'catches', 3);
  storage.completeCapture(25);
  storage.update({ caught: [25, 133], yard: [25], wordsWritten: 1 }, true);
  assert.equal(rules.playLimitUsed(storage.state.playLimit), 0);
  storage.completeCapture(4);
  storage.completeCapture(7);
  storage.completeCapture(7);
  assert.equal(rules.playLimitUsed(storage.state.playLimit), 2);
  const refreshed = notebook(values);
  await refreshed.storage.init();
  refreshed.storage.completeCapture(1);
  assert.equal(rules.playLimitReached(refreshed.storage.state.playLimit), true);
  assert.deepEqual(refreshed.disk().state.playLimit.caught, [1, 4, 7]);
  assert.deepEqual(refreshed.disk().state.caught, [1, 4, 7, 25, 133]);
  const again = notebook(values);
  await again.storage.init();
  assert.equal(rules.playLimitReached(again.storage.state.playLimit), true);
});

test('시간 checkpoint는 리로드와 늦은 응답 뒤에도 남고 앞 놀이의 checkpoint는 새 놀이에 붙지 않는다', async () => {
  const { rules, storage, values } = await opened();
  await setLimit(storage, 'time', 10);
  const { id } = storage.state.playLimit;
  const stale = plain(storage.state);
  storage.addPlayTime(id, 599000);
  const refreshed = notebook(values);
  await refreshed.storage.init();
  refreshed.storage.applyRemote(stale);
  assert.equal(rules.playLimitUsed(refreshed.storage.state.playLimit), 599000);
  refreshed.storage.addPlayTime(id, 1000);
  assert.equal(rules.playLimitReached(refreshed.storage.state.playLimit), true);
  await setLimit(refreshed.storage, 'time', 10);
  refreshed.storage.addPlayTime(id, 1000);
  refreshed.storage.applyRemote(stale);
  assert.equal(rules.playLimitUsed(refreshed.storage.state.playLimit), 0);
});

test('한도는 부모 비밀번호 확인과 선택 뒤 한 번만 바뀌고, 기록 복원·초기화·새로고침은 앞 놀이를 유지한다', async () => {
  const { rules, storage, values, disk } = await opened();
  const backup = await storage.exportBackup();
  assert.throws(() => storage.update({ playLimit: catches() }), /한도/);
  await setLimit(storage, 'catches', 1);
  storage.completeCapture(25);
  await storage.importBackup(backup);
  await storage.reset(PIN);
  await storage.logout();
  const previous = disk();
  assert.equal(rules.playLimitReached(previous.state.playLimit), true);
  await assert.rejects(storage.authenticate('login', NAME, '0000', true), /비밀번호/);
  const choice = await storage.authenticate('login', NAME, PIN, true);
  assert.deepEqual(plain(choice.limit), { mode: 'catches', amount: 1 });
  assert.equal(storage.user, null);
  const refreshed = notebook(values);
  await refreshed.storage.init();
  assert.equal(refreshed.storage.user, null);
  assert.throws(() => choice.start('catches', 0), /한도/);
  assert.deepEqual(disk(), previous);

  choice.start('none', 0);
  assert.throws(() => choice.start('catches', 1), /부모님|다시/);
  assert.equal(rules.playLimitReached(storage.state.playLimit), false);
  assert.ok(disk().state.playLimit.startedAt > previous.state.playLimit.startedAt);
  const resumed = notebook(values);
  await resumed.storage.init();
  assert.equal(resumed.storage.user.name, NAME);
  assert.deepEqual(plain(resumed.storage.state.playLimit), disk().state.playLimit);
});

test('수첩 등록은 한도를 고를 때 완료하고, 가입 창이 겹쳐도 처음 등록한 놀이를 보존한다', async () => {
  const { storage, values, disk } = notebook();
  await storage.init();
  const choice = await storage.authenticate('register', NAME, PIN, true);
  const anotherTab = notebook(values);
  await anotherTab.storage.init();
  const anotherChoice = await anotherTab.storage.authenticate('register', NAME, PIN, true);
  assert.deepEqual(plain(choice.limit), { mode: 'none', amount: 0 });
  assert.equal(values.has(KEY), false);
  assert.equal(storage.user, null);
  choice.start('time', 1440);
  assert.throws(() => anotherChoice.start('none', 0), /이 이름의 수첩이 이미 있어요/);
  assert.equal(disk().state.playLimit.amount, 1440);
});

test('한도를 고르기 전에 다른 창에서 로그아웃하면 이전 비밀번호 확인으로 다시 열리지 않는다', async () => {
  const { storage, values, disk } = await opened();
  await storage.logout();
  const choice = await storage.authenticate('login', NAME, PIN, true);
  const anotherTab = notebook(values);
  await anotherTab.storage.init();
  await anotherTab.storage.authenticate('login', NAME, PIN);
  await anotherTab.storage.logout();
  const locked = disk();
  assert.throws(() => choice.start('none', 0), /다시 로그인/);
  assert.equal(storage.user, null);
  assert.deepEqual(disk(), locked);
});

test('쉬는 중에 틀린 부모 비밀번호를 입력해도 저장된 한도와 수첩은 그대로다', async () => {
  const { rules, storage, disk } = await opened();
  await setLimit(storage, 'catches', 1);
  storage.completeCapture(25);
  const before = disk();

  await assert.rejects(storage.restartPlayLimit('0000'), { message: '비밀번호가 맞지 않아요.' });

  assert.deepEqual(disk(), before);
  assert.equal(rules.playLimitReached(storage.state.playLimit), true);
});

for (const mode of ['catches', 'time']) {
  test(`${mode} 한도에 도달한 수첩을 같은 비밀번호로 다시 열면 같은 한도를 처음부터 센다`, async () => {
    const { rules, storage, values, disk } = await opened();
    storage.update({ caught: [25], wordsWritten: 1 });
    await setLimit(storage, mode, 2);
    const before = storage.state.playLimit;
    if (mode === 'catches') {
      storage.completeCapture(4);
      storage.completeCapture(7);
    } else {
      storage.addPlayTime(before.id, 120000);
    }
    assert.equal(rules.playLimitReached(storage.state.playLimit), true);
    const { playLimit: previousPlay, ...progress } = disk().state;

    assert.equal(await storage.restartPlayLimit(PIN), true);

    const reloaded = notebook(values);
    await reloaded.storage.init();
    const { playLimit: newPlay, ...sameProgress } = reloaded.disk().state;
    assert.equal(newPlay.mode, mode);
    assert.equal(newPlay.amount, previousPlay.amount);
    assert.notEqual(newPlay.id, previousPlay.id);
    assert.ok(newPlay.startedAt > previousPlay.startedAt);
    assert.equal(rules.playLimitUsed(newPlay), 0);
    assert.equal(rules.playLimitReached(newPlay), false);
    assert.deepEqual(sameProgress, progress);
    assert.equal(await reloaded.storage.restartPlayLimit(PIN), false);
    assert.equal(reloaded.disk().state.playLimit.id, newPlay.id);
  });
}

test('비밀번호를 확인하는 동안 다른 창이 한도를 새로 정하면 그 놀이를 다시 시작하지 않는다', async () => {
  const { storage, values, disk } = await opened();
  await setLimit(storage, 'catches', 1);
  storage.completeCapture(25);
  const otherTab = notebook(values);
  await otherTab.storage.init();
  const choice = await otherTab.storage.authenticate('login', NAME, PIN, true);

  const restarting = storage.restartPlayLimit(PIN);
  choice.start('time', 15);
  const latest = disk();

  assert.equal(await restarting, false);
  assert.deepEqual(disk(), latest);
});
