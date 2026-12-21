import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source=fs.readFileSync(new URL('../js/storage.js',import.meta.url),'utf8');
const rules=fs.readFileSync(new URL('../js/core.js',import.meta.url),'utf8');
const KEY='poke-adventure:device-save:v1';
const LEGACY='pokemon-journey-v1:';
const START=Date.parse('2026-11-17T14:59:00Z');
const NAME='부모수첩',PIN='2468';
const plain=value=>JSON.parse(JSON.stringify(value));
const UNLOCK_KEY='poke-adventure:unlocked:v1';
const MINUTE=60*1000,HOUR=60*MINUTE;

function harness(values=new Map(),options={}){
  let now=START,blocked=Boolean(options.blocked),readBlocked=Boolean(options.blockRead),writes=0,requests=0;
  const listeners=new Map(),events=[];
  const localStorage={getItem(key){if(readBlocked)throw Error('읽기 차단');return values.get(key)??null;},setItem(key,value){if(blocked)throw Error('저장 용량 부족');writes++;values.set(key,value);},removeItem(key){values.delete(key);},get length(){return values.size;},key(index){return [...values.keys()][index]??null;}};
  const window={crypto:options.noCrypto?undefined:webcrypto,addEventListener(name,fn){listeners.set(name,fn);},dispatchEvent(event){events.push(event);}};
  class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  const context=vm.createContext({window,crypto:webcrypto,AbortSignal,localStorage,Date:Clock,Intl,TextEncoder,Uint8Array,CustomEvent:class{constructor(type,options={}){this.type=type;this.detail=options.detail;}},navigator:{onLine:true,sendBeacon(){requests++;throw Error('서버 요청 금지');}},fetch(){requests++;throw Error('서버 요청 금지');},setTimeout,clearTimeout});
  vm.runInContext(rules,context);context.GameRules=window.GameRules;vm.runInContext(source,context);
  return{storage:window.GameStorage,values,events,listeners,get writes(){return writes;},get requests(){return requests;},setBlocked(value){blocked=value;},setReadBlocked(value){readBlocked=value;},setTime(value){now=value;},fire(name,event={}){return listeners.get(name)?.(event);},disk(){return JSON.parse(values.get(KEY));}};
}
async function registered(values=new Map()) {const h=harness(values);await h.storage.init();await h.storage.authenticate('register',NAME,PIN);return h;}

// 암호 계산은 실제 WebCrypto를 사용한다. 테스트용 빠른 해시로 교체하지 않는다.
test('날짜가 바뀌고 1시간 넘게 안 쓴 뒤 새로 열면 부모 잠금으로 시작하고 이름·PIN 인증 뒤 오늘 도장과 기기 기록을 쓴다',async()=>{
  const first=await registered();assert.equal(first.storage.user.name,NAME);assert.deepEqual(plain(first.storage.state.stamps),['2026-11-17']);
  first.storage.update({caught:[25],companions:[25],companion:25},true);
  const second=harness(first.values);second.setTime(START+HOUR);await second.storage.init();assert.equal(second.storage.user,null);assert.deepEqual(plain(second.storage.state.caught),[]);assert.equal(second.storage.hasAccount,true);
  await assert.rejects(second.storage.exportBackup(),/잠금|로그인/);
  await second.storage.authenticate('login',NAME,PIN);assert.deepEqual(plain(second.storage.state.caught),[25]);assert.equal(second.storage.state.companion,25);
  await second.storage.refresh();await second.storage.sync();second.fire('online');second.fire('pagehide');
  assert.equal(first.requests+second.requests,0);await second.storage.logout();assert.equal(second.storage.user,null);
  assert.deepEqual(second.disk().state.caught,[25],'잠금은 기록을 지우지 않음');
});

test('PIN은 랜덤 salt·PBKDF2 해시로 저장하고 다른 수첩을 만들어도 있던 수첩의 부모 잠금은 그대로다',async()=>{
  const a=await registered(),b=await registered();
  assert.notEqual(a.disk().credential.salt,b.disk().credential.salt);assert.notEqual(a.disk().credential.hash,b.disk().credential.hash);
  assert.equal(a.disk().credential.iterations,600000);assert.equal(a.disk().credential.algorithm,'PBKDF2-SHA256');assert.equal(a.disk().credential.pin,undefined);
  await a.storage.logout();const first=a.values.get(KEY);
  await a.storage.authenticate('register','다른수첩','1234');assert.equal(a.storage.user.name,'다른수첩');assert.equal(a.values.get(KEY),first,'있던 수첩 칸은 건드리지 않음');
  await a.storage.logout();await assert.rejects(a.storage.authenticate('login',NAME,'1234'),/맞지 않아요/);assert.equal(a.storage.user,null);
  assert.equal(a.values.has(LEGACY+'session'),false,'자동 로그인 상태를 쓰지 않음');
});

