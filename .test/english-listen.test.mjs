import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 영어 듣기(1.6.0): 영어 영역의 낱말·문장은 영어 음성으로, 들을 말(listen)에 맞는 그림이 정답.
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
scope.window.PokemonAssets = { image: id => `pokemon/${id}.png` };
vm.runInContext(fs.readFileSync(new URL('js/learning-art.js', root), 'utf8'), scope);
const { QUESTIONS, LearningArt, QuestionBank } = scope.window;
// 1.6.0 듣기 패턴만(1.8.0 듣기 패턴은 .test/english-patterns.test.mjs).
const listening = QUESTIONS.filter(question => question.area === 'english' && ['listen-first-letter', 'listen-word', 'listen-position'].includes(question.pattern));

// 음성 목록을 고를 수 있는 가짜 speechSynthesis. speak 하면 바로 끝난 것으로 친다.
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
const KOREAN = { lang: 'ko-KR', localService: true, name: 'ko' };
const ENGLISH = { lang: 'en-US', localService: true, name: 'en' };
const flush = async () => { for (let step = 0; step < 20; step++) await Promise.resolve(); };

test('듣기 문제 수: 파닉스 첫 글자 50(낱말을 글자로 안 보임), 단어 그림 고르기 48, 문장 그림 고르기 36', () => {
  const byLevel = level => listening.filter(question => question.level === level);
  assert.equal(byLevel(2).length, 50);
  assert.equal(byLevel(3).length, 48);
  assert.equal(byLevel(4).length, 36);
  for (const question of byLevel(2)) {
    assert.doesNotMatch(question.prompt, /[A-Za-z]{2}/, `${question.id}: 들을 낱말이 문제 글에 보이면 안 된다`);
    assert.equal(question.answer, question.listen[0].toUpperCase(), question.id);
  }
});

test('단어 듣기: 정답 그림은 그 낱말의 그림이고(「이건 영어로 뭘까요?」 문제와 같은 그림), 네 보기 그림이 모두 있고 서로 다르다', () => {
  const pictureOfWord = new Map(QUESTIONS.filter(question => question.prompt === '이건 영어로 뭘까요?').map(question => [question.answer, LearningArt.html(question.visual)]));
  for (const question of listening.filter(item => item.level === 3)) {
    const sources = question.options.map(option => LearningArt.tokenPicture(option));
    assert.ok(sources.every(Boolean), `${question.id}: ${question.options}`);
    assert.equal(new Set(sources).size, 4, question.id);
    assert.ok(pictureOfWord.get(question.listen).includes(LearningArt.tokenPicture(question.answer)), `${question.id} ${question.listen}`);
    assert.equal(question.silentOptions, true, question.id);
  }
});

test('문장 듣기: 문장의 주인공·자리·물건이 정답 위치 그림과 같고, 오답 그림은 물건이나 자리가 다르다', () => {
  const places = { 'in front of': 'front', 'next to': 'out', on: 'on', under: 'under', in: 'in', behind: 'behind' };
  const movers = { 'The cat': 'cat', 'The dog': 'dog', 'The ball': 'ball', 'The teddy bear': 'teddy' };
  for (const question of listening.filter(item => item.level === 4)) {
    const match = /^(The (?:cat|dog|ball|teddy bear)) is (in front of|next to|on|under|in|behind) the (\w+)\.$/.exec(question.listen);
    assert.ok(match, question.listen);
    const [, mover, place, thing] = match;
    assert.equal(question.answer, `position:${thing}-${places[place]}-${movers[mover]}`, question.listen);
    for (const option of question.options) {
      assert.ok(fs.existsSync(new URL(LearningArt.tokenPicture(option), root)), option);
      if (option === question.answer) continue;
      const [otherThing, otherPlace] = option.replace('position:', '').split('-');
      assert.ok(otherThing !== thing || otherPlace !== places[place], `${question.id}: ${option}`);
    }
    assert.equal(question.art, 'position');
  }
  assert.ok(QuestionBank.artReady.position);
});

test('영어 영역은 한국어 조각과 영어 조각을 나눠 영어만 영어 음성으로 읽는다(글자 하나는 지금처럼 한국어 이름)', async () => {
  const { Narration, spoken } = narration([KOREAN, ENGLISH]);
  const parts = text => Array.from(Narration.languageParts(Narration.clean(text, 'english')), part => `${part.english ? 'en' : 'ko'}:${part.text.trim()}`);
  assert.deepEqual(parts('‘I like apples.’의 뜻은 무엇일까요?'), ['en:I like apples.', 'ko:’의 뜻은 무엇일까요?']);
  assert.deepEqual(parts('대문자 A의 소문자는?'), ['ko:대문자 에이의 소문자는?']);
  assert.deepEqual(parts('‘cat’, 끝소리가 같은 낱말을 골라요.'), ['en:cat', 'ko:’, 끝소리가 같은 낱말을 골라요.']);
  assert.deepEqual(parts("‘Let's read.’의 뜻은?"), ["en:Let's read.", 'ko:’의 뜻은?']);
  assert.deepEqual(parts('A, □, C, D 빈칸에 들어갈 글자는?'), ['ko:에이, 빈칸 , 씨, 디 빈칸에 들어갈 글자는?']);
  const question = listening.find(item => item.level === 4);
  Narration.read(question, { enabled: true });
  await flush();
  assert.deepEqual(spoken.map(utterance => `${utterance.lang}/${utterance.voice?.name}`), ['ko-KR/ko', 'en-US/en']);
  assert.equal(spoken[1].text, question.listen);
});

test('영어 음성이 없으면 들을 말을 읽지 않고 한국어 음성으로 영어를 대신 읽지 않는다(그런 기기에는 듣기 문제를 내지 않는다)', async () => {
  const { Narration, spoken } = narration([KOREAN]);
  assert.equal(Narration.englishVoice(), null);
  const question = listening.find(item => item.level === 3);
  Narration.read(question, { enabled: true });
  await flush();
  assert.equal(spoken.length, 1);
  assert.ok(!spoken[0].text.includes(question.listen), spoken[0].text);
  // 들려줄 수 없으면 듣기 문제를 아예 내지 않는다(.test/answer-not-shown.test.mjs). 문제를 고른 뒤에 소리가 꺼진 드문 경우에만
  // 화면 쪽(game.js questionHeading)이 들을 말을 제목에 덧붙여 풀 수 있게 한다.
  const game = fs.readFileSync(new URL('js/game.js', root), 'utf8');
  assert.match(game, /if \(!question\.listen \|\| canListen\(question\)\) return heading;/);
  assert.match(game, /: `\$\{heading\} ‘\$\{question\.listen\}’`;/);
  assert.equal(game.match(/heading = questionHeading\(question\);/g)?.length, 3);
});

test('영어 음성은 장난 목소리(Albert·Bubbles 등)를 빼고 기본 목소리(Samantha 등)를 먼저 고른다', () => {
  const { Narration } = narration([KOREAN, { lang: 'en-US', localService: true, name: 'Albert' }, { lang: 'en-US', localService: true, name: 'Bubbles' }, { lang: 'en-GB', localService: true, name: 'Daniel' }, { lang: 'en-US', localService: true, name: 'Samantha' }]);
  assert.equal(Narration.englishVoice().name, 'Samantha');
  const onlyNovelty = narration([KOREAN, { lang: 'en-US', localService: true, name: 'Bad News' }]);
  assert.equal(onlyNovelty.Narration.englishVoice(), null);
});
