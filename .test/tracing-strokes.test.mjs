// 따라 쓰기 획 자료 전수 검사(2026-12-12 「꽃 받침 부분 이상하게 쓴다 이런 거 많은 듯」).
// 획 수는 「한국어 표준 교재」(고용허가제 한국어능력시험, https://www.eps.go.kr/exam/Hanguel.pdf) 13~16쪽 쓰는 순서 그림과 같아야 하고,
// 획은 뒤로 갔다가 다시 오지 않아야 하며, 시작 자리와 방향은 자모 틀(js/data/strokes.js)과 맞아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { hooks, retrace } from '../tools/tracing-stroke-shape.mjs';

const scope = { window: {} };
vm.createContext(scope);
for (const file of ['strokes-font', 'strokes']) vm.runInContext(fs.readFileSync(new URL('../js/data/' + file + '.js', import.meta.url), 'utf8'), scope);
const glyphs = scope.window.TRACING_FONT_GLYPHS;
const letters = scope.window.StrokeLetters;

// 교재 쓰는 순서 그림의 획 수. 쌍자음·겹받침은 낱자 획 수의 합이다.
const CONSONANT = { ㄱ: 1, ㄴ: 1, ㄷ: 2, ㄹ: 3, ㅁ: 3, ㅂ: 4, ㅅ: 2, ㅇ: 1, ㅈ: 2, ㅊ: 3, ㅋ: 2, ㅌ: 3, ㅍ: 4, ㅎ: 3 };
const VOWEL = { ㅏ: 2, ㅐ: 3, ㅑ: 3, ㅒ: 4, ㅓ: 2, ㅔ: 3, ㅕ: 3, ㅖ: 4, ㅗ: 2, ㅘ: 4, ㅙ: 5, ㅚ: 3, ㅛ: 3, ㅜ: 2, ㅝ: 4, ㅞ: 5, ㅟ: 3, ㅠ: 3, ㅡ: 1, ㅢ: 2, ㅣ: 1 };
const PARTS = { ㄲ: 'ㄱㄱ', ㄸ: 'ㄷㄷ', ㅃ: 'ㅂㅂ', ㅆ: 'ㅅㅅ', ㅉ: 'ㅈㅈ', ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' };
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];

function jamoCount(jamo) {
  if (!jamo) return 0;
  if (VOWEL[jamo]) return VOWEL[jamo];
  return [...(PARTS[jamo] || jamo)].reduce((sum, part) => sum + CONSONANT[part], 0);
}
function standardCount(character) {
  const code = character.codePointAt(0) - 0xac00;
  if (code < 0 || code > 11171) return jamoCount(character);
  return jamoCount(CHO[Math.floor(code / 588)]) + jamoCount(JUNG[Math.floor(code % 588 / 28)]) + jamoCount(JONG[code % 28]);
}
const hangul = Object.keys(glyphs).filter(character => glyphs[character].kind !== 'latin');

test('한글 글자의 획 수는 교재 쓰는 순서의 획 수와 같다', () => {
  assert.ok(hangul.length >= 380);
  const wrong = hangul.filter(character => glyphs[character].strokes.length !== standardCount(character));
  assert.deepEqual(wrong, []);
});

test('어느 글자의 획도 뒤로 갔다가 다시 오지 않는다', () => {
  const wrong = [];
  for (const [character, glyph] of Object.entries(glyphs)) {
    glyph.strokes.forEach((points, index) => { if (retrace(points)) wrong.push(character + (index + 1)); });
  }
  assert.deepEqual(wrong, []);
});

// 글꼴 자료를 잠시 빼면 StrokeLetters 가 자모 틀로 조립한 획을 돌려준다.
delete scope.window.TRACING_FONT_GLYPHS;
const templates = Object.fromEntries(hangul.map(character => [character, letters.glyph(character).strokes]));
scope.window.TRACING_FONT_GLYPHS = glyphs;

test('한글 획의 끝과 시작은 옆 획을 따라 꺾여 들어가지 않는다', () => {
  const wrong = [];
  for (const character of hangul) {
    glyphs[character].strokes.forEach((points, index) => {
      const { from, to } = hooks(points, templates[character][index]);
      if (from || to < points.length - 1) wrong.push(character + (index + 1));
    });
  }
  // 한 번 다듬은 뒤에도 굽은 모서리가 남는 획. 더 자르면 앞 획과 만나는 자리에서 8단위 넘게 멀어져 그대로 둔다.
  assert.deepEqual(wrong, ['값9', '메2', '쌩2', '쏘2', '쓰2', '짱2']);
});

test('한글 획의 시작 자리와 방향은 자모 틀과 맞는다', () => {
  // 틀과 글꼴은 글자 크기가 달라, 글자를 감싼 상자 안의 비율로 시작 자리를 비교한다.
  const boxOf = strokes => {
    const xs = strokes.flat().map(point => point.x), ys = strokes.flat().map(point => point.y);
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs) || 1, height: Math.max(...ys) - Math.min(...ys) || 1 };
  };
  const wrong = [];
  for (const character of hangul) {
    const strokes = letters.glyph(character).strokes;
    const box = boxOf(strokes), templateBox = boxOf(templates[character]);
    strokes.forEach((stroke, index) => {
      const template = templates[character][index];
      const drawn = { x: stroke.at(-1).x - stroke[0].x, y: stroke.at(-1).y - stroke[0].y };
      const expected = { x: template.at(-1).x - template[0].x, y: template.at(-1).y - template[0].y };
      const drawnLength = Math.hypot(drawn.x, drawn.y), expectedLength = Math.hypot(expected.x, expected.y);
      // 닫힌 획(ㅇ)은 시작과 끝이 같아 방향을 비교하지 않는다.
      const opposite = drawnLength > 6 && expectedLength > 6 && (drawn.x * expected.x + drawn.y * expected.y) / (drawnLength * expectedLength) < .3;
      const far = Math.hypot(
        (stroke[0].x - box.x) / box.width - (template[0].x - templateBox.x) / templateBox.width,
        (stroke[0].y - box.y) / box.height - (template[0].y - templateBox.y) / templateBox.height
      ) > .4;
      if (opposite || far) wrong.push(character + (index + 1));
    });
  }
  assert.deepEqual(wrong, []);
});
