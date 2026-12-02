await p0.evaluate(()=>{const m=document.querySelector('#modal-root');if(m)m.innerHTML='';});
for (const [name, step, tag] of [['수학', 1, 'up'], ['영어', -1, 'down']]) {
  await p0.evaluate(([n, st]) => { const m = document.querySelector('#main, main'); m.innerHTML = (Tutorial.levelCard ? Tutorial.renderLevel({ id: 25, name: '피카츄' }, Tutorial.levelCard(n, st)) : Tutorial.renderLevel({ id: 25, name: '피카츄' })); }, [name, step]);
  await settle(p0); await p0.waitForTimeout(600);
  await shot(p0, CFG.tag + '-card-' + tag);
}
