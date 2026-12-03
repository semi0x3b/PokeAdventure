# 기기 두 대(폰 390x844 = 처음 쓰던 기기, 아이패드 미니 768x1024 = 새 기기)를 브라우저 문맥 둘로 띄워
# 설정 「다른 기기와 같이 하기」 화면에서 코드로 묶고, 묶기 전·후 기록 요약과 뜬 안내 창을 남긴다(로컬 시험 수첩·메모리 동기화 서버).
# 사용: python3 pair.py <앱 폴더> <포트> <before|after> <시나리오: keys|reset> <캡처 폴더>
import sys, time, subprocess, json, os
from playwright.sync_api import sync_playwright
app, port, tag, scenario, out_dir = sys.argv[1:6]
env = {**os.environ, 'PORT': port}
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env=env, stdout=subprocess.DEVNULL); time.sleep(1.2)
URL = f'http://127.0.0.1:{port}/'
SUMMARY = """()=>{const s=GameStorage.state;return {caught:s.caught.length,keys:YardScene.keysEarned(s),keysLeft:YardScene.keysLeft(s),opened:[...(s.yardsOpen||[])].sort(),stamps:s.stamps.length,seen:s.seen.length,companions:[...s.companions]}}"""
DIALOG = """()=>{const t=document.querySelector('.modal #modal-title');return t?t.textContent.trim()+' / '+[...document.querySelectorAll('.modal p')].map(p=>p.textContent.trim()).filter(Boolean).join(' / '):'(안내 창 없음)'}"""
ALL_SEEN = "['toured','stamps','wordbook','yard','settings']"
past = lambda n: [f'2026-11-{d:02d}' for d in range(1, n + 1)]

def device(p, vw, vh, setup, reset=False):
  b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
  pg.goto(URL); pg.wait_for_timeout(1500)
  pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(500)
  pg.locator('input:visible').first.fill('시험')
  for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
  pg.locator('.modal button:visible:has-text("만들기")').first.click()
  wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(1200)
  if reset: pg.evaluate("GameStorage.reset('1234')"); pg.wait_for_timeout(300)
  pg.evaluate("s=>GameStorage.update(s)", setup); pg.evaluate("GameStorage.update({companion:%d,companions:[%d]},true)" % (setup['caught'][0], setup['caught'][0]))
  pg.reload(); pg.wait_for_timeout(3000)
  while pg.locator('.modal [data-action="close-modal"]:visible').count():
    pg.locator('.modal [data-action="close-modal"]:visible').first.click(); pg.wait_for_timeout(500)
  return b, pg

def open_sync(pg):
  pg.locator('[data-action="settings"]:visible').first.click(); pg.wait_for_timeout(600)
  pg.locator('[data-action="sync-open"]:visible').first.click(); pg.wait_for_timeout(600)

def wait(pg, expr, timeout=20):
  # dev-server 의 CSP(script-src 'self')가 wait_for_function 문자열 평가를 막아 evaluate 로 기다린다.
  end = time.time() + timeout
  while time.time() < end:
    if pg.evaluate('()=>' + expr): return
    pg.wait_for_timeout(200)
  raise TimeoutError(expr)

rows = []
try:
  with sync_playwright() as p:
    phone_setup = {'caught': list(range(1, 41)), 'stamps': past(12), 'yardsOpen': ['forest'], 'seen': eval(ALL_SEEN)}
    pad_setup = {'caught': list(range(101, 116)), 'stamps': past(3), 'seen': eval(ALL_SEEN)}
    bp, phone = device(p, 390, 844, phone_setup)
    bt, pad = device(p, 768, 1024, pad_setup, reset=(scenario == 'reset'))
    rows.append(['폰(처음 쓰던 기기)', '묶기 전', phone.evaluate(SUMMARY), ''])
    rows.append(['아이패드(새 기기)', '묶기 전', pad.evaluate(SUMMARY), ''])
    open_sync(phone); phone.locator('[data-action="sync-code"]').click()
    phone.locator('.sync-code').wait_for(state='visible', timeout=15000); code = phone.locator('.sync-code').inner_text()
    phone.locator('.modal [data-action="close-modal"]:visible').first.click(); phone.wait_for_timeout(500)
    open_sync(pad); pad.locator('#sync-join input[name=code]').fill(code); pad.locator('#sync-join [type=submit]').click()
    wait(pad, "document.body.dataset.screen==='title'&&!document.querySelector('#sync-join')"); pad.wait_for_timeout(2500)
    pad.screenshot(path=f'{out_dir}/{tag}-{scenario}-768x1024-pad-after-join.jpg', type='jpeg', quality=80)
    rows.append(['아이패드(새 기기)', '코드 넣은 직후', pad.evaluate(SUMMARY), pad.evaluate(DIALOG)])
    # 폰은 다음 맞추기(30초마다·화면 다시 볼 때)에 받는다. 여기서는 바로 맞추고 처음 화면으로 돌아간다.
    phone.evaluate("DeviceSync.syncNow()"); phone.wait_for_timeout(800)
    phone.locator('[data-action="dex"]:visible').first.click(); phone.wait_for_timeout(4500)
    # 안내 창은 화면이 바뀔 때 뜬다(game.js setScreen → yardUnlockCard). 창이 없으면 처음 화면으로 한 번 더 바꿔 본다.
    if not phone.evaluate("()=>Boolean(document.querySelector('#modal-root').firstChild)"):
      phone.locator('[data-action="nav-back"]:visible').first.click(); phone.wait_for_timeout(2500)
    phone.screenshot(path=f'{out_dir}/{tag}-{scenario}-390x844-phone-after-sync.jpg', type='jpeg', quality=80)
    rows.append(['폰(처음 쓰던 기기)', '아이패드 기록 받은 뒤', phone.evaluate(SUMMARY), phone.evaluate(DIALOG)])
    bp.close(); bt.close()
finally:
  srv.terminate()
print(json.dumps(rows, ensure_ascii=False))
