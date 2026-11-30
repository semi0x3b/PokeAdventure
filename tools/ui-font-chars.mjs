// 화면 글씨체(Adventure Round)에 넣을 글자 목록.
// 게임 화면에 실제로 나오는 글자 = js·index.html·privacy.html·terms.html 의 문자열(주석·코드 제외)과 HTML 본문.
// 글꼴에는 KS X 1001 한글 2,350자 + 위 글자 + 영숫자·기본 기호를 넣는다(이름처럼 아이·부모가 치는 글자도 대부분 2,350자 안).
// 실행하면 글꼴 만들 때 쓸 전체 글자를 한 줄로 내보낸다: node tools/ui-font-chars.mjs > chars.txt
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 획 윤곽 자료는 따라 쓰기 그림(Path2D)이라 화면 글씨가 아니다.
const SKIP = new Set(['js/data/strokes-font.js']);

// JS 원문에서 문자열·템플릿 리터럴 안의 글자만 모은다. 주석과 코드(정규식 포함)는 건너뛴다.
export function stringCharacters(text) {
  // 코드 포인트 단위로 읽어 이모지(두 단위 글자)를 쪼개지 않는다.
  const source = [...text];
  const found = [];
  let index = 0;
  const templateDepth = [];
  let braceDepth = 0;
  const readQuoted = quote => {
    index++;
    while (index < source.length && source[index] !== quote) {
      if (source[index] === '\\') index++;
      else found.push(source[index]);
      index++;
    }
    index++;
  };
  const readTemplate = () => {
    while (index < source.length) {
      const char = source[index];
      if (char === '\\') { index += 2; continue; }
      if (char === '`') { index++; return; }
      if (char === '$' && source[index + 1] === '{') { index += 2; templateDepth.push(braceDepth); return; }
      found.push(char);
      index++;
    }
  };
  // 정규식 리터럴: '/' 앞이 값이 아닌 자리(연산자·여는 괄호·return 등)면 정규식이다. 안의 따옴표를 문자열로 읽지 않게 통째로 건너뛴다.
  const skipRegex = () => {
    index++;
    let inClass = false;
    while (index < source.length && source[index] !== '\n') {
      const char = source[index];
      if (char === '\\') { index += 2; continue; }
      if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      else if (char === '/' && !inClass) { index++; return; }
      index++;
    }
  };
  const regexCanStart = () => {
    let back = index - 1;
    while (back >= 0 && /\s/.test(source[back])) back--;
    if (back < 0) return true;
    if ('(,=:[!&|?{};+-*%<>~^'.includes(source[back])) return true;
    let word = '';
    while (back >= 0 && /[A-Za-z]/.test(source[back])) word = source[back--] + word;
    return ['return', 'typeof', 'case', 'in', 'of', 'void'].includes(word);
  };
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === '/' && next === '/') { while (index < source.length && source[index] !== '\n') index++; continue; }
    if (char === '/' && next === '*') {
      index += 2;
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index++;
      index += 2;
      continue;
    }
    if (char === '/' && regexCanStart()) { skipRegex(); continue; }
    if (char === '"' || char === "'") { readQuoted(char); continue; }
    if (char === '`') { index++; readTemplate(); continue; }
    if (char === '{') braceDepth++;
    if (char === '}') {
      if (templateDepth.length && templateDepth.at(-1) === braceDepth) { templateDepth.pop(); index++; readTemplate(); continue; }
      braceDepth--;
    }
    index++;
  }
  return found;
}

// HTML: 주석·script·style 을 빼고 남은 본문과 속성 값.
export function htmlCharacters(source) {
  return [...source.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')];
}

function filesUnder(folder) {
  return fs.readdirSync(path.join(root, folder), { recursive: true })
    .filter(file => file.endsWith('.js'))
    .map(file => path.posix.join(folder, file.split(path.sep).join('/')))
    .filter(file => !SKIP.has(file));
}

// 화면에 나오는 글자(공백·제어 문자 제외, 중복 없이 정렬).
export function displayedCharacters() {
  const chars = new Set();
  for (const file of filesUnder('js')) for (const char of stringCharacters(fs.readFileSync(path.join(root, file), 'utf8'))) chars.add(char);
  for (const file of ['index.html', 'privacy.html', 'terms.html']) for (const char of htmlCharacters(fs.readFileSync(path.join(root, file), 'utf8'))) chars.add(char);
  return [...chars].filter(char => char.trim() && char.codePointAt(0) >= 0x20).sort();
}

// 그림 글자(이모지)는 기기 그림 글꼴이 그린다. 글꼴에 넣지 않고 대조에서도 뺀다.
export const isPictograph = char => /\p{Extended_Pictographic}|️/u.test(char);

export function ksx1001Hangul() {
  const decoder = new TextDecoder('euc-kr');
  const out = [];
  for (let high = 0xb0; high <= 0xc8; high++) {
    for (let low = 0xa1; low <= 0xfe; low++) {
      const char = decoder.decode(new Uint8Array([high, low]));
      if (/^[가-힣]$/.test(char)) out.push(char);
    }
  }
  return out;
}

export function fontCharacters() {
  const ascii = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i));
  const jamo = Array.from({ length: 0x3164 - 0x3131 }, (_, i) => String.fromCharCode(0x3131 + i));
  // 셈 기호·자주 쓰는 문장 부호는 지금 화면에 없어도 넣어 둔다(문제를 더할 때 글씨가 섞이지 않게).
  const extra = [...'×÷−·…→←「」『』‘’“”①②③□○〜—–'];
  const chars = new Set([...ascii, ...jamo, ...extra, ...ksx1001Hangul(), ...displayedCharacters().filter(char => !isPictograph(char))]);
  return [...chars].sort().join('');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(fontCharacters());
