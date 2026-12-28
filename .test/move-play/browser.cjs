// 몸 놀이를 Chromium 으로 찍고 잰다. 진짜 카메라 대신 팔을 움직이는 인형을 그린 시험 영상을 카메라로 준다(로컬 시험 수첩만).
// 사용: npm run build && SERVE_DIST=1 PORT=4510 npm start, 그다음 node .test/move-play/browser.cjs <주소> <결과 폴더> [크기,크기…,flow,limit]
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [url, out, sizes = '390x664,390x844,844x390,667x331,768x1024,768x964,1024x768,1024x708,1180x820,flow,limit'] = process.argv.slice(2);
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
fs.mkdirSync(out, { recursive: true });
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
  const cards = [...document.querySelectorAll('.move-ready, .move-done, .move-line, .move-games button')].filter(e => e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight || e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1; }).map(e => e.className || e.tagName);
  const shown = name => [...document.querySelectorAll(name)].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none').map(e => [name, e.getBoundingClientRect()]);
  const parts = ['.move-time', '.move-line', '.move-sleeper', '.move-score', '.move-track', '.move-sky'].flatMap(shown);
  parts.forEach(([name, r], i) => { if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) cards.push('밖 ' + name); for (const [other, q] of parts.slice(i + 1)) if (hit(r, q)) cards.push('겹침 ' + name + other); if (top.some(q => hit(r, q))) cards.push('위쪽 막대 ' + name); });
  return {
    cards: [...cards, ...wide], page: Math.max(0, document.scrollingElement.scrollHeight - innerHeight),
    outside: boxes.filter(([, r]) => r.top < 0 || r.left < 0 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5).map(([n]) => n),
    small: boxes.filter(([, r]) => Math.min(r.width, r.height) < 43.5).map(([n, r]) => n + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)),
    cut: boxes.filter(([, , b]) => !b.matches('.menu-card--start') && b.scrollWidth > b.clientWidth + 1).map(([n]) => n),
    overlap: boxes.flatMap(([n, r], i) => [...boxes.slice(i + 1).filter(([, q]) => hit(r, q)).map(([m]) => n + '/' + m), ...top.filter(q => hit(r, q)).map(() => n + '/위쪽 막대')])
  };
};
// 시험 영상: 방 + 인형. qa.arms 가 켜지면 팔을 흔들고, qa.hands 는 화면 자리(px)에 손을 둔다. 영상은 거울로 뒤집히기 전이라 좌우를 바꿔 그린다.
const FAKE = () => {
  const qa = window.qa = { arms: [false, false], people: 1, hands: [], tracks: [], refuse: false };
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  canvas.width = 640; canvas.height = 480;
  setInterval(() => {
    const now = performance.now();
    pen.fillStyle = '#c8b8a0'; pen.fillRect(0, 0, 640, 480);
    pen.fillStyle = '#8fa8b8'; pen.fillRect(40, 60, 120, 90);
    for (let i = 0; i < 300; i++) { pen.fillStyle = `rgba(${Math.random() * 255},${Math.random() * 255},${Math.random() * 255},.08)`; pen.fillRect(Math.random() * 640, Math.random() * 480, 6, 6); }
    // 화면에 보이는 폭 안에서 사람을 세운다.
    const scale = Math.max(innerWidth / 640, innerHeight / 480), seen = innerWidth / scale, left = (640 - seen) / 2, size = Math.min(1, seen / qa.people / 300);
    for (let who = 0; who < qa.people; who++) {
      const x = left + seen * (1 - (who + .5) / qa.people), turn = qa.arms[who] ? Math.sin(now / 90 + who) * .9 : 0;
      pen.save(); pen.translate(x, 480); pen.scale(size, size);
      pen.fillStyle = who ? '#3b7dd8' : '#d8573b'; pen.fillRect(-55, -230, 110, 230);
      pen.fillStyle = '#ecc19c'; pen.beginPath(); pen.arc(0, -285, 48, 0, 7); pen.fill();
      for (const side of [-1, 1]) { pen.save(); pen.translate(side * 55, -205); pen.rotate(side * (turn - .3)); pen.fillRect(side > 0 ? 0 : -110, -16, 110, 32); pen.restore(); }
      pen.restore();
    }
    pen.fillStyle = '#5a2d1a';
    for (const [x, y] of qa.hands) { const sx = 640 - (left + x / scale), sy = (480 - innerHeight / scale) / 2 + y / scale, way = Math.sin(now / 60) * 30 / scale; pen.fillRect(sx - 22 / scale + way, sy - 40 / scale, 44 / scale, 80 / scale); }
  }, 33);
  navigator.mediaDevices.getUserMedia = async asked => {
    qa.asked = asked;
    if (qa.refuse) throw new DOMException('no', 'NotAllowedError');
    const stream = canvas.captureStream(30); qa.tracks = stream.getTracks(); return stream;
  };
};
async function open(browser, size) {
  const [width, height] = size.split('x').map(Number);
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.errors = []; page.on('pageerror', error => page.errors.push(String(error)));
  await page.addInitScript(FAKE);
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
async function openMove(page) {
  // 메뉴에서 빼 두어(2026-12-28) 시험용 버튼으로 연다.
  await page.evaluate(() => { const button = document.createElement('button'); button.dataset.action = 'move'; document.querySelector('#main').append(button); button.click(); });
  await page.waitForFunction(() => document.body.dataset.screen === 'move' && !window.SceneFX?.active);
}
const phase = (page, name) => page.waitForFunction(name => MovePlay.current()?.phase === name, name, { timeout: name === 'play' ? 6000 : 20000 });
// 몸풀기는 움직임으로 넘어가야 한다(12초를 기다려 넘어가면 실패).
async function begin(page, game, players) {
  await page.locator(`[data-move-game="${game}"]`).tap(); await page.locator(`[data-move-players="${players}"]`).tap();
  await page.evaluate(players => { qa.people = players; qa.arms = [false, false]; qa.hands = []; }, players);
  await page.locator('.move-ready [data-move-start]').tap(); await phase(page, 'warm');
}
async function check(browser, size) {
  const page = await open(browser, size), report = {};
  const shot = async (name, wait = 0) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${out}/${size}-${name}.png` }); report[name] = await page.evaluate(MEASURE, '.move-screen'); };
  await openMove(page);
  await shot('ready', 700);
  await begin(page, 'berry', 2);
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => MovePlay.current().phase), 'warm', '가만히 있으면 몸풀기에 머문다');
  await page.evaluate(() => { qa.arms = [true, true]; });
  await page.waitForTimeout(350); await shot('warm');
  await phase(page, 'play');
  await page.evaluate(() => { qa.arms = [false, false]; }); await shot('berry', 2600);
  await page.locator('#home-button').tap(); await phase(page, 'ready');
  assert.equal(await page.evaluate(() => qa.tracks[0].readyState), 'ended', '이전을 누르면 카메라가 꺼진다');
  await begin(page, 'flap', 1); await page.evaluate(() => { qa.arms = [true, true]; }); await phase(page, 'play'); await shot('flap', 1700);
  await page.locator('#home-button').tap(); await phase(page, 'ready');
  await begin(page, 'freeze', 2); await page.evaluate(() => { qa.arms = [true, true]; }); await phase(page, 'play'); await shot('sleep', 1700);
  await page.waitForFunction(() => MovePlay.current().round.mode === 'look', null, { timeout: 12000 }); await page.evaluate(() => { qa.arms = [false, false]; }); await shot('look', 300);
  // 끝까지 가면 결과가 나온다: 남은 시간을 건너뛰지 않고 규칙만 빨리 돌린다(한 번에 250ms 까지).
  await page.evaluate(() => { const raf = requestAnimationFrame.bind(window); let t = 0; window.requestAnimationFrame = f => raf(n => f(n + (t += 230))); });
  await phase(page, 'done'); await shot('done', 700);
  assert.equal(await page.evaluate(() => MovePlay.current().camera), false, '끝나면 카메라가 꺼진다');
  report.errors = page.errors; await page.context().close();
  return report;
}
// 실제 카메라 길로 규칙이 맞는지: 손이 닿은 열매만 잡히고, 멈추면 들키지 않는다.
async function flow(browser) {
  const page = await open(browser, '1024x768');
  await openMove(page);
  await begin(page, 'berry', 1); await page.evaluate(() => { qa.arms = [true]; }); await phase(page, 'play'); await page.evaluate(() => { qa.arms = [false]; });
  assert.deepEqual(await page.evaluate(() => qa.asked), { video: { facingMode: 'user' }, audio: false });
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => MovePlay.current().round.scores[0]);
  await page.waitForTimeout(6000);
  assert.equal(await page.evaluate(() => MovePlay.current().round.scores[0]), before, '가만히 서 있으면 열매가 지나가도 잡히지 않는다');
  await page.evaluate(() => { window.qaBot = setInterval(() => { const berry = MovePlay.current()?.round?.berries.find(b => b.age > 600 && b.y > 200); qa.hands = berry ? [[berry.x + berry.size / 2, berry.y + berry.size / 2]] : []; }, 30); });
  await page.waitForTimeout(8000);
  const caught = await page.evaluate(() => MovePlay.current().round.scores[0]) - before;
  assert.ok(caught >= 5, `손으로 건드리면 잡힌다 ${caught}`);
  await page.screenshot({ path: `${out}/1024x768-berry-hand.png` });
  // 앱을 내리면 카메라를 끄고 고르는 화면으로.
  await page.evaluate(() => { clearInterval(qaBot); qa.hands = []; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await phase(page, 'ready'); assert.equal(await page.evaluate(() => qa.tracks[0].readyState), 'ended');
  await page.evaluate(() => { delete document.hidden; });
  // 얼음 땡: 한 사람은 멈추고 한 사람은 계속 움직인다.
  await begin(page, 'freeze', 2); await page.evaluate(() => { qa.arms = [true, true]; }); await phase(page, 'play');
  const result = await page.evaluate(() => new Promise(resolve => {
    const began = performance.now(), caught = [false, false], timer = setInterval(() => {
      const mode = MovePlay.current().round?.mode; qa.arms = [mode !== 'look', true];
      document.querySelectorAll('.move-area').forEach((area, i) => { caught[i] ||= area.classList.contains('is-caught'); });
      if (caught[1] && mode === 'sleep' || performance.now() - began > 25000) { clearInterval(timer); resolve([caught, MovePlay.current().round?.scores ?? []]); }
    }, 30);
  }));
  assert.deepEqual(result[0], [false, true], '움직인 사람만 들킨다'); assert.ok(result[1][0] > result[1][1]);
  await page.locator('#home-button').tap(); await phase(page, 'ready');
  await page.evaluate(() => { qa.refuse = true; });
  await page.locator('.move-ready [data-move-start]').tap(); await page.waitForFunction(() => /카메라를 켤 수 없어요/.test(document.querySelector('#toast').textContent)); await phase(page, 'ready');
  await page.screenshot({ path: `${out}/1024x768-refused.png` });
  assert.deepEqual(page.errors, []); await page.context().close();
  return '흐름 통과 (열매 ' + caught + ')';
}
async function limit(browser) {
  let page = await open(browser, '390x844');
  await page.evaluate(async () => { (await GameStorage.confirmPlayLimit('4827')).start('time', 1); });
  await openMove(page); await begin(page, 'flap', 1); await page.evaluate(() => { qa.arms = [true]; }); await phase(page, 'play');
  await page.evaluate(() => GameStorage.addPlayTime(GameStorage.state.playLimit.id, 60000));
  await page.waitForTimeout(1200); assert.equal(await page.evaluate(() => document.body.dataset.screen), 'move', '하던 판은 이어진다');
  await page.evaluate(() => { const raf = requestAnimationFrame.bind(window); let t = 0; window.requestAnimationFrame = f => raf(n => f(n + (t += 230))); });
  await phase(page, 'done'); await page.waitForFunction(() => document.body.dataset.screen === 'rest', null, { timeout: 12000 });
  assert.equal(await page.evaluate(() => qa.tracks[0].readyState), 'ended'); assert.deepEqual(page.errors, []); await page.context().close();
  // 「잡기」 한도만 건 놀이에서는 열리지 않는다.
  page = await open(browser, '390x844');
  await page.evaluate(async () => { (await GameStorage.confirmPlayLimit('4827')).start('catches', 3); });
  await page.locator('.title-menu [data-action=start]').tap(); await page.waitForFunction(() => document.body.dataset.screen === 'regions' && !window.SceneFX?.active);
  await page.evaluate(() => { const button = document.createElement('button'); button.dataset.action = 'move'; document.querySelector('#main').append(button); button.click(); });
  await page.waitForFunction(() => /쉬는 날/.test(document.querySelector('#toast').textContent)); assert.equal(await page.evaluate(() => document.body.dataset.screen), 'regions');
  await page.context().close();
  return '한도 통과';
}
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const jobs = sizes.split(',').map(size => [size, () => size === 'flow' ? flow(browser) : size === 'limit' ? limit(browser) : check(browser, size)]);
  let next = 0, failed = false;
  await Promise.all([1, 2].map(async () => {
    while (next < jobs.length) {
      const [name, run] = jobs[next++];
      try { console.log(name, JSON.stringify(await run())); } catch (error) { failed = true; console.log(name, '실패', String(error.stack).slice(0, 700)); }
    }
  }));
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