test('옛 서버 캐시는 같은 이름으로 부모 PIN을 새로 등록할 때만 기록을 이전한다',async()=>{
  const values=new Map();values.set(LEGACY+'session',JSON.stringify({name:NAME,token:'복사하지않는필드'}));
  const old={caught:[25,7],stamps:['2026-11-12','2026-11-13','2026-11-14','2026-11-15','2026-11-16'],companions:[25,7],companion:25,yard:[7],stampRewards:1,wordsWritten:15,wordRewards:3,seen:['yard'],settings:{sound:false,area:'english',difficulty:2,trainerLook:'girl',englishLevel:3},updatedAt:START-1000,preferencesUpdatedAt:START-1000};
  values.set(LEGACY+'save:'+encodeURIComponent(NAME.toLowerCase()),JSON.stringify({state:old,pending:true}));
  const h=harness(values);await h.storage.init();assert.equal(h.storage.user,null);assert.equal(h.storage.hasAccount,false);
  await h.storage.authenticate('register',NAME,PIN);assert.deepEqual(plain(h.storage.state.caught),[7,25]);
  for(const field of ['companions','yard','stampRewards','wordsWritten','wordRewards','seen','settings'])assert.deepEqual(plain(h.storage.state[field]),plain(old[field]));
  assert.equal(h.storage.state.stamps.length,6);assert.equal(h.disk().user.token,undefined);assert.equal(h.requests,0);
});

test('옛 로그아웃으로 session이 없어도 등록한 이름의 캐시만 이전한다',async()=>{
  const template=await registered();template.storage.update({caught:[25]});const progress=plain(template.storage.state);
  const values=new Map([[LEGACY+'save:'+encodeURIComponent(NAME),JSON.stringify({state:progress,pending:false})]]);
  const h=harness(values);await h.storage.init();await h.storage.authenticate('register',NAME,PIN);assert.deepEqual(plain(h.storage.state.caught),[25]);
  const other=harness(new Map([[LEGACY+'save:'+encodeURIComponent(NAME),JSON.stringify({state:progress,pending:false})]]));await other.storage.init();await other.storage.authenticate('register','다른부모','1234');assert.deepEqual(plain(other.storage.state.caught),[]);
});

// 2026-12-03 사용자 「로그인 계정 틀렸을때 15분 잠금 없애. 심지어 다른 계정인데 같이 잠김」: 틀려도 잠그지 않고 틀린 답만 1초 늦게 돌려준다.
test('이름이 다르거나 PIN이 틀린 시도를 여섯 번 해도 잠기지 않고 바로 맞는 PIN으로 열리며, 틀린 답만 1초 늦게 온다',async()=>{
  const h=await registered();await h.storage.logout();
  for(let i=0;i<6;i++){
    const started=performance.now();
    await assert.rejects(h.storage.authenticate('login',i%2?'다른이름':NAME,'0000'),/^Error: 이름 또는 비밀번호가 맞지 않아요\.$/);
    assert.ok(performance.now()-started>=950,'틀린 답은 1초쯤 늦게');
  }
  assert.equal(h.disk().failedAttempts,0);assert.equal(h.disk().lockedUntil,0);
  await h.storage.authenticate('login',NAME,PIN);assert.equal(h.storage.user.name,NAME);
});

test('같은 기기에서 다른 이름으로 다섯 번 틀려도 이 기기 수첩은 잠기지 않고, 번갈아 써도 실패가 쌓이지 않는다',async()=>{
  const h=await registered();await h.storage.logout();
  for(let i=0;i<5;i++)await assert.rejects(h.storage.authenticate('login','동생수첩',PIN),/이름 또는 비밀번호/);
  for(let i=0;i<2;i++){
    await h.storage.authenticate('login',NAME,PIN);assert.equal(h.storage.user.name,NAME);await h.storage.logout();
    if(i===0)await assert.rejects(h.storage.authenticate('login','동생수첩','1357'),/이름 또는 비밀번호/);
  }
  const other=harness(new Map());await other.storage.init();await other.storage.authenticate('register','동생수첩','1357');
  await other.storage.logout();await other.storage.authenticate('login','동생수첩','1357');assert.equal(other.storage.user.name,'동생수첩','다른 기기 수첩은 따로');
});

test('옛 앱에서 15분 잠금이 걸린 채 남은 기록도 새 앱에서는 바로 열린다',async()=>{
  const h=await registered();await h.storage.logout();
  const old=h.disk();h.values.set(KEY,JSON.stringify({...old,failedAttempts:5,lockedUntil:START+15*MINUTE}));
  const next=harness(h.values);await next.storage.init();await next.storage.authenticate('login',NAME,PIN);
  assert.equal(next.storage.user.name,NAME);assert.equal(next.disk().failedAttempts,0);assert.equal(next.disk().lockedUntil,0);
});

test('한국 시각 자정에 도장을 하나만 더하고 선물 수는 다섯 개 기준을 넘지 않는다',async()=>{
  const h=await registered();h.setTime(Date.parse('2026-11-17T15:00:00Z'));await h.storage.refresh();await h.storage.refresh();
  assert.deepEqual(plain(h.storage.state.stamps),['2026-11-17','2026-11-18']);h.storage.update({stampRewards:4,wordsWritten:9,wordRewards:2});assert.equal(h.storage.state.stampRewards,0);assert.equal(h.storage.state.wordRewards,1);
});

