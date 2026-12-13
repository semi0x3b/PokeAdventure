import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 수학 측정·규칙 보강(lat.md/thinking-math-measure-2026-12-13.md): 길이·들이 비교, 빠진 무늬, 블록·자로 재기, 몇 시 몇 분, 시간 뒤.
// 정답은 그림 값(fig JSON·시계 SVG 바늘)과 문제 글에서 여기서 따로 다시 계산한다. 나이는 pick 을 나이 칩 값 그대로 돌려 센다.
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
const Narration = (() => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(new URL('js/narration.js', root), 'utf8'), { window });
  return window.Narration;
})();

const NEW_PATTERNS = { 'length-compare': 24, 'capacity-compare': 16, 'shape-gap': 24, 'length-units': 12, 'length-ruler': 20, 'clock-minutes': 24, 'clock-minutes-pick': 24, 'clock-later': 24 };
const math = QUESTIONS.filter(question => question.area === 'math');
const ofPattern = name => math.filter(question => question.pattern === name);
const spec = token => JSON.parse(token.replace(/^fig:/, ''));
const plain = text => text.replace(/ /g, ' ');

// 시계 SVG 의 두 바늘(50,50 에서 시작하는 선) 각도로 시각을 읽는다. 눈금 선은 가운데에서 시작하지 않는다.
function readClock(token, option = false) {
  const svg = decodeURIComponent(LearningArt.tokenPicture(token, { option }).replace('data:image/svg+xml,', ''));
  const turns = [...svg.matchAll(/<line x1="50" y1="50" x2="([\d.-]+)" y2="([\d.-]+)"/g)]
    .map(([, x, y]) => (Math.atan2(Number(x) - 50, 50 - Number(y)) / (2 * Math.PI) + 1) % 1);
  assert.equal(turns.length, 2, token);
  const minute = Math.round(turns[1] * 60) % 60;
  return { hour: Math.floor(turns[0] * 12 + 0.02) % 12 || 12, minute, ticks: (svg.match(/<line /g) || []).length - 2, svg };
}
const clockText = ({ hour, minute }) => minute ? `${hour}시 ${minute}분` : `${hour}시`;

test('새 패턴 8개와 문항 수, 모든 문제는 보기 4개·정답 하나·그림이 그려지고 문제 글에 답 글자가 없다', () => {
  for (const [pattern, size] of Object.entries(NEW_PATTERNS)) {
    const list = ofPattern(pattern);
    assert.equal(list.length, size, pattern);
    for (const question of list) {
      const label = `${question.id} ${question.prompt}`;
      assert.equal(question.options.length, 4, label);
      assert.equal(new Set(question.options).size, 4, label);
      assert.equal(question.options.filter(option => option === question.answer).length, 1, label);
      // 「1시간」의 「1시」처럼 낱말 일부는 답이 아니다.
      assert.ok(!new RegExp(`(?<!\\d)${question.answer}(?![간\\d])`).test(plain(question.prompt)), `${label}: 문제 글에 답`);
      assert.equal(question.listen, undefined, `${label}: 소리 없이도 푸는 문제`);
      if (question.visual && !question.visual.includes(', ')) assert.ok(LearningArt.tokenPicture(question.visual), label);
      // 그림 보기: 그려진 그림이 서로 다르고 읽지 않는다.
      if (question.options.every(option => LearningArt.tokenPicture(option))) {
        const pictures = LearningArt.optionPictures(question.options);
        assert.equal(new Set(pictures).size, 4, label);
        assert.equal(question.silentOptions, true, label);
      }
    }
  }
});

