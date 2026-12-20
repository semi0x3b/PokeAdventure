// 비밀번호는 하루에 처음 한 번만(1.18.1, lat.md/password-once-a-day-2026-12-20.md): 같은 날·다음 날·자정, 깨진 값·옛 값, 로그아웃·다른 수첩, 탭 두 개, 놀이 한도.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const NOW = [read('js/core.js'), read('js/storage.js')];
const plain = value => JSON.parse(JSON.stringify(value));
const KEY = 'poke-adventure:device-save:v1';
const UNLOCK_KEY = 'poke-adventure:unlocked:v1';
const at = time => Date.parse(time + '+09:00');
const MORNING = at('2026-12-20T10:00:00');
const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
const NAME = '연우', PIN = '2468';

// 기기 하나: 저장소와 시계를 같이 쓰는 탭 여러 개. 한 탭이 저장하면 다른 탭에 storage 알림이 간다(브라우저와 같다).
function device(start = MORNING, values = new Map()) {
  const clock = { now: start }, tabs = [];
  function open(code = NOW) {
    const listeners = new Map();
    const self = { fire: (name, event) => listeners.get(name)?.(event) };
    const changed = key => { for (const other of tabs) if (other !== self && !other.frozen) other.fire('storage', { key }); };
    const localStorage = {
      getItem: key => values.get(key) ?? null,
      setItem(key, value) { values.set(key, String(value)); changed(key); },
      removeItem(key) { if (values.delete(key)) changed(key); },
      get length() { return values.size; },
      key: index => [...values.keys()][index] ?? null
    };
    const window = { crypto: webcrypto, addEventListener(name, fn) { listeners.set(name, fn); }, dispatchEvent() {} };
    class Clock extends Date { constructor(...args) { super(...(args.length ? args : [clock.now])); } static now() { return clock.now; } }
    const context = vm.createContext({ window, localStorage, crypto: webcrypto, Date: Clock, Intl, TextEncoder, Uint8Array, setTimeout, clearTimeout,
      CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } } });
    vm.runInContext(code[0], context); context.GameRules = window.GameRules; vm.runInContext(code[1], context);
    self.storage = window.GameStorage;
    // js/game.js 가 하는 일: 만질 때와 30초마다 잠글 때인지 보고, 잠글 때면 로그아웃한다.
    self.lockIfIdle = async () => { if (self.storage.user && self.storage.idle()) await self.storage.logout(); };
    self.use = async (flush = false) => { await self.lockIfIdle(); self.storage.touch(flush); };
    tabs.push(self);
    return self;
  }
  return {
    values, clock,
    async load(code) { const tab = open(code); await tab.storage.init(); return tab; },
    close(tab) { tabs.splice(tabs.indexOf(tab), 1); },
    // 페이지를 다시 불러온다: 있던 탭은 사라지고 새 탭이 저장소만 보고 시작한다.
    async reload(tab, code) { this.close(tab); return this.load(code); },
    unlocked: () => JSON.parse(values.get(UNLOCK_KEY) ?? 'null'),
    change(patch) { values.set(UNLOCK_KEY, JSON.stringify({ ...JSON.parse(values.get(UNLOCK_KEY)), ...patch })); }
  };
}
async function opened(start = MORNING) {
  const phone = device(start);
  const tab = await phone.load();
  await tab.storage.authenticate('register', NAME, PIN);
  return { phone, tab };
}
const who = tab => tab.storage.user?.name ?? null;

test('비밀번호로 연 날에는 5시간을 쉬었다 다시 불러와도 묻지 않고, 다음 날에는 묻는다', async () => {
  const { phone, tab } = await opened();
  assert.equal(phone.unlocked().openedDay, '2026-12-20');
  assert.doesNotMatch(phone.values.get(UNLOCK_KEY), /2468|hash|salt|pin/i, '비밀번호·해시는 남기지 않음');
  phone.clock.now += 5 * HOUR;
  await tab.lockIfIdle();
  assert.equal(who(tab), NAME, '열어 둔 화면');
  let page = await phone.reload(tab);
  assert.equal(who(page), NAME, '5시간 뒤 다시 불러오기');
  phone.clock.now = at('2026-12-20T23:59:59');
  page = await phone.reload(page);
  assert.equal(who(page), NAME, '그날 끝까지');
  phone.clock.now = at('2026-12-21T08:00:00');
  await page.lockIfIdle();
  assert.equal(who(page), null, '다음 날 열어 둔 화면');
  page = await phone.reload(page);
  assert.equal(who(page), null, '다음 날 다시 불러오기');
  assert.equal(phone.values.has(UNLOCK_KEY), false);
});

