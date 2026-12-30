import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const DEVICE_KEY='poke-adventure:device-save:v1';
const REMEMBER_KEY='poke-adventure:remember-parent-name:v1';
const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
const MINUTE=60*1000,HOUR=60*MINUTE;
const UNLOCK_KEY='poke-adventure:unlocked:v1';
// clock 을 주면 storage 와 화면(gameHarness)이 같은 시계를 본다.
async function realStorage(values=new Map(),clock=null) {
 const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key),get length(){return values.size;},key:index=>[...values.keys()][index]??null};
 const window={crypto:webcrypto,addEventListener(){},dispatchEvent(){}};
 class Clock extends Date{constructor(...args){super(...(args.length?args:[clock.now]));}static now(){return clock.now;}}
 const context=vm.createContext({window,localStorage,TextEncoder,Uint8Array,Date:clock?Clock:Date,Intl,CustomEvent:class{},setTimeout,clearTimeout});
 vm.runInContext(read('js/core.js'),context);context.GameRules=window.GameRules;
 vm.runInContext(read('js/storage.js'),context);await window.GameStorage.init();
 return {storage:window.GameStorage,values};
}
function gameHarness(storage,values=new Map(),clock={now:0}) {
 let document;
 const listeners=new Map(),documentListeners=new Map(),nodes=new Map(),intervals=[];
 function listen(map,type,callback){if(!map.has(type))map.set(type,[]);map.get(type).push(callback);}
 function element(html='') {
  const handlers=new Map(),children=new Map(),classes=new Set();
  const node={value:'',checked:false,isConnected:true,tagName:'DIV',dataset:{},style:{setProperty(){},removeProperty(){}},disabled:false,textContent:'',
   classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle(){}},
   setAttribute(){},removeAttribute(){},getAttribute(){return null;},remove(){this.isConnected=false;},append(){},
   querySelector(selector){
    if(!children.has(selector)) {
     const child=element();
     if(selector==='#auth-form'||selector==='#remove-form') {
      child.elements={};
      for(const match of html.matchAll(/<input\b([^>]*)>/g)) {
       const name=match[1].match(/\bname="([^"]+)"/)?.[1];if(!name)continue;
       const input=element();input.tagName='INPUT';input.checked=/\bchecked\b/.test(match[1]);input.value=match[1].match(/\bvalue="([^"]*)"/)?.[1]||'';child.elements[name]=input;
      }
     }
     if(selector==='#play-limit-catches'||selector==='#play-limit-time')child.elements={amount:element()};
     children.set(selector,child);
    }
    return children.get(selector);
   },
   querySelectorAll(selector){return selector==='.pin-dots i'?[element(),element(),element(),element()]:[];},
   addEventListener(type,callback){listen(handlers,type,callback);},removeEventListener(){},
   focus(){document.activeElement=this;},blur(){if(document.activeElement===this)document.activeElement=document.body;},requestSubmit(){this.fire('submit',{preventDefault(){}});},getBoundingClientRect(){return {width:390,height:844};},
   fire(type,event={}){return Promise.all((handlers.get(type)||[]).map(callback=>callback(event)));}
  };
  Object.defineProperty(node,'innerHTML',{get:()=>html,set:value=>{html=String(value);for(const child of children.values())child.isConnected=false;children.clear();}});
  return node;
 }
 const body=element();
 document={body,documentElement:body,hidden:false,activeElement:element(),createElement:element,querySelector(selector){if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector);},querySelectorAll(){return[];},addEventListener(type,callback){listen(documentListeners,type,callback);}};
 const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key),get length(){return values.size;},key:index=>[...values.keys()][index]??null};
 const window={document,localStorage,innerWidth:390,innerHeight:844,matchMedia:()=>({matches:false,addEventListener(){}}),scrollTo(){},addEventListener(type,callback){listen(listeners,type,callback);},setInterval(callback){intervals.push(callback);},dispatchEvent(){}};
 class Clock extends Date{static now(){return clock.now;}}
 const context=vm.createContext({window,document,GameStorage:storage,Date:Clock,navigator:{},Image:class{},performance:{now:()=>clock.now},requestAnimationFrame(){},cancelAnimationFrame(){},setTimeout(){return 1;},clearTimeout(){},AbortController,getComputedStyle:()=>({}),TitlePoster:{render:()=>''},DexHint:{say:()=>''},QuestionBank:{levels:{math:[10],korean:['자음'],english:['알파벳']}}});
 for(const file of ['js/core.js','js/data/pokemon.js','js/pokemon-assets.js','js/pokemon-text.js','js/battle-view.js','js/adventure-motion.js','js/tutorial.js']){
  vm.runInContext(read(file),context);for(const[name,value]of Object.entries(window))if(name!=='document')context[name]=value;
 }
 const source=read('js/game.js'),startup=source.lastIndexOf('  title();\n');
 assert.ok(startup>=0);
 vm.runInContext(source.slice(0,startup)+'booted=true;window.__login={authModal,openNotebooks,removeNotebookModal,lockSession,unlock(){sessionLocked=false;},get locked(){return sessionLocked;}};})();',context);
 async function fire(map,type,event={}){for(const callback of map.get(type)||[])await callback(event);}
 return {storage,values,document,window,game:window.__login,
  form:()=>document.querySelector('#modal-root').querySelector('#auth-form'),
  choose:()=>document.querySelector('#modal-root').querySelector('#play-limit-none').fire('submit',{preventDefault(){}}),
  open:()=>window.__login.authModal({next(){},notebook:storage.notebooks.find(item=>item.name)}),
  openTyped:()=>window.__login.authModal({next(){}}),
  setTime:value=>{clock.now=value;},tick:async()=>{for(const callback of intervals)await callback();await Promise.resolve();},
  documentEvent:(type,event)=>fire(documentListeners,type,event),windowEvent:(type,event)=>fire(listeners,type,event)};
}
function unlockedStorage(){return {user:{name:'별수첩'},hasAccount:true,state:{caught:[25],stamps:[],companions:[25],companion:25,settings:{sound:false}},async logout(){this.user=null;}};}
const submit=async form=>form.fire('submit',{preventDefault(){}});

