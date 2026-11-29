const PORT=globalThis.PORTX||'4562';const LIST=globalThis.LISTX;
async function shot(p,name){console.log('SHOT '+name+' '+(await p.screenshot({type:'png'})).toString('base64'));}
const p=await openTab('http://127.0.0.1:'+PORT+'/');await p.setViewportSize({width:393,height:740});await p.evaluate(async()=>{for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const k of await caches.keys())await caches.delete(k);});await p.reload();await sleep(1200);console.log('YARDJS',await p.evaluate(()=>typeof YardScene.groundSheet));
if(await p.getByRole('button',{name:'부모 수첩 만들기'}).count())await p.getByRole('button',{name:'부모 수첩 만들기'}).click();else await p.locator('[data-action=account]').first().click();
await p.locator('#auth-form [name=name]').fill('마당시험');
for(const d of ['2','4','6','8'])await p.locator('[data-pin-key="'+d+'"]').click();
await p.evaluate(()=>{for(const i of document.querySelectorAll('#auth-form input[type=password]'))i.type='text';});await p.locator('#auth-form [type=submit]').click();await sleep(1500);
if(await p.locator('#tutorial-skip:not([hidden])').count())await p.locator('#tutorial-skip').click();await sleep(800);
await p.evaluate(()=>{const c=Array.from({length:150},(_,i)=>i+1);const T=YardScene.CHOOSABLE;const ys={};for(const t of ['snow',...T])ys[t]=[25,7,133];GameStorage.update({caught:c,companions:[25,1],companion:25,seen:['toured','stamps','wordbook','yard','settings'],yard:[25,7,133],yards:ys,yardsOpen:T},true);});
await p.keyboard.press('Escape');await sleep(500);
console.log('S1', (await snapshot(p,{interactive:true})).tree);
if(!(await p.locator('.title-menu').count())){await p.getByRole('button',{name:'처음 화면'}).click();await sleep(1200);}
if(await p.locator('.modal--stamps').count()){await p.keyboard.press('Escape');await sleep(600);}
await p.locator('.title-menu [data-action=yard]').click();await p.locator('.yard-list').waitFor({state:'visible'});await sleep(1200);
for(const id of LIST){await p.locator('[data-yard-theme='+id+']').click();await sleep(3500);await shot(p,'yard-'+id);await p.locator('#home-button').click();await p.locator('.yard-list').waitFor({state:'visible'});await sleep(700);}
