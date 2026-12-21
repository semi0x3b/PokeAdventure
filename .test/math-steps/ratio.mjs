// 단계마다 실제로 나오는 수학 문제 비율. 게임과 같은 길(QuestionBank.pick, 최근 문제·패턴 기록 포함)로 판을 이어서 뽑아 센다.
// 사용: node .test/math-steps/ratio.mjs [단계마다 판 수]
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ window: {} });
for (const file of ['js/data/learn-pictures.js', 'js/data/words.js', 'js/data/questions.js', 'js/core.js']) vm.runInContext(fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8'), context);
const { QUESTIONS, QuestionBank, GameRules: R } = context.window;
const NAMES = ['10까지', '가르기·모으기', '10 만들기', '20까지', '30까지', '50까지', '100까지']; // 화면에는 안 나오는 이름(js/core.js MATH_STEPS 주석과 같은 차례)
const BATTLE_SIZES = [2, 3, 4, 5, 4, 5, 6, 7]; // 일반 볼 1~4세대, 금색 볼 1~4세대
const RECENT_QUESTIONS = 300, RECENT_PATTERNS = 200; // js/game.js 와 같은 값

export function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
// 한 단계에서 battles 판을 이어서 뽑는다. area: 'math' 는 문제 종류를 수학으로 고른 때, 'mixed' 는 골고루.
export function play(step, battles, { area = 'math', seed = 20261221 + step } = {}) {
  const plan = R.learning({ ...R.ageSettings(R.MATH_STEPS[step - 1].age), ...R.mathStepSettings(step) });
  const random = seeded(seed), rounds = [];
  let exclude = [], recentPatterns = [];
  for (let battle = 0; battle < battles; battle++) {
    const picked = QuestionBank.pick({ area, ...plan, count: BATTLE_SIZES[battle % BATTLE_SIZES.length], exclude, recentPatterns, random });
    const ids = picked.map(question => question.id), keys = picked.map(QuestionBank.patternKey);
    exclude = [...exclude.filter(id => !ids.includes(id)), ...ids].slice(-RECENT_QUESTIONS);
    recentPatterns = [...recentPatterns.filter(key => !keys.includes(key)), ...new Set(keys)].slice(-RECENT_PATTERNS);
    rounds.push(picked);
  }
  return rounds;
}
export function shares(rounds, step) {
  const math = rounds.flat().filter(question => question.area === 'math');
  const part = test => math.filter(test).length / math.length;
  // 한 틀에 지금 단계와 앞 두 단계 숫자가 다 있는 셈 틀(20까지의 「□ + 7 = 15」처럼 지금 단계에만 있는 틀은 뺀다).
  const stepsOf = pattern => new Set(QUESTIONS.filter(question => question.area === 'math' && question.pattern === pattern).map(question => question.step));
  const both = new Set(['add', 'subtract', 'add-blank', 'subtract-blank', 'blank-add', 'blank-subtract']
    .filter(pattern => { const steps = stepsOf(pattern); return steps.has(step) && (steps.has(step - 1) || steps.has(step - 2)); }));
  // 5세 단계(①②③)의 문제. fiveShared 는 여기에 5세에도 나오는 수 범위 없는 문제(쉬움이고 6세부터가 아닌 것)를 더한 몫.
  const five = question => question.step <= 3;
  const mixed = math.filter(question => both.has(question.pattern) && question.step);
  return {
    asked: math.length,
    byStep: R.MATH_STEPS.map((_, index) => part(question => question.step === index + 1)),
    noRange: part(question => !question.step),
    calculation: part(question => ['add', 'subtract', 'multiply'].includes(question.kind)),
    five: part(five),
    fiveShared: part(question => five(question) || !question.step && question.difficulty === 1 && !question.minLevel),
    nowInCalculation: mixed.length ? mixed.filter(question => question.step === step).length / mixed.length : 0,
    patterns: new Set(math.map(question => question.pattern)).size,
    repeated: rounds.filter(round => { const keys = round.filter(question => question.area === 'math').map(question => question.pattern); return new Set(keys).size < keys.length; }).length / rounds.length
  };
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const battles = Number(process.argv[2]) || 1500;
  const percent = value => value ? `${(value * 100).toFixed(1)}%` : '—';
  console.log(`단계마다 ${battles}판(판마다 2~7문제), 문제 종류 「수학」\n`);
  console.log('| 단계 | 지금 단계 새 문제 | 앞 단계 | 수 범위 없음 | 셈 | 5세 단계 문제 | 5세에도 나오는 문제 모두 | 나온 틀 | 한 판에 같은 틀 |\n|---|---|---|---|---|---|---|---|---|');
  for (let step = 1; step <= R.MATH_STEPS.length; step++) {
    const result = shares(play(step, battles), step);
    const earlier = result.byStep.map((share, index) => [index + 1, share]).filter(([at, share]) => at < step && share).map(([at, share]) => `${NAMES[at - 1]} ${percent(share)}`).join(', ');
    console.log(`| ${step} ${NAMES[step - 1]} | ${percent(result.byStep[step - 1])} | ${earlier || '—'} | ${percent(result.noRange)} | ${percent(result.calculation)} | ${percent(result.five)} | ${percent(result.fiveShared)} | ${result.patterns} | ${percent(result.repeated)} |`);
  }
}
