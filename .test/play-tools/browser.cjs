// 주사위·양치하기를 Chromium 으로 찍고 잰다. 로컬 시험 수첩과 가짜 카메라만 쓴다.
// 사용: npm run build && SERVE_DIST=1 PORT=4510 npm start, 그다음 node .test/play-tools/browser.cjs <주소> <결과 폴더> [크기,크기…]
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [url, out, sizes = '390x664,390x844,844x390,667x331,768x1024,768x964,1024x768,1024x708,1180x820'] = process.argv.slice(2);
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
fs.mkdirSync(out, { recursive: true });
// 화면 밖·44px 미만·잘린 글씨·서로 겹친 버튼.
const MEASURE = selector => {
  const buttons = [...document.querySelectorAll(selector + ' button')].filter(b => b.getClientRects().length);
  const boxes = buttons.map(b => [b.getAttribute('aria-label') || b.textContent.trim(), b.getBoundingClientRect(), b]);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const page = document.querySelector('.routine-screen');
  const wide = page && page.scrollWidth > page.clientWidth ? [...page.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right + page.scrollLeft > page.clientWidth + 1).map(e => '옆으로 넘침 ' + (e.className.baseVal ?? e.className) + ' ' + Math.round(e.getBoundingClientRect().width)).slice(0, 5) : [];
  // 스크롤되는 할 일 화면은 스크롤로 닿으므로, 보이는 칸만 본다.
  const view = document.querySelector('.routine-screen')?.getBoundingClientRect();
  if (view && selector === '.routine-screen') boxes.splice(0, boxes.length, ...boxes.filter(([, r]) => r.top >= view.top && r.bottom <= view.bottom));
  const top = [...document.querySelectorAll('.topbar button')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map(b => b.getBoundingClientRect());
  const cards = [...document.querySelectorAll('.brush-ready, .brush-done, .brush-result, .dice-controls, .dice-tray, .brush-line')].filter(e => e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight || e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.className || e.tagName);
  // 양치 화면의 조각끼리 겹치지 않는다(움직이는 세균은 자리로 잰다).
  const parts = ['.brush-time', '.brush-captive', '.brush-guide', '.brush-line', '.brush-buddy', '.brush-germ:nth-child(1)', '.brush-germ:nth-child(2)', '.brush-germ:nth-child(3)'].map(name => [name, document.querySelector(name + ':not(.is-gone)')?.getBoundingClientRect()]).filter(([, r]) => r?.width);
  parts.forEach(([name, r], i) => { if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) cards.push('밖 ' + name); for (const [other, q] of parts.slice(i + 1)) if (hit(r, q)) cards.push('겹침 ' + name + other); if (top.some(q => hit(r, q))) cards.push('위쪽 막대 ' + name); });
  return {
    cards: [...cards, ...wide], page: Math.max(0, document.scrollingElement.scrollHeight - innerHeight),
    outside: boxes.filter(([, r]) => r.top < 0 || r.left < 0 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5).map(([n]) => n),
    small: boxes.filter(([, r]) => Math.min(r.width, r.height) < 43.5).map(([n, r]) => n + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)),
    cut: boxes.filter(([, , b]) => !b.matches('.menu-card--start') && b.scrollWidth > b.clientWidth + 1).map(([n]) => n),
    overlap: boxes.flatMap(([n, r], i) => [...boxes.slice(i + 1).filter(([, q]) => hit(r, q)).map(([m]) => n + '/' + m), ...top.filter(q => hit(r, q)).map(() => n + '/위쪽 막대')])
  };
};
async function open(browser, size) {
  const [width, height] = size.split('x').map(Number);
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.errors = []; page.on('pageerror', error => page.errors.push(String(error)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset.screen === 'locked');
  await page.evaluate(async () => {
    const name = '시험수첩';
    await GameStorage.authenticate('register', name, '4827');
    localStorage.setItem('pokemon-adventure:stamp-board:' + name, new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()));
    localStorage.setItem('pokemon-adventure:party-guide:' + name, '1');
    GameStorage.update({ caught: [25, 10, 13], companions: [25], companion: 25, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { ...GameRules.ageSettings(7), sound: false } }, true);
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset.screen === 'title');
  return page;
}
// 주사위는 ☰ 에서만 연다. 양치하기는 메뉴에서 빼 두어(2026-12-28) 시험용 버튼으로 연다.
async function openHidden(page, action) {
  await page.evaluate(action => { const tile = document.querySelector(`.menu-grid [data-action=${action}]`); if (tile) return tile.click(); const button = document.createElement('button'); button.dataset.action = action; document.querySelector('.menu-grid').append(button); button.click(); }, action);
}
async function openTool(page, action) {
  assert.equal(await page.locator('#main [data-action=dice], #main [data-action=brush]').count(), 0, '처음 화면에는 버튼이 없다');
  await page.locator('#menu-button').tap();
  assert.equal(await page.locator('.menu-grid [data-action=brush], .menu-grid [data-action=move]').count(), 0, '메뉴에서 뺐다');
  await openHidden(page, action);
  await page.waitForFunction(name => document.body.dataset.screen === name, action);
}
async function check(browser, size) {
  const page = await open(browser, size), report = {};
  const shot = async (name, selector) => { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${size}-${name}.png` }); if (selector) report[name] = await page.evaluate(MEASURE, selector); };
  await page.waitForTimeout(1500);
  await shot('title', '.title-scene');
  await openTool(page, 'dice');
  await page.waitForFunction(() => document.body.dataset.screen === 'dice');
  await shot('dice-empty', '.dice-screen');
  const NAMES = { 25: '지우', 133: '할아버지', 7: '엄마', 4: '아빠' };
  for (const id of [25, 133, 7, 4, 1, 39]) {
    await page.locator('.dice-player--add').tap();
    if (id === 133) await shot('dice-pick');
    await page.locator(`[data-dice-pick="${id}"]`).tap();
    if (NAMES[id]) await page.locator('.dice-name input').fill(NAMES[id]);
    if (id === 133) await shot('dice-name', '.dice-name');
    await page.locator('.dice-name .button').first().tap();
  }
  assert.equal(await page.locator('.dice-player--add').count(), 0, '여섯 명이면 더하기가 없다');
  for (let i = 0; i < 6; i++) await page.locator('[data-dice-step="1"]').tap();
  assert.equal(await page.locator('.dice-count output').textContent(), '8개');
  assert.equal(await page.locator('[data-dice-step="1"]').isDisabled(), true);
  // 마지막 칸을 같은 포켓몬으로 바꾼다.
  await page.locator('[data-dice-slot="5"]').tap();
  await page.locator('[data-action=dice-change]').tap();
  await page.locator('[data-dice-pick="25"]').tap();
  await page.locator('.dice-name .button').first().tap();
  // 그림 주소는 못 받으면 대체 주소로 바뀌므로 이름으로 본다: 첫 칸은 피카츄(지우), 마지막 칸은 이름 없는 피카츄.
  assert.equal(await page.locator('[data-dice-slot="5"] strong').textContent(), '피카츄', '같은 포켓몬을 또 고른다');
  await shot('dice-ready', '.dice-screen');
  // 나오는 눈을 1·2·3·4·5·6 차례로 정해 멈춘 면이 맞는지 화면에서도 본다.
  await page.evaluate(() => { const real = crypto.getRandomValues.bind(crypto); let turn = 0; crypto.getRandomValues = list => { real(list); if (list.length === 1) list[0] = turn++ % 6; return list; }; });
  await page.locator('[data-dice-start]').tap();
  const turns = [], colors = [], stopped = () => page.waitForFunction(() => !document.querySelector('.is-rolling'));
  for (let i = 0; i < 7; i++) {
    turns.push(await page.locator('.dice-seat.active strong').textContent());
    if (i === 1) await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('.dice-tray').tap();
    // 구르는 동작은 시점마다 멈춰 놓고 찍는다.
    if (i === 1) {
      const frames = await page.evaluate(() => { const all = document.querySelector('.dice-row').getAnimations({ subtree: true }); all.forEach(a => a.pause()); return all.length; });
      assert.equal(frames, 16, '주사위마다 날아오기와 돌기');
      for (const at of [120, 420, 750]) { await page.evaluate(at => document.querySelector('.dice-row').getAnimations({ subtree: true }).forEach(a => { a.currentTime = at; }), at); await page.screenshot({ path: `${out}/${size}-dice-roll${at === 420 ? '' : '-' + at}.png` }); }
      await page.evaluate(() => document.querySelector('.dice-row').getAnimations({ subtree: true }).forEach(a => a.play()));
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }
    await stopped();
    colors.push(await page.locator('.dice-screen').getAttribute('data-color'));
    if (i === 0) {
      await shot('dice-play', '.dice-screen');
      // 앞을 보는 면(화면에서 누르는 자리의 면)이 뽑힌 눈과 같다.
      const front = await page.evaluate(() => [...document.querySelectorAll('.cube')].map(cube => { const m = side => new DOMMatrix(getComputedStyle(cube).transform).multiply(new DOMMatrix(getComputedStyle(side).transform)).m33; return [...cube.children].findIndex(side => m(side) > .99) + 1; }));
      assert.deepEqual(front, [1, 2, 3, 4, 5, 6, 1, 2]);
    }
  }
  assert.deepEqual(colors, ['yellow', 'brown', 'blue', 'red', 'green', 'yellow', 'yellow'], '굴린 친구의 색');
  assert.deepEqual(turns, ['지우', '할아버지', '엄마', '아빠', '이상해씨', '피카츄', '지우']);
  // 「이전」은 준비로, 한 번 더 누르면 나간다.
  await page.locator('#home-button').tap();
  assert.equal(await page.locator('.dice-screen').getAttribute('data-phase'), 'ready');
  assert.equal(await page.locator('.dice-player:not(.dice-player--add)').count(), 6, '준비로 돌아오면 그대로');
  // 화면을 나가면 친구·이름·개수가 사라진다.
  await page.locator('#home-button').tap();
  await page.waitForFunction(() => document.body.dataset.screen !== 'dice' && !window.SceneFX?.active);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('할아버지')), false, '이름을 저장하지 않는다');
  if (await page.evaluate(() => document.body.dataset.screen) === 'title') await openTool(page, 'dice');
  else { await page.locator('#menu-button').tap(); await page.locator('.menu-grid [data-action=dice]').tap(); }
  await page.waitForFunction(() => document.body.dataset.screen === 'dice');
  assert.equal(await page.locator('.dice-player:not(.dice-player--add)').count(), 0, '다시 열면 처음부터');
  await page.locator('#menu-button').tap();
  await shot('menu', '.modal--menu');
  report.menu.scroll = await page.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollHeight - m.clientHeight; });
  await openHidden(page, 'brush');
  await page.waitForFunction(() => document.body.dataset.screen === 'brush');
  await shot('brush-ready', '.brush-screen');
  await page.locator('[data-brush-friend="133"]').tap();
  await page.locator('[data-brush-minutes="1"]').tap();
  await page.locator('[data-brush-start=camera]').tap();
  await page.waitForFunction(() => BrushTime.current()?.phase === 'running' && BrushTime.current().camera);
  await page.evaluate(() => { window.qaTracks = document.querySelector('.brush-mirror').srcObject.getTracks(); });
  assert.deepEqual(await page.evaluate(() => qaTracks.map(t => t.kind)), ['video'], '소리는 받지 않는다');
  await page.waitForTimeout(2500);
  await shot('brush-run', '.brush-screen');
  for (const [ms, name] of [[13000, 'brush-down'], [42000, 'brush-tongue']]) {
    await page.evaluate(ms => { const now = performance.now.bind(performance); performance.now = () => now() + ms; }, ms);
    await shot(name, '.brush-screen');
  }
  assert.equal(await page.evaluate(() => BrushTime.current().zone), 6);
  await page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 9000; });
  await page.waitForFunction(() => BrushTime.current().phase === 'done');
  await shot('brush-done', '.brush-screen');
  assert.equal(await page.evaluate(() => Routine.checked(Routine.load('시험수첩'), Routine.moment().slot, Routine.moment().date).includes('brush')), true, '양치를 마치면 할 일의 하트가 찬다');
  assert.deepEqual(await page.evaluate(() => qaTracks.map(t => t.readyState)), ['ended'], '끝나면 카메라가 꺼진다');
  await page.locator('.brush-done [data-action=routine]').tap();
  await page.waitForFunction(() => document.body.dataset.screen === 'routine');
  await shot('routine', '.routine-screen');
  await page.locator('[data-routine-edit]').tap();
  await page.locator('[data-routine-day="2"]').tap();
  await page.locator('.routine-add input').fill('피아노 치기');
  await page.locator('.routine-add button').tap();
  await shot('routine-edit', '.routine-screen');
  report['routine-edit'].small = report['routine-edit'].small.filter(Boolean);
  await page.evaluate(() => { const box = document.querySelector('.routine-screen'); box.scrollTop = box.scrollHeight; });
  await shot('routine-edit-end', '.routine-screen');
  await page.locator('[data-routine-done]').tap();
  for (const card of await page.locator('[data-routine-check][aria-pressed=false]').all()) assert.ok(card);
  while (await page.locator('[data-routine-check][aria-pressed=false]').count()) await page.locator('[data-routine-check][aria-pressed=false]').first().tap();
  await page.waitForSelector('.routine-prize');
  await shot('routine-prize', '.modal');
  await page.locator('.modal [data-action=close-modal]').first().tap();
  await page.evaluate(() => { const box = document.querySelector('.routine-screen'); box.scrollTop = box.scrollHeight; });
  await shot('routine-end', '.routine-screen');
  assert.equal(await page.evaluate(() => Routine.load('시험수첩').stickers.length), 1);
  await page.locator('#home-button').tap();
  await page.waitForFunction(() => document.body.dataset.screen === 'title');
  assert.deepEqual(await page.evaluate(() => qaTracks.map(t => t.readyState)), ['ended'], '나가도 꺼져 있다');
  report.errors = page.errors;
  await page.context().close();
  return report;
}
// 끝까지·앱 내리기·카메라 거절·놀이 시간 끝: 시계를 앞당겨 본다.
async function flow(browser) {
  const page = await open(browser, '390x844');
  const phase = name => page.waitForFunction(name => BrushTime.current()?.phase === name, name);
  const hide = hidden => page.evaluate(hidden => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  const skip = ms => page.evaluate(ms => { const now = performance.now.bind(performance); const more = (window.qaSkip = (window.qaSkip || 0) + ms); if (!window.qaNow) window.qaNow = now; performance.now = () => window.qaNow() + more; }, ms);
  await openTool(page, 'brush');
  await page.locator('[data-brush-start=camera]').tap();
  await phase('running');
  await page.evaluate(() => { window.qaTracks = document.querySelector('.brush-mirror').srcObject.getTracks(); });
  await hide(true); await phase('paused');
  const paused = await page.evaluate(() => [qaTracks[0].readyState, BrushTime.current().left]);
  assert.equal(paused[0], 'ended', '앱을 내리면 카메라가 꺼진다');
  await skip(60000); await hide(false); await phase('running');
  const back = await page.evaluate(() => BrushTime.current());
  assert.ok(back.camera && paused[1] - back.left < 3000, '내린 동안에는 시간이 줄지 않고, 돌아오면 카메라가 다시 켜진다');
  await skip(back.left - 59500); await page.waitForFunction(() => document.querySelector('.brush-line').textContent === BrushTime.HALF);
  await skip(48000); await page.waitForFunction(() => document.querySelector('.brush-line').textContent === BrushTime.LAST);
  await skip(20000); await phase('done');
  assert.equal(await page.evaluate(() => BrushTime.current().camera), false, '다 닦으면 카메라가 꺼진다');
  await page.waitForTimeout(400); await page.screenshot({ path: `${out}/390x844-brush-done.png` });
  await page.locator('[data-brush-again]').tap(); await phase('ready');
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await page.locator('[data-brush-start=camera]').tap(); await phase('running');
  assert.equal(await page.evaluate(() => BrushTime.current().camera), false);
  await page.waitForTimeout(500); await page.screenshot({ path: `${out}/390x844-brush-nocamera.png` });
  // 허락 창이 떠 있을 때 나가면 늦게 온 카메라도 끈다.
  await page.evaluate(() => { window.qaLate = { stopped: false }; navigator.mediaDevices.getUserMedia = () => new Promise(resolve => setTimeout(() => resolve({ getTracks: () => [{ stop() { qaLate.stopped = true; } }] }), 1500)); });
  await page.locator('#home-button').tap(); await page.waitForFunction(() => document.body.dataset.screen === 'title');
  await openTool(page, 'brush'); await page.locator('[data-brush-start=camera]').tap();
  await page.locator('#home-button').tap(); await page.waitForFunction(() => window.qaLate.stopped);
  assert.deepEqual(page.errors, []);
  await page.context().close();
  return '흐름 통과';
}
// 양치하는 동안 놀이 시간이 끝나도 끝까지 하고, 마지막 말 뒤에 쉰다.
async function limit(browser) {
  const page = await open(browser, '390x844');
  await page.evaluate(async () => { (await GameStorage.confirmPlayLimit('4827')).start('time', 1); });
  await openTool(page, 'brush');
  await page.locator('[data-brush-minutes="1"]').tap();
  await page.locator('[data-brush-start=plain]').tap();
  await page.waitForFunction(() => BrushTime.current()?.phase === 'running');
  await page.evaluate(() => GameStorage.addPlayTime(GameStorage.state.playLimit.id, 60000));
  assert.equal(await page.evaluate(() => GameRules.playLimitReached(GameStorage.state.playLimit)), true);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => document.body.dataset.screen), 'brush', '하던 양치는 이어진다');
  await page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 57000; });
  await page.waitForFunction(() => BrushTime.current()?.phase === 'done');
  await page.waitForFunction(() => document.body.dataset.screen === 'rest', null, { timeout: 10000 });
  assert.deepEqual(page.errors, []);
  await page.context().close();
  return '한도 통과';
}
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const jobs = [...sizes.split(',').map(size => [size, () => check(browser, size)]), ['flow', () => flow(browser)], ['limit', () => limit(browser)]];
  let next = 0, failed = false;
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (next < jobs.length) {
      const [name, run] = jobs[next++];
      try { console.log(name, JSON.stringify(await run())); } catch (error) { failed = true; console.log(name, '실패', String(error.stack).slice(0, 700)); }
    }
  }));
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
