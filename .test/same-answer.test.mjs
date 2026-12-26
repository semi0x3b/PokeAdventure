import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ window: {} });
for (const file of ['js/data/learn-pictures.js', 'js/data/words.js', 'js/data/questions.js', 'js/core.js']) vm.runInContext(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), context);
const { QUESTIONS, QuestionBank, GameRules: R } = context.window;
const WORD = ['riddle', 'more', 'harder', 'newer'];

test('창의력 낱말 문제는 최근 100문제 안에서 같은 정답을 다시 묻지 않는다', () => {
  for (const age of [5, 6, 7, 8]) {
    let seed = age;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let exclude = [], recentPatterns = [];
    const asked = [];
    for (let battle = 0; battle < 60; battle++) {
      const picked = QuestionBank.pick({ area: 'creative', ...R.learning(R.ageSettings(age)), count: 4, exclude, recentPatterns, random });
      for (const question of picked) {
        if (WORD.includes(question.pattern)) {
          assert.ok(!asked.slice(-100).some(before => WORD.includes(before.pattern) && before.answer === question.answer), `${age}세 ${question.prompt} → ${question.answer}`);
        }
        asked.push(question);
      }
      const ids = picked.map(question => question.id), keys = picked.map(QuestionBank.patternKey);
      exclude = [...exclude.filter(id => !ids.includes(id)), ...ids].slice(-300);
      recentPatterns = [...recentPatterns.filter(key => !keys.includes(key)), ...new Set(keys)].slice(-200);
    }
    assert.ok(asked.some(question => WORD.includes(question.pattern)), `${age}세 낱말 문제`);
  }
  assert.equal(QUESTIONS.find(question => question.id === 'creative-025').answer, '양');
});