test('저장 공간이 막히면 진행을 메모리에 남기고 백업을 제공하되 저장 성공으로 표시하지 않는다',async()=>{
  const h=await registered();const saved=h.values.get(KEY);h.setBlocked(true);h.storage.update({caught:[25]});
  assert.deepEqual(plain(h.storage.state.caught),[25]);assert.equal(h.storage.pending,true);assert.match(h.storage.status,/저장하지 못|백업/);assert.equal(h.values.get(KEY),saved);
  assert.deepEqual(JSON.parse(await h.storage.exportBackup()).state.caught,[25]);h.setBlocked(false);await h.storage.sync();assert.equal(h.storage.pending,false);assert.deepEqual(h.disk().state.caught,[25]);
});

test('저장 실패로 잠금이 끝나지 못해도 같은 부모가 다시 열면 미저장 진행과 백업을 보존한다',async()=>{
  const h=await registered();h.storage.update({caught:[7]});h.setBlocked(true);h.storage.update({caught:[7,25]});
  await assert.rejects(h.storage.logout(),/저장|백업/);
  const reopened=await h.storage.authenticate('login',NAME,PIN);
  assert.deepEqual(plain(reopened.state.caught),[7,25]);assert.equal(h.storage.pending,true);assert.match(h.storage.status,/저장하지 못|백업/);
  assert.deepEqual(JSON.parse(await h.storage.exportBackup()).state.caught,[7,25]);
  for(const[name,pin]of[[NAME,'0000'],['다른부모',PIN]])await assert.rejects(h.storage.authenticate('login',name,pin));
  assert.deepEqual(plain(h.storage.state.caught),[7,25]);
  h.setBlocked(false);await h.storage.authenticate('login',NAME,PIN);assert.deepEqual(h.disk().state.caught,[7,25]);assert.equal(h.storage.pending,false);
});

test('다른 탭에서 초기화했으면 다시 열 때 이전 미저장 진행을 합치지 않는다',async()=>{
  const a=await registered();a.storage.update({caught:[7]});const b=harness(a.values);await b.storage.init();await b.storage.authenticate('login',NAME,PIN);
  a.setBlocked(true);a.storage.update({caught:[7,25]});await assert.rejects(a.storage.logout(),/저장|백업/);
  await b.storage.reset(PIN);a.setBlocked(false);await a.storage.authenticate('login',NAME,PIN);
  assert.deepEqual(plain(a.storage.state.caught),[]);assert.equal(a.storage.pending,false);assert.deepEqual(a.disk().state.caught,[]);
});

test('다른 탭 잠금 버전이 바뀌면 이전 미저장 진행을 인증 성공으로 다시 노출하지 않는다',async()=>{
  const a=await registered();a.storage.update({caught:[7]});const b=harness(a.values);await b.storage.init();await b.storage.authenticate('login',NAME,PIN);
  a.setBlocked(true);a.storage.update({caught:[7,25]});await assert.rejects(a.storage.logout(),/저장|백업/);
  await b.storage.logout();a.setBlocked(false);
  await assert.rejects(a.storage.authenticate('login',NAME,PIN),/잠겼|다시 로그인/);assert.equal(a.storage.user,null);
  await a.storage.authenticate('login',NAME,PIN);assert.deepEqual(plain(a.storage.state.caught),[7]);assert.equal(a.storage.pending,false);
});

test('첫 등록 저장이 실패하면 인증되지 않고 암호·진행도 남기지 않는다',async()=>{
  const h=harness(new Map(),{blocked:true});await h.storage.init();await assert.rejects(h.storage.authenticate('register',NAME,PIN),/저장/);assert.equal(h.storage.user,null);assert.equal(h.values.has(KEY),false);
  const unavailable=harness(new Map(),{blocked:true,blockRead:true});await unavailable.storage.init();assert.equal(unavailable.storage.user,null);assert.match(unavailable.storage.status,/저장/);assert.equal(unavailable.requests,0);
});

test('로그인 전에는 기록 수정·복원·초기화를 거절한다',async()=>{
  const h=await registered();const backup=await h.storage.exportBackup();await h.storage.logout();const saved=h.values.get(KEY);
  assert.throws(()=>h.storage.update({caught:[25]}),/잠금|로그인/);await assert.rejects(h.storage.importBackup(backup),/잠금|로그인/);await assert.rejects(h.storage.reset(PIN),/잠금|로그인/);assert.equal(h.values.get(KEY),saved);
});

