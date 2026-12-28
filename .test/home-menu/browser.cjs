// 처음 화면 ☰(열기 전·연 뒤), 갤럭시처럼 키보드로 줄어든 화면의 수첩 창, 주사위 눈 1 을 찍는다(1.21.1). 로컬 시험 수첩만 쓴다.
// node .test/home-menu/browser.cjs <주소> <결과 폴더> <크기,…> [before]
const { chromium } = require('playwright'), assert = require('node:assert/strict'), fs = require('node:fs');
const [url, out, sizes, before] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const measure = page => page.evaluate(() => {
  const root = document.querySelector('.modal') || document.querySelector('.title-scene');
  const seen = [...document.querySelectorAll('.topbar button'), ...root.querySelectorAll('button, .title-logo, .title-pokemon')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !(document.querySelector('.modal') && e.closest('.topbar'))).map(e => [e.dataset.action || e.className || e.textContent, e.getBoundingClientRect()]);
  const hits = []; seen.forEach(([a, r], i) => { if (r.left < 0 || r.right > innerWidth + .5) hits.push('밖 ' + a); if (/pokemon/.test(a)) return; for (const [b, q] of seen.slice(i + 1)) if (!/pokemon/.test(b) && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) hits.push(a + '/' + b); });
  return { hits, wide: root.scrollWidth - root.clientWidth };
});
(async () => {
  const browser = await chromium.launch(), result = {};
  await Promise.all(sizes.split(',').map(async size => {
    const [width, height] = size.split('x').map(Number), report = result[size] = {};
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
    const shot = async name => { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${size}-${name}.png` }); report[name] = await measure(page); };
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body.dataset.screen === 'locked' && !document.querySelector('[data-waiting]'));
    await page.waitForTimeout(1200); await shot('locked');
    if (!before) {
      await page.locator('#menu-button').tap(); await shot('locked-menu');
      assert.deepEqual(await page.locator('.menu-tile').evaluateAll(all => all.map(e => e.dataset.action)), ['routine', 'dice']);
      await page.locator('.menu-tile[data-action=dice]').tap();
    } else await page.locator('.title-menu [data-action=start]').tap();
    await page.locator('#auth-form').waitFor(); await shot('auth');
    if (width < 500) { // 키보드가 떠서 화면이 줄었다
      await page.setViewportSize({ width, height: Math.min(355, width - 5) });
      await page.locator('#auth-form input[name=name]').focus(); await shot('auth-keyboard');
      report.columns = await page.evaluate(() => getComputedStyle(document.querySelector('#auth-form')).gridTemplateColumns.split(' ').length);
      const name = await page.locator('#auth-form input[name=name]').boundingBox(); report.name = Math.round(name.width);
      if (!before) { assert.equal(report.columns, 1, '세로 배치 그대로'); assert.ok(name.width > 100 && name.y >= 0 && name.y + name.height <= Math.min(355, width - 5), '이름 칸이 보인다'); }
      await page.setViewportSize({ width, height });
    }
    if (before) { report.errors = errors; return; }
    // 메뉴에서 고른 곳(주사위)은 수첩을 연 뒤에 열린다: 피카츄를 이미 잡은 수첩을 만들어 두고 다시 연다.
    await page.evaluate(async () => {
      await GameStorage.authenticate('register', '시험수첩', '4827');
      localStorage.setItem('pokemon-adventure:stamp-board:시험수첩', new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()));
      GameStorage.update({ caught: [25, 60], companions: [25], companion: 25, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { ...GameRules.ageSettings(7), sound: false } }, true);
      await GameStorage.logout();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body.dataset.screen === 'locked' && !document.querySelector('[data-waiting]'));
    await page.locator('#menu-button').tap(); await page.locator('.menu-tile[data-action=dice]').tap();
    await page.locator('[data-action=notebook-open]').tap();
    for (const digit of '4827') await page.locator('.pin-pad button', { hasText: digit }).tap();
    await page.locator('#auth-form [type=submit]').tap();
    await page.locator('.modal [type=submit], .modal [data-play-limit-start]').first().tap();
    await page.waitForFunction(() => document.body.dataset.screen === 'dice' && !window.SceneFX?.active);
    await page.locator('.dice-player--add').tap(); await page.locator('[data-dice-pick="60"]').tap(); await page.locator('.dice-name .button').first().tap();
    await page.evaluate(() => { const real = crypto.getRandomValues.bind(crypto); let n = 0; crypto.getRandomValues = list => { real(list); if (list.length === 1) list[0] = [0, 4][n++ % 2]; return list; }; });
    await page.locator('[data-dice-start]').tap(); await page.locator('.dice-tray').tap();
    await page.waitForFunction(() => !document.querySelector('.is-rolling')); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${size}-dice.png` });
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => document.body.dataset.screen === 'title'); await page.waitForTimeout(1200); await shot('title');
    await page.locator('#menu-button').tap(); await shot('title-menu');
    assert.deepEqual(await page.locator('.menu-tile').evaluateAll(all => all.map(e => e.dataset.action)), ['routine', 'dice', 'settings']);
    await page.locator('.menu-tile[data-action=settings]').tap(); await page.locator('.modal--settings').waitFor();
    report.errors = errors;
  }));
  console.log(JSON.stringify(result)); await browser.close();
})().catch(error => { console.error('실패', error); process.exit(1); });
