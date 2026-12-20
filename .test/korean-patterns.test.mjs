import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 1.10.0 한글 보강: 새 패턴 14, 나이별 단계 섞기, 묶음 패턴 나누기, 틀린 문제 다시 풀기(lat.md/korean-patterns-1.10.0-2026-12-02.md).
// 새 문제의 정답은 문제 글·들을 말·그림 이름에서 여기서 따로 다시 계산한다(모든 조합).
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
const korean = QUESTIONS.filter(question => question.area === 'korean');
const ofPattern = name => korean.filter(question => question.pattern === name);
const NEW_PATTERNS = { 'consonant-stroke': 13, 'listen-tense': 56, 'vowel-combine': 11, 'syllable-count': 60, 'compound-join': 70, 'syllable-split': 48, 'listen-word': 39,
  'syllable-order': 37, 'word-chain': 46, 'sound-spelling': 36, 'double-final': 20, confusable: 24, punctuation: 30, spacing: 24 };

// 글자 짜임(유니코드 한글 음절 = 첫소리 19 × 가운데 소리 21 × 받침 28).
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const parts = char => { const code = char.charCodeAt(0) - 0xAC00; return [CHO[Math.floor(code / 588)], JUNG[Math.floor(code % 588 / 28)], JONG[code % 28]]; };
const compose = (first, vowel, final = '') => String.fromCharCode(0xAC00 + (CHO.indexOf(first) * 21 + JUNG.indexOf(vowel)) * 28 + JONG.indexOf(final));

test('새 한글 패턴 14개의 문제 수(모든 조합을 미리 만든다)', () => {
  assert.deepEqual(Object.fromEntries(Object.keys(NEW_PATTERNS).map(name => [name, ofPattern(name).length])), NEW_PATTERNS);
});

test('자음 모양 바꾸기: 획을 더한 자음·겹쳐 쓴 자음이 정답이고, 오답에 같은 자음에서 획을 더 더한 자음이 없다', () => {
  const STROKE = { 'ㄱ': 'ㅋ', 'ㄴ': 'ㄷ', 'ㄷ': 'ㅌ', 'ㅁ': 'ㅂ', 'ㅂ': 'ㅍ', 'ㅅ': 'ㅈ', 'ㅈ': 'ㅊ', 'ㅇ': 'ㅎ' };
  const DOUBLE = { 'ㄱ': 'ㄲ', 'ㄷ': 'ㄸ', 'ㅂ': 'ㅃ', 'ㅅ': 'ㅆ', 'ㅈ': 'ㅉ' };
  for (const question of ofPattern('consonant-stroke')) {
    const [, from, kind] = /^‘(.)’(에 획을 더하면|을 두 번 겹쳐 쓰면)/.exec(question.prompt);
    const answer = kind.startsWith('에') ? STROKE[from] : DOUBLE[from];
    assert.equal(question.answer, answer, question.prompt);
    if (kind.startsWith('에')) assert.ok(!question.options.includes(STROKE[STROKE[from]] || '-'), question.prompt);
    assert.equal(question.level, 1);
  }
});

test('예사·된·거센소리 듣기: 정답은 들려준 글자, 글은 글자를 보이지 않고 보기는 같은 모음', () => {
  for (const question of ofPattern('listen-tense')) {
    assert.equal(question.answer, question.listen);
    assert.ok(!question.prompt.includes(`‘${question.listen}’`));
    assert.ok(question.options.every(option => parts(option)[1] === parts(question.answer)[1]), question.options.join());
    assert.equal(question.level, 3);
  }
});

