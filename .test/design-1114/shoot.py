# 1.11.4 디자인 판정 표 1~4(작은 글씨·굵기·비활성·버튼 모서리) + 마당 고르기 다른 마을 숨기기 전·후 캡처.
# 사용: python3 shoot.py <앱 폴더> <포트> <before|after> <캡처 폴더>
# 로컬 dev-server 에 시험 수첩(45마리·도장 5개 선물 대기·기분 스티커·눈의 마을/로봇 마을에 친구, 소리 끔, 과목 나이 5세)을 만들고
# 로그인 창 → 도장판 → 선물 받고 도감(NEW) → 설정(과목별 펼침) → 마을 목록 → 풀밭 마당 고르기 창 → 글자 쓰기 → 배틀(어떻게 잡을까·문제)을 찍는다.
# 잰다: 문서 스크롤, 창(.modal) 안 스크롤, 화면 밖 버튼, 글씨가 칸을 넘는 곳(줄임표 아닌 넘침), 15px 미만 글씨 수.
import sys, time, subprocess, json, os, datetime
from playwright.sync_api import sync_playwright
app, port, tag, out_dir = sys.argv[1:5]
only = sys.argv[5].split(',') if len(sys.argv) > 5 else None
os.makedirs(out_dir, exist_ok=True)
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1.2)
import atexit; atexit.register(srv.terminate)
URL = f'http://127.0.0.1:{port}/'
SIZES = [('768x1024', 768, 1024), ('1024x768', 1024, 768), ('390x844', 390, 844), ('844x390', 844, 390)]
if only: SIZES = [s for s in SIZES if s[0] in only]
MEASURE = """()=>{const h=innerHeight,w=innerWidth;const doc=document.scrollingElement;
const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
const modal=document.querySelector('#modal-root .modal');
const out=[...document.querySelectorAll('button:not([hidden])')].filter(vis).filter(b=>{const r=b.getBoundingClientRect();return r.bottom>h+1||r.right>w+1||r.top<-1||r.left<-1}).map(b=>(b.textContent.trim()||b.getAttribute('aria-label')||'').slice(0,12));
const spill=[...document.querySelectorAll('body *')].filter(e=>vis(e)&&e.children.length===0&&e.textContent.trim()).filter(e=>{const s=getComputedStyle(e);return s.textOverflow!=='ellipsis'&&s.overflow!=='visible'&&e.scrollWidth>e.clientWidth+1}).map(e=>e.className+':'+e.textContent.trim().slice(0,10));
const tiny=[...document.querySelectorAll('body *')].filter(e=>vis(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(e).fontSize)<15).map(e=>e.className+':'+getComputedStyle(e).fontSize);
return {screen:document.body.dataset.screen,page:doc.scrollHeight-h,modal:modal?modal.scrollHeight-modal.clientHeight:null,outside:out,spill:spill.slice(0,8),tiny:[...new Set(tiny)].slice(0,8)}}"""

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

seoul = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)
days = [(seoul - datetime.timedelta(days=n)).strftime('%Y-%m-%d') for n in range(1, 6)]
moods = dict(zip(days, ['joy', 'sad', 'calm', 'angry', 'joy']))
STATE = {
  'caught': list(range(1, 46)), 'companion': 25, 'companions': [25, 1], 'stamps': days, 'stampRewards': 0, 'moods': moods,
  'yard': list(range(1, 11)), 'yards': {'snow': [11, 12, 13]}, 'yardsOpen': ['robot'],
  'seen': ['toured', 'stamps', 'wordbook', 'yard', 'settings'],
  'settings': {'sound': False, 'trainerLook': 'boy', 'mathAge': 5, 'koreanAge': 5, 'englishAge': 5, 'creativeAge': 5},
}
STATE['yards']['robot'] = [14]