const dialogOf=h=>h.document.querySelector('#modal-root').querySelector('.modal');
const key=(h,k,target)=>{let prevented=false;dialogOf(h).fire('keydown',{key:k,target,isComposing:false,preventDefault(){prevented=true;}});return prevented;};
async function registeredHarness(){
 const data=await realStorage();await data.storage.authenticate('register','별수첩','2468');await data.storage.logout();
 let calls=0,pending=Promise.resolve();const authenticate=data.storage.authenticate.bind(data.storage);data.storage.authenticate=(...args)=>{calls++;pending=authenticate(...args);return pending;};
 const h=gameHarness(data.storage,data.values);h.openTyped();const form=h.form();form.elements.name.value='별수첩';
 return {data,h,form,calls:()=>calls,settled:()=>pending};
}

test('이름을 직접 적는 창은 이름을 미리 채우지 않고(저장은 기본 체크), 비밀번호가 비었을 때 이름 Enter는 제출 대신 키보드를 닫고 PIN으로 초점을 옮긴다',async()=>{
 const {data,h,calls}=await registeredHarness();
 h.openTyped();const form=h.form();
 assert.equal(form.elements.name.value,'');assert.equal(form.elements.rememberName.checked,true);
 h.document.activeElement=form.elements.name;
 assert.equal(key(h,'Enter',form.elements.name),true);
 assert.equal(h.document.activeElement,form.elements.pin);assert.equal(calls(),0);assert.equal(data.storage.user,null);
});

test('4자리가 찼으면 이름 칸·비밀번호 칸 어디서 Enter를 눌러도 한도 선택으로 가고, 두 번 눌러도 한 번만 확인한다',async()=>{
 for(const where of ['name','pin']){
  const {data,form,h,calls,settled}=await registeredHarness();
  form.elements.pin.value='2468';await form.fire('input');
  assert.equal(key(h,'Enter',form.elements[where]),true,where);
  key(h,'Enter',form.elements[where]);
  await settled();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls(),1,where+' 두 번 Enter');assert.equal(data.storage.user,null,where);
  assert.match(h.document.querySelector('#modal-root').innerHTML,/이번 놀이 한도/);
  await h.choose();assert.equal(data.storage.user?.name,'별수첩',where);
 }
});