test('가장 긴·짧은 막대: 칸 수로 다시 재면 정답 하나, 쉬움은 왼쪽 맞춤·2칸 이상, 도전은 끝이 가장 먼(가까운) 미끼가 있다', () => {
  for (const question of ofPattern('length-compare')) {
    const bars = question.options.map(spec);
    const longest = /긴/.test(question.prompt);
    const best = longest ? Math.max(...bars.map(bar => bar.n)) : Math.min(...bars.map(bar => bar.n));
    assert.equal(bars.filter(bar => bar.n === best).length, 1, question.id);
    assert.equal(spec(question.answer).n, best, question.id);
    assert.equal(new Set(bars.map(bar => bar.u)).size, 1, `${question.id}: 보기끼리 칸 크기 같음`);
    for (const bar of bars) assert.ok(bar.s + bar.n <= bar.u, question.id);
    const lengths = bars.map(bar => bar.n).sort((a, b) => a - b);
    if (question.difficulty === 1) {
      assert.ok(bars.every(bar => bar.s === 0), question.id);
      for (let index = 1; index < 4; index++) assert.ok(lengths[index] - lengths[index - 1] >= 2, question.id);
    } else {
      const ends = bars.map(bar => bar.s + bar.n);
      const lureEnd = longest ? Math.max(...ends) : Math.min(...ends);
      assert.ok(bars.some(bar => bar.s + bar.n === lureEnd && bar.n !== best), `${question.id}: 끝 미끼`);
      assert.ok(lengths.some((value, index) => index && value - lengths[index - 1] === 1), `${question.id}: 1칸 차이`);
    }
  }
});

test('물이 가장 많은 컵: 너비 × 물 높이가 가장 큰 컵이 정답, 쉬움은 같은 컵, 도전은 같은 물 높이', () => {
  for (const question of ofPattern('capacity-compare')) {
    const cups = question.options.map(spec);
    const amounts = cups.map(cup => cup.w * cup.f);
    const most = Math.max(...amounts);
    assert.equal(amounts.filter(value => value === most).length, 1, question.id);
    assert.equal(spec(question.answer).w * spec(question.answer).f, most, question.id);
    const same = key => new Set(cups.map(cup => cup[key])).size === 1;
    assert.ok(question.difficulty === 1 ? same('w') : same('f'), question.id);
  }
});

test('빠진 무늬: 되풀이 단위를 줄에서 다시 찾아 빈칸을 채우면 정답이고, 보기 가운데 하나뿐이다', () => {
  for (const question of ofPattern('shape-gap')) {
    const row = question.visual.split(', ');
    const blank = row.indexOf('?');
    assert.ok(blank > 0 && blank < row.length - 1, `${question.id}: 빈칸은 가운데`);
    const period = [1, 2, 3].find(size => row.every((item, index) => item === '?' || row.every((other, at) => other === '?' || at % size !== index % size || other === item)));
    assert.ok(period > 1, question.id);
    const expected = row.find((item, index) => item !== '?' && index % period === blank % period);
    assert.equal(question.answer, expected, question.id);
    assert.equal(question.options.filter(option => option === expected).length, 1, question.id);
    for (const option of question.options) assert.ok(LearningArt.shapePicture(option), option);
    assert.match(LearningArt.html(question.visual), /learning-sequence/);
  }
});

test('블록 몇 개만큼·자로 재기: 그린 연필·막대 길이가 정답이고, 자의 끝 눈금은 0부터 재지 않으면 미끼다', () => {
  for (const question of ofPattern('length-units')) {
    const { n, u } = spec(question.visual);
    assert.equal(question.answer, `${n}개`, question.id);
    assert.ok(n < u, question.id);
    assert.match(LearningArt.html(question.visual), /learning-wide/);
  }
  for (const question of ofPattern('length-ruler')) {
    const { s, n } = spec(question.visual);
    assert.equal(question.answer, `${n}cm`, question.id);
    assert.ok(s + n <= 10, question.id);
    if (s) assert.ok(question.options.includes(`${s + n}cm`), `${question.id}: 끝 눈금 미끼`);
    assert.match(LearningArt.html(question.visual), /learning-wide/);
    // 읽기: 「cm」은 「센티미터」로(영어 조각으로 갈리지 않게).
    const spoken = Narration.textFor(question);
    assert.ok(!/cm/.test(spoken) && spoken.includes('몇 센티미터일까요?') && spoken.includes(`${n}센티미터`), spoken);
  }
});

