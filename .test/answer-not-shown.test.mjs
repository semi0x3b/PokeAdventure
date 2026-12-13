import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 문제 화면에 정답이 그대로 보여 글자 모양만 견줘 맞히는 패턴을 막는다(2026-12-13 세미 님 「문제에 보기의 답이 있잖아」,
// lat.md/answer-hidden-2026-12-13.md). 답이 드러나는 말은 ○○ 로 가리고(「기역 라 이런거만 oo으로 표시」) 읽어 주기만 한다.
// 화면에 내세운 글자 = 문제 글의 따옴표 안 + 그림 칸에 글자로 보이는 것. 소리를 켠 화면 기준이다
// (그 밖의 듣기 문제가 소리 꺼짐·음성 없음일 때 들을 말을 글자로 붙이는 것은 1.6.0 결정이라 여기서 보지 않는다).
// 문제 하나가 아니라 패턴 단위로 본다: 셈의 수 겹침(8 − 4 = 4) 같은 우연은 패턴의 일부에서만 생긴다.
const root = new URL('..', import.meta.url);
const scope = { window: { PokemonAssets: { image: id => `pokemon/${id}` } } };
vm.createContext(scope);
for (const file of ['data/learn-pictures', 'data/words', 'data/questions', 'pokemon-text', 'learning-art']) {
  vm.runInContext(fs.readFileSync(new URL(`js/${file}.js`, root), 'utf8'), scope);
}
const { QUESTIONS, QuestionBank, PokemonText, LearningArt } = scope.window;
const ofPattern = pattern => QUESTIONS.filter(question => question.area === 'korean' && question.pattern === pattern);

// 글자를 보고 그 안의 자음·모음·받침을 찾는 문제. 보이는 글자를 쪼개 보는 것이 문제 자체다.
const LOOK_AND_FIND = ['korean:consonant-in-syllable', 'korean:vowel-in-syllable', 'korean:final-of', 'korean:double-final'];
// 문제의 자모가 정답 보기(이름·소리 글자) 안에만 들어 있는 패턴. 한글 자모 이름·소리 표기의 성질이라 글 보기로는 못 피한다.
// 보기를 그림이나 소리로 바꾸기 전까지 여기 둔다. 새 패턴은 넣지 않는다.
const LETTER_INSIDE_ANSWER = ['korean:consonant-name', 'korean:vowel-sound'];

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const jamo = text => [...text].map(char => {
  const code = char.charCodeAt(0) - 0xAC00;
  return code >= 0 && code < 11172 ? CHO[Math.floor(code / 588)] + JUNG[Math.floor(code % 588 / 28)] + JONG[code % 28] : char;
}).join('');
const isJamo = text => /^[ㄱ-ㅣ]+$/.test(text);
const isPicture = option => Boolean(LearningArt.tokenPicture(option));

function shownText(question) {
  const heading = PokemonText.questionPrompt(question.prompt, question.area);
  const quoted = [...heading.matchAll(/[‘「“]([^’」”]*)[’」”]/g)].map(match => match[1]);
  const visual = !question.counting && question.visual ? LearningArt.html(question.visual).replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ') : '';
  return [...quoted, visual].join(' ').replace(/\s+/g, ' ').trim();
}
function shows(shown, option) {
  if (!shown || isPicture(option)) return false;
  if (/^\d+$/.test(option)) return new RegExp(`(?<!\\d)${option}(?!\\d)`).test(shown);
  if (/^[A-Za-z]{2,}$/.test(option)) return new RegExp(`(?<![A-Za-z])${option}(?![A-Za-z])`).test(shown);
  return shown.includes(option) || (isJamo(option) && jamo(shown).includes(option));
}
// 정답이 보이고, 오답은 다 보이지는 않는다(보기 넷이 모두 문제 글에 나오는 「이 중에서 고르기」는 뺀다).
function answerShown(question) {
  const shown = shownText(question);
  const others = question.options.filter(option => option !== question.answer);
  return shows(shown, question.answer) && !others.every(option => shows(shown, option));
}
function letterInsideAnswer(question) {
  const shown = shownText(question);
  if (shown.length !== 1 || !isJamo(shown) || isPicture(question.answer)) return false;
  const has = option => jamo(option).includes(shown);
  return has(question.answer) && !question.options.some(option => option !== question.answer && has(option));
}
function patternsMostly(check) {
  const counts = new Map();
  for (const question of QUESTIONS) {
    if (question.trace) continue;
    const key = `${question.area}:${question.pattern}`;
    const row = counts.get(key) || counts.set(key, { hit: 0, total: 0 }).get(key);
    row.total++;
    if (check(question)) row.hit++;
  }
  return [...counts].filter(([, row]) => row.hit * 2 >= row.total).map(([key]) => key).sort();
}

test('정답이 문제 화면에 그대로 보이는 패턴은 글자 쪼개 보기 문제뿐이다', () => {
  assert.deepEqual(patternsMostly(answerShown), [...LOOK_AND_FIND].sort());
});

test('문제의 자모가 정답 보기에만 들어 있는 패턴은 알려진 둘뿐이다', () => {
  assert.deepEqual(patternsMostly(letterInsideAnswer), [...LETTER_INSIDE_ANSWER].sort());
});

test('듣기 문제의 화면 글에는 들을 말이 없다', () => {
  for (const question of QUESTIONS.filter(item => item.listen)) {
    assert.ok(!shows(shownText(question), question.listen), `${question.id} ${question.prompt}`);
  }
});

// 가린 말(○○): 화면에는 ○○, 읽는 문장에는 실제 말. 소리 문제 셋은 들을 말(listen)이 정답의 이름·소리다.
const HEARD_ONLY = { 'consonant-pick': /^‘○○’은 어느 글자일까\?$/, 'vowel-sound-pick': /^‘○○’ 소리가 나는 글자는 뭘까\?$/, 'syllable-pick': /^‘○○’는 어느 글자일까\?$/ };
const heading = question => PokemonText.questionPrompt(question.prompt, question.area);

test('소리 문제 셋(자음 이름·모음 소리·글자 듣고 고르기)은 들을 말만 ○○ 로 가리고 나머지 문구는 그대로다', () => {
  assert.equal(QuestionBank.hidden, '○○');
  for (const [pattern, wording] of Object.entries(HEARD_ONLY)) {
    const list = ofPattern(pattern);
    assert.ok(list.length >= 10, pattern);
    for (const question of list) {
      assert.match(heading(question), wording, question.id);
      assert.ok(question.listen && question.silentOptions, question.id);
      assert.equal(question.spoken, question.prompt.replace('○○', question.listen), question.id);
      assert.ok(!question.spoken.includes('○'), question.id);
    }
  }
  // 들을 말은 정답 글자의 이름·소리다(글자 듣고 고르기는 글자 자체).
  for (const question of ofPattern('syllable-pick')) assert.equal(question.listen, question.answer, question.id);
});

test('첫 글자 문제는 낱말만 ○○ 로 가리고 그림을 보이며, 읽는 문장은 낱말을 읽는다 — 듣기 문제가 아니라 소리 없이도 그림으로 푼다', () => {
  const list = ofPattern('first-letter');
  assert.equal(list.length, 22);
  for (const question of list) {
    assert.equal(heading(question), '‘○○’의 첫 글자는 뭘까?', question.id);
    const word = /^‘(.+)’의 첫 글자는\?$/.exec(question.spoken)?.[1];
    assert.ok(word && !word.includes('○') && word[0] === question.answer, `${question.id} ${question.spoken}`);
    assert.ok(LearningArt.html(question.visual).includes('<img'), question.id);
    assert.equal(question.listen, undefined, question.id);
  }
  // 강아지 그림은 「개」라고도 불러, 소리 없이 그림만 보면 답이 둘이 된다.
  const puppy = list.find(question => question.spoken.includes('강아지'));
  assert.ok(puppy && !puppy.options.includes('개'), String(puppy?.options));
});

// 음성 목록을 고를 수 있는 가짜 speechSynthesis(.test/english-listen.test.mjs 와 같다).
function narration(voices) {
  const window = {
    addEventListener() {}, removeEventListener() {},
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speaking: false, pending: false, getVoices: () => voices, addEventListener() {}, cancel() {}, speak() {} }
  };
  vm.runInNewContext(fs.readFileSync(new URL('js/narration.js', root), 'utf8'), { window });
  return window.Narration;
}

