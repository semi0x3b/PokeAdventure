import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 1.8.0 영어 보강 12패턴과 모든 문제의 읽는 문장(lat.md/english-patterns-1.8.0-2026-12-01.md).
// 새 영어 문제의 정답은 문제 글·들을 말·그림 값에서 여기서 따로 다시 계산한다(모든 조합).
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
scope.window.PokemonAssets = { image: id => `pokemon/${id}.png` };
vm.runInContext(fs.readFileSync(new URL('js/learning-art.js', root), 'utf8'), scope);
const { QUESTIONS, QuestionBank, LearningArt } = scope.window;
const R = (() => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), context);
  return context.window.GameRules;
})();
const english = QUESTIONS.filter(question => question.area === 'english');
const ofPattern = name => english.filter(question => question.pattern === name);
const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

test('새 영어 패턴 12개의 문제 수(모든 조합을 미리 만든다)', () => {
  const counts = Object.fromEntries(['listen-last-letter', 'cvc-vowel', 'rhyme', 'listen-sight-word', 'listen-number', 'number-word', 'picture-sentence',
    'abc-first', 'listen-digraph', 'listen-magic-e', 'plural', 'opposite'].map(name => [name, ofPattern(name).length]));
  assert.deepEqual(counts, { 'listen-last-letter': 30, 'cvc-vowel': 13, rhyme: 41, 'listen-sight-word': 37, 'listen-number': 20, 'number-word': 20,
    'picture-sentence': 44, 'abc-first': 38, 'listen-digraph': 21, 'listen-magic-e': 32, plural: 48, opposite: 30 });
});

test('끝소리 듣기: 정답은 들은 낱말의 마지막 글자, 낱말은 글자로 안 보인다', () => {
  for (const question of ofPattern('listen-last-letter')) {
    assert.equal(question.answer, question.listen.at(-1).toUpperCase(), question.listen);
    assert.doesNotMatch(question.prompt, /[A-Za-z]/);
    assert.equal(question.level, 2);
  }
});

test('CVC 가운데 모음: 빈칸에 정답을 넣으면 그림 이름이고, 다른 모음으로는 그림 이름이 아니다', () => {
  // 그림 이름(학습 그림) → 영어. 문제 데이터와 따로 적는다.
  const NAMES = { 고양이: 'cat', 강아지: 'dog', 돼지: 'pig', 버스: 'bus', 침대: 'bed', 모자: 'hat', 컵: 'cup', 상자: 'box', 가방: 'bag', 부채: 'fan', 냄비: 'pot', 빨강: 'red', 앉기: 'sit' };
  for (const question of ofPattern('cvc-vowel')) {
    const [, first, last] = /([a-z]) □ ([a-z])\./.exec(question.prompt);
    const word = NAMES[question.visual.replace('learn:', '')];
    assert.equal(`${first}${question.answer}${last}`, word, question.prompt);
    assert.ok(question.options.every(option => 'aeiou'.includes(option)));
    assert.ok(LearningArt.tokenPicture(question.visual), question.visual);
  }
});

test('라임: 정답만 끝 두 글자가 같다', () => {
  for (const question of ofPattern('rhyme')) {
    const target = /‘(\w+)’/.exec(question.prompt)[1];
    const rhymes = [...question.options].filter(option => option.slice(-2) === target.slice(-2));
    assert.deepEqual(rhymes, [question.answer], question.prompt);
    assert.notEqual(question.answer, target);
  }
});

test('사이트 워드·끝 e 듣기: 정답은 들은 낱말이고 보기에 소리가 같은 낱말이 없다', () => {
  const HOMOPHONES = [['to', 'two'], ['for', 'four'], ['one', 'won'], ['red', 'read'], ['see', 'sea'], ['here', 'hear'], ['where', 'wear'], ['not', 'knot']];
  for (const question of [...ofPattern('listen-sight-word'), ...ofPattern('listen-magic-e')]) {
    assert.equal(question.answer, question.listen);
    for (const pair of HOMOPHONES) assert.ok(!pair.every(word => question.options.includes(word)), `${question.id}: ${pair}`);
  }
  for (const question of ofPattern('listen-magic-e')) {
    const partner = question.answer.endsWith('e') ? question.answer.slice(0, -1) : `${question.answer}e`;
    assert.ok(question.options.includes(partner), `${question.id}: 짝 낱말 ${partner} 가 보기에 있어야 한다`);
  }
});

