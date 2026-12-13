import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { validateQuestions } from '../tools/validate-questions.mjs';

const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
vm.runInContext(fs.readFileSync(new URL('js/core.js', root), 'utf8'), scope);
scope.window.PokemonAssets = { image: id => `pokemon/${id}.png` };
vm.runInContext(fs.readFileSync(new URL('js/learning-art.js', root), 'utf8'), scope);
const { QUESTIONS, QuestionBank, GameRules, LearningArt, LEARN_PICTURES, WORDBOOK_WORDS } = scope.window;

// 늘 같은 결과가 나오는 난수(시뮬레이션 기준치가 흔들리지 않게).
function seeded(seed) {
  let value = seed;
  return () => (value = (value * 1103515245 + 12345) % 2147483648) / 2147483648;
}

test('문제 데이터 검사(보기 4개·중복 없음·정답 1개·난이도 범위)를 통과한다', () => {
  const { errors } = validateQuestions(QUESTIONS);
  assert.deepEqual(errors, []);
});

test('셈 빈칸 문제의 정답은 문제 식을 채운다', () => {
  // 1.5.0 의 10까지 빈칸(맨 앞 수 + □). 1.7.0 에 넓힌 빈칸은 .test/math-patterns.test.mjs 가 본다.
  const blanks = QUESTIONS.filter(question => question.area === 'math' && /^\d+ [+−] □ = \d+$/.test(question.prompt) && question.level <= 10);
  assert.equal(blanks.length, 90);
  for (const question of blanks) {
    const [left, sign, , , total] = question.prompt.split(' ');
    const answer = Number(question.answer);
    if (sign === '+') assert.equal(Number(left) + answer, Number(total), question.prompt);
    else assert.equal(Number(left) - answer, Number(total), question.prompt);
    assert.ok(question.level === 5 || question.level === 10, question.prompt);
  }
});

test('알파벳 빈칸 문제의 정답은 줄의 차례와 맞고 보기에 줄 안 글자가 없다', () => {
  const gaps = QUESTIONS.filter(question => question.area === 'english' && question.pattern === 'alphabet-gap');
  assert.equal(gaps.length, 38);
  for (const question of gaps) {
    const row = question.prompt.split(' 빈칸')[0].split(', ');
    const blank = row.indexOf('□');
    const neighbor = blank > 0 ? row[blank - 1] : row[blank + 1];
    const expected = String.fromCharCode(neighbor.charCodeAt(0) + (blank > 0 ? 1 : -1));
    assert.equal(question.answer, expected, question.prompt);
    for (const option of question.options) if (option !== question.answer) assert.ok(!row.includes(option), question.prompt);
  }
});

// 시계 그림(SVG)에서 바늘 끝 좌표로 각도를 읽어 정답 시각과 맞춰 본다.
function readClock(source) {
  const svg = decodeURIComponent(source.replace('data:image/svg+xml,', ''));
  const hands = [...svg.matchAll(/<line x1="50" y1="50" x2="([\d.-]+)" y2="([\d.-]+)"/g)].map(([, x, y]) => {
    const turn = (Math.atan2(Number(x) - 50, 50 - Number(y)) / (2 * Math.PI) + 1) % 1;
    return turn;
  });
  assert.equal(hands.length, 2);
  const [hourTurn, minuteTurn] = hands;
  const minute = Math.round(minuteTurn * 60) % 60;
  const hour = Math.floor(hourTurn * 12 + 0.02) % 12 || 12;
  return { hour, minute };
}
const clockText = ({ hour, minute }) => minute ? `${hour}시 ${minute}분` : `${hour}시`;