test('다중 탭 기록을 합치고 다른 탭 잠금·초기화를 받아들인다',async()=>{
  const a=await registered(),b=harness(a.values);await b.storage.init();await b.storage.authenticate('login',NAME,PIN);
  b.storage.update({caught:[7],settings:{sound:false}},true);a.fire('storage',{key:KEY,newValue:a.values.get(KEY)});assert.deepEqual(plain(a.storage.state.caught),[7]);assert.equal(a.storage.state.settings.sound,false);
  a.storage.update({caught:[7,25]});b.storage.update({caught:[7,133]});a.fire('storage',{key:KEY,newValue:a.values.get(KEY)});assert.deepEqual(plain(a.storage.state.caught),[7,25,133]);
  const old=plain(b.storage.state);await a.storage.reset(PIN);b.storage.update({caught:[...old.caught,1]});assert.deepEqual(plain(b.storage.state.caught),[]);assert.deepEqual(b.disk().state.caught,[]);assert.equal(b.events.filter(e=>e.type==='progressreset').length,1);
  await a.storage.logout();b.fire('storage',{key:KEY,newValue:a.values.get(KEY)});assert.equal(b.storage.user,null,'다른 탭에서 잠그면 열린 탭도 잠김');
});

test('초기화는 PIN을 검증하고 성공 때만 기록을 비우며 학습·소리 설정은 보존한다',async()=>{
  const h=await registered();h.storage.update({caught:[25],companion:25,companions:[25],yard:[25],wordsWritten:20,wordRewards:4,settings:{sound:false,trainerLook:'girl'}},true);const before=plain(h.storage.state);
  await assert.rejects(h.storage.reset('0000'),/비밀번호/);assert.deepEqual(plain(h.storage.state),before);
  h.setBlocked(true);await assert.rejects(h.storage.reset(PIN),/저장/);assert.deepEqual(plain(h.storage.state),before);assert.equal(h.events.filter(e=>e.type==='progressreset').length,0);
  h.setBlocked(false);await h.storage.reset(PIN);assert.deepEqual(plain(h.storage.state.caught),[]);assert.deepEqual(plain(h.storage.state.yard),[]);assert.equal(h.storage.state.wordRewards,0);assert.equal(h.storage.state.settings.sound,false);assert.equal(h.storage.state.settings.trainerLook,undefined);
});

test('백업은 암호를 담지 않고 현재 부모 수첩 기록과 합쳐 복원하며 초기화 신호를 내지 않는다',async()=>{
  const a=await registered();a.storage.update({caught:[7,25],companions:[25,7],companion:25,yard:[7],wordsWritten:10,wordRewards:2},true);const raw=await a.storage.exportBackup(),backup=JSON.parse(raw);assert.equal(backup.credential,undefined);assert.equal(backup.user,undefined);
  const b=await registered();b.storage.update({caught:[1]});await b.storage.importBackup(raw);assert.deepEqual(plain(b.storage.state.caught),[1,7,25],'지금 잡은 포켓몬도 남음');assert.equal(b.storage.user.name,NAME);assert.deepEqual(plain(b.storage.state.yard),[7]);assert.equal(b.storage.state.wordRewards,2);assert.equal(b.events.filter(e=>e.type==='progressreset').length,0);
  await b.storage.reset(PIN);await b.storage.importBackup(raw);assert.deepEqual(plain(b.storage.state.caught),[7,25],'처음부터 다시 한 뒤에도 예전 백업을 합쳐 되살릴 수 있음');
});

test('수학 단계(1~7)는 백업에 담기고 복원해도 남으며, 처음부터 다시 해도 학습 설정으로 남는다',async()=>{
  const a=await registered();a.storage.update({settings:{mathAge:6,mathStep:5}},true);const raw=await a.storage.exportBackup();assert.equal(JSON.parse(raw).state.settings.mathStep,5);
  const b=await registered();await b.storage.importBackup(raw);assert.equal(b.storage.state.settings.mathStep,5);assert.equal(b.disk().state.settings.mathStep,5);
  const reopened=harness(b.values);await reopened.storage.init();assert.equal(reopened.storage.state.settings.mathStep,5);
  await b.storage.reset(PIN);assert.equal(b.storage.state.settings.mathStep,5);
});

for(const [label,edit] of [
  ['다른 버전',b=>{b.version=99;}],['비어 있는 진행',b=>{b.state={};}],['누락된 진행',b=>{delete b.state.caught;}],['범위 밖 번호',b=>{b.state.caught=[494];}],['중복 번호',b=>{b.state.caught=[25,25];}],['잡지 않은 동행',b=>{b.state.companion=7;b.state.companions=[7];}],['잘못된 설정',b=>{b.state.settings.area='unknown';}],['없는 수학 단계',b=>{b.state.settings.mathStep=8;}],['글자로 적힌 수학 단계',b=>{b.state.settings.mathStep='2';}],['임의 필드',b=>{b.state.script='alert(1)';}],['프로토타입 필드',b=>{b.state=JSON.parse('{"__proto__":{"polluted":true}}');}],['미래 출석',b=>{b.state.stamps=['2099-01-01'];}],['지나친 보상',b=>{b.state.wordRewards=999;}]
])test('잘못된 백업 거절: '+label,async()=>{
  const h=await registered();h.storage.update({caught:[25]});const before=plain(h.storage.state),disk=h.values.get(KEY),backup=JSON.parse(await h.storage.exportBackup());edit(backup);
  await assert.rejects(h.storage.importBackup(JSON.stringify(backup)),/백업|기록|설정|동행|출석|보상|필드/);assert.deepEqual(plain(h.storage.state),before);assert.equal(h.values.get(KEY),disk);
});

