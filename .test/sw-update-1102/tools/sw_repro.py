# 옛 리비전 서비스워커가 깔린 브라우저가 새 배포로 바뀌는지 재현한다.
import sys, json, time, subprocess, tempfile
from playwright.sync_api import sync_playwright
S, old, new, port = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
state = S + '/repro/current.txt'
def use(d): open(state, 'w').write(d)
use(old)
srv = subprocess.Popen(['node', S + '/tools/vserver.mjs', state, port])
time.sleep(1)
URL = f'http://localhost:{port}/'
PROBE = """async()=>{const r=await fetch('/precache-manifest.js');const m=(await r.text()).match(/APP_REVISION="(\\w+)"/);
const css=await (await fetch('/css/app.css')).text();
return {controller: navigator.serviceWorker.controller?.scriptURL||null, revisionViaPage: m&&m[1], appCssHasMenuBars: css.includes('menu-bars'), caches: await caches.keys(),
 settingsVisible: getComputedStyle(document.getElementById('settings-button')||document.body).display}}"""
out = {}
try:
  with sync_playwright() as p:
    for name in sys.argv[5].split(','):
      bt = getattr(p, name)
      prof = tempfile.mkdtemp(prefix='pw-'+name, dir=S)
      use(old)
      ctx = bt.launch_persistent_context(prof, viewport={'width':390,'height':844})
      pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function('navigator.serviceWorker.controller!==null', timeout=20000)
      pg.wait_for_timeout(1500); r1 = pg.evaluate(PROBE); ctx.close()
      use(new)
      ctx = bt.launch_persistent_context(prof, viewport={'width':390,'height':844})
      pg = ctx.new_page(); pg.goto(URL); pg.wait_for_timeout(6000); r2 = pg.evaluate(PROBE)
      pg.reload(); pg.wait_for_timeout(3000); r3 = pg.evaluate(PROBE); ctx.close()
      out[name] = {'1_old_visit': r1, '2_after_deploy_first_open': r2, '3_reopen': r3}
finally:
  srv.terminate()
print(json.dumps(out, ensure_ascii=False, indent=1))
