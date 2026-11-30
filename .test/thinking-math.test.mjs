import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 사고력 수학(창의력 안 6가지 유형): 문제 그림(fig: JSON)에서 답을 따로 다시 계산해 정답·보기를 확인한다.
const root = new URL('..', import.meta.url);
const scope = { window: {} };
vm.createContext(scope);
for (const file of ['learn-pictures', 'words', 'questions']) vm.runInContext(fs.readFileSync(new URL(`js/data/${file}.js`, root), 'utf8'), scope);
scope.window.PokemonAssets = { image: id => `pokemon/${id}.png` };
vm.runInContext(fs.readFileSync(new URL('js/learning-art.js', root), 'utf8'), scope);
const { QUESTIONS, QuestionBank, LearningArt } = scope.window;

const KINDS = ['figure', 'pattern', 'odd', 'symmetry', 'blocks', 'pieces'];
const thinking = QUESTIONS.filter(question => question.area === 'creative' && KINDS.includes(question.kind) && /fig:/.test(`${question.visual || ''}${question.options.join()}`));
const spec = token => JSON.parse(token.replace(/^fig:/, ''));
const ofKind = (kind, difficulty) => thinking.filter(question => question.kind === kind && question.difficulty === difficulty);

// 칸 모양 비교(테스트 쪽 따로 구현): 왼쪽 위로 붙여 정렬한 좌표 문자열.
const norm = cells => {
  const minX = Math.min(...cells.map(([x]) => x)), minY = Math.min(...cells.map(([, y]) => y));
  return cells.map(([x, y]) => `${x - minX},${y - minY}`).sort().join(' ');
};
const rotations = cells => {
  const result = [];
  let current = cells.map(([x, y]) => [x, y]);
  for (let step = 0; step < 4; step++) { result.push(norm(current)); current = current.map(([x, y]) => [y, -x]); }
  return result;
};
const mirror = cells => cells.map(([x, y]) => [-x, y]);
const sameByTurning = (a, b) => rotations(a).includes(norm(b));
const sameByTurningOrFlipping = (a, b) => sameByTurning(a, b) || sameByTurning(mirror(a), b);

test('사고력 6가지 유형 × 쉬움·도전·도전+ 각 16문제, 모든 그림이 그려진다', () => {
  for (const kind of KINDS) for (const difficulty of [1, 2, 3]) assert.equal(ofKind(kind, difficulty).length, 16, `${kind} ${difficulty}`);
  for (const question of thinking) {
    for (const value of [...String(question.visual || '').split(', ').filter(item => item.startsWith('fig:')), ...question.options.filter(option => option.startsWith('fig:'))]) {
      assert.ok(LearningArt.tokenPicture(value), `${question.id} ${value}`);
    }
    // 그림 보기는 정답과 같은 그림이 오답에 없어야 한다.
    if (question.options.every(option => option.startsWith('fig:'))) {
      const answerPicture = LearningArt.tokenPicture(question.answer);
      for (const option of question.options) if (option !== question.answer) assert.notEqual(LearningArt.tokenPicture(option), answerPicture, question.id);
      assert.equal(question.silentOptions, true, `${question.id}: 그림 보기는 읽지 않는다`);
    }
  }
  // 그림 줄은 그림 + 빈칸으로 그려진다(글자로 새지 않게).
  const row = thinking.find(question => question.kind === 'pattern');
  assert.match(LearningArt.html(row.visual), /learning-sequence/);
  assert.doesNotMatch(LearningArt.html(row.visual), /fig:/);
});

test('도형 알기: 그림 속 도형을 세면 정답이고, 45도 네모(마름모처럼 보임)는 없다', () => {
  const families = { 세모: ['tri', 'right'], 네모: ['square', 'rect'], 동그라미: ['circle'] };
  const corners = { tri: 3, right: 3, square: 4, rect: 4, pent: 5, hex: 6, circle: 0 };
  const colors = { 빨간: 'red', 파란: 'blue', 노란: 'yellow', 초록: 'green' };
  for (const question of thinking.filter(item => item.kind === 'figure')) {
    const { items } = spec(question.visual);
    assert.equal(new Set(items.map(item => `${item.x},${item.y}`)).size, items.length, `${question.id}: 겹친 도형`);
    for (const item of items) if (item.s === 'square' || item.s === 'rect') assert.equal((item.r || 0) % 90, 0, question.id);
    let expected;
    const cornerMatch = /뾰족한 곳이 (\d)개/.exec(question.prompt);
    const colorMatch = /^(빨간|파란|노란|초록) (세모|네모)/.exec(question.prompt);
    if (cornerMatch) expected = items.filter(item => corners[item.s] === Number(cornerMatch[1])).length;
    else if (colorMatch) expected = items.filter(item => families[colorMatch[2]].includes(item.s) && item.c === colors[colorMatch[1]]).length;
    else expected = items.filter(item => families[/^(세모|네모|동그라미)/.exec(question.prompt)[1]].includes(item.s)).length;
    assert.equal(Number(question.answer), expected, `${question.id} ${question.prompt}`);
    assert.ok(expected >= 1, question.id);
  }
});

