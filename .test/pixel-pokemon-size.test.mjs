// 픽셀 포켓몬 크기(2026-12-13, docs/qa/pixel-pokemon-size): 마당은 모든 포켓몬이 같은 도트 배율, 커진 그림이 화면·버튼 밖으로 나가지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/core.js', 'js/data/field-sprites.js', 'js/data/yard-boards.js', 'js/yard.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const Y = context.window.YardScene;
const SPRITES = context.window.FIELD_SPRITES;
const plain = value => JSON.parse(JSON.stringify(value));
const PAD = Y.yardLayout(1024, 768);
const PHONE = Y.yardLayout(390, 844);

test('마당 포켓몬 배율은 포켓몬과 상관없이 타일 배율보다 한 단계 작다(아이패드 3배, 폰 2배)', () => {
  assert.equal(PAD.scale, 4);
  assert.equal(Y.pokemonScale(PAD), 3);
  assert.equal(PHONE.scale, 3);
  assert.equal(Y.pokemonScale(PHONE), 2);
  assert.equal(Y.pokemonScale({ scale: 1 }), 1, '1배 아래로는 내려가지 않는다');
  assert.equal(Y.pixelScale, undefined, '포켓몬마다 배율을 따로 고르던 함수는 없앴다');
});

test('그림 상자는 발에서 모든 장면이 나가는 거리를 합치고, 자세를 고르면 그 자세만 센다', () => {
  const data = { walk: { frameWidth: 40, frameHeight: 40, frameGeometry: [
    [{ ground: [20, 30], bounds: [10, 10, 20, 22] }, { ground: [20, 30], bounds: [2, 12, 36, 20] }],
    [{ ground: [18, 30], bounds: [12, 4, 10, 28] }]
  ] } };
  assert.deepEqual(plain(Y.spriteReach(data, 1)), { left: 18, right: 18, up: 26, down: 2 });
  assert.deepEqual(plain(Y.spriteReach(data, 1, 'walk', 1)), { left: 6, right: 4, up: 26, down: 2 });
  assert.equal(Y.spriteReach(undefined, 1), null, '시트 정보가 없으면 null(3D 대체 그림 크기를 쓴다)');
  assert.deepEqual(plain(Y.spriteReach({ walk: { frameWidth: 40, frameHeight: 40 } }, 1)), { left: 20, right: 20, up: 32, down: 8 }, '장면 정보가 없으면 칸 전체');
  // 실제 자료: 파이어는 날개를 편 폭이 디그다의 세 배가 넘는다 — 같은 배율이면 그만큼 크게 보인다.
  const moltres = Y.spriteReach(SPRITES[146], 146);
  const diglett = Y.spriteReach(SPRITES[50], 50);
  assert.ok(moltres.left + moltres.right > (diglett.left + diglett.right) * 2);
  for (const id of Object.keys(SPRITES)) {
    const whole = Y.spriteReach(SPRITES[id], Number(id));
    const front = Y.spriteReach(SPRITES[id], Number(id), 'idle', 0);
    assert.ok(whole && front.left <= whole.left && front.right <= whole.right && front.up <= whole.up, `${id}: 자세 상자는 전체 상자 안`);
  }
});

test('발 자리 범위: 날개 넓은 포켓몬은 화면 옆으로, 키 큰 포켓몬은 위쪽 버튼 줄 뒤로 나가지 않는다', () => {
  const small = Y.standRoom(PHONE, { left: -20, right: 20, top: -30, bottom: 0 });
  assert.deepEqual(plain(small), plain(PHONE.walk), '작은 포켓몬은 걷는 칸 그대로');
  const wide = Y.standRoom(PHONE, { left: -80, right: 78, top: -104, bottom: 26 });
  assert.equal(wide.left, 80);
  assert.equal(wide.right, 390 - 78);
  assert.equal(wide.top, PHONE.inside.top + 104);
  assert.equal(wide.bottom, PHONE.walk.bottom);
  // 걷는 칸이 그림보다 좁으면(구름 마을) 범위가 뒤집히지 않고 한 점으로 모인다.
  const narrow = { ...PHONE, walk: { left: 150, right: 240, top: 300, bottom: 320 } };
  const stuck = Y.standRoom(narrow, { left: -250, right: 250, top: -400, bottom: 0 });
  assert.equal(stuck.left, 195);
  assert.equal(stuck.right, 195);
  assert.equal(stuck.top, stuck.bottom);
  // 모든 포켓몬: 아이패드·폰에서 범위 끝에 서도 그림이 화면 안, 버튼 줄 아래.
  for (const layout of [PAD, PHONE]) {
    const scale = Y.pokemonScale(layout);
    for (const id of Object.keys(SPRITES)) {
      const reach = Y.spriteReach(SPRITES[id], Number(id));
      const box = { left: -reach.left * scale, right: reach.right * scale, top: -reach.up * scale, bottom: reach.down * scale };
      const room = Y.standRoom(layout, box);
      assert.ok(room.left <= room.right && room.top <= room.bottom, `${id}: 설 자리가 있다`);
      assert.ok(room.left + box.left >= 0 && room.right + box.right <= layout.width && room.top + box.top >= layout.inside.top, `${id}: 그림이 화면 안`);
    }
  }
});