test('수: 듣고 고르기와 숫자 → 영어', () => {
  for (const question of ofPattern('listen-number')) assert.equal(NUMBER_WORDS[Number(question.answer)], question.listen);
  for (const question of ofPattern('number-word')) {
    const number = Number(/^\d+/.exec(question.prompt)[0]);
    assert.equal(question.answer, NUMBER_WORDS[number]);
    assert.ok(question.options.every(option => NUMBER_WORDS.includes(option)));
  }
});

test('그림 문장 빈칸: 그림 낱말(「이건 영어로 뭘까요?」 문제의 답)에 a·an 이 맞다', () => {
  const wordOf = new Map(QUESTIONS.filter(question => question.prompt === '이건 영어로 뭘까요?').map(question => [`learn:${question.visual}`, question.answer]));
  for (const question of ofPattern('picture-sentence')) {
    const word = wordOf.get(question.visual);
    assert.equal(question.answer, `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`, question.visual);
    assert.ok(LearningArt.tokenPicture(question.visual), question.visual);
    for (const option of question.options) assert.match(option, /^(a [^aeiou]|an [aeiou])/, option);
  }
});

test('알파벳 순서: 정답은 보기 중 알파벳 순서로 가장 앞, 보기는 같은 크기 글자', () => {
  for (const question of ofPattern('abc-first')) {
    assert.equal(question.answer, [...question.options].sort()[0]);
    assert.ok(question.options.every(option => /^[A-Z]$/.test(option)) || question.options.every(option => /^[a-z]$/.test(option)));
  }
});

test('이중자음 듣기: 들은 낱말이 정답 글자로 시작한다', () => {
  for (const question of ofPattern('listen-digraph')) {
    assert.ok(question.listen.startsWith(question.answer), question.listen);
    assert.deepEqual([...question.options].sort(), ['ch', 'sh', 'th', 'wh']);
  }
});

test('하나와 여럿: 그림 개수와 그림 이름으로 정답을 다시 만든다', () => {
  const NAMES = { 사과: 'apple', 고양이: 'cat', 강아지: 'dog', 돼지: 'pig', 오리: 'duck', 개구리: 'frog', 새: 'bird', 공: 'ball', 자동차: 'car', 책: 'book', 컵: 'cup', 별: 'star' };
  for (const question of ofPattern('plural')) {
    const items = question.visual.split(', ');
    assert.equal(new Set(items).size, 1);
    const noun = NAMES[items[0].replace('learn:', '')];
    assert.equal(question.answer, `${NUMBER_WORDS[items.length]} ${items.length === 1 ? noun : `${noun}s`}`, question.visual);
    assert.ok(items.length === 1 ? LearningArt.tokenPicture(question.visual) : LearningArt.html(question.visual).includes('learning-sequence'), question.visual);
  }
});

test('반대말: 짝이 서로를 가리키고 보기에는 낸 낱말이 없다', () => {
  const pairs = new Map(ofPattern('opposite').map(question => [/‘(\w+)’/.exec(question.prompt)[1], question]));
  for (const [word, question] of pairs) {
    assert.equal(pairs.get(question.answer)?.answer, word, word);
    assert.ok(!question.options.includes(word));
  }
});

test('초1~2 영어(이중자음·끝 e·하나와 여럿·반대말)는 난이도 3, 나머지 새 패턴은 단계대로', () => {
  for (const name of ['listen-digraph', 'listen-magic-e', 'plural', 'opposite']) assert.ok(ofPattern(name).every(question => question.difficulty === 3 && question.level === 3), name);
  assert.ok(ofPattern('abc-first').every(question => question.level === 1 && question.difficulty === 1));
});