test('시계 문제: 그린 바늘이 정답 시각을 가리키고, 보기 시계는 모두 다른 시각이다', () => {
  // 「1시간·30분 뒤」(clock-later)는 그림이 지금 시각이라 .test/thinking-math-measure.test.mjs 가 따로 본다.
  const clocks = QUESTIONS.filter(question => question.kind === 'clock' && question.pattern !== 'clock-later');
  assert.equal(clocks.length, 96);
  for (const question of clocks) {
    // 몇 시·30분은 6세부터(minLevel 20, 2026-12-13 세미 님 「시계는 6세부터」), 몇 시 몇 분은 7세부터(도전).
    assert.equal(question.difficulty, 2, question.id);
    assert.equal(question.minLevel, /^clock-(hour|half)/.test(question.pattern) ? 20 : undefined, question.id);
    if (question.visual) {
      assert.equal(clockText(readClock(LearningArt.tokenPicture(question.visual))), question.answer, question.visual);
      continue;
    }
    const target = question.prompt.replace(/\u00a0/g, ' ').split('를 가리키는')[0].split('을 가리키는')[0];
    const readings = question.options.map(option => clockText(readClock(LearningArt.tokenPicture(option))));
    assert.equal(new Set(readings).size, 4, question.prompt);
    assert.equal(clockText(readClock(LearningArt.tokenPicture(question.answer))), target, question.prompt);
  }
});

test('크기·무게 비교: 정답이 보기 중 실제로 가장 크거나 작은 무리이고 모든 보기에 그림이 있다', () => {
  const tiers = [['개미', '무당벌레', '벌', '씨앗', '동전'], ['사과', '컵', '병아리', '달팽이', '연필'], ['고양이', '강아지', '토끼', '의자', '가방'],
    ['소', '말', '냉장고', '자동차', '침대'], ['코끼리', '기린', '고래', '비행기', '기차']];
  const tierOf = word => tiers.findIndex(tier => tier.includes(word));
  const measures = QUESTIONS.filter(question => question.kind === 'measure');
  assert.equal(measures.length, 60);
  for (const question of measures) {
    const biggest = /큰|무거운/.test(question.prompt);
    const answerTier = tierOf(question.answer);
    for (const option of question.options) {
      assert.ok(LEARN_PICTURES[option], option);
      if (option === question.answer) continue;
      assert.ok(biggest ? tierOf(option) < answerTier : tierOf(option) > answerTier, `${question.prompt} ${question.options}`);
    }
    // 쉬움은 무리 둘 이상 떨어진 보기가 있고, 도전은 바로 옆 무리 보기가 있다.
    const gaps = question.options.filter(option => option !== question.answer).map(option => Math.abs(tierOf(option) - answerTier));
    if (question.difficulty === 2) assert.ok(gaps.includes(1), question.options.join());
  }
});

test('위치·돈 문제: 그림이 다 있어야 켜지고(ART_READY), 꺼져 있으면 배틀에 나오지 않는다', () => {
  const files = { position: new Set(), money: new Set() };
  for (const question of QUESTIONS.filter(question => question.art)) {
    // 영어 문장 듣기(1.6.0)는 위치 그림이 보기에 있다.
    const sources = [LearningArt.tokenPicture(question.visual), ...String(question.visual).split(', ').map(item => LearningArt.picture(item)), ...question.options.map(option => LearningArt.tokenPicture(option))].filter(Boolean);
    assert.ok(sources.length, question.visual);
    sources.forEach(source => files[question.art].add(source));
  }
  assert.equal(files.position.size, 36);
  assert.equal(files.money.size, 5);
  for (const [art, sources] of Object.entries(files)) {
    const present = [...sources].every(source => fs.existsSync(new URL(source, root)));
    assert.equal(QuestionBank.artReady[art], present, `${art}: 그림 파일이 ${present ? '다 있으니 켜야' : '없으니 꺼야'} 한다`);
  }
  const random = seeded(7);
  for (let round = 0; round < 300; round++) {
    for (const picked of QuestionBank.pick({ area: 'math', difficulty: 1 + round % 2, levels: { math: 10 }, count: 4, random })) {
      if (picked.art) assert.ok(QuestionBank.artReady[picked.art], picked.id);
    }
  }
});