test('몇 시 몇 분: 바늘이 가리키는 시각이 정답, 5분 단위이고 0·30분은 없다. 문제 그림은 1분 눈금까지, 보기 시계는 5분 눈금만', () => {
  for (const question of ofPattern('clock-minutes')) {
    const time = readClock(question.visual);
    assert.equal(clockText(time), question.answer, question.id);
    assert.ok(time.minute % 5 === 0 && time.minute % 30 !== 0, question.id);
    assert.equal(time.ticks, 60, question.id);
  }
  for (const question of ofPattern('clock-minutes-pick')) {
    const readings = question.options.map(option => readClock(option, true));
    assert.equal(new Set(readings.map(clockText)).size, 4, question.id);
    assert.equal(clockText(readClock(question.answer, true)), plain(question.prompt).split('을 가리키는')[0], question.id);
    for (const time of readings) {
      assert.ok(time.minute % 30 !== 0, `${question.id}: 0·30분 시계는 얼굴이 달라 보기에 섞지 않는다`);
      assert.equal(time.ticks, 12, question.id);
      assert.match(time.svg, /font-weight="900"/);
    }
  }
});

test('시간 뒤: 그림 시각에 문제 글의 시간을 더하면 정답이고, 시작 시각은 글에 없이 그림으로만 보인다', () => {
  for (const question of ofPattern('clock-later')) {
    const start = readClock(question.visual);
    const minutes = /1시간 뒤/.test(question.prompt) ? 60 : 30;
    const total = (start.hour % 12) * 60 + start.minute + minutes;
    assert.equal(question.answer, clockText({ hour: Math.floor(total / 60) % 12 || 12, minute: total % 60 }), question.id);
    // 「3시에서 30분 뒤는 몇 시 몇 분?」처럼 시작 시각을 글에 쓰면 답 「3시 30분」을 글의 두 말로 이어 붙인다(2026-12-14).
    assert.ok(plain(question.prompt).startsWith('시계에서'), question.id);
    assert.ok(!/\d\s*시(?!간)/.test(plain(question.prompt)), `${question.id}: 문제 글에 시각`);
    // 읽어 주는 말은 문제 뒤에 보기(시각)를 읽는다. 문제 부분만 본다.
    const asked = Narration.textFor(question).split('보기를 들어')[0];
    assert.ok(asked.startsWith('시계에서') && !/\d\s*시(?!간)/.test(asked), `${question.id}: 읽어 주는 문제에 시각 ${asked}`);
  }
});

// 나이 칩(GameRules.AGE_LEVELS) 그대로 pick 을 돌려 실제로 나온 문제(소리 꺼짐).
function servedAt(age) {
  const row = R.AGE_LEVELS.find(item => item.age === age);
  const levels = { math: row.mathMax, korean: row.koreanLevel, english: row.englishLevel };
  let seed = 3 + age;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const served = new Map();
  let recentPatterns = [], exclude = [];
  for (let battle = 0; battle < 2500; battle++) {
    // 소리 꺼짐(canListen 거짓)으로 센다: 새 문제는 듣기 문제가 아니라 소리를 꺼도 나와야 한다.
    const picked = QuestionBank.pick({ area: 'math', difficulty: row.difficulty, levels, count: 4, recentPatterns, exclude, random, canListen: () => false });
    for (const question of picked) served.set(question.id, question);
    recentPatterns = [...recentPatterns, ...picked.map(QuestionBank.patternKey)].slice(-200);
    exclude = [...exclude, ...picked.map(question => question.id)].slice(-300);
  }
  return [...served.values()];
}

