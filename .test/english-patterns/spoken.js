// 실제 배틀에서 문제 읽기가 엔진에 넘긴 글(speechSynthesis.speak)을 가로채 기록한다. 소리를 켜고 말하는 즉시 끝난 것으로 친다.
const q=p0;
await q.evaluate(()=>{GameStorage.update({settings:{sound:true}},true);window.__said=[];speechSynthesis.speak=u=>{__said.push((u.lang||'')+' '+u.text);setTimeout(()=>{u.onstart?.();u.onend?.();},10);};});
for(const ids of CFG.pairs){
  await q.evaluate(ids=>{__picks.push(ids);},ids);
  await q.locator('.field-ball-target[data-gold=false]:not([hidden])').first().waitFor({state:'attached',timeout:30000});await q.locator('.field-ball-target[data-gold=false]:not([hidden])').first().click({force:true});
  await q.locator('.go-battle[data-phase=silhouette] .gb-popup .gb-answer').first().waitFor({state:'visible',timeout:30000});await settle(q);
  const wild=await q.evaluate(()=>{const img=document.querySelector('.gb-pokemon');const src=img.dataset.assetSource||img.src;const id=Number(src.match(/\/(\d+)\.(?:webp|png)/)?.[1]);return POKEMON.find(v=>v.id===id).name;});
  await q.locator('.gb-answer').filter({hasText:wild}).first().click();
  await q.locator('[data-method=attack]').waitFor({state:'visible',timeout:25000});await q.locator('[data-method=attack]').click({force:true});
  for(const [index,id] of ids.entries()){
    await q.locator('.go-battle:has([data-question-id="'+id+'"]) .gb-answer').first().waitFor({state:'visible',timeout:25000});await settle(q);
    await q.evaluate(()=>{__said.length=0;});await q.locator('.gb-read-question').click();await q.waitForTimeout(800);
    console.log('QA_SAID '+id+' '+JSON.stringify(await q.evaluate(()=>__said.slice())));
    if(index===0){const idx=await q.evaluate(id=>{const x=QUESTIONS.find(x=>x.id===id);return x.options.indexOf(x.answer);},id);await q.locator('.gb-answer[data-answer="'+idx+'"]').click();}
  }
  await q.locator('.gb-run-away').click();
  await q.waitForFunction(()=>document.body.dataset.screen==='field'&&GameField.snapshot()?.ready,null,{timeout:20000});await settle(q);
}
console.log('QA_STEP spoken ok');
await closeTab(q);
