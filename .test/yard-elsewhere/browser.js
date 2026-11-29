const PORT='4562';
async function shot(p,name){console.log('SHOT '+name+' '+(await p.screenshot({type:'png'})).toString('base64'));}
const p=await openTab('http://127.0.0.1:'+PORT+'/');await p.setViewportSize({width:393,height:740});
if(await p.getByRole('button',{name:'부모 수첩 만들기'}).count())await p.getByRole('button',{name:'부모 수첩 만들기'}).click();else await p.locator('[data-action=account]').first().click();
await p.locator('#auth-form [name=name]').fill('마당시험');
for(const d of ['2','4','6','8'])await p.locator('[data-pin-key="'+d+'"]').click();
await p.evaluate(()=>{for(const i of document.querySelectorAll('#auth-form input[type=password]'))i.type='text';});await p.locator('#auth-form [type=submit]').click();await sleep(1500);
if(await p.locator('#tutorial-skip:not([hidden])').count())await p.locator('#tutorial-skip').click();await sleep(800);
await p.evaluate(()=>{const c=Array.from({length:30},(_,i)=>i+1);c.push(25);GameStorage.update({caught:[...new Set(c)],companions:[25,1],companion:25,seen:['toured','stamps','wordbook','yard','settings'],yard:[1,4,7,25],yards:{snow:[10,13,16],robot:[19,22]},yardsOpen:['robot']},true);});
await p.keyboard.press('Escape');await sleep(500);
console.log('S1', (await snapshot(p,{interactive:true})).tree);
if(!(await p.locator('.title-menu').count())){await p.getByRole('button',{name:'처음 화면'}).click();await sleep(1200);}
if(await p.locator('.modal--stamps').count()){await p.keyboard.press('Escape');await sleep(600);}
await p.locator('.title-menu [data-action=yard]').click();await p.locator('.yard-list').waitFor({state:'visible'});await sleep(1200);
await p.locator('[data-yard-theme=snow]').click();await sleep(2500);
await p.locator('[data-yard-action=party]').click();await sleep(1500);
const where=await p.evaluate(()=>[...document.querySelectorAll('.yard-choice')].map(c=>[c.dataset.yardPick,c.className.replace('yard-choice',''),c.querySelector('.yard-choice-where')?.textContent||'',c.getAttribute('aria-label')]).slice(0,30));
console.log('DBG',await p.evaluate(()=>[typeof YardScene.otherYardNames, JSON.stringify(GameStorage.state.yard), JSON.stringify(GameStorage.state.yards), JSON.stringify(GameStorage.state.yardsOpen)]));console.log('WHERE',JSON.stringify(where));
await p.locator('[data-yard-pick="1"]').click();await sleep(500);console.log('PICK1',await p.locator('[data-yard-pick="1"]').getAttribute('class'),await p.locator('[data-yard-pick="1"]').getAttribute('aria-label'));await shot(p,'picker-snow-picked');await p.locator('[data-yard-pick="1"]').click();await sleep(500);console.log('UNPICK1',await p.locator('[data-yard-pick="1"]').getAttribute('class'),await p.locator('[data-yard-pick="1"]').getAttribute('aria-label'));await p.locator('[data-yard-pick="19"]').scrollIntoViewIfNeeded();await sleep(400);await shot(p,'picker-snow-robot');
