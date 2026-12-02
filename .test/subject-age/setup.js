async function settle(p){await p.waitForTimeout(300);await p.evaluate(()=>Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().iterations)).map(a=>a.finished.catch(()=>{}))));}
async function shot(p,name){console.log('QA_IMAGE '+name+' '+Buffer.from(await p.screenshot({type:'jpeg',quality:80})).toString('base64'));}
async function fit(p,name){const m=await p.evaluate(()=>{const d=document.querySelector('.modal');return d?{scrollH:d.scrollHeight,clientH:d.clientHeight,top:Math.round(d.getBoundingClientRect().top),bottom:Math.round(d.getBoundingClientRect().bottom),vh:innerHeight}:null;});console.log('QA_FIT '+name+' '+JSON.stringify(m));}
const p0=await openTab(CFG.base);await p0.bringToFront();
await p0.evaluate(async()=>{for(const r of await navigator.serviceWorker?.getRegistrations?.()||[])await r.unregister();for(const k of await caches.keys())await caches.delete(k);localStorage.clear();});
await p0.setViewportSize({width:CFG.w,height:CFG.h});await p0.reload();await p0.locator('[data-action=account]').first().waitFor({state:'visible'});
await p0.locator('[data-action=account]').first().click();await p0.locator('#auth-form [name=name]').fill('설정시험');for(const d of ['2','4','6','8'])await p0.locator('[data-pin-key="'+d+'"]').click();await p0.locator('#auth-form [type=submit]').click();
await p0.waitForFunction(()=>window.GameStorage?.user);
await p0.evaluate((extra)=>{const n=GameStorage.user.name;localStorage.setItem('pokemon-adventure:party-guide:'+n,'1');GameStorage.update({caught:(extra&&extra.__caught)||[25,1,4],companions:[25],companion:25,seen:['toured','stamps','wordbook','yard','settings'],settings:{sound:false,area:'mixed',...Object.fromEntries(Object.entries(extra||{}).filter(([k])=>k!=='__caught'))}},true);},CFG.settings);
await p0.reload();await p0.waitForFunction(()=>window.GameStorage?.user);await settle(p0);
