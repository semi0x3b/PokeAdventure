// 서버도 기기와 같은 기록 검사(js/storage.js validatedState)를 쓴다. 화면 파일을 그대로 불러 검사 함수만 꺼낸다.
// 경로를 글자 그대로 import 해야 Vercel 함수 묶음에 js/core.js·js/storage.js 가 들어간다(파일 읽기는 추적이 빠질 수 있음).
// 기기 저장소·잠금은 쓰지 않는다: 이벤트만 받는 빈 window 를 둔다(localStorage 없음).
globalThis.window ??= { addEventListener() {}, dispatchEvent() {} };
await import('../js/data/pokemon.js');
await import('../js/core.js');
await import('../js/storage.js');

// 올바르면 정리한 기록(새 객체)을, 아니면 Error(기기와 같은 한국어 문구)를 던진다.
export function validState(value) {
  return JSON.parse(JSON.stringify(globalThis.window.GameStorage.validState(value)));
}
