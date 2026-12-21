import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { validState } from '../lib/save-rules.mjs';

// 과목별 나이(1.9.0, lat.md/subject-age-2026-12-02.md): 과목마다 나이 하나(mathAge·koreanAge·englishAge·creativeAge)가 그 과목 단계·난이도를 정한다.
// 옛 기록(나이 없음)은 옛 값(mathMax·koreanLevel·englishLevel·difficulty) 그대로 문제를 낸다.
const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/core.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/data/questions.js', 'utf8'), context);
const R = context.window.GameRules;
const bank = context.window.QuestionBank;
const plain = value => JSON.parse(JSON.stringify(value));
const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const baseState = settings => ({ caught: [], stamps: [], companion: null, companions: [], yard: [], seen: [], stampRewards: 0, wordsWritten: 0, wordRewards: 0, settings, updatedAt: 0, preferencesUpdatedAt: 0, resetAt: 0 });
const ids = (settings, area, seed = 7) => {
  const plan = R.learning(settings);
  return bank.pick({ area, difficulty: plan.difficulty, levels: plan.levels, count: 4, random: seeded(seed) }).map(question => question.id);
};
const oldPick = (row, area, seed = 7) => bank.pick({ area, difficulty: row.difficulty, levels: { math: row.mathMax, korean: row.koreanLevel, english: row.englishLevel }, count: 4, random: seeded(seed) }).map(question => question.id);

test('나이 칩은 네 과목 나이를 함께 정하고, 저장 검사를 통과하고, 그 나이로 다시 읽힌다', () => {
  for (const row of R.AGE_LEVELS) {
    const patch = R.ageSettings(row.age);
    assert.deepEqual(plain(patch), { mathAge: row.age, koreanAge: row.age, englishAge: row.age, creativeAge: row.age, mathStep: { 5: 1, 6: 4, 7: 6, 8: 7 }[row.age] });
    assert.equal(R.ageOf(patch), row.age);
    const saved = validState(baseState({ sound: true, area: 'mixed', ...patch }));
    assert.deepEqual(plain(saved.settings), { sound: true, area: 'mixed', difficulty: 1, ...plain(patch) });
  }
  assert.equal(R.ageSettings(99), null);
  for (const bad of [4, 9, '7', null]) assert.throws(() => validState(baseState({ sound: true, area: 'mixed', mathAge: bad })), /학습 설정/, String(bad));
});

test('나이 칩으로 고른 문제는 1.8.0 의 같은 나이(옛 네 값)와 같다', () => {
  for (const row of R.AGE_LEVELS) {
    for (const area of ['mixed', 'math', 'korean', 'english', 'creative']) {
      assert.deepEqual(ids(R.ageSettings(row.age), area), oldPick(row, area), `${row.age}세 ${area}`);
      assert.deepEqual(ids(row, area), oldPick(row, area), `옛 기록 ${row.age}세 ${area}`);
    }
  }
  assert.deepEqual(ids({}, 'mixed'), oldPick(R.AGE_LEVELS[0], 'mixed'), '값 없는 새 수첩 = 5세');
});

test('과목마다 따로: 수학 8세·영어 5세면 수학만 초2(난이도 3)·100까지, 영어는 알파벳', () => {
  const settings = { ...R.ageSettings(5), mathAge: 8 };
  assert.equal(R.ageOf(settings), null, '과목 나이가 다르면 나이 칩은 꺼진다');
  const plan = R.learning(settings);
  assert.deepEqual(plain(plan.levels), { math: 100, korean: 1, english: 1 });
  assert.deepEqual(plain(plan.difficulty), { math: 3, korean: 1, english: 1, creative: 1 });
  const math = new Set(), english = new Set();
  for (let seed = 1; seed < 400; seed++) {
    for (const question of bank.pick({ area: 'math', difficulty: plan.difficulty, levels: plan.levels, count: 2, random: seeded(seed) })) math.add(question.difficulty);
    for (const question of bank.pick({ area: 'english', difficulty: plan.difficulty, levels: plan.levels, count: 2, random: seeded(seed) })) english.add(`${question.level}/${question.difficulty}`);
  }
  assert.ok(math.has(3), '수학 8세에 초2 문제');
  assert.deepEqual([...english], ['1/1'], '영어 5세는 알파벳만(초1~2 문제 없음)');
  assert.equal(R.topDifficulty(settings), 3, '금색 볼은 가장 높은 과목 난이도');
});