test('다시 불러오기를 거쳐도 연 날짜는 비밀번호를 넣은 날 그대로다', async () => {
  const { phone, tab } = await opened(at('2026-12-20T23:50:00'));
  phone.clock.now = at('2026-12-21T00:30:00');
  const page = await phone.reload(tab);
  await page.use(true);
  assert.equal(who(page), NAME);
  assert.equal(phone.unlocked().openedDay, '2026-12-20', '이어서 연 것은 비밀번호를 넣은 것이 아니다');
});

test('자정을 넘겨 노는 중에는 끊지 않고, 그 뒤 1시간을 쉬면 묻는다', async () => {
  const { phone, tab } = await opened(at('2026-12-20T22:00:00'));
  for (let minutes = 0; minutes < 4 * 60; minutes += 20) { phone.clock.now += 20 * MINUTE; await tab.use(); assert.equal(who(tab), NAME, new Date(phone.clock.now).toISOString()); }
  phone.clock.now += 59 * MINUTE;
  await tab.lockIfIdle();
  assert.equal(who(tab), NAME, '59분 쉼');
  phone.clock.now += MINUTE;
  await tab.lockIfIdle();
  assert.equal(who(tab), null, '1시간 쉼');
});

test('22시에 마지막으로 쓰고 자정을 넘기면 자정에 잠그고, 다시 열면 그날 하루 묻지 않는다', async () => {
  const { phone, tab } = await opened(at('2026-12-20T22:00:00'));
  phone.clock.now = at('2026-12-21T00:00:00');
  await tab.lockIfIdle();
  assert.equal(who(tab), null);
  phone.clock.now = at('2026-12-21T07:00:00');
  await tab.storage.authenticate('login', NAME, PIN);
  phone.clock.now = at('2026-12-21T21:00:00');
  assert.equal(who(await phone.reload(tab)), NAME);
});

test('날짜는 기기 시간대가 아니라 한국 시간으로 센다', async () => {
  // 협정 세계시로는 같은 12월 20일이지만 한국 시간으로는 23:00 → 다음 날 02:00.
  const { phone, tab } = await opened(Date.parse('2026-12-20T14:00:00Z'));
  phone.clock.now = Date.parse('2026-12-20T17:00:00Z');
  assert.equal(who(await phone.reload(tab)), null);
});

test('시계를 뒤로 돌리거나 값이 없거나 깨지면 같은 날이어도 잠근다', async () => {
  const { phone, tab } = await opened();
  phone.clock.now += 2 * HOUR; await tab.use(true);
  const good = phone.values.get(UNLOCK_KEY), now = phone.clock.now;
  const cases = {
    '없음': () => phone.values.delete(UNLOCK_KEY),
    '깨진 글자': () => phone.values.set(UNLOCK_KEY, '{깨짐'),
    '객체 아님': () => phone.values.set(UNLOCK_KEY, '[]'),
    '마지막 시각이 글자': () => phone.change({ lastActive: '방금' }),
    '마지막 시각이 앞날': () => phone.change({ lastActive: now + MINUTE }),
    '만료 시각 없음': () => phone.change({ expiresAt: null }),
    '연 날짜가 빈 값': () => phone.change({ openedDay: null }),
    '연 날짜가 숫자': () => phone.change({ openedDay: 20261220 }),
    '없는 날짜': () => phone.change({ openedDay: '2026-02-31' }),
    '연 날짜가 내일': () => phone.change({ openedDay: '2026-12-21' }),
    '연 날짜가 마지막으로 쓴 날보다 뒤': () => phone.change({ lastActive: now - 24 * HOUR, expiresAt: now - 23 * HOUR }),
    '다른 잠금 세대': () => phone.change({ lockVersion: 9 })
  };
  for (const [label, spoil] of Object.entries(cases)) {
    phone.values.set(UNLOCK_KEY, good); spoil();
    const page = await phone.load();
    assert.equal(who(page), null, label);
    phone.close(page);
  }
  phone.values.set(UNLOCK_KEY, good);
  phone.clock.now = now - MINUTE;
  const rewound = await phone.load();
  assert.equal(who(rewound), null, '시계를 뒤로 돌리고 다시 불러옴');
  phone.close(rewound);
  phone.values.set(UNLOCK_KEY, good);
  await tab.lockIfIdle();
  assert.equal(who(tab), null, '열어 둔 채 시계를 뒤로 돌림');
});

