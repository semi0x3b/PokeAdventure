import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 같은 글자 만들기(한글 syllable-build, 2026-12-13 세미 님 「같은 글자를 만들어보라는 느낌으로」, lat.md/syllable-build-2026-12-13.md).
// 조립 규칙(GameRules.buildPress·buildLetter), 문제 자료(글자 짜임·판·나이·그림), 출제(배틀만·소리 꺼짐에서도), 글꼴을 본다.
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
const { QUESTIONS, QuestionBank, LEARN_PICTURES } = scope.window;
const R = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), context);
  return context.window.GameRules;
})();
const builds = QUESTIONS.filter(question => question.pattern === 'syllable-build');

// 시험 쪽에서 따로 계산하는 글자 짜임(유니코드 한글 음절 = 첫소리 19 × 가운데 소리 21 × 받침 28).
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const split = char => { const code = char.charCodeAt(0) - 0xAC00; return [CHO[Math.floor(code / 588)], JUNG[Math.floor(code % 588 / 28)], JONG[code % 28]].filter(Boolean); };
const BASIC_CONSONANTS = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ';
const BASIC_VOWELS = 'ㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ';

test('조립 규칙: 첫소리 → 모음 → 받침 차례로 맞게 누르면 한 칸씩 채워지고, 칸에 보이는 글자가 그 차례대로 조립된다', () => {
  assert.equal(R.buildLetter([]), '');
  assert.equal(R.buildLetter(['ㄹ']), 'ㄹ');
  assert.equal(R.buildLetter(['ㄹ', 'ㅣ']), '리');
  assert.equal(R.buildLetter(['ㄷ', 'ㅏ']), '다');
  assert.equal(R.buildLetter(['ㄷ', 'ㅏ', 'ㄹ']), '달');
  assert.equal(R.buildLetter(['ㅇ', 'ㅡ', 'ㅇ']), '응');
  assert.equal(R.buildLetter(['ㅎ', 'ㅣ', 'ㅎ']), '힣');
  assert.equal(R.buildLetter(['ㄱ', 'ㅏ', 'ㄱ']), '각');
  // 차례대로
  let made = [];
  for (const jamo of ['ㄷ', 'ㅏ', 'ㄹ']) made = R.buildPress(['ㄷ', 'ㅏ', 'ㄹ'], made, jamo);
  assert.deepEqual([...made], ['ㄷ', 'ㅏ', 'ㄹ']);
  // 틀린 자모·차례가 다른 자모(모음 먼저, 받침을 모음보다 먼저)·다 만든 뒤 더 누르기는 null(칸에 넣지 않는다).
  assert.equal(R.buildPress(['ㄹ', 'ㅣ'], [], 'ㄷ'), null);
  assert.equal(R.buildPress(['ㄹ', 'ㅣ'], [], 'ㅣ'), null);
  assert.equal(R.buildPress(['ㄷ', 'ㅏ', 'ㄹ'], ['ㄷ'], 'ㄹ'), null);
  assert.equal(R.buildPress(['ㄹ', 'ㅣ'], ['ㄹ', 'ㅣ'], 'ㄹ'), null);
  // 첫소리에서 틀린 자모가 받침에서는 맞을 수 있다(「각」: ㄱ 은 첫소리·받침 둘 다).
  assert.deepEqual([...R.buildPress(['ㄱ', 'ㅏ', 'ㄱ'], ['ㄱ', 'ㅏ'], 'ㄱ')], ['ㄱ', 'ㅏ', 'ㄱ']);
  assert.equal(R.buildPress(['ㄴ', 'ㅏ', 'ㄱ'], [], 'ㄱ'), null);
});

test('문제 자료: 자모를 조립하면 정답 글자가 되고, 그 글자가 낱말의 강조 칸에 있다. 6세는 받침 없음 2번, 7세는 받침 3번', () => {
  assert.ok(builds.length >= 80, `문제 수 ${builds.length}`);
  for (const question of builds) {
    const { name: word, at, parts } = question.build;
    assert.equal(question.area, 'korean');
    assert.equal([...word][at], question.answer, question.id);
    assert.deepEqual([...parts], split(question.answer), question.id);
    // 조립 규칙으로 차례대로 눌러 만들면 정답이 된다.
    let made = [];
    for (const jamo of parts) made = R.buildPress(parts, made, jamo);
    assert.equal(R.buildLetter(made), question.answer, question.id);
    assert.equal(question.options.length, 0, '보기 없음');
    assert.equal(question.visual, `learn:${word}`);
    assert.ok(LEARN_PICTURES[word], `그림이 있는 낱말만: ${word}`);
    if (question.level === 3) assert.equal(parts.length, 2, `${question.id} 받침 없음`);
    else { assert.equal(question.level, 4, question.id); assert.equal(parts.length, 3, `${question.id} 받침`); }
    // 쌍자음·겹모음·겹받침 없음
    assert.ok(BASIC_CONSONANTS.includes(parts[0]) && BASIC_VOWELS.includes(parts[1]) && (!parts[2] || BASIC_CONSONANTS.includes(parts[2])), question.id);
  }
  assert.ok(builds.some(question => question.level === 3) && builds.some(question => question.level === 4));
  // 같은 낱말의 같은 글자는 한 문제(바나나의 「나」는 하나).
  assert.equal(new Set(builds.map(question => `${question.build.name}:${question.answer}:${question.level}`)).size, builds.length);
});