test('과목 칸 − / +: 그 과목만 한 살, 끝에서는 null, 옛 나이 칩 기록은 네 과목을 함께 적는다', () => {
  assert.deepEqual(plain(R.stepSubject(R.ageSettings(7), 'english', -1)), { englishAge: 6 });
  assert.equal(R.stepSubject(R.ageSettings(8), 'math', 1), null);
  assert.equal(R.stepSubject(R.ageSettings(5), 'creative', -1), null);
  const legacySix = { mathMax: 20, koreanLevel: 3, englishLevel: 2, difficulty: 1 };
  assert.equal(R.ageOf(legacySix), 6, '옛 6세 칩(창의력 5·6세는 값이 같다)');
  assert.deepEqual(plain(R.stepSubject(legacySix, 'korean', 1)), { mathAge: 6, koreanAge: 7, englishAge: 6, creativeAge: 6, mathStep: 4 });
  // 수학은 한 살이 아니라 한 단계씩(1.19.0): 20까지 → 30까지는 같은 6세.
  assert.deepEqual(plain(R.stepSubject(legacySix, 'math', 1)), { mathAge: 6, koreanAge: 6, englishAge: 6, creativeAge: 6, mathStep: 5 });
});

test('옛 기록은 옮기지 않는다: 표 사이 값도 그대로 문제를 내고, 화면 나이는 그보다 낮은 줄', () => {
  const old = { sound: false, area: 'math', difficulty: 3, mathMax: 50, koreanLevel: 6, englishLevel: 4, trainerLook: 'girl' };
  assert.deepEqual(plain(validState(baseState(old)).settings), old, '검사 뒤에도 값 그대로');
  assert.deepEqual(plain(R.learning(old).levels), { math: 50, korean: 6, english: 4 }, '진도 그대로');
  assert.equal(R.subjectAge(old, 'math'), 7, '수학 50까지·도전+ → 8세(100) 아래 7세로 보임');
  assert.equal(R.subjectAge(old, 'korean'), 7, '한글 낱말 → 받침(7세)과 문장(8세) 사이');
  assert.equal(R.subjectAge(old, 'english'), 8);
  assert.equal(R.ageOf(old), null);
  // 한 과목만 바꾸면 그 과목만 적고 나머지는 옛 값 그대로.
  const stepped = { ...old, ...R.stepSubject(old, 'math', -1) };
  assert.deepEqual(plain(R.learning(stepped).levels), { math: 20, korean: 6, english: 4 });
});

test('기기 맞추기: 나중에 바꾼 기기의 과목 나이가 남고, 나이를 모르는 옛 기록과 합쳐도 나이가 지워지지 않는다', () => {
  const server = { ...baseState({ sound: true, area: 'mixed', difficulty: 1 }), preferencesUpdatedAt: 100 };
  const local = { ...baseState({ sound: true, area: 'mixed', ...R.ageSettings(7), mathAge: 8 }), preferencesUpdatedAt: 200 };
  const merged = validState(R.mergeState(server, local));
  assert.equal(R.subjectAge(merged.settings, 'math'), 8);
  assert.equal(R.subjectAge(merged.settings, 'english'), 7);
  assert.deepEqual(plain(R.keepSubjectAges({ sound: false }, local.settings)), { sound: false, mathAge: 8, koreanAge: 7, englishAge: 7, creativeAge: 7, mathStep: 6 });
  assert.deepEqual(plain(R.keepSubjectAges({ mathAge: 5 }, local.settings)).mathAge, 5, '새 값이 있으면 새 값');
  const stripped = R.withoutSubjectAges(merged);
  assert.deepEqual(Object.keys(stripped.settings).filter(key => key.endsWith('Age')), []);
  assert.equal(merged.settings.mathAge, 8, '원본은 그대로');
});
