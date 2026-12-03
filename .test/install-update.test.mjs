import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import vm from'node:vm';
function load({pending=false,visibilityState='visible'}={}){
 const listeners={};let changed,reloads=0,updates=0;
 const on=(name,callback)=>{listeners[name]=callback;};
 const window={isSecureContext:true,GameStorage:{pending},location:{reload(){reloads++;}},addEventListener:on};
 const document={visibilityState,addEventListener:on};
 const registration={update(){updates++;return Promise.resolve();}};
 const navigator={serviceWorker:{controller:{},addEventListener(_name,callback){changed=callback;},register:()=>Promise.resolve(registration)}};
 vm.runInNewContext(fs.readFileSync(new URL('../js/install.js',import.meta.url),'utf8'),{window,navigator,document});
 return {listeners,changed:()=>changed(),reloads:()=>reloads,updates:()=>updates};
}
test('홈화면 앱 업데이트는 미저장 진행이 있으면 자동 새로고침하지 않는다',()=>{
 for(const pending of [false,true]){const app=load({pending});app.changed();assert.equal(app.reloads(),pending?0:1);}
});
test('이어 열린 화면은 돌아올 때마다 새 배포를 확인한다(1.10.2)',async()=>{
 const app=load();
 app.listeners.visibilitychange();assert.equal(app.updates(),0,'등록 전에는 확인하지 않는다');
 app.listeners.load();await new Promise(resolve=>setTimeout(resolve,0));
 app.listeners.visibilitychange();assert.equal(app.updates(),1);
 app.listeners.pageshow({persisted:false});assert.equal(app.updates(),1,'처음 열린 화면은 등록이 확인한다');
 app.listeners.pageshow({persisted:true});assert.equal(app.updates(),2);
 const hidden=load({visibilityState:'hidden'});hidden.listeners.load();await new Promise(resolve=>setTimeout(resolve,0));
 hidden.listeners.visibilitychange();assert.equal(hidden.updates(),0,'화면을 내릴 때는 확인하지 않는다');
});
