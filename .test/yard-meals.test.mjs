// 마당 먹이는 한 번 들어가 있는 동안 10번까지(js/yard.js mealsFor·serveMeal). 화면 확인은 .test/yard-meals/browser.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/yard.js', 'utf8'), context);
const Y = context.window.YardScene;

test('먹이는 10번까지 놓고, 땅에 5개가 차서 못 놓은 것은 세지 않는다', () => {
  const meals = Y.mealsFor(null, 'yard', 'forest');
  assert.equal(meals.left, 10);
  for (let i = 0; i < 5; i++) assert.equal(Y.serveMeal(meals, i), 'ok');
  for (let i = 0; i < 20; i++) assert.equal(Y.serveMeal(meals, 5), 'feedFull');
  assert.equal(meals.left, 5, '못 놓은 것은 세지 않음');
  for (let i = 0; i < 5; i++) assert.equal(Y.serveMeal(meals, 0), 'ok');
  assert.equal(Y.serveMeal(meals, 0), 'mealsGone');
  assert.equal(Y.serveMeal(meals, 5), 'mealsGone', '다 쓴 뒤에는 땅이 차 있어도 다 썼다고 말함');
  assert.equal(meals.left, 0);
});

test('다른 마당·다른 화면에 다녀오면 다시 10번, 꾸미기만 다녀오면 이어서 센다', () => {
  const visit = (...screens) => screens.reduce((meals, [screen, theme]) => Y.mealsFor(meals, screen, theme), used());
  const used = () => { const meals = Y.mealsFor(null, 'yard', 'forest'); Y.serveMeal(meals, 0); return meals; };
  assert.equal(visit(['furniture', 'forest'], ['yard', 'forest']).left, 9, '꾸미기는 같은 마당');
  assert.equal(visit(['yard', 'forest']).left, 9, '같은 마당을 다시 그린 것');
  assert.equal(visit(['yard', 'snow']).left, 10, '옆 마당');
  assert.equal(visit(['yard', 'snow'], ['yard', 'forest']).left, 10, '옆 마당에 갔다 돌아옴');
  for (const screen of ['jump', 'yards', 'title', 'dex', 'rest']) {
    assert.equal(visit([screen, 'forest'], ['yard', 'forest']).left, 10, screen);
  }
});

test('먹이 횟수는 저장 기록에 들어가지 않는다', () => {
  const storage = fs.readFileSync('js/storage.js', 'utf8');
  assert.doesNotMatch(storage, /meals/i);
});
