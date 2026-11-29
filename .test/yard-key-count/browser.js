async function shotYK(p,name){await sleep(900);const b=(await p.screenshot({type:"png"})).toString("base64");const n=Math.ceil(b.length/800);for(let i=0;i<n;i++)console.log("SHOT "+name+" "+i+"/"+n+" "+b.slice(i*800,i*800+800));}
async function loginYK(p){await p.locator('[data-action=account]').click();await p.locator('#auth-form [name=name]').fill('열쇠시험');await p.locator('#auth-form [name=name]').press('Enter');await p.locator('[data-pin-key="2"]').waitFor({state:'visible'});for(const d of ['2','4','6','8']){await p.locator('[data-pin-key="'+d+'"]').click();await sleep(150);}await p.locator('#auth-form [type=submit]').click();await sleep(1800);
  if(await p.locator('.modal--stamps').count()){await p.locator('.mood-pick--joy').click();await sleep(4500);}
  if(await p.locator('.modal--stamps').count()){await p.keyboard.press('Escape');await sleep(500);}}
const rangeYK=n=>Array.from({length:n},(_,i)=>i+1);
async function toYardsYK(p,caught,open){await p.evaluate(([c,o])=>GameStorage.update({caught:c,companions:[1,4],companion:1,yardsOpen:o,seen:['toured','stamps','wordbook','yard','settings']},true),[caught,open]);
  if(await p.evaluate(()=>document.body.dataset.screen)!=='title'){await p.locator('button[aria-label="처음 화면"]').first().click();await sleep(1500);}
  if(await p.locator('.modal--stamps').count()){await p.locator('.mood-pick--joy').click().catch(()=>{});await sleep(4500);}
  if(await p.locator('#modal-root .modal').count()){await p.keyboard.press('Escape');await sleep(500);}
  console.log('screen-before-yard',await p.evaluate(()=>document.body.dataset.screen));
  await p.locator('[data-action=yard]').first().click();await p.locator('.yard-list-screen').waitFor({state:'visible'});await sleep(1500);}
const BASEYK=globalThis.BASE_URL;
const tYK=await openTab(BASEYK);await tYK.setViewportSize({width:393,height:740});
await tYK.evaluate(()=>localStorage.clear());await tYK.reload();await sleep(1500);
await loginYK(tYK);
console.log('screen',await tYK.evaluate(()=>document.body.dataset.screen));
if(globalThis.MODE==='A'){
await toYardsYK(tYK,rangeYK(40),['robot']);
console.log('order',await tYK.evaluate(()=>[...document.querySelectorAll('[data-yard-theme]')].map(t=>t.dataset.yardTheme).join(',')));
await shotYK(tYK,'list-keys2');
await tYK.locator('[data-yard-theme=dino]').click();await sleep(600);
console.log('modal',await tYK.evaluate(()=>document.querySelector('#modal-root, .modal')?.innerText));
await shotYK(tYK,'confirm-keys2');
if(await tYK.locator('[data-yard-confirm=open]').count()){await tYK.locator('[data-yard-confirm=open]').click();await sleep(1200);
 console.log('order-after-open',await tYK.evaluate(()=>[...document.querySelectorAll('[data-yard-theme]')].map(t=>t.dataset.yardTheme).join(',')),'yardsOpen',JSON.stringify(await tYK.evaluate(()=>GameStorage.state.yardsOpen)));
 await shotYK(tYK,'list-after-open');}
}else if(globalThis.MODE==='C'){
await tYK.evaluate(()=>GameStorage.update({caught:Array.from({length:19},(_,i)=>i+1),companions:[1,4],companion:1,seen:['toured','stamps','wordbook','yard','settings']},true));
if(await tYK.evaluate(()=>document.body.dataset.screen)!=='title'){await tYK.locator('button[aria-label="처음 화면"]').first().click();await sleep(1500);}
if(await tYK.locator('.modal--stamps').count()){await tYK.locator('.mood-pick--joy').click().catch(()=>{});await sleep(4500);}
await sleep(1500);if(await tYK.locator('[data-yard-unlock=later]').count()){await tYK.locator('[data-yard-unlock=later]').click();await sleep(600);}
await tYK.evaluate(()=>GameStorage.update({caught:Array.from({length:20},(_,i)=>i+1)},true));
await tYK.locator('[data-action=yard]').first().click();await sleep(2000);
await tYK.locator('button[aria-label="처음 화면"]').first().click();await sleep(2500);
console.log('card',await tYK.evaluate(()=>document.querySelector('.yard-unlock-card')?.innerText||'(카드 없음) '+document.body.dataset.screen));
await shotYK(tYK,'unlock-card');
}else{
await toYardsYK(tYK,rangeYK(23),['robot']);
await tYK.locator('[data-yard-theme=doll]').click();await sleep(700);
console.log('modal0',await tYK.evaluate(()=>document.querySelector('.yard-confirm')?.innerText||'(창 없음) '+document.querySelector('.yard-list-line')?.textContent));
await shotYK(tYK,'confirm-keys0');
}
await closeTab(tYK);