test('규칙 찾기: 쉬움은 두 개, 도전은 세 개 되풀이(색과 모양이 함께 바뀜), 도전+는 같은 만큼 늘거나 도는 규칙의 다음 그림이 정답', () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const question of thinking.filter(item => item.kind === 'pattern')) {
    const row = question.visual.split(', ');
    assert.equal(row.at(-1), '?', question.id);
    const items = row.slice(0, -1).map(spec);
    const answer = spec(question.answer);
    if (question.difficulty < 3) {
      const period = question.difficulty === 1 ? 2 : 3;
      items.forEach((item, index) => { if (index >= period) assert.ok(same(item, items[index - period]), `${question.id} 되풀이`); });
      assert.ok(same(answer, items[items.length - period]), question.id);
      assert.equal(new Set(items.slice(0, period).map(item => JSON.stringify(item))).size, period, question.id);
      if (period === 3) {
        // 도전: 색도 모양도 셋 다 달라, 둘을 함께 봐야 한다.
        assert.equal(new Set(items.slice(0, 3).map(item => item.s)).size, 3, question.id);
        assert.equal(new Set(items.slice(0, 3).map(item => item.c)).size, 3, question.id);
      }
      continue;
    }
    if (answer.k === 'dots') {
      const steps = items.slice(1).map((item, index) => item.n - items[index].n);
      assert.equal(new Set(steps).size, 1, question.id);
      assert.equal(answer.n, items.at(-1).n + steps[0], question.id);
      for (const option of question.options.map(spec)) assert.ok(option.n >= 1 && option.n <= 9, question.id);
    } else {
      const turns = items.slice(1).map((item, index) => (item.r - items[index].r + 360) % 360);
      assert.equal(new Set(turns).size, 1, question.id);
      assert.equal(answer.r % 360, (items.at(-1).r + turns[0]) % 360, question.id);
      assert.equal(new Set(question.options.map(option => spec(option).r % 360)).size, 4, `${question.id}: 화살표 방향이 모두 달라야`);
    }
  }
});

test('다른 하나: 셋은 돌리면 같은 모양, 정답 하나만 다르다(도전+는 뒤집어야만 같아지는 모양)', () => {
  for (const question of thinking.filter(item => item.kind === 'odd')) {
    const answer = spec(question.answer);
    const others = question.options.filter(option => option !== question.answer).map(spec);
    if (question.difficulty === 1) {
      assert.equal(new Set(others.map(item => item.s)).size, 1, question.id);
      assert.notEqual(answer.s, others[0].s, question.id);
      assert.equal(new Set([answer, ...others].map(item => item.c)).size, 1, `${question.id}: 색으로 고를 수 없게 한 색`);
      continue;
    }
    const cells = figure => figure.cells.map(([x, y]) => [x, y]);
    for (const other of others) assert.ok(sameByTurning(cells(others[0]), cells(other)), `${question.id}: 셋은 돌리면 같다`);
    assert.equal(new Set(others.map(other => norm(cells(other)))).size, 3, `${question.id}: 셋은 서로 다르게 돌아가 있다`);
    assert.ok(!sameByTurning(cells(others[0]), cells(answer)), `${question.id}: 정답은 돌려서는 같아지지 않는다`);
    if (question.difficulty === 2) assert.ok(!sameByTurningOrFlipping(cells(others[0]), cells(answer)), `${question.id}: 도전은 뒤집어도 다른 조각`);
    else assert.ok(sameByTurning(mirror(cells(others[0])), cells(answer)), `${question.id}: 도전+는 뒤집은 조각`);
    assert.equal(new Set([answer, ...others].map(item => `${item.u}|${item.cells.length}|${item.cells[0][2]}`)).size, 1, `${question.id}: 칸 크기·수·색이 같다`);
  }
});