test('패턴을 다 냈으면 가장 오래전에 낸 패턴에서, 그 안의 문제를 다 봤으면 가장 오래전에 본 문제를 낸다', () => {
  // 한글 1단계(5세)는 모음 단계도 섞는다(1.10.0 KOREAN_LEVEL_MIX).
  const pool = QUESTIONS.filter(question => question.area === 'korean' && [1, 2].includes(question.level));
  const order = [...pool].reverse().map(question => question.id);
  const recentPatterns = [...new Set([...pool].reverse().map(QuestionBank.patternKey))];
  const [picked] = QuestionBank.pick({ area: 'korean', levels: { korean: 1 }, count: 1, exclude: order, recentPatterns, random: seeded(3) });
  assert.equal(QuestionBank.patternKey(picked), recentPatterns[0]);
  assert.equal(picked.id, order[0]);
});

for (const [age, patternCount] of [[5, 5], [6, 4]]) {
  test(`${age}세 영어 7문제는 문제 틀 ${patternCount}개를 한 바퀴씩 돌고 문항을 재사용하지 않는다`, () => {
    const plan = GameRules.learning(GameRules.ageSettings(age));
    const bank = QUESTIONS.filter(question => question.area === 'english' && question.level === plan.levels.english);
    const keys = Array.from(new Set(bank.map(QuestionBank.patternKey)));
    assert.equal(keys.length, patternCount);
    const review = bank.find(question => QuestionBank.patternKey(question) === keys[0]);
    for (const history of [[], keys.slice(0, -1), keys]) {
      for (const due of [[], [review.id]]) {
        const picked = QuestionBank.pick({ area: 'english', ...plan, count: 7, recentPatterns: history, review: due, random: () => 0 });
        const patterns = picked.map(QuestionBank.patternKey);
        assert.equal(new Set(picked.map(question => question.id)).size, 7);
        assert.equal(new Set(patterns.slice(0, patternCount)).size, patternCount);
        assert.equal(new Set(patterns.slice(patternCount)).size, 7 - patternCount);
        assert.notEqual(patterns[patternCount - 1], patterns[patternCount]);
        if (due.length) assert.ok(picked[0].id === review.id && picked[0].review);
        else if (history.length) assert.notEqual(patterns[0], history.at(-1));
      }
    }
  });
}

test('나이·과목 60개 표본에서 7문항을 고르고, 틀이 충분하면 모두 다른 틀을 낸다', () => {
  for (const { age } of GameRules.AGE_LEVELS) {
    const plan = GameRules.learning(GameRules.ageSettings(age));
    for (const area of ['mixed', ...QuestionBank.areas]) {
      for (const seed of [7, 11, 21]) {
        const picked = QuestionBank.pick({ area, ...plan, count: 7, random: seeded(seed) });
        assert.equal(new Set(picked.map(question => question.id)).size, 7, `${age}세 ${area}`);
        if (area === 'english' && age < 7) continue;
        assert.equal(new Set(picked.map(QuestionBank.patternKey)).size, 7, `${age}세 ${area}`);
      }
    }
  }
});

test('최근 문제를 기억하면 기본 설정 일주일(하루 배틀 10번) 동안 본 문제가 다시 나오지 않는다', () => {
  const random = seeded(11);
  let recent = [], served = 0, again = 0;
  const seen = new Set();
  for (let battle = 0; battle < 70; battle++) {
    const picked = QuestionBank.pick({ area: 'mixed', difficulty: 1, levels: { math: 10, korean: 1, english: 1 }, count: battle % 5 ? 2 : 4, exclude: recent, random });
    recent = [...recent.filter(id => !picked.some(question => question.id === id)), ...picked.map(question => question.id)].slice(-300);
    for (const question of picked) { served++; if (seen.has(question.id)) again++; seen.add(question.id); }
  }
  assert.ok(again / served < 0.05, `다시 나온 비율 ${again}/${served}`);
});

