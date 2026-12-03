# 메뉴 화면 전부를 폰·아이패드 미니 크기로 찍고, 위쪽 막대에 보이는 버튼과 같은 일을 하는 버튼 중복을 센다.
import sys, time, subprocess, json
sys.path.insert(0, sys.argv[1]+'/tools'); from pngcolors import colors
from playwright.sync_api import sync_playwright
S, d, port, tag = sys.argv[1:5]; state=S+'/repro/current.txt'; open(state,'w').write(d)
srv=subprocess.Popen(['node',S+'/tools/vserver.mjs',state,port]); time.sleep(1)
AUDIT = """()=>{const vis=e=>{if(!e.isConnected)return false;const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;
 for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);if(s.display==='none'||s.visibility==='hidden'||s.opacity==='0')return false;}return true;};
 const btns=[...document.querySelectorAll('button,[role=button],a[href]')].filter(vis);
 const key=b=>b.dataset.action?('action:'+b.dataset.action+(b.dataset.gen?':'+b.dataset.gen:'')+(b.dataset.id?':'+b.dataset.id:'')):null;
 const counts={};for(const b of btns){const k=key(b);if(k)counts[k]=(counts[k]||0)+1;}
 const dup=Object.entries(counts).filter(([,n])=>n>1);
 const top=[...document.querySelectorAll('.topbar button')].filter(vis).map(b=>b.id||b.dataset.action);
 const blank=[...document.querySelectorAll('.topbar button')].filter(vis).filter(b=>!b.textContent.trim()&&!b.querySelector('.ui-icon,img,.menu-bars i')).map(b=>b.id);
 const menuBars=[...document.querySelectorAll('.menu-bars i')].filter(vis).length;
 return {screen:document.body.dataset.screen, top, blankTop:blank, menuBarsVisible:menuBars, duplicates:dup, scrollH:document.scrollingElement.scrollHeight, viewH:innerHeight}}"""
def dismiss(pg):
  for t in ['건너뛰기','건너뛸게요','나중에','닫기','좋아요','확인','시작하기']:
    loc=pg.locator(f'button:visible:has-text("{t}")')
    if loc.count():
      try: loc.first.click(timeout=1500); pg.wait_for_timeout(700)
      except Exception: pass
def goto(pg, action):
  pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
  direct=pg.locator(f'main [data-action="{action}"]:visible')
  if direct.count(): direct.first.click(); pg.wait_for_timeout(1500); return 'card'
  menu=pg.locator('#menu-button:visible')
  if menu.count():
    try: menu.click(timeout=3000)
    except Exception: return None
    pg.wait_for_timeout(900)
    tile=pg.locator(f'.menu-grid [data-action="{action}"]')
    if tile.count(): tile.first.click(); pg.wait_for_timeout(1500); return 'menu'
    pg.keyboard.press('Escape')
  return None
out={}
try:
 with sync_playwright() as p:
  for vw,vh in ([(768,1024)] if 'nosw' in tag else [(390,844),(768,1024)]):
   b=p.webkit.launch(); pg=b.new_page(viewport={'width':vw,'height':vh}, service_workers=('block' if 'nosw' in tag else 'allow')); pg.goto(f'http://localhost:{port}/'); pg.wait_for_timeout(1500)
   pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
   pg.locator('input:visible').first.fill('시험'); pg.wait_for_timeout(200)
   for k in '1234': pg.locator('[data-pin-key="%s"]'%k).click()
   pg.wait_for_timeout(300)
   btn=pg.locator('.modal button:visible:has-text("만들기")')
   if btn.count() and btn.first.is_enabled(): btn.first.click()
   pg.wait_for_function("document.body.dataset.screen!=='locked'", timeout=30000); pg.wait_for_timeout(2000)
   pg.evaluate("GameStorage.update({caught:[1,4,7,10,13,16,19,21,23,25,27,29,32,35,37], companion:25, companions:[25,1], seen:['toured','stamps','wordbook','yard','settings']})")
   pg.wait_for_timeout(500); pg.reload(); pg.wait_for_timeout(4000)
   if pg.evaluate('document.body.dataset.screen')=='locked':
     pg.click('text=수첩 열기'); pg.wait_for_timeout(600)
     inp=pg.locator('.modal input[type=text]:visible, .modal input:not([type]):visible')
     if inp.count() and not inp.first.input_value(): inp.first.fill('시험')
     keys=pg.locator('[data-pin-key="1"]:visible')
     if keys.count():
       for k in '1234': pg.locator('[data-pin-key="%s"]'%k).click()
     else:
       pg.locator('.modal input[type=password]:visible, .modal input[inputmode=numeric]:visible').first.fill('1234')
     pg.wait_for_timeout(300)
     go=pg.locator('.modal button:visible:has-text("열기"), .modal button:visible:has-text("이어")')
     if go.count() and go.first.is_enabled(): go.first.click()
     pg.wait_for_timeout(5000)
   for _ in range(2): dismiss(pg)
   print('ready', pg.evaluate('document.body.dataset.screen'), file=sys.stderr)
   for name in (['title','dex'] if 'nosw' in tag else ['title','dex','regions','yard','wordbook']):
     how = 'start' if name=='title' else goto(pg, name)
     dismiss(pg); pg.wait_for_timeout(800)
     if how is None and name!='title':
       for label in {'dex':['도감'],'regions':['지도','모험'],'yard':['마당'],'wordbook':['글자']}[name]:
         loc=pg.locator(f'main button:visible:has-text("{label}")')
         if loc.count():
           try: loc.first.click(timeout=3000); pg.wait_for_timeout(1500); how='text:'+label; break
           except Exception: pass
     a=pg.evaluate(AUDIT); a['how']=how
     icons=pg.locator('.ui-icon:visible'); blank=[]; total=0
     for i in range(min(icons.count(),40)):
       el=icons.nth(i)
       try:
         bb=el.bounding_box()
         if not bb or bb['y']>vh or bb['y']+bb['height']<0 or bb['width']<8: continue
         total+=1
         if colors(el.screenshot(timeout=3000))<12: blank.append(el.get_attribute('class'))
       except Exception: pass
     a['icons']=total; a['blankIcons']=blank
     f=f'{S}/shots/screens/{tag}-{vw}x{vh}-{name}.png'; pg.screenshot(path=f)
     out[f'{vw}x{vh} {name}']=a
     if pg.locator('#menu-button:visible').count():
      try:
       pg.click('#menu-button', timeout=3000); pg.wait_for_timeout(900)
       out[f'{vw}x{vh} {name} ☰']=pg.evaluate("[...document.querySelectorAll('.menu-grid [data-action]')].map(b=>b.dataset.action)")
       pg.screenshot(path=f.replace('.png','-menu.png')); pg.keyboard.press('Escape'); pg.wait_for_timeout(600)
      except Exception as e: out[f'{vw}x{vh} {name} ☰']='☰ 눌러도 반응 없음: '+str(e).splitlines()[0][:80]
   b.close()
finally: srv.terminate()
print(json.dumps(out, ensure_ascii=False))