test('실물 키보드 숫자·백스페이스는 비밀번호 칸 밖에서도 숫자판처럼 받고, 이름 칸 글자는 건드리지 않는다',async()=>{
 const {form,h}=await registeredHarness();
 const padButton={tagName:'BUTTON',closest:()=>null};
 for(const digit of ['1','3','5'])assert.equal(key(h,digit,padButton),true);
 assert.equal(form.elements.pin.value,'135');
 key(h,'Backspace',padButton);assert.equal(form.elements.pin.value,'13');
 assert.equal(key(h,'7',form.elements.name),false);assert.equal(form.elements.pin.value,'13');
 assert.equal(key(h,'Enter',padButton),true,'4자리 전 Enter 는 숫자판 버튼 숫자를 또 넣지 않음');assert.equal(form.elements.pin.value,'13');
});

test('체크 해제는 성공한 로그인 뒤에만 반영하고 다음 폼의 이름·선택을 비운다',async()=>{
 const data=await realStorage();await data.storage.authenticate('register','별수첩','2468');await data.storage.logout();
 const h=gameHarness(data.storage,data.values);h.openTyped();let form=h.form();
 form.elements.rememberName.checked=false;form.elements.name.value='다른수첩';form.elements.pin.value='2468';await form.fire('input');await submit(form);
 assert.equal(data.values.has(REMEMBER_KEY),false,'실패 로그인에서는 기억 설정을 바꾸지 않음');
 assert.deepEqual(JSON.parse(JSON.stringify(data.storage.notebooks)),[{id:'',name:'별수첩'}],'실패한 이름으로 수첩이 생기거나 바뀌지 않음');
 form.elements.name.value='별수첩';form.elements.pin.value='2468';await form.fire('input');await submit(form);
 assert.equal(data.values.has(REMEMBER_KEY),false,'선택 전에는 기억 설정을 바꾸지 않음');
 await h.choose();
 assert.equal(data.values.get(REMEMBER_KEY),'false');
 await data.storage.logout();h.openTyped();form=h.form();
 assert.equal(form.elements.name.value,'');assert.equal(form.elements.rememberName.checked,false);
 form.elements.name.value='별수첩';form.elements.pin.value='2468';form.elements.rememberName.checked=true;await form.fire('input');await submit(form);
 await h.choose();
 assert.equal(data.values.has(REMEMBER_KEY),false,'다시 체크하면 기본(이름 저장)으로');
 await data.storage.logout();h.openTyped();assert.equal(h.form().elements.name.value,'');assert.equal(h.form().elements.rememberName.checked,true);
});

test('숫자판 입력·폼 제출을 유지하고 PIN 은 저장하지 않으며, 해제 상태는 이름·잠금 세대·시각만 남긴다',async()=>{
 const data=await realStorage();await data.storage.authenticate('register','별수첩','2468');await data.storage.logout();
 const h=gameHarness(data.storage,data.values);h.open();const form=h.form(),pad=form.querySelector('.pin-pad');
 for(const digit of ['2','4','6','8'])await pad.fire('click',{target:{closest:()=>({dataset:{pinKey:digit}})}});
 assert.equal(form.elements.pin.value,'2468');assert.equal(form.querySelector('[type=submit]').disabled,false);
 await submit(form);assert.equal(data.storage.user,null);assert.equal(form.elements.pin.value,'');
 assert.equal(data.values.has(UNLOCK_KEY),false);
 await h.choose();assert.equal(data.storage.user.name,'별수첩');
 assert.deepEqual([...data.values.keys()].filter(key=>key!==DEVICE_KEY),[UNLOCK_KEY],'기본 체크는 별도 이름·PIN 값을 저장하지 않음');
 const unlocked=data.values.get(UNLOCK_KEY);assert.doesNotMatch(unlocked,/2468|hash|salt|pin/i);
 const fresh=await realStorage(data.values);assert.equal(fresh.storage.user?.name,'별수첩','다시 불러오면 이어서');
 assert.equal(JSON.parse(data.values.get(DEVICE_KEY)).credential.pin,undefined);
});

