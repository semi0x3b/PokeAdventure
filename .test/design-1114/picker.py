# 마당 고르기 창: 다른 마을 포켓몬 숨기기 확인(1.11.4). 사용: python3 picker.py <앱 폴더> <포트> <캡처 폴더>
# ① 45마리·풀밭 1~10·눈 11~13·로봇 14 → 풀밭 고르기 창: 11~14 안 보임, 10/10, 나머지 잠김
# ② 로봇 마을에서 14를 빼고 다시 열기 → 14 보임
# ③ 10마리 모두 풀밭에 둔 수첩으로 눈의 마을 고르기 창 → 안내 한 줄(캡처)
import sys, time, subprocess, json, os
from playwright.sync_api import sync_playwright
app, port, out_dir = sys.argv[1:4]
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1.2)
import atexit; atexit.register(srv.terminate)
URL = f'http://127.0.0.1:{port}/'
SIZES = [('768x1024', 768, 1024), ('1024x768', 1024, 768), ('390x844', 390, 844), ('844x390', 844, 390)]
SEEN = ['toured', 'stamps', 'wordbook', 'yard', 'settings']
PICKED = """()=>{const ids=[...document.querySelectorAll('[data-yard-pick]')].map(b=>Number(b.dataset.yardPick));
return {shown:ids.length,hidden:[11,12,13,14].filter(i=>!ids.includes(i)),count:document.querySelector('.yard-count')?.textContent,
 locked:document.querySelectorAll('.yard-choice.locked').length,active:document.querySelectorAll('.yard-choice.active').length,
 empty:document.querySelector('.yard-picker-empty')?.textContent||null,where:document.querySelectorAll('.yard-choice-where,.yard-choice.elsewhere').length,
 page:document.scrollingElement.scrollHeight-innerHeight}}"""

def wait(pg, expr, timeout=20):
  end = time.time() + timeout
  while time.time() < end:
    if pg.evaluate('()=>' + expr): return
    pg.wait_for_timeout(200)
  raise TimeoutError(expr)

def act(pg, action):
  pg.evaluate("a=>{const b=document.createElement('button');b.dataset.action=a;b.hidden=true;document.body.append(b);b.click();b.remove();}", action)

def close_modal(pg):
  for _ in range(3):
    loc = pg.locator('#modal-root [data-action="close-modal"]:visible')
    if not loc.count(): return
    loc.first.click(); pg.wait_for_timeout(600)

def start(p, vw, vh, state):
  b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
  pg.goto(URL); pg.wait_for_timeout(1500)
  pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
  pg.locator('input:visible').first.fill('시험')
  for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
  pg.locator('.modal button:visible:has-text("만들기")').first.click()
  wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(800)
  pg.evaluate("s=>GameStorage.update(s,true)", state)
  pg.reload(); pg.wait_for_timeout(2500); close_modal(pg)
  return b, pg

def open_picker(pg, theme):
  close_modal(pg)
  act(pg, 'yard'); wait(pg, "['yards','yard'].includes(document.body.dataset.screen)"); pg.wait_for_timeout(1200)
  if pg.evaluate("document.body.dataset.screen") == 'yard': act(pg, 'nav-back'); wait(pg, "document.body.dataset.screen==='yards'"); pg.wait_for_timeout(1200)
  pg.locator(f'[data-yard-theme="{theme}"]').click(); wait(pg, "document.body.dataset.screen==='yard'"); pg.wait_for_timeout(1500)
  pg.locator('[data-yard-action="party"]').click(force=True); pg.wait_for_selector('#modal-root .modal'); pg.wait_for_timeout(700)

report = {}
settings = {'sound': False, 'trainerLook': 'boy', 'mathAge': 5, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5}
with sync_playwright() as p:
  for name, vw, vh in SIZES:
    r = report.setdefault(name, {})
    b, pg = start(p, vw, vh, {'caught': list(range(1, 46)), 'companion': 25, 'companions': [25, 1], 'yard': list(range(1, 11)), 'yards': {'snow': [11, 12, 13], 'robot': [14]}, 'yardsOpen': ['robot'], 'seen': SEEN, 'settings': settings})
    open_picker(pg, 'meadow'); r['1 풀밭'] = pg.evaluate(PICKED)
    close_modal(pg)
    pg.evaluate("GameStorage.update({yards:{...GameStorage.state.yards,robot:[]}},true)"); pg.wait_for_timeout(500)
    open_picker(pg, 'meadow'); r['2 로봇에서 뺀 뒤'] = pg.evaluate(PICKED)
    b.close()
    b, pg = start(p, vw, vh, {'caught': list(range(1, 11)), 'companion': 1, 'companions': [1], 'yard': list(range(1, 11)), 'seen': SEEN, 'settings': settings})
    open_picker(pg, 'snow'); r['3 모두 다른 마을'] = pg.evaluate(PICKED)
    pg.screenshot(path=f'{out_dir}/after-{name}-picker-empty.jpg', quality=80, type='jpeg')
    b.close()
srv.terminate(); srv.wait()
json.dump(report, open(f'{out_dir}/picker.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=1))
