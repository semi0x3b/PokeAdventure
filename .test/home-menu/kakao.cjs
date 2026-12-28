// 카카오톡 안내 창(1.21.2). node .test/home-menu/kakao.cjs <주소> <결과 폴더>
const { chromium } = require('playwright'), assert = require('node:assert/strict'), fs = require('node:fs');
const [url, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; SM-S931N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36';
(async () => {
  const browser = await chromium.launch();
  const open = async (size, userAgent, speech) => {
    const [width, height] = size.split('x').map(Number), context = await browser.newContext({ viewport: { width, height }, userAgent, serviceWorkers: 'block', reducedMotion: 'reduce' });
    if (!speech) await context.addInitScript(() => { delete Window.prototype.speechSynthesis; delete window.speechSynthesis; });
    const page = await context.newPage(); page.errors = []; page.on('pageerror', e => page.errors.push(String(e)));
    await page.goto(url); await page.waitForFunction(() => document.body.dataset.screen === 'locked' && !document.querySelector('[data-waiting]')); await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => Boolean(window.speechSynthesis)), speech); return page;
  };
  const shown = page => page.locator('.modal', { hasText: '크롬으로 열면' }).count();
  await Promise.all([
    ...'360x640,390x664,390x844,844x390,667x331,768x1024,768x964,1024x768,1024x708,1180x820'.split(',').map(async size => {
      const page = await open(size, ANDROID + ' KAKAOTALK 25.9.0', false); assert.equal(await shown(page), 1, size);
      await page.screenshot({ path: `${out}/${size}-kakao.png` });
      const box = await page.evaluate(() => { const m = document.querySelector('.modal'), r = m.getBoundingClientRect(); return [r.top >= 0, r.bottom <= innerHeight, m.scrollHeight - m.clientHeight, m.scrollWidth - m.clientWidth]; });
      assert.deepEqual(box, [true, true, 0, 0], size);
      await page.locator('.modal-actions [data-action=close-modal]').click(); assert.equal(await shown(page), 0);
      await page.evaluate(async () => { await GameStorage.authenticate('register', '시험수첩', '4827'); await GameStorage.logout(); });
      await page.reload(); await page.waitForTimeout(1500); assert.equal(await shown(page), 0, '한 번만');
      await page.evaluate(() => localStorage.removeItem('poke-adventure:kakao-notice:v1')); await page.reload(); await page.waitForTimeout(1500);
      assert.match(await page.locator('.modal').textContent(), /다른 기기와 같이 하기/); await page.screenshot({ path: `${out}/${size}-kakao-move.png` });
      assert.deepEqual(await page.evaluate(() => { const m = document.querySelector('.modal'); return [m.scrollHeight - m.clientHeight, m.scrollWidth - m.clientWidth]; }), [0, 0], size + ' 수첩 있음');
      assert.deepEqual(page.errors, []);
    }),
    (async () => { assert.equal(await shown(await open('390x844', ANDROID, false)), 0, '카카오톡이 아니면 없다'); })(),
    (async () => { assert.equal(await shown(await open('390x844', ANDROID + ' KAKAOTALK 25.9.0', true)), 0, '읽을 수 있으면 없다'); })(),
  ]);
  console.log('통과'); await browser.close();
})().catch(error => { console.error('실패', error); process.exit(1); });