// 잠금 해제 유지(lat.md/password-once-a-day-2026-12-20.md): 실제 storage.js 와 같은 시계로 화면을 돌린다.
// 기본 시작은 한국 시간 23:30 — 1시간 기준은 자정을 넘긴 뒤에만 잠근다. 낮(NOON)에 시작하면 그날은 잠그지 않는다.
const LATE='2026-11-30T14:30:00Z',NOON='2026-11-30T03:00:00Z';
async function unlockedGame(from=LATE){
 const clock={now:Date.parse(from)},start=clock.now;
 const data=await realStorage(new Map(),clock);await data.storage.authenticate('register','별수첩','2468');
 const h=gameHarness(data.storage,data.values,clock);h.game.unlock();
 return {h,data,clock,at:minutes=>h.setTime(start+minutes*MINUTE)};
}

test('비밀번호로 연 날에는 몇 시간을 안 쓰거나 화면을 내렸다 올려도 잠그지 않고, 자정이 되면 잠근다',async()=>{
 const {h,at}=await unlockedGame(NOON);
 at(5*60);await h.tick();assert.equal(h.game.locked,false,'5시간 무입력');
 h.document.hidden=true;await h.documentEvent('visibilitychange');
 at(11*60);h.document.hidden=false;await h.documentEvent('visibilitychange');assert.equal(h.game.locked,false,'6시간 내려 둠');
 await h.windowEvent('pageshow',{persisted:true});assert.equal(h.game.locked,false,'뒤로 가기 복원');
 at(12*60-1);await h.tick();assert.equal(h.game.locked,false,'23:59');
 at(12*60);await h.tick();assert.equal(h.game.locked,true,'6시간 전에 쓰고 자정을 넘김');assert.equal(h.storage.user,null);
});

test('자정을 넘긴 뒤 1시간 미만 무입력은 유지하고 1시간부터 부모 잠금을 건다',async()=>{
 const {h,at}=await unlockedGame();
 at(59);await h.tick();assert.equal(h.game.locked,false);
 at(60);await h.tick();assert.equal(h.game.locked,true);assert.equal(h.storage.user,null);
});

test('포인터·터치·휠·키보드 입력은 무입력 기준을 갱신한다',async()=>{
 for(const type of ['pointerdown','pointermove','touchstart','wheel','keydown']){
  const {h,at}=await unlockedGame();at(50);
  if(type==='keydown')await h.windowEvent(type,{key:'x',target:{tagName:'INPUT'}});else await h.documentEvent(type,{});
  at(100);await h.tick();assert.equal(h.game.locked,false,type);
  at(111);await h.tick();assert.equal(h.game.locked,true,type);
 }
});

test('자정을 넘겨 화면을 내렸다 59분 뒤 올리면 그대로, 61분 뒤 올리면 잠근다',async()=>{
 const {h,at,data}=await unlockedGame();
 at(1);h.document.hidden=true;await h.documentEvent('visibilitychange');assert.equal(h.game.locked,false);
 assert.equal(JSON.parse(data.values.get(UNLOCK_KEY)).lastActive,Date.parse('2026-11-30T14:31:00Z'),'내린 시각을 바로 남김');
 at(60);h.document.hidden=false;await h.documentEvent('visibilitychange');assert.equal(h.game.locked,false,'59분');
 h.document.hidden=true;await h.documentEvent('visibilitychange');
 at(121);h.document.hidden=false;await h.documentEvent('visibilitychange');assert.equal(h.game.locked,true,'61분');
 assert.equal(data.values.has(UNLOCK_KEY),false);
});

test('배경 복귀 직후 입력이 와도 이미 지난 1시간 잠금을 건너뛰지 않는다',async()=>{
 for(const type of ['pointerdown','keydown']){
  const {h,at}=await unlockedGame();at(61);
  if(type==='keydown')await h.windowEvent(type,{key:'x',target:{tagName:'INPUT'}});else await h.documentEvent(type,{});
  await h.tick();assert.equal(h.game.locked,true,type);
 }
});

