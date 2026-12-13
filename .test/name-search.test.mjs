import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source('js/core.js'), { window });
vm.runInNewContext(source('js/data/pokemon.js'), { window });
const { nameMatches } = window.GameRules;
// 다른 실행 공간에서 만든 배열이라 견줄 수 있게 이 공간의 배열로 옮긴다.
const names = Array.from(window.POKEMON, pokemon => pokemon.name);
const found = query => names.filter(name => nameMatches(name, query));

test('이름 일부만 쳐도 찾고, 이름 가운데 글자부터 쳐도 찾는다', () => {
  assert.ok(found('피카').includes('피카츄'));
  assert.ok(found('카츄').includes('피카츄'));
  assert.deepEqual(found('피카츄'), ['피카츄']);
  assert.ok(!found('피카').includes('파이리'));
  assert.ok(!found('카피').includes('피카츄'), '글자 순서가 다르면 맞지 않는다');
});

test('한글 자판으로 치는 도중의 모든 모양이 피카츄를 계속 찾는다', () => {
  // 두벌식으로 ㅍ ㅣ ㅋ ㅏ ㅊ ㅠ 를 차례로 누르면 칸에 보이는 글자.
  for (const typing of ['ㅍ', '피', '핔', '피카', '피캋', '피카츄']) assert.ok(found(typing).includes('피카츄'), typing);
  // 겹모음(ㅜ → ㅝ)과 겹받침(ㄹ → ㄺ)을 만드는 도중.
  assert.ok(nameMatches('워글', '우'));
  assert.ok(nameMatches('닭', '달'));
  assert.ok(nameMatches('달가', '닭'), '겹받침의 둘째 낱자는 다음 글자의 첫소리일 수 있다');
});

test('자음만 치면 첫소리로 찾는다', () => {
  assert.ok(found('ㅍㅋㅊ').includes('피카츄'));
  assert.ok(found('ㅋㅊ').includes('피카츄'));
  assert.ok(!found('ㅍㅊㅋ').includes('피카츄'));
  // 자음 둘이 한 글자로 합쳐져 들어와도(ㄱ+ㅅ → ㄳ) 같은 결과.
  assert.deepEqual(found('ㄳ'), found('ㄱㅅ'));
  assert.ok(found('ㄱㅅ').length > 0);
});

test('빈칸·대소문자·기호가 섞인 이름과 빈 말', () => {
  assert.deepEqual(found(''), names);
  assert.deepEqual(found('   '), names);
  assert.deepEqual(found(' 피 카 '), found('피카'));
  assert.deepEqual(found('폴리곤z'), ['폴리곤Z']);
  assert.deepEqual(found('폴리곤Z'), ['폴리곤Z']);
  assert.deepEqual(found('폴리곤2'), ['폴리곤2']);
  assert.deepEqual(found('니드런♀'), ['니드런♀']);
  assert.deepEqual(found('ㅁㅁㅁㅁㅁㅁ'), []);
  assert.deepEqual(found('pika'), []);
});
