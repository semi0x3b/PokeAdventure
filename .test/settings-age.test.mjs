import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { validState } from '../lib/save-rules.mjs';

// 설정 단순화(시안 A): 나이 칩은 저장하지 않고 기존 네 값(mathMax·koreanLevel·englishLevel·difficulty)으로만 정해진다.
const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/data/questions.js', 'utf8'), context);
const R = context.window.GameRules;
const bank = context.window.QuestionBank;
const plain = value => JSON.parse(JSON.stringify(value));
const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const baseState = settings => ({ caught: [], stamps: [], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings, updatedAt: 0, preferencesUpdatedAt: 0, resetAt: 0 });

test('나이 표의 값은 문제 단계와 저장 허용값 안이고, 나이를 누른 값은 그 나이로 다시 읽힌다', () => {
  assert.ok(R.AGE_LEVELS.length >= 3);
  for (const row of R.AGE_LEVELS) {
    const patch = R.ageSettings(row.age);
    assert.ok(bank.levels.math.includes(patch.mathMax));
    assert.ok(patch.koreanLevel >= 1 && patch.koreanLevel <= bank.levels.korean.length);
    assert.ok(patch.englishLevel >= 1 && patch.englishLevel <= bank.levels.english.length);
    assert.ok([1, 2, 3].includes(patch.difficulty));
    assert.equal(R.ageOf(patch), row.age);
    // 서버 검사(storage.js 와 같은 검사)를 그대로 통과하고, 새 저장 항목이 생기지 않는다.
    const saved = validState(baseState({ sound: true, area: 'mixed', ...patch }));
    assert.deepEqual(Object.keys(saved.settings).sort(), ['area', 'difficulty', 'englishLevel', 'koreanLevel', 'mathMax', 'sound']);
  }
  assert.equal(new Set(R.AGE_LEVELS.map(row => R.ageOf(R.ageSettings(row.age)))).size, R.AGE_LEVELS.length, '두 나이가 같은 값이면 칩이 둘 켜진다');
  assert.equal(R.ageSettings(99), null);
});

test('기존 기록은 옮기지 않는다: 기본값(값 없음)은 5세, 표에 없는 조합은 나이 칩 없이 그대로', () => {
  assert.equal(R.ageOf({}), 5, '지금 기본(10까지·자음·알파벳·쉬움) = 5세');
  assert.equal(R.ageOf({ sound: true, area: 'mixed', difficulty: 1 }), 5, '새 수첩 기본 설정');
  assert.equal(R.ageOf({ mathMax: 100, koreanLevel: 7, englishLevel: 4, difficulty: 3 }), null);
  assert.equal(R.ageOf({ mathMax: 10, koreanLevel: 1, englishLevel: 1, difficulty: 2 }), null, '한 값만 달라도 직접 고름');
  // 옛 기록(나이 도입 전)이 검사 뒤에도 값이 그대로다.
  const old = { sound: false, area: 'math', difficulty: 3, mathMax: 50, koreanLevel: 6, englishLevel: 4, trainerLook: 'girl' };
  assert.deepEqual(plain(validState(baseState(old)).settings), old);
});

test('문제 고르기 결과는 같다: 5세를 누른 값과 아무것도 안 고른 기본값이 같은 문제를 낸다', () => {
  const defaults = { math: 10, korean: 1, english: 1 }; // game.js learningLevels 기본
  const five = R.ageSettings(5);
  for (const area of ['mixed', 'math', 'korean', 'english', 'creative']) {
    const before = bank.pick({ area, difficulty: 1, levels: defaults, count: 4, random: seeded(7) }).map(question => question.id);
    const after = bank.pick({ area, difficulty: five.difficulty, levels: { math: five.mathMax, korean: five.koreanLevel, english: five.englishLevel }, count: 4, random: seeded(7) }).map(question => question.id);
    assert.deepEqual(after, before, area);
  }
});

test('나이마다 고를 문제가 과목별로 있다', () => {
  for (const row of R.AGE_LEVELS) {
    const levels = { math: row.mathMax, korean: row.koreanLevel, english: row.englishLevel };
    for (const area of ['math', 'korean', 'english', 'creative']) {
      assert.equal(bank.pick({ area, difficulty: row.difficulty, levels, count: 2, random: seeded(3) }).length, 2, `${row.age}세 ${area}`);
    }
  }
});

test('기기 맞추기·백업도 그대로: 나이를 누른 값은 기존 설정처럼 합쳐지고 검사를 통과한다', () => {
  const server = { ...baseState({ sound: true, area: 'mixed', difficulty: 1 }), preferencesUpdatedAt: 100 };
  const local = { ...baseState({ sound: true, area: 'mixed', ...R.ageSettings(7) }), preferencesUpdatedAt: 200 };
  const merged = validState(R.mergeState(server, local));
  assert.equal(R.ageOf(merged.settings), 7, '나중에 고른 기기의 나이가 남는다');
  // 백업 파일 안의 state 도 같은 검사(validatedState)를 지난다.
  const restored = validState(JSON.parse(JSON.stringify(merged)));
  assert.deepEqual(restored.settings, merged.settings);
});
