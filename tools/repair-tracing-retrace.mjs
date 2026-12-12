// 획 중심선이 뒤로 갔다가 다시 오는 자국(「꽃」 받침 ㅊ 등)만 잘라 낸다.
// 획 수·순서·방향·글꼴 윤곽은 건드리지 않는다. --write 가 없으면 점검만 한다.
import fs from 'node:fs';
import { retrace, withoutRetrace } from './tracing-stroke-shape.mjs';

const file = new URL('../js/data/strokes-font.js', import.meta.url);
let source = fs.readFileSync(file, 'utf8');
const prefix = 'window.TRACING_FONT_GLYPHS=';
const glyphs = JSON.parse(source.slice(source.indexOf(prefix) + prefix.length).trim().replace(/;$/, ''));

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
  glyph.strokes.forEach((points, number) => {
    if (!retrace(points)) return;
    const repaired = withoutRetrace(points);
    replaceStroke(character, number, repaired);
    changed.push(character + (number + 1) + '(' + points.length + '→' + repaired.length + '점)');
  });
}

console.log('뒤로 갔다 오는 획 ' + changed.length + '개 · 글자 ' + new Set(changed.map(item => [...item][0])).size + '개');
console.log(changed.join(' '));
if (process.argv.includes('--write') && changed.length) {
  fs.writeFileSync(file, source);
  console.log('js/data/strokes-font.js 를 고쳤습니다.');
}
