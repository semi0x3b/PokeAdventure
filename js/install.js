// 홈 화면 앱. 기록은 GameStorage만 다루며 캐시에는 게임 기록·비밀번호를 넣지 않는다.
if ('serviceWorker' in navigator && window.isSecureContext) {
  let controlled=Boolean(navigator.serviceWorker.controller);
  let registration=null;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(controlled&&!window.GameStorage?.pending)window.location.reload();
    controlled=true;
  });
  // 홈 화면 앱·사파리 탭은 다시 불러오지 않고 이어 열리면 새 배포를 확인하지 않는다(1.10.2). 화면으로 돌아올 때마다 확인한다.
  const checkUpdate=()=>{ if(registration&&document.visibilityState==='visible')registration.update().catch(() => { /* 오프라인이면 다음에 확인한다. */ }); };
  document.addEventListener('visibilitychange',checkUpdate);
  window.addEventListener('pageshow',event=>{ if(event.persisted)checkUpdate(); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(found=>{ registration=found; }).catch(() => { /* 브라우저로는 계속 사용한다. */ });
  }, {once:true});
}
