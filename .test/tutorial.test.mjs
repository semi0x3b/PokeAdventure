import { loadPokemonAssets } from './load-pokemon-assets.mjs';
// 튜토리얼: 잡은 포켓몬 0마리면 지역 대신 카드 3장 → 숲에서 피카츄 첫 배틀(도망 없음) → 잡으면 caught·companions 에 25 → 지역 고르기.
// 실제 js/game.js 를 화면 출력만 메모리 요소로 바꿔 돌린다(제품 파일에는 쓰지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = process.env.GAME_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// companions: 파트너 칸(없으면 옛 단일 companion 없음). local: 이 기기 localStorage 흉내(본 안내 기억).
// sound: 소리 설정 하나(settings.sound, 2026-11-15 — 카드 읽기도 이 값만 본다). extra: 옛 계정에 남은 readAloud 등 다른 설정 값.
function harness(caught = [], { sound = false, extra = {}, companions = null, local = new Map(), holdSpeech = false, phone = false } = {}) {
  let time = 0, sequence = 0;
  const timers = new Map(), listeners = new Map(), nodes = new Map(), documentListeners = new Map();
  function schedule(callback, delay = 0) { const id = ++sequence; timers.set(id, { at: time + Math.max(0, delay), callback }); return id; }
  function removeTimer(id) { timers.delete(id); }
  // 요소 흉내: innerHTML 을 바꾸면 안쪽 요소(querySelector 결과)가 새로 생긴다. click() 은 붙은 click 처리기를 부른다.
  function element() {
    const classes = new Set(), handlers = new Map();
    let children = new Map(), html = '';
    return {
      textContent: '', dataset: {}, attributes: {}, isConnected: true, className: '', disabled: false,
      get innerHTML() { return html; }, set innerHTML(value) { html = String(value); children = new Map(); },
      style: { setProperty() {}, removeProperty() {} },
      classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value), toggle() {} },
      setAttribute(key, value) { this.attributes[key] = String(value); }, getAttribute(key) { return this.attributes[key] ?? null; }, removeAttribute(key) { delete this.attributes[key]; },
      appendChild(value) { return value; }, append() {}, remove() { this.isConnected = false; },
      querySelector(selector) { if (!children.has(selector)) children.set(selector, element()); return children.get(selector); }, querySelectorAll() { return []; },
      addEventListener(type, callback) { handlers.set(type, callback); }, removeEventListener() {}, focus() {},
      click() { handlers.get('click')?.({ target: this }); },
      getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 }; },
    };
  }
  const body = element();
  const document = {
    body, documentElement: body, hidden: false, activeElement: { focus() {} }, createElement: element,
    querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); },
    querySelectorAll() { return []; }, addEventListener(type, callback) { documentListeners.set(type, callback); }, removeEventListener() {},
  };
  const writes = [];
  const storage = {
    user: { name: '새친구' }, state: { caught: [...caught], stamps: [], companion: null, ...(companions ? { companions: [...companions], companion: companions[0] ?? null } : {}), settings: { sound, area: 'mixed', difficulty: 1, ...extra } },
    update(patch, preferences) { writes.push({ patch, preferences }); this.state = { ...this.state, ...patch, settings: { ...this.state.settings, ...(patch.settings || {}) } }; },
    completeCapture(id, options) {
      const change = window.GameRules.captureProgress(this.state, id, options);
      if (change) this.update(change.patch, change.preferences);
    },
    touch() {}, idle() { return false; },
  };
  const quiz = [
    { id: 't1', area: 'math', step: 6, prompt: '1 + 1 = ?', options: ['2', '3', '4', '5'], answer: '2' },
    { id: 't2', area: 'korean', prompt: '「가」는 어느 것?', options: ['나', '가', '다', '라'], answer: '가' },
  ];
  const media = { matches: false, addEventListener() {}, removeEventListener() {} };
  const localStorage = { getItem: key => (local.has(key) ? local.get(key) : null), setItem: (key, value) => { local.set(key, String(value)); } };
  const window = { document, localStorage, innerWidth: 390, innerHeight: 844, addEventListener(type, callback) { listeners.set(type, callback); }, removeEventListener() {}, dispatchEvent() {}, scrollTo() {}, matchMedia: query => (phone && query.includes('max-width: 720px') ? { ...media, matches: true } : media), setTimeout: schedule, clearTimeout: removeTimer };
  // 문제 읽기 기록: 읽을 문장·읽을 보기 차례와 설정에 따른 enabled 값을 남긴다.
  const reads = [], speechWaits = [];
  window.Narration = { read(question, options) { reads.push({ text: question.prompt, options: question.options, enabled: options.enabled }); return true; }, cancel() {} };
  if (holdSpeech) window.Narration.readAndWait = question => new Promise(resolve => speechWaits.push({ text: question.prompt, resolve }));
  const performance = { now: () => time };
  window.performance = performance;
  const context = vm.createContext({
    window, document, GameStorage: storage, Image: class { set src(value) { this.source = value; } }, setTimeout: schedule, clearTimeout: removeTimer, navigator: {}, performance, AbortController,
    requestAnimationFrame: callback => schedule(() => callback(time), 16), cancelAnimationFrame: removeTimer,
    getComputedStyle: () => ({ display: 'block', opacity: '1', transform: 'none' }),
    // 처음 화면·도감 알림 문구는 이 시험의 관심 밖이라 빈 그림·빈 문장으로 둔다.
    TitlePoster: { render: () => '<section class="title-scene"></section>' }, DexHint: { say: () => '' },
    TYPE_KO: { grass: '풀', fire: '불꽃', water: '물', bug: '벌레', electric: '전기' },
    // 시작 진단(1.11.0): 과목마다 정해 둔 문제 하나(정답은 첫 보기 — 키보드 1 은 맞힘, 2 는 틀림).
    QuestionBank: { pick: ({ count }) => quiz.slice(0, count), placement: ({ area }) => ({ id: 'p-' + area, area, pattern: 'p', prompt: area + ' 진단', options: ['맞음', '틀림1', '틀림2', '틀림3'], answer: '맞음' }), patternKey: question => `${question.area}:${question.pattern}`, levels: { math: [10], korean: ['자음'], english: ['알파벳'] } },
    POKEMON: [
      { id: 1, gen: 1, tier: 'normal', name: '이상해씨', types: ['grass'] }, { id: 4, gen: 1, tier: 'normal', name: '파이리', types: ['fire'] },
      { id: 7, gen: 1, tier: 'normal', name: '꼬부기', types: ['water'] }, { id: 10, gen: 1, tier: 'normal', name: '캐터피', types: ['bug'] },
      { id: 25, gen: 1, tier: 'normal', name: '피카츄', types: ['electric'] },
    ],
  });
  loadPokemonAssets(context);
  function load(relative) { vm.runInContext(fs.readFileSync(path.join(ROOT, relative), 'utf8'), context, { filename: relative }); for (const [name, value] of Object.entries(window)) if (name !== 'document') context[name] = value; }
  for (const file of ['js/core.js', 'js/pokemon-text.js', 'js/battle-view.js', 'js/adventure-motion.js', 'js/tutorial.js']) load(file);
  let source = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
  const startup = source.lastIndexOf('  title();\n'); assert.ok(startup >= 0, '실제 게임 초기 화면 계측 위치');
  source = source.slice(0, startup) + 'window.__game={setScreen,travelTo,encounter,lockSession,get partyGuideSlot(){return partyGuideSlot;},get screen(){return screen;},get battle(){return battle;},get nameOptions(){return nameOptions;},get hint(){return battleHint;},get region(){return region;},get busy(){return busy;},get popup(){return battlePopup;}};})();';
  vm.runInContext(source, context, { filename: 'js/game.js (출력만 메모리 계측)' });
  async function flush() { for (let turn = 0; turn < 8; turn++) await Promise.resolve(); }
  async function advance(duration) {
    const target = time + duration;
    while (true) {
      await flush();
      const due = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      const [id, timer] = due; timers.delete(id); time = timer.at; timer.callback();
    }
    time = target; await flush();
  }
  const press = key => listeners.get('keydown')({ key, repeat: false, target: { tagName: 'BODY', matches() { return false; } }, preventDefault() {} });
  // 화면 버튼 누르기 흉내: 게임의 document click 처리기에 closest(selector) 가 이 버튼만 돌려주는 사건을 보낸다.
  function click(selector, dataset) {
    const target = { dataset, closest: wanted => (wanted === selector ? target : null) };
    return documentListeners.get('click')({ target });
  }
  return { node:selector=>document.querySelector(selector), click, local, reads, speechWaits, game: window.__game, tutorial: window.Tutorial, main: document.querySelector('#main'), root: document.documentElement, storage, writes, advance, press, quiz };
}

