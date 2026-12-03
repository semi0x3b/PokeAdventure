# 배틀 문제 창·「어떻게 잡을까?」 창을 폰·아이패드 미니 크기로 찍는다(로컬 시험 수첩).
import sys, time, subprocess, json
from playwright.sync_api import sync_playwright
S, d, port, tag = sys.argv[1:5]; state=S+'/repro/current.txt'; open(state,'w').write(d)
srv=subprocess.Popen(['node',S+'/tools/vserver.mjs',state,port]); time.sleep(1)
RUN="""()=>{const b=document.querySelector('.gb-popup .gb-run-away');if(!b)return null;const r=b.getBoundingClientRect();const card=document.querySelector('.gb-popup .gb-card').getBoundingClientRect();
 const s=getComputedStyle(b);return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),card:[Math.round(card.x),Math.round(card.y),Math.round(card.width),Math.round(card.height)],font:s.fontSize,border:s.borderTopWidth,bg:s.backgroundColor,
 scroll:document.querySelector('.gb-popup .gb-card').scrollHeight>document.querySelector('.gb-popup .gb-card').clientHeight+1}}"""
out={}
try:
 with sync_playwright() as p:
  for vw,vh in [tuple(map(int,x.split('x'))) for x in (sys.argv[5] if len(sys.argv)>5 else '390x844,768x1024').split(',')]:
   b=p.webkit.launch(); pg=b.new_page(viewport={'width':vw,'height':vh}, service_workers='block'); pg.add_init_script("window.__said=[];if(window.speechSynthesis){const o=speechSynthesis.speak.bind(speechSynthesis);speechSynthesis.speak=u=>{__said.push({t:Math.round(performance.now()),text:u.text,guide:u.voiceGuide||'narration'});o(u);};}"); pg.goto(f'http://localhost:{port}/'); pg.wait_for_timeout(1500)
   pg.click('text=부모 수첩 만들기'); pg.wait_for_timeout(600)
   pg.locator('input:visible').first.fill('시험')
   for k in '1234': pg.locator('[data-pin-key="%s"]'%k).click()
   pg.locator('.modal button:visible:has-text("만들기")').first.click()
   pg.wait_for_function("document.body.dataset.screen!=='locked'", timeout=30000); pg.wait_for_timeout(1500)
   pg.evaluate("GameStorage.update({caught:[1,4,7,10,13,16,19,21,23,25,27,29,32,35,37], companion:25, companions:[25,1], seen:['toured','stamps','wordbook','yard','settings']})")
   pg.evaluate("GameStorage.update({companion:25, companions:[25,1]}, true)"); pg.wait_for_timeout(300)
   print('party', pg.evaluate("JSON.stringify([GameStorage.state.companion,GameStorage.state.companions])"), file=sys.stderr)
   pg.reload(); pg.wait_for_timeout(3500)
   loc=pg.locator('.modal [data-action="close-modal"]:visible')
   if loc.count(): loc.first.click(); pg.wait_for_timeout(800)
   pg.locator('.title-menu [data-action="start"]').click(); pg.wait_for_timeout(3000)
   pg.locator('button.region-card[data-region]').first.click()
   pg.wait_for_function("window.GameField&&GameField.snapshot()?.ready&&document.body.dataset.screen==='field'", timeout=30000); pg.wait_for_timeout(1500)
   pg.evaluate("()=>{GameField.setGrassEncounters?.(false);GameField.setExits?.(false);}")
   pg.locator('.field-ball-target[data-gold=false]:not([hidden])').first.click(force=True)
   pg.locator('.go-battle[data-phase=silhouette] .gb-popup .gb-answer').first.wait_for(state='visible', timeout=30000); pg.wait_for_timeout(1500)
   pg.screenshot(path=f'{S}/battle/{tag}-{vw}x{vh}-1-silhouette.png'); out[f'{vw} 그림자']=pg.evaluate(RUN)
   wild=pg.evaluate("()=>{const img=document.querySelector('.gb-pokemon');const src=img.dataset.assetSource||img.src;const id=Number(src.match(/\\/(\\d+)\\.(?:webp|png)/)?.[1]);return POKEMON.find(v=>v.id===id).name;}")
   pg.evaluate('window.__said.length=0;window.__t0=Math.round(performance.now())'); pg.locator('.gb-answer').filter(has_text=wild).first.click()
   pg.wait_for_function("document.querySelector('[data-method=attack]')||document.querySelector('.go-battle[data-phase=question] .gb-popup .gb-answer')", timeout=40000); pg.wait_for_timeout(1500)
   out[f'{vw} 맞힌 뒤 말한 것(ms, 정답 누른 때부터)']=pg.evaluate("window.__said.map(x=>[x.t-__t0,x.guide,x.text])")
   if pg.locator('[data-method=attack]:visible').count():
     pg.screenshot(path=f'{S}/battle/{tag}-{vw}x{vh}-2-method.png'); out[f'{vw} 어떻게 잡을까']=pg.evaluate(RUN)
     pg.locator('[data-method=attack]').click(force=True)
     pg.locator('.go-battle[data-phase=question] .gb-popup .gb-answer').first.wait_for(state='visible', timeout=30000); pg.wait_for_timeout(2000)
   else: out[f'{vw} 어떻게 잡을까']='안 뜸(열매 배틀)'
   pg.screenshot(path=f'{S}/battle/{tag}-{vw}x{vh}-3-question.png'); out[f'{vw} 문제']=pg.evaluate(RUN)
   b.close()
finally: srv.terminate()
print(json.dumps(out, ensure_ascii=False))
