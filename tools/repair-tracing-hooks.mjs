// 한글 획 끝·시작이 옆 획을 따라 꺾여 들어간 꼬리만 잘라 낸다(가로획 끝이 세로획을 타고 내려가는 자국).
// 획 수·순서·방향·글꼴 윤곽은 건드리지 않는다. 영문은 굽은 끝(J·u)이 진짜 획이라 손대지 않는다. --write 가 없으면 점검만 한다.
import fs from 'node:fs';
import vm from 'node:vm';
import { hooks } from './tracing-stroke-shape.mjs';

const file = new URL('../js/data/strokes-font.js', import.meta.url);
let source = fs.readFileSync(file, 'utf8');
const prefix = 'window.TRACING_FONT_GLYPHS=';
const glyphs = JSON.parse(source.slice(source.indexOf(prefix) + prefix.length).trim().replace(/;$/, ''));
// 글꼴 자료 없이 읽으면 StrokeLetters 가 자모 틀로 조립한 획을 돌려준다.
const scope = { window: {} };
vm.createContext(scope);
vm.runInContext(fs.readFileSync(new URL('../js/data/strokes.js', import.meta.url), 'utf8'), scope);

function replaceStroke(character, number, points) {
  const start = source.indexOf(JSON.stringify(character) + ':{');
  const array = source.indexOf('"strokes":[', start) + '"strokes":'.length;
  let depth = 0, current = -1, begin = -1;
  for (let index = array; index < source.length; index++) {
    if (source[index] === '[' && ++depth === 2) { current++; begin = index; }
    if (source[index] === ']' && --depth === 1 && current === number) {
      source = source.slice(0, begin) + JSON.stringify(points) + source.slice(index + 1);
      return;
    }
  }
  throw Error(character + '의 ' + (number + 1) + '획을 찾지 못했습니다.');
}

const changed = [];
for (const [character, glyph] of Object.entries(glyphs)) {
  if (glyph.kind === 'latin') continue;
  const templates = scope.window.StrokeLetters.glyph(character).strokes;
  glyph.strokes.forEach((points, number) => {
    const { from, to } = hooks(points, templates[number]);
    if (!from && to === points.length - 1) return;
    replaceStroke(character, number, points.slice(from, to + 1));
    changed.push(character + (number + 1));
  });
}

console.log('꼬리가 있는 획 ' + changed.length + '개 · 글자 ' + new Set(changed.map(item => [...item][0])).size + '개');
console.log(changed.join(' '));
if (process.argv.includes('--write') && changed.length) {
  fs.writeFileSync(file, source);
  console.log('js/data/strokes-font.js 를 고쳤습니다.');
}
