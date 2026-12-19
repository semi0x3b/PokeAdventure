import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 같은 글자 만들기(한글 syllable-build, lat.md/syllable-build-2026-12-13.md). 그림 낱말의 모든 글자를 첫 글자부터 만든다(2026-12-19).
// 조립 규칙(GameRules.buildPress·buildUndo·buildLetter), 실제 화면 코드(js/game.js pressJamo)의 실수 세기·공격 시점,
// 문제 자료(글자 짜임·판·나이·그림·id), 출제(배틀만·소리 꺼짐에서도), 글꼴을 본다.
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

const lettersOf = word => [...word].map(split);
const pressAll = (letters, jamos, start = R.BUILD_START) => [...jamos].reduce((progress, jamo) => R.buildPress(letters, progress, jamo), start);
// 화면에 쌓여 보이는 낱말: 다 만든 앞 글자 + 지금 만드는 글자.
const shown = (word, progress) => [...word].slice(0, progress.at).join('') + R.buildLetter([...progress.made]);

test('조립 규칙: 글자마다 첫소리 → 모음 → 받침 차례로 채우고, 글자를 다 만들면 다음 글자로, 마지막 글자까지 만들어야 끝난다', () => {
  assert.equal(R.buildLetter([]), '');
  assert.equal(R.buildLetter(['ㄹ']), 'ㄹ');
  assert.equal(R.buildLetter(['ㄹ', 'ㅣ']), '리');
  assert.equal(R.buildLetter(['ㄷ', 'ㅏ', 'ㄹ']), '달');
  assert.equal(R.buildLetter(['ㅎ', 'ㅣ', 'ㅎ']), '힣');
  // 바나나: ㅂㅏ ㄴㅏ ㄴㅏ 6번. 낱말이 쌓여 보이고, 여섯 번째에만 끝난다.
  const banana = lettersOf('바나나');
  const steps = [];
  let progress = R.BUILD_START;
  for (const jamo of 'ㅂㅏㄴㅏㄴㅏ') {
    progress = R.buildPress(banana, progress, jamo);
    steps.push([shown('바나나', progress), R.buildDone(banana, progress)]);
  }
  assert.deepEqual(steps, [['ㅂ', false], ['바', false], ['바ㄴ', false], ['바나', false], ['바나ㄴ', false], ['바나나', true]]);
  assert.equal(R.buildPress(banana, progress, 'ㄴ'), progress, '다 만든 뒤에는 더 눌러도 그대로');
});

test('틀린 자모·차례가 다른 자모는 칸에 넣지 않고 지금 칸에서만 잠근다. 다음 칸·다음 글자로 가거나 지우면 풀린다', () => {
  const egg = lettersOf('달걀');
  let progress = R.buildPress(egg, R.BUILD_START, 'ㄹ');
  assert.deepEqual([[...progress.made], [...progress.locked], progress.missed], [[], ['ㄹ'], true]);
  assert.equal(R.buildPress(egg, progress, 'ㄹ'), progress, '잠근 자모는 다시 눌러도 그대로');
  progress = R.buildPress(egg, progress, 'ㅏ');
  assert.deepEqual([...progress.locked], ['ㄹ', 'ㅏ'], '모음 먼저도 오답');
  progress = R.buildPress(egg, progress, 'ㄷ');
  assert.deepEqual([[...progress.made], [...progress.locked]], [['ㄷ'], []]);
  // 첫소리에서 틀린 ㄹ 이 받침에서는 맞고, 글자를 다 만들면 다음 글자의 빈 칸에서 시작한다. 틀린 적이 있다는 기록은 남는다.
  progress = pressAll(egg, 'ㅏㄹ', progress);
  assert.deepEqual([progress.at, [...progress.made], [...progress.locked], progress.missed], [1, [], [], true]);
  assert.equal(pressAll(egg, 'ㄷㅏㄹㄱㅑㄹ').missed, false);
});