test('깨진 JSON·큰 파일·저장 실패 복원은 기존 기록을 바꾸지 않는다',async()=>{
  const h=await registered();h.storage.update({caught:[25]});const before=plain(h.storage.state);for(const raw of ['{',' '.repeat(256*1024+1)])await assert.rejects(h.storage.importBackup(raw),/백업/);
  const raw=await h.storage.exportBackup();h.setBlocked(true);await assert.rejects(h.storage.importBackup(raw),/저장/);assert.deepEqual(plain(h.storage.state),before);
});

test('디스크 읽기가 막히거나 기록이 손상돼도 오래된 사본으로 덮어쓰지 않는다',async()=>{
  const h=await registered();h.storage.update({caught:[25]});const saved=h.values.get(KEY);h.setReadBlocked(true);h.storage.update({caught:[25,7]});
  assert.deepEqual(plain(h.storage.state.caught),[7,25]);assert.equal(h.storage.pending,true);assert.equal(h.values.get(KEY),saved);assert.match(h.storage.status,/읽지 못|백업/);
  h.setReadBlocked(false);await h.storage.sync();assert.deepEqual(h.disk().state.caught,[7,25]);
  const damaged=new Map([[KEY,'{"broken":true}']]),next=harness(damaged);await next.storage.init();assert.equal(next.storage.user,null);assert.equal(next.storage.hasAccount,true);
  // 읽지 못하는 칸은 「읽지 못한 수첩」으로만 알리고, 새 수첩은 다른 칸에 만들어 그 칸을 덮어쓰지 않는다(1.13.0).
  assert.deepEqual(plain(next.storage.notebooks),[{id:'',name:null}]);
  await next.storage.authenticate('register',NAME,PIN);assert.equal(damaged.get(KEY),'{"broken":true}');assert.equal(next.storage.user.name,NAME);
  const blockedRead=harness(new Map([[KEY,saved]]),{blockRead:true});await blockedRead.storage.init();assert.equal(blockedRead.storage.hasAccount,true);
  await assert.rejects(blockedRead.storage.authenticate('register','새수첩',PIN),/기록|덮어/);
});

test('안전한 암호 계산이 없거나 PIN 형식이 틀리면 부모 수첩을 등록하지 않는다',async()=>{
  const h=harness(new Map(),{noCrypto:true});await h.storage.init();await assert.rejects(h.storage.authenticate('register',NAME,PIN),/안전한|보안/);assert.equal(h.values.has(KEY),false);
  const next=harness();await next.storage.init();await assert.rejects(next.storage.authenticate('register',NAME,'12ab'),/네 자리/);assert.equal(next.values.has(KEY),false);
});

test('암호를 계산하는 동안 잠그면 늦은 성공이 수첩을 다시 열지 못한다',async()=>{
  const h=await registered();await h.storage.logout();
  const opening=h.storage.authenticate('login',NAME,PIN);await Promise.resolve();await h.storage.logout();
  await assert.rejects(opening,/상태가 바뀌/);assert.equal(h.storage.user,null);
});

test('깊게 중첩되거나 날짜·설정·출석 중복·마당이 잘못된 백업도 원본을 보존한다',async()=>{
  const h=await registered(),saved=h.values.get(KEY),original=JSON.parse(await h.storage.exportBackup());
  const invalid=[b=>{b.state.settings.mathMax=3;},b=>{b.state.settings.trainerLook='unknown';},b=>{b.state.settings.readAloud='yes';},b=>{b.state.stamps=['2026-11-17','2026-11-17'];},b=>{b.state.stamps=['2026-02-30'];},b=>{b.state.yard=[25];},b=>{b.state.updatedAt=-1;},b=>{b.state.seen=['untrusted'];},b=>{b.state.wordsWritten=-1;},b=>{let next=b.state;for(let i=0;i<30;i++){next.nested={};next=next.nested;}}];
  for(const edit of invalid){const backup=plain(original);edit(backup);await assert.rejects(h.storage.importBackup(JSON.stringify(backup)));assert.equal(h.values.get(KEY),saved);}
});

test('눈의 마을(yards.snow)은 저장·백업 복원되고, 잡지 않은 포켓몬·모르는 마당은 거절한다',async()=>{
  const h=await registered();h.storage.update({caught:[7,25]});assert.equal(Object.hasOwn(h.disk().state,'yards'),false);
  h.storage.update({yards:{snow:[25]}},true);assert.deepEqual(h.disk().state.yards,{snow:[25]});
  const raw=await h.storage.exportBackup();const b=await registered();await b.storage.importBackup(raw);assert.deepEqual(plain(b.storage.state.yards),{snow:[25]});
  assert.throws(()=>h.storage.update({yards:{snow:[1]}},true),/마당/);assert.throws(()=>h.storage.update({yards:{castle:[25]}},true),/마당/);assert.deepEqual(h.disk().state.yards,{snow:[25]});
});