test('낱말 쓰기 낱말은 한글 48·영어 36개이고 모두 그림이 있다', () => {
  const korean = WORDBOOK_WORDS.filter(entry => entry.language === 'ko' && [...entry.word].length <= 2);
  const english = WORDBOOK_WORDS.filter(entry => entry.language === 'en' && entry.word.length <= 4);
  assert.equal(korean.length, 48);
  assert.equal(english.length, 36);
  for (const entry of WORDBOOK_WORDS) assert.ok(LEARN_PICTURES[entry.language === 'ko' ? entry.word : entry.translation], entry.id);
});

test('위치 문제: 짝 말(위↔아래 등)은 늘 보기에 있고, 그림에서 함께 맞다고 볼 말은 빠진다', () => {
  const pairs = { 위: '아래', 아래: '위', 안: '밖', 밖: '안', 앞: '뒤', 뒤: '앞' };
  // 의자 뒤는 머리만 등받이 위로(위), 나무 뒤는 옆으로(밖), 의자·나무 앞은 다리 옆 바닥(아래·밖), 탁자·침대 아래는 다리 사이(앞·밖), 상자·바구니 안은 머리가 테두리 위로(위).
  const confusing = { 뒤: ['위', '밖'], 앞: ['아래', '밖'], 아래: ['앞', '밖'], 안: ['위'] };
  const positions = QUESTIONS.filter(question => question.kind === 'position');
  assert.equal(positions.length, 36);
  for (const question of positions) {
    assert.ok(question.options.includes(pairs[question.answer]), question.prompt);
    for (const word of confusing[question.answer] || []) assert.ok(!question.options.includes(word), `${question.visual}: ${word}`);
  }
});

test('위치·돈 문제: 문제가 가리키는 그림 파일의 내용과 정답이 짝이 맞다(모든 조합)', () => {
  // 그림 파일 이름(docs/art/quiz-position-money/position-contact-sheet-v2.png 의 칸 이름) → 그림 내용. 문제 코드와 따로 적어 서로 대조한다.
  const placeWord = { on: '위', under: '아래', in: '안', out: '밖', front: '앞', behind: '뒤' };
  const thingWord = { table: '탁자', bed: '침대', box: '상자', basket: '바구니', chair: '의자', tree: '나무' };
  const moverWord = { cat: '고양이', dog: '강아지', ball: '공', teddy: '곰 인형' };
  const positions = QUESTIONS.filter(question => question.kind === 'position');
  const keys = new Set();
  for (const question of positions) {
    const file = LearningArt.tokenPicture(question.visual);
    const [, thing, place, mover] = /^img\/art\/position\/([a-z]+)-([a-z]+)-([a-z]+)\.webp$/.exec(file) || [];
    assert.ok(fs.existsSync(new URL(file, root)), file);
    assert.equal(question.answer, placeWord[place], file);
    assert.ok(question.prompt.startsWith(moverWord[mover]) && question.prompt.includes(thingWord[thing]), `${file}: ${question.prompt}`);
    keys.add(`${thing}-${place}-${mover}`);
  }
  assert.equal(keys.size, 36);

  const coinValue = { 'img/art/money/coin-10.webp': 10, 'img/art/money/coin-50.webp': 50, 'img/art/money/coin-100.webp': 100, 'img/art/money/coin-500.webp': 500, 'img/art/money/bill-1000.webp': 1000 };
  const money = QUESTIONS.filter(question => question.kind === 'money');
  assert.ok(money.length > 0);
  for (const question of money) {
    const values = question.visual.split(', ').map(item => {
      const file = LearningArt.picture(item);
      assert.ok(file in coinValue && fs.existsSync(new URL(file, root)), `${question.visual}: ${item}`);
      return coinValue[file];
    });
    if (question.pattern === 'money-total') assert.equal(question.answer, `${values.reduce((sum, value) => sum + value, 0)}원`, question.visual);
    else assert.equal(question.answer, `${values[0] / values[1]}개`, question.visual);
  }
});