test('한 칸 지우기: 지금 만드는 글자 안에서만 지우고 다 만든 앞 글자는 그대로다', () => {
  const banana = lettersOf('바나나');
  let progress = pressAll(banana, 'ㅂㅏㄴ');
  assert.equal(shown('바나나', progress), '바ㄴ');
  progress = R.buildUndo(progress);
  assert.equal(shown('바나나', progress), '바');
  progress = R.buildUndo(progress);
  assert.deepEqual([progress.at, shown('바나나', progress)], [1, '바']);
  assert.equal(R.buildUndo(R.buildPress(banana, progress, 'ㅁ')).locked.length, 0, '잠근 자모도 푼다');
});

// 실제 js/game.js 의 글자 만들기 부분(진행·누르기·지우기)을 그대로 돌린다. 정답 판정은 GameRules.answer 로, 화면 그리기는 빈 요소로 대신한다.
function play(question, total = 2) {
  const source = fs.readFileSync(new URL('js/game.js', root), 'utf8');
  const start = source.indexOf('  let building = null;'), end = source.indexOf('  function checkTrace(');
  assert.ok(start > 0 && end > start);
  const firstTryRule = /const firstTry = (.+);/.exec(source)[1];
  const context = { R, question, battle: { ...R.newBattle({ id: 10, gen: 1, name: '캐터피' }, false), phase: 'question', index: 0, total }, results: [] };
  vm.createContext(context);
  vm.runInContext(`let busy = false, battleHint = '힌트'; const main = { querySelector: () => null };
    const escape = value => value, visualPicture = () => '', battleQuestionOpen = () => true, currentQuestion = () => question;
    function judgeAnswer(selected, correct) {
      const asked = question, firstTry = ${firstTryRule};
      const right = R.answer(battle, selected, correct);
      if (right || battle.phase === 'fled') results.push(right && firstTry);
    }
    ${source.slice(start, end)}
    globalThis.game = { pressJamo, undoJamo, controls: () => buildControls(question), word: () => buildWord(question), get progress() { return building; }, get hint() { return battleHint; } };`, context);
  return { ...context.game, press: jamos => { for (const jamo of jamos) context.game.pressJamo(jamo); }, battle: context.battle, results: context.results, live: context.game };
}
const named = word => builds.find(question => question.answer === word);

test('공격은 마지막 글자까지 만들어야 나간다: 바나나 6번 가운데 다섯 번째까지는 같은 문제다', () => {
  const game = play(named('바나나'));
  for (const jamo of 'ㅂㅏㄴㅏㄴ') {
    game.press(jamo);
    assert.deepEqual([game.battle.index, game.results.length], [0, 0]);
  }
  assert.match(game.controls(), /aria-label="만든 글자 바나ㄴ"/);
  game.press('ㅏ');
  assert.equal(game.battle.index, 1);
  assert.deepEqual([...game.results], [true], '한 번도 틀리지 않으면 처음에 맞힌 문제 하나');
});