test('반쪽 맞추기: 정답은 왼쪽 반을 접는 선에 비춘 모양이고, 안 뒤집은 것·위아래 뒤집은 것은 오답이다', () => {
  const key = cells => cells.map(cell => cell.join(',')).sort().join(' ');
  for (const question of thinking.filter(item => item.kind === 'symmetry')) {
    const board = spec(question.visual);
    const half = board.w / 2;
    assert.ok(board.fold && Number.isInteger(half), question.id);
    assert.ok(board.cells.every(([x]) => x < half), `${question.id}: 문제는 왼쪽 반만`);
    assert.ok(board.cells.some(([x]) => x === half - 1), `${question.id}: 접는 선에 닿는다`);
    const mirrored = board.cells.map(([x, y, c]) => [half - 1 - x, y, c]);
    assert.equal(key(spec(question.answer).cells), key(mirrored), question.id);
    const wrong = question.options.filter(option => option !== question.answer).map(option => key(spec(option).cells));
    assert.ok(wrong.includes(key(board.cells)), `${question.id}: 안 뒤집은 반쪽이 오답에`);
    assert.ok(!wrong.includes(key(mirrored)), question.id);
    for (const option of question.options) assert.equal(spec(option).w, half, question.id);
  }
});

test('쌓기나무: 정답은 높이의 합이고, 도전+에서 가려진 쌓기나무는 늘 위에 보이는 쌓기나무가 받친다', () => {
  for (const question of thinking.filter(item => item.kind === 'blocks')) {
    const { h } = spec(question.visual);
    assert.equal(Number(question.answer), h.flat().reduce((sum, value) => sum + value, 0), question.id);
    if (question.difficulty < 3) { assert.equal(h.length, 1, `${question.id}: 한 줄`); continue; }
    assert.equal(h.length, 2, question.id);
    const [back, front] = h;
    back.forEach((height, col) => { if (height) assert.ok(height > (front[col] || 0), `${question.id}: 뒤 줄 ${col}칸 맨 위가 보여야`); });
    assert.ok(back.some((height, col) => height && front[col]), `${question.id}: 가려진 쌓기나무가 하나 이상`);
  }
});

// 두 조각으로 목표 모양을 정확히 덮을 수 있는지: 두 조각 모두 돌리고 뒤집어 놓아 본다.
function tiles(target, first, second) {
  const want = norm(target);
  const shapes = cells => [...rotations(cells), ...rotations(mirror(cells))].map(text => text.split(' ').map(point => point.split(',').map(Number)));
  for (const a of shapes(first)) for (const b of shapes(second)) {
    for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
      const moved = b.map(([x, y]) => [x + dx, y + dy]);
      const all = [...a, ...moved];
      if (new Set(all.map(point => point.join())).size !== all.length) continue;
      if (norm(all) === want) return true;
    }
  }
  return false;
}

test('조각 맞추기: 정답 조각만 빈 곳(또는 목표 모양)에 맞고, 오답은 돌리고 뒤집어도 안 맞는다', () => {
  for (const question of thinking.filter(item => item.kind === 'pieces')) {
    const cells = figure => figure.cells.map(([x, y]) => [x, y]);
    if (question.difficulty < 3) {
      const hole = spec(question.visual).blank;
      const answer = cells(spec(question.answer));
      if (question.difficulty === 1) assert.equal(norm(answer), norm(hole), `${question.id}: 쉬움은 같은 방향`);
      else assert.ok(sameByTurning(hole, answer), question.id);
      for (const option of question.options) if (option !== question.answer) assert.ok(!sameByTurningOrFlipping(hole, cells(spec(option))), `${question.id}: 오답이 맞는다`);
      continue;
    }
    const target = cells(spec(question.visual));
    for (const option of question.options) {
      const { a, b } = spec(option);
      assert.equal(a.cells.length + b.cells.length, target.length, `${question.id}: 칸 수 합은 같게`);
      assert.equal(tiles(target, cells(a), cells(b)), option === question.answer, `${question.id} ${option}`);
    }
  }
});

test('창의력 출제: 절반쯤은 기존 문제, 나머지는 사고력 유형에서 고르게 나온다', () => {
  let state = 5;
  const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const tally = {};
  for (let round = 0; round < 2000; round++) {
    const [question] = QuestionBank.pick({ area: 'creative', difficulty: 1 + round % 3, count: 1, random });
    tally[question.kind || 'base'] = (tally[question.kind || 'base'] || 0) + 1;
  }
  assert.ok(tally.base > 800 && tally.base < 1200, JSON.stringify(tally));
  for (const kind of KINDS) assert.ok(tally[kind] > 100, `${kind}: ${JSON.stringify(tally)}`);
});