test('열쇠로 연 마을(yardsOpen)은 한 번 열면 닫지 않는다(합친 기록이 열쇠 수보다 많아도), 모르는 마을은 거절한다',async()=>{
  const ids=Array.from({length:20},(_,i)=>i+1);const h=await registered();h.storage.update({caught:ids});
  h.storage.update({yardsOpen:['robot']},true);assert.deepEqual(h.disk().state.yardsOpen,['robot']);
  h.storage.update({yardsOpen:['robot','doll']},true);assert.deepEqual(h.disk().state.yardsOpen,['doll','robot']);
  assert.throws(()=>h.storage.update({yardsOpen:['snow']},true),/마을/);assert.throws(()=>h.storage.update({yardsOpen:['robot','robot']},true),/마을/);
  const backup=JSON.parse(await h.storage.exportBackup());backup.state.yardsOpen=['robot','doll','car'];await h.storage.importBackup(JSON.stringify(backup));
  assert.deepEqual(h.disk().state.yardsOpen,['car','doll','robot']);
});

const yardCaught = count => Array.from({length: count}, (_, index) => index + 1);

test('옛 수첩을 열면 마을별 1개로 읽고 새 마을과 실제 가격을 함께 저장한다', async () => {
  const first = await registered();
  first.storage.update({ caught: yardCaught(70), yardsOpen: ['forest', 'space', 'sweets'], yards: { space: [25] } }, true);
  const legacy = first.disk();
  delete legacy.state.yardKeySpent;
  first.values.set(KEY, JSON.stringify(legacy));
  const next = harness(first.values);
  await next.storage.init();
  assert.deepEqual(plain(next.storage.state.yardKeySpent), { forest: 1, space: 1, sweets: 1 });
  assert.deepEqual(plain(next.storage.state.yards), { space: [25] });
  assert.equal(next.storage.openYard('train'), true);
  assert.deepEqual(next.disk().state.yardsOpen, ['forest', 'space', 'sweets', 'train']);
  assert.deepEqual(next.disk().state.yardKeySpent, { forest: 1, space: 1, sweets: 1, train: 2 });
  assert.equal(next.storage.openYard('train'), false);
  assert.equal(next.storage.openYard('cloud'), false);
  assert.equal(next.requests, 0, '미연결 수첩은 기기 기록만 사용');
});

test('두 창에서 열기 확인이 열려 있어도 저장 순간 남은 열쇠를 다시 확인한다', async () => {
  const first = await registered();
  first.storage.update({ caught: yardCaught(40) });
  const stale = harness(first.values);
  await stale.storage.init();
  assert.equal(first.storage.openYard('cloud'), true);
  const revision = first.disk().revision;
  assert.equal(stale.storage.state.yardKeySpent, undefined);
  assert.equal(stale.storage.openYard('train'), false);
  assert.equal(stale.storage.openYard('cloud'), false);
  assert.equal(stale.disk().revision, revision);
  assert.deepEqual(plain(stale.storage.state.yardKeySpent), { cloud: 3 });
  assert.equal(stale.events.at(-1).detail.remote, true);
});

test('마을 저장에 실패하면 열쇠를 보존하고 다시 눌러 성공할 때만 차감한다', async () => {
  const device = await registered();
  device.storage.update({ caught: yardCaught(40) });
  const revision = device.disk().revision;
  device.setBlocked(true);
  assert.equal(device.storage.openYard('cloud'), false);
  assert.equal(device.storage.state.yardsOpen, undefined);
  assert.equal(device.storage.pending, false);
  assert.equal(device.disk().revision, revision);
  assert.match(device.storage.status, /저장하지 못했어요/);
  device.setBlocked(false);
  assert.equal(device.storage.openYard('cloud'), true);
  assert.equal(device.storage.openYard('cloud'), false);
  const reloaded = harness(device.values);
  await reloaded.storage.init();
  assert.deepEqual(plain(reloaded.storage.state.yardKeySpent), { cloud: 3 });
  assert.equal(reloaded.storage.openYard('cloud'), false);
  assert.equal(reloaded.disk().revision, revision + 1);
});