test('서로 비키기: 큰 포켓몬끼리는 더 멀리, 키 큰 포켓몬 뒤(위쪽)에 선 포켓몬도 비킨다', () => {
  const push = (self, other) => { const result = Y.avoidance(self, [other], 45); return Math.hypot(result.x, result.y); };
  // 크기를 모르면 전과 같다: 옆으로 45px, 위아래로 45/1.6px 안에서만 민다.
  assert.equal(push({ id: 1, x: 0, y: 0 }, { id: 2, x: 50, y: 0 }), 0);
  assert.ok(push({ id: 1, x: 0, y: 0 }, { id: 2, x: 30, y: 0 }) > 0);
  assert.equal(push({ id: 1, x: 0, y: 0 }, { id: 2, x: 0, y: 30 }), 0);
  // 반폭 80px 두 마리는 100px 떨어져도 민다.
  assert.ok(push({ id: 1, x: 0, y: 0, half: 80, tall: 60 }, { id: 2, x: 100, y: 0, half: 80, tall: 60 }) > 0);
  assert.equal(push({ id: 1, x: 0, y: 0, half: 80, tall: 60 }, { id: 2, x: 140, y: 0, half: 80, tall: 60 }), 0);
  // 키 150px 포켓몬 바로 뒤 90px 위에 선 작은 포켓몬은 가려지므로 민다. 앞(아래)에 서면 가려지지 않아 밀지 않는다.
  const tall = { id: 1, x: 0, y: 300, half: 40, tall: 150 };
  assert.ok(push({ id: 2, x: 0, y: 210, half: 20, tall: 30 }, tall) > 0);
  assert.equal(push({ id: 2, x: 0, y: 390, half: 20, tall: 30 }, tall), 0);
});

test('쉴 자리 고르기: 안 되는 자리(모서리 버튼 밑)는 고르지 않고, 다른 포켓몬과 그림 상자가 겹치지 않는 자리를 먼저 고른다', () => {
  const bounds = { left: 0, right: 100, top: 0, bottom: 100 };
  for (let seed = 1; seed <= 30; seed++) {
    const spot = Y.freeSpot(bounds, [], Y.seededRandom(seed), 6, point => point.x < 50);
    assert.ok(spot.x < 50, `씨앗 ${seed}`);
  }
  // 뽑은 자리가 모두 안 되면 처음 뽑은 자리(멈추지 않는다).
  const fallback = Y.freeSpot(bounds, [], Y.seededRandom(3), 6, () => false);
  assert.ok(fallback.x >= 0 && fallback.x <= 100);
  // 왼쪽 절반을 큰 포켓몬 그림이 차지하면, 그림 상자가 닿지 않는 오른쪽 자리를 고른다.
  const small = { left: -10, right: 10, top: -20, bottom: 0 };
  const big = { x: 0, y: 100, box: { left: -50, right: 50, top: -100, bottom: 0 } };
  const overlaps = (spot, box, other) => spot.x + box.left < other.x + other.box.right && spot.x + box.right > other.x + other.box.left
    && spot.y + box.top < other.y + other.box.bottom && spot.y + box.bottom > other.y + other.box.top;
  for (let seed = 1; seed <= 30; seed++) {
    const spot = Y.freeSpot(bounds, [big], Y.seededRandom(seed), 12, null, small);
    assert.ok(!overlaps(spot, small, big), `씨앗 ${seed}: ${spot.x}, ${spot.y}`);
  }
  // 빈 자리가 없을 때만 겹침을 허용하고, 그때는 겹친 넓이가 가장 작은 자리(큰 그림에서 가장 먼 오른쪽 끝 쪽)를 고른다.
  const wall = { x: 0, y: 100, box: { left: -50, right: 95, top: -200, bottom: 0 } };
  for (let seed = 1; seed <= 30; seed++) {
    const spot = Y.freeSpot(bounds, [wall], Y.seededRandom(seed), 12, null, small);
    assert.ok(spot.x > 85, `씨앗 ${seed}: ${spot.x}`);
  }
});

test('큰 포켓몬만 10마리를 처음 놓을 때 그림 상자가 겹치는 마당은 드물다(아이패드 가로)', () => {
  // 루기아·파이어·프리져·썬더·롱스톤·갸라도스·망나뇽·리자몽·잠만보·뮤츠: 모든 장면을 합친 그림 상자 넓이의 합이 화면의 46%.
  // 가운데 거리만 재던 때에는 씨앗 50개 모두에서 겹쳤다.
  const ids = [249, 146, 144, 145, 95, 130, 149, 6, 143, 150];
  const scale = Y.pokemonScale(PAD);
  const boxes = ids.map(id => {
    const reach = Y.spriteReach(SPRITES[id], id);
    return { left: -reach.left * scale, right: reach.right * scale, top: -reach.up * scale, bottom: reach.down * scale };
  });
  const touching = (a, b) => a.x + a.box.left < b.x + b.box.right && a.x + a.box.right > b.x + b.box.left
    && a.y + a.box.top < b.y + b.box.bottom && a.y + a.box.bottom > b.y + b.box.top;
  let crowded = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const random = Y.seededRandom(seed);
    const placed = [];
    for (const box of boxes) placed.push({ ...Y.freeSpot(Y.standRoom(PAD, box), placed, random, Y.SPOT_TRIES_MAX, null, box), box });
    if (placed.some((a, index) => placed.slice(index + 1).some(b => touching(a, b)))) crowded++;
  }
  assert.ok(crowded <= 8, `겹친 마당 ${crowded}/50`);
});