// 1.18.0 의 storage.js(bc2726f)를 그대로 돌린다.
function old(t) {
  try { return ['js/core.js', 'js/storage.js'].map(file => execFileSync('git', ['show', 'bc2726fc047dbd6b595030ee4869a5cca93e1f58:' + file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
  catch { t.skip('1.18.0 커밋(bc2726f)을 읽을 수 없는 체크아웃'); return null; }
}

test('1.18.0 이 남긴 값은 1시간 기준으로 읽고, 비밀번호를 넣은 뒤부터 하루 기준이다', async t => {
  const before = old(t); if (!before) return;
  for (const [minutes, name] of [[59, NAME], [60, null]]) {
    const phone = device();
    const page = await phone.load(before);
    await page.storage.authenticate('register', NAME, PIN);
    assert.equal('openedDay' in phone.unlocked(), false);
    phone.clock.now += minutes * MINUTE;
    const updated = await phone.reload(page);
    assert.equal(who(updated), name, minutes + '분');
    if (!name) continue;
    await updated.use(true);
    assert.equal('openedDay' in phone.unlocked(), false, '이어서 연 것만으로 오늘 연 것이 되지 않는다');
    phone.clock.now += HOUR;
    await updated.lockIfIdle();
    assert.equal(who(updated), null, '같은 날이어도 1시간');
    await updated.storage.authenticate('login', NAME, PIN);
    phone.clock.now += 5 * HOUR;
    assert.equal(who(await phone.reload(updated)), NAME, '비밀번호를 넣은 뒤');
  }
});

test('새 버전이 남긴 값을 1.18.0 이 읽으면 1시간 기준으로 열고 잠근다', async t => {
  const before = old(t); if (!before) return;
  for (const [minutes, name] of [[59, NAME], [60, null]]) {
    const { phone, tab } = await opened();
    phone.clock.now += minutes * MINUTE;
    const back = await phone.reload(tab, before);
    assert.equal(who(back), name, minutes + '분');
    if (!name) await back.storage.authenticate('login', NAME, PIN);
    back.storage.update({ caught: [25] });
    assert.deepEqual(plain(back.storage.state.caught), [25]);
  }
});

test('로그아웃하면 같은 날이어도 묻고, 다른 수첩을 열 때도 묻는다', async () => {
  const { phone, tab } = await opened();
  await tab.storage.logout();
  let page = await phone.reload(tab);
  assert.equal(who(page), null, '로그아웃 뒤 다시 불러오기');
  phone.clock.now += MINUTE;
  await page.storage.authenticate('register', '서아', PIN);
  await page.storage.logout();
  await page.storage.authenticate('login', NAME, PIN, false, '');
  await page.storage.logout();
  const second = page.storage.notebooks[1];
  await assert.rejects(page.storage.authenticate('login', second.name, '1111', false, second.id), /비밀번호가 맞지 않아요/);
  assert.equal(who(page), null, '오늘 열었던 수첩도 비밀번호 없이는 열리지 않는다');
  await page.storage.authenticate('login', second.name, PIN, false, second.id);
  phone.clock.now += 3 * HOUR;
  page = await phone.reload(page);
  assert.equal(who(page), '서아', '마지막에 연 수첩만 이어진다');
});

test('탭 두 개: 자정을 넘겨 한 탭에서 쓰는 동안 안 쓴 탭은 잠그지 않고, 둘 다 1시간을 쉬면 둘 다 잠근다', async () => {
  const { phone, tab: idle } = await opened(at('2026-12-20T23:00:00'));
  const used = await phone.load();
  assert.equal(who(used), NAME);
  for (let minutes = 0; minutes < 3 * 60; minutes += 10) {
    phone.clock.now += 10 * MINUTE;
    await idle.lockIfIdle(); await used.use();
    assert.deepEqual([who(used), who(idle)], [NAME, NAME], new Date(phone.clock.now).toISOString());
  }
  used.storage.update({ caught: [25] });
  assert.deepEqual(plain(idle.storage.state.caught), [25], '안 쓴 탭도 기록을 계속 따라간다');
  phone.clock.now += HOUR;
  await idle.lockIfIdle();
  assert.deepEqual([who(used), who(idle)], [null, null]);
});

test('탭 두 개(옛 값이라 1시간 기준): 한 탭에서 쓰는 동안 안 쓴 탭이 잠그지 않는다', async t => {
  const before = old(t); if (!before) return;
  const phone = device();
  const page = await phone.load(before);
  await page.storage.authenticate('register', NAME, PIN);
  const idle = await phone.reload(page), used = await phone.load();
  for (let minutes = 0; minutes < 2 * 60; minutes += 10) { phone.clock.now += 10 * MINUTE; await idle.lockIfIdle(); await used.use(); }
  assert.deepEqual([who(used), who(idle)], [NAME, NAME]);
});

test('탭 두 개: 사람이 로그아웃하면 둘 다 잠기고, 바로 다시 연 탭의 유지 값은 늦게 깨어난 탭이 지우지 않는다', async () => {
  const { phone, tab: first } = await opened();
  const second = await phone.load();
  await first.storage.logout();
  assert.deepEqual([who(first), who(second)], [null, null]);
  // 잠든 탭(storage 알림을 늦게 받음): 그 사이 다른 탭에서 로그아웃하고 비밀번호로 다시 열었다.
  await first.storage.authenticate('login', NAME, PIN);
  const asleep = await phone.load();
  asleep.frozen = true;
  await first.storage.logout();
  await first.storage.authenticate('login', NAME, PIN);
  asleep.frozen = false;
  asleep.fire('storage', { key: KEY });
  assert.equal(who(asleep), null);
  phone.clock.now += 3 * HOUR;
  assert.equal(who(await phone.reload(first)), NAME, '다시 연 탭은 그날 이어진다');
});

test('뒤로 가기로 되살아난 탭은 그 사이 다른 탭에서 로그아웃했으면 바로 잠근다', async () => {
  const { phone, tab: first } = await opened();
  const back = await phone.load();
  back.frozen = true;
  await first.storage.logout();
  assert.equal(who(back), NAME);
  back.fire('pageshow', { persisted: true });
  assert.equal(who(back), null);
});

test('탭 두 개: 자정 뒤 다른 탭에서 비밀번호로 연 날짜를 어제부터 열려 있던 탭이 덮지 않는다', async () => {
  const phone = device(at('2026-12-20T23:40:00'));
  const waiting = await phone.load(), first = await phone.load();
  await first.storage.authenticate('register', NAME, PIN);
  phone.clock.now = at('2026-12-21T00:20:00');
  await first.use();
  await waiting.storage.authenticate('login', NAME, PIN);
  assert.equal(phone.unlocked().openedDay, '2026-12-21');
  phone.clock.now += 10 * MINUTE;
  await first.use();
  assert.equal(phone.unlocked().openedDay, '2026-12-21');
});

test('띄워 둔 「정말 지울까요?」는 같은 날이어도 비밀번호를 확인한 지 1시간이 지나면 지우지 않는다', async () => {
  const { phone, tab } = await opened();
  const remove = await tab.storage.confirmRemove(PIN);
  phone.clock.now += HOUR;
  assert.equal(tab.storage.idle(), false, '수첩은 열려 있다');
  assert.throws(() => remove(), /다시 확인/);
  assert.equal(phone.values.has(KEY), true);
  (await tab.storage.confirmRemove(PIN))();
  assert.equal(phone.values.has(KEY), false);
});

test('시간 한도가 남은 채 다시 열면 남은 만큼 이어지고, 한도가 끝났으면 다시 불러와도 끝난 채다', async () => {
  const phone = device();
  const tab = await phone.load();
  (await tab.storage.authenticate('register', NAME, PIN, true)).start('time', 10);
  const play = tab.storage.state.playLimit.id;
  const left = page => page.storage.state.playLimit.amount * MINUTE - Object.values(page.storage.state.playLimit.elapsedByDevice).reduce((sum, value) => sum + value, 0);
  tab.storage.addPlayTime(play, 4 * MINUTE);
  phone.clock.now += 5 * HOUR;
  let page = await phone.reload(tab);
  assert.equal(who(page), NAME);
  assert.equal(page.storage.state.playLimit.id, play, '새 놀이를 시작하지 않는다');
  assert.equal(left(page), 6 * MINUTE);
  page.storage.addPlayTime(play, 6 * MINUTE);
  phone.clock.now += HOUR;
  page = await phone.reload(page);
  assert.equal(who(page), NAME);
  assert.equal(page.storage.state.playLimit.id, play);
  assert.equal(left(page), 0, '끝난 한도는 다시 불러와도 끝난 채');
  await assert.rejects(page.storage.restartPlayLimit('1111'), /비밀번호가 맞지 않아요/);
  assert.equal(left(page), 0);
  assert.equal(await page.storage.restartPlayLimit(PIN), true);
  assert.equal(left(page), 10 * MINUTE);
});