test('자정을 넘겨 뒤로 가기로 복원된 페이지도 1시간 기준, 로그아웃은 바로 잠그고 다시 불러와도 잠겨 있다',async()=>{
 const {h,at}=await unlockedGame();
 at(30);await h.windowEvent('pageshow',{persisted:true});assert.equal(h.game.locked,false);
 at(91);await h.windowEvent('pageshow',{persisted:true});assert.equal(h.game.locked,true);
 const again=await unlockedGame();await again.h.game.lockSession();assert.equal(again.h.game.locked,true);assert.equal(again.data.storage.user,null);
 const reloaded=await realStorage(again.data.values,again.clock);assert.equal(reloaded.storage.user,null,'로그아웃 뒤 새로 불러와도 잠김');
});

// 새 수첩 만들기(2026-12-12 「가입이 잘 안되네 새로운 계정」): 한도를 고르기 전에는 수첩을 저장하지 않으므로, 그 창이 말없이 닫히면 가입이 안 된 줄 모른다.
async function registeringHarness(){
 const data=await realStorage(),h=gameHarness(data.storage,data.values);h.openTyped();const form=h.form();
 form.elements.name.value='새수첩';form.elements.pin.value='2468';await form.fire('input');await form.querySelector('[data-auth-make]').fire('click');
 const root=h.document.querySelector('#modal-root');
 assert.match(root.innerHTML,/이번 놀이 한도/);
 return {data,h,root};
}
const closeClick=()=>({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'close-modal'},closest:()=>null}:null},preventDefault(){},stopImmediatePropagation(){}});

test('새 수첩을 만드는 중 한도 창은 바깥을 눌러도 닫히지 않는다(「내 수첩 만들기」 자리를 한 번 더 눌러도 가입이 이어짐)',async()=>{
 const {data,h,root}=await registeringHarness();
 const backdrop=root.querySelector('.modal-backdrop');let closed=0;
 root.querySelector('[data-action=close-modal]').click=()=>{closed++;};
 await backdrop.fire('click',{target:backdrop,currentTarget:backdrop});
 assert.equal(closed,0);assert.match(root.innerHTML,/이번 놀이 한도/);
 await h.choose();assert.equal(data.storage.user?.name,'새수첩');assert.equal(data.values.has(DEVICE_KEY),true);
});

test('새 수첩을 만드는 중 한도를 고르지 않고 닫으면 제한 없음으로 수첩을 만들고 그렇게 알린다',async()=>{
 const {data,h,root}=await registeringHarness();
 assert.equal(data.values.has(DEVICE_KEY),false);
 await h.documentEvent('click',closeClick());
 assert.equal(root.innerHTML,'');assert.equal(data.values.has(DEVICE_KEY),true);
 assert.equal(data.storage.user?.name,'새수첩');assert.equal(data.storage.state.playLimit.mode,'none');
 assert.equal(h.document.querySelector('#toast').textContent,'제한 없음으로 새 수첩을 만들었어요!');
 // 이미 닫힌 창의 닫기가 한 번 더 와도 아무 일이 없다.
 await h.documentEvent('click',closeClick());
 assert.equal(data.storage.user?.name,'새수첩');assert.equal(h.document.querySelector('#toast').textContent,'제한 없음으로 새 수첩을 만들었어요!');
});

test('수첩을 여는 중 한도 창을 닫으면 열지 않았다고 알리고, 설정의 한도 바꾸기 창은 닫아도 알리지 않는다',async()=>{
 const {h,form,data}=await registeredHarness();
 form.elements.pin.value='2468';await form.fire('input');await submit(form);
 await h.documentEvent('click',closeClick());
 assert.match(h.document.querySelector('#toast').textContent,/아직 수첩을 열지 않았어요/);assert.equal(data.storage.user,null);
 h.open();const again=h.form();again.elements.pin.value='2468';await again.fire('input');await submit(again);await h.choose();
 assert.equal(data.storage.user?.name,'별수첩');
 h.document.querySelector('#toast').textContent='';
 await h.documentEvent('click',actionClick('play-limit-open'));const confirm=h.form();confirm.elements.pin.value='2468';await confirm.fire('input');await submit(confirm);
 const root=h.document.querySelector('#modal-root');
 assert.match(root.innerHTML,/이번 놀이 한도/);
 assert.equal(root.querySelector('.modal-backdrop').dataset.outside,undefined);
 await h.documentEvent('click',closeClick());
 assert.equal(root.innerHTML,'');assert.equal(h.document.querySelector('#toast').textContent,'');
});

