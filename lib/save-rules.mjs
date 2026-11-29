// 서버도 기기와 같은 기록 검사(js/storage.js validatedState)를 쓴다. 화면 코드를 고립된 vm 에서 읽어 검사 함수만 꺼낸다.
// 기기 저장소·잠금 상태는 쓰지 않는다(빈 window·localStorage 없음).
import fs from 'node:fs';
import vm from 'node:vm';

const core = fs.readFileSync(new URL('../js/core.js', import.meta.url), 'utf8');
const storage = fs.readFileSync(new URL('../js/storage.js', import.meta.url), 'utf8');
const window = { addEventListener() {}, dispatchEvent() {} };
const context = vm.createContext({ window, CustomEvent: class {}, TextEncoder, Intl });
vm.runInContext(core, context);
vm.runInContext(storage, context);

// 올바르면 정리한 기록(새 객체)을, 아니면 Error(기기와 같은 한국어 문구)를 던진다.
export function validState(value) {
  return JSON.parse(JSON.stringify(window.GameStorage.validState(value)));
}
