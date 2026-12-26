// 주사위·양치하기·처음 화면 버튼을 Chromium 으로 찍고 잰다. 로컬 시험 수첩과 가짜 카메라만 쓴다.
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
  const top = [...document.querySelectorAll('.topbar button')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map(b => b.getBoundingClientRect());
  const cards = [...document.querySelectorAll('.brush-ready, .dice-controls, .dice-tray, .brush-cheer p')].filter(e => e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight || e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.className || e.tagName);
  // 제목 그림은 상자 안에 비율대로 들어가 양옆이 빈다. 실제로 그려진 자리만 잰다.
  const image = document.querySelector('.title-logo'), frame = image?.getBoundingClientRect();
  const scale = frame ? Math.min(frame.width / image.naturalWidth, frame.height / image.naturalHeight) : 0;
  const logo = frame && { left: frame.left + (frame.width - image.naturalWidth * scale) / 2, right: frame.right - (frame.width - image.naturalWidth * scale) / 2, top: frame.top + (frame.height - image.naturalHeight * scale) / 2, bottom: frame.bottom }, tools = document.querySelector('.title-tools')?.getBoundingClientRect();
  if (logo && tools && hit({ left: tools.left, right: tools.right, top: tools.top, bottom: tools.bottom }, logo)) cards.push('제목 그림과 겹침 ' + Math.round(tools.right - logo.left) + ',' + Math.round(tools.bottom - logo.top));
  return {
    cards, page: Math.max(0, document.scrollingElement.scrollHeight - innerHeight),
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
  assert.equal(await page.locator('.title-tools').count(), 0, '잠긴 처음 화면에는 버튼이 없다');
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
async function check(browser, size) {
  const page = await open(browser, size), report = {};
  const shot = async (name, selector) => { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${size}-${name}.png` }); if (selector) report[name] = await page.evaluate(MEASURE, selector); };
  await page.waitForTimeout(1500);
  await shot('title', '.title-scene');
  await page.locator('.title-tools [data-action=dice]').tap();
  await page.waitForFunction(() => document.body.dataset.screen === 'dice');
  await shot('dice-empty', '.dice-screen');
  for (const id of [25, 133, 7, 4, 1, 39]) {
    await page.locator('.dice-player--add').tap();
    if (id === 133) await shot('dice-pick');
    await page.locator(`[data-dice-pick="${id}"]`).tap();
  }
  assert.equal(await page.locator('.dice-player--add').count(), 0, '여섯 명이면 더하기가 없다');
  for (let i = 0; i < 6; i++) await page.locator('[data-dice-step="1"]').tap();
  assert.equal(await page.locator('.dice-count output').textContent(), '8개');
  assert.equal(await page.locator('[data-dice-step="1"]').isDisabled(), true);
  const turns = [];
  for (let i = 0; i < 7; i++) {
    if (i === 2) await page.locator('[data-dice-color=purple]').tap();
    if (i === 4) await page.locator('[data-dice-color=yellow]').tap();
    turns.push((await page.locator('.dice-player.active').getAttribute('aria-label')).split(',')[0]);
    await page.locator('[data-dice-roll]').tap();
    await page.waitForFunction(() => !document.querySelector('.is-rolling'));
    if (i === 5) await shot('dice-8', '.dice-screen');
  }
  assert.deepEqual(turns, ['피카츄', '이브이', '꼬부기', '파이리', '이상해씨', '푸린', '피카츄']);
  await page.locator('#menu-button').tap();
  await shot('menu', '.modal--menu');
  report.menu.scroll = await page.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollHeight - m.clientHeight; });
  await page.locator('.menu-grid [data-action=brush]').tap();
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
  await page.locator('#home-button').tap();
  await page.waitForFunction(() => document.body.dataset.screen === 'title');
  assert.deepEqual(await page.evaluate(() => qaTracks.map(t => t.readyState)), ['ended'], '나가면 카메라가 꺼진다');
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
  await page.locator('.title-tools [data-action=brush]').tap();
  await page.locator('[data-brush-start=camera]').tap();
  await phase('running');
  await page.evaluate(() => { window.qaTracks = document.querySelector('.brush-mirror').srcObject.getTracks(); });
  await hide(true); await phase('paused');
  const paused = await page.evaluate(() => [qaTracks[0].readyState, BrushTime.current().left]);
  assert.equal(paused[0], 'ended', '앱을 내리면 카메라가 꺼진다');
  await skip(60000); await hide(false); await phase('running');
  const back = await page.evaluate(() => BrushTime.current());
  assert.ok(back.camera && paused[1] - back.left < 3000, '내린 동안에는 시간이 줄지 않고, 돌아오면 카메라가 다시 켜진다');
  await skip(70000); await page.waitForFunction(() => document.querySelector('.brush-cheer p').textContent === BrushTime.HALF);
  await skip(40000); await page.waitForFunction(() => document.querySelector('.brush-cheer p').textContent === BrushTime.LAST);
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
  await page.locator('.title-tools [data-action=brush]').tap(); await page.locator('[data-brush-start=camera]').tap();
  await page.locator('#home-button').tap(); await page.waitForFunction(() => window.qaLate.stopped);
  assert.deepEqual(page.errors, []);
  await page.context().close();
  return '흐름 통과';
}
// 양치하는 동안 놀이 시간이 끝나도 끝까지 하고, 마지막 말 뒤에 쉰다.
async function limit(browser) {
  const page = await open(browser, '390x844');
  await page.evaluate(async () => { (await GameStorage.confirmPlayLimit('4827')).start('time', 1); });
  await page.locator('.title-tools [data-action=brush]').tap();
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
