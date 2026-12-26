import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// 몸 놀이(1.21.0, lat.md/move-play-2026-12-26.md)
const context = vm.createContext({ window: {}, console });
vm.runInContext(fs.readFileSync('js/move-play.js', 'utf8'), context);
const M = context.window.MovePlay;
const plain = value => JSON.parse(JSON.stringify(value));
const still = players => ({ energy: Array(players).fill(0), touch: () => false });
const wild = players => ({ energy: Array(players).fill(1), touch: () => true });
function run(kind, players, motion, random = Math.random) {
  const round = M.newRound(kind, players, random), events = [];
  for (let i = 0; i < 5000 && round.left; i++) events.push(...M.advance(round, 16, typeof motion === 'function' ? motion(round) : motion));
  return { round, events };
}

test('몸 놀이: 달라진 칸만 세고, 밝기가 통째로 변하거나 기기가 흔들리면 세지 않는다', () => {
  const cells = colors => Uint8Array.from(colors.flat()), wall = Array.from({ length: 100 }, (_, i) => [200 - i % 5, 184, 160]), base = cells(wall), sum = mask => mask.reduce((a, b) => a + b);
  assert.equal(sum(M.changes(null, base)), 0);
  assert.equal(sum(M.changes(base, base.map(v => v + 40))), 0, '노출이 밝아진 것');
  // 베이지 벽 앞으로 살색 팔이 지나간다: 밝기는 거의 같고 색만 다르다.
  const arm = cells(wall.map((color, i) => i < 10 ? [236, 193, 156] : color));
  assert.equal(sum(M.changes(base, arm)), 10);
  assert.equal(sum(M.changes(base, cells(wall.map((_, i) => i % 2 ? [0, 0, 0] : [250, 250, 250])))), 0, '화면 전체가 바뀜');
  assert.equal(M.share(M.changes(base, arm), 10, 10, [0, 0, 1, .1]), 1);
  assert.equal(M.share(M.changes(base, arm), 10, 10, [0, .5, 1, 1]), 0);
});

test('몸 놀이: 화면을 채우고 넘치는 쪽을 똑같이 잘라 읽는다', () => {
  assert.deepEqual(plain(M.crop(640, 480, 320, 480)), [160, 0, 320, 480]);
  assert.deepEqual(plain(M.crop(640, 480, 1280, 480)), [0, 120, 640, 240]);
});

test('몸 놀이: 가만히 있으면 어떤 놀이에서도 점수가 없고 시간에 맞춰 끝난다', () => {
  for (const kind of ['berry', 'flap', 'freeze']) for (const players of [1, 2]) {
    const { round, events } = run(kind, players, still(players));
    assert.deepEqual(plain(round.scores), Array(players).fill(0), kind); assert.equal(events.at(-1).type, 'end'); assert.equal(events.filter(e => e.type === 'caught').length, 0);
  }
});

test('나무열매 잡기: 둘에게 같은 자리로 떨어지고, 건드리면 한 번만 센다', () => {
  const { round, events } = run('berry', 2, wild(2));
  assert.equal(round.scores[0], round.scores[1]); assert.ok(round.scores[0] >= 30 && round.scores[0] <= 40, String(round.scores[0]));
  assert.equal(new Set(events.filter(e => e.berry).map(e => e.berry.id)).size, round.scores[0] * 2);
  const one = run('berry', 2, { energy: [0, 0], touch: berry => berry.player === 1 }).round;
  assert.equal(one.scores[0], 0); assert.equal(M.verdict(one, ['피카츄', '이브이']), '이브이 이겼다!');
});

test('파닥파닥 날기: 세게 흔들수록 별에 자주 닿는다', () => {
  const hard = run('flap', 1, { energy: [1], touch: () => false }).round.scores[0], soft = run('flap', 1, { energy: [.4], touch: () => false }).round.scores[0];
  assert.ok(hard > soft && soft >= 3, `${hard} ${soft}`);
});

test('얼음 땡: 깬 뒤에도 움직이면 한 번 들켜 물러나고, 멈추면 들키지 않고 도착한다', () => {
  const good = run('freeze', 1, round => ({ energy: [round.mode === 'look' ? 0 : 1], touch: () => false }), () => .5);
  assert.equal(good.round.scores[0], 1); assert.equal(good.events.filter(e => e.type === 'caught').length, 0); assert.equal(M.verdict(good.round, ['피카츄']), '안 들키고 도착!');
  const bad = run('freeze', 1, wild(1), () => .5), looks = bad.events.filter(e => e.type === 'look').length;
  assert.equal(bad.events.filter(e => e.type === 'caught').length, looks); assert.ok(looks > 0);
  // 팔을 흔들며 방향이 바뀔 때마다 잠깐 멈춰도 계속 움직인 것이다.
  let at = 0; const wave = run('freeze', 1, () => ({ energy: [(at += 16) % 280 < 180 ? .8 : .1], touch: () => false }), () => .5);
  assert.ok(wave.events.some(e => e.type === 'caught'));
  // 「얼음!」 소리를 듣고 멈출 틈: 깬 뒤 800ms 까지 움직인 것은 봐준다.
  const late = run('freeze', 1, round => ({ energy: [round.mode === 'look' && M.FREEZE.look - round.modeLeft > 700 ? 0 : 1], touch: () => false }), () => .5);
  assert.equal(late.events.filter(e => e.type === 'caught').length, 0);
});

test('몸 놀이: 카메라 칸을 담거나 저장하거나 보내는 코드가 없고 개인정보 안내에 적혀 있다', () => {
  const code = ['js/mirror-camera.js', 'js/move-play.js'].map(file => fs.readFileSync(file, 'utf8')).join('\n').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /MediaRecorder|ImageCapture|fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|indexedDB|toDataURL|toBlob|audio: true/);
  assert.equal(fs.readFileSync('js/move-play.js', 'utf8').includes('getUserMedia'), false, '카메라는 js/mirror-camera.js 만 연다');
  assert.match(fs.readFileSync('privacy.html', 'utf8'), /몸 놀이.*움직임/);
});
