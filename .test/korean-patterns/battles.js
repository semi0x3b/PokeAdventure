// 새 한글 패턴을 실제 배틀 문제 창에 띄워 찍는다. PAIRS: 한 배틀에 낼 [패턴, 패턴](각 패턴에서 글·보기·들을 말이 가장 긴 문제 = 가장 빠듯한 화면).
// 소리를 끈 상태라 듣기 문제는 들을 말이 제목에 글자로 붙는다(제목이 가장 긴 경우).
const p=p0;
for(const [first,second] of CFG.pairs){
  const ids=await p.evaluate(([a,b])=>[a,b].map(name=>{const size=q=>(q.prompt+q.options.join('')+(q.listen||'')+(q.visual||'')).length;return QUESTIONS.filter(q=>q.area==='korean'&&q.pattern===name).reduce((best,q)=>size(q)>size(best)?q:best).id;}),[first,second]);
  await p.evaluate(ids=>{__picks.push(ids);},ids);
  await p.locator('.field-ball-target[data-gold=false]:not([hidden])').first().waitFor({state:'attached',timeout:30000});await p.locator('.field-ball-target[data-gold=false]:not([hidden])').first().click({force:true});
  await p.locator('.go-battle[data-phase=silhouette] .gb-popup .gb-answer').first().waitFor({state:'visible',timeout:30000});await settle(p);
  const wild=await p.evaluate(()=>{const img=document.querySelector('.gb-pokemon');const src=img.dataset.assetSource||img.src;const id=Number(src.match(/\/(\d+)\.(?:webp|png)/)?.[1]);return POKEMON.find(v=>v.id===id).name;});
  await p.locator('.gb-answer').filter({hasText:wild}).first().click();
  await p.locator('[data-method=attack]').waitFor({state:'visible',timeout:25000});await p.locator('[data-method=attack]').click({force:true});
  for(const [index,id] of ids.entries()){
    await p.locator('.go-battle:has([data-question-id="'+id+'"]) .gb-answer').first().waitFor({state:'visible',timeout:25000});await settle(p);
    const name=[first,second][index];
    await shot(p,name);
    const fit=await p.evaluate(()=>{const doc=document.scrollingElement;const card=document.querySelector('.go-battle .gb-card').getBoundingClientRect();const answers=[...document.querySelectorAll('.go-battle .gb-answer')].map(e=>e.getBoundingClientRect());const art=document.querySelector('.go-battle .gb-art')?.getBoundingClientRect();const vertical=document.querySelector('.learning-vertical')?.getBoundingClientRect();
      const inside=b=>b.top>=0&&b.left>=0&&b.bottom<=innerHeight+0.5&&b.right<=innerWidth+0.5;
      return{scroll:doc.scrollHeight>innerHeight+1||doc.scrollWidth>innerWidth+1,cardInside:inside(card),answersInside:answers.every(inside),answers:answers.length,minAnswerH:Math.round(Math.min(...answers.map(b=>b.height))),clipped:[...document.querySelectorAll('.go-battle .gb-card *')].filter(e=>{const s=getComputedStyle(e);return /auto|scroll|hidden/.test(s.overflowY)&&e.scrollHeight>e.clientHeight+1&&e.clientHeight>0;}).map(e=>e.className+':'+e.scrollHeight+'/'+e.clientHeight),vertical:vertical?{w:Math.round(vertical.width),h:Math.round(vertical.height),insideCard:vertical.bottom<=card.bottom&&vertical.top>=card.top,inArt:art?vertical.bottom<=art.bottom+1&&vertical.top>=art.top-1:null}:null,font:vertical?getComputedStyle(document.querySelector('.learning-vertical')).fontFamily:null};});
    console.log('QA_FIT '+CFG.tag+'-'+name+' '+JSON.stringify(fit));
    if(index===0){const idx=await p.evaluate(id=>{const q=QUESTIONS.find(q=>q.id===id);return q.options.indexOf(q.answer);},id);await p.locator('.gb-answer[data-answer="'+idx+'"]').click();}
  }
  if(CFG.review){
    // 틀린 문제 다시 풀기 기록: 두 번째 문제에서 오답 하나 → 정답. 기기에 그 문제 id 가 남아야 한다.
    const id=ids[1];const [right,wrong]=await p.evaluate(id=>{const q=document.querySelectorAll('.gb-answer');const t=QUESTIONS.find(q=>q.id===id).answer;const all=[...q].map(e=>e.textContent.trim());return[all.findIndex(x=>x.endsWith(t)),all.findIndex(x=>!x.endsWith(t))];},id);
    await p.locator('.gb-answer[data-answer="'+wrong+'"]').click();await p.waitForTimeout(1500);await settle(p);
    await shot(p,'review-hint');
    await p.locator('.gb-answer[data-answer="'+right+'"]').click();await p.waitForTimeout(2500);
    console.log('QA_REVIEW '+JSON.stringify(await p.evaluate(id=>({id,saved:JSON.parse(localStorage.getItem('pokemon-adventure:review-questions:'+GameStorage.user.name)||'[]')}),id)));
    break;
  }
  await p.locator('.gb-run-away').click();
  await p.waitForFunction(()=>document.body.dataset.screen==='field'&&GameField.snapshot()?.ready,null,{timeout:20000});await settle(p);
  await p.evaluate(()=>{GameField.setGrassEncounters(false);GameField.setExits(false);});
}
console.log('QA_STEP battles ok');
await closeTab(p);