test('Tutorial.needed: 로그인했고 잡은 포켓몬이 0마리일 때만 튜토리얼', () => {
  const { tutorial } = harness();
  assert.equal(tutorial.needed({ user: { name: '가' }, state: { caught: [] } }), true);
  assert.equal(tutorial.needed({ user: { name: '가' }, state: { caught: [1] } }), false);
  assert.equal(tutorial.needed({ user: null, state: { caught: [] } }), false, '로그인 전에는 판단하지 않는다(로그인 창이 먼저)');
});

// 잠긴 처음 화면(1.13.0): 수첩을 열기 전에는 처음 화면 장면만 그리고, 메뉴 카드는 수첩 고르기·비밀번호 창을 띄울 뿐 화면을 바꾸지 않는다.
test('수첩을 열기 전에는 글자 쓰기·지역·마당·도감 직접 진입도, 처음 화면 메뉴 카드도 게임을 열지 않는다',async()=>{
  for(const target of ['wordbook','regions','yard','dex']){
    const env=harness([25]);env.storage.user=null;env.game.setScreen(target);
    assert.match(env.main.innerHTML,/title-scene/);assert.doesNotMatch(env.main.innerHTML,/field-canvas|dex-entry|wordbook-pad/);
    assert.equal(env.game.screen,'title');
  }
  for(const action of ['start','wordbook','yard','dex','settings','stamps','practice']){
    const env=harness([25]);env.storage.user=null;env.game.setScreen('title');
    await env.click('[data-action]',{action});
    assert.equal(env.game.screen,'title',action);assert.doesNotMatch(env.main.innerHTML,/field-canvas|dex-entry|wordbook-pad/,action);
  }
});

test('완료된 선물 장면도 앱을 잠그면 제거되어 부모 화면을 가리지 않는다',async()=>{
 const env=harness([25]);const gift=env.node('.gift-scene');env.storage.logout=async()=>{env.storage.user=null;};
 await env.game.lockSession();assert.equal(gift.isConnected,false);assert.match(env.main.innerHTML,/title-scene/);assert.equal(env.storage.user,null);
});