test('실수는 글자마다 따로 센다: 첫 실수는 HP 그대로, 같은 글자 둘째 실수에 100, 다음 글자에서는 다시 첫 실수부터', () => {
  const game = play(named('바나나'));
  game.press('ㅁ'); // 「바」 첫 실수
  assert.equal(game.battle.hearts, 3);
  game.press('ㅂㅏ');
  assert.equal(game.live.hint, '', '다음 글자로 가면 앞 글자의 힌트 줄을 치운다');
  game.press('ㅁ'); // 「나」 첫 실수: 낱말 전체로는 두 번째지만 HP 는 그대로
  assert.equal(game.battle.hearts, 3);
  game.press('ㄴ');
  game.press('ㅓ'); // 같은 「나」 둘째 실수
  assert.equal(game.battle.hearts, 2);
  // 오답 뒤 창을 다시 그려도(같은 문제) 만들던 낱말과 잠근 자모가 남는다.
  assert.match(game.controls(), /aria-label="만든 글자 바ㄴ"/);
  assert.match(game.controls(), /is-locked" type="button" data-jamo="ㅓ" disabled/);
  game.press('ㅏㄴㅏ');
  assert.equal(game.battle.index, 1);
  assert.deepEqual([...game.results], [false], '여러 번 틀려도 자동 조절·다시 풀기에는 한 번, 처음에 못 맞힌 문제로');
});

test('첫 글자에서만 틀리고 나머지를 다 맞혀도 처음에 맞힌 문제로 적지 않는다', () => {
  const game = play(named('나비'));
  game.press('ㅁㄴㅏㅂㅣ');
  assert.deepEqual([[...game.results], game.battle.hearts], [[false], 3]);
});

test('낱말 강조: 다 만든 글자 · 지금 글자 · 남은 글자가 나뉜다', () => {
  const game = play(named('바나나'));
  game.press('ㅂㅏ');
  assert.equal(game.word(), '<span class="is-done">바</span><span class="is-now">나</span><span class="is-next">나</span>');
});

test('문제 자료: 낱말의 모든 글자가 기본 자모이고 판의 자모만으로 끝까지 만들어진다. 힌트는 글자의 받침 여부를 따른다', () => {
  for (const question of builds) {
    const { letters, keys, hints } = question.build;
    const word = question.answer;
    assert.equal(question.area, 'korean');
    assert.deepEqual([...letters].map(parts => [...parts]), lettersOf(word), question.id);
    for (const [first, vowel, final] of letters) {
      assert.ok(BASIC_CONSONANTS.includes(first) && BASIC_VOWELS.includes(vowel) && (!final || BASIC_CONSONANTS.includes(final)), word);
    }
    const board = [...keys.consonants, ...keys.vowels];
    const jamos = letters.flatMap(parts => [...parts]);
    assert.ok(jamos.every(jamo => board.includes(jamo)), word);
    const progress = pressAll(letters, jamos);
    assert.ok(R.buildDone(letters, progress), word);
    assert.equal(shown(word, progress), word);
    assert.deepEqual([...hints].map(hint => hint.includes('받침')), [...letters].map(parts => parts.length === 3), word);
    assert.equal(question.options.length, 0, '보기 없음');
    assert.equal(question.visual, `learn:${word}`);
    assert.ok(LEARN_PICTURES[word], `그림이 있는 낱말만: ${word}`);
  }
  assert.equal(new Set(builds.map(question => question.answer)).size, builds.length, '한 낱말은 한 문제');
});

test('판: 한 판에 같은 자모가 겹치지 않고, 자음 6·모음 4 를 가나다 차례로 놓는다', () => {
  for (const question of builds) {
    const { consonants, vowels } = question.build.keys;
    assert.equal(new Set([...consonants, ...vowels]).size, 10, question.id);
    assert.equal(consonants.length, 6, question.id);
    assert.equal(vowels.length, 4, question.id);
    assert.ok(consonants.every(jamo => BASIC_CONSONANTS.includes(jamo)) && vowels.every(jamo => BASIC_VOWELS.includes(jamo)), question.id);
    assert.deepEqual([...consonants], [...consonants].sort((a, b) => BASIC_CONSONANTS.indexOf(a) - BASIC_CONSONANTS.indexOf(b)));
    assert.deepEqual([...vowels], [...vowels].sort((a, b) => BASIC_VOWELS.indexOf(a) - BASIC_VOWELS.indexOf(b)));
  }
});

test('문제 글과 읽기: 낱말 전체를 조사에 맞게 보이고 같은 말로 읽는다(맞히기가 아니라 만들기라 답 가리기의 예외)', () => {
  assert.equal(named('바나나').prompt, '‘바나나’를 똑같이 만들어 볼까요?');
  assert.equal(named('숟가락').prompt, '‘숟가락’을 똑같이 만들어 볼까요?');
  for (const question of builds) {
    const josa = split([...question.answer].at(-1)).length === 3 ? '을' : '를';
    assert.equal(question.prompt, `‘${question.answer}’${josa} 똑같이 만들어 볼까요?`);
    assert.equal(question.spoken, question.prompt);
    assert.equal(question.listen, undefined, '듣기 문제가 아니다 — 소리 꺼짐에서도 낸다');
  }
});

test('출제: 5·6세는 받침 없는 낱말(6세는 두 글자부터), 7·8세는 받침이 든 낱말(8세는 두 글자부터). 연습·진단·옛 기록 2·5·6 단계에는 나오지 않는다', () => {
  const at = (koreanLevel, difficulty, extra = {}) => QuestionBank.pick({ area: 'korean', difficulty, levels: { korean: koreanLevel }, count: 2000, ...extra })
    .filter(question => question.pattern === 'syllable-build');
  const hasFinal = question => question.build.letters.some(parts => parts.length === 3);
  const long = question => question.build.letters.length >= 2;
  const ages = Object.fromEntries(R.AGE_LEVELS.map(row => [row.age, at(row.koreanLevel, row.difficulty)]));
  assert.deepEqual(Object.fromEntries(Object.entries(ages).map(([age, list]) => [age, list.length])), { 5: 26, 6: 21, 7: 92, 8: 73 });
  assert.ok(ages[5].every(question => !hasFinal(question)) && ages[5].some(question => !long(question)));
  assert.ok(ages[6].every(question => !hasFinal(question) && long(question)));
  assert.ok(ages[7].every(hasFinal) && ages[7].some(question => !long(question)));
  assert.ok(ages[8].every(question => hasFinal(question) && long(question)));
  for (const row of R.AGE_LEVELS) {
    assert.equal(at(row.koreanLevel, row.difficulty, { canListen: () => false }).length, ages[row.age].length, '소리 꺼짐에서도 같다');
    assert.equal(at(row.koreanLevel, row.difficulty, { allowTrace: false }).length, 0, '오늘의 연습');
    for (let index = 0; index < 200; index++) {
      const question = QuestionBank.placement({ area: 'korean', plan: { difficulty: row.difficulty, levels: { korean: row.koreanLevel } }, random: () => index / 200 });
      assert.notEqual(question?.pattern, 'syllable-build');
    }
  }
  assert.equal(at(2, 1).length + at(5, 2).length + at(6, 2).length, 0);
});

test('문제 id: 다른 문제는 그대로이고(글자 만들기 앞의 한글 1130개), 옛 글자 만들기 번호는 다시 쓰지 않아 기기에 남아 있어도 지나간다', () => {
  const others = QUESTIONS.filter(question => question.area === 'korean' && !question.build);
  assert.equal(others.length, 1130);
  assert.deepEqual([others[0].id, others.at(-1).id], ['korean-001', 'korean-1130']);
  assert.deepEqual([builds[0].id, builds.at(-1).id], ['korean-1240', `korean-${1239 + builds.length}`]);
  const old = Array.from({ length: 109 }, (_, index) => `korean-${1131 + index}`);
  assert.ok(old.every(id => !QUESTIONS.some(question => question.id === id)));
  const picked = QuestionBank.pick({ area: 'korean', difficulty: 1, levels: { korean: 3 }, count: 2, review: old.slice(0, 20), exclude: old, recentPatterns: ['korean:syllable-build'] });
  assert.equal(picked.length, 2);
  assert.ok(picked.every(question => !question.review));
});

test('낱말과 만드는 중간 글자(첫소리 + 모음)는 모두 화면 글씨체에 있다', () => {
  const covered = new Set(JSON.parse(fs.readFileSync(new URL('css/fonts/adventure-round.json', root), 'utf8')).characters);
  const letters = new Set(builds.flatMap(question => {
    const { letters, keys } = question.build;
    return [...question.prompt, ...keys.consonants, ...keys.vowels, ...letters.flatMap(parts => parts.map((_, index) => R.buildLetter(parts.slice(0, index + 1))))];
  }));
  assert.deepEqual([...letters].filter(char => char !== ' ' && !covered.has(char)), []);
});
