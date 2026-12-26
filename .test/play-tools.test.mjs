import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

// 주사위 굴리기·포켓몬과 양치하기(1.20.0, lat.md/dice-and-brush-2026-12-26.md)
const context = { window: { crypto: webcrypto } };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/dice.js', 'js/brush.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const { DiceRoll: D, BrushTime: B } = context.window;
const POKEMON = vm.runInContext('typeof POKEMON === "undefined" ? window.POKEMON : POKEMON', context);
const plain = value => JSON.parse(JSON.stringify(value));

test('주사위: 0~251 은 여섯 면에 똑같이 나뉘고 252 이상은 다시 뽑는다', () => {
  const counts = Array(7).fill(0);
  for (let value = 0; value < 252; value++) counts[D.fairFace(() => value)]++;
  assert.deepEqual(counts, [0, 42, 42, 42, 42, 42, 42]);
  const bytes = [255, 252, 3];
  assert.equal(D.fairFace(() => bytes.shift()), 4);
});

test('주사위: 개수는 1~8개만 받고, 굴린 합은 나온 눈의 합이다', () => {
  const game = D.newGame();
  for (const wrong of [0, 9, 1.5, NaN]) assert.equal(D.setCount(game, wrong), false);
  for (let count = 1; count <= 8; count++) {
    assert.equal(D.setCount(game, count), true);
    const { total, player, next } = D.roll(game);
    assert.equal(game.faces.length, count);
    assert.ok(game.faces.every(face => face >= 1 && face <= 6));
    assert.equal(total, game.faces.reduce((a, b) => a + b, 0));
    assert.equal(player, null, '고른 친구가 없어도 굴릴 수 있다'); assert.equal(next, null);
  }
});

test('주사위: 여섯 명까지 고르고 고른 차례대로 돈다', () => {
  const game = D.newGame(), ids = [25, 133, 7, 4, 1, 39];
  ids.forEach((id, slot) => assert.equal(D.setPlayer(game, slot, id), true));
  assert.equal(D.setPlayer(game, 6, 10), false, '일곱째는 없다');
  assert.equal(D.setPlayer(game, 0, 133), false, '같은 친구는 한 번만');
  const order = Array.from({ length: 7 }, () => D.roll(game).player);
  assert.deepEqual(order, [...ids, 25]);
  assert.equal(game.players.filter(player => player.score !== null).length, 1, '새 바퀴가 시작되면 지난 수를 지운다');
});

test('주사위: 친구를 빼도 지금 차례가 어긋나지 않는다', () => {
  const game = D.newGame();
  [25, 7, 4].forEach((id, slot) => D.setPlayer(game, slot, id));
  D.roll(game); // 7 차례
  D.removePlayer(game, 0);
  assert.equal(game.players[game.turn].id, 7, '앞 친구가 빠져도 그대로');
  D.removePlayer(game, 0);
  assert.equal(game.players[game.turn].id, 4, '차례인 친구가 빠지면 다음 친구');
  D.removePlayer(game, 0);
  assert.equal(game.turn, 0); assert.equal(D.removePlayer(game, 0), false);
});

test('주사위: 잡은 친구와 늘 고를 수 있는 여섯 마리만, 이미 고른 친구는 빼고 보인다', () => {
  const game = D.newGame();
  assert.deepEqual(plain(D.choices(POKEMON, [], game, 0)).map(p => p.id), [1, 4, 7, 25, 39, 133]);
  D.setPlayer(game, 0, 25);
  const shown = plain(D.choices(POKEMON, [25, 10], game, 1)).map(p => p.id);
  assert.ok(shown.includes(10) && !shown.includes(25) && !shown.includes(150));
  assert.ok(plain(D.choices(POKEMON, [25], game, 0)).some(p => p.id === 25), '바꿀 때는 지금 친구도 보인다');
});

test('주사위: 여덟 개까지 칸 안에 겹치지 않고 들어간다', () => {
  for (const [width, height] of [[354, 270], [310, 150], [650, 530], [740, 560]]) for (let count = 1; count <= 8; count++) {
    const { columns, size } = D.fit(count, width, height);
    assert.ok(size >= 44, `${width}×${height} ${count}개 ${size}`);
    assert.ok(columns * (size + 14) + 14 <= width && Math.ceil(count / columns) * (size + 14) + 14 <= height);
  }
});

