# 1.11.3 진단 건너뛰기 되돌림 캡처·검사(1.11.2 와 같은 측정). 로컬 dev-server 에 시험 수첩(피카츄 1마리, 과목 나이 없음)을 만들고 시작 단계 → 진단 첫 문제 → 결과를 찍는다.
# 사용: python3 shoot.py <앱 폴더> <포트> <before|after> <캡처 폴더>
# 잰다: 문서 스크롤·문제 창 잘림·화면 밖 버튼, 나이 타일·결과 과목 칸의 줄 수, 건너뛰기 버튼 위치·크기와 과목 진행 칸과의 겹침.
import sys, time, subprocess, json, os
from playwright.sync_api import sync_playwright
app, port, tag, out_dir = sys.argv[1:5]
os.makedirs(out_dir, exist_ok=True)
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1.2)
import atexit; atexit.register(srv.terminate)
URL = f'http://127.0.0.1:{port}/'
SIZES = [('768x1024', 768, 1024), ('1024x768', 1024, 768), ('390x844', 390, 844), ('844x390', 844, 390)]
MEASURE = """()=>{const h=innerHeight,w=innerWidth;const doc=document.scrollingElement;const card=document.querySelector('.gb-card');
const rect=e=>{if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}};
const rows=sel=>new Set([...document.querySelectorAll(sel)].map(e=>Math.round(e.getBoundingClientRect().top))).size;
const out=[...document.querySelectorAll('button:not([hidden])')].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden').filter(b=>{const r=b.getBoundingClientRect();return r.bottom>h+1||r.right>w+1||r.top<-1||r.left<-1}).map(b=>b.textContent.trim().slice(0,12));
const skip=document.querySelector('[data-action="placement-skip"]');const steps=[...document.querySelectorAll('.placement-step')];
const hit=(a,b)=>a&&b&&!(a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top);
const sr=skip?.getBoundingClientRect();
return {screen:document.body.dataset.screen,page:doc.scrollHeight-h,card:card?card.scrollHeight-card.clientHeight:0,outside:out,
 tileRows:rows('.tutorial-age'),ageRows:rows('.placement-ages .subject-age'),skip:rect(skip),
 skipOverSteps:steps.some(s=>hit(sr,s.getBoundingClientRect())),skipOverCard:hit(sr,card?.getBoundingClientRect())}}"""

def wait(pg, expr, timeout=20):
  end = time.time() + timeout
  while time.time() < end:
    if pg.evaluate('()=>' + expr): return
    pg.wait_for_timeout(200)
  raise TimeoutError(expr)

report = {}
with sync_playwright() as p:
  for name, vw, vh in SIZES:
    b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
    pg.goto(URL); pg.wait_for_timeout(1500)
    pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(500)
    pg.locator('input:visible').first.fill('시험')
    for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
    pg.locator('.modal button:visible:has-text("만들기")').first.click()
    wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(800)
    pg.evaluate("GameStorage.update({caught:[25],seen:['toured','stamps','wordbook','yard','settings'],companion:25,companions:[25],settings:{sound:false,trainerLook:'boy'}},true)")
    pg.reload(); pg.wait_for_timeout(2500)
    wait(pg, "document.body.dataset.screen==='startLevel'"); pg.wait_for_timeout(1200)
    shots = report.setdefault(name, {})
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-start.jpg', quality=80, type='jpeg'); shots['start'] = pg.evaluate(MEASURE)
    pg.click('[data-start-age="6"]'); wait(pg, "document.body.dataset.screen==='placement'"); pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-q.jpg', quality=80, type='jpeg'); shots['q'] = pg.evaluate(MEASURE)
    # 수학은 맞히고 나머지는 첫 보기: 결과에 여러 나이가 섞이게.
    while pg.evaluate("document.body.dataset.screen") == 'placement':
      pg.locator('.gb-answer').nth(0).click(); pg.wait_for_timeout(1400)
    wait(pg, "document.body.dataset.screen==='placementResult'"); pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-result.jpg', quality=80, type='jpeg'); shots['result'] = pg.evaluate(MEASURE)
    b.close()
srv.terminate(); srv.wait()
json.dump(report, open(f'{out_dir}/{tag}.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False))