test('튜토리얼 건너뛰기: 카드/캐릭터 선택에서 피카츄 한 번 등록·대표 지정·지역 이동, 설정 유지', async () => {
  for (const steps of [0, 2, 3]) {
    const h = harness([], { extra: { trainerLook: 'girl', mathMax: 20 } });
    h.game.setScreen('tutorial');
    for (let i = 0; i < steps; i++) h.main.querySelector('[data-tutorial-next]').click();
    const settings = JSON.stringify(h.storage.state.settings);
    await h.click('[data-action]', { action: 'skip-tutorial' });
    await h.advance(2000);
    assert.equal(h.game.screen, 'startLevel', '건너뛰어도 시작 단계 고르기 한 번');
    assert.deepEqual([...h.storage.state.caught], [25]);
    assert.deepEqual([...h.storage.state.companions], [25]);
    assert.equal(h.storage.state.companion, 25);
    assert.equal(JSON.stringify(h.storage.state.settings), settings);
    assert.equal(h.tutorial.needed(h.storage), false);
    const writes = h.writes.length;
    await h.click('[data-action]', { action: 'skip-tutorial' });
    assert.equal(h.writes.length, writes, '두 번 눌러도 중복 저장 없음');
    h.main.querySelector('[data-start-age="7"]').click();
    await h.advance(2000);
    assert.equal(h.game.screen, 'placement', '나이를 고르면 시작 진단');
    const [top, popup] = h.main.innerHTML.split('class="gb-card');
    assert.ok(!top.includes('placement-skip') && !top.includes('tutorial-home'), '문제 창 위쪽에는 나가는 버튼이 없다');
    assert.match(popup, /<div class="gb-run-away gb-run-away--pair"><button type="button" data-action="placement-skip">건너뛰기<\/button><button type="button" data-action="tutorial-home">처음 화면<\/button><\/div>/, '건너뛰기와 처음 화면은 문제 창 왼쪽 아래 작은 글씨 둘(1.11.3 자리, 1.12.3 「처음 화면」 추가)');
    await h.click('[data-action]', { action: 'placement-skip' });
    await h.advance(2000);
    assert.equal(h.game.screen, 'regions', '건너뛰면 지역 고르기');
    assert.deepEqual(['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => h.storage.state.settings[key]), [7, 7, 7, 7], '건너뛰기는 고른 나이를 네 과목에 그대로');
    const reopened = harness(h.storage.state.caught, { companions: h.storage.state.companions });
    assert.notEqual(reopened.game.screen, 'tutorial', '저장 기록으로 다시 열면 튜토리얼이 아님');
  }
});

test('피카츄 첫 배틀을 문제 연출 도중 건너뛰어도 남은 타이머가 지역 선택을 덮지 않는다', async () => {
  const h = harness();
  h.game.setScreen('tutorial');
  for (let i = 0; i < 3; i++) h.main.querySelector('[data-tutorial-next]').click();
  h.main.querySelector('[data-tutorial-look="girl"]').click();
  await h.advance(1500);
  h.press(String(h.game.nameOptions.indexOf('피카츄') + 1));
  await h.advance(7700);
  h.press('1');
  assert.equal(h.game.busy, true);
  await h.click('[data-action]', { action: 'skip-tutorial' });
  await h.advance(30000);
  assert.equal(h.game.screen, 'startLevel', '남은 타이머가 시작 단계 고르기를 덮지 않는다');
  assert.deepEqual([...h.storage.state.caught], [25]);
  assert.equal(h.storage.state.settings.trainerLook, 'girl');
});

// 튜토리얼에서 처음 화면으로(2026-12-12 세미 님 「튜토리얼에도 처음부터 … 버튼 만들어서 홈으로」): 전에는 「처음 화면」을 눌러도 첫 카드로 되돌아왔다.
test('튜토리얼 카드·캐릭터 고르기의 「처음 화면」은 저장 없이 처음 화면으로 나가고, 다시 들어오면 첫 카드부터', async () => {
  for (const steps of [0, 2, 3]) {
    const h = harness();
    h.game.setScreen('tutorial');
    for (let i = 0; i < steps; i++) h.main.querySelector('[data-tutorial-next]').click();
    await h.click('[data-action]', { action: 'nav-back' });
    await h.advance(2000);
    assert.equal(h.game.screen, 'title', `카드 ${steps}장 뒤`);
    assert.match(h.main.innerHTML, /title-scene/);
    assert.deepEqual([...h.storage.state.caught], []);
    assert.equal(h.writes.length, 0, '나가면서 저장하지 않는다');
    h.game.setScreen('regions');
    assert.equal(h.game.screen, 'tutorial', '처음 화면에서 어디로 가든 튜토리얼부터');
    assert.match(h.main.innerHTML, /data-step="1"/, '첫 카드부터');
    h.game.setScreen('title');
    assert.equal(h.game.screen, 'tutorial', '처음 화면은 나온 그 한 번만 그대로 둔다');
  }
});

test('피카츄 첫 배틀의 「처음 화면」은 하던 배틀을 버리고 나가며, 다시 들어와 잡아도 피카츄는 한 번만 저장된다', async () => {
  const h = harness();
  const startBattle = async () => {
    h.game.setScreen('tutorial');
    for (let i = 0; i < 3; i++) h.main.querySelector('[data-tutorial-next]').click();
    h.main.querySelector('[data-tutorial-look="girl"]').click();
    await h.advance(1500);
    assert.equal((h.main.innerHTML.match(/class="gb-run-away" type="button" data-action="tutorial-home">처음 화면</g) || []).length, 1, '그림자 창 왼쪽 아래 글씨 하나');
    h.press(String(h.game.nameOptions.indexOf('피카츄') + 1));
    await h.advance(7700);
    assert.equal(h.game.battle.phase, 'question');
  };
  await startBattle();
  h.press('1');
  assert.equal(h.game.busy, true, '문제 연출 도중');
  await h.click('[data-action]', { action: 'tutorial-home' });
  await h.advance(30000);
  assert.equal(h.game.screen, 'title', '남은 타이머가 처음 화면을 덮지 않는다');
  assert.equal(h.game.battle, null);
  assert.deepEqual([...h.storage.state.caught], [], '피카츄를 주지 않는다');
  await startBattle();
  h.press('1');
  await h.advance(3800);
  h.press('2');
  await h.advance(3800 + 9700);
  assert.equal(h.game.battle.phase, 'caught');
  assert.doesNotMatch(h.main.innerHTML, /class="gb-run-away"/, '잡은 뒤에는 창 아래 작은 글씨가 없다');
  assert.deepEqual([...h.storage.state.caught], [25]);
  assert.equal(h.writes.filter(write => write.patch.caught).length, 1, '포획 저장은 한 번');
});

// 2026-12-12 세미 님 「잡았다 카드·나이 고르기·시작 진단에도 처음 화면 버튼」: 피카츄를 잡은 뒤 단계 어디서나 처음 화면으로 나갈 수 있고,
// 나가도 피카츄는 그대로, 과목 나이는 저장하지 않으며, 다시 들어오면 나이 고르기부터 한다.
test('피카츄를 잡은 뒤 단계(잡았다 카드·나이 고르기·시작 진단·결과)의 「처음 화면」은 저장 없이 나가고, 다시 들어오면 나이 고르기부터', async () => {
  const h = harness();
  h.game.setScreen('tutorial');
  await h.click('[data-action]', { action: 'skip-tutorial' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'startLevel');
  const writes = h.writes.length;
  const leftToTitle = async (action, from) => {
    await h.click('[data-action]', { action });
    await h.advance(30000);
    assert.equal(h.game.screen, 'title', from + ': 처음 화면으로 나가고 남은 타이머가 덮지 않는다');
    assert.deepEqual([...h.storage.state.caught], [25], from + ': 피카츄는 그대로');
    assert.equal(h.writes.length, writes, from + ': 저장 없음');
    h.game.setScreen('title');
    assert.equal(h.game.screen, 'title', from + ': 처음 화면을 다시 그려도 그대로 둔다');
    h.game.setScreen('regions');
    assert.equal(h.game.screen, 'startLevel', from + ': 「모험 시작」을 누르면 나이 고르기부터');
  };
  await leftToTitle('nav-back', '나이 고르기');

  h.main.querySelector('[data-start-age="6"]').click();
  await h.advance(2000);
  assert.equal(h.game.screen, 'placement');
  h.press('1');
  await h.advance(2000);
  await leftToTitle('tutorial-home', '시작 진단 문제');

  h.main.querySelector('[data-start-age="8"]').click();
  await h.advance(2000);
  for (let turn = 0; turn < 12 && h.game.screen === 'placement'; turn++) { h.press('1'); await h.advance(2000); }
  assert.equal(h.game.screen, 'placementResult');
  assert.match(h.main.innerHTML, /data-guide="placement" data-from="start"/, '결과 화면은 시작 진단임을 표시해 왼쪽 위 「처음 화면」을 보인다(css/tutorial.css)');
  await leftToTitle('nav-back', '진단 결과');
  h.game.setScreen('placementResult');
  assert.equal(h.game.screen, 'startLevel', '버린 진단 결과는 다시 열리지 않는다');
  assert.deepEqual(['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => h.storage.state.settings[key]), [undefined, undefined, undefined, undefined], '과목 나이는 정해지지 않은 채');
});

test('놀이 한도에 닿은 뒤 시작 진단의 「처음 화면」은 처음 화면이 아니라 쉼 화면으로 간다', async () => {
  const h = harness();
  h.game.setScreen('tutorial');
  await h.click('[data-action]', { action: 'skip-tutorial' });
  await h.advance(2000);
  h.main.querySelector('[data-start-age="6"]').click();
  await h.advance(2000);
  assert.equal(h.game.screen, 'placement');
  h.storage.state.playLimit = { mode: 'catches', amount: 1, startedAt: 1, id: 'a'.repeat(20), caught: [1] };
  await h.click('[data-action]', { action: 'tutorial-home' });
  await h.advance(30000);
  assert.equal(h.game.screen, 'rest');
});

test('피카츄 잡았다 카드의 보조 버튼 「처음 화면」: 「모험 떠나기」 아래 하나, 누르면 처음 화면', async () => {
  const h = harness();
  h.game.setScreen('tutorial');
  for (let i = 0; i < 3; i++) h.main.querySelector('[data-tutorial-next]').click();
  h.main.querySelector('[data-tutorial-look="girl"]').click();
  await h.advance(1500);
  h.press(String(h.game.nameOptions.indexOf('피카츄') + 1));
  await h.advance(7700);
  h.press('1');
  await h.advance(3800);
  h.press('2');
  await h.advance(3800 + 9700);
  assert.equal(h.game.battle.phase, 'caught');
  assert.match(h.main.innerHTML, /<div class="gb-result-actions"><button class="gb-button" data-action="regions"[^>]*>[^]*?모험 떠나기<\/span><\/button><button class="gb-button is-secondary" data-action="tutorial-home"[^>]*>[^]*?처음 화면<\/span><\/button><\/div>/);
  const writes = h.writes.length;
  await h.click('[data-action]', { action: 'tutorial-home' });
  await h.advance(30000);
  assert.equal(h.game.screen, 'title');
  assert.equal(h.game.battle, null);
  assert.deepEqual([...h.storage.state.caught], [25]);
  assert.equal(h.writes.length, writes, '나가면서 더 저장하지 않는다');
});

test('설정에서 연 다시 진단과 과목 나이를 정한 수첩에는 「처음 화면」으로 나가기가 없다', async () => {
  const h = harness([25, 1], { companions: [25], extra: { mathAge: 6, koreanAge: 7, englishAge: 5, creativeAge: 8 } });
  h.game.setScreen('regions');
  await h.click('[data-action]', { action: 'placement-open' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'placement');
  assert.doesNotMatch(h.main.innerHTML, /tutorial-home|gb-run-away--pair/);
  await h.click('[data-action]', { action: 'tutorial-home' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'placement', '눌린 것처럼 와도 그대로');
  for (let turn = 0; turn < 20 && h.game.screen === 'placement'; turn++) { h.press('1'); await h.advance(2000); }
  assert.equal(h.game.screen, 'placementResult');
  assert.match(h.main.innerHTML, /data-guide="placement" data-from="settings"/);
  await h.click('[data-action]', { action: 'nav-back' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'placementResult', '「이전」이 와도 그대로(막대는 숨겨져 있다)');
  assert.equal(h.writes.length, 0);
});

test('「처음 화면」으로 나가기는 일반 배틀·기존 수첩에서는 아무 일도 하지 않는다', async () => {
  const regular = harness([1]);
  regular.game.encounter(false);
  await regular.advance(1500);
  await regular.click('[data-action]', { action: 'tutorial-home' });
  assert.equal(regular.game.screen, 'battle');
  assert.notEqual(regular.game.battle, null);
});

test('튜토리얼 건너뛰기는 일반 배틀·기존 수첩·로그인 전에는 피카츄를 지급하지 않는다', async () => {
  const existing = harness([1]);
  await existing.click('[data-action]', { action: 'skip-tutorial' });
  assert.deepEqual([...existing.storage.state.caught], [1]);
  const guest = harness();
  guest.storage.user = null;
  await guest.click('[data-action]', { action: 'skip-tutorial' });
  assert.deepEqual([...guest.storage.state.caught], []);
  const regular = harness();
  regular.game.encounter(false);
  await regular.advance(1500);
  assert.equal(regular.game.battle.tutorial, false);
  await regular.click('[data-action]', { action: 'skip-tutorial' });
  assert.deepEqual([...regular.storage.state.caught], []);
});

test('카드 3장: 피카츄 3D 앞모습, 글 두 줄, 「다음」 버튼 하나, 기존 아이콘·볼 그림만, 이모지 없음', () => {
  const { tutorial } = harness();
  assert.equal(tutorial.CARDS.length, 3);
  for (let step = 0; step < 3; step++) {
    const html = tutorial.render(step);
    assert.match(html, /https:\/\/raw\.githubusercontent\.com\/PokeAPI\/sprites\/master\/sprites\/pokemon\/versions\/generation-viii\/brilliant-diamond-shining-pearl\/25\.webp/);
    assert.equal((html.match(/<button/g) || []).length, 1, '버튼은 「다음」 하나');
    assert.match(html, /data-tutorial-next>다음</);
    assert.ok(html.includes(tutorial.CARDS[step].title) && html.includes(tutorial.CARDS[step].text));
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u, '이모지 없음');
    assert.doesNotMatch(html, /<svg|<canvas/, '그림을 새로 그리지 않는다');
    for (const [, name] of html.matchAll(/icon-([a-z-]+)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'img/art/icons', name + '.png')), name);
    for (const [, source] of html.matchAll(/src="([^"]+)"/g)) if (!source.startsWith('https://')) assert.ok(fs.existsSync(path.join(ROOT, source)), source);
  }
});

test('소리가 켜져 있으면 카드마다 문장을 읽고, 꺼져 있으면 읽지 않는다(옛 readAloud 값은 보지 않는다)', () => {
  for (const [sound, extra] of [[true, {}], [false, {}], [true, { readAloud: false }], [false, { readAloud: true }]]) {
    const h = harness([], { sound, extra });
    h.game.setScreen('regions');
    h.main.querySelector('[data-tutorial-next]').click();
    h.main.querySelector('[data-tutorial-next]').click();
    assert.deepEqual(h.reads.map(entry => entry.text), [...h.tutorial.CARDS].map(card => card.title.replace(/\n/g, ' ') + ' ' + card.text), '카드마다 한 번, 큰 글씨와 짧은 줄을 함께');
    assert.ok(h.reads.every(entry => entry.enabled === sound), `소리 ${sound}·옛 값 ${JSON.stringify(extra)} → 읽기 ${sound}`);
  }
});

test('0마리면 처음 화면·글자 쓰기·도감·마당 어디로 가려 해도 튜토리얼부터(가입·로그인 직후 바로)', async () => {
  for (const next of ['title', 'wordbook', 'dex', 'yard', 'regions', 'field']) {
    const h = harness([]);
    h.game.setScreen(next);
    assert.equal(h.game.screen, 'tutorial', next);
  }
});

test('잡은 포켓몬이 1마리 이상이고 단계를 정한 계정은 지역 고르기 그대로', async () => {
  const h = harness([1], { extra: { mathAge: 6, koreanAge: 6, englishAge: 6, creativeAge: 6 } });
  h.game.setScreen('regions');
  assert.equal(h.game.screen, 'regions');
  await h.game.travelTo('regions', 'travel');
  assert.equal(h.game.screen, 'regions');
});

test('0마리: 지역 대신 카드 3장 → 숲에서 피카츄 첫 배틀 → 오답에도 도망 없음 → 잡으면 caught·대표 25 → 「모험 떠나기」로 지역', async () => {
  const h = harness([]);
  await h.game.travelTo('regions', 'travel');
  assert.equal(h.game.screen, 'tutorial', '가입 직후·모험 시작의 지역 이동이 튜토리얼로 바뀐다');
  // 장면은 처음 한 번만 그리고(innerHTML 그대로), 「다음」에서는 카드 글만 바꾼다(깜빡임 없이 대화만 넘어감).
  const scene = h.main.innerHTML;
  for (let step = 1; step <= 3; step++) {
    assert.equal(h.main.innerHTML, scene, `카드 ${step}: 장면을 다시 그리지 않는다`);
    assert.equal(h.main.querySelector('.tutorial-screen').dataset.step, String(step));
    assert.equal(h.main.querySelector('.tutorial-screen').querySelector('.tutorial-title').textContent, h.tutorial.CARDS[step - 1].title);
    h.main.querySelector('[data-tutorial-next]').click();
  }
  // 셋째 카드 뒤 캐릭터 고르기: 고르기 전에는 배틀로 가지 않고, 여자를 고르면 settings.trainerLook 에 저장·<html data-trainer-look> 반영.
  assert.equal(h.game.screen, 'tutorial');
  assert.match(h.main.innerHTML, /data-guide="look"/);
  assert.equal(h.root.dataset.trainerLook, 'boy', '고르기 전에는 남자');
  h.main.querySelector('[data-tutorial-look="girl"]').click();
  h.main.querySelector('[data-tutorial-look="boy"]').click();
  assert.equal(h.storage.state.settings.trainerLook, 'girl', '처음 누른 하나만');
  assert.ok(h.writes.some(entry => entry.patch.settings?.trainerLook === 'girl' && entry.preferences === true), '설정 저장(바꾼 시각 포함)');
  assert.equal(h.root.dataset.trainerLook, 'girl');
  assert.equal(h.game.screen, 'battle', '캐릭터를 고르면 필드 없이 바로 배틀');
  assert.equal(h.game.region, 'forest');
  assert.equal(h.game.battle.pokemon.id, 25);
  assert.equal(h.game.battle.tutorial, true);
  assert.equal(h.game.battle.gold, false);
  assert.equal(h.game.battle.total, 2, '일반 볼·문제 2개');
  assert.equal(h.game.battle.method, 'feed', '트레이너뿐: 묻지 않고 먹이 주기(열매)');
  await h.advance(1500);
  assert.equal(h.game.popup, true, '그림자 퀴즈 팝업');
  assert.match(h.main.innerHTML, /class="gb-status gb-status--enemy gb-status--heart"/, '그림자 단계부터 상대 칸은 마음 막대');
  assert.doesNotMatch(h.main.innerHTML, /gb-hp--enemy/, 'HP 막대가 아님');
  assert.equal(h.game.hint, '', '그림자 팝업에 안내 글은 없다(보기가 톡톡 반짝이는 움직임으로 대신)');

  const right = h.game.nameOptions.indexOf('피카츄');
  const wrong = [0, 1, 2, 3].filter(index => index !== right);
  for (const index of wrong) { h.press(String(index + 1)); await h.advance(50); }
  assert.equal(h.game.battle.hearts, 3, '그림자 오답 세 번에도 HP 그대로');
  assert.equal(h.game.battle.phase, 'silhouette');
  assert.equal(h.game.popup, true, '팝업은 그대로 두고 보기만 잠근다');
  h.press(String(right + 1));
  await h.advance(7700);
  assert.equal(h.game.battle.phase, 'question');
  assert.equal(h.game.popup, true);
  assert.equal(h.game.hint, '', '문제 팝업에는 튜토리얼 안내가 없다');

  for (const index of [1, 2, 3]) { h.press(String(index + 1)); await h.advance(50); }
  assert.equal(h.game.battle.hearts, 3, '문제 오답 세 번에도 HP 그대로');
  assert.equal(h.game.busy, false, '피격 연출 없이 바로 다시 고른다');
  h.press('1');
  await h.advance(3800);
  assert.equal(h.game.battle.index, 1);
  h.press('2');
  await h.advance(3800 + 9700);
  assert.equal(h.game.battle.phase, 'caught', '마지막 문제 뒤 자동으로 던져 잡는다');
  assert.deepEqual([...h.storage.state.caught], [25]);
  assert.deepEqual([...h.storage.state.companions], [25]);
  assert.equal(h.storage.state.companion, 25, '동행 대표가 피카츄');
  assert.match(h.main.innerHTML, /data-action="regions"[^]*모험 떠나기/, '잡았다 화면 버튼은 「모험 떠나기」');
  assert.doesNotMatch(h.main.innerHTML, /data-action="back-field"/);

  h.game.setScreen('regions');
  assert.equal(h.game.screen, 'startLevel', '잡은 뒤에는 시작 단계 고르기 한 번');
  h.main.querySelector('[data-start-age="8"]').click();
  await h.advance(2000);
  assert.equal(h.game.screen, 'placement', '고르면 시작 진단');
  h.game.setScreen('placementResult');
  assert.equal(h.game.screen, 'placement', '진단 중에는 결과 화면으로 건너가지 않는다');
  for (let turn = 0; turn < 12 && h.game.screen === 'placement'; turn++) { h.press('1'); await h.advance(2000); }
  assert.equal(h.game.screen, 'placementResult', '8세에서 다 맞히면 과목마다 한 문제로 끝');
  await h.click('[data-action]', { action: 'placement-apply' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'regions', '「이대로 시작」 뒤 지역 고르기');
  assert.deepEqual(['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => h.storage.state.settings[key]), [8, 8, 8, 8]);
});

// 시작 진단(1.11.0 세미 님, lat.md/placement-1.11.0-2026-12-04.md): 과목마다 계단식, 결과에서 − + 로 바꾸고 「이대로 시작」에 저장.
// 화면에 나오면 안 되는 수학 단계 말(2026-12-21 세미 님 「그냥 나이만 남겨」).
const STEP_WORDS = /가르기|모으기|10 만들기|\d+까지|한 단계|세에서|subject-step/;
test('시작 진단: 틀리면 한 살(수학은 안에서 한 단계)씩 내려 최대 3문제, 결과 − + 로 바꿔 저장, 자동 조절 기록 비움, 진단 문제는 기록에 안 남김', async () => {
  const h = harness([25], { companions: [25] });
  h.local.set('pokemon-adventure:subject-results:새친구', JSON.stringify({ math: [1, 1, 1] }));
  h.game.setScreen('regions');
  assert.equal(h.game.screen, 'startLevel');
  h.game.setScreen('placement');
  assert.equal(h.game.screen, 'startLevel', '진단 상태 없이(새로 고침 등) 진단 화면이면 시작 단계부터 다시');
  h.main.querySelector('[data-start-age="7"]').click();
  await h.advance(2000);
  const asked = [];
  for (let turn = 0; turn < 20 && h.game.screen === 'placement'; turn++) {
    asked.push(h.main.innerHTML.match(/data-question-id="([^"]+)"/)?.[1]);
    // 수학은 다 틀림(50까지 → 30까지 → 20까지), 한글·영어·창의력은 다 맞힘(7 → 8, 창의력도 8).
    h.press(asked[asked.length - 1] === 'p-math' ? '2' : '1');
    await h.advance(2000);
  }
  assert.deepEqual(asked, ['p-math', 'p-math', 'p-math', 'p-korean', 'p-korean', 'p-english', 'p-english', 'p-creative', 'p-creative']);
  assert.equal(h.game.screen, 'placementResult');
  assert.match(h.main.innerHTML, /이렇게 시작해 볼까요\?/);
  assert.doesNotMatch(h.main.innerHTML, /placement-keep/, '처음 진단에는 「바꾸지 않기」 없음');
  assert.match(h.main.innerHTML, /수학<\/span>6세<\/output>/);
  assert.match(h.main.innerHTML, /한글<\/span>8세<\/output>/);
  assert.doesNotMatch(h.main.innerHTML, STEP_WORDS);
  await h.click('button[data-placement-age]', { placementAge: 'math', step: '1' });
  assert.match(h.main.innerHTML, /수학<\/span>7세<\/output>/, '− + 로 한 살 바꾼다');
  await h.click('button[data-placement-age]', { placementAge: 'korean', step: '1' });
  assert.match(h.main.innerHTML, /한글<\/span>8세<\/output>/, '8세 위로는 안 오른다');
  assert.equal(h.writes.length, 0, '「이대로 시작」 전에는 저장하지 않는다');
  await h.click('[data-action]', { action: 'placement-apply' });
  await h.advance(2000);
  assert.equal(h.game.screen, 'regions');
  assert.deepEqual(['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => h.storage.state.settings[key]), [7, 8, 8, 8]);
  assert.equal(h.storage.state.settings.mathStep, 6, '수학은 고른 나이의 첫 단계도 저장한다');
  assert.deepEqual(JSON.parse(h.local.get('pokemon-adventure:subject-results:새친구')), { math: [], korean: [], english: [], creative: [] }, '새 나이에서 10문제 뒤 다시 판단');
  assert.equal(h.local.has('pokemon-adventure:recent-questions:새친구'), false, '진단 문제는 최근 문제 기록에 안 남김');
  assert.equal(h.local.has('pokemon-adventure:review-questions:새친구'), false, '틀린 진단 문제는 다시 풀기에 안 넣음');
  h.game.setScreen('regions');
  assert.equal(h.game.screen, 'regions', '저장한 뒤에는 시작 단계가 다시 뜨지 않는다');
  h.game.setScreen('placementResult');
  assert.equal(h.game.screen, 'title', '끝난 진단 결과 화면은 다시 열리지 않는다');
});

test('설정에서 다시 진단: 지금 나이에서 출발, 「그만하기」·「바꾸지 않기」는 아무것도 안 바꾸고 돌아간다', async () => {
  const ages = { mathAge: 6, koreanAge: 7, englishAge: 5, creativeAge: 8 };
  for (const leave of ['placement-skip', 'placement-keep']) {
    const h = harness([25, 1], { companions: [25], extra: ages });
    h.game.setScreen('regions');
    await h.click('[data-action]', { action: 'placement-open' });
    await h.advance(2000);
    assert.equal(h.game.screen, 'placement');
    assert.match(h.main.innerHTML, /그만하기/);
    if (leave === 'placement-keep') {
      for (let turn = 0; turn < 20 && h.game.screen === 'placement'; turn++) { h.press('1'); await h.advance(2000); }
      assert.equal(h.game.screen, 'placementResult');
      assert.match(h.main.innerHTML, /이렇게 바꿔 볼까요\?/);
      assert.match(h.main.innerHTML, /수학<\/span>7세<\/output>/, '결과 나이만 보인다(안에서는 20까지 → 30까지 → 50까지)');
      assert.match(h.main.innerHTML, /한글<\/span>8세<\/output>/);
      assert.doesNotMatch(h.main.innerHTML, STEP_WORDS);
    }
    await h.click('[data-action]', { action: leave });
    await h.advance(2000);
    assert.equal(h.game.screen, 'regions', '연 화면으로 돌아간다');
    assert.equal(h.writes.length, 0, leave + ': 저장 없음');
  }
});

test('다시 맞추기에서 나이는 같고 단계만 달라져도 저장하고, + 뒤 − 로 돌아오면 맞춘 단계로 돌아온다', async () => {
  const five = { mathAge: 5, koreanAge: 5, englishAge: 5, creativeAge: 5 };
  // 5세 3단계에서 출발해 틀리고 2단계에서 맞힘 → 2단계. 5세의 첫 단계도 마지막 단계도 아니라서 어느 규칙으로 돌아왔는지 갈린다.
  const settle = async presses => {
    const h = harness([25, 1], { companions: [25], extra: { ...five, mathStep: 3 } });
    h.game.setScreen('regions');
    await h.click('[data-action]', { action: 'placement-open' });
    await h.advance(2000);
    const answers = ['2', '1'];
    let math = 0;
    for (let turn = 0; turn < 20 && h.game.screen === 'placement'; turn++) {
      const asked = h.main.innerHTML.match(/data-question-id="([^"]+)"/)?.[1];
      h.press(asked === 'p-math' ? answers[math++] : '2');
      await h.advance(2000);
    }
    assert.equal(h.game.screen, 'placementResult');
    assert.match(h.main.innerHTML, /수학<\/span>5세<\/output>/);
    for (const step of presses) await h.click('button[data-placement-age]', { placementAge: 'math', step: String(step) });
    const shown = h.main.innerHTML.match(/수학<\/span>(\d)세<\/output>/)[1];
    await h.click('[data-action]', { action: 'placement-apply' });
    await h.advance(2000);
    return [Number(shown), h.storage.state.settings.mathAge, h.storage.state.settings.mathStep];
  };
  assert.deepEqual(await settle([]), [5, 5, 2], '보이는 나이는 그대로여도 단계는 3 → 2 로 저장된다');
  assert.deepEqual(await settle([-1]), [5, 5, 2], '5세에서 − 는 아무 일도 없다');
  assert.deepEqual(await settle([1]), [6, 6, 4]);
  assert.deepEqual(await settle([1, 1, -1]), [6, 6, 5], '맞춘 나이가 아니면 앞 나이의 마지막 단계');
  assert.deepEqual(await settle([1, -1]), [5, 5, 2], '맞춘 나이로 돌아오면 마지막 단계(3)가 아니라 맞춘 단계');
  assert.deepEqual(await settle([1, 1, 1, -1, -1, -1]), [5, 5, 2]);
});

test('설정: 이미 고른 나이를 다시 눌러도 안의 단계가 처음으로 돌아가지 않고, 일곱 단계 어디서도 단계 이름이 보이지 않는다', async () => {
  const ageOf = [5, 5, 5, 6, 6, 7, 8];
  for (let mathStep = 1; mathStep <= 7; mathStep++) {
    const age = ageOf[mathStep - 1];
    const h = harness([1, 4], { extra: { mathAge: age, koreanAge: 5, englishAge: 6, creativeAge: 7, mathStep } });
    h.game.setScreen('title');
    await h.click('[data-action]', { action: 'settings' });
    const html = () => h.node('#modal-root').innerHTML;
    assert.match(html(), new RegExp(`수학 ${age}세 · 한글 5세 · 영어 6세 · 창의력 7세`));
    assert.match(html(), new RegExp(`수학</span>${age}세</output>`));
    assert.doesNotMatch(html(), STEP_WORDS);
    assert.equal(/aria-label="수학 한 살 쉽게" disabled/.test(html()), age === 5, '5세에서만 − 가 꺼진다');
    assert.equal(/aria-label="수학 한 살 어렵게" disabled/.test(html()), age === 8);
    for (let press = 0; press < 2; press++) await h.click('button[data-age]', { age: String(age) });
    assert.equal(h.storage.state.settings.mathStep, mathStep, `${age}세를 다시 눌러도 ${mathStep}단계 그대로`);
    assert.match(html(), new RegExp(`<span class="setting-more-note">모두 ${age}세</span>`));
    assert.doesNotMatch(html(), STEP_WORDS);
  }
});

// 보기 번호(2026-11-14 사용자 「보기에 번호가 안 써져 있다. 읽어 주긴 하는데」): game.js answerButtons 가 버튼마다 번호(.gb-answer-no)를 하나씩 붙이고,
// 번호 = data-answer + 1 = aria-keyshortcuts, 차례는 문제 읽기에 넘긴 보기 차례(js/narration.js 가 「N번」을 붙이는 차례)와 같다. 키보드 N 은 번호 N 보기를 고른다.
// 화면 배치(2×2·한 줄 꼴)와 겹침은 .test/option-numbers-browser.mjs 가 본다.
test('보기 번호: 버튼마다 번호 하나(1~4), data-answer·aria-keyshortcuts·읽는 보기 차례와 같고, 키보드 N 이 번호 N 보기를 고른다(잠긴 보기도 번호 그대로)', async () => {
  const h = harness([], { sound: true });
  await h.game.travelTo('regions', 'travel');
  for (let step = 1; step <= 3; step++) h.main.querySelector('[data-tutorial-next]').click();
  h.main.querySelector('[data-tutorial-look="boy"]').click();
  await h.advance(1500);
  assert.equal(h.game.popup, true, '그림자 퀴즈 팝업');
  const buttons = () => [...h.main.innerHTML.matchAll(/<button class="gb-answer[^"]*" data-answer="(\d)" aria-keyshortcuts="(\d)"[^>]*>(.*?)<\/button>/g)].map(([whole, answer, key, inside]) => ({
    answer: Number(answer), key: Number(key), disabled: /\sdisabled>/.test(whole.slice(0, whole.indexOf('>') + 1)),
    numbers: [...inside.matchAll(/<span class="gb-answer-no" aria-hidden="true">([^<]*)<\/span>/g)].map(match => match[1]),
    label: inside.match(/<span class="gb-answer-label[^"]*"[^>]*>([^<]*)<\/span>/)?.[1]
  }));
  let shown = buttons();
  assert.equal(shown.length, 4, '보기 넷');
  assert.deepEqual(shown.map(button => button.answer), [0, 1, 2, 3], 'DOM 순서 = data-answer');
  assert.deepEqual(shown.map(button => button.key), [1, 2, 3, 4], 'aria-keyshortcuts 1~4');
  assert.deepEqual(shown.map(button => button.numbers), [['1'], ['2'], ['3'], ['4']], '버튼마다 번호 하나, data-answer + 1');
  const read = h.reads.filter(entry => entry.options?.length).at(-1);
  assert.deepEqual(shown.map(button => button.label), [...read.options], '화면 번호 차례 = 읽는 보기 차례(N번)');
  // 틀린 보기를 번호로 누르면 그 보기가 잠기고, 잠긴 보기도 번호는 그대로다. 맞는 보기를 번호로 누르면 정답.
  const right = shown.find(button => button.label === h.game.battle.pokemon.name);
  const wrong = shown.find(button => button !== right);
  h.press(wrong.numbers[0]);
  await h.advance(50);
  assert.deepEqual([...h.game.battle.wrong], [wrong.label], `키보드 ${wrong.numbers[0]} = ${wrong.numbers[0]}번 보기`);
  shown = buttons();
  assert.deepEqual(shown.filter(button => button.disabled).map(button => button.numbers), [wrong.numbers], '잠긴 보기도 번호가 남는다');
  assert.deepEqual(shown.map(button => button.numbers), [['1'], ['2'], ['3'], ['4']]);
  h.press(right.numbers[0]);
  assert.notEqual(h.game.battle.phase, 'silhouette', `키보드 ${right.numbers[0]} 로 ${right.label} 정답`);
});

test('캐릭터 고르기 장면: 남자·여자 앞모습 그림 버튼 둘(그림 파일 있음), 제목 한 줄, 이모지 없음', () => {
  const { tutorial } = harness();
  const html = tutorial.renderPick();
  assert.deepEqual([...html.matchAll(/data-tutorial-look="(\w+)"/g)].map(match => match[1]), ['boy', 'girl']);
  assert.equal((html.match(/<button/g) || []).length, 2, '버튼은 그림 둘뿐');
  for (const [, source] of html.matchAll(/src="([^"]+)"/g)) if (!source.startsWith('https://')) assert.ok(fs.existsSync(path.join(ROOT, source)), source);
  assert.match(html, /같이 모험할 캐릭터를 골라 줘!/);
  assert.doesNotMatch(html, /\p{Extended_Pictographic}/u, '이모지 없음');
  for (const look of ['boy', 'girl']) {
    for (const file of [`img/field-tiles/trainer-${look}.png`, `img/art/trainer-back-${look}.webp`, `img/art/trainer-front-${look}.webp`]) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
  }
});

test('설정 창 캐릭터 버튼: 누르면 바꾸고 저장, 고른 적 없는 계정은 남자', async () => {
  const h = harness([25]);
  assert.equal(h.root.dataset.trainerLook, 'boy', '고른 적 없는 계정은 남자');
  await h.click('[data-action]', { action: 'settings' });
  await h.click('button[data-trainer-look]', { trainerLook: 'girl' });
  assert.equal(h.storage.state.settings.trainerLook, 'girl');
  assert.equal(h.root.dataset.trainerLook, 'girl');
  await h.click('button[data-trainer-look]', { trainerLook: 'boy' });
  assert.equal(h.storage.state.settings.trainerLook, 'boy');
  assert.equal(h.root.dataset.trainerLook, 'boy');
});

// ---------- 같이 다닐 친구 안내: 잡은 포켓몬이 3마리가 되면 한 번, 카드 한 장 → 도감 파트너 칸이 금빛으로 톡톡 ----------
const GUIDE_KEY = 'pokemon-adventure:party-guide:새친구';
const guided = html => [...html.matchAll(/class="party-slot[^"]*\bis-guided\b[^"]*" data-party-slot="(\d)"/g)].map(match => Number(match[1]));
// 2마리(튜토리얼 피카츄 + 이상해씨)에서 숲 배틀 하나를 잡아 3마리가 된 잡았다 화면까지.
async function catchThird(options = {}) {
  const h = harness([25, 1], { companions: [25], ...options });
  h.game.encounter(false);
  await h.advance(1500);
  assert.equal(h.game.screen, 'battle');
  assert.equal(h.game.battle.tutorial, false);
  h.press(String(h.game.nameOptions.indexOf(h.game.battle.pokemon.name) + 1));
  await h.advance(7700);
  h.press(String(h.quiz[0].options.indexOf(h.quiz[0].answer) + 1));
  await h.advance(3800);
  h.press(String(h.quiz[1].options.indexOf(h.quiz[1].answer) + 1));
  await h.advance(3800 + 9700);
  assert.equal(h.game.battle.phase, 'caught');
  assert.equal(h.storage.state.caught.length, 3);
  return h;
}

test('같이 다닐 친구 카드: 잡은 셋의 3D 앞모습, 큰 글씨 한 줄·짧은 한 줄, 「좋아!」 버튼 하나, 이모지 없음', () => {
  const { tutorial } = harness();
  const html = tutorial.renderParty([{ id: 25, name: '피카츄' }, { id: 1, name: '이상해씨' }, { id: 10, name: '캐터피' }]);
  assert.deepEqual([...html.matchAll(/src="https:[^"]*\/(\d+)\.webp/g)].map(match => Number(match[1])), [25, 1, 10]);
  assert.equal((html.match(/<button/g) || []).length, 1, '버튼은 「좋아!」 하나');
  assert.match(html, /data-tutorial-next>좋아!</);
  assert.ok(html.includes(tutorial.PARTY_CARD.title) && html.includes(tutorial.PARTY_CARD.text));
  assert.doesNotMatch(html, /\p{Extended_Pictographic}/u, '이모지 없음');
  for (const [, name] of html.matchAll(/icon-([a-z-]+)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'img/art/icons', name + '.png')), name);
  for (const [, source] of html.matchAll(/src="([^"]+)"/g)) if (!source.startsWith('https://')) assert.ok(fs.existsSync(path.join(ROOT, source)), source);
});

test('2마리 → 3마리가 된 잡았다 화면 「계속」: 필드 대신 카드 → 「좋아!」 → 도감 둘째 칸 반짝임 → 칸에서 고르면 끝·동행 저장', async () => {
  const h = await catchThird({ sound: true });
  assert.deepEqual([...h.storage.state.companions], [25, h.game.battle.pokemon.id], '둘째 포켓몬은 빈 동행 칸에 저절로 들어갔다');
  await h.click('[data-action]', { action: 'back-field' });
  assert.equal(h.game.screen, 'partyGuide', '「계속」 → 필드 대신 같이 다닐 친구 카드');
  assert.match(h.main.innerHTML, /data-guide="party"/);
  assert.deepEqual([...h.main.innerHTML.matchAll(/src="https:[^"]*\/(\d+)\.webp/g)].map(match => Number(match[1])), [...h.storage.state.caught]);
  assert.equal(h.local.get(GUIDE_KEY), '1', '띄운 순간 이 기기에 계정별로 본 것을 기억');
  const card = h.tutorial.PARTY_CARD;
  assert.equal(h.reads.at(-1).text, card.title + ' ' + card.text, '소리가 켜져 있으면 카드 문장을 읽는다');
  assert.equal(h.reads.at(-1).enabled, true);

  h.main.querySelector('[data-tutorial-next]').click();
  assert.equal(h.game.screen, 'dex', '「좋아!」 → 도감');
  assert.equal(h.game.partyGuideSlot, 1);
  assert.deepEqual(guided(h.main.innerHTML), [1], '둘째(동행) 칸 하나만 반짝인다');

  await h.click('[data-party-slot]', { partySlot: '1' });
  assert.deepEqual(guided(h.main.innerHTML), [1], '고르기 창만 열고 아직 고르지 않았으면 그대로 반짝인다');
  await h.click('[data-party-pick]', { partyPick: '1' });
  assert.deepEqual([...h.storage.state.companions], [25, 1], '고른 포켓몬이 동행 칸에 저장');
  assert.equal(h.storage.state.companion, 25);
  assert.equal(h.game.partyGuideSlot, null);
  assert.deepEqual(guided(h.main.innerHTML), [], '칸에서 고르면 반짝임이 멈춘다');
});

test('같이 다닐 친구 안내: 문제 읽기가 꺼져 있으면 읽지 않는다, 대표 칸이 비어 있으면 대표 칸이 반짝인다', async () => {
  const h = await catchThird({ companions: [] });
  // 대표 칸이 빈 계정은 잡을 때 대표 칸에 저절로 들어가므로, 시험에서는 잡은 뒤 비워 둔다.
  h.storage.update({ companions: [], companion: null }, true);
  await h.click('[data-action]', { action: 'back-field' });
  assert.equal(h.game.screen, 'partyGuide');
  assert.equal(h.reads.at(-1).enabled, false);
  h.main.querySelector('[data-tutorial-next]').click();
  assert.deepEqual(guided(h.main.innerHTML), [0]);
});

test('선물 장면을 닫았을 때: 3마리가 되면 카드, 2마리면 그대로, 이미 본 계정은 다시 안 뜸', async () => {
  for (const [caught, local, expected] of [
    [[25, 1], new Map(), 'title'],
    [[25, 1, 4], new Map(), 'partyGuide'],
    [[25, 1, 4], new Map([[GUIDE_KEY, '1']]), 'title'],
  ]) {
    const h = harness(caught, { companions: [25, 1], local });
    h.game.setScreen('title');
    await h.click('[data-action]', { action: 'gift-close' });
    assert.equal(h.game.screen, expected, `${caught.length}마리·${local.size ? '본 계정' : '처음'}`);
  }
});

test('같이 다닐 친구 안내는 가두지 않는다: 카드를 본 뒤 도감에서 다른 화면으로 나가면 반짝임도 끝, 다시 띄우지 않는다', async () => {
  const local = new Map();
  const h = harness([25, 1, 4], { companions: [25, 1], local });
  h.game.setScreen('title');
  await h.click('[data-action]', { action: 'gift-close' });
  h.main.querySelector('[data-tutorial-next]').click();
  assert.deepEqual(guided(h.main.innerHTML), [1]);
  h.game.setScreen('title');
  assert.equal(h.game.partyGuideSlot, null);
  h.game.setScreen('dex');
  assert.deepEqual(guided(h.main.innerHTML), [], '도감에 다시 와도 반짝이지 않는다');
  await h.click('[data-action]', { action: 'gift-close' });
  assert.notEqual(h.game.screen, 'partyGuide', '한 번 본 뒤에는 다시 안 뜸');
});

test('공격 대사와 가랏 몬스터볼 읽기가 끝나야 실제 공을 던진다', async()=>{
 const h=harness([],{sound:true,holdSpeech:true});
 await h.game.travelTo('regions','travel');for(let step=0;step<3;step++)h.main.querySelector('[data-tutorial-next]').click();h.main.querySelector('[data-tutorial-look="boy"]').click();await h.advance(1500);
 assert.match(h.main.innerHTML,/data-action="read-question"[^>]*aria-label="문제 다시 듣기"/);
 h.press(String(h.game.nameOptions.indexOf('피카츄')+1));await h.advance(7700);
 h.press('1');await h.advance(4000);assert.equal(h.speechWaits.length,1);assert.equal(h.game.busy,true);h.speechWaits[0].resolve(true);await h.advance(3000);
 h.press('2');await h.advance(4000);assert.equal(h.game.battle.phase,'capture');assert.equal(h.speechWaits.length,2);assert.doesNotMatch(h.speechWaits[1].text,/조금 다가|마지막 문제|한 문제/);assert.doesNotMatch(h.main.innerHTML,/class="gb-throw-ball"/);
 h.speechWaits[1].resolve(true);await h.advance(5000);assert.equal(h.speechWaits.length,3);assert.match(h.speechWaits[2].text,/몬스터볼/);assert.equal(h.game.battle.phase,'capture','가랏 대사를 읽는 동안 아직 던지지 않음');
 h.speechWaits[2].resolve(true);await h.advance(9800);assert.equal(h.game.battle.phase,'caught');assert.deepEqual([...h.storage.state.caught],[25]);
});

test('포획 대사 중 설정을 열면 공 던지기를 멈추고 닫은 뒤 대사를 다시 읽는다',async()=>{
 const h=harness([],{sound:true,holdSpeech:true});await h.game.travelTo('regions','travel');for(let n=0;n<3;n++)h.main.querySelector('[data-tutorial-next]').click();h.main.querySelector('[data-tutorial-look="boy"]').click();await h.advance(1500);h.press(String(h.game.nameOptions.indexOf('피카츄')+1));await h.advance(7700);
 h.press('1');await h.advance(4000);h.speechWaits[0].resolve(true);await h.advance(3000);h.press('2');await h.advance(4000);h.speechWaits[1].resolve(true);await h.advance(1000);assert.equal(h.speechWaits.length,3);
 const modal=h.node('#modal-root');Object.defineProperty(modal,'firstChild',{get(){return this.innerHTML?{}:null;}});
 h.click('[data-action]',{action:'settings'});h.speechWaits[2].resolve(false);await h.advance(10000);assert.equal(h.game.battle.phase,'capture');assert.deepEqual([...h.storage.state.caught],[]);
 h.click('[data-action]',{action:'close-modal'});await h.advance(250);assert.equal(h.speechWaits.length,4);assert.equal(h.speechWaits[3].text,h.speechWaits[2].text);h.speechWaits[3].resolve(true);await h.advance(9800);assert.equal(h.game.battle.phase,'caught');
});

test('폰 세로 도감: 같이 다닐 친구 안내는 맨 위 친구 줄 칸 하나만 반짝이고 목록 쪽 그대로, ☰ 에는 지금 화면·이전과 같은 곳 칸이 없다', async () => {
  const h = await catchThird({ sound: true, phone: true });
  await h.click('[data-action]', { action: 'back-field' });
  h.main.querySelector('[data-tutorial-next]').click();
  await h.advance(3000);
  assert.equal(h.game.screen, 'dex');
  const html = h.main.innerHTML;
  assert.deepEqual(guided(html), [1], '둘째(동행) 칸 하나만 반짝인다');
  assert.match(html, /<section class="dex-friends"[^>]*>.*is-guided/, '반짝이는 칸은 맨 위 친구 줄');
  assert.match(html, /data-page="list"/, '「친구」 쪽으로 넘기지 않는다');
  const modal = h.node('#modal-root');
  h.click('[data-action]', { action: 'menu' });
  const tiles = [...modal.innerHTML.matchAll(/class="menu-tile"[^>]*data-action="([a-z]+)"/g)].map(match => match[1]);
  assert.ok(!tiles.includes('dex'), '지금 있는 도감 칸은 없다');
  assert.ok(tiles.includes('settings') && tiles.includes('home'));
  h.game.setScreen('regions');
  h.click('[data-action]', { action: 'menu' });
  const regionTiles = [...modal.innerHTML.matchAll(/class="menu-tile"[^>]*data-action="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(regionTiles, ['yard', 'dex', 'wordbook', 'routine', 'dice', 'brush', 'move', 'settings'], '지도: 지금 화면(지도)·이전과 같은 곳(처음 화면) 칸은 뺀다');
  await h.click('[data-action]', { action: 'dex' });
  await h.advance(3000);
  assert.equal(h.game.screen, 'dex');
  h.click('[data-action]', { action: 'menu' });
  const dexTiles = [...modal.innerHTML.matchAll(/class="menu-tile"[^>]*data-action="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(dexTiles, ['home', 'yard', 'wordbook', 'routine', 'dice', 'brush', 'move', 'settings'], '지도에서 온 도감: 이전(지도)과 같은 지도 칸·지금 도감 칸은 빼고, 가는 곳이 없는 설정은 남는다');
});

test('아이패드·가로 도감도 폰과 같다: 같이 다닐 친구 안내는 맨 위 친구 줄 칸 하나만 반짝이고, 수첩 옆 「도감·친구」 색인·「친구」 쪽은 없다', async () => {
  const h = await catchThird({ sound: true });
  await h.click('[data-action]', { action: 'back-field' });
  h.main.querySelector('[data-tutorial-next]').click();
  await h.advance(3000);
  assert.equal(h.game.screen, 'dex');
  const html = h.main.innerHTML;
  assert.deepEqual(guided(html), [1], '둘째(동행) 칸 하나만 반짝인다');
  assert.match(html, /<section class="dex-friends"[^>]*>.*is-guided/, '반짝이는 칸은 맨 위 친구 줄');
  assert.equal((html.match(/data-party-slot=/g) || []).length, 2, '친구 칸은 맨 위 줄 한 벌뿐(오른쪽 쪽에 또 두지 않는다)');
  assert.doesNotMatch(html, /dex-ribbon|data-dex-view/, '수첩 옆 색인 없음');
  assert.match(html, /data-page="list"/);
  assert.match(html, /class="dex-page dex-page--right"[^>]*><article class="dex-detail"/, '오른쪽 쪽은 방금 잡은 포켓몬 상세');
});

test('스티커 수첩 도감: 칸을 누르면 오른쪽 쪽에 상세, 「목록으로」, 맨 위 친구 줄 한 벌, 「친구들만」은 켜고 끄기', async () => {
  const h = harness([25, 1, 4], { companions: [25] });
  h.game.setScreen('dex');
  const html = h.main.innerHTML;
  assert.equal((html.match(/<section class="dex-friends"/g) || []).length, 1);
  assert.equal((html.match(/data-party-slot=/g) || []).length, 2, '대표·동행 두 칸(셋째는 자물쇠)');
  assert.doesNotMatch(html, /dex-ribbon|data-dex-view/);
  assert.match(html, /data-page="list"/, '폰 세로는 목록 쪽부터');
  assert.match(html, /class="dex-entry is-selected" [^>]*data-pokemon="25"/, '처음엔 대표 포켓몬 칸이 골라져 있다');
  assert.match(html, /data-pokemon="7"[^>]*>.*?<strong aria-hidden="true">\?\?\?<\/strong>/, '못 잡은 칸은 번호와 ???');
  assert.match(html, /data-filter="caught" aria-pressed="false"/);
  const screenNode = h.main.querySelector('.dex-screen');
  const right = h.main.querySelector('.dex-page--right');

  await h.click('[data-pokemon]', { pokemon: '4' });
  assert.equal(screenNode.dataset.page, 'right', '칸을 누르면 오른쪽 쪽으로 넘긴다');
  assert.match(right.innerHTML, /파이리/);
  assert.match(right.innerHTML, /일반 포켓몬/);

  await h.click('[data-dex-page]', { dexPage: 'list' });
  assert.equal(screenNode.dataset.page, 'list', '「목록으로」');

  await h.click('[data-filter]', { filter: 'caught' });
  assert.doesNotMatch(h.main.innerHTML, /data-pokemon="7"/, '친구들만');
  assert.match(h.main.innerHTML, /data-filter="all" aria-pressed="true"/, '다시 누르면 끄기');
});

// 과목별 단계 카드(2026-12-02): 배틀이 끝난 뒤 그 과목 최근 10문제를 보고 한 장만. 내리기가 먼저, 어느 버튼이든 그 과목 기록을 비운다.
test('과목별 카드: 수학 10문제 다 맞힘·한글 6개 틀림이 같은 배틀에서 차면 한글 내리기 한 장만, 쉽게 하기는 한글만 한 살 내린다', async () => {
  const local = new Map([['pokemon-adventure:subject-results:새친구', JSON.stringify({ math: Array(9).fill(1), mathStep: 6, korean: [1, 1, 1, 1, 0, 0, 0, 0, 0] })], ['pokemon-adventure:party-guide:새친구', '1']]);
  const h = harness([1, 4], { local, extra: { mathAge: 7, koreanAge: 7, englishAge: 7, creativeAge: 7 } });
  h.game.encounter(false, null, { id: 10, gen: 1, tier: 'normal', name: '캐터피', types: ['bug'] });
  await h.advance(1500);
  h.press(String(h.game.nameOptions.indexOf(h.game.battle.pokemon.name) + 1)); await h.advance(7700);
  assert.equal(h.game.battle.phase, 'question');
  h.press('1'); await h.advance(3800); // 수학 처음에 정답
  h.press('1'); await h.advance(200); // 한글 첫 오답
  h.press('2'); await h.advance(3800 + 9700); // 한글 정답 → 잡기
  assert.equal(h.game.battle.phase, 'caught');
  const results = JSON.parse(local.get('pokemon-adventure:subject-results:새친구'));
  assert.deepEqual(results.math, Array(10).fill(1));
  assert.deepEqual(results.korean, [1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  h.game.setScreen('title');
  assert.equal(h.game.screen, 'levelGuide', '배틀 뒤 카드');
  assert.match(h.main.innerHTML, /data-step="easier"/);
  assert.match(h.main.innerHTML, /한글 문제는 천천히 해 보자!/);
  assert.match(h.main.innerHTML, /쉽게 하기[^]*그대로 하기/);
  assert.doesNotMatch(h.main.innerHTML, /틀렸/);
  h.main.querySelector('[data-level-yes]').click();
  assert.equal(h.storage.state.settings.koreanAge, 6, '한글만 한 살 쉽게');
  assert.equal(h.storage.state.settings.mathAge, 7, '수학은 그대로(카드는 한 장만)');
  assert.deepEqual(JSON.parse(local.get('pokemon-adventure:subject-results:새친구')).korean, [], '한글 기록을 비운다');
  await h.advance(2000);
  assert.notEqual(h.game.screen, 'levelGuide', '올리기 카드가 겹쳐 뜨지 않는다');
  // 다음 배틀이 끝나면 남아 있던 수학 올리기 카드.
  h.game.encounter(false, null, { id: 10, gen: 1, tier: 'normal', name: '캐터피', types: ['bug'] });
  await h.advance(1500);
  h.press(String(h.game.nameOptions.indexOf(h.game.battle.pokemon.name) + 1)); await h.advance(7700);
  h.press('1'); await h.advance(3800); h.press('2'); await h.advance(3800 + 9700);
  h.game.setScreen('title');
  assert.equal(h.game.screen, 'levelGuide');
  assert.match(h.main.innerHTML, /수학 문제를 척척 맞혔어!/);
  h.main.querySelector('[data-level-keep]').click();
  assert.equal(h.storage.state.settings.mathAge, 7, '그대로 하기는 나이를 바꾸지 않는다');
  assert.deepEqual(JSON.parse(local.get('pokemon-adventure:subject-results:새친구')).math, [], '그대로 하기도 그 과목 기록을 비워 10문제 뒤에 다시 본다');
});

test('설정 창 과목 칸: + 는 그 과목만 한 살, 나이 칩은 네 과목 함께, 옛 세부 칩 네 줄은 없다', async () => {
  const h = harness([1, 4], { extra: { mathAge: 7, koreanAge: 7, englishAge: 7, creativeAge: 7 } });
  h.game.setScreen('title');
  await h.click('[data-action]', { action: 'settings' });
  const html = h.node('#modal-root').innerHTML;
  assert.match(html, /과목별로 다르게/);
  assert.doesNotMatch(html, /data-setting="mathMax"|data-difficulty=|학습 단계 자세히/);
  assert.equal((html.match(/data-subject-age="/g) || []).length, 8, '과목 넷 × −·+');
  await h.click('button[data-subject-age]', { subjectAge: 'english', step: '1' });
  assert.equal(h.storage.state.settings.englishAge, 8);
  assert.equal(h.storage.state.settings.mathAge, 7);
  assert.match(h.node('#modal-root').innerHTML, /수학 7세 · 한글 7세 · 영어 8세 · 창의력 7세/);
  await h.click('button[data-age]', { age: '6' });
  assert.deepEqual(['mathAge', 'koreanAge', 'englishAge', 'creativeAge'].map(key => h.storage.state.settings[key]), [6, 6, 6, 6]);
  assert.match(h.node('#modal-root').innerHTML, /모두 6세</);
  await h.click('button[data-subject-age]', { subjectAge: 'math', step: '1' });
  assert.deepEqual([h.storage.state.settings.mathAge, h.storage.state.settings.mathStep], [7, 6], '수학 + 한 번에 한 살');
  await h.click('button[data-subject-age]', { subjectAge: 'math', step: '-1' });
  assert.deepEqual([h.storage.state.settings.mathAge, h.storage.state.settings.mathStep], [6, 5], '− 는 앞 나이의 마지막 단계');
});
