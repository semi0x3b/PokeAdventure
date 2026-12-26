import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

// 주사위 굴리기·포켓몬과 양치하기(1.20.0, lat.md/dice-and-brush-2026-12-26.md)
const context = { window: { crypto: webcrypto } };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/data/pokemon-colors.js', 'js/dice.js', 'js/brush.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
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

test('주사위: 개수는 1~8개만 받고, 나온 눈은 1~6이다', () => {
  const game = D.newGame();
  for (const wrong of [0, 9, 1.5, NaN]) assert.equal(D.setCount(game, wrong), false);
  for (let count = 1; count <= 8; count++) {
    assert.equal(D.setCount(game, count), true);
    const { player, next } = D.roll(game);
    assert.equal(game.faces.length, count);
    assert.ok(game.faces.every(face => face >= 1 && face <= 6));
    assert.equal(player, null, '고른 친구가 없어도 굴릴 수 있다'); assert.equal(next, null);
  }
});

test('주사위: 여섯 명까지 고르고 고른 차례대로 돈다', () => {
  const game = D.newGame(), ids = [25, 133, 7, 4, 1, 39];
  ids.forEach((id, slot) => assert.equal(D.setPlayer(game, slot, id), true));
  assert.equal(D.setPlayer(game, 6, 10), false, '일곱째는 없다');
  const twins = D.newGame();
  assert.ok(D.setPlayer(twins, 0, 25) && D.setPlayer(twins, 1, 25), '같은 포켓몬을 여럿이 고른다');
  D.roll(twins); assert.equal(twins.turn, 1); D.roll(twins); assert.equal(twins.turn, 0);
  const order = Array.from({ length: 7 }, () => D.roll(game).player);
  assert.deepEqual(order, [...ids, 25]);
});

test('주사위: 굴리는 포켓몬의 색이고, 493마리 모두 색이 있다', () => {
  assert.deepEqual([25, 7, 4, 1, 133, 39, 143, 144].map(D.colorOf), ['yellow', 'blue', 'red', 'green', 'brown', 'pink', 'black', 'blue']);
  assert.equal(D.colorOf(undefined), 'red', '친구가 없으면 빨강');
  assert.match(context.window.POKEMON_COLORS, /^[rbgypknalw]{493}$/); assert.equal(POKEMON.length, 493);
  const css = fs.readFileSync('css/play-tools.css', 'utf8');
  for (const color of new Set(POKEMON.map(p => D.colorOf(p.id)))) assert.ok(color === 'red' || css.includes(`.dice-screen[data-color="${color}"]`), color);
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

test('주사위: 잡은 친구와 늘 고를 수 있는 여섯 마리만 보인다', () => {
  assert.deepEqual(plain(D.choices(POKEMON, [])).map(p => p.id), [1, 4, 7, 25, 39, 133]);
  const shown = plain(D.choices(POKEMON, [25, 10])).map(p => p.id);
  assert.ok(shown.includes(10) && shown.includes(25) && !shown.includes(150));
});

test('주사위: 이름은 여섯 글자까지이고 포켓몬을 바꿔도 남으며, 다시 열면 망가진 기록만 버린다', () => {
  const game = D.newGame();
  assert.equal(D.setName(game, 0, '지우'), false, '빈 칸에는 이름이 없다');
  D.setPlayer(game, 0, 25); D.setName(game, 0, '  아주아주긴이름 '); assert.equal(game.players[0].name, '아주아주긴이');
  D.setName(game, 0, ' 지우 '); D.setPlayer(game, 0, 7); assert.deepEqual(plain(game.players[0]), { id: 7, name: '지우' });
  const saved = { players: [{ id: 7, name: '지우' }, { id: 7, name: 3 }, { id: 150, name: '못 만남' }, null], count: 5 };
  const back = D.restore(saved, [7, 25]);
  assert.deepEqual(plain(back.players), [{ id: 7, name: '지우' }, { id: 7, name: '3' }]); assert.equal(back.count, 5); assert.equal(back.faces.length, 5);
  assert.equal(D.restore({ players: 1, count: 99 }, [7]).count, 2);
});

test('주사위: 친구들은 판 둘레에 시계 방향으로 고르게 앉는다', () => {
  assert.deepEqual(plain(D.seatPoint(0, 300, 500)), [150, 500]); assert.deepEqual(plain(D.seatPoint(.5, 300, 500)), [150, 0]);
  assert.deepEqual(plain(D.seatPoint(.25, 300, 500)), [0, 250]); assert.deepEqual(plain(D.seatPoint(.75, 300, 500)), [300, 250]);
  // 폰·패드의 자리 줄 크기에서 여섯 명까지 자리끼리 겹치지 않는다.
  for (const [width, height, seat] of [[292, 512, 66], [575, 187, 60], [752, 246, 60], [624, 780, 112], [868, 520, 112]]) for (let total = 2; total <= 6; total++) {
    const spots = Array.from({ length: total }, (_, index) => D.seatPoint(index / total, width, height));
    spots.forEach(([x, y], i) => spots.slice(i + 1).forEach(([u, v]) => assert.ok(Math.abs(x - u) >= seat || Math.abs(y - v) >= seat, `${width}×${height} ${total}명`)));
  }
});

test('주사위: 1은 포켓몬 그림, 나머지는 눈이다', () => {
  assert.match(D.face(1, 'https://example.com/a.png'), /<image href="https:\/\/example\.com\/a\.png"/);
  for (let value = 2; value <= 6; value++) assert.equal(D.face(value, 'x').match(/<circle/g).length, value);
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

test('양치: 구하는 친구는 1세대에서 전설·같이 닦는 친구·바로 앞 친구를 뺀다', () => {
  for (let turn = 0; turn < 200; turn++) {
    const picked = POKEMON.find(p => p.id === B.rescue(POKEMON, 39, () => turn / 200));
    assert.ok(picked.gen === 1 && picked.tier !== 'legend' && !B.FRIENDS.includes(picked.id) && picked.id !== 39);
  }
});

test('양치: 카메라는 영상만 요청하고, 담거나 보내는 코드가 없다', () => {
  const code = fs.readFileSync('js/brush.js', 'utf8').replace(/\/\/.*$/gm, '');
  assert.match(code, /getUserMedia\(\{ video: \{ facingMode: 'user' \}, audio: false \}\)/);
  assert.doesNotMatch(code, /MediaRecorder|ImageCapture|canvas|drawImage|fetch|XMLHttpRequest|sendBeacon|localStorage|toDataURL|toBlob/);
  const policy = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).headers[0].headers.find(header => header.key === 'Permissions-Policy').value;
  assert.equal(policy, 'camera=(self), microphone=(), geolocation=(), payment=()');
  assert.match(fs.readFileSync('privacy.html', 'utf8'), /카메라 화면은 .*저장하거나/);
});
