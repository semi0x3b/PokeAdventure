# 옛 버전(1.3.0)에서 수첩을 만든 브라우저가 새 버전으로 바뀌고 기록이 그대로 열리는지 본다.
import sys, json, time, subprocess, tempfile
from playwright.sync_api import sync_playwright
S, a, b, port, browsers, tag = sys.argv[1:7]
state = S + '/repro/current.txt'
def use(d): open(state, 'w').write(d)
use(a); srv = subprocess.Popen(['node', S + '/tools/vserver.mjs', state, port]); time.sleep(1)
URL = f'http://localhost:{port}/'
PROBE = """async()=>{const t=await (await fetch('/precache-manifest.js')).text();const raw=localStorage.getItem('poke-adventure:device-save:v1');
return {revision:t.match(/APP_REVISION="(\\w+)"/)[1], screen:document.body.dataset.screen, saveBytes: raw?raw.length:0, caches: await caches.keys(),
 buttons:[...document.querySelectorAll('.top-actions button')].filter(b=>getComputedStyle(b).display!=='none'&&getComputedStyle(b.parentElement).display!=='none').map(b=>b.id)}}"""
def login(pg, create):
  pg.click('text=부모 수첩 만들기' if create else 'text=수첩 열기'); pg.wait_for_timeout(600)
  if create or pg.locator('input[type=text]:visible, input:not([type]):visible').count():
    pg.locator('input[type=text]:visible, input:not([type]):visible').first.fill('시험'); pg.wait_for_timeout(200)
  for k in '1234': pg.keyboard.press(k)
  pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
  if create:
    for k in '1234': pg.keyboard.press(k)
    pg.keyboard.press('Enter')
  pg.wait_for_timeout(2500)
out = {}
try:
  with sync_playwright() as p:
    for name in browsers.split(','):
      use(a); prof = tempfile.mkdtemp(prefix='pw-up-'+name, dir=S)
      ctx = getattr(p, name).launch_persistent_context(prof, viewport={'width':390,'height':844})
      pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function('navigator.serviceWorker.controller!==null', timeout=20000)
      login(pg, True); r1 = pg.evaluate(PROBE); ctx.close()
      use(b)
      ctx = getattr(p, name).launch_persistent_context(prof, viewport={'width':390,'height':844})
      pg = ctx.new_page(); pg.goto(URL); pg.wait_for_timeout(6000)
      r2 = pg.evaluate(PROBE); pg.screenshot(path=f'{S}/shots/upgrade-{tag}-{name}-reopen-390.png')
      if r2['screen'] in (None, 'lock', 'parent-lock') or 'lock' in str(r2['screen']): login(pg, False)
      r3 = pg.evaluate(PROBE); pg.screenshot(path=f'{S}/shots/upgrade-{tag}-{name}-390.png'); ctx.close()
      out[name] = {'1_old_1.3.0_after_create': r1, '2_reopen_after_deploy': r2, '3_after_login': r3}
finally: srv.terminate()
print(json.dumps(out, ensure_ascii=False, indent=1))
