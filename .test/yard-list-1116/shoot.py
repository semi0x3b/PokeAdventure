# 1.11.6 마을 고르기 목록 큰 카드(폰 2열·아이패드 3열)+스크롤 전·후 캡처.
# 사용: python3 shoot.py <앱 폴더> <포트> <before|after> <캡처 폴더>
# 로컬 dev-server 에 시험 수첩(45마리, 눈의 마을·로봇 마을 열림, 열쇠 남음)을 만들고 마을 목록을 4개 크기로 찍는다.
# 잰다: 문서 스크롤, 좌우로 잘린 타일 수, 타일 크기 최소값, 칸을 넘친 글씨, 15px 미만 글씨.
# 맨 아래로 스크롤한 뒤 한 장 더 찍고 제목·열쇠 수 줄이 맨 위에 그대로 있는지, 마지막 칸이 다 보이는지 잰다.
import sys, time, subprocess, json, os
from playwright.sync_api import sync_playwright
app, port, tag, out_dir = sys.argv[1:5]
os.makedirs(out_dir, exist_ok=True)
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1.2)
import atexit; atexit.register(srv.terminate)
URL = f'http://127.0.0.1:{port}/'
SIZES = [('768x1024', 768, 1024), ('1024x768', 1024, 768), ('390x844', 390, 844), ('844x390', 844, 390)]
MEASURE = """()=>{const h=innerHeight,w=innerWidth;const doc=document.scrollingElement;
const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
const tiles=[...document.querySelectorAll('.yard-tile')];
const cut=tiles.filter(t=>{const r=t.getBoundingClientRect();return r.right>w+1||r.left<-1}).length;
const sizes=tiles.map(t=>t.getBoundingClientRect());
const textCut=[...document.querySelectorAll('.yard-tile-name,.yard-tile-count,.yard-tile-hint')].filter(e=>{const r=e.getBoundingClientRect(),p=e.closest('.yard-tile').getBoundingClientRect();return e.scrollWidth>e.clientWidth+1||r.bottom>p.bottom-1||r.right>p.right+1}).map(e=>e.textContent.trim().slice(0,10));
const art=[...document.querySelectorAll('.yard-tile-art,.yard-tile-lock')].map(e=>e.getBoundingClientRect().height);
const tiny=[...document.querySelectorAll('.yard-list-screen *')].filter(e=>vis(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(e).fontSize)<15).map(e=>e.className+':'+getComputedStyle(e).fontSize);
const list=document.querySelector('.yard-list-screen');const cols=getComputedStyle(document.querySelector('.yard-list')).gridTemplateColumns.split(' ').length;
return {screen:document.body.dataset.screen,page:doc.scrollHeight-h,listScroll:list.scrollHeight-list.clientHeight,tiles:tiles.length,cols,cut,minTileH:Math.round(Math.min(...sizes.map(r=>r.height))),minTileW:Math.round(Math.min(...sizes.map(r=>r.width))),minArtH:Math.round(Math.min(...art)),textCut,tiny:[...new Set(tiny)].slice(0,8)}}"""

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

STATE = {
  'caught': list(range(1, 46)), 'companion': 25, 'companions': [25, 1],
  'yard': list(range(1, 11)), 'yards': {'snow': [11, 12, 13], 'robot': [14]}, 'yardsOpen': ['robot'],
  'seen': ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
  'settings': {'sound': False, 'trainerLook': 'boy', 'mathAge': 5, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5},
}
# NEWBIE=1: 처음 시작한 수첩(3마리, 눈의 마을 잠김·열쇠 없음) — 가장 긴 안내 「7마리 더 잡으면 열려요」·「열쇠가 필요해요」.
if os.environ.get('NEWBIE'):
  STATE = {**STATE, 'caught': [1, 4, 7], 'companions': [1], 'companion': 1, 'yard': [1, 4, 7], 'yards': {}, 'yardsOpen': []}
report = {}
with sync_playwright() as p:
  for name, vw, vh in SIZES:
    b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
    pg.goto(URL); pg.wait_for_timeout(1500)
    pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
    pg.locator('input:visible').first.fill('시험')
    for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
    pg.locator('.modal button:visible:has-text("만들기")').first.click()
    wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(800)
    pg.evaluate("s=>GameStorage.update(s,true)", STATE)
    pg.reload(); pg.wait_for_timeout(2500); close_modal(pg)
    wait(pg, "document.body.dataset.screen==='title'"); close_modal(pg)
    act(pg, 'yard'); wait(pg, "document.body.dataset.screen==='yards'"); pg.wait_for_timeout(2000)
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-yards.png')
    report[name] = pg.evaluate(MEASURE)
    pg.evaluate("window.scrollTo(0, document.scrollingElement.scrollHeight)"); pg.wait_for_timeout(600)
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-yards-bottom.png')
    report[name]['bottom'] = pg.evaluate("""()=>{const head=document.querySelector('.yard-list-head').getBoundingClientRect();const tiles=[...document.querySelectorAll('.yard-tile')];const last=tiles.at(-1).getBoundingClientRect();
const hidden=tiles.filter(t=>{const r=t.getBoundingClientRect();return r.top<head.bottom-1&&r.bottom>0}).length;
return {scrollY:Math.round(scrollY),headTop:Math.round(head.top),headBottom:Math.round(head.bottom),lastBottom:Math.round(last.bottom),innerHeight,underHead:hidden}}""")
    b.close()
srv.terminate(); srv.wait()
json.dump(report, open(f'{out_dir}/{tag}.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=0))