test('나이(2026-12-13 세미 님): 시계 몇 시·30분·1시간 뒤·블록·0부터 자는 6세부터, 몇 시 몇 분·30분 뒤·중간부터 자는 7세부터, 세 수 계산은 8세부터', () => {
  const patternsAt = {};
  for (const age of [5, 6, 7, 8]) {
    const served = servedAt(age);
    patternsAt[age] = new Set(served.map(question => question.pattern));
    const ruler = served.filter(question => question.pattern === 'length-ruler');
    const later = served.filter(question => question.pattern === 'clock-later');
    // 소리 꺼짐으로 실제 나온 시간 뒤 문제도 시작 시각은 그림으로만 보인다(글·읽는 문장에 「몇 시」 없음).
    assert.ok(later.every(question => !/\d\s*시(?!간)/.test(plain(question.prompt)) && !/\d\s*시(?!간)/.test(question.spoken || '')), `${age}세 시간 뒤: 글에 시각`);
    if (age === 6) {
      assert.ok(ruler.length && ruler.every(question => spec(question.visual).s === 0), '6세 자는 0부터만');
      assert.ok(later.length && later.every(question => /1시간 뒤/.test(question.prompt)), '6세는 1시간 뒤만');
      // 6세에게 나오는 시계는 지금 시계 그림(분 눈금 없는 clock:, 몇 시 몇 분 시계 clockm: 은 없음)이다.
      for (const question of served.filter(item => item.kind === 'clock')) {
        for (const value of [question.visual, ...question.options]) if (value && /^clock/.test(value)) assert.match(value, /^clock:\d+:\d\d$/, question.id);
      }
    }
    if (age >= 7) {
      assert.ok(ruler.some(question => spec(question.visual).s > 0), `${age}세 중간부터 자`);
      assert.ok(later.some(question => /30분 뒤/.test(question.prompt)), `${age}세 30분 뒤`);
    }
  }
  const has = (age, names) => names.every(name => patternsAt[age].has(name));
  const lacks = (age, names) => names.every(name => !patternsAt[age].has(name));
  const fiveUp = ['length-compare', 'capacity-compare', 'shape-gap'];
  const sixUp = ['clock-hour', 'clock-hour-pick', 'clock-half', 'clock-half-pick', 'clock-later', 'length-units', 'length-ruler'];
  const sevenUp = ['clock-minutes', 'clock-minutes-pick'];
  const threeNumbers = ['three-add', 'three-subtract', 'three-mixed'];
  assert.ok(has(5, fiveUp) && lacks(5, [...sixUp, ...sevenUp, ...threeNumbers]));
  assert.ok(has(6, [...fiveUp, ...sixUp]) && lacks(6, [...sevenUp, ...threeNumbers]));
  assert.ok(has(7, [...fiveUp, ...sixUp, ...sevenUp]) && lacks(7, threeNumbers));
  assert.ok(has(8, [...fiveUp, ...sixUp, ...sevenUp, ...threeNumbers]));
});

test('시작 진단: 6세에 새로 나오는 문제에 시계·블록·자가, 8세에 세 수 계산이 들어간다', () => {
  const learning = age => {
    const row = R.AGE_LEVELS.find(item => item.age === age);
    return { difficulty: row.difficulty, levels: { math: row.mathMax } };
  };
  const newAt = age => {
    const patterns = new Set();
    let seed = age;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let draw = 0; draw < 1500; draw++) patterns.add(QuestionBank.placement({ area: 'math', plan: learning(age), below: learning(age - 1), random }).pattern);
    return patterns;
  };
  const six = newAt(6), eight = newAt(8);
  for (const name of ['clock-hour', 'clock-later', 'length-units', 'length-ruler']) assert.ok(six.has(name), name);
  for (const name of ['three-add', 'three-subtract', 'three-mixed']) assert.ok(eight.has(name), name);
  assert.ok(!six.has('length-compare'), '5세부터 나오는 문제는 6세 진단에 없다');
});