test('이중모음 만들기·이중모음 글자 합치기·글자 나누기: 글자 짜임으로 다시 계산한 값', () => {
  const COMBINE = { 'ㅏㅣ': 'ㅐ', 'ㅓㅣ': 'ㅔ', 'ㅑㅣ': 'ㅒ', 'ㅕㅣ': 'ㅖ', 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
  for (const question of ofPattern('vowel-combine')) {
    const [, first, second] = /^‘(.)’와 ‘(.)’를/.exec(question.prompt);
    assert.equal(question.answer, COMBINE[first + second], question.prompt);
  }
  for (const question of ofPattern('compound-join')) {
    const [, first, vowel] = /^(.) \+ (.) = /.exec(question.prompt);
    assert.equal(question.answer, compose(first, vowel), question.prompt);
    assert.ok(question.options.every(option => parts(option)[0] === first), question.prompt);
  }
  for (const question of ofPattern('syllable-split')) {
    const letter = /^‘(.)’/.exec(question.prompt)[1];
    assert.equal(question.answer, parts(letter).join(' + '), question.prompt);
    assert.ok(parts(letter)[2], `${letter}: 받침 글자`);
  }
});

test('글자 세기·글자 순서: 그림 이름에서 다시 계산하고, 그림이 모두 있다', () => {
  for (const question of [...ofPattern('syllable-count'), ...ofPattern('syllable-order')]) {
    const word = question.visual.replace('learn:', '');
    assert.ok(LEARN_PICTURES[word], word);
    if (question.pattern === 'syllable-count') assert.equal(question.answer, String(word.length), word);
    else {
      assert.equal(question.answer, word);
      for (const option of question.options) assert.deepEqual([...option].sort(), [...word].sort(), option);
    }
  }
});

test('끝말잇기: 정답만 앞 낱말의 끝 글자로 시작한다', () => {
  for (const question of ofPattern('word-chain')) {
    const word = /^‘(.+)’ 다음에/.exec(question.prompt)[1];
    const starters = question.options.filter(option => option[0] === word.at(-1));
    assert.deepEqual([...starters], [question.answer], question.prompt);
  }
});

test('듣고 낱말 고르기·소리와 다르게 쓰는 말: 정답은 들려준 말이고 글에는 안 보인다. 받아쓰기 낱말 보기는 소리로 구별된다', () => {
  for (const question of [...ofPattern('listen-word'), ...ofPattern('sound-spelling')]) {
    assert.equal(question.answer, question.listen);
    assert.ok(!question.prompt.includes(question.listen));
    assert.equal(question.silentOptions, true);
  }
  // 받침 ㄷ 소리로 같아지는 받침·ㅐ와 ㅔ 는 7세 듣기 보기에서 정답과 소리가 같아지므로 쓰지 않는다.
  const neutral = char => { const [first, vowel, final] = parts(char); return first + (vowel === 'ㅔ' ? 'ㅐ' : vowel) + ({ 'ㅅ': 'ㄷ', 'ㅆ': 'ㄷ', 'ㅈ': 'ㄷ', 'ㅊ': 'ㄷ', 'ㅌ': 'ㄷ', 'ㅎ': 'ㄷ', 'ㅋ': 'ㄱ', 'ㄲ': 'ㄱ', 'ㅍ': 'ㅂ' }[final] || final); };
  for (const question of ofPattern('listen-word')) {
    const sound = word => [...word].map(neutral).join('');
    assert.equal(new Set(question.options.map(sound)).size, 4, question.options.join());
  }
});

test('겹받침: 낱말 글자에서 다시 찾은 겹받침이 정답, 보기는 모두 겹받침', () => {
  const DOUBLE = ['ㄳ', 'ㄵ', 'ㄶ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅄ'];
  for (const question of ofPattern('double-final')) {
    const word = /^‘(.+)’에/.exec(question.prompt)[1];
    assert.equal(question.answer, [...word].map(char => parts(char)[2]).find(final => DOUBLE.includes(final)), word);
    assert.ok(question.options.every(option => DOUBLE.includes(option)));
  }
});

test('헷갈리는 말·문장 부호·띄어쓰기', () => {
  for (const question of ofPattern('confusable')) assert.match(question.prompt, /^‘[^□]+□[^□]*’ 빈칸에 알맞은 말은\?$/);
  const marks = ofPattern('punctuation').map(question => question.answer);
  assert.deepEqual(['물음표 ?', '마침표 .', '느낌표 !'].map(mark => marks.filter(answer => answer === mark).length), [10, 10, 10]);
  for (const question of ofPattern('spacing')) {
    assert.ok(question.answer.includes(' '));
    for (const option of question.options) assert.equal(option.replaceAll(' ', ''), question.answer.replaceAll(' ', ''), option);
  }
});

test('묶음(more·harder·newer) 한글 문제는 모두 실제 틀 이름을 가진다', () => {
  assert.deepEqual([...korean.filter(question => ['more', 'harder', 'newer'].includes(question.pattern)).map(question => question.prompt)], []);
  // 56: 1.10.0 의 55 + 같은 글자 만들기(syllable-build, 5~8세, .test/syllable-build.test.mjs).
  assert.equal(new Set(korean.map(question => question.pattern)).size, 56);
});

// 나이 칩 그대로 고른 설정에서 나올 수 있는 한글 패턴(pick 의 거르기를 그대로 탄다).
const koreanPatternsAt = row => new Set(QuestionBank.pick({ area: 'korean', difficulty: row.difficulty, levels: { korean: row.koreanLevel }, count: 200 }).map(question => question.pattern));
test('나이별 한글 단계 섞기: 5세 자음+모음, 7세 받침+통글자, 8세 낱말+문장. 모든 한글 단계가 어느 나이에선가 나온다', () => {
  const counts = Object.fromEntries(R.AGE_LEVELS.map(row => [row.age, koreanPatternsAt(row).size]));
  assert.deepEqual(counts, { 5: 16, 6: 10, 7: 17, 8: 17 });
  const levelsShown = new Set(R.AGE_LEVELS.flatMap(row => QuestionBank.pick({ area: 'korean', difficulty: row.difficulty, levels: { korean: row.koreanLevel }, count: 400 }).map(question => question.level)));
  assert.deepEqual([...levelsShown].sort(), [1, 2, 3, 4, 5, 6, 7]);
  // 옛 기록의 2·5·6 단계는 그 단계만.
  for (const level of [2, 5, 6]) assert.deepEqual([...new Set(QuestionBank.pick({ area: 'korean', levels: { korean: level }, count: 100 }).map(question => question.level))], [level]);
});

test('틀린 문제 다시 풀기: 기록(틀리면 맨 뒤·맞히면 뺌·최대 20)과 출제(한 판에 하나, 지금 단계만, 최근 10문제 안은 아직)', () => {
  let list = [];
  list = R.updateReview(list, 'korean-001', false);
  list = R.updateReview(list, 'math-002', false);
  list = R.updateReview(list, 'korean-001', false);
  assert.deepEqual([...list], ['math-002', 'korean-001']);
  assert.deepEqual([...R.updateReview(list, 'math-002', true)], ['korean-001']);
  for (let index = 0; index < 30; index++) list = R.updateReview(list, `english-${index}`, false);
  assert.equal(list.length, R.REVIEW_LIMIT);
  assert.equal(list.at(-1), 'english-29');

  const missed = ofPattern('double-final')[3];
  const otherLevel = ofPattern('consonant-stroke')[0];
  const eight = { korean: 7 };
  const picked = QuestionBank.pick({ area: 'korean', levels: eight, count: 2, review: [otherLevel.id, missed.id] });
  assert.equal(picked[0].id, missed.id);
  assert.equal(picked[0].review, true);
  assert.ok(!picked[1].review);
  assert.notEqual(QuestionBank.patternKey(picked[1]), QuestionBank.patternKey(picked[0]));
  const soon = QuestionBank.pick({ area: 'korean', levels: eight, count: 2, review: [missed.id], exclude: [missed.id, 'x', 'y'] });
  assert.ok(soon.every(question => !question.review));
  const later = QuestionBank.pick({ area: 'korean', levels: eight, count: 2, review: [missed.id], exclude: [missed.id, ...Array.from({ length: 10 }, (_, index) => `x${index}`)] });
  assert.equal(later[0].id, missed.id);
  // 다른 과목 배틀(수학만)에서는 한글 문제를 다시 내지 않는다.
  assert.ok(QuestionBank.pick({ area: 'math', levels: { math: 10 }, difficulty: 1, count: 2, review: [missed.id] }).every(question => !question.review));
});

// 음성 목록을 고를 수 있는 가짜 speechSynthesis(.test/english-listen.test.mjs 와 같다).
function narration(voices) {
  const spoken = [];
  const window = {
    addEventListener() {}, removeEventListener() {},
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speaking: false, pending: false, getVoices: () => voices, addEventListener() {}, cancel() {}, speak(utterance) { spoken.push(utterance); utterance.onstart?.(); Promise.resolve().then(() => utterance.onend?.()); } }
  };
  vm.runInNewContext(fs.readFileSync(new URL('js/narration.js', root), 'utf8'), { window });
  return { Narration: window.Narration, spoken };
}
const flush = async () => { for (let step = 0; step < 20; step++) await Promise.resolve(); };

