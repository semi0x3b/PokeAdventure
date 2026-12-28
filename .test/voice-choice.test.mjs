// 읽는 목소리 고르기(1.21.3): 애플 기기의 기계음(Eloquence)을 피하고 좋은 목소리를 먼저 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const voice = (name, lang, uri = name, localService = true) => ({ name, lang, voiceURI: uri, localService });
function narration(voices) {
  const window = { SpeechSynthesisUtterance: class {}, speechSynthesis: { getVoices: () => voices, addEventListener() {}, cancel() {}, speak() {} } };
  vm.runInNewContext(fs.readFileSync('js/narration.js', 'utf8'), { window, setTimeout, clearTimeout });
  return window.Narration;
}
const EDDY = voice('Eddy (한국어(대한민국))', 'ko-KR', 'com.apple.eloquence.ko-KR.Eddy');
const HIDDEN = voice('에디', 'ko-KR', 'com.apple.eloquence.ko-KR.Eddy');
const YUNA = voice('유나', 'ko-KR', 'com.apple.voice.compact.ko-KR.Yuna');
test('한국어: 기계음보다 유나를, 유나보다 고품질·프리미엄을 고른다', () => {
  const enhanced = voice('유나(고품질)', 'ko-KR', 'com.apple.voice.enhanced.ko-KR.Yuna'), premium = voice('유나', 'ko-KR', 'com.apple.voice.premium.ko-KR.Yuna');
  assert.equal(narration([EDDY, HIDDEN, YUNA]).voice(), YUNA);
  assert.equal(narration([EDDY, YUNA, enhanced]).voice(), enhanced);
  assert.equal(narration([EDDY, YUNA, enhanced, premium]).voice(), premium);
  assert.equal(narration([EDDY]).voice(), EDDY, '그것뿐이면 쓴다');
  assert.equal(narration([]).voice(), null);
});
test('갤럭시처럼 등급 표시가 없으면 전과 같은 차례다', () => {
  const online = voice('한국어 온라인', 'ko-KR', 'a', false), local = voice('한국어 대한민국', 'ko-KR', 'b');
  assert.equal(narration([online, local]).voice(), local);
  assert.equal(narration([online]).voice(), online);
});
test('영어: 기계음을 고르지 않고 같은 이름이면 좋은 쪽을 고른다', () => {
  const eddy = voice('Eddy (English (US))', 'en-US', 'com.apple.eloquence.en-US.Eddy'), plain = voice('Samantha', 'en-US'), good = voice('Samantha (Enhanced)', 'en-US');
  assert.equal(narration([eddy, plain, good]).englishVoice(), good);
  assert.equal(narration([eddy]).englishVoice(), null);
});
