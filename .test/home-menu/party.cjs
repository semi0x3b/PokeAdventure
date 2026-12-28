// 도감을 본 뒤 동행 고르기 창의 그림이 잘리지 않는지 잰다(1.21.1). node .test/home-menu/party.cjs <주소> <그림 파일> [before]
const { chromium } = require('playwright'), assert = require('node:assert/strict');
const [url, out, before] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage(); await page.goto(url); await page.waitForFunction(() => document.body.dataset.screen === 'locked');
  const ids = [10, 11, 12, 13, 14, 15, 16, 17, 19, 20];
  await page.evaluate(async ids => {
    await GameStorage.authenticate('register', '시험수첩', '4827');
    localStorage.setItem('pokemon-adventure:stamp-board:시험수첩', new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()));
    localStorage.setItem('pokemon-adventure:party-guide:시험수첩', '1');
    GameStorage.update({ caught: ids, companions: [10], companion: 10, seen: ['toured', 'stamps', 'wordbook', 'yard', 'settings'], settings: { ...GameRules.ageSettings(7), sound: false } }, true);
  }, ids);
  await page.reload(); await page.waitForFunction(() => document.body.dataset.screen === 'title');
  await page.locator('.title-menu [data-action=dex]').tap(); await page.waitForFunction(() => document.body.dataset.screen === 'dex' && !window.SceneFX?.active);
  await page.evaluate(() => document.querySelectorAll('.dex-entry img').forEach(image => { image.loading = 'eager'; }));
  await page.waitForFunction(ids => ids.every(id => document.querySelector(`.dex-entry[data-pokemon="${id}"] img`)?.src.startsWith('blob:')), ids, { timeout: 30000 });
  await page.locator('[data-party-slot]').first().tap(); await page.locator('.party-picker').waitFor();
  await page.evaluate(() => document.querySelectorAll('.party-picker img').forEach(image => { image.loading = 'eager'; }));
  await page.waitForFunction(() => [...document.querySelectorAll('.party-picker img')].every(image => image.src.startsWith('blob:') && image.complete), null, { timeout: 30000 });
  await page.locator('[data-party-pick="13"]').scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await page.screenshot({ path: out });
  const sizes = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-party-pick]')].map(e => [e.dataset.partyPick, Math.max(e.querySelector('img').naturalWidth, e.querySelector('img').naturalHeight)])));
  console.log(JSON.stringify(sizes)); if (!before) for (const [id, size] of Object.entries(sizes)) assert.ok(size > 400, id + ' 그림이 잘렸다 ' + size);
  await browser.close();
})().catch(error => { console.error('실패', error); process.exit(1); });