test('한글 듣기 문제는 질문 뒤에 들을 말을 한국어 음성으로 읽고, 한국어 음성이 없으면 읽지 않는다(그런 기기에는 듣기 문제를 내지 않는다)', async () => {
  const question = ofPattern('listen-tense')[1];
  const withVoice = narration([{ lang: 'ko-KR', localService: true, name: 'ko' }]);
  withVoice.Narration.read(question, { enabled: true });
  await flush();
  assert.ok(withVoice.spoken.map(utterance => utterance.text).join(' ').endsWith(question.listen));
  const without = narration([]);
  assert.ok(!without.Narration.textFor(question).includes(question.listen));
  const game = fs.readFileSync(new URL('js/game.js', root), 'utf8');
  assert.match(game, /question\?\.area === 'english' \? window\.Narration\?\.englishVoice\?\.\(\) : window\.Narration\?\.voice\?\.\(\)/);
});

test('화면 글 다듬기(PokemonText.questionPrompt)는 낱자 뒤 조사를 이름 소리로 맞춘다: ‘ㄱ’을(기역을)·‘ㅏ’를(아를)', () => {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('js/pokemon-text.js', root), 'utf8'), context);
  const { PokemonText } = context.window;
  assert.equal(PokemonText.josa('ㄱ', '을/를'), 'ㄱ을');
  assert.equal(PokemonText.josa('ㅘ', '을/를'), 'ㅘ를');
  for (const question of [...ofPattern('consonant-stroke'), ...ofPattern('vowel-combine')]) {
    const shown = PokemonText.questionPrompt(question.prompt, 'korean');
    assert.match(shown, /‘[ㄱ-ㅎ]’을|‘[ㄱ-ㅎ]’에|‘[ㅏ-ㅣ]’를/, shown);
    assert.doesNotMatch(shown, /‘[ㄱ-ㅎ]’를|‘[ㅏ-ㅣ]’을/, shown);
  }
});

test('띄어쓰기 보기는 아이패드 가로 보기 칸에서 줄이 안 바뀌게 띄어쓰기를 뺀 글자 9자까지', () => {
  for (const question of ofPattern('spacing')) assert.ok(question.answer.replaceAll(' ', '').length <= 9, question.answer);
});