test('구백업은 빠진 마을만 1개로 더하고 기기에 남은 실제 지출과 배치를 보존한다', async () => {
  const device = await registered();
  device.storage.update({ caught: yardCaught(50) });
  assert.equal(device.storage.openYard('space'), true);
  assert.equal(device.storage.openYard('harbor'), true);
  device.storage.update({ yards: { space: [25], harbor: [7] } }, true);
  const legacy = JSON.parse(await device.storage.exportBackup());
  legacy.state.caught = yardCaught(160);
  legacy.state.yardsOpen = ['space', 'gem'];
  legacy.state.yards = { space: [25], gem: [1] };
  delete legacy.state.yardKeySpent;
  for (let attempt = 0; attempt < 2; attempt++) await device.storage.importBackup(JSON.stringify(legacy));
  assert.deepEqual(device.disk().state.yardKeySpent, { harbor: 1, gem: 1, space: 3 });
  assert.deepEqual(device.disk().state.yards, { harbor: [7], gem: [1], space: [25] });
  assert.equal(device.disk().state.caught.length, 160);
  assert.equal(device.events.at(-1).detail.remote, true, '백업 복원으로 새 열쇠 축하 카드를 띄우지 않는다');

  const backup = await device.storage.exportBackup();
  const fresh = await registered();
  await fresh.storage.importBackup(backup);
  assert.deepEqual(fresh.disk().state.yardKeySpent, device.disk().state.yardKeySpent);
  assert.deepEqual(fresh.disk().state.yards, device.disk().state.yards);
  const saved = fresh.values.get(KEY);
  for (const invalid of [{ harbor: 2 }, { harbor: 0 }, { harbor: '1' }, { harbor: 1, forest: 1 }, {}]) {
    const bad = JSON.parse(backup);
    bad.state.yardKeySpent = invalid;
    await assert.rejects(fresh.storage.importBackup(JSON.stringify(bad)), /마을 열쇠 기록/);
    assert.equal(fresh.values.get(KEY), saved);
  }
});

test('쓴 낱말 수의 기기별 칸(wordsByDevice)은 저장·병합·백업에서 보존되고 합으로 센다',async()=>{
  const h=await registered();
  const record=h.disk();record.state.wordsByDevice={aaaaaaaa:3,bbbbbbbb:4};record.state.wordsWritten=4;h.values.set(KEY,JSON.stringify(record));
  const reopened=harness(h.values);await reopened.storage.init();await reopened.storage.authenticate('login',NAME,PIN);
  assert.deepEqual(plain(reopened.storage.state.wordsByDevice),{aaaaaaaa:3,bbbbbbbb:4});assert.equal(reopened.storage.state.wordsWritten,7,'두 기기가 따로 쓴 수를 더함');
  reopened.storage.update({caught:[25]});assert.deepEqual(reopened.disk().state.wordsByDevice,{aaaaaaaa:3,bbbbbbbb:4},'모르는 화면 변경도 칸을 지우지 않음');
  const rules=vmRules();
  const merged=rules.mergeState({wordsWritten:15,wordsByDevice:{aaaaaaaa:15}},{wordsWritten:7,wordsByDevice:{bbbbbbbb:7}});
  assert.equal(merged.wordsWritten,22);assert.deepEqual(plain(merged.wordsByDevice),{aaaaaaaa:15,bbbbbbbb:7});
  const again=rules.mergeState(merged,{wordsWritten:8,wordsByDevice:{bbbbbbbb:8}});assert.equal(again.wordsWritten,23,'같은 기기 칸은 큰 값(중복으로 더하지 않음)');
  assert.equal(rules.mergeState({wordsWritten:15},{wordsWritten:7}).wordsWritten,15,'칸이 없는 옛 기록끼리는 지금처럼 큰 값');
  assert.equal(Object.hasOwn(rules.mergeState({wordsWritten:1},{wordsWritten:2}),'wordsByDevice'),false,'칸이 없으면 만들지 않음');
  const raw=await reopened.storage.exportBackup();assert.deepEqual(JSON.parse(raw).state.wordsByDevice,{aaaaaaaa:3,bbbbbbbb:4});
  const bad=JSON.parse(raw);bad.state.wordsByDevice={'짧':1};await assert.rejects(reopened.storage.importBackup(JSON.stringify(bad)),/글자 쓰기/);
  const legacy=JSON.parse(raw);delete legacy.state.wordsByDevice;await reopened.storage.importBackup(JSON.stringify(legacy));
});
function vmRules(){const context=vm.createContext({window:{}});vm.runInContext(rules,context);return context.window.GameRules;}

// 잠금 해제 유지(lat.md/password-once-a-day-2026-12-20.md). 이 파일의 START 는 한국 시간 23:59 라 1분 뒤면 날짜가 바뀐다. 같은 날 규칙은 .test/password-once-a-day.test.mjs.
test('날짜가 바뀐 뒤 다시 불러온 페이지는 마지막으로 쓴 시각에서 1시간 안이면 이어서 열고, 1시간이 지나면 잠근다',async()=>{
  const first=await registered();first.storage.update({caught:[25]});
  assert.equal(first.storage.IDLE_LOCK_MS,HOUR,'1시간 값은 storage.js 한 곳');
  const saved=JSON.parse(first.values.get(UNLOCK_KEY));
  assert.deepEqual(Object.keys(saved).sort(),['expiresAt','lastActive','lockVersion','name','openedDay'],'비밀번호·해시는 남기지 않음');
  assert.equal(saved.expiresAt,START+HOUR);
  for(const [after,open] of [[30*MINUTE,true],[59*MINUTE,true],[HOUR,false],[61*MINUTE,false]]){
    const page=harness(new Map(first.values));page.setTime(START+after);await page.storage.init();
    assert.equal(page.storage.user?.name??null,open?NAME:null,after/MINUTE+'분');
    if(open)assert.deepEqual(plain(page.storage.state.caught),[25]);
    else assert.equal(page.values.has(UNLOCK_KEY),false,'지난 값은 지운다');
  }
});