test('판: 정답 자모가 꼭 있고, 한 판에 같은 자모가 겹치지 않으며, 자음 6·모음 4 를 가나다 차례로 놓는다', () => {
  for (const question of builds) {
    const { consonants, vowels } = question.build.keys;
    const board = [...consonants, ...vowels];
    assert.equal(new Set(board).size, board.length, `${question.id} 중복`);
    for (const jamo of question.build.parts) assert.ok(board.includes(jamo), `${question.id} ${jamo}`);
    assert.equal(consonants.length, 6, question.id);
    assert.equal(vowels.length, 4, question.id);
    assert.ok(consonants.every(jamo => BASIC_CONSONANTS.includes(jamo)) && vowels.every(jamo => BASIC_VOWELS.includes(jamo)), question.id);
    assert.deepEqual([...consonants], [...consonants].sort((a, b) => BASIC_CONSONANTS.indexOf(a) - BASIC_CONSONANTS.indexOf(b)));
    assert.deepEqual([...vowels], [...vowels].sort((a, b) => BASIC_VOWELS.indexOf(a) - BASIC_VOWELS.indexOf(b)));
  }
});

test('읽기: 낱말과 만들 글자를 읽고, 화면 글은 만들 글자를 보인다(맞히기가 아니라 만들기라 답 가리기의 예외)', () => {
  for (const question of builds) {
    assert.ok(question.prompt.startsWith(`‘${question.answer}’`), question.prompt);
    assert.ok(question.spoken.startsWith(`${question.build.name}의 ‘${question.answer}’`), question.spoken);
    assert.equal(question.listen, undefined, '듣기 문제가 아니다 — 소리 꺼짐에서도 낸다');
    assert.ok(question.hint);
  }
});

test('출제: 6세는 받침 없음, 7·8세는 받침 글자가 배틀에 나오고 소리 꺼짐에서도 나온다. 오늘의 연습·시작 진단·5세·옛 기록 5·6 단계에는 나오지 않는다', () => {
  const at = (koreanLevel, difficulty, extra = {}) => QuestionBank.pick({ area: 'korean', difficulty, levels: { korean: koreanLevel }, count: 400, ...extra })
    .filter(question => question.pattern === 'syllable-build');
  const silent = { canListen: () => false };
  assert.ok(at(3, 1).length && at(3, 1).every(question => question.level === 3));
  assert.ok(at(4, 2).length && at(4, 2).every(question => question.level === 4));
  assert.ok(at(3, 1, silent).length && at(4, 2, silent).length);
  assert.ok(at(7, 3).length && at(7, 3).every(question => question.level === 4), '8세는 받침 글자');
  assert.equal(at(1, 1).length + at(5, 2).length + at(6, 2).length, 0);
  assert.equal(at(3, 1, { allowTrace: false }).length + at(4, 2, { allowTrace: false }).length, 0);
  for (let index = 0; index < 200; index++) {
    const question = QuestionBank.placement({ area: 'korean', plan: { difficulty: 1, levels: { korean: 3 } }, random: () => index / 200 });
    assert.notEqual(question?.pattern, 'syllable-build');
  }
});

test('만들 글자와 만드는 중간 글자(첫소리 + 모음)는 모두 화면 글씨체에 있다', () => {
  const covered = new Set(JSON.parse(fs.readFileSync(new URL('css/fonts/adventure-round.json', root), 'utf8')).characters);
  const shown = new Set(builds.flatMap(question => {
    const { parts, name: word, keys } = question.build;
    return [...word, ...keys.consonants, ...keys.vowels, ...parts.map((_, index) => R.buildLetter(parts.slice(0, index + 1)))];
  }));
  assert.deepEqual([...shown].filter(char => !covered.has(char)), []);
});