report = {}
with sync_playwright() as p:
  for name, vw, vh in SIZES:
    b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
    shots = report.setdefault(name, {})
    def shot(key):
      pg.wait_for_timeout(700)
      pg.screenshot(path=f'{out_dir}/{tag}-{name}-{key}.jpg', quality=80, type='jpeg'); shots[key] = pg.evaluate(MEASURE)
    pg.goto(URL); pg.wait_for_timeout(1500)
    pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
    shot('login')
    pg.locator('input:visible').first.fill('시험')
    for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
    pg.locator('.modal button:visible:has-text("만들기")').first.click()
    wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(800)
    pg.evaluate("s=>GameStorage.update(s,true)", STATE)
    pg.reload(); pg.wait_for_timeout(2500); close_modal(pg)
    wait(pg, "document.body.dataset.screen==='title'"); close_modal(pg)
    act(pg, 'stamps'); pg.wait_for_selector('.modal--stamps'); shot('stamps')
    pg.locator('[data-action="stamp-gift-open"]').click()
    pg.locator('[data-action="gift-close"]').wait_for(state='visible', timeout=20000); pg.wait_for_timeout(2500)
    pg.locator('[data-action="gift-close"]').click(); pg.wait_for_timeout(1200); close_modal(pg)
    act(pg, 'dex'); wait(pg, "document.body.dataset.screen==='dex'"); pg.wait_for_timeout(1800); shot('dex')
    pg.evaluate("document.querySelector('.dex-new')?.closest('.dex-entry')?.scrollIntoView({block:'center'})"); shot('dexnew')
    act(pg, 'settings'); pg.wait_for_selector('.modal--settings')
    pg.evaluate("document.querySelector('.setting-more[data-group=\"subjects\"]').open=true"); shot('settings')
    close_modal(pg)
    act(pg, 'yard'); wait(pg, "document.body.dataset.screen==='yards'"); pg.wait_for_timeout(1500); shot('yards')
    pg.locator('[data-yard-theme="meadow"], [data-theme="meadow"]').first.click()
    wait(pg, "document.body.dataset.screen==='yard'"); pg.wait_for_timeout(1500)
    pg.locator('[data-yard-action="party"]').click(); pg.wait_for_selector('.yard-picker'); shot('picker')
    close_modal(pg)
    act(pg, 'wordbook'); wait(pg, "document.body.dataset.screen==='wordbook'"); pg.wait_for_timeout(2500); close_modal(pg); shot('wordbook')
    # 배틀: 필드 → 일반 공 → 그림자 맞히기 → 어떻게 잡을까 → 문제
    try:
      act(pg, 'regions'); wait(pg, "document.body.dataset.screen==='regions'"); pg.wait_for_timeout(1200)
      pg.locator('button.region-card[data-region]').first.click()
      wait(pg, "window.GameField&&GameField.snapshot()?.ready&&document.body.dataset.screen==='field'", 30); pg.wait_for_timeout(1500)
      pg.evaluate("()=>{GameField.setGrassEncounters?.(false);GameField.setExits?.(false);}")
      pg.locator('.field-ball-target[data-gold=false]:not([hidden])').first.click(force=True)
      pg.locator('.go-battle[data-phase=silhouette] .gb-popup .gb-answer').first.wait_for(state='visible', timeout=30000); pg.wait_for_timeout(1500)
      wild = pg.evaluate("()=>{const img=document.querySelector('.gb-pokemon');const src=img.dataset.assetSource||img.src;const id=Number(src.match(/\\/(\\d+)\\.(?:webp|png)/)?.[1]);return POKEMON.find(v=>v.id===id).name;}")
      pg.locator('.gb-answer').filter(has_text=wild).first.click()
      wait(pg, "Boolean(document.querySelector('[data-method=attack]')||document.querySelector('.go-battle[data-phase=question] .gb-popup .gb-answer'))", 40); pg.wait_for_timeout(1500)
      if pg.locator('[data-method=attack]:visible').count():
        shot('method')
        pg.locator('[data-method=attack]').click(force=True)
        pg.locator('.go-battle[data-phase=question] .gb-popup .gb-answer').first.wait_for(state='visible', timeout=30000); pg.wait_for_timeout(2000)
      shot('question')
    except Exception as error:
      shots['battle-error'] = str(error)[:200]
    b.close()
srv.terminate(); srv.wait()
json.dump(report, open(f'{out_dir}/{tag}.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False))