test('날짜가 바뀐 뒤에는 화면을 만지거나 내리면 그 시각부터 다시 1시간이고, 내릴 때는 바로 남긴다',async()=>{
  const h=await registered();
  h.setTime(START+50*MINUTE);h.storage.touch(true);
  assert.equal(JSON.parse(h.values.get(UNLOCK_KEY)).lastActive,START+50*MINUTE);
  h.setTime(START+50*MINUTE+10*1000);h.storage.touch();
  assert.equal(JSON.parse(h.values.get(UNLOCK_KEY)).lastActive,START+50*MINUTE,'조작마다 쓰지 않음(30초 간격)');
  h.setTime(START+109*MINUTE);assert.equal(h.storage.idle(),false);
  const page=harness(new Map(h.values));page.setTime(START+109*MINUTE);await page.storage.init();assert.equal(page.storage.user?.name,NAME);
  h.setTime(START+110*MINUTE+10*1000);assert.equal(h.storage.idle(),true);
});

test('로그아웃하면 1시간 안에 다시 불러와도 잠기고, 저장값이 깨지거나 시계가 뒤로 가면 잠근다',async()=>{
  const out=await registered();await out.storage.logout();assert.equal(out.values.has(UNLOCK_KEY),false);
  const afterLogout=harness(out.values);await afterLogout.storage.init();assert.equal(afterLogout.storage.user,null);
  const base=await registered();
  const cases={
    '깨진 값':values=>values.set(UNLOCK_KEY,'{깨짐'),
    '지운 값':values=>values.delete(UNLOCK_KEY),
    '다른 잠금 세대(다른 창에서 로그아웃)':values=>{const v=JSON.parse(values.get(UNLOCK_KEY));values.set(UNLOCK_KEY,JSON.stringify({...v,lockVersion:v.lockVersion+1}));},
    '다른 이름':values=>{const v=JSON.parse(values.get(UNLOCK_KEY));values.set(UNLOCK_KEY,JSON.stringify({...v,name:'남의수첩'}));},
    '만료 시각을 늘린 값':values=>{const v=JSON.parse(values.get(UNLOCK_KEY));values.set(UNLOCK_KEY,JSON.stringify({...v,lastActive:v.lastActive-2*HOUR,expiresAt:v.expiresAt+24*HOUR}));},
  };
  for(const [label,spoil] of Object.entries(cases)){
    const values=new Map(base.values);spoil(values);const page=harness(values);page.setTime(START+MINUTE);await page.storage.init();
    assert.equal(page.storage.user,null,label);
  }
  const rewound=harness(new Map(base.values));rewound.setTime(START-MINUTE);await rewound.storage.init();assert.equal(rewound.storage.user,null,'시계를 뒤로 돌림');
  base.setTime(START-MINUTE);assert.equal(base.storage.idle(),true,'열린 채로 시계를 뒤로 돌려도 잠금');
});

test('다른 창에서 로그아웃하면 이 창도 잠기고 남은 해제 값을 지운다',async()=>{
  const a=await registered(),b=harness(a.values);await b.storage.init();assert.equal(b.storage.user?.name,NAME);
  await a.storage.logout();b.fire('storage',{key:KEY});assert.equal(b.storage.user,null);assert.equal(a.values.has(UNLOCK_KEY),false);
});

test('두 마당을 함께 바꾸는 저장은 다른 창이 먼저 저장한 기록 위에서 계산하고, 저장하지 못하면 아무 마당도 바꾸지 않는다',async()=>{
  const first=await registered();
  first.storage.update({caught:[1,2,3],yard:[1],yards:{snow:[2]}},true);
  const second=harness(first.values);await second.storage.init();await second.storage.authenticate('login',NAME,PIN);
  first.setTime(START+1000);first.storage.update({yard:[1,3]},true);
  const seen=[];
  assert.equal(second.storage.updateYards(state=>{seen.push(...plain(state.yard));return null;}),false);
  assert.deepEqual(seen,[1,3],'먼저 저장한 창의 목록');
  second.setBlocked(true);
  const trade=()=>({yard:[2,3],yards:{snow:[1]}});
  assert.equal(second.storage.updateYards(trade),false);
  assert.deepEqual(plain([second.storage.state.yard,second.storage.state.yards]),[[1,3],{snow:[2]}]);
  second.setBlocked(false);second.setTime(START+2000);
  assert.equal(second.storage.updateYards(trade),true);
  assert.deepEqual([second.disk().state.yard,second.disk().state.yards],[[2,3],{snow:[1]}]);
});