test('이름을 직접 적어 열 때 없는 이름은 틀린 비밀번호와 같은 문구로만 알린다(「수첩이 하나만」 문구 없음)',async()=>{
 const {form,h}=await registeredHarness();
 form.elements.name.value='다른수첩';form.elements.pin.value='1357';await form.fire('input');await submit(form);
 assert.equal(h.document.querySelector('#modal-root').querySelector('#auth-error').textContent,'이름 또는 비밀번호가 맞지 않아요.');
});

// 여러 수첩(1.13.0): 「모험 시작」을 누르면 수첩이 없으면 바로 새 수첩 만들기, 있으면 「누구 수첩을 열까요?」(이름 버튼 + 다른 수첩, 네 개면 감춤).
const actionClick=(action,dataset={})=>({target:{closest:selector=>selector==='[data-action]'?{dataset:{action,...dataset},closest:()=>null}:null},preventDefault(){},stopImmediatePropagation(){}});
async function notebooksHarness(names){
 const data=await realStorage();
 for(const name of names){await data.storage.authenticate('register',name,'2468');await data.storage.logout();}
 const h=gameHarness(data.storage,data.values),root=h.document.querySelector('#modal-root');
 return {data,h,root};
}

test('수첩이 없는 기기에서 「모험 시작」은 바로 로그인 창을 열고, 만들기·열기·코드로 시작이 한 창에 있다',async()=>{
 const {h,root}=await notebooksHarness([]);
 await h.documentEvent('click',actionClick('start'));
 assert.match(root.innerHTML,/id="auth-name"/);for(const label of ['새로 만들기','수첩 열기','코드로 시작','이름과 게임 기록을 서버에 보관해요. 실명은 쓰지 마세요.'])assert.equal(root.innerHTML.split(label).length,2,label);assert.doesNotMatch(root.innerHTML,/누구 수첩을 열까요/);
});

test('수첩이 있으면 「모험 시작」·메뉴 카드는 「누구 수첩을 열까요?」를 띄우고, 이름을 누르면 비밀번호만 묻는다',async()=>{
 for(const action of ['start','dex','wordbook','yard']){
  const {h,root}=await notebooksHarness(['별이']);
  await h.documentEvent('click',actionClick(action));
  assert.match(root.innerHTML,/<h2 id="modal-title">누구 수첩을 열까요\?<\/h2>/,action);
  assert.match(root.innerHTML,/<button class="button" data-action="notebook-open" data-notebook="0">별이<\/button><button class="button secondary notebook-new" data-action="notebook-new">\+ 다른 수첩<\/button>/,action);
 }
 const {data,h,root}=await notebooksHarness(['별이','서아']);
 await h.documentEvent('click',actionClick('start'));
 await h.documentEvent('click',actionClick('notebook-open',{notebook:'1'}));
 assert.match(root.innerHTML,/<h2 id="modal-title">서아의 모험 수첩<\/h2>/);assert.doesNotMatch(root.innerHTML,/auth-name|rememberName/);
 const form=h.form();form.elements.pin.value='1111';await form.fire('input');await submit(form);
 assert.equal(root.querySelector('#auth-error').textContent,'비밀번호가 맞지 않아요.');assert.equal(form.elements.pin.value,'','틀리면 비밀번호 칸을 비움');
 form.elements.pin.value='2468';await form.fire('input');await submit(form);await h.choose();
 assert.equal(data.storage.user?.name,'서아');assert.equal(h.game.locked,false);
 assert.equal(data.values.has(REMEMBER_KEY),false,'비밀번호만 묻는 창은 이름 저장 설정을 건드리지 않음');
});

