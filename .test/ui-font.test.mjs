import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { displayedCharacters, isPictograph, ksx1001Hangul, stringCharacters } from '../tools/ui-font-chars.mjs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const manifest = JSON.parse(read('css/fonts/adventure-round.json'));
const covered = new Set(manifest.characters);

test('게임 화면에 나오는 글자는 모두 화면 글씨체(Adventure Round)에 있다 — 그림 글자(이모지)만 기기 글씨', () => {
  const missing = displayedCharacters().filter(char => !isPictograph(char) && !covered.has(char));
  assert.deepEqual(missing, [], '글꼴에 없는 글자: ' + missing.join(''));
  // 아이·부모가 치는 이름 등도 대부분 들어가도록 KS X 1001 한글 2,350자는 모두 넣는다.
  assert.deepEqual(ksx1001Hangul().filter(char => !covered.has(char)), []);
  for (const char of '0123456789+−=×÷?!·…ㄱㅏ') assert.ok(covered.has(char), char);
});

test('글자 모으기는 문자열만 본다 — 주석·정규식의 글자는 화면 글자가 아니다', () => {
  const chars = stringCharacters("// 주석☰\nconst a = /['\"]☂/u.test(x) ? '가' : `나${'다'}라`; /* 마☀ */ const b = 1 / 2; const c = '바';").join('');
  assert.equal(chars, '가나다라바');
});

test('굵기 셋을 글꼴 파일로 잇고, 예약 이름(NanumSquareRound)을 글꼴 이름으로 쓰지 않으며 라이선스를 함께 둔다', () => {
  const tokens = read('css/tokens.css');
  for (const weight of [400, 700, 800]) {
    assert.ok(tokens.includes(`url('fonts/adventure-round-${weight}.woff2')`), String(weight));
    assert.ok(fs.statSync(new URL(`../css/fonts/adventure-round-${weight}.woff2`, import.meta.url)).size > 50_000);
  }
  assert.equal((tokens.match(/font-display: swap/g) || []).length, 3);
  assert.match(tokens, /--font: 'Adventure Round', /);
  assert.doesNotMatch(tokens.replace(/\/\*[\s\S]*?\*\//g, ''), /Nanum|나눔/);
  const license = read('css/fonts/OFL.txt');
  assert.match(license, /Reserved Font Name[^\n]*NanumSquareRound/);
  assert.match(license, /SIL OPEN FONT LICENSE Version 1\.1/);
});

test('글꼴 파일은 처음 설치 때 미리 받아 두는 목록(빌드)에 들어간다', () => {
  const build = read('tools/build.mjs');
  assert.match(build, /css\/fonts/);
  assert.match(read('sw.js'), /\(\?:img\|sounds\|js\|css\)/);
});

test('설정의 확인은 브라우저 기본 창이 아니라 게임 창(할 일 하나·그만두기 하나, X 없음)', () => {
  const game = read('js/game.js');
  assert.doesNotMatch(game, /window\.confirm\(|[^.\w]confirm\(/);
  const body = game.slice(game.indexOf('function confirmModal'), game.indexOf("window.addEventListener('syncchange'"));
  assert.match(body, /\.modal-header \.close-button'\)\?\.remove\(\)/);
  assert.equal((body.match(/data-action="close-modal"/g) || []).length, 1);
  for (const title of ['정말 지울까요?', '두 수첩을 합칠까요?', '비밀번호를 바꿀까요?']) assert.ok(game.includes(`title: '${title}'`), title);
  assert.match(game, /title: '백업 기록을 합칠까요\?'/);
});
