await p0.locator('[data-guide="start"]').waitFor({state:'visible'});await settle(p0);await p0.waitForTimeout(800);
await shot(p0,CFG.tag+'-start');
console.log('QA_FIT '+CFG.tag+'-start '+JSON.stringify(await p0.evaluate(()=>{const r=document.querySelector('.tutorial-ages').getBoundingClientRect();const n=document.querySelector('.tutorial-start-note').getBoundingClientRect();return{agesBottom:Math.round(r.bottom),noteBottom:Math.round(n.bottom),vh:innerHeight,scroll:document.scrollingElement.scrollHeight}})));