test('양치: 일곱 곳을 차례로 닦고 세균 스무 마리가 시간에 맞춰 하나씩 사라진다', () => {
  assert.deepEqual([...B.FRIENDS].map(id => POKEMON.find(p => p.id === id).name), ['피카츄', '꼬부기', '파이리', '이상해씨', '이브이']);
  assert.deepEqual([...B.ZONES].map(zone => zone.name), ['윗니 바깥쪽', '아랫니 바깥쪽', '윗니 안쪽', '아랫니 안쪽', '윗니 씹는 면', '아랫니 씹는 면', '혀']);
  for (const minutes of B.MINUTES) {
    const run = B.newRun(minutes), said = [B.zoneLine(0)], spent = Array(7).fill(0);
    let time = 0, gone = 0, finished = false;
    while (!finished) {
      spent[run.zone] += 100; time += 100;
      const result = B.step(run, 100);
      assert.ok(result.gone <= 1); gone += result.gone; finished = result.finished;
      if (result.line) said.push(result.line);
    }
    assert.equal(time, minutes * 60000); assert.equal(gone, B.GERMS); assert.equal(B.GERMS, 20);
    spent.forEach((ms, index) => assert.ok(Math.abs(ms - minutes * 3000 * B.ZONES[index].germs) <= 200, `${index} ${ms}`));
    B.ZONES.forEach((_, index) => assert.equal(said.filter(line => line === B.zoneLine(index)).length, 1, B.zoneLine(index)));
    assert.equal(said.filter(line => line === B.HALF).length, 1);
    assert.equal(said.filter(line => line === B.LAST).length, 1);
  }
});

test('양치: 앱이 오래 멈춰 여러 마리를 건너뛰어도 끝에서 딱 스무 마리다', () => {
  const run = B.newRun(1);
  const first = B.step(run, 20000);
  assert.equal(first.gone, 6); assert.equal(first.moved, true); assert.equal(run.zone, 2);
  assert.deepEqual(plain(B.step(run, 999999)), { gone: 14, moved: false, line: null, finished: true });
});

test('양치 스티커: 한국 시간 아침·저녁 하나씩, 같은 때 또 닦으면 먼저 것을 둔다', () => {
  assert.deepEqual(plain(B.moment(new Date('2026-12-26T22:30:00Z'))), { date: '2026-12-27', slot: 'morning' });
  assert.deepEqual(plain(B.moment(new Date('2026-12-26T06:00:00Z'))), { date: '2026-12-26', slot: 'evening' });
  assert.deepEqual(plain(B.moment(new Date('2026-12-26T05:59:00Z'))), { date: '2026-12-26', slot: 'morning' });
  const store = new Map();
  context.window.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  const at = { date: '2026-12-26', slot: 'morning' };
  assert.equal(B.addSticker('가', 39, at).added, true);
  assert.equal(B.addSticker('가', 54, at).added, false);
  assert.equal(B.addSticker('가', 54, { ...at, slot: 'evening' }).added, true);
  assert.deepEqual(plain(B.stickers('가')).map(item => item.id), [39, 54]);
  assert.deepEqual(plain(B.stickers('나')), [], '수첩마다 따로');
  B.forget('가'); assert.equal(store.size, 0);
  store.set('pokemon-adventure:brush-stickers:가', '[{"date":"<b>","slot":"morning","id":1},null]');
  assert.deepEqual(plain(B.stickers('가')), [], '망가진 기록은 버린다');
  assert.deepEqual(plain(B.week('2026-12-27')), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
});

test('양치: 구하는 친구는 1세대에서 전설·같이 닦는 친구·최근 스무 마리를 뺀다', () => {
  const recent = Array.from({ length: 20 }, (_, index) => ({ id: 10 + index }));
  for (let turn = 0; turn < 200; turn++) {
    const picked = POKEMON.find(p => p.id === B.rescue(POKEMON, recent, () => turn / 200));
    assert.ok(picked.gen === 1 && picked.tier !== 'legend' && !B.FRIENDS.includes(picked.id) && (picked.id < 10 || picked.id > 29));
  }
});

test('양치: 카메라는 영상만 요청하고, 담거나 보내는 코드가 없다', () => {
  const code = fs.readFileSync('js/brush.js', 'utf8').replace(/\/\/.*$/gm, '');
  assert.match(code, /getUserMedia\(\{ video: \{ facingMode: 'user' \}, audio: false \}\)/);
  assert.doesNotMatch(code, /MediaRecorder|ImageCapture|canvas|drawImage|fetch|XMLHttpRequest|sendBeacon|toDataURL|toBlob/);
  const policy = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).headers[0].headers.find(header => header.key === 'Permissions-Policy').value;
  assert.equal(policy, 'camera=(self), microphone=(), geolocation=(), payment=()');
  assert.match(fs.readFileSync('privacy.html', 'utf8'), /카메라 화면은 .*저장하거나/);
});