// 나이 칩(GameRules.AGE_LEVELS) 그대로 고른 설정에서 나올 수 있는 영어 패턴.
const englishPatternsFor = row => {
  const seen = new Set();
  let seed = 3;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let recentPatterns = [];
  for (let battle = 0; battle < 300; battle++) {
    const picked = QuestionBank.pick({ area: 'english', difficulty: row.difficulty, levels: { english: row.englishLevel }, count: 4, recentPatterns, random });
    for (const question of picked) seen.add(question.pattern);
    recentPatterns = [...recentPatterns.filter(key => !picked.some(question => QuestionBank.patternKey(question) === key)), ...picked.map(QuestionBank.patternKey)];
  }
  return seen;
};

test('나이별 영어 패턴 수: 5세 5 · 6세 4 · 7세 9 · 8세 16(초1~2 넷과 문장 단계 셋을 더함)', () => {
  const byAge = Object.fromEntries(R.AGE_LEVELS.map(row => [row.age, englishPatternsFor(row)]));
  assert.deepEqual(Object.fromEntries(Object.entries(byAge).map(([age, set]) => [age, set.size])), { 5: 5, 6: 4, 7: 9, 8: 16 });
  for (const name of ['listen-digraph', 'listen-magic-e', 'plural', 'opposite', 'harder', 'newer', 'listen-position']) {
    assert.ok(!byAge[7].has(name), `7세에는 ${name} 가 없다`);
    assert.ok(byAge[8].has(name), `8세에는 ${name} 가 있다`);
  }
});

// 읽는 문장: 화면 글의 기호를 말로 바꿔 읽는다(세미 님 「3 × 4 = □ 는 3 곱하기 4는 얼마일까요?」).
function narration() {
  const window = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(fs.readFileSync(new URL('js/narration.js', root), 'utf8'), { window });
  return window.Narration;
}
const SYMBOLS = /[□■_×÷=＝<>+＋−–→]/;

test('모든 문제에 읽는 문장이 있고, 읽는 글(질문·읽는 보기)에 □·×·=·<·>·____ 같은 기호가 남지 않는다', () => {
  const Narration = narration();
  const left = [];
  for (const question of QUESTIONS) {
    assert.equal(typeof question.spoken, 'string', question.id);
    assert.ok(question.spoken.trim(), question.id);
    const text = Narration.textFor(question);
    if (SYMBOLS.test(text)) left.push(`${question.id}: ${text}`);
  }
  assert.deepEqual(left.slice(0, 5), []);
});

test('읽는 문장 예: 셈·빈칸·글자 합치기·알파벳 빈칸', () => {
  const Narration = narration();
  // 질문 부분만(보기 읽기는 뺀다).
  const said = prompt => Narration.textFor(QUESTIONS.find(question => question.prompt === prompt)).split(' 보기를 들어 보세요.')[0];
  assert.equal(said('3 × 4 = 얼마일까요?'), '3 곱하기 4는 얼마일까요?');
  assert.equal(said('1 + □ = 2'), '1에 몇을 더하면 2가 될까요?');
  assert.equal(said('□ − 2 = 9'), '어떤 수에서 2를 빼면 9가 될까요?');
  assert.equal(said('2 + 2 + 2 = 2 × □'), '2 더하기 2 더하기 2는 2 곱하기 몇일까요?');
  assert.equal(said('ㄱ + ㅏ = 어떤 글자일까요?'), 'ㄱ 더하기 ㅏ는 어떤 글자일까요?');
  assert.match(said('A, □, C, D 빈칸에 들어갈 글자는?'), /^에이, 빈칸, 씨, 디\. 빈칸에 들어갈 글자는\?/);
  // 읽는 문장이 없는 글(안내·대사)은 지금처럼 화면 글을 다듬어 읽는다.
  assert.equal(Narration.textFor({ area: 'math', prompt: '5 + 3 = ?', options: [] }), '5 더하기 3 은 얼마일까요?');
});