test('읽어 줄 때는 가린 말을 실제 말로 한 번만 읽고 ○ 는 읽지 않는다', () => {
  const Narration = narration([{ lang: 'ko-KR', localService: true, name: 'ko' }]);
  // game.js readQuestion 과 같은 다듬기.
  const said = question => Narration.textFor({ ...question, prompt: heading(question), spoken: PokemonText.questionPrompt(question.spoken, question.area) });
  const named = ofPattern('consonant-pick').find(question => question.listen === '기역');
  assert.equal(said(named), '‘기역’은 어느 글자일까?');
  assert.equal(said(ofPattern('vowel-sound-pick').find(question => question.listen === '아')), '‘아’ 소리가 나는 글자는 뭘까?');
  assert.equal(said(ofPattern('syllable-pick').find(question => question.listen === '라')), '‘라’는 어느 글자일까?');
  assert.equal(said(ofPattern('first-letter').find(question => question.spoken.includes('강아지'))), '‘강아지’의 첫 글자는 뭘까?');
  for (const pattern of [...Object.keys(HEARD_ONLY), 'first-letter']) {
    for (const question of ofPattern(pattern)) assert.ok(!said(question).includes('○'), question.id);
  }
});

test('들려줄 수 없으면(소리 꺼짐·음성 없음) 소리 문제 셋은 내지 않고, 첫 글자 문제는 낸다 — 배틀·오늘의 연습·시작 진단', () => {
  const heardOnly = Object.keys(HEARD_ONLY);
  // 한글 단계 1(5세: 자음+모음)·3(6세: 글자)·7(8세: 낱말+문장). 단계 안의 문제를 모두 뽑는다.
  const drawn = canListen => [1, 3, 7].flatMap(level => QuestionBank.pick({ area: 'korean', difficulty: 2, levels: { korean: level }, count: 2000, allowTrace: false, canListen }));
  const patterns = list => new Set(list.map(question => question.pattern));
  const silent = patterns(drawn(() => false));
  const loud = patterns(drawn(() => true));
  for (const pattern of heardOnly) {
    assert.ok(loud.has(pattern), `${pattern} 소리 켬`);
    assert.ok(!silent.has(pattern), `${pattern} 소리 끔`);
  }
  assert.ok(silent.has('first-letter'));
  // 빠지는 것은 그 셋뿐이다(그 밖의 듣기 문제는 1.6.0·1.10.0 대로 들을 말을 글자로 보인다).
  assert.deepEqual([...loud].filter(pattern => !silent.has(pattern)).sort(), [...heardOnly].sort());
  // 다시 풀 문제(review)로도 나오지 않는다.
  const review = ofPattern('syllable-pick').map(question => question.id);
  const again = QuestionBank.pick({ area: 'korean', difficulty: 1, levels: { korean: 3 }, count: 2, review, canListen: () => false });
  assert.ok(again.every(question => question.pattern !== 'syllable-pick' && !question.review), again.map(question => question.id).join());
  assert.equal(QuestionBank.pick({ area: 'korean', difficulty: 1, levels: { korean: 3 }, count: 2, review })[0].pattern, 'syllable-pick');
  // 시작 진단.
  for (const level of [1, 3]) {
    for (let turn = 0; turn < 200; turn++) {
      const question = QuestionBank.placement({ area: 'korean', plan: { difficulty: 1, levels: { korean: level } }, random: () => turn / 200, canListen: () => false });
      assert.ok(question && !heardOnly.includes(question.pattern), question?.id);
    }
  }
  // 화면 쪽(game.js)은 세 곳 모두 같은 판정(canListen)을 넘긴다.
  const game = fs.readFileSync(new URL('js/game.js', root), 'utf8');
  assert.equal(game.match(/QuestionBank\.(?:pick|placement)\(\{[^;]*\bcanListen \}\);/g)?.length, 3);
});