test('수첩이 네 개면 「+ 다른 수첩」을 감추고, 이름 저장을 끈 기기는 이름 대신 「수첩 열기」만 보인다',async()=>{
 const {data,h,root}=await notebooksHarness(['별이','서아','하준','지호']);
 await h.documentEvent('click',actionClick('start'));
 assert.equal(root.innerHTML.match(/data-action="notebook-open"/g).length,4);assert.doesNotMatch(root.innerHTML,/notebook-new/);
 data.values.set(REMEMBER_KEY,'false');
 await h.documentEvent('click',actionClick('start'));
 assert.doesNotMatch(root.innerHTML,/별이|서아|하준|지호|notebook-open/);assert.match(root.innerHTML,/data-action="notebook-typed">수첩 열기</);
 await h.documentEvent('click',actionClick('notebook-typed'));
 assert.match(root.innerHTML,/id="auth-name"/);assert.equal(h.form().elements.name.value,'');
});

test('이름에 든 꺾쇠·따옴표는 고르기 창과 비밀번호 창에 글자로만 나온다',async()=>{
 const {h,root}=await notebooksHarness(['"별"&달']);
 await h.documentEvent('click',actionClick('start'));
 assert.match(root.innerHTML,/&quot;별&quot;&amp;달<\/button>/);
 await h.documentEvent('click',actionClick('notebook-open',{notebook:'0'}));
 assert.match(root.innerHTML,/&quot;별&quot;&amp;달의 모험 수첩/);
});

test('수첩을 열기 전에는 설정·출석·수첩 지우기 같은 동작을 받지 않는다',async()=>{
 const {h,root}=await notebooksHarness(['별이']);
 for(const action of ['settings','stamps','practice','notebook-remove-open','logout','reset-open','sync-open','backup-export']){
  await h.documentEvent('click',actionClick(action));assert.equal(root.innerHTML,'',action);
 }
});

// 수첩 지우기(1.13.0): 설정에서 지금 열린 수첩만. 비밀번호를 다시 넣고(창 1) 한 번 더 확인해야(창 2) 지워진다.
test('수첩 지우기는 비밀번호 확인과 한 번 더 확인을 거쳐 그 수첩과 이름별 기기 기록만 지운다',async()=>{
 const {data,h,root}=await notebooksHarness(['별이','서아']);
 await data.storage.authenticate('login','서아','2468');h.game.unlock();
 const mine=['party-guide','recent-questions','recent-patterns','review-questions','subject-results','stamp-board'].map(kind=>'pokemon-adventure:'+kind+':서아');
 const others=mine.map(key=>key.replace('서아','별이'));
 for(const key of [...mine,...others,'pa.wordbook.day:'+encodeURIComponent('서아')])data.values.set(key,'1');
 h.game.removeNotebookModal();
 assert.match(root.innerHTML,/<h2 id="modal-title">수첩을 지울까요\?<\/h2>/);assert.match(root.innerHTML,/「서아」 수첩의 잡은 포켓몬 0마리와 모든 기록이 이 기기에서 지워져요\./);
 const form=root.querySelector('#remove-form');
 form.elements.pin.value='0000';await form.fire('input');await submit(form);
 assert.equal(form.querySelector('.form-error').textContent,'비밀번호가 맞지 않아요.');assert.equal(data.storage.user?.name,'서아');
 form.elements.pin.value='2468';await form.fire('input');await submit(form);
 assert.match(root.innerHTML,/<h2 id="modal-title">정말 지울까요\?<\/h2>/);assert.match(root.innerHTML,/「서아」 수첩이 이 기기에서 지워져요\./);
 assert.doesNotMatch(root.innerHTML,/다른 기기/,'묶이지 않은 수첩에는 다른 기기 안내가 없음');
 assert.equal(data.storage.notebooks.length,2,'한 번 더 확인하기 전에는 지우지 않음');
 await root.querySelector('[data-confirm-ok]').fire('click');await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(JSON.parse(JSON.stringify(data.storage.notebooks)),[{id:'',name:'별이'}]);assert.equal(data.storage.user,null);
 assert.equal(h.document.querySelector('#toast').textContent,'수첩을 지웠어요.');
 assert.deepEqual([...data.values.keys()].filter(key=>key.includes('서아')||key.includes(encodeURIComponent('서아'))),[]);
 for(const key of others)assert.equal(data.values.get(key),'1','다른 수첩의 기기 기록은 그대로');
});
