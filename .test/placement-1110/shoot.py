# 시작 진단(1.11.0) 화면 캡처·넘침 검사. 로컬 dev-server 에 시험 수첩을 만들고(피카츄 1마리, 과목 나이 없음) 시작 단계 → 진단 → 결과를 찍는다.
# 사용: python3 shoot.py <앱 폴더> <포트> <before|after> <캡처 폴더>
# before 는 1.10.4(시작 단계 화면만), after 는 진단 문제(과목마다 첫 문제)·결과·설정 「문제로 맞추기」까지.
# 넘침 검사: 문서 스크롤(scrollHeight > 창 높이), 문제 창 잘림(.gb-card scrollHeight > clientHeight), 화면 밖 버튼을 진단 문제마다 잰다.
import sys, time, subprocess, json, os
from playwright.sync_api import sync_playwright
app, port, tag, out_dir = sys.argv[1:5]
os.makedirs(out_dir, exist_ok=True)
srv = subprocess.Popen(['node', 'tools/dev-server.mjs'], cwd=app, env={**os.environ, 'PORT': port}, stdout=subprocess.DEVNULL); time.sleep(1.2)
import atexit; atexit.register(srv.terminate)
URL = f'http://127.0.0.1:{port}/'
SIZES = [('768x1024', 768, 1024), ('1024x768', 1024, 768), ('390x844', 390, 844), ('844x390', 844, 390)]
OVERFLOW = """()=>{const h=innerHeight,w=innerWidth;const doc=document.scrollingElement;const card=document.querySelector('.gb-card');
const out=[...document.querySelectorAll('button:not([hidden])')].filter(b=>b.getClientRects().length&&getComputedStyle(b).visibility!=='hidden').filter(b=>{const r=b.getBoundingClientRect();return r.bottom>h+1||r.right>w+1||r.top<-1||r.left<-1}).map(b=>b.textContent.trim().slice(0,12));
return {screen:document.body.dataset.screen,question:document.querySelector('[data-question-id]')?.dataset.questionId||'',page:doc.scrollHeight-h,card:card?card.scrollHeight-card.clientHeight:0,outside:out}}"""

def wait(pg, expr, timeout=20):
  end = time.time() + timeout
  while time.time() < end:
    if pg.evaluate('()=>' + expr): return
    pg.wait_for_timeout(200)
  raise TimeoutError(expr)

def start(p, vw, vh):
  b = p.webkit.launch(); pg = b.new_page(viewport={'width': vw, 'height': vh}, service_workers='block')
  pg.goto(URL); pg.wait_for_timeout(1500)
  pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(500)
  pg.locator('input:visible').first.fill('시험')
  for k in '1234': pg.locator('[data-pin-key="%s"]' % k).click()
  pg.locator('.modal button:visible:has-text("만들기")').first.click()
  wait(pg, "document.body.dataset.screen!=='locked'", 30); pg.wait_for_timeout(800)
  # 튜토리얼에서 피카츄를 잡은 직후와 같은 기록(소리 끔: 읽기·음악 없이 캡처). 다시 열면 시작 단계가 뜬다.
  pg.evaluate("GameStorage.update({caught:[25],seen:['toured','stamps','wordbook','yard','settings'],companion:25,companions:[25],settings:{sound:false,trainerLook:'boy'}},true)")
  pg.reload(); pg.wait_for_timeout(2500)
  wait(pg, "document.body.dataset.screen==='startLevel'")
  pg.wait_for_timeout(1200)
  return b, pg