// 표준 발음으로 같은 소리가 되는 글자를 한 모양으로: 받침 대표음, ㅐ=ㅔ, 자음 뒤 ㅖ=ㅔ, ㅙ=ㅚ=ㅞ, ㅈ·ㅉ·ㅊ 뒤 ㅑㅕㅛㅠ=ㅏㅓㅗㅜ.
const FINAL_SOUND = { ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄳ: 'ㄱ', ㄺ: 'ㄱ', ㄵ: 'ㄴ', ㄶ: 'ㄴ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㅈ: 'ㄷ', ㅊ: 'ㄷ', ㅌ: 'ㄷ', ㅎ: 'ㄷ', ㄼ: 'ㄹ', ㄽ: 'ㄹ', ㄾ: 'ㄹ', ㅀ: 'ㄹ', ㄻ: 'ㅁ', ㅍ: 'ㅂ', ㅄ: 'ㅂ', ㄿ: 'ㅂ' };
const VOWEL_SOUND = { ㅐ: 'ㅔ', ㅒ: 'ㅖ', ㅙ: 'ㅞ', ㅚ: 'ㅞ' };
const AFTER_J = { ㅑ: 'ㅏ', ㅕ: 'ㅓ', ㅛ: 'ㅗ', ㅠ: 'ㅜ' };
function soundOf(word) {
  return [...word].map(char => {
    const code = char.charCodeAt(0) - 0xAC00;
    if (code < 0 || code >= 11172) return char;
    const first = CHO[Math.floor(code / 588)];
    let vowel = JUNG[Math.floor(code % 588 / 28)];
    vowel = VOWEL_SOUND[vowel] || vowel;
    if (first !== 'ㅇ' && vowel === 'ㅖ') vowel = 'ㅔ';
    if ('ㅈㅉㅊ'.includes(first)) vowel = AFTER_J[vowel] || vowel;
    const final = JONG[code % 28];
    return first + vowel + (FINAL_SOUND[final] || final);
  }).join(' ');
}

test('그림 보고 바르게 쓴 낱말 고르기: 낱말은 글로 보이지 않고 그림이 있으며, 오답은 정답과 소리가 다르다', () => {
  assert.equal(soundOf('꼿'), soundOf('꽃'));
  assert.equal(soundOf('시게'), soundOf('시계'));
  assert.equal(soundOf('감쟈'), soundOf('감자'));
  assert.notEqual(soundOf('장갖'), soundOf('장갑'));
  const list = ofPattern('spelling');
  assert.equal(list.length, 24);
  for (const question of list) {
    assert.equal(heading(question), '그림을 보고, 바르게 쓴 낱말은 뭘까?', question.id);
    assert.ok(LearningArt.html(question.visual).includes('<img'), question.id);
    assert.equal(new Set(question.options).size, 4, question.id);
    for (const option of question.options) {
      if (option !== question.answer) assert.notEqual(soundOf(option), soundOf(question.answer), `${question.id} ${question.answer}·${option}`);
    }
  }
});
