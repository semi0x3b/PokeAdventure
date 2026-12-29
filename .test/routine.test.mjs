import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// 오늘 할 일(1.20.0, lat.md/routine-2026-12-26.md)
const store = new Map();
const context = { window: { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) } } };
vm.createContext(context);
for (const file of ['js/data/pokemon.js', 'js/routine.js']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const R = context.window.Routine, POKEMON = context.window.POKEMON;
const plain = value => JSON.parse(JSON.stringify(value));
const SAT = { date: '2026-12-26', slot: 'morning', day: 5 };
const ids = (record, slot, day) => plain(R.planned(record, slot, day)).map(task => task.id);

test('할 일: 한국 시간 오후 3시부터 저녁이고 요일은 월요일부터 센다', () => {
  assert.deepEqual(plain(R.moment(new Date('2026-12-26T05:59:00Z'))), SAT);
  assert.deepEqual(plain(R.moment(new Date('2026-12-26T06:00:00Z'))), { ...SAT, slot: 'evening' });
  assert.deepEqual(plain(R.moment(new Date('2026-12-27T15:30:00Z'))), { date: '2026-12-28', slot: 'morning', day: 0 });
  assert.deepEqual(plain(R.week('2026-12-27')), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
});

test('할 일: 요일과 시간대마다 따로 고르고, 누르면 모든 요일을 똑같이 맞춘다', () => {
  const record = R.normalize({});
  const before = ids(record, 'morning', 0);
  R.setPlan(record, 'morning', 5, 'shoes', false); R.setPlan(record, 'morning', 5, 'blanket', true);
  assert.deepEqual(ids(record, 'morning', 5), ['wake', 'blanket', 'toilet', 'face', 'breakfast', 'brush', 'clothes']);
  assert.deepEqual(ids(record, 'morning', 0), before, '다른 요일은 그대로');
  assert.ok(ids(record, 'evening', 5).includes('sleep'));
  R.copyToAll(record, 'morning', 5);
  for (let day = 0; day < 7; day++) assert.deepEqual(ids(record, 'morning', day), ids(record, 'morning', 5));
  R.setPlan(record, 'morning', 1, 'wake', false);
  assert.ok(ids(record, 'morning', 2).includes('wake'), '맞춘 뒤에도 요일끼리 따로다');
});

test('할 일: 그 시간대를 다 해야 스티커 하나, 풀었다 다시 채워도 더 붙지 않는다', () => {
  const record = R.normalize({}), list = ids(record, 'morning', 5);
  list.forEach((id, index) => {
    assert.equal(R.mark(record, 'morning', id, true, SAT), true);
    const sticker = R.settle(record, 'morning', SAT, () => 39);
    assert.equal(Boolean(sticker), index === list.length - 1);
  });
  R.mark(record, 'morning', list[0], false, SAT); R.mark(record, 'morning', list[0], true, SAT);
  assert.equal(R.settle(record, 'morning', SAT, () => 54), null);
  assert.deepEqual(plain(record.stickers), [{ date: SAT.date, slot: 'morning', id: 39 }]);
  assert.equal(R.settle(record, 'evening', SAT, () => 54), null, '저녁은 따로다');
  assert.equal(R.checked(record, 'morning', '2026-12-27').length, 0, '다음 날은 비어 있다');
  assert.equal(R.mark(record, 'morning', 'blanket', true, SAT), false, '고르지 않은 할 일은 채우지 않는다');
  for (const id of list) R.setPlan(record, 'morning', 5, id, false);
  assert.equal(R.settle(record, 'morning', { ...SAT, date: '2027-01-02' }, () => 1), null, '할 일이 없는 날은 스티커가 없다');
});

test('할 일: 직접 쓴 할 일은 그 요일에만 더하고, 지우면 모든 곳에서 사라진다', () => {
  const record = R.normalize({});
  const id = R.addCustom(record, 'evening', '  피아노   치기 ', 2);
  assert.equal(R.tasks(record, 'evening').at(-1).name, '피아노 치기');
  assert.ok(ids(record, 'evening', 2).includes(id)); assert.ok(!ids(record, 'evening', 3).includes(id));
  assert.equal(R.addCustom(record, 'evening', '피아노 치기', 2), null); assert.equal(R.addCustom(record, 'evening', '  ', 2), null);
  while (record.custom.length < R.CUSTOM_MAX) assert.ok(R.addCustom(record, 'morning', '일' + record.custom.length, 0));
  assert.equal(R.addCustom(record, 'morning', '하나 더', 0), null);
  assert.deepEqual(plain(R.normalize(plain(record))), plain(record), '저장했다 읽어도 같다');
  R.removeCustom(record, id);
  assert.ok(!JSON.stringify(record).includes(`"${id}"`));
});

test('할 일: 양치하기를 마치면 하트가 차고, 마지막이면 구한 친구가 스티커가 된다', () => {
  const list = ids(R.normalize({}), 'morning', 5), record = R.load('가');
  for (const id of list) if (id !== 'brush') R.mark(record, 'morning', id, true, SAT);
  R.save('가', record);
  assert.deepEqual(plain(R.brushed('가', 39, SAT)), { listed: true, sticker: { date: SAT.date, slot: 'morning', id: 39 }, slot: 'morning' });
  assert.equal(R.load('가').stickers.length, 1);
  assert.equal(R.load('나').stickers.length, 0, '수첩마다 따로');
  const other = R.load('나'); R.setPlan(other, 'morning', 5, 'brush', false); R.save('나', other);
  assert.equal(R.brushed('나', 39, SAT).listed, false);
  R.forget('가'); assert.equal(R.load('가').stickers.length, 0);
});

test('할 일: 망가진 기록은 버리고 처음 값으로 연다', () => {
  const fresh = plain(R.normalize({}));
  for (const raw of [null, 3, [], { plan: 1, custom: [{ id: '<b>', slot: 'morning', name: 'x' }, null], checked: [], stickers: [{ date: '<b>', slot: 'morning', id: 1 }] }]) assert.deepEqual(plain(R.normalize(raw)), fresh);
  store.set('pokemon-adventure:routine:다', '{'); assert.deepEqual(plain(R.load('다')), fresh);
});

test('할 일: 스티커 포켓몬은 1세대에서 전설과 최근 스무 장을 뺀다', () => {
  const recent = Array.from({ length: 25 }, (_, index) => ({ id: index + 1 }));
  for (let turn = 0; turn < 100; turn++) {
    const picked = POKEMON.find(p => p.id === R.friend(POKEMON, recent, () => turn / 100));
    assert.ok(picked.gen === 1 && picked.tier !== 'legend' && (picked.id <= 5 || picked.id > 25));
  }
});

test('할 일 그림: ART_READY 와 img/routine 의 파일이 같다', () => {
  const known = new Set(Object.values(plain(R.TASKS)).flat().map(([id]) => id));
  const files = fs.existsSync('img/routine') ? fs.readdirSync('img/routine').map(file => file.replace(/\.webp$/, '')) : [];
  assert.deepEqual(plain(R.ART_READY).sort(), files.sort());
  for (const id of files) assert.ok(known.has(id), id);
});

test('할 일 카드: 한 화면에 들어가고, 누르는 곳은 44px·그림은 24px 이상이다', () => {
  // [카드 자리의 폭, 높이] — 폰 세로·가로, 아이패드 세로·가로
  for (const [width, height] of [[362, 316], [362, 496], [816, 191], [639, 136], [736, 650], [996, 420]]) {
    for (let count = 1; count <= 12; count++) for (const own of [0, 1]) for (const hearts of [true, false]) {
      const fit = R.fitCards(count, own, width, height, hearts), label = `${width}×${height} ${count}+${own} ${JSON.stringify(fit)}`;
      if (own && hearts) continue; // 「지우기」는 고르는 화면에만 있다
      assert.equal(fit.scroll, false, label);
      const beside = fit.split && count % fit.columns ? Math.floor((fit.columns - count % fit.columns) / 2) : 0;
      const rows = fit.split ? Math.ceil(count / fit.columns) + (own > beside ? 1 : 0) : Math.ceil((count + own) / fit.columns);
      assert.ok(rows * fit.height + (rows - 1) * 8 <= height, '높이 ' + label);
      assert.ok((width - 8 * (fit.columns - 1)) / fit.columns >= 64 && fit.height >= 50, '누르는 곳 ' + label);
      assert.ok(fit.picture >= 24, '그림 ' + label);
    }
  }
});

test('할 일 카드: 직접 쓴 할 일이 많아 못 들어가면 줄이지 않고 카드 자리만 스크롤한다', () => {
  const fit = R.fitCards(12, 8, 639, 136, false);
  assert.equal(fit.scroll, true);
  assert.ok(fit.height >= 100);
});