report = {}
with sync_playwright() as p:
  for name, vw, vh in SIZES:
    b, pg = start(p, vw, vh)
    shots = report.setdefault(name, {})
    pg.screenshot(path=f'{out_dir}/{tag}-{name}-start.jpg', quality=80, type='jpeg'); shots['start'] = pg.evaluate(OVERFLOW)
    if tag == 'after':
      pg.click('[data-start-age="6"]'); wait(pg, "document.body.dataset.screen==='placement'"); pg.wait_for_timeout(1500)
      seen, turn = set(), 0
      while pg.evaluate("document.body.dataset.screen") == 'placement' and turn < 14:
        area = pg.evaluate("document.querySelector('.placement-step.is-now')?.textContent||''")
        metric = pg.evaluate(OVERFLOW); shots[f'q{turn}'] = metric
        if area not in seen:
          seen.add(area); pg.screenshot(path=f'{out_dir}/{tag}-{name}-q-{len(seen)}.jpg', quality=80, type='jpeg')
        # 수학·영어는 맞히고, 한글·창의력은 틀린다(올라가고 내려가는 경로를 함께 본다).
        right = pg.evaluate("document.querySelector('.placement-step.is-now')?.textContent||''") in ('수학', '영어', '')
        answer = pg.evaluate("""r=>{const q=document.querySelector('[data-question-id]').dataset.questionId;const item=window.QUESTIONS.find(x=>x.id===q);
          const buttons=[...document.querySelectorAll('.gb-answer')];const i=buttons.findIndex(b=>(b.querySelector('.gb-answer-label')?.textContent)===item.answer);return r?i:(i+1)%buttons.length}""", right)
        pg.locator('.gb-answer').nth(answer).click(); pg.wait_for_timeout(1400); turn += 1
      wait(pg, "document.body.dataset.screen==='placementResult'"); pg.wait_for_timeout(1500)
      pg.screenshot(path=f'{out_dir}/{tag}-{name}-result.jpg', quality=80, type='jpeg'); shots['result'] = pg.evaluate(OVERFLOW)
      shots['ages'] = pg.evaluate("[...document.querySelectorAll('.placement-ages output')].map(o=>o.textContent)")
      pg.click('[data-action="placement-apply"]'); wait(pg, "!document.body.dataset.screen.startsWith('placement')"); pg.wait_for_timeout(1500)
      shots['saved'] = pg.evaluate("['mathAge','koreanAge','englishAge','creativeAge'].map(k=>GameStorage.state.settings[k])")
      # 처음 화면에 뜨는 출석 도장 창 등은 닫는다.
      while pg.locator('.modal [data-action="close-modal"]:visible').count():
        pg.locator('.modal [data-action="close-modal"]:visible').first.click(); pg.wait_for_timeout(500)
      # 설정 「과목별로 다르게」 펼침 + 새 버튼.
      pg.locator('[data-action="menu"]:visible, [data-action="settings"]:visible').first.click(); pg.wait_for_timeout(700)
      if pg.locator('.menu-grid [data-action="settings"]').count(): pg.locator('.menu-grid [data-action="settings"]').first.click(); pg.wait_for_timeout(700)
      pg.locator('details[data-group="subjects"] summary').click(); pg.wait_for_timeout(500)
      pg.screenshot(path=f'{out_dir}/{tag}-{name}-settings.jpg', quality=80, type='jpeg')
      shots['settings'] = pg.evaluate("()=>{const m=document.querySelector('.modal');return {modal:m.scrollHeight-m.clientHeight,page:document.scrollingElement.scrollHeight-innerHeight}}")
      pg.click('[data-action="placement-open"]'); wait(pg, "document.body.dataset.screen==='placement'"); pg.wait_for_timeout(1500)
      pg.screenshot(path=f'{out_dir}/{tag}-{name}-again-q.jpg', quality=80, type='jpeg')
      while pg.evaluate("document.body.dataset.screen") == 'placement':
        pg.locator('.gb-answer').nth(0).click(); pg.wait_for_timeout(1400)
      wait(pg, "document.body.dataset.screen==='placementResult'"); pg.wait_for_timeout(1500)
      pg.screenshot(path=f'{out_dir}/{tag}-{name}-again-result.jpg', quality=80, type='jpeg'); shots['againResult'] = pg.evaluate(OVERFLOW)
    b.close()
srv.terminate(); srv.wait()
json.dump(report, open(f'{out_dir}/{tag}.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False))
