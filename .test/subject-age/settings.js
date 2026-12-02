await p0.locator('#settings-button').click();await p0.locator('.modal--settings').waitFor({state:'visible'});await settle(p0);
await fit(p0,CFG.tag+'-closed');await shot(p0,CFG.tag+'-closed');
await p0.evaluate(()=>{const d=document.querySelector('.modal--settings details[data-group]:not([data-group=notebook])');if(d)d.open=true;});await settle(p0);
await fit(p0,CFG.tag+'-open');await shot(p0,CFG.tag+'-open');
