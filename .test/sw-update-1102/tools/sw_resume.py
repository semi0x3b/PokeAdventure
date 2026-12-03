# 열어 둔 화면(홈 화면 앱·탭을 다시 불러오지 않고 이어 연 경우)에서 새 배포를 받는지 본다.
import sys, json, time, subprocess, tempfile
from playwright.sync_api import sync_playwright
S, a, b, port, browsers = sys.argv[1:6]
state = S + '/repro/current.txt'
def use(d): open(state, 'w').write(d)
use(a); srv = subprocess.Popen(['node', S + '/tools/vserver.mjs', state, port]); time.sleep(1)
URL = f'http://localhost:{port}/'
REV = "async()=>{const r=await fetch('/precache-manifest.js');return (await r.text()).match(/APP_REVISION=\"(\\w+)\"/)[1]}"
out = {}
try:
  with sync_playwright() as p:
    for name in browsers.split(','):
      use(a); prof = tempfile.mkdtemp(prefix='pw-resume-'+name, dir=S)
      ctx = getattr(p, name).launch_persistent_context(prof, viewport={'width':390,'height':844})
      pg = ctx.new_page(); pg.goto(URL); pg.wait_for_function('navigator.serviceWorker.controller!==null', timeout=20000); pg.wait_for_timeout(1000)
      before = pg.evaluate(REV)
      pg.evaluate("window.__sameDocument=1")
      use(b); pg.wait_for_timeout(500)
      pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))")  # 화면으로 돌아옴
      pg.wait_for_timeout(5000)
      after = pg.evaluate(REV); reloaded = pg.evaluate("window.__sameDocument!==1")
      out[name] = {'before': before, 'after_return_to_screen': after, 'page_reloaded': reloaded}
      ctx.close()
finally: srv.terminate()
print(json.dumps(out))
