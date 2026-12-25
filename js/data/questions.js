// 5~7세 학습 문제. 데이터는 script 태그로 불러오며 네트워크 요청이 필요 없다.
(function () {
  'use strict';
  const questions = [];
  const counts = { math: 0, korean: 0, english: 0, creative: 0 };

  // extra.silentOptions: 문제 읽기(js/narration.js)가 보기를 읽지 않는다. 보기를 소리로 들으면 답이 드러나는 문제
  // (자음·모음·알파벳·글자·받침·첫 글자·통글자·같은 모양·그림 고르기, 2026-11-13 사용자: 「자음 모음 알파벳 같은 문제는 보기를 안 읽어야해」).
  // extra.spoken: 읽는 문장(1.8.0, lat.md/english-patterns-1.8.0-2026-12-01.md). 화면 글(prompt)의 □·×·= 같은 기호를 읽지 않고
  // 말로 바꾼 문장이다(화면 「3 × 4 = 얼마일까요?」 → 읽기 「3 곱하기 4는 얼마일까요?」). 패턴이 따로 주지 않으면 수학 식·빈칸 표시를
  // 여기서 말로 바꾼다. 문제 읽기(js/narration.js)는 spoken 이 없는 문제(그 밖의 읽기)만 화면 글을 clean() 으로 다듬어 읽는다.
  // 가린 말(2026-12-13 세미 님 「문제에 보기의 답이 있잖아」 → 「기역 라 이런거만 oo으로 표시」, lat.md/answer-hidden-2026-12-13.md):
  // 문제 글에 정답 보기와 같은 글자(자음 이름·모음 소리·글자)가 보이면 모양만 견줘 맞히므로, 그 말만 글자 수만큼 ○ 로 가리고(「글자수만큼 o」,
  // ‘라’ → ‘○’, ‘기역’ → ‘○○’) 나머지 문구는 그대로 둔다. 읽는 문장(spoken)에는 실제 말을 넣어 그대로 읽어 주고, 들을 말(listen)도 같이 준다.
  const HIDDEN = '○';
  const hide = word => HIDDEN.repeat([...word].length);
  function add(area, difficulty, prompt, answer, distractors, extra = {}) {
    const sequence = ++counts[area];
    const options = [String(answer), ...distractors.map(String)];
    // 첫 보기만 정답이 되는 일이 없도록 정답 위치를 고르게 섞는다.
    const offset = sequence % 4;
    questions.push({
      id: `${area}-${String(sequence).padStart(3, '0')}`,
      area,
      difficulty,
      prompt,
      spoken: area === 'math' ? equationSpoken(prompt) : blankSpoken(prompt),
      ...extra,
      ...sumPicture(area, prompt, answer, extra),
      // 따라 쓰기는 보기를 고르지 않고 쓴 글씨를 채점하므로 보기가 없다.
      // 같은 글자 만들기(extra.build)도 보기 없이 자모판으로 만든다.
      options: extra.trace || extra.build ? [] : options.slice(offset).concat(options.slice(0, offset)),
      answer: String(answer)
    });
  }

  // 수학 식 → 읽는 문장. 1.7.0 까지 나온 식 모양(N + N = 얼마일까요?·N + □ = N·□ − N = N·N + N = N × □·N × N 등)을 모두 다룬다.
  // 다른 모양이 생기면 기호가 남고, .test/english-patterns.test.mjs 의 읽는 문장 검사가 잡는다.
  const OPERATOR_WORDS = { '+': '더하기', '−': '빼기', '×': '곱하기' };
  const sayOperators = expression => expression.replace(/ ([+−×]) /g, (_, operator) => ` ${OPERATOR_WORDS[operator]} `);
  function equationSpoken(prompt) {
    let match;
    if ((match = /^(.+) = 얼마일까요\?$/.exec(prompt))) return `${numberWithJosa(sayOperators(match[1]), '은', '는')} 얼마일까요?`;
    if ((match = /^(\d+) \+ □ = (\d+)$/.exec(prompt))) return `${match[1]}에 몇을 더하면 ${numberWithJosa(match[2], '이', '가')} 될까요?`;
    if ((match = /^(\d+) − □ = (\d+)$/.exec(prompt))) return `${match[1]}에서 몇을 빼면 ${numberWithJosa(match[2], '이', '가')} 될까요?`;
    if ((match = /^□ \+ (\d+) = (\d+)$/.exec(prompt))) return `어떤 수에 ${numberWithJosa(match[1], '을', '를')} 더하면 ${numberWithJosa(match[2], '이', '가')} 될까요?`;
    if ((match = /^□ − (\d+) = (\d+)$/.exec(prompt))) return `어떤 수에서 ${numberWithJosa(match[1], '을', '를')} 빼면 ${numberWithJosa(match[2], '이', '가')} 될까요?`;
    if ((match = /^(.+) = (\d+) × □$/.exec(prompt))) return `${numberWithJosa(sayOperators(match[1]), '은', '는')} ${match[2]} 곱하기 몇일까요?`;
    return prompt;
  }
  // 6세 이하 그림 힌트(lat.md/math-picture-hints-2026-12-13.md): 20까지의 덧셈·뺄셈 식을 세어 볼 무더기로 바꿔 question.sum 에 둔다.
  // 그리는 쪽은 js/learning-art.js sumHtml, 수학 나이 6세 이하에서만 쓴다(game.js sumPictured). 7세부터는 이 값을 보지 않는다.
  // + 는 새 무더기, − 는 지금까지 모인 무리의 끝에서부터 떠나는 친구(gone, 뺀 차례대로). □ 는 정답 수만큼 그리고 ask 로 표시한다
  // (all: 그 무더기 전체가 빈칸, gone: 떠난 친구가 빈칸). 세로셈처럼 글이 식이 아니면 없다.
  const SUM_KINDS = ['add', 'subtract'];
  const SUM_MAX = 20;
  function sumPicture(area, prompt, answer, extra) {
    if (area !== 'math' || !SUM_KINDS.includes(extra.kind) || !(extra.level <= SUM_MAX)) return null;
    return sumGroups(prompt, answer);
  }
  function sumGroups(prompt, answer) {
    const tokens = prompt.split(' = ')[0].match(/□|\d+|[+−]/g);
    if (!tokens || !/^(□|\d+)( [+−] (□|\d+))+ = /.test(prompt)) return null;
    const groups = [];
    let minus = false;
    for (const token of tokens) {
      if (token === '+' || token === '−') { minus = token === '−'; continue; }
      const blank = token === '□';
      const count = blank ? Number(answer) : Number(token);
      if (!minus) {
        groups.push({ count, gone: [], ...(blank ? { ask: 'all' } : {}) });
        continue;
      }
      // 더한 뒤에 빼면 모인 친구가 한 무리가 되고 그 끝에서 떠난다(9 + 2 − 6 → 11마리 가운데 끝 6마리).
      // 무더기를 따로 두면 「+」 줄에 X 가 붙어 더한 친구가 떠난 것처럼 보인다.
      if (groups.length > 1 && !groups.some(group => group.ask)) {
        const herd = { count: groups.reduce((total, group) => total + group.count, 0), gone: groups.flatMap(group => group.gone) };
        groups.splice(0, groups.length, herd);
      }
      let leaving = count;
      for (let index = groups.length - 1; index >= 0 && leaving > 0; index--) {
        const group = groups[index];
        const here = Math.min(leaving, group.count - group.gone.reduce((total, value) => total + value, 0));
        if (!here) continue;
        group.gone.push(here);
        if (blank) group.ask = 'gone';
        leaving -= here;
      }
    }
    return { sum: groups };
  }
  // 6세 이하 빈칸 셈(lat.md/blank-slots-2026-12-21.md): 뒤가 빈칸인 식(8 + □ = 15·15 − □ = 8)은 식 위에 이야기 문장(story)을 보이고 읽는다.
  // 그림은 전체 수만큼 자리를 그려 빈자리나 떠난 친구를 세게 한다(js/learning-art.js slotsHtml). 숫자 뒤가 늘 「마리」라 조사가 바뀌지 않는다.
  // 30까지의 문제에만 두고, 쓰는 쪽은 수학 나이 6세 이하뿐이다(game.js sumPictured). 7세부터는 식과 hint 그대로.
  const STORY_PATTERNS = ['add-blank', 'subtract-blank'];
  const STORY_MAX_STEP = 5;
  function blankStory(question) {
    if (!STORY_PATTERNS.includes(question.pattern) || !(question.step <= STORY_MAX_STEP)) return null;
    const [first, second] = question.prompt.match(/\d+/g).map(Number);
    const plus = question.pattern === 'add-blank';
    const have = plus ? first : second;
    const total = plus ? second : first;
    return {
      ...sumGroups(question.prompt, question.answer),
      story: plus
        ? [`${have}마리 있어.`, `몇 마리 더 오면 ${total}마리가 될까?`]
        : [`${total}마리 있었어. ${have}마리만 남았어.`, '몇 마리가 떠났을까?'],
      // 화면에 보이는 그대로 부른다: 빈자리는 회색 그림자, 떠난 친구는 X. 세어야 할 것은 늘 그것뿐이라 식마다 힌트를 나누지 않는다.
      sumHint: plus ? '회색 친구를 하나씩 세어 보자!' : '떠난 친구를 하나씩 세어 보자!'
    };
  }
  // 빈칸 표시(□·____) → 「빈칸」. 빈칸 뒤 조사는 「빈칸」에 맞춘다(‘나는 □□로’ → ‘나는 빈칸으로’).
  // 그림 이름 빈칸(‘그림 이름 나□의 빈칸에는’)은 이름을 먼저 끊어 읽는다.
  const BLANK_JOSA = { '로': '으로', '으로': '으로', '를': '을', '을': '을', '가': '이', '이': '이', '는': '은', '은': '은', '에': '에' };
  function blankSpoken(prompt) {
    return prompt
      .replace(/^그림 이름 (.+?)□의 빈칸(에는|은)/, '그림 이름은 $1 빈칸. 빈칸$2')
      .replace(/□+(으로|로|를|을|가|이|는|은|에)?/g, (_, josa) => `빈칸${josa ? BLANK_JOSA[josa] : ''}`)
      .replace(/_{2,}/g, '빈칸');
  }

  // 목록에서 정답 다음 칸들을 건너뛰며 고른 오답 세 개.
  const neighbors = (list, index, steps) => steps.map(step => list[(index + step) % list.length]);
  let distractorTurn = 0;
  function numberDistractors(answer) {
    // 정답이 보기 중 몇 번째로 큰 수인지가 문제마다 달라지도록, 정답보다 작은 보기 수를 0~3개로 돌린다.
    const smallerCount = distractorTurn++ % 4;
    const result = [];
    for (let step = 1; result.length < smallerCount && answer - step >= 0; step++) result.push(answer - step);
    for (let step = 1; result.length < 3 && answer + step <= 100; step++) result.push(answer + step);
    for (let step = 1; result.length < 3; step++) {
      if (!result.includes(answer - step)) result.push(answer - step);
    }
    return result;
  }

  // 수학은 수 범위(5·10·20·50·100)로 단계를 나눈다. 모든 셈에 세어 볼 그림(문제마다 도트 포켓몬·물건, js/learning-art.js countingArt)이 있고, 10개는 한 묶음으로 그린다.
  // 그림 종류가 문제마다 달라 문장에는 그림 이름(몬스터볼 등)을 쓰지 않는다(2026-11-13 Aside QA).
  const MATH_LEVELS = [5, 10, 20, 50, 100];
  function mathLevel(largest) { return MATH_LEVELS.find(limit => largest <= limit); }
  function addMath(a, b, minus) {
    const answer = minus ? a - b : a + b;
    const largest = Math.max(a, b, answer);
    const bundled = Math.max(a, b) >= 10;
    const hint = minus
      ? (bundled ? '왼쪽 그림에서 오른쪽 그림만큼 덜어 내자. 10개 묶음부터!' : '왼쪽 그림에서 오른쪽 그림만큼 덜어 내 보자!')
      : (bundled ? '묶음 하나는 10개야. 묶음부터 세어 보자!' : '그림을 하나씩 세어 보자!');
    add('math', largest <= 10 ? 1 : 2, `${a} ${minus ? '−' : '+'} ${b} = 얼마일까요?`, answer, numberDistractors(answer), {
      kind: minus ? 'subtract' : 'add', pattern: minus ? 'subtract' : 'add', level: mathLevel(largest), counting: { left: a, right: b, minus }, hint,
      // 6세 이하 그림 힌트(sumHint): 떠난 친구를 같은 무더기 안에서 흐리게 그려 「오른쪽 그림」이 없고, 낱개가 늘 포켓몬이라 「개」 대신 「마리」.
      ...(minus ? { sumHint: '흐려진 친구는 떠났어. 남은 친구를 세어 보자!' } : bundled ? { sumHint: '묶음 하나는 10마리야. 묶음부터 세어 보자!' } : {})
    });
  }
  for (let count = 1; count <= 10; count++) {
    add('math', 1, '모두 몇 개일까요?', count, numberDistractors(count), {
      kind: 'count', pattern: 'count', level: mathLevel(count), counting: { left: count, right: 0, minus: false }, hint: '손가락으로 하나씩 짚으며 세어 보자!'
    });
  }
  // 20까지는 모든 셈, 그보다 큰 수는 한 자리 수나 몇십을 더하고 빼는 셈만 낸다.
  const friendly = (largest, b) => largest <= 20 || b <= 9 || b % 10 === 0;
  for (let a = 1; a <= 99; a++) {
    for (let b = 1; a + b <= 100; b++) if (friendly(a + b, b)) addMath(a, b, false);
  }
  for (let a = 2; a <= 100; a++) {
    for (let b = 1; b < a; b++) if (friendly(a, b)) addMath(a, b, true);
  }

  // 수학 유형(kind): 몇 개(count)·덧셈(add)·뺄셈(subtract)에 더해 팩토 킨더·소마셈 K단계(5~7세) 구성을 참고한
  // 수 크기 비교(compare)·수 순서(order)·수 규칙(pattern)·가르기(split)·10 만들기(make)·도형(shape).
  // pick 은 한 판 안에서 유형부터 고르게 고른다. 수 범위 단계(level)는 문제에 나오는 가장 큰 수로 정한다.
  const ballPicture = total => ({ counting: { left: total, right: 0, minus: false } });
  // 숫자 뒤 조사. 마지막 자리 이름(영·일·삼·육·칠·팔·십·백)에 받침이 있으면 앞의 것(PokemonText.josa 와 같은 규칙).
  function numberWithJosa(number, withBatchim, withoutBatchim) {
    return `${number}${'013678'.includes(String(number).at(-1)) ? withBatchim : withoutBatchim}`;
  }
  const mathDifficulty = largest => largest <= 10 ? 1 : 2;
  // 정답보다 작은 보기가 below 개가 되도록 고른 오답 세 개(정답이 보기 중 몇 번째로 큰 수인지를 문제마다 돌린다).
  // trap 은 꼭 넣는다. 정답에서 unit 씩 떨어진 수부터, 0~100.
  let rankTurn = 0;
  function rankedDistractors(answer, trap, below, unit = 1) {
    // trap 이 없거나 정답과 같거나 0~100 밖이면 넣지 않는다(4는 2와 몇 → 정답도 2).
    const result = Number.isInteger(trap) && trap !== answer && trap >= 0 && trap <= 100 ? [trap] : [];
    const smaller = [], larger = [];
    for (let distance = unit; distance <= 100; distance += unit) {
      if (answer - distance >= 0 && answer - distance !== trap) smaller.push(answer - distance);
      if (answer + distance <= 100 && answer + distance !== trap) larger.push(answer + distance);
    }
    const wantSmaller = Math.min(3 - result.length, Math.max(0, below - (result.length && trap < answer ? 1 : 0)));
    result.push(...smaller.slice(0, wantSmaller));
    result.push(...larger.slice(0, 3 - result.length));
    result.push(...smaller.slice(wantSmaller, wantSmaller + 3 - result.length));
    return result;
  }

  // 수 크기 비교: 두 무더기를 나란히 그려(사이에 기호 없음) 더 많은·적은 쪽이 몇 개인지 고른다.
  // 20까지는 1~4개 차이, 그보다 큰 수는 10개 묶음 하나 차이·낱개 3개 차이로 묶음과 낱개를 견주게 한다.
  for (let big = 2; big <= 100; big++) {
    for (const gap of big <= 20 ? [1, 2, 3, 4] : [10, 3]) {
      const small = big - gap;
      if (small < 1) continue;
      const [left, right] = (big + gap) % 2 ? [big, small] : [small, big];
      const shared = { kind: 'compare', level: mathLevel(big), counting: { left, right, minus: false, versus: true }, hint: big >= 10 ? '묶음 상자부터 세어 보고, 낱개를 세어 보자!' : '양쪽을 하나씩 세어 보자!' };
      // 다른 쪽 무더기 수는 꼭 오답에 넣고, 정답이 보기 중 몇 번째로 큰 수인지는 돌려 가며 정한다
      // (더 많은 쪽은 가장 작은 수일 수 없고, 더 적은 쪽은 가장 큰 수일 수 없다).
      add('math', mathDifficulty(big), '더 많은 쪽은 몇 개일까요?', big, rankedDistractors(big, small, 1 + rankTurn++ % 3), { ...shared, pattern: 'more' });
      add('math', mathDifficulty(big), '더 적은 쪽은 몇 개일까요?', small, rankedDistractors(small, big, rankTurn++ % 3), { ...shared, pattern: 'fewer' });
    }
  }

  // 수 순서: 하나 큰 수·하나 작은 수·두 수 사이의 수(「바로 앞·뒤의 수」는 아이에게 어려워 2026-12-25 에 바꿈). 20까지는 주어진 수만큼 그림을 그린다.
  for (let number = 1; number <= 99; number++) {
    const next = number + 1;
    add('math', mathDifficulty(next), `${number}보다 하나 큰 수는 뭘까요?`, next, rankedDistractors(next, number, 1 + number % 3), {
      kind: 'order', pattern: 'after', level: mathLevel(next), ...(number <= 20 ? ballPicture(number) : {}), hint: '하나 더 많은 수야. 하나 더 세어 보자!'
    });
    add('math', mathDifficulty(next), `${next}보다 하나 작은 수는 뭘까요?`, number, rankedDistractors(number, next, (number + 1) % 3), {
      kind: 'order', pattern: 'before', level: mathLevel(next), ...(next <= 20 ? ballPicture(next) : {}), hint: '하나 더 적은 수야. 하나 빼고 세어 보자!'
    });
    if (number + 2 <= 100) {
      add('math', mathDifficulty(number + 2), `${numberWithJosa(number, '과', '와')} ${number + 2} 사이의 수는 뭘까요?`, next, rankedDistractors(next, number + 2, (number + 2) % 3), {
        kind: 'order', pattern: 'between', level: mathLevel(number + 2), hint: '작은 수부터 차례로 세어 보자!'
      });
    }
  }

  // 수 규칙(뛰어 세기): 일정하게 커지거나 작아지는 네 수 다음에 올 수. 수 범위마다 알맞은 뛰는 크기만 낸다.
  const PATTERN_STEPS = { 5: [1, -1], 10: [1, -1, 2, -2], 20: [1, 2, -2, 5], 50: [2, 5, 10, -10], 100: [5, 10, -5, -10] };
  for (const step of [1, -1, 2, -2, 5, -5, 10, -10]) {
    for (let start = 0; start <= 100; start++) {
      // 5씩 뛰기는 0·5·10… 에서만 시작한다(7, 12, 17… 은 5~7세에게 낯설다).
      if (Math.abs(step) === 5 && start % 5) continue;
      const terms = [0, 1, 2, 3].map(index => start + step * index);
      const answer = start + step * 4;
      const largest = Math.max(start, answer);
      if (Math.min(start, answer) < 0 || largest > 100) continue;
      const level = mathLevel(largest);
      if (!PATTERN_STEPS[level].includes(step)) continue;
      // 마지막 수를 그대로 고르는 실수를 오답에 넣고, 나머지 오답도 같은 크기로 뛴 수라 규칙을 알아야 고른다.
      const below = (step > 0 ? 1 : 0) + start % 3;
      add('math', mathDifficulty(largest), `${terms.join(', ')} 다음에 올 수는 뭘까요?`, answer, rankedDistractors(answer, terms[3], below, Math.abs(step)), {
        kind: 'pattern', pattern: 'skip', level, hint: step > 0 ? '수가 얼마씩 커지는지 살펴보자!' : '수가 얼마씩 작아지는지 살펴보자!'
      });
    }
  }

  // 가르기: 10까지는 모든 양수 조합, 20까지는 10과 몇. 그림은 알려 준 무더기와 ? 무더기로 나눈다.
  // 오답도 선택한 수 범위 안에서 고른다. 힌트에는 구할 수나 같은 수를 직접 적지 않는다.
  function addSplitting(total, part) {
    const answer = total - part;
    const level = mathLevel(total);
    const distractors = rankedDistractors(answer, part, rankTurn++ % 4).filter(value => value <= level);
    for (let value = 0; distractors.length < 3; value++) {
      if (value !== answer && !distractors.includes(value)) distractors.push(value);
    }
    add('math', mathDifficulty(total), `${numberWithJosa(total, '을', '를')} ${numberWithJosa(part, '과', '와')} 몇으로 나눌까요?`, answer, distractors, {
      kind: 'split', pattern: 'split', level, counting: { left: part, right: answer, minus: false, split: true },
      hint: total > 20 ? '한 묶음은 열 개예요. 빈칸 쪽을 세어 보세요!' : '빈칸이 있는 무더기를 하나씩 세어 보세요!'
    });
  }
  for (let total = 2; total <= 20; total++) {
    const parts = total <= 10 ? Array.from({ length: total - 1 }, (_, index) => index + 1) : [...new Set([10, total - 10])];
    for (const part of parts) addSplitting(total, part);
  }
  for (let total = 21; total <= 100; total++) {
    const tens = Math.floor(total / 10);
    const ones = total % 10;
    add('math', 2, `${total}개에는 10개 묶음이 몇 개 있을까요?`, tens, rankedDistractors(tens, ones, rankTurn++ % 4), {
      kind: 'split', pattern: 'tens', level: mathLevel(total), ...ballPicture(total), hint: '네모 상자 하나가 10개 묶음이야. 상자만 세어 보자!'
    });
    if (!ones) continue;
    add('math', 2, `${total}개에서 묶음 밖의 낱개는 몇 개일까요?`, ones, rankedDistractors(ones, tens, rankTurn++ % 4), {
      kind: 'split', pattern: 'ones', level: mathLevel(total), ...ballPicture(total), hint: '상자 밖에 따로 있는 것만 세어 보자!'
    });
  }

  // 10 만들기: 지금 있는 그림에 몇을 더하면 5·10·20·다음 몇십이 되는지.
  const makeTargets = [];
  for (let have = 1; have <= 4; have++) makeTargets.push([have, 5]);
  for (let have = 1; have <= 9; have++) makeTargets.push([have, 10]);
  for (let have = 11; have <= 19; have++) makeTargets.push([have, 20]);
  for (let have = 21; have <= 99; have++) if (have % 10) makeTargets.push([have, Math.ceil(have / 10) * 10]);
  for (const [have, target] of makeTargets) {
    const answer = target - have;
    add('math', mathDifficulty(target), `${have}에 몇을 더하면 ${numberWithJosa(target, '이', '가')} 될까요?`, answer, rankedDistractors(answer, undefined, rankTurn++ % 4), {
      kind: 'make', pattern: 'make', level: mathLevel(target), ...ballPicture(have), hint: `${target}까지 하나씩 더 세어 보자!`
    });
  }

  // 도형: 평면 도형 그림(img/art/shapes/<모양>-<색>.png, Codex 그림)을 js/learning-art.js 가 ‘빨간 세모’ 같은 이름으로 찾는다.
  // 수 범위와 상관없는 문제라 단계(level) 없이 쉬움·도전으로 고른다. 그림 이름은 화면에 글자로 나오지 않는다.
  const SHAPES = [['동그라미', 0], ['세모', 3], ['네모', 4], ['긴 네모', 4], ['별', null], ['하트', null], ['마름모', 4], ['오각형', 5]];
  const SHAPE_NAMES = SHAPES.map(([name]) => name);
  const SHAPE_COLORS = ['빨간', '파란', '노란', '초록'];
  const EASY_SHAPES = ['동그라미', '세모', '네모', '별', '하트'];
  // 네모와 긴 네모는 아이에게 같은 ‘네모’라 한 문제의 보기에 함께 두지 않는다.
  const sameFamily = (first, second) => first.endsWith('네모') && second.endsWith('네모');
  const shapeHint = '뾰족한 곳과 곧은 선을 살펴보자!';
  SHAPES.forEach(([shape, corners], shapeIndex) => {
    SHAPE_COLORS.forEach((color, colorIndex) => {
      const visual = `${color} ${shape}`;
      // 이름: 긴 네모도 ‘네모’라 이름 문제에서는 뺀다.
      if (shape !== '긴 네모') {
        const easy = EASY_SHAPES.includes(shape);
        const pool = (easy ? EASY_SHAPES : SHAPE_NAMES.filter(name => name !== '긴 네모')).filter(name => name !== shape);
        add('math', easy ? 1 : 2, '이 모양의 이름은 뭘까요?', shape, neighbors(pool, colorIndex, [0, 1, 2]), { kind: 'shape', pattern: 'shape-name', visual, hint: shapeHint });
      }
      // 꼭짓점·곧은 선 수: 별·하트는 아이마다 세는 법이 달라 뺀다.
      if (corners !== null) {
        add('math', 2, '이 모양에서 뾰족한 곳은 몇 개일까요?', corners, rankedDistractors(corners, corners + 1, rankTurn++ % 4), { kind: 'shape', pattern: 'shape-corners', visual, hint: '뾰족한 곳을 손가락으로 짚으며 세어 보자!' });
        add('math', 2, '이 모양에서 곧은 선은 몇 개일까요?', corners, rankedDistractors(corners, corners - 1, rankTurn++ % 4), { kind: 'shape', pattern: 'shape-sides', visual, hint: '곧은 선을 하나씩 따라가며 세어 보자!' });
      }
      // 같은 모양 찾기: 정답은 색만 다른 같은 모양, 오답은 문제와 같은 색의 다른 모양(색에 끌리지 않고 모양을 보게).
      const otherColor = SHAPE_COLORS[(colorIndex + 1) % SHAPE_COLORS.length];
      const lures = SHAPE_NAMES.filter(name => name !== shape && !sameFamily(name, shape));
      add('math', 1, '이 모양과 같은 모양은 뭘까요?', `${otherColor} ${shape}`, neighbors(lures, shapeIndex + colorIndex, [0, 2, 4]).map(name => `${color} ${name}`), {
        kind: 'shape', pattern: 'shape-same', visual, hint: '색은 달라도 모양이 같으면 돼!', silentOptions: true
      });
    });
  });
  // 모양 규칙: AB·AAB·ABB·ABC 로 늘어놓은 모양 다음에 올 모양. 모양마다 색도 달라 구별하기 쉽다.
  const SHAPE_PATTERNS = [['AB', [0, 1, 0, 1], 0], ['AAB', [0, 0, 1, 0, 0], 1], ['ABB', [0, 1, 1, 0, 1], 1], ['ABC', [0, 1, 2, 0, 1], 2]];
  SHAPE_NAMES.forEach((_, shapeIndex) => {
    SHAPE_PATTERNS.forEach(([name, order, answerIndex], patternIndex) => {
      const shapeAt = offset => SHAPE_NAMES[(shapeIndex + offset) % SHAPE_NAMES.length];
      const items = [shapeAt(0), shapeAt(3), shapeAt(5), shapeAt(6)]
        .map((shape, index) => `${SHAPE_COLORS[(shapeIndex + patternIndex + index) % SHAPE_COLORS.length]} ${shape}`);
      const answer = items[answerIndex];
      add('math', name === 'AB' ? 1 : 2, '다음에 올 모양은 뭘까요?', answer, items.filter(item => item !== answer), {
        kind: 'shape', pattern: 'shape-next', visual: [...order.map(index => items[index]), '?'].join(', '), hint: name === 'ABC' ? '세 가지 모양이 차례로 되풀이돼!' : '어떤 모양이 되풀이되는지 살펴보자!'
      });
    });
  });

  // 같다·다르다(2026-11-13 사용자: 「보기의 그림과 같은 그림·다른 그림을 골라 달라」). 문제 칸에 그림 하나, 보기 넷은 그림만.
  // 그림 값: ‘pokemon:25’(PokeAPI 3D 앞모습 img/model/front)·‘learn:사과’(ARASAAC)·‘shape:빨간 세모’(도형). 같은 그림 여러 장은
  // ‘#1’·‘#2’ 로만 구별해 같은 파일을 같은 크기로 그린다(js/learning-art.js tokenPicture). 정답 판정은 지금처럼 보기 문자열.
  // 같은 그림: 문제 그림과 같은 파일이 보기에 하나. 다른 그림: 문제 그림과 같은 파일 셋 + 다른 파일 하나(답).
  // 쉬움은 확 다른 그림, 도전은 닮은 그림(같은 진화 줄·같은 색·같은 모양). 포켓몬 위주(8), 낱말 그림(3)·도형(3)을 섞는다.
  const SAME_EASY_POKEMON = [25, 1, 4, 7, 39, 143, 92, 133, 175, 54];
  const SAME_LOOKALIKES = [
    [25, 26, 172, 417], [133, 134, 135, 136, 196, 470, 471], [1, 2, 152, 153], [4, 5, 155, 390],
    [7, 8, 258, 393], [39, 40, 174, 35], [183, 184, 298, 60]
  ];
  const SAME_EASY_WORDS = ['사과', '자동차', '고양이', '우산', '공', '책', '나무', '물고기'];
  const SAME_WORD_LOOKALIKES = [['사과', '토마토', '딸기', '복숭아'], ['귤', '오렌지', '레몬', '복숭아'], ['운동화', '실내화', '슬리퍼', '장화']];
  const pokemonPicture = id => `pokemon:${id}`, wordPicture = word => `learn:${word}`, shapeToken = shape => `shape:${shape}`;
  // [문제 그림, 다른 보기 셋] — 같은 그림 고르기.
  const findSame = [
    ...SAME_EASY_POKEMON.slice(0, 8).map((id, index) => [1, pokemonPicture(id), [1, 3, 5].map(step => pokemonPicture(SAME_EASY_POKEMON[(index + step) % SAME_EASY_POKEMON.length]))]),
    ...SAME_EASY_WORDS.slice(0, 3).map((word, index) => [1, wordPicture(word), [2, 4, 6].map(step => wordPicture(SAME_EASY_WORDS[(index + step) % SAME_EASY_WORDS.length]))]),
    [1, shapeToken('빨간 동그라미'), ['파란 세모', '노란 별', '초록 하트'].map(shapeToken)],
    [1, shapeToken('노란 별'), ['빨간 하트', '초록 세모', '파란 동그라미'].map(shapeToken)],
    [1, shapeToken('초록 하트'), ['노란 동그라미', '빨간 세모', '파란 별'].map(shapeToken)],
    // 도전: 닮은 무리에서 둘째 그림(진화 줄·같은 색)과 나머지 셋. 이브이 무리는 둘(둘째·다섯째).
    ...[...SAME_LOOKALIKES.map(group => group[1]), 196].map(id => {
      const group = SAME_LOOKALIKES.find(members => members.includes(id));
      return [2, pokemonPicture(id), group.filter(member => member !== id).slice(0, 3).map(pokemonPicture)];
    }),
    ...SAME_WORD_LOOKALIKES.map(group => [2, wordPicture(group[1]), group.filter((_, index) => index !== 1).map(wordPicture)]),
    // 도형 도전: 같은 모양 다른 색, 같은 색 닮은 모양이 섞인다.
    [2, shapeToken('빨간 세모'), ['파란 세모', '빨간 마름모', '노란 세모'].map(shapeToken)],
    [2, shapeToken('파란 네모'), ['파란 긴 네모', '초록 네모', '파란 마름모'].map(shapeToken)],
    [2, shapeToken('노란 오각형'), ['노란 동그라미', '빨간 오각형', '초록 오각형'].map(shapeToken)]
  ];
  // [문제 그림, 다른 그림 하나(답)] — 다른 그림 고르기. 보기는 문제 그림 셋 + 답.
  const findOdd = [
    ...SAME_EASY_POKEMON.slice(0, 8).map((id, index) => [1, pokemonPicture(id), pokemonPicture(SAME_EASY_POKEMON[(index + 5) % SAME_EASY_POKEMON.length])]),
    ...SAME_EASY_WORDS.slice(3, 6).map((word, index) => [1, wordPicture(word), wordPicture(SAME_EASY_WORDS[(index + 6) % SAME_EASY_WORDS.length])]),
    [1, shapeToken('파란 세모'), shapeToken('노란 하트')],
    [1, shapeToken('빨간 별'), shapeToken('초록 동그라미')],
    [1, shapeToken('노란 동그라미'), shapeToken('빨간 세모')],
    // 도전: 닮은 무리의 셋째·넷째(이브이 무리는 리피아·글레이시아도).
    ...[...SAME_LOOKALIKES.map(group => [group[2], group[3]]), [470, 471]].map(([id, odd]) => [2, pokemonPicture(id), pokemonPicture(odd)]),
    ...SAME_WORD_LOOKALIKES.map(group => [2, wordPicture(group[0]), wordPicture(group[1])]),
    [2, shapeToken('빨간 네모'), shapeToken('빨간 긴 네모')],
    [2, shapeToken('파란 별'), shapeToken('노란 별')],
    [2, shapeToken('초록 동그라미'), shapeToken('초록 오각형')]
  ];
  findSame.forEach(([difficulty, picture, others]) => add('math', difficulty, '이 그림과 똑같은 그림은 뭘까요?', picture, others, {
    kind: 'same', pattern: 'same-picture', visual: picture, hint: '한 군데씩 꼼꼼히 견주어 보자!', silentOptions: true
  }));
  findOdd.forEach(([difficulty, picture, odd]) => add('math', difficulty, '이 그림과 다른 그림은 뭘까요?', odd, [1, 2, 3].map(copy => `${picture}#${copy}`), {
    kind: 'same', pattern: 'odd-picture', visual: picture, hint: '셋은 똑같아. 하나만 다른 곳이 있어!', silentOptions: true
  }));
  // 양쪽 수를 같게: 두 무더기(20까지, 1~4개 차이)에서 적은 쪽에 몇 개를 더 놓아야 같아지는지.
  for (let big = 2; big <= 20; big++) {
    for (const gap of [1, 2, 3, 4]) {
      const small = big - gap;
      if (small < 1) continue;
      const [left, right] = (big + gap) % 2 ? [big, small] : [small, big];
      add('math', mathDifficulty(big), '양쪽 수가 같아지려면 적은 쪽에 몇 개 더 놓아야 할까요?', gap, rankedDistractors(gap, null, rankTurn++ % 4), {
        kind: 'same', pattern: 'even-up', level: mathLevel(big), counting: { left, right, minus: false, versus: true }, hint: '양쪽을 하나씩 짝지어 보자. 짝이 없는 게 몇 개야?'
      });
    }
  }

  const wordPictures = [
    ['🍎', '사과', '바나나', '포도', '수박'], ['🍌', '바나나', '사과', '딸기', '배'],
    ['🍇', '포도', '수박', '귤', '복숭아'], ['🍉', '수박', '참외', '포도', '사과'],
    ['🍓', '딸기', '바나나', '수박', '감'], ['🐶', '강아지', '고양이', '토끼', '돼지'],
    ['🐱', '고양이', '강아지', '소', '양'], ['🐰', '토끼', '고양이', '말', '오리'],
    ['🐘', '코끼리', '기린', '사자', '호랑이'], ['🦒', '기린', '코끼리', '얼룩말', '곰'],
    ['🐸', '개구리', '물고기', '거북이', '달팽이'], ['🦋', '나비', '개미', '벌', '잠자리'],
    ['🐝', '벌', '나비', '무당벌레', '개미'], ['🐢', '거북이', '토끼', '물고기', '뱀'],
    ['🚗', '자동차', '비행기', '배', '기차'], ['✈️', '비행기', '자전거', '자동차', '배'],
    ['🚲', '자전거', '기차', '버스', '비행기'], ['🚂', '기차', '배', '자전거', '자동차'],
    ['🌳', '나무', '꽃', '풀', '돌'], ['🌻', '해바라기', '장미', '민들레', '튤립'],
    ['☂️', '우산', '모자', '가방', '신발'], ['👟', '신발', '장갑', '양말', '모자'],
    ['🎈', '풍선', '공', '인형', '로봇'], ['📚', '책', '연필', '가위', '시계']
  ];
  // 한글 단계: 1 자음, 2 모음, 3 글자(받침 없음), 4 받침 글자, 5 통글자, 6 낱말.
  const KOREAN_LEVELS = ['자음', '모음', '글자', '받침', '통글자', '낱말', '문장'];
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function syllable(first, vowel, final = '') {
    return String.fromCharCode(0xAC00 + (CHO.indexOf(first) * 21 + JUNG.indexOf(vowel)) * 28 + JONG.indexOf(final));
  }

  const basicConsonants = [
    ['ㄱ', '기역'], ['ㄴ', '니은'], ['ㄷ', '디귿'], ['ㄹ', '리을'], ['ㅁ', '미음'], ['ㅂ', '비읍'], ['ㅅ', '시옷'],
    ['ㅇ', '이응'], ['ㅈ', '지읒'], ['ㅊ', '치읓'], ['ㅋ', '키읔'], ['ㅌ', '티읕'], ['ㅍ', '피읖'], ['ㅎ', '히읗']
  ];
  const consonantLetters = basicConsonants.map(([letter]) => letter);
  const consonantNames = basicConsonants.map(([, name]) => name);
  basicConsonants.forEach(([letter, name], index) => {
    const asked = shown => `‘${shown}’은 어느 글자일까요?`;
    add('korean', 1, asked(hide(name)), letter, neighbors(consonantLetters, index, [1, 5, 9]), { pattern: 'consonant-pick', level: 1, silentOptions: true, listen: name, spoken: asked(name) });
    add('korean', 1, '이 글자의 이름은?', name, neighbors(consonantNames, index, [2, 6, 11]), { pattern: 'consonant-name', level: 1, visual: letter });
    add('korean', 1, `‘${syllable(letter, 'ㅏ')}’에 들어 있는 자음은?`, letter, neighbors(consonantLetters, index, [3, 7, 10]), { pattern: 'consonant-in-syllable', level: 1, visual: syllable(letter, 'ㅏ'), silentOptions: true });
  });

  const basicVowels = [['ㅏ', '아'], ['ㅑ', '야'], ['ㅓ', '어'], ['ㅕ', '여'], ['ㅗ', '오'], ['ㅛ', '요'], ['ㅜ', '우'], ['ㅠ', '유'], ['ㅡ', '으'], ['ㅣ', '이']];
  const vowelLetters = basicVowels.map(([letter]) => letter);
  const vowelSounds = basicVowels.map(([, sound]) => sound);
  basicVowels.forEach(([letter, sound], index) => {
    const asked = shown => `‘${shown}’ 소리가 나는 글자는?`;
    add('korean', 1, asked(hide(sound)), letter, neighbors(vowelLetters, index, [1, 4, 7]), { pattern: 'vowel-sound-pick', level: 2, silentOptions: true, listen: sound, spoken: asked(sound) });
    add('korean', 1, '이 글자는 어떤 소리가 날까요?', sound, neighbors(vowelSounds, index, [2, 5, 8]), { pattern: 'vowel-sound', level: 2, visual: letter });
    for (const first of ['ㄴ', 'ㅁ']) {
      add('korean', 1, `‘${syllable(first, letter)}’에 들어 있는 모음은?`, letter, neighbors(vowelLetters, index, [3, 6, 9]), { pattern: 'vowel-in-syllable', level: 2, visual: syllable(first, letter), silentOptions: true });
    }
  });

  const easyVowels = ['ㅏ', 'ㅗ', 'ㅜ', 'ㅣ'];
  consonantLetters.forEach((first, index) => {
    easyVowels.forEach((vowel, vowelIndex) => {
      const answer = syllable(first, vowel);
      const others = [
        syllable(first, easyVowels[(vowelIndex + 1) % 4]),
        syllable(consonantLetters[(index + 3) % 14], vowel),
        syllable(consonantLetters[(index + 8) % 14], easyVowels[(vowelIndex + 2) % 4])
      ];
      add('korean', 1, `${first} + ${vowel} = 어떤 글자일까요?`, answer, others, { pattern: 'syllable-join', level: 3, silentOptions: true, spoken: `${first} 더하기 ${vowel}는 어떤 글자일까요?` });
    });
    const heard = syllable(first, 'ㅏ');
    const asked = shown => `‘${shown}’는 어느 글자일까요?`;
    add('korean', 1, asked(hide(heard)), heard, neighbors(consonantLetters, index, [2, 6, 11]).map(other => syllable(other, 'ㅏ')), { pattern: 'syllable-pick', level: 3, silentOptions: true, listen: heard, spoken: asked(heard) });
  });

  const easyFinals = ['ㄱ', 'ㄴ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅇ'];
  ['ㄱ', 'ㄴ', 'ㄷ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ'].forEach(first => {
    const base = syllable(first, 'ㅏ');
    easyFinals.forEach((final, finalIndex) => {
      // 읽기: 모음 이름(아·오…)은 받침이 없어 「는」, 자음 이름(기역·니은…)은 받침이 있어 「은」.
      add('korean', 2, `${base} + ${final} = 어떤 글자일까요?`, syllable(first, 'ㅏ', final), neighbors(easyFinals, finalIndex, [1, 3, 4]).map(other => syllable(first, 'ㅏ', other)), { pattern: 'final-join', level: 4, silentOptions: true, spoken: `${base} 더하기 ${final}은 어떤 글자일까요?` });
    });
  });

  wordPictures.forEach(([visual, answer, ...others]) => add('korean', 2, '이건 뭘까요?', answer, others, { pattern: 'picture-word', visual, level: 5, silentOptions: true }));
  wordPictures.forEach(([visual, word], index) => {
    // 한 글자 낱말(벌·책)은 첫 글자가 낱말 자체라 묻지 않는다.
    if (word.length < 2) return;
    // 강아지 그림은 「개」라고도 부르므로 「개」는 오답에 두지 않는다(낱말을 보이지도 읽지도 않고 그림만 보고 풀어 답이 둘이 된다).
    const otherName = { '강아지': '개' }[word];
    const others = neighbors(wordPictures, index, [5, 11, 17]).map(([, other]) => other[0]).filter(letter => letter !== word[0] && letter !== otherName);
    const spare = ['고', '마', '두', '치'].filter(letter => letter !== word[0] && !others.includes(letter));
    // 낱말을 글로 보이면 첫 글자를 그대로 베끼므로 그림만 보인다(2026-12-13 세미 님 「그림의 첫글자는 뭘까?」). 읽어 주는 말도 이 문구다.
    // 듣기 문제(listen)가 아니라서 소리가 꺼져 있어도 나온다.
    add('korean', 2, '그림의 첫 글자는?', word[0], [...new Set(others), ...spare].slice(0, 3), { pattern: 'first-letter', visual, level: 6, silentOptions: true });
  });

  const spellings = [
    ['하늘', '하눌', '허늘', '하닐'], ['나무', '너무', '나모', '누무'],
    ['바다', '버다', '바더', '바두'], ['토끼', '토기', '도끼', '토키'],
    ['사과', '사꽈', '사고', '서과'], ['우유', '우요', '오유', '유우'],
    ['모자', '모저', '무자', '모조'], ['가방', '가밧', '거방', '가뱅'],
    ['학교', '학고', '하교', '학쿄'], ['친구', '친고', '칭구', '친쿠'],
    ['연필', '연피', '염필', '연풀'], ['공책', '공착', '곰책', '공채'],
    ['꽃', '꽁', '꼭', '꼴'], ['눈사람', '눈사랑', '눈서람', '눈사남'],
    ['수박', '수밥', '수팍', '수빡'], ['별', '벌', '볕', '벨'],
    ['장갑', '장감', '장갖', '장각'], ['양말', '양마', '양망', '양멀'],
    ['달팽이', '달팡이', '달팽히', '달퐁이'], ['병아리', '벙아리', '병아니', '병어리'],
    ['고구마', '고구머', '고쿠마', '거구마'], ['감자', '강자', '감저', '감조'],
    ['시계', '시겨', '서계', '시께'], ['바람', '바랑', '버람', '바럼']
  ];
  // 낱말을 글로 보이면 같은 모양을 찾기만 하면 되므로 그림을 보고 바르게 쓴 낱말을 고른다(2026-12-13). 오답에 바르게 쓴 다른 낱말(너무·도끼·벌)이
  // 있어 그림을 알아봐야 답이 하나다. 오답은 정답과 소리가 달라야 한다(꼿·시게처럼 소리가 같으면 7세가 그림 이름만으로 고를 수 없다,
  // .test/answer-not-shown.test.mjs 가 받침 대표음·ㅐ=ㅔ 로 견준다). 오답 자리와 개수는 그대로 둬 id 가 바뀌지 않는다.
  spellings.forEach(([answer, ...others]) => add('korean', 2, '그림을 보고, 바르게 쓴 낱말을 골라요.', answer, others, { pattern: 'spelling', level: 5, visual: `learn:${answer}`, silentOptions: true }));

  const finalSounds = [
    ['곰', 'ㅁ'], ['산', 'ㄴ'], ['달', 'ㄹ'], ['밥', 'ㅂ'], ['책', 'ㄱ'], ['공', 'ㅇ'],
    ['문', 'ㄴ'], ['물', 'ㄹ'], ['봄', 'ㅁ'], ['집', 'ㅂ'], ['떡', 'ㄱ'], ['강', 'ㅇ'],
    ['별', 'ㄹ'], ['밤', 'ㅁ'], ['손', 'ㄴ'], ['옷', 'ㅅ'], ['꽃', 'ㅊ'], ['낮', 'ㅈ'],
    ['숲', 'ㅍ'], ['밭', 'ㅌ']
  ];
  const consonants = ['ㄱ', 'ㄴ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅌ', 'ㅍ'];
  finalSounds.forEach(([word, answer], index) => {
    const others = consonants.filter(c => c !== answer);
    const start = index % (others.length - 2);
    add('korean', 2, `‘${word}’의 받침은?`, answer, others.slice(start, start + 3), { pattern: 'final-of', level: 4, visual: word, silentOptions: true });
  });

  const koreanSentences = [
    ['금붕어는 어디에서 헤엄칠까요?', '물', '하늘', '모래', '불'],
    ['‘차갑다’와 반대인 낱말은?', '뜨겁다', '작다', '빠르다', '높다'],
    ['‘크다’와 반대인 낱말은?', '작다', '길다', '밝다', '무겁다'],
    ['‘길다’와 반대인 낱말은?', '짧다', '많다', '넓다', '깊다'],
    ['‘빠르다’와 반대인 낱말은?', '느리다', '가깝다', '높다', '무겁다'],
    ['‘밝다’와 반대인 낱말은?', '어둡다', '가볍다', '작다', '얇다'],
    ['‘높다’와 반대인 낱말은?', '낮다', '넓다', '길다', '뜨겁다'],
    ['‘많다’와 반대인 낱말은?', '적다', '크다', '예쁘다', '멀다'],
    ['‘무겁다’와 반대인 낱말은?', '가볍다', '느리다', '춥다', '어둡다'],
    ['‘열다’와 반대인 낱말은?', '닫다', '걷다', '먹다', '뛰다'],
    ['‘웃다’와 반대인 낱말은?', '울다', '앉다', '읽다', '자다'],
    ['‘앉다’와 반대인 낱말은?', '서다', '웃다', '보다', '듣다'],
    ['‘안’과 반대인 낱말은?', '밖', '위', '앞', '옆'],
    ['‘앞’과 반대인 낱말은?', '뒤', '위', '안', '옆'],
    ['‘위’와 반대인 낱말은?', '아래', '안', '뒤', '옆'],
    ['새는 하늘에서 어떻게 움직일까요?', '날아', '읽어', '먹어', '입어'],
    ['책을 볼 때 쓰는 말은?', '읽어', '입어', '신어', '마셔'],
    ['물을 먹을 때 쓰는 말은?', '마셔', '신어', '읽어', '입어'],
    ['옷을 몸에 걸칠 때 쓰는 말은?', '입어', '읽어', '마셔', '타'],
    ['신발에 발을 쏙 넣는 걸 뭐라고 할까요?', '신어', '먹어', '읽어', '씻어']
  ];
  koreanSentences.forEach(([prompt, answer, ...others]) => add('korean', 2, prompt, answer, others, { pattern: 'sentence-word', level: 6 }));

  const englishWords = [
    ['🍎', 'apple'], ['🍌', 'banana'], ['🍇', 'grape'], ['🍊', 'orange'], ['🍋', 'lemon'],
    ['🍓', 'strawberry'], ['🍉', 'watermelon'], ['🍑', 'peach'], ['🐱', 'cat'], ['🐶', 'dog'],
    ['🐷', 'pig'], ['🐮', 'cow'], ['🐴', 'horse'], ['🐑', 'sheep'], ['🐰', 'rabbit'],
    ['🐻', 'bear'], ['🦁', 'lion'], ['🐯', 'tiger'], ['🐘', 'elephant'], ['🦒', 'giraffe'],
    ['🐸', 'frog'], ['🐟', 'fish'], ['🐦', 'bird'], ['🦆', 'duck'], ['🐢', 'turtle'],
    ['🐜', 'ant'], ['🐝', 'bee'], ['🦋', 'butterfly'], ['☀️', 'sun'], ['🌙', 'moon'],
    ['⭐', 'star'], ['🌳', 'tree'], ['🌸', 'flower'], ['🚗', 'car'], ['🚌', 'bus'],
    ['🚂', 'train'], ['⛵', 'boat'], ['📖', 'book'], ['✏️', 'pencil'], ['🎩', 'hat'],
    ['🛏️', 'bed'], ['🪑', 'chair'], ['⚽', 'ball'], ['🥛', 'milk'], ['🥚', 'egg'],
    ['🍞', 'bread'], ['🧀', 'cheese'], ['🍰', 'cake'], ['🍕', 'pizza'], ['🧦', 'socks']
  ];
  englishWords.forEach(([visual, answer], index) => {
    const others = [1, 7, 17].map(offset => englishWords[(index + offset) % englishWords.length][1]);
    add('english', 2, '이건 영어로 뭘까요?', answer, others, { pattern: 'picture-english', visual, level: 3 });
  });
  // 따라 쓰기: 옅게 보이는 글자 위를 손가락으로 따라 쓰고 채점한다(js/tracing.js). 보기는 없다.
  const TRACE_HINT = '연한 글자를 천천히 따라 써 보자!';
  // 목적격 조사. 한글은 받침, 영어는 마지막 글자 이름(엘·엠·엔·알만 받침)으로 고른다.
  function objectJosa(word) {
    const last = word.at(-1);
    const code = last.charCodeAt(0);
    const batchim = code >= 0xAC00 && code <= 0xD7A3 ? (code - 0xAC00) % 28 !== 0 : /[LMNR]/i.test(last);
    return batchim ? '을' : '를';
  }
  // 영어 단계: 1 알파벳, 2 파닉스(첫 글자), 3 단어.
  const ENGLISH_LEVELS = ['알파벳', '파닉스', '단어', '문장'];
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  [...alphabet].forEach((letter, index) => {
    const lower = letter.toLowerCase();
    const otherLower = [1, 6, 11].map(offset => alphabet[(index + offset) % 26].toLowerCase());
    add('english', 1, `대문자 ${letter}의 소문자는?`, lower, otherLower, { pattern: 'lowercase', visual: letter, level: 1, silentOptions: true });
    const otherUpper = [1, 8, 17].map(offset => alphabet[(index + offset) % 26]);
    add('english', 1, `${letter}${objectJosa(letter)} 따라 써 볼까?`, letter, [], { pattern: 'trace-letter', visual: letter, trace: letter, level: 1, hint: TRACE_HINT });
  });
  englishWords.forEach(([visual, word]) => {
    const answer = word[0].toUpperCase();
    const start = alphabet.indexOf(answer);
    // 소리가 같은 글자(cat 의 C 와 K, giraffe 의 G 와 J)는 듣고 고르면 정답이 둘이 되므로 오답에서 뺀다.
    const soundAlike = { C: 'K', K: 'C', G: 'J', J: 'G' }[answer];
    const others = [3, 8, 17, 5].map(offset => alphabet[(start + offset) % 26]).filter(letter => letter !== soundAlike).slice(0, 3);
    // 1.6.0: 낱말을 글자로 보여 주면 소리 없이 베껴 맞히므로 영어 음성으로 들려준다(listen, js/narration.js). 영어 음성이 없거나
    // 소리가 꺼져 있으면 내지 않는다(pick·placement 의 canListen). id 는 그대로.
    add('english', 2, '잘 듣고, 맨 앞 영어 글자를 골라요.', answer, others, { pattern: 'listen-first-letter', visual, level: 2, silentOptions: true, listen: word });
  });

  // 낱말 따라 쓰기: 영어는 2~4글자 단어(단어 단계), 한글은 1~2글자 낱말(1글자는 통글자, 2글자는 낱말 단계).
  englishWords.filter(([, word]) => word.length >= 2 && word.length <= 4).forEach(([visual, word]) => {
    // 영어 단어는 읽는 소리에 따라 조사가 달라(bear 베어를, book 북을) 글자로 정할 수 없으니 조사를 붙이지 않는다.
    add('english', 2, `‘${word}’ 따라 써 볼까?`, word, [], { pattern: 'trace-word', visual, trace: word, level: 3, hint: TRACE_HINT });
  });
  wordPictures.filter(([, word]) => word.length <= 2).forEach(([visual, word]) => {
    add('korean', 2, `‘${word}’${objectJosa(word)} 따라 써 볼까?`, word, [], { pattern: 'trace-word', visual, trace: word, level: word.length === 1 ? 5 : 6, hint: TRACE_HINT });
  });

  const riddles = [
    ['다리는 네 개지만 걸을 수 없고, 밥그릇을 올려놓아요.', '식탁', '강아지', '고양이', '토끼'],
    ['밤하늘에서 반짝이고, 해처럼 스스로 빛나는 먼 친구예요.', '별', '구름', '무지개', '비'],
    ['비 오는 날 머리 위에 펴서 비를 막아요.', '우산', '부채', '돋보기', '가위'],
    ['몸에 숫자가 있고, 똑딱똑딱 시간을 알려 줘요.', '시계', '냉장고', '의자', '가위'],
    ['이를 깨끗하게 닦을 때 치약과 함께 써요.', '칫솔', '빗', '연필', '수건'],
    ['엉킨 머리카락을 쓱쓱 풀어 줘요.', '빗', '포크', '칫솔', '숟가락'],
    ['종이에 글씨를 쓰고, 지우개로 지울 수 있어요.', '연필', '젓가락', '빗', '숟가락'],
    ['종이를 싹둑싹둑 오릴 때 써요.', '가위', '빗', '자', '지우개'],
    ['틀리게 쓴 연필 글씨를 싹싹 없애 줘요.', '지우개', '가위', '색종이', '자'],
    ['편지를 넣으면 멀리 있는 사람에게 보내 주는 빨간 상자예요.', '우체통', '냉장고', '세탁기', '옷장'],
    ['여름에 켜면 날개가 돌아가고 바람이 나와요.', '선풍기', '난로', '밥솥', '전등'],
    ['추운 날 손에 끼는 옷이에요.', '장갑', '양말', '모자', '목도리'],
    ['신발을 신기 전에 발에 신어요.', '양말', '장갑', '모자', '목도리'],
    ['머리에 써서 햇빛을 가려요.', '모자', '양말', '장갑', '운동화'],
    ['추운 날 둘둘 감아서 찬바람을 막아요.', '목도리', '모자', '장갑', '양말'],
    ['많은 사람이 타고 정류장에서 서는 큰 자동차예요.', '버스', '자전거', '썰매', '오토바이'],
    // 보기 그림이 붙는 문제에는 '배' 대신 '돛단배'(낱말 그림표의 '배'는 과일 배 그림).
    ['여러 칸이 길게 이어져 철길 위를 달려요.', '기차', '자동차', '비행기', '돛단배'],
    ['큰 날개가 있고 사람을 태워 하늘을 날아요.', '비행기', '돛단배', '버스', '기차'],
    ['등에 딱딱한 집을 지고 천천히 걷는 동물이에요.', '거북이', '나비', '물고기', '토끼'],
    ['목이 아주 길어 높은 곳의 나뭇잎을 먹는 동물이에요.', '기린', '코끼리', '돼지', '토끼'],
    ['몸집이 아주 크고, 귀가 부채처럼 펄럭이는 회색 동물이에요.', '코끼리', '기린', '사슴', '양'],
    ['물가에 살고, 뒷다리로 폴짝폴짝 뛰는 초록 동물이에요.', '개구리', '토끼', '참새', '물고기'],
    ['알에서 나오고, 삐약삐약 우는 아기 닭이에요.', '병아리', '송아지', '강아지', '새끼 고양이'],
    ['꿀꿀 울고 코가 동그란 동물이에요.', '돼지', '소', '양', '말'],
    ['하얀 털이 복슬복슬하고 매애 우는 동물이에요.', '양', '소', '말', '돼지'],
    ['뜨거운 음식을 입으로 후후 불어. 왜 그럴까요?', '식히려고', '더 뜨겁게 하려고', '색을 바꾸려고', '그릇을 키우려고'],
    ['비가 그친 뒤 하늘에 여러 색으로 휘어져 보여요.', '무지개', '눈사람', '번개', '고드름'],
    ['겨울에 동글동글 굴려 만들고 당근 코를 달아 줘요.', '눈사람', '모래', '낙엽', '씨앗'],
    ['너무 더운 곳에 두면 물로 변하는 차가운 것이에요.', '얼음', '돌', '나무', '모래'],
    ['꽃에 찾아와 꽃가루를 옮기는 줄무늬 곤충이에요.', '벌', '개미', '달팽이', '지렁이']
  ];
  riddles.forEach(([prompt, answer, ...others], index) => add('creative', index < 16 ? 1 : 2, prompt, answer, others, { pattern: 'riddle' }));

  const groups = [
    ['과일', '사과', '당근', '감자', '양파'], ['채소', '당근', '포도', '귤', '사과'],
    ['바다에 사는 동물', '고래', '사자', '토끼', '말'], ['곤충', '나비', '거북이', '고양이', '참새'],
    ['알을 낳는 동물', '닭', '강아지', '소', '말'], ['네 발로 걷는 동물', '고양이', '물고기', '참새', '나비'],
    ['하늘을 나는 동물', '참새', '거북이', '고양이', '소'], ['땅속에서 자라는 채소', '감자', '오이', '토마토', '가지'],
    ['학교에서 글씨 쓸 때 쓰는 물건', '연필', '숟가락', '양말', '비누'], ['손을 씻을 때 쓰는 물건', '비누', '테이프', '연필', '색종이'],
    ['앞을 보는 데 쓰는 몸의 부분', '눈', '귀', '코', '입'], ['소리를 듣는 데 쓰는 몸의 부분', '귀', '눈', '코', '손'],
    ['냄새를 맡는 데 쓰는 몸의 부분', '코', '귀', '눈', '발'], ['음식을 씹는 데 쓰는 몸의 부분', '이', '귀', '코', '눈'],
    ['타고 다니는 물건', '자전거', '냉장고', '책상', '책'], ['음식을 넣어 두면 차갑게 해 주는 물건', '냉장고', '세탁기', '밥솥', '난로'],
    ['빨래할 때 쓰는 물건', '세탁기', '전자레인지', '냉장고', '청소기'], ['어두운 방을 밝히는 물건', '전등', '선풍기', '의자', '이불'],
    ['둥근 모양의 물건', '공', '책', '자', '상자'],
    ['겨울에 필요한 따뜻한 옷', '두꺼운 외투', '수영복', '반바지', '민소매'], ['바다에서 헤엄칠 때 입는 옷', '수영복', '겨울 외투', '비옷', '잠옷'],
    ['비 오는 날 신는 신발', '장화', '실내화', '슬리퍼', '발레화'], ['길을 건널 때 빨간 신호등이면 할 일', '멈춰', '뛰어 건너', '차도로 가', '눈을 감아']
  ];
  groups.forEach(([group, answer, ...others], index) => add('creative', index < 12 ? 1 : 2, `${group}을 골라요.`, answer, others, { pattern: 'group' }));

  const relationships = [
    ['새는 둥지에 살아. 꿀을 모으는 곤충은 어디에 살까요?', '벌집', '어항', '새장', '마구간'],
    ['물고기는 지느러미로 헤엄쳐. 새는 무엇으로 날아갈까요?', '날개', '바퀴', '뿌리', '집게'],
    ['손에는 장갑, 발에는 무엇을 신을까요?', '양말', '모자', '목도리', '안경'],
    ['머리에는 모자, 눈에는 무엇을 쓸까요?', '안경', '장화', '장갑', '양말'],
    ['밥은 숟가락으로 먹어. 국수는 무엇으로 집어 먹을까요?', '젓가락', '접시', '국자', '컵'],
    ['그림은 연필로 그리고, 종이는 무엇으로 자를까요?', '가위', '지우개', '색종이', '테이프'],
    ['여름에는 덥고, 겨울에는 어떨까요?', '추워', '똑같이 더워', '언제나 비가 와', '언제나 꽃이 펴'],
    ['아침에는 해가 뜨고, 저녁에는 해가 어떻게 될까요?', '져', '두 개가 돼', '커져', '파래져'],
    ['씨앗에 물을 주고 기다리면 무엇이 자라 나올까요?', '싹', '자동차', '구름', '돌'],
    ['물을 냉동실에 넣어 두면 무엇이 될까요?', '얼음', '불', '바람', '솜'],
    ['개구리가 되기 전, 꼬리로 헤엄치는 건 뭘까요?', '올챙이', '병아리', '송아지', '강아지'],
    ['개는 멍멍, 고양이는 어떻게 울까요?', '야옹', '꿀꿀', '매애', '음매'],
    ['닭은 꼬끼오, 소는 어떻게 울까요?', '음매', '야옹', '멍멍', '짹짹'],
    ['비누는 손을 깨끗하게 해 줘. 지우개는 무엇을 없애 줄까요?', '연필 자국', '발자국', '무지개', '신발'],
    ['뜨거운 물은 식히고, 추울 때는 몸을 어떻게 할까요?', '따뜻하게 해', '더 차갑게 해', '물에 넣어', '얼음에 앉아'],
    ['꽃은 꽃병에, 금붕어는 어디에서 키울까요?', '어항', '세탁기', '냄비', '새장'],
    ['양말은 서랍에 넣어 둬. 우유를 차갑게 두려면 어디에 넣을까요?', '냉장고', '어항', '옷장', '책장'],
    ['밥을 먹기 전 손을 씻고, 먹은 뒤에는 무엇을 닦을까요?', '이', '신발', '창문', '바퀴'],
    ['비가 오면 땅이 젖고, 해가 나면 젖은 땅은 어떻게 될까요?', '말라', '계속 더 젖어', '얼음이 돼', '사라져']
  ];
  relationships.forEach(([prompt, answer, ...others]) => add('creative', 2, prompt, answer, others, { pattern: 'relationship' }));

  // 되풀이 규칙: 그림이 있는 낱말은 문제 줄을 그림 줄(js/learning-art.js, 끝 ?는 빈칸)로 보여 주고 질문은 짧게 둔다.
  // [질문, 정답, 오답 셋, 그림 줄]. 그림 줄이 없는 것(수·요일·끼니)은 글자 그대로 둔다.
  // 색 없는 모양은 보기 그림(같은 파란 도형)과 맞춰 파란 도형으로 그린다. ‘작은 ’ 낱말은 같은 그림을 작게 그린다.
  const sequences = [
    ['다음에 올 색은?', '빨강', '노랑', '초록', '보라', '빨강, 파랑, 빨강, 파랑, ?'],
    ['다음에 올 모양은?', '동그라미', '네모', '별', '하트', '파란 동그라미, 파란 세모, 파란 동그라미, 파란 세모, ?'],
    // 동작 규칙: 발 구르기는 ARASAAC 에 맞는 그림이 없어 박수·점프 되풀이로(2026-11-13, 그림 4장 ARASAAC).
    ['다음에 올 동작은?', '박수', '점프', '앉기', '돌기', '박수, 점프, 박수, 점프, ?'],
    ['다음에 올 것은?', '사과', '포도', '수박', '딸기', '사과, 바나나, 사과, 바나나, ?'],
    ['다음에 올 것은?', '낮', '밤', '겨울', '봄', '낮, 밤, 낮, 밤, ?'],
    ['다음에 올 것은?', '작은 공', '큰 공', '작은 책', '큰 책', '작은 공, 큰 공, 작은 공, 큰 공, ?'],
    ['1, 2, 3, 4, 다음 수는?', '5', '2', '7', '9'],
    ['2, 4, 6, 8, 다음 수는?', '10', '9', '11', '12'],
    ['5, 10, 15, 20, 다음 수는?', '25', '21', '24', '30'],
    ['10, 9, 8, 7, 다음 수는?', '6', '5', '4', '8'],
    ['다음에 올 계절은?', '겨울', '봄', '여름', '가을', '봄, 여름, 가을, ?'],
    ['월요일, 화요일, 수요일, 다음은?', '목요일', '금요일', '일요일', '토요일'],
    ['아침밥, 점심밥, 다음에 먹는 밥은?', '저녁밥', '아침밥', '점심밥', '새벽밥'],
    ['신발을 신기 전에 발에 신는 건 뭘까요?', '양말', '모자', '장갑', '목도리'],
    ['손을 비누로 깨끗이 문지른 다음에는 뭘 할까요?', '물로 헹궈', '흙을 만져', '연필을 깎아', '신발을 신어'],
    ['다음에 될 것은?', '큰 나무', '돌', '계란', '물고기', '씨앗, 싹, 작은 나무, ?'],
    ['달걀에서 나온 아기 닭을 뭐라고 할까요?', '병아리', '송아지', '강아지', '올챙이'],
    ['다음에 올 색은?', '파랑', '초록', '보라', '검정', '빨강, 노랑, 파랑, 빨강, 노랑, ?'],
    ['다음에 올 모양은?', '네모', '동그라미', '별', '하트', '파란 세모, 파란 세모, 파란 네모, 파란 세모, 파란 세모, ?'],
    // 높게·낮게(소리)는 그림으로 보일 수 없어 그림이 있는 꽃·나비 규칙(하나, 둘 되풀이)으로 바꿨다(2026-11-13).
    ['다음에 올 것은?', '나비', '꽃', '벌', '새', '꽃, 나비, 나비, 꽃, 나비, ?']
  ];
  // 그림 줄은 다시 읽을 글이 짧으니 힌트도 그림을 보게 한다(기본 힌트는 ‘문제를 한 번 더 천천히 읽어 보자!’).
  const rowHint = '그림이 어떤 차례로 놓였는지 하나씩 짚어 보자!';
  // 그림 줄 규칙은 사고력 수학 ‘규칙 찾기’(kind pattern, 1.5.4)와 같은 유형으로 묶어 한 판에 규칙 문제가 겹쳐 나오지 않게 한다.
  sequences.forEach(([prompt, answer, first, second, third, visual], index) => {
    add('creative', index < 8 ? 1 : 2, prompt, answer, [first, second, third], visual ? { kind: 'pattern', pattern: 'row-picture', visual, hint: rowHint } : { pattern: 'row-text' });
  });

  // 2026-11-14 문제 넓히기(Codex 작성·자체 검사 통과, 원본 .data/question-bank/new-questions.json): 한글 단계마다 30, 영어 단계마다 30, 창의력 쉬움·도전 각 40.
  // 기존 문제 번호(id)가 바뀌지 않도록 모든 문제 뒤에 붙인다. 줄: [단계(창의력은 쉬움 1·도전 2), 문제, 정답, 오답 셋, 힌트, 그림 낱말(js/data/learn-pictures.js, 없으면 ''), 보기 안 읽기(1)]
  // 2026-11-15: 선의 위치·모양이나 선 더하기/빼기를 말로 설명해 글자를 추측하는 문제는 제외한다.
  const MORE_KOREAN = [
    [1, '가위와 구름은 어떤 자음으로 시작할까요?', 'ㄱ', 'ㅋ', 'ㄴ', 'ㅅ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '나비와 나무의 첫 자음은 무엇일까요?', 'ㄴ', 'ㄱ', 'ㄷ', 'ㅁ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '모자와 무지개는 어떤 자음으로 시작할까요?', 'ㅁ', 'ㅂ', 'ㄹ', 'ㅎ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '바나나와 비누의 첫 자음은 무엇일까요?', 'ㅂ', 'ㅍ', 'ㅁ', 'ㄷ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '소와 사자는 어떤 자음으로 시작할까요?', 'ㅅ', 'ㅈ', 'ㅊ', 'ㅇ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '토끼와 토마토의 첫 자음은 무엇일까요?', 'ㅌ', 'ㄷ', 'ㄴ', 'ㅋ', '두 낱말의 맨 앞 소리를 천천히 비교해 보자!', '', 1],
    [1, '이 동물 이름의 첫 자음은 무엇일까요?', 'ㄷ', 'ㅌ', 'ㄱ', 'ㅂ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '돼지', 1],
    [1, '이 과일 이름은 어떤 자음으로 시작할까요?', 'ㄹ', 'ㄴ', 'ㅁ', 'ㅇ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '레몬', 1],
    [1, '이 탈것 이름의 첫 자음은 무엇일까요?', 'ㅈ', 'ㅊ', 'ㅅ', 'ㄷ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '자전거', 1],
    [1, '이 동물 이름은 어떤 자음으로 시작할까요?', 'ㅋ', 'ㄱ', 'ㅌ', 'ㅍ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '코끼리', 1],
    [1, '이 음식 이름의 첫 자음은 무엇일까요?', 'ㅍ', 'ㅂ', 'ㅎ', 'ㅅ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '피자', 1],
    [1, '이 동물 이름의 맨 앞 자음은 무엇일까요?', 'ㅎ', 'ㅇ', 'ㅁ', 'ㄹ', '그림 이름을 말하고 맨 앞 소리를 들어 보자!', '호랑이', 1],
    [2, '이 곤충 이름의 첫 글자에는 어떤 모음이 있을까요?', 'ㅏ', 'ㅓ', 'ㅗ', 'ㅜ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '나비', 1],
    [2, '이 동물 이름의 첫 글자 모음은 무엇일까요?', 'ㅓ', 'ㅏ', 'ㅕ', 'ㅣ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '거북이', 1],
    [2, '이 동물 이름을 쓰면 어떤 모음이 들어갈까요?', 'ㅗ', 'ㅜ', 'ㅡ', 'ㅣ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '소', 1],
    [2, '이 그림 이름의 첫 글자에는 어떤 모음이 있을까요?', 'ㅜ', 'ㅗ', 'ㅓ', 'ㅏ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '구름', 1],
    [2, '목이 긴 이 동물 이름의 첫 모음은 무엇일까요?', 'ㅣ', 'ㅡ', 'ㅏ', 'ㅓ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '기린', 1],
    [2, '이 그림 이름을 말할 때 처음 만나는 모음은 무엇일까요?', 'ㅜ', 'ㅠ', 'ㅗ', 'ㅏ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '무지개', 1],
    [2, '이 동물 이름에는 어떤 모음이 들어갈까요?', 'ㅑ', 'ㅏ', 'ㅕ', 'ㅛ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '양', 1],
    [2, '이 물건 이름의 첫 글자 모음은 무엇일까요?', 'ㅕ', 'ㅓ', 'ㅑ', 'ㅠ', '그림 이름의 첫 글자를 길게 소리 내 보자!', '연필', 1],
    [2, '가와 사에 함께 들어 있는 모음은 무엇일까요?', 'ㅏ', 'ㅓ', 'ㅗ', 'ㅣ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [2, '고와 도에 함께 쓰인 모음은 무엇일까요?', 'ㅗ', 'ㅜ', 'ㅛ', 'ㅡ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [2, '주와 부의 모음은 무엇일까요?', 'ㅜ', 'ㅗ', 'ㅠ', 'ㅣ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [2, '시와 치에서 똑같이 쓰인 모음은 무엇일까요?', 'ㅣ', 'ㅡ', 'ㅏ', 'ㅓ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [2, '느와 스에 함께 들어 있는 모음은 무엇일까요?', 'ㅡ', 'ㅣ', 'ㅗ', 'ㅜ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [2, '거와 서의 모음은 무엇일까요?', 'ㅓ', 'ㅏ', 'ㅕ', 'ㅑ', '두 글자에서 자음 옆이나 아래의 선을 비교해 보자!', '', 1],
    [3, '고의 모음을 ‘ㅏ’로 바꾸면 어느 글자일까요?', '가', '거', '구', '나', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '나의 모음을 ‘ㅗ’로 바꾸면 어느 글자일까요?', '노', '누', '너', '모', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '두의 모음을 ‘ㅣ’로 바꾸면 어느 글자일까요?', '디', '다', '두', '기', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '머의 모음을 ‘ㅜ’로 바꾸면 어느 글자일까요?', '무', '머', '모', '누', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '시의 모음을 ‘ㅏ’로 바꾸면 어느 글자일까요?', '사', '서', '소', '자', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '가의 자음을 니은으로 바꾸면 어느 글자일까요?', '나', '다', '가', '노', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '모의 자음을 비읍으로 바꾸면 어느 글자일까요?', '보', '부', '모', '포', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '주의 자음을 치읓으로 바꾸면 어느 글자일까요?', '추', '주', '차', '쿠', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '피에서 자음을 하늘의 첫 자음으로 바꾸면 어느 글자일까요?', '히', '피', '하', '시', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '아에서 모음을 연필의 첫 모음으로 바꾸면 어느 글자일까요?', '여', '어', '야', '요', '바꾸는 부분만 달라지고 나머지는 그대로인지 살펴보자!', '', 1],
    [3, '그림 이름 나□의 빈칸에는 어떤 글자가 들어갈까요?', '비', '바', '피', '부', '그림 이름을 말하며 마지막 소리를 들어 보자!', '나비', 1],
    [3, '그림 이름 포□의 빈칸에는 어떤 글자가 들어갈까요?', '도', '두', '토', '고', '그림 이름을 말하며 마지막 소리를 들어 보자!', '포도', 1],
    [3, '그림 이름 고구□의 빈칸에는 어떤 글자가 들어갈까요?', '마', '머', '나', '바', '그림 이름을 말하며 마지막 소리를 들어 보자!', '고구마', 1],
    [3, '그림 이름 가□의 빈칸에는 어떤 글자가 들어갈까요?', '지', '치', '자', '기', '그림 이름을 말하며 마지막 소리를 들어 보자!', '가지', 1],
    [3, '그림 이름 오□의 빈칸에는 어떤 글자가 들어갈까요?', '리', '니', '르', '미', '그림 이름을 말하며 마지막 소리를 들어 보자!', '오리', 1],
    [3, '그림 이름 피□의 빈칸은 무엇일까요?', '자', '차', '저', '사', '그림 이름을 말하며 마지막 소리를 들어 보자!', '피자', 1],
    [3, '그림 이름 바□의 빈칸은 무엇일까요?', '다', '나', '도', '타', '그림 이름을 말하며 마지막 소리를 들어 보자!', '바다', 1],
    [3, '그림 이름 우□의 빈칸에는 어떤 글자가 들어갈까요?', '유', '우', '요', '여', '그림 이름을 말하며 마지막 소리를 들어 보자!', '우유', 1],
    [3, '고와 첫 자음이 같은 글자는 무엇일까요?', '기', '니', '미', '시', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [3, '더와 첫 자음이 같은 글자는 무엇일까요?', '도', '고', '노', '모', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [3, '루와 첫 자음이 같은 글자는 무엇일까요?', '라', '나', '다', '마', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [3, '초와 첫 자음이 같은 글자는 무엇일까요?', '치', '지', '시', '히', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [3, '파와 모음이 같은 글자는 무엇일까요?', '하', '호', '후', '히', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [3, '소와 모음이 같은 글자는 무엇일까요?', '코', '카', '쿠', '키', '같아야 하는 부분이 자음인지 모음인지 짚어 보자!', '', 1],
    [4, '‘소’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㄴ', 'ㄹ', 'ㅁ', 'ㅇ', '그림 이름을 말하고 끝소리를 살펴보자!', '손', 1],
    [4, '‘고’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㅁ', 'ㄴ', 'ㅂ', 'ㅇ', '그림 이름을 말하고 끝소리를 살펴보자!', '곰', 1],
    [4, '‘고’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㅇ', 'ㄱ', 'ㄴ', 'ㅁ', '그림 이름을 말하고 끝소리를 살펴보자!', '공', 1],
    [4, '‘무’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㄹ', 'ㄴ', 'ㅁ', 'ㅂ', '그림 이름을 말하고 끝소리를 살펴보자!', '물', 1],
    [4, '‘벼’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㄹ', 'ㄱ', 'ㅁ', 'ㅇ', '그림 이름을 말하고 끝소리를 살펴보자!', '별', 1],
    [4, '‘채’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㄱ', 'ㄴ', 'ㄹ', 'ㅂ', '그림 이름을 말하고 끝소리를 살펴보자!', '책', 1],
    [4, '‘바’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㅁ', 'ㄱ', 'ㄴ', 'ㅇ', '그림 이름을 말하고 끝소리를 살펴보자!', '밤', 1],
    [4, '‘야’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㅇ', 'ㄴ', 'ㄹ', 'ㅁ', '그림 이름을 말하고 끝소리를 살펴보자!', '양', 1],
    [4, '‘부’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㄹ', 'ㄴ', 'ㅂ', 'ㅇ', '그림 이름을 말하고 끝소리를 살펴보자!', '불', 1],
    [4, '‘이’ 아래에 어떤 받침을 쓰면 그림 이름이 될까요?', 'ㅂ', 'ㄱ', 'ㄴ', 'ㅁ', '그림 이름을 말하고 끝소리를 살펴보자!', '입', 1],
    [4, '받침이 있는 낱말은 어느 것일까요?', '손', '자', '귀', '코', '글자 아래에 자음이 있는지 살펴보자!', '', 1],
    [4, '받침이 있는 낱말은 어느 것일까요?', '눈', '소', '새', '이', '글자 아래에 자음이 있는지 살펴보자!', '', 1],
    [4, '받침이 있는 낱말은 어느 것일까요?', '책', '오이', '가지', '나무', '글자 아래에 자음이 있는지 살펴보자!', '', 1],
    [4, '받침이 있는 낱말은 어느 것일까요?', '가방', '모자', '바다', '우유', '글자 아래에 자음이 있는지 살펴보자!', '', 1],
    [4, '받침이 있는 낱말은 어느 것일까요?', '풍선', '포도', '사자', '기차', '글자 아래에 자음이 있는지 살펴보자!', '', 1],
    [4, '받침이 하나도 없는 낱말은 어느 것일까요?', '나비', '양말', '연필', '공책', '각 글자의 맨 아래를 하나씩 살펴보자!', '', 1],
    [4, '받침이 하나도 없는 낱말은 어느 것일까요?', '오리', '장갑', '수박', '신발', '각 글자의 맨 아래를 하나씩 살펴보자!', '', 1],
    [4, '받침이 하나도 없는 낱말은 어느 것일까요?', '비누', '창문', '침대', '식탁', '각 글자의 맨 아래를 하나씩 살펴보자!', '', 1],
    [4, '받침이 하나도 없는 낱말은 어느 것일까요?', '고래', '얼음', '인형', '당근', '각 글자의 맨 아래를 하나씩 살펴보자!', '', 1],
    [4, '받침이 하나도 없는 낱말은 어느 것일까요?', '토마토', '수건', '칫솔', '잠옷', '각 글자의 맨 아래를 하나씩 살펴보자!', '', 1],
    [4, '‘곰’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '밤', '공', '발', '손', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘손’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '눈', '책', '별', '곰', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘물’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '돌', '입', '양', '꽃', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘책’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '수박', '가방', '연필', '양말', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘입’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '컵', '손', '불', '밤', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘공’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '가방', '당근', '수건', '신발', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘발’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '연필', '인형', '수박', '장갑', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘문’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '풍선', '공책', '가을', '봄', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘솜’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '봄', '별', '손', '책', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [4, '‘방’과 같은 받침으로 끝나는 낱말은 무엇일까요?', '양', '돌', '밤', '손', '마지막 글자 아래의 자음을 서로 비교해 보자!', '', 1],
    [5, '‘나는 □□로 손을 씻어요.’ 빈칸에 맞는 낱말은 무엇일까요?', '비누', '연필', '수박', '모래', '손을 깨끗이 씻는 모습을 떠올려 보자!', '', 1],
    [5, '‘나는 □□로 머리를 말려요.’ 빈칸에 맞는 낱말은 무엇일까요?', '수건', '공책', '양말', '접시', '물기를 닦는 물건을 골라 보자!', '', 1],
    [5, '‘나는 □□에 물고기를 길러요.’ 빈칸에 맞는 낱말은 무엇일까요?', '어항', '가방', '신발', '모자', '물고기가 헤엄칠 수 있는 곳을 찾아보자!', '', 1],
    [5, '‘나는 □□를 타고 철길을 가요.’ 빈칸에 맞는 낱말은 무엇일까요?', '기차', '버스', '자전거', '비행기', '철길을 달리는 모습을 떠올려 보자!', '', 1],
    [5, '‘나는 □□로 종이를 잘라요.’ 빈칸에 맞는 낱말은 무엇일까요?', '가위', '국자', '시계', '장갑', '종이를 두 조각 내는 도구를 찾아보자!', '', 1],
    [5, '‘나는 □□로 이를 닦아요.’ 빈칸에 맞는 낱말은 무엇일까요?', '칫솔', '포크', '빗', '가위', '입을 깨끗하게 하는 물건을 골라 보자!', '', 1],
    [5, '‘나는 □□에 누워 잠을 자요.’ 빈칸에 맞는 낱말은 무엇일까요?', '침대', '냄비', '창문', '우체통', '잘 때 몸을 눕히는 곳을 떠올려 보자!', '', 1],
    [5, '‘나는 □□□으로 밥을 먹어요.’ 빈칸에 맞는 낱말은 무엇일까요?', '숟가락', '돋보기', '목도리', '지우개', '밥을 떠서 입에 넣는 도구를 찾아보자!', '', 1],
    [5, '‘나는 □□□에 편지를 넣어요.’ 빈칸에 맞는 낱말은 무엇일까요?', '우체통', '냉장고', '세탁기', '밥솥', '편지를 보내는 모습을 떠올려 보자!', '', 1],
    [5, '‘나는 □□를 쓰고 비를 피해요.’ 빈칸에 맞는 낱말은 무엇일까요?', '우산', '장화', '시계', '모자', '머리 위에 펼치는 물건을 골라 보자!', '', 1],
    [5, '과일 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '당근', '레몬', '참외', '복숭아', '과일이 아닌 것을 하나 찾아보자!', '', 1],
    [5, '동물 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '의자', '기린', '사슴', '고양이', '살아 움직이는 동물끼리 모아 보자!', '', 1],
    [5, '탈것 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '냄비', '버스', '자동차', '오토바이', '타고 이동하는 것끼리 모아 보자!', '', 1],
    [5, '옷 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '접시', '잠옷', '반바지', '수영복', '몸에 입는 것끼리 모아 보자!', '', 1],
    [5, '색 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '바퀴', '노랑', '보라', '초록', '색을 나타내는 낱말끼리 모아 보자!', '', 1],
    [5, '계절 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '하늘', '봄', '여름', '겨울', '한 해의 계절을 떠올려 보자!', '', 1],
    [5, '몸 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '빗', '코', '귀', '발', '우리 몸에 있는 것끼리 모아 보자!', '', 1],
    [5, '곤충 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '고래', '나비', '개미', '잠자리', '작은 벌레 친구들을 떠올려 보자!', '', 1],
    [5, '주방 도구 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '인형', '국자', '냄비', '젓가락', '요리하거나 밥 먹을 때 쓰는 것을 찾아보자!', '', 1],
    [5, '학교 준비물 이름표 사이에 잘못 놓인 낱말은 무엇일까요?', '밥솥', '연필', '공책', '지우개', '학교 가방에 넣을 것끼리 모아 보자!', '', 1],
    [5, '‘동물’ 바구니에 붙일 이름표는 무엇일까요?', '얼룩말', '우체통', '목도리', '냉장고', '동물의 이름을 찾아보자!', '', 1],
    [5, '‘탈것’ 바구니에 붙일 이름표는 무엇일까요?', '돛단배', '달팽이', '고드름', '해바라기', '사람이 타고 이동하는 것을 찾아보자!', '', 1],
    [5, '‘과일’ 바구니에 붙일 이름표는 무엇일까요?', '오렌지', '고구마', '양파', '장미', '과일 이름을 천천히 읽어 보자!', '', 1],
    [5, '‘꽃’ 바구니에 붙일 이름표는 무엇일까요?', '튤립', '당근', '기차', '거북이', '꽃이 피는 식물을 찾아보자!', '', 1],
    [5, '‘비 오는 날’ 상자에 넣을 물건은 무엇일까요?', '우산', '민소매', '선풍기', '부채', '비에 젖지 않게 머리 위에 펴는 것을 찾아보자!', '', 1],
    [5, '‘추운 날’ 상자에 넣을 물건은 무엇일까요?', '겨울 외투', '민소매', '수영복', '반바지', '추위를 막아 주는 옷을 골라 보자!', '', 1],
    [5, '‘잘 때’ 상자에 넣을 물건은 무엇일까요?', '이불', '장화', '국자', '가위', '누웠을 때 몸을 덮는 것을 찾아보자!', '', 1],
    [5, '‘생일’ 상자에 넣을 음식은 무엇일까요?', '케이크', '칫솔', '발레화', '전등', '생일 축하 노래를 부를 때 먹는 것을 떠올려 보자!', '', 1],
    [5, '‘청소’ 상자에 넣을 물건은 무엇일까요?', '빗자루', '자전거', '인형', '해바라기', '바닥의 먼지를 쓸어 내는 도구를 골라 보자!', '', 1],
    [5, '‘빨래’ 상자에 넣을 물건은 무엇일까요?', '세탁기', '책장', '전등', '선풍기', '옷을 깨끗이 빠는 도구를 골라 보자!', '', 1],
    [6, '오리가 우는 소리를 나타내는 말은 무엇일까요?', '꽥꽥', '멍멍', '야옹', '음매', '물가의 오리 소리를 흉내 내 보자!', '', 0],
    [6, '개구리가 우는 소리를 나타내는 말은 무엇일까요?', '개굴개굴', '꼬끼오', '짹짹', '꿀꿀', '연못에서 들리는 소리를 떠올려 보자!', '', 0],
    [6, '벌이 날아다니는 소리를 나타내는 말은 무엇일까요?', '윙윙', '똑딱똑딱', '첨벙첨벙', '사각사각', '작은 날갯소리를 떠올려 보자!', '', 0],
    [6, '물에 뛰어들 때 나는 소리는 무엇일까요?', '풍덩', '똑똑', '딸랑', '데굴데굴', '물방울이 튀는 모습을 떠올려 보자!', '', 0],
    [6, '문을 가볍게 두드리는 소리는 무엇일까요?', '똑똑', '철썩', '보글보글', '멍멍', '방문 앞에서 손으로 두드려 보자!', '', 0],
    [6, '시계가 가는 소리를 나타내는 말은 무엇일까요?', '똑딱똑딱', '사각사각', '꿀꺽꿀꺽', '음매', '조용한 방에서 들리는 시계 소리를 떠올려 보자!', '', 0],
    [6, '공이 굴러가는 모양을 나타내는 말은 무엇일까요?', '데굴데굴', '깡충깡충', '반짝반짝', '꼬끼오', '둥근 물건이 바닥을 구르는 모습을 떠올려 보자!', '', 0],
    [6, '토끼가 뛰는 모양을 나타내는 말은 무엇일까요?', '깡충깡충', '엉금엉금', '데굴데굴', '빙글빙글', '두 뒷발로 뛰는 모습을 떠올려 보자!', '', 0],
    [6, '할머니의 ‘밥’을 높여 이르는 말은 무엇일까요?', '진지', '간식', '과자', '반찬', '어른께 예의를 갖추어 말하는 모습을 떠올려 보자!', '', 0],
    [6, '어른의 ‘이름’을 높여 이르는 말은 무엇일까요?', '성함', '별명', '생일', '나이', '어른께 이름을 여쭤보는 장면을 떠올려 보자!', '', 0],
    [6, '할아버지의 ‘집’을 높여 이르는 말은 무엇일까요?', '댁', '문', '방', '마당', '어른이 사시는 곳을 공손히 부르는 말을 생각해 보자!', '', 0],
    [6, '‘자다’를 높여 이르는 말은 무엇일까요?', '주무시다', '달리다', '앉다', '웃다', '어른께 편안히 쉬시라고 인사해 보자!', '', 0],
    [6, '‘먹다’를 높여 이르는 말은 무엇일까요?', '드시다', '보다', '오다', '가다', '어른께 음식을 권하는 모습을 떠올려 보자!', '', 0],
    [6, '‘주다’를 높여 이르는 말은 무엇일까요?', '드리다', '갖다', '빌리다', '받다', '내가 어른께 물건을 건네는 모습을 떠올려 보자!', '', 0],
    [6, '‘양보하다’는 어떤 뜻일까요?', '다른 사람에게 먼저 하게 해', '다른 사람을 밀어', '혼자 먼저 가져가', '큰 소리로 화를 내', '그네를 기다리는 친구를 떠올려 보자!', '', 0],
    [6, '‘협동하다’는 어떤 뜻일까요?', '힘을 모아 함께 해', '혼자만 해', '서로 싸워', '하던 일을 숨겨', '친구들과 큰 블록집을 만드는 모습을 떠올려 보자!', '', 0],
    [6, '‘약속’은 무슨 뜻일까요?', '앞으로 할 일을 지키기로 정한 말', '우연히 들은 소리', '생각 없이 부른 노래', '물건에 붙인 이름', '친구와 만나기로 한 일을 떠올려 보자!', '', 0],
    [6, '‘소중하다’는 어떤 뜻일까요?', '매우 귀하고 중요해', '쉽게 버려도 돼', '아주 무거워', '소리가 커', '아끼는 물건이나 사람을 떠올려 보자!', '', 0],
    [6, '‘정리하다’는 어떤 뜻일까요?', '물건을 알맞은 자리에 놓아', '물건을 바닥에 흩어', '물건을 몰래 숨겨', '물건을 마구 던져', '놀이가 끝난 뒤의 방을 떠올려 보자!', '', 0],
    [6, '‘빌리다’는 어떤 뜻일까요?', '남의 물건을 잠깐 쓰고 돌려줘', '남의 물건을 그냥 가져', '내 물건을 버려', '물건을 새로 만들어', '도서관에서 책을 가져오는 일을 떠올려 보자!', '', 0],
    [6, '‘차례’는 어떤 뜻일까요?', '하나씩 돌아오는 순서', '함께 먹는 음식', '물건의 무게', '움직이는 빠르기', '줄을 서서 한 명씩 그네를 타는 모습을 떠올려 보자!', '', 0],
    [6, '‘이웃’은 누구를 이르는 말일까요?', '가까운 곳에 사는 사람', '가게에서 파는 물건', '산속에 사는 동물', '멀리 보이는 구름', '우리 집 주변에 사는 사람을 떠올려 보자!', '', 0],
    [6, '‘깨끗하다’와 반대되는 낱말은 무엇일까요?', '더럽다', '환하다', '가늘다', '조용하다', '청소하기 전과 후를 비교해 보자!', '', 0],
    [6, '‘젖다’와 반대되는 낱말은 무엇일까요?', '마르다', '자라다', '흔들리다', '구르다', '빨래를 햇볕에 널기 전과 후를 떠올려 보자!', '', 0],
    [6, '‘넓다’와 반대되는 낱말은 무엇일까요?', '좁다', '길다', '높다', '깊다', '여럿이 서 있을 자리가 충분한지 생각해 보자!', '', 0],
    [6, '‘가깝다’와 반대되는 낱말은 무엇일까요?', '멀다', '느리다', '작다', '얇다', '집에서 몇 걸음을 가야 하는지 생각해 보자!', '', 0],
    [6, '‘두껍다’와 반대되는 낱말은 무엇일까요?', '얇다', '넓다', '어둡다', '무겁다', '종이 한 장과 여러 장을 겹친 것을 비교해 보자!', '', 0],
    [6, '‘굵다’와 반대되는 낱말은 무엇일까요?', '가늘다', '짧다', '낮다', '차갑다', '나무줄기와 실의 굵기를 비교해 보자!', '', 0],
    [6, '‘시끄럽다’와 반대되는 낱말은 무엇일까요?', '조용하다', '빠르다', '밝다', '따뜻하다', '여럿이 떠들 때와 모두 잠들었을 때를 비교해 보자!', '', 0],
    [6, '‘출발하다’와 반대되는 낱말은 무엇일까요?', '도착하다', '기다리다', '돌아보다', '쉬다', '집을 나설 때와 목적지에 닿을 때를 떠올려 보자!', '', 0]
  ];
  const MORE_ENGLISH = [
    [1, '소문자 a의 짝인 대문자는 무엇일까요?', 'A', 'D', 'H', 'Y', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 d의 짝인 대문자는 무엇일까요?', 'D', 'B', 'P', 'R', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 e의 짝인 대문자는 무엇일까요?', 'E', 'F', 'L', 'T', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 g의 짝인 대문자는 무엇일까요?', 'G', 'C', 'O', 'Q', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 h의 짝인 대문자는 무엇일까요?', 'H', 'N', 'M', 'K', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 m의 짝인 대문자는 무엇일까요?', 'M', 'N', 'W', 'H', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 n의 짝인 대문자는 무엇일까요?', 'N', 'M', 'H', 'Z', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 r의 짝인 대문자는 무엇일까요?', 'R', 'P', 'B', 'K', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 t의 짝인 대문자는 무엇일까요?', 'T', 'F', 'I', 'L', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '소문자 y의 짝인 대문자는 무엇일까요?', 'Y', 'V', 'X', 'W', '작은 글자와 짝인 큰 글자를 찾아보자!', '', 1],
    [1, '알파벳 순서에서 A 바로 다음 글자는 무엇일까요?', 'B', 'D', 'F', 'H', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 D 바로 다음 글자는 무엇일까요?', 'E', 'C', 'G', 'I', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 G 바로 다음 글자는 무엇일까요?', 'H', 'F', 'J', 'L', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 K 바로 다음 글자는 무엇일까요?', 'L', 'J', 'N', 'P', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 P 바로 다음 글자는 무엇일까요?', 'Q', 'O', 'S', 'U', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 T 바로 다음 글자는 무엇일까요?', 'U', 'S', 'W', 'Y', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 D 바로 앞 글자는 무엇일까요?', 'C', 'A', 'E', 'G', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 J 바로 앞 글자는 무엇일까요?', 'I', 'G', 'K', 'M', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 R 바로 앞 글자는 무엇일까요?', 'Q', 'O', 'S', 'U', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [1, '알파벳 순서에서 Z 바로 앞 글자는 무엇일까요?', 'Y', 'V', 'W', 'X', '알파벳 노래를 부르며 앞뒤 순서를 생각해 보자!', '', 1],
    [2, '영어로 공을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'B', 'D', 'M', 'S', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '공', 1],
    [2, '영어로 오리를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'D', 'B', 'F', 'T', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '오리', 1],
    [2, '영어로 물고기를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'F', 'H', 'M', 'S', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '물고기', 1],
    [2, '영어로 챙이 둘러진 모자를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'H', 'B', 'N', 'T', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '', 1],
    [2, '영어로 사자를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'L', 'M', 'R', 'S', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '사자', 1],
    [2, '영어로 밤하늘의 달을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'M', 'B', 'N', 'W', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '', 1],
    [2, '영어로 코를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'N', 'D', 'L', 'M', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '코', 1],
    [2, '영어로 돼지를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'P', 'B', 'D', 'T', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '돼지', 1],
    [2, '영어로 토끼를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'R', 'F', 'L', 'S', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '토끼', 1],
    [2, '영어로 양말을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'S', 'F', 'M', 'T', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '양말', 1],
    [2, '영어로 호랑이를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'T', 'B', 'D', 'P', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '호랑이', 1],
    [2, '영어로 밴을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'V', 'B', 'F', 'W', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '', 1],
    [2, '영어로 창문을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'W', 'H', 'M', 'V', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '창문', 1],
    [2, '영어로 요요를 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'Y', 'L', 'R', 'W', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '', 1],
    [2, '영어로 얼룩말을 말할 때 첫소리와 이어지는 글자는 무엇일까요?', 'Z', 'B', 'D', 'S', '영어 낱말을 천천히 말하며 처음 소리를 들어 보자!', '얼룩말', 1],
    [2, '영어로 말할 때, 바나나와 첫소리가 같은 낱말은 무엇일까요?', 'ball', 'sun', 'fish', 'moon', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 오리와 첫소리가 같은 낱말은 무엇일까요?', 'dog', 'pig', 'hat', 'nose', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 물고기와 첫소리가 같은 낱말은 무엇일까요?', 'fan', 'rabbit', 'tiger', 'ball', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 챙이 둘러진 모자와 첫소리가 같은 낱말은 무엇일까요?', 'hand', 'sock', 'moon', 'pig', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 사자와 첫소리가 같은 낱말은 무엇일까요?', 'lemon', 'window', 'nose', 'fish', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 밤하늘의 달과 첫소리가 같은 낱말은 무엇일까요?', 'milk', 'dog', 'sun', 'rabbit', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 코와 첫소리가 같은 낱말은 무엇일까요?', 'net', 'ball', 'hat', 'pig', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 돼지와 첫소리가 같은 낱말은 무엇일까요?', 'pen', 'moon', 'fish', 'tiger', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 토끼와 첫소리가 같은 낱말은 무엇일까요?', 'red', 'sun', 'milk', 'nose', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 양말과 첫소리가 같은 낱말은 무엇일까요?', 'sun', 'hat', 'pen', 'dog', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 호랑이와 첫소리가 같은 낱말은 무엇일까요?', 'top', 'fish', 'ball', 'milk', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 창문과 첫소리가 같은 낱말은 무엇일까요?', 'water', 'nose', 'rabbit', 'sun', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 침대와 첫소리가 같은 낱말은 무엇일까요?', 'bus', 'hat', 'fish', 'top', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 문과 첫소리가 같은 낱말은 무엇일까요?', 'doll', 'moon', 'pen', 'sun', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [2, '영어로 말할 때, 가족과 첫소리가 같은 낱말은 무엇일까요?', 'fox', 'bed', 'water', 'net', '두 낱말을 천천히 말하며 맨 처음 소리를 비교해 보자!', '', 0],
    [3, '빨간색을 영어로 말하면 무엇일까요?', 'red', 'blue', 'green', 'yellow', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '파란색을 영어로 말하면 무엇일까요?', 'blue', 'red', 'black', 'white', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '노란색을 영어로 말하면 무엇일까요?', 'yellow', 'green', 'blue', 'purple', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '초록색을 영어로 말하면 무엇일까요?', 'green', 'yellow', 'red', 'black', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '검은색을 영어로 말하면 무엇일까요?', 'black', 'white', 'blue', 'green', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '하얀색을 영어로 말하면 무엇일까요?', 'white', 'black', 'yellow', 'red', '색 이름을 영어로 하나씩 떠올려 보자!', '', 0],
    [3, '블록 한 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'one', 'two', 'three', 'four', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '블록 두 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'two', 'one', 'four', 'six', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '블록 세 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'three', 'two', 'five', 'six', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '블록 네 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'four', 'one', 'three', 'five', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '블록 다섯 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'five', 'two', 'four', 'six', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '블록 여섯 개를 영어로 셀 때 쓰는 말은 무엇일까요?', 'six', 'one', 'three', 'five', '손가락으로 수를 세며 영어 수 이름을 떠올려 보자!', '', 0],
    [3, '멍멍 짖는 동물을 영어로 무엇이라고 할까요?', 'dog', 'cat', 'pig', 'duck', '어떤 동물의 울음소리인지 떠올려 보자!', '', 0],
    [3, '야옹 하고 우는 동물을 영어로 무엇이라고 할까요?', 'cat', 'dog', 'cow', 'horse', '집에서 함께 사는 작은 동물을 생각해 보자!', '', 0],
    [3, '꿀꿀 하고 우는 동물을 영어로 무엇이라고 할까요?', 'pig', 'duck', 'cat', 'cow', '코가 납작한 농장 동물을 떠올려 보자!', '', 0],
    [3, '꽥꽥 울며 물 위에 뜨는 동물을 영어로 무엇이라고 할까요?', 'duck', 'dog', 'rabbit', 'pig', '넓적한 부리와 물갈퀴가 있는 동물을 떠올려 보자!', '', 0],
    [3, '긴 귀로 소리를 듣고 깡충 뛰는 동물을 영어로 무엇이라고 할까요?', 'rabbit', 'horse', 'cow', 'cat', '당근을 먹는 작은 동물을 생각해 보자!', '', 0],
    [3, '커다란 몸에 긴 코가 있는 동물을 영어로 무엇이라고 할까요?', 'elephant', 'rabbit', 'duck', 'dog', '코로 물을 뿜는 동물을 떠올려 보자!', '', 0],
    [3, '박수를 칠 때 마주치는 손을 영어로 무엇이라고 할까요?', 'hand', 'foot', 'nose', 'ear', '짝짝 소리를 낼 때 쓰는 몸의 부분을 떠올려 보자!', '', 0],
    [3, '신발을 신는 발을 영어로 무엇이라고 할까요?', 'foot', 'hand', 'eye', 'mouth', '걸을 때 땅에 닿는 몸의 부분을 생각해 보자!', '', 0],
    [3, '꽃향기를 맡는 코를 영어로 무엇이라고 할까요?', 'nose', 'ear', 'hand', 'foot', '향기를 맡을 때 어디를 쓰는지 떠올려 보자!', '', 0],
    [3, '소리를 듣는 귀를 영어로 무엇이라고 할까요?', 'ear', 'eye', 'nose', 'mouth', '친구가 부르는 소리를 듣는 곳을 생각해 보자!', '', 0],
    [3, '사물을 보는 눈을 영어로 무엇이라고 할까요?', 'eye', 'ear', 'foot', 'hand', '책 속 그림을 볼 때 쓰는 곳을 떠올려 보자!', '', 0],
    [3, '음식을 먹는 입을 영어로 무엇이라고 할까요?', 'mouth', 'nose', 'eye', 'ear', '맛있는 음식을 어디로 먹는지 생각해 보자!', '', 0],
    [3, '친구를 만나서 안녕 하고 인사할 때 영어로 무엇이라고 할까요?', 'Hello', 'Goodbye', 'Thank you', 'Sorry', '반갑게 만난 친구에게 하는 인사를 떠올려 보자!', '', 0],
    [3, '친구와 헤어지며 잘 가라고 인사할 때 영어로 무엇이라고 할까요?', 'Goodbye', 'Hello', 'Thank you', 'Sorry', '만날 때와 헤어질 때 인사가 어떻게 다른지 생각해 보자!', '', 0],
    [3, '아침에 만나서 하는 인사를 영어로 무엇이라고 할까요?', 'Good morning', 'Good night', 'Thank you', 'Sorry', '해가 떠서 하루를 시작하는 때의 인사를 떠올려 보자!', '', 0],
    [3, '잠자리에 들며 잘 자라고 인사할 때 영어로 무엇이라고 할까요?', 'Good night', 'Good morning', 'Hello', 'Thank you', '밤에 잠들기 전에 나누는 인사를 떠올려 보자!', '', 0],
    [3, '친구가 도와줬어요. 고마워는 영어로 무엇일까요?', 'Thank you', 'Sorry', 'Goodbye', 'Good night', '도움을 받아 기쁜 마음을 전하는 말을 생각해 보자!', '', 0],
    [3, '친구 발을 실수로 밟았어요. 미안해는 영어로 무엇일까요?', 'Sorry', 'Thank you', 'Hello', 'Good morning', '실수했을 때 친구 마음을 달래는 말을 떠올려 보자!', '', 0]
  ];
  const MORE_CREATIVE = [
    [1, '과일이 아닌 것은 무엇일까요?', '연필', '사과', '바나나', '포도', '나무에서 열리거나 먹을 수 있는 것끼리 모아 보자!', '', 0],
    [1, '몸에 입거나 신는 것이 아닌 것은 무엇일까요?', '냄비', '양말', '장갑', '신발', '외출할 때 몸에 걸치는 것들을 떠올려 보자!', '', 0],
    [1, '동물이 아닌 것은 무엇일까요?', '자동차', '토끼', '돼지', '고양이', '살아서 움직이는 친구들을 찾아보자!', '', 0],
    [1, '음식이 아닌 것은 무엇일까요?', '의자', '피자', '빵', '치즈', '먹을 수 있는 것끼리 모아 보자!', '', 0],
    [1, '탈것이 아닌 것은 무엇일까요?', '공책', '버스', '기차', '자전거', '우리를 태워 이동하는 것끼리 모아 보자!', '', 0],
    [1, '종이에 그림을 다 그렸어요. 쓰던 색연필은 어떻게 할까요?', '제자리에 넣어', '바닥에 던져', '입에 넣어', '밖으로 버려', '다음에도 쓸 수 있게 정리하는 방법을 생각해 보자!', '', 0],
    [1, '잠옷을 입고 이불을 덮었어요. 이제 무엇을 할까요?', '잠을 자', '모래를 파', '목욕을 해', '공을 차', '하루를 마치고 쉬는 시간을 떠올려 보자!', '', 0],
    [1, '집에 들어가기 전에 신발은 어떻게 할까요?', '벗어', '옷 속에 넣어', '베개에 올려', '손에 신어', '깨끗한 집 안으로 들어가는 모습을 생각해 보자!', '', 0],
    [1, '퍼즐 조각을 모두 맞췄어요. 다시 하려면 먼저 무엇을 할까요?', '하나씩 떼어', '종이를 잘라', '풀로 붙여', '물을 부어', '처음의 흩어진 모습으로 돌아가는 방법을 생각해 보자!', '', 0],
    [1, '길에서 과자 봉지를 주웠어요. 어디에 넣을까요?', '쓰레기통', '어항', '책장', '옷장', '쓰고 남은 것을 모으는 자리를 떠올려 보자!', '', 0],
    [1, '비눗방울을 손가락으로 콕 찔렀어요. 어떻게 될까요?', '터져', '돌이 돼', '깃털이 나', '단단해져', '아주 얇은 막을 건드렸을 때를 떠올려 보자!', '', 0],
    [1, '공을 손에서 놓았어요. 공은 어디로 갈까요?', '바닥으로 떨어져', '손 안에 남아', '천장에 붙어', '하늘로 사라져', '손으로 잡아 주지 않을 때를 생각해 보자!', '', 0],
    [1, '불을 끄면 방 안은 어떻게 될까요?', '어두워져', '더 환해져', '물로 가득 차', '나무가 자라', '밤에 전등을 껐을 때를 떠올려 보자!', '', 0],
    [1, '모래 위를 걸었어요. 뒤에 무엇이 남을까요?', '발자국', '무지개', '벌집', '구름', '발로 밟은 자리를 살펴보자!', '', 0],
    [1, '비누로 씻던 손을 물에 헹궜어요. 거품은 어떻게 될까요?', '씻겨 내려가', '털이 돼', '손에 뿌리를 내려', '돌로 변해', '흐르는 물이 무엇을 데려갈지 생각해 보자!', '', 0],
    [1, '꽃이 피고 새싹이 돋기 시작하는 계절은 언제일까요?', '봄', '겨울', '여름', '가을', '추운 날이 지나고 따뜻해질 때를 생각해 보자!', '', 0],
    [1, '단풍잎이 붉어지고 낙엽이 많이 지는 계절은 언제일까요?', '가을', '봄', '여름', '겨울', '나무가 겨울을 준비하는 모습을 떠올려 보자!', '', 0],
    [1, '눈이 쌓인 언덕에서 타기 좋은 것은 무엇일까요?', '썰매', '자전거', '오토바이', '발레화', '미끄러운 눈 위에서 즐기는 놀이를 생각해 보자!', '', 0],
    [1, '햇볕이 뜨거운 날, 머리를 가려 주는 것은 무엇일까요?', '모자', '컵', '숟가락', '양말', '밖에 나갈 때 머리에 쓰는 것을 찾아보자!', '', 0],
    [1, '비가 그쳐도 웅덩이가 남아 있어요. 발이 젖지 않게 신는 것은 무엇일까요?', '장화', '양말', '슬리퍼', '실내화', '물이 스며들지 않는 신발을 떠올려 보자!', '', 0],
    [1, '차를 타고 자리에 앉았어요. 출발 전에 무엇을 할까요?', '안전띠를 매', '창밖으로 몸을 내밀어', '자리에서 뛰어', '문을 열어', '몸이 자리에 잘 머물게 하는 방법을 생각해 보자!', '', 0],
    [1, '길가로 공이 굴러갔어요. 어떻게 할까요?', '어른에게 부탁해', '바로 뛰어가', '눈을 감고 달려', '차 뒤로 숨어', '차가 다니는 곳에서는 누구와 함께해야 할지 생각해 보자!', '', 0],
    [1, '낯선 사람이 같이 가자고 해요. 어떻게 할까요?', '보호자에게 달려가', '이름표를 건네', '손잡고 멀리 가', '혼자 따라가', '나를 돌봐 주는 사람을 떠올려 보자!', '', 0],
    [1, '놀이가 끝난 작은 블록이 바닥에 있어요. 어떻게 할까요?', '상자에 정리해', '입에 넣어', '발로 차', '계단에 뿌려', '밟고 넘어지지 않도록 하는 방법을 생각해 보자!', '', 0],
    [1, '높은 미끄럼틀 계단에서는 어떻게 올라갈까요?', '난간을 잡고 천천히 가', '친구를 밀어', '뒤로 뛰어가', '눈을 감고 올라가', '떨어지지 않게 몸을 지탱할 방법을 생각해 보자!', '', 0],
    [1, '친구가 생일 선물을 받고 활짝 웃어요. 어떤 기분일까요?', '기뻐', '무서워', '슬퍼', '화나', '웃는 얼굴과 즐거운 순간을 함께 떠올려 보자!', '', 0],
    [1, '아끼던 장난감을 잃어버려 눈물이 나요. 어떤 기분일까요?', '슬퍼', '뿌듯해', '즐거워', '신나', '소중한 것이 없어졌을 때를 생각해 보자!', '', 0],
    [1, '어두운 곳에서 큰 소리가 나서 몸이 움찔했어요. 어떤 기분일까요?', '무서워', '편안해', '든든해', '뿌듯해', '깜짝 놀랐을 때의 마음을 떠올려 보자!', '', 0],
    [1, '혼자 옷의 단추를 다 잠갔어요. 해내서 자랑스러운 마음은 어떨까요?', '뿌듯해', '심심해', '무서워', '섭섭해', '처음으로 혼자 해낸 일을 떠올려 보자!', '', 0],
    [1, '친구가 장난감을 빌려줬어요. 어떤 말을 하면 좋을까요?', '고마워', '내 거야', '저리 가', '빌려주지 마', '도움을 받았을 때 마음을 전해 보자!', '', 0],
    [1, '이 중 몸집이 가장 큰 동물은 무엇일까요?', '코끼리', '벌', '무당벌레', '개미', '사람보다 훨씬 큰 동물을 찾아보자!', '', 0],
    [1, '이 중 손가락 끝에 올라갈 만큼 작은 동물은 무엇일까요?', '개미', '말', '기린', '소', '작은 틈으로도 지나가는 동물을 떠올려 보자!', '', 0],
    [1, '이 중 목이 가장 긴 동물은 무엇일까요?', '기린', '돼지', '고양이', '토끼', '높은 나뭇잎에 입이 닿는 모습을 떠올려 보자!', '', 0],
    [1, '아기 손보다 훨씬 큰 물건은 무엇일까요?', '냉장고', '동전', '지우개', '달걀', '안에 물건을 많이 넣을 수 있는 것을 생각해 보자!', '', 0],
    [1, '작은 컵 하나에 담을 수 있는 것은 무엇일까요?', '동전', '책상', '침대', '기차', '손바닥보다 작은 물건을 찾아보자!', '', 0],
    [1, '내 몸 안에 물을 담고, 손잡이를 잡아 입으로 가져가요. 무엇일까요?', '컵', '국자', '접시', '포크', '목마를 때 손에 드는 것을 떠올려 보자!', '', 0],
    [1, '작은 구멍에 뭉툭한 심을 넣고 돌리면 끝이 뾰족해져요. 무엇일까요?', '연필깎이', '지우개', '테이프', '공책', '짧아진 연필 끝을 다듬는 도구를 떠올려 보자!', '', 0],
    [1, '동그란 바퀴 둘을 발로 굴리며 타요. 무엇일까요?', '자전거', '기차', '비행기', '돛단배', '두 발로 페달을 밟는 모습을 떠올려 보자!', '', 0],
    [1, '얼굴 앞에 두 개의 알을 걸쳐 쓰면 더 잘 보여요. 무엇일까요?', '안경', '목도리', '장갑', '모자', '눈앞에 걸치는 물건을 찾아보자!', '', 0],
    [1, '바람을 넣으면 통통해지고 줄을 잡고 가지고 놀아요. 무엇일까요?', '풍선', '책', '돌', '접시', '바람이 빠지면 쪼그라드는 것을 떠올려 보자!', '', 0],
    [2, '주방에서 음식을 먹을 때 쓰는 물건이 아닌 것은 무엇일까요?', '빗', '숟가락', '포크', '젓가락', '밥상에 놓는 물건끼리 모아 보자!', '', 0],
    [2, '날개가 있어도 곤충은 아닌 것은 무엇일까요?', '참새', '벌', '나비', '잠자리', '깃털이 있는 동물을 찾아보자!', '', 0],
    [2, '바퀴가 있어도 사람이 타고 다니는 물건은 아닌 것은 무엇일까요?', '장난감 자동차', '자전거', '오토바이', '버스', '우리가 실제로 올라탈 수 있는지 생각해 보자!', '', 0],
    [2, '물에 살아도 물고기는 아닌 것은 무엇일까요?', '고래', '잉어', '금붕어', '상어', '물 위로 나와 숨 쉬는 동물을 떠올려 보자!', '', 0],
    [2, '종이를 쓰는 활동에 필요하지 않은 것은 무엇일까요?', '국자', '연필', '지우개', '색연필', '글을 쓰거나 그림을 그리는 모습을 떠올려 보자!', '', 0],
    [2, '색종이를 접어 모양을 만들어요. 풀을 바른 뒤 붙이기 전에 무엇을 할까요?', '붙일 자리를 맞춰', '물에 씻어', '바닥에 던져', '공처럼 차', '원하는 곳에 잘 붙이는 순서를 생각해 보자!', '', 0],
    [2, '끈 있는 운동화를 신으려 해요. 끈을 묶기 전에 무엇을 할까요?', '발을 쏙 넣어', '끈을 잘라', '장갑을 껴', '신발을 벗어', '매고 나서 걸을 수 있게 준비해 보자!', '', 0],
    [2, '책을 빌리려고 도서관에 왔어요. 읽고 싶은 책을 찾은 뒤 무엇을 할까요?', '사서 선생님께 가져가', '바닥에 숨겨', '그냥 들고 나가', '책을 찢어', '함께 쓰는 책을 빌리는 방법을 떠올려 보자!', '', 0],
    [2, '젖은 그림 위에 손을 대면 번져요. 액자에 넣기 전에 무엇을 할까요?', '마를 때까지 기다려', '물을 더 뿌려', '손으로 문질러', '접어서 눌러', '물감이 손에 묻지 않을 때를 생각해 보자!', '', 0],
    [2, '소풍 가방에 물과 간식을 넣었어요. 빠진 것이 없는지 언제 살펴볼까요?', '출발하기 전에', '집에 돌아온 뒤에', '잠든 뒤에', '다 먹은 뒤에', '필요한 것을 챙길 수 있는 때를 생각해 보자!', '', 0],
    [2, '우산을 접자 바닥에 물이 떨어졌어요. 왜 그럴까요?', '빗방울이 묻어서', '신발 안에서 끓어서', '천장에서 얼어서', '바닥에서 솟아서', '밖에서 비를 맞은 물건을 떠올려 보자!', '', 0],
    [2, '흙탕물이 든 컵을 가만히 두었어요. 무거운 흙은 어디에 모일까요?', '맨 아래', '맨 위', '공중', '컵 밖', '무거운 알갱이가 가라앉는 모습을 생각해 보자!', '', 0],
    [2, '빙글 돌던 팽이가 점점 느려졌어요. 계속 두면 어떻게 될까요?', '쓰러져 멈춰', '계속 더 빨라져', '높이 날아가', '나무가 자라', '손으로 더 돌려 주지 않을 때를 생각해 보자!', '', 0],
    [2, '텅 빈 상자에 장난감을 가득 넣었어요. 들면 전보다 어떨까요?', '더 무거워', '더 가벼워', '무게가 없어', '항상 똑같아', '안에 들어간 물건들의 무게를 생각해 보자!', '', 0],
    [2, '물이 든 컵을 옆으로 기울였어요. 가장자리를 넘은 물은 어떻게 될까요?', '밖으로 흘러', '종이로 변해', '컵 안에서 얼어', '거꾸로 솟아', '컵의 열린 쪽과 기울어진 방향을 살펴보자!', '', 0],
    [2, '겨울 산책에 목도리와 장갑을 챙겼어요. 함께 입기 좋은 것은 무엇일까요?', '두꺼운 외투', '수영복', '민소매', '반바지', '몸의 열이 달아나지 않게 해 주는 옷을 찾아보자!', '', 0],
    [2, '더운 여름, 햇볕 아래 오래 걸었어요. 쉬려면 어디가 좋을까요?', '나무 그늘', '뜨거운 아스팔트 위', '햇볕 드는 미끄럼틀', '차가 다니는 길', '햇빛을 가려 주고 차가 없는 곳을 생각해 보자!', '', 0],
    [2, '바람이 세게 불어요. 날아가지 않게 붙잡을 것은 무엇일까요?', '쓰고 있는 모자', '땅에 박힌 바위', '건물 벽', '큰 나무 뿌리', '가볍고 몸에서 벗겨질 수 있는 것을 찾아보자!', '', 0],
    [2, '봄 소풍에서 핀 꽃을 오래 보려면 어떻게 할까요?', '꺾지 않고 구경해', '발로 밟아', '쓰레기로 덮어', '뿌리째 뽑아', '그 자리에서 계속 자랄 수 있게 생각해 보자!', '', 0],
    [2, '가을에 떨어진 잎을 관찰해요. 무엇으로 보면 작은 줄이 잘 보일까요?', '돋보기', '목도리', '빗', '포크', '작은 것을 크게 보여 주는 도구를 찾아보자!', '', 0],
    [2, '공원에서 보호자가 보이지 않아요. 어떻게 할까요?', '안내소 직원에게 도움을 청해', '혼자 멀리 찾아가', '낯선 차에 타', '주차장으로 뛰어가', '일하는 어른이 있는 곳에서 도움받는 방법을 생각해 보자!', '', 0],
    [2, '길을 건너려는데 초록 불이 깜빡이기 시작했어요. 아직 인도에 있다면 어떻게 할까요?', '다음 신호를 기다려', '급히 뛰어들어', '눈을 감고 건너', '공을 굴리며 가', '서두르지 않고 충분한 시간이 있을 때를 생각해 보자!', '', 0],
    [2, '집에서 타는 냄새가 나요. 가까이 가지 않고 먼저 무엇을 할까요?', '어른에게 바로 알려', '이불을 덮고 숨어', '혼자 불 옆으로 가', '장난감으로 가려', '혼자 해결하려 하지 말고 도움받을 사람을 떠올려 보자!', '', 0],
    [2, '친구가 탄 그네가 앞뒤로 움직여요. 지나가려면 어떻게 할까요?', '멀찍이 돌아서 가', '친구 발을 잡아', '그네 바로 앞을 뛰어가', '그네 밑으로 기어가', '그네가 닿지 않는 길을 생각해 보자!', '', 0],
    [2, '장난감이 높은 선반 위에 있어요. 손이 닿지 않으면 어떻게 할까요?', '어른에게 꺼내 달라고 해', '서랍을 계단처럼 밟아', '의자 위에 상자를 쌓아', '손잡이에 매달려', '가구가 넘어지지 않게 도움받을 방법을 생각해 보자!', '', 0],
    [2, '친구가 내 옆에서 함께 놀고 싶어 해요. 어떻게 말하면 좋을까요?', '같이 하자', '넌 안 돼', '저리 가', '장난감 다 내 거야', '친구를 놀이에 초대하는 말을 찾아보자!', '', 0],
    [2, '블록 탑이 무너져 친구가 울먹여요. 어떻게 말하면 좋을까요?', '속상하겠다, 같이 다시 쌓자', '울면 안 놀아', '다 버리자', '네가 못해서 그래', '마음을 알아주고 도와주는 말을 찾아보자!', '', 0],
    [2, '친구가 빌려 간 공을 돌려주지 않아 속상해요. 어떻게 말하면 좋을까요?', '나도 쓰고 싶어, 이제 줄래', '공을 터뜨릴 거야', '너랑 다시는 안 놀아', '가방을 던질 거야', '내 마음과 바라는 일을 차분하게 말해 보자!', '', 0],
    [2, '놀다가 실수로 친구 그림을 찢었어요. 어떻게 할까요?', '미안하다고 하고 함께 고쳐', '못 본 척해', '친구 탓을 해', '그림을 숨겨', '내 실수를 인정하고 도울 방법을 생각해 보자!', '', 0],
    [2, '같이 놀던 친구가 조금 쉬고 싶대요. 어떻게 할까요?', '잠깐 기다려 줘', '계속 뛰라고 밀어', '못 쉬게 막아', '물건을 빼앗아', '친구의 몸과 마음도 소중하게 생각해 보자!', '', 0],
    [2, '큰 상자 안에 작은 상자가 들어 있어요. 작은 상자를 꺼내 큰 상자를 그 안에 넣을 수 있을까요?', '아니, 너무 커', '응, 물만 뿌리면 돼', '응, 언제나 꼭 맞아', '응, 저절로 작아져', '겉을 둘러싸던 쪽이 어느 쪽인지 생각해 보자!', '', 0],
    [2, '같은 양동이 두 개 중 하나에만 물을 가득 부었어요. 들어 보면 어느 것이 더 무거울까요?', '꽉 찬 쪽', '둘이 똑같아', '텅 빈 쪽', '둘 다 무게가 없어', '안에 들어간 것의 무게를 생각해 보자!', '', 0],
    [2, '똑같은 끈 두 개 중 하나를 반으로 접었어요. 펴 놓은 것과 비교하면 길이는 어떨까요?', '펼치면 같아', '영원히 더 짧아', '펴도 두 배 길어', '길이가 사라져', '자르지 않고 접기만 했다는 걸 생각해 보자!', '', 0],
    [2, '큰 공을 담으려면 입구가 넓은 어떤 물건이 좋을까요?', '바구니', '컵', '양말', '필통', '물건이 들어갈 입구를 떠올려 보자!', '', 0],
    [2, '찰흙 한 덩이를 길게 늘리기만 했어요. 무엇이 달라졌을까요?', '모양', '색깔', '냄새', '무게', '재료를 더하거나 빼지 않았다는 걸 생각해 보자!', '', 0],
    [2, '발은 없지만 소식을 싣고 집집마다 가요. 봉투에 넣어 보내는 나는 무엇일까요?', '편지', '장갑', '양말', '숟가락', '멀리 있는 사람에게 마음을 적어 보내는 것을 떠올려 보자!', '', 0],
    [2, '몸이 닳을수록 종이에 남긴 선이 길어져요. 뾰족한 끝이 있는 나는 무엇일까요?', '색연필', '가위', '자', '테이프', '종이에 문질러 색을 남기는 도구를 찾아보자!', '', 0],
    [2, '입은 없지만 글과 그림으로 이야기를 들려줘요. 장을 넘기는 나는 무엇일까요?', '책', '냄비', '신발', '돌', '여러 장을 묶어 놓은 물건을 떠올려 보자!', '', 0],
    [2, '먹지도 않는데 휴지와 과자 봉지를 삼키고, 가득 차면 비워 줘요. 나는 무엇일까요?', '쓰레기통', '발레화', '칫솔', '책상', '버릴 것을 잠시 모아 두는 곳을 떠올려 보자!', '', 0],
    [2, '둘이 마주치면 짝짝 소리가 나요. 장갑 속에 들어가는 것은 무엇일까요?', '손', '발', '귀', '코', '반가울 때 마주쳐 소리 내는 몸의 부분을 생각해 보자!', '', 0]
  ];
  // 1.10.0 묶음 나누기(2026-12-02 세미 님): 보강 묶음(more·harder·newer) 한글 문제는 여러 문제 틀이 한 패턴 이름이라 패턴 한 바퀴에서 하나로 셌다.
  // 문제 글 모양으로 실제 틀 이름을 붙인다(문제 id 는 그대로). 맞는 줄이 없으면 .test/korean-patterns.test.mjs 가 잡는다.
  const KOREAN_BUNDLE_PATTERNS = [
    [/높여 이르는/, 'honorific'],
    [/뜻일까요|이르는 말일까요/, 'word-meaning'],
    [/반대(되는|인) 낱말/, 'opposite'],
    [/바른 순서/, 'sequence'],
    [/빈칸에 어울리는 낱말/, 'mimetic-blank'],
    [/문장을 마치려면/, 'sentence-end'],
    [/소리를 나타내는|소리는 무엇|모양을 나타내는/, 'sound-shape-word'],
    [/빈칸에 맞는 낱말/, 'sentence-blank'],
    [/이름표 사이에 잘못 놓인/, 'odd-word'],
    [/바구니에 붙일|상자에 넣을/, 'word-group'],
    [/아래에 어떤 받침/, 'add-final-picture'],
    [/받침이 있는 낱말|받침이 하나도 없는/, 'has-final'],
    [/같은 받침으로 끝나는/, 'same-final'],
    [/의 모음을 .+ 바꾸면|에서 모음을/, 'vowel-swap'],
    [/의 자음을 .+ 바꾸면|에서 자음을/, 'consonant-swap'],
    [/^그림 이름 .+□/, 'picture-name-blank'],
    [/첫 자음이 같은 글자|모음이 같은 글자/, 'same-part-letter'],
    [/^\S+[와과] \S+[은는의에].*자음/, 'shared-consonant'],
    [/^\S+[와과] \S+[은는의에].*모음/, 'shared-vowel'],
    // 그림 이름의 첫 자음·모음 묻기는 같은 틀의 기존 패턴과 같은 이름.
    [/^(이|목이 긴 이) .*자음/, 'picture-consonant'],
    [/^(이|목이 긴 이) .*모음/, 'picture-vowel'],
    [/^‘.+’ /, 'situation']
  ];
  function koreanBundlePattern(prompt, fallback) {
    const found = KOREAN_BUNDLE_PATTERNS.find(([test]) => test.test(prompt));
    return found ? found[1] : fallback;
  }
  // 한글·영어는 단계(level)로 고르고 쉬움·도전은 기존 문제와 같게 정한다(한글 1~3단계·영어 1단계는 쉬움).
  const MORE_EASY_UNTIL = { korean: 3, english: 1 };
  [['korean', MORE_KOREAN], ['english', MORE_ENGLISH], ['creative', MORE_CREATIVE]].forEach(([area, rows]) => {
    rows.forEach(([step, prompt, answer, first, second, third, hint, visual, silentOptions]) => {
      const extra = { hint, pattern: area === 'korean' ? koreanBundlePattern(prompt, 'more') : 'more' };
      // 낱말 하나뿐인 visual 은 글자로 보이므로(js/learning-art.js sequenceHtml) learn: 그림 값으로 넘겨 그림만 보이게 한다(이름이 답의 실마리).
      if (visual) extra.visual = `learn:${visual}`;
      if (silentOptions) extra.silentOptions = true;
      // 화면의 모음 글자(‘ㅣ’로)는 이름(이로)으로 읽는다.
      if (/‘[ㅏㅗㅜㅣ]’로/.test(prompt)) extra.spoken = prompt.replace(/‘([ㅏㅗㅜㅣ])’로/, (_, vowel) => `${{ ㅏ: '아', ㅗ: '오', ㅜ: '우', ㅣ: '이' }[vowel]}로`);
      if (area === 'creative') {
        add(area, step, prompt, answer, [first, second, third], extra);
        return;
      }
      add(area, step <= MORE_EASY_UNTIL[area] ? 1 : 2, prompt, answer, [first, second, third], { ...extra, level: step });
    });
  });


  // 2026-11-14 가장 어려운 단계 위 문제(Codex 작성, 원본 .data/question-bank/harder-questions.json): 한글 7단계 「문장」·영어 4단계 「문장」 각 40, 창의력 「도전+」(difficulty 3) 40.
  // 힌트·한글/창의력 보기는 게임 말투(반말)로 옮겼다(‘둘째예요’ → ‘둘째’). 영어 뜻 보기는 번역 문장이라 그대로. 줄 모양은 MORE_ 와 같다.
  const HARDER_KOREAN = [
    [7, '‘수아는 이를 닦아요’ 무엇을 쓸까요?', '칫솔', '빗', '수건', '컵', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘준호는 그림을 그려요’ 무엇이 필요할까요?', '색연필', '수저', '장갑', '비누', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘헝클어진 머리를 정리해요’ 무엇을 쓰면 좋을까요?', '빗', '자', '우산', '포크', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘민지는 비를 피해요’ 머리 위에 무엇을 펼까요?', '우산', '공책', '숟가락', '양말', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘아이는 배가 고파요’ 무엇을 먹으면 좋을까요?', '밥', '물', '옷', '책', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘유나는 목이 말라요’ 무엇을 마시면 좋을까요?', '물', '밥', '빵', '떡', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘동생은 졸려서 누워요’ 어디로 가면 좋을까요?', '침대', '놀이터', '부엌', '현관', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘엄마는 겨울 장갑을 껴요’ 손이 어떻게 느껴졌을까요?', '추워', '더워', '배불러', '졸려', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘친구가 선물을 줘요’ 받은 사람의 마음은 어떨까요?', '기뻐', '화나', '졸려', '심심해', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘유나는 도움을 받았어요’ 뭐라고 인사하면 좋을까요?', '고마워', '미안해', '잘 자', '잘 가', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘민수는 책을 빌려요’ 어디에 갔을까요?', '도서관', '운동장', '수영장', '우체국', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘서아는 편지를 보내요’ 어디에 가면 좋을까요?', '우체국', '도서관', '놀이터', '목욕탕', '문장 속 사람이 하는 일과 상황을 떠올려 보자!', '', 0],
    [7, '‘나비가 □ 날아요’ 빈칸에 어울리는 낱말은 무엇일까요?', '팔랑팔랑', '데굴데굴', '쿨쿨', '엉금엉금', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘바퀴가 □ 굴러요’ 빈칸에 어울리는 낱말은 무엇일까요?', '데굴데굴', '팔랑팔랑', '깡충깡충', '꼬불꼬불', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘아기는 □ 자요’ 빈칸에 어울리는 낱말은 무엇일까요?', '쿨쿨', '주룩주룩', '깡충깡충', '데굴데굴', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘토끼가 □ 뛰어요’ 빈칸에 어울리는 낱말은 무엇일까요?', '깡충깡충', '쿨쿨', '팔랑팔랑', '엉금엉금', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘별이 □ 빛나요’ 빈칸에 어울리는 낱말은 무엇일까요?', '반짝반짝', '쿨쿨', '주룩주룩', '데굴데굴', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘비가 □ 내려요’ 빈칸에 어울리는 낱말은 무엇일까요?', '주룩주룩', '깡충깡충', '쿨쿨', '엉금엉금', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘얼음은 아주 □’ 문장을 마치려면 무엇이 알맞을까요?', '차가워', '따뜻해', '부드러워', '시끄러워', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘솜을 만지면 □’ 문장을 마치려면 무엇이 알맞을까요?', '부드러워', '뾰족해', '딱딱해', '시끄러워', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘레몬을 먹으면 □’ 문장을 마치려면 무엇이 알맞을까요?', '셔', '달아', '짜', '매워', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘설탕을 맛보면 □’ 문장을 마치려면 무엇이 알맞을까요?', '달아', '셔', '짜', '매워', '빈칸에 보기를 하나씩 넣어 읽어 보자!', '', 0],
    [7, '‘문밖에 비가 와요’ 알맞은 행동은 무엇일까요?', '우산을 펼쳐 들어', '안경을 접어 넣어', '선풍기를 세게 틀어', '연필을 길게 깎아', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘추워서 몸이 떨려요’ 알맞은 행동은 무엇일까요?', '두꺼운 외투를 걸쳐', '찬물을 가득 마셔', '부채로 바람을 만들어', '선풍기 앞에 앉아', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘햇볕에 땀이 나요’ 알맞은 행동은 무엇일까요?', '시원한 그늘로 가', '두꺼운 목도리를 둘러', '따뜻한 장갑을 껴', '두꺼운 이불을 덮어', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘책장이 너무 높아요’ 어떻게 하면 좋을까요?', '어른에게 도움을 청해', '책갈피를 먼저 만들어', '공책에 그림을 그려', '종이를 반으로 접어', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘동생이 혼자 심심해요’ 어떤 제안이 좋을까요?', '함께 놀이를 해', '불을 끄고 자', '모자를 쓰고 와', '신발을 가지런히 놓아', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘친구의 연필을 빌렸어요’ 어떻게 하면 좋을까요?', '사용한 뒤에 돌려줘', '계속 가방에 보관해', '다른 사람에게 건네', '이름표를 새로 붙여', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘바닥에 장난감이 흩어져요’ 어떤 행동이 알맞을까요?', '상자에 가지런히 넣어', '종이에 이름을 적어', '창밖을 조용히 바라봐', '물컵에 주스를 따라', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘운동하고 옷이 젖어요’ 어떤 행동이 알맞을까요?', '마른 것으로 갈아입어', '가방에서 책을 꺼내', '공책에 날짜를 써', '책상에 연필을 놓아', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘화분의 흙이 말라요’ 어떻게 하면 좋을까요?', '물을 조금 줘', '모자를 벗어 놓아', '식탁에 그릇을 놓아', '종이로 배를 접어', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '‘마당에 낙엽이 쌓여요’ 무엇을 하면 좋을까요?', '빗자루로 쓸어 모아', '비누로 손을 씻어', '숟가락으로 밥을 떠', '가위로 종이를 오려', '문장 속 상황을 떠올리고 어울리는 행동을 골라 보자!', '', 1],
    [7, '① 신발을 신어요 ② 밖으로 나가요 ③ 양말을 신어요 바른 순서는 무엇일까요?', '3 → 1 → 2', '1 → 3 → 2', '2 → 1 → 3', '3 → 2 → 1', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 껍질을 벗겨요 ② 한입 먹어요 ③ 바나나를 집어요 바른 순서는 무엇일까요?', '3 → 1 → 2', '1 → 2 → 3', '2 → 3 → 1', '3 → 2 → 1', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 그림을 완성해요 ② 종이를 꺼내요 ③ 색을 칠해요 바른 순서는 무엇일까요?', '2 → 3 → 1', '1 → 2 → 3', '3 → 1 → 2', '2 → 1 → 3', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 물을 부어요 ② 빈 컵을 놓아요 ③ 한 모금 마셔요 바른 순서는 무엇일까요?', '2 → 1 → 3', '1 → 2 → 3', '3 → 1 → 2', '2 → 3 → 1', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 상자를 닫아요 ② 선물을 넣어요 ③ 뚜껑을 열어요 바른 순서는 무엇일까요?', '3 → 2 → 1', '1 → 2 → 3', '2 → 1 → 3', '3 → 1 → 2', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 입을 헹궈요 ② 이를 닦아요 ③ 칫솔에 치약을 짜요 바른 순서는 무엇일까요?', '3 → 2 → 1', '1 → 2 → 3', '2 → 3 → 1', '3 → 1 → 2', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 이불을 덮어요 ② 잠자리에 누워요 ③ 잠옷으로 갈아입어요 바른 순서는 무엇일까요?', '3 → 2 → 1', '1 → 2 → 3', '2 → 1 → 3', '3 → 1 → 2', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0],
    [7, '① 장난감을 꺼내요 ② 놀이를 끝내요 ③ 상자에 정리해요 바른 순서는 무엇일까요?', '1 → 2 → 3', '2 → 1 → 3', '3 → 2 → 1', '1 → 3 → 2', '가장 먼저 할 일부터 차례대로 떠올려 보자!', '', 0]
  ];
  const HARDER_ENGLISH = [
    [4, '‘I like apples.’의 뜻은 무엇일까요?', '저는 사과를 좋아해요.', '저는 우유를 좋아해요.', '저는 사과를 씻어요.', '저는 바나나를 먹어요.', '좋아하는 대상이 무엇인지 살펴보자!', '', 0],
    [4, '‘I am happy.’의 뜻은 무엇일까요?', '저는 기뻐요.', '저는 졸려요.', '저는 배고파요.', '저는 슬퍼요.', '마음을 나타내는 마지막 낱말을 살펴보자!', '', 0],
    [4, '‘I am hungry.’의 뜻은 무엇일까요?', '저는 배고파요.', '저는 기뻐요.', '저는 졸려요.', '저는 목말라요.', '문장 끝에서 몸의 느낌을 나타내는 낱말을 읽어 보자!', '', 0],
    [4, '‘I can swim.’의 뜻은 무엇일까요?', '저는 수영할 수 있어요.', '저는 노래할 수 있어요.', '저는 뛸 수 있어요.', '저는 춤출 수 있어요.', '물속에서 하는 움직임을 나타내는 낱말을 찾아보자!', '', 0],
    [4, '‘I can jump.’의 뜻은 무엇일까요?', '저는 뛸 수 있어요.', '저는 수영할 수 있어요.', '저는 잘 수 있어요.', '저는 읽을 수 있어요.', '몸을 위로 움직이는 동작을 떠올려 보자!', '', 0],
    [4, '‘It is red.’의 뜻은 무엇일까요?', '그것은 빨간색이에요.', '그것은 파란색이에요.', '그것은 노란색이에요.', '그것은 초록색이에요.', '문장 끝에 있는 색 이름을 읽어 보자!', '', 0],
    [4, '‘It is big.’의 뜻은 무엇일까요?', '그것은 커요.', '그것은 작아요.', '그것은 길어요.', '그것은 짧아요.', '크기를 나타내는 마지막 낱말을 살펴보자!', '', 0],
    [4, '‘This is mine.’의 뜻은 무엇일까요?', '이것은 제 것이에요.', '이것은 제 친구예요.', '이것은 빨간색이에요.', '이것은 작은 공이에요.', '누구의 물건인지 나타내는 마지막 낱말을 살펴보자!', '', 0],
    [4, '‘a small cat’의 뜻은 무엇일까요?', '작은 고양이예요.', '큰 고양이예요.', '작은 개예요.', '큰 개예요.', '크기를 나타내는 말과 동물 이름을 함께 읽어 보자!', '', 0],
    [4, '‘a big dog’의 뜻은 무엇일까요?', '큰 개예요.', '작은 개예요.', '큰 고양이예요.', '작은 고양이예요.', '동물의 이름뿐 아니라 앞의 꾸밈말도 살펴보자!', '', 0],
    [4, '‘a blue ball’의 뜻은 무엇일까요?', '파란 공이에요.', '빨간 공이에요.', '파란 모자예요.', '노란 모자예요.', '색 이름과 물건 이름을 차례로 읽어 보자!', '', 0],
    [4, '‘two yellow ducks’의 뜻은 무엇일까요?', '노란 오리 두 마리예요.', '노란 오리 세 마리예요.', '파란 오리 두 마리예요.', '노란 개구리 두 마리예요.', '수와 색과 동물 이름을 모두 확인해 보자!', '', 0],
    [4, '‘three green frogs’의 뜻은 무엇일까요?', '초록 개구리 세 마리예요.', '초록 개구리 두 마리예요.', '노란 개구리 세 마리예요.', '초록 오리 세 마리예요.', '처음부터 끝까지 세 낱말의 뜻을 이어 보자!', '', 0],
    [4, '‘my red hat’의 뜻은 무엇일까요?', '제 빨간 모자예요.', '제 파란 모자예요.', '제 빨간 공이에요.', '제 노란 가방이에요.', '누구의 물건인지와 색과 물건 이름을 함께 살펴보자!', '', 0],
    [4, '‘Good morning!’의 뜻은 무엇일까요?', '좋은 아침이에요.', '편안한 밤 보내세요.', '고마워요.', '미안해요.', '하루 중 어느 때에 하는 인사인지 떠올려 보자!', '', 0],
    [4, '‘Good night!’의 뜻은 무엇일까요?', '편안한 밤 보내세요.', '좋은 아침이에요.', '고마워요.', '반가워요.', '잠들기 전에 나누는 인사를 생각해 보자!', '', 0],
    [4, '‘Thank you!’의 뜻은 무엇일까요?', '고마워요.', '미안해요.', '안녕히 가세요.', '좋은 아침이에요.', '도움을 받았을 때 전하는 마음을 떠올려 보자!', '', 0],
    [4, '‘Please help.’의 뜻은 무엇일까요?', '도와주세요.', '함께 읽어요.', '여기에 앉으세요.', '문을 닫으세요.', '도움이 필요할 때 쓰는 말을 떠올려 보자!', '', 0],
    [4, '‘Let\'s read.’의 뜻은 무엇일까요?', '함께 읽어요.', '함께 뛰어요.', '함께 먹어요.', '함께 그려요.', '친구와 무엇을 하자고 하는지 살펴보자!', '', 0],
    [4, '‘We are friends.’의 뜻은 무엇일까요?', '우리는 친구예요.', '우리는 가족이에요.', '우리는 배고파요.', '우리는 기뻐요.', '사람들 사이의 관계를 나타내는 마지막 낱말을 읽어 보자!', '', 0],
    [4, '책을 펼치라고 부탁하는 영어 표현은 무엇일까요?', 'Open your book.', 'Close your eyes.', 'Wash your hands.', 'Touch your nose.', '펼치는 동작과 책을 뜻하는 낱말을 함께 찾아보자!', '', 1],
    [4, '눈을 감으라고 부탁하는 영어 표현은 무엇일까요?', 'Close your eyes.', 'Open your book.', 'Wash your hands.', 'Touch your nose.', '감는 동작과 눈을 뜻하는 낱말을 함께 찾아보자!', '', 1],
    [4, '의자에 앉으라고 권하는 영어 표현은 무엇일까요?', 'Sit down.', 'Stand up.', 'Come here.', 'Look up.', '앉는 동작을 나타내는 낱말을 찾아보자!', '', 1],
    [4, '자리에서 일어서라고 권하는 영어 표현은 무엇일까요?', 'Stand up.', 'Sit down.', 'Come here.', 'Look down.', '서 있는 모습과 어울리는 낱말을 찾아보자!', '', 1],
    [4, '친구에게 이쪽으로 오라고 부르는 영어 표현은 무엇일까요?', 'Come here.', 'Sit down.', 'Stand up.', 'Good night.', '가까이 오도록 부를 때 쓰는 말을 떠올려 보자!', '', 1],
    [4, '친구에게 함께 놀자고 제안하는 영어 표현은 무엇일까요?', 'Let\'s play.', 'Let\'s read.', 'Let\'s eat.', 'Let\'s sleep.', '함께 하자는 말 뒤에 어떤 동작이 오는지 살펴보자!', '', 1],
    [4, '물건을 건네며 여기 있다고 말하는 영어 표현은 무엇일까요?', 'Here you are.', 'I am happy.', 'See you soon.', 'Good morning.', '상대에게 물건을 줄 때 하는 말을 떠올려 보자!', '', 1],
    [4, '실수로 친구와 부딪혀 사과하는 영어 표현은 무엇일까요?', 'I\'m sorry.', 'Thank you.', 'Good morning.', 'Well done.', '실수한 뒤 상대의 마음을 달래는 말을 찾아보자!', '', 1],
    [4, '헤어지며 나중에 다시 만나자고 인사하는 영어 표현은 무엇일까요?', 'See you.', 'Thank you.', 'Good morning.', 'Well done.', '만날 때와 헤어질 때의 인사를 구별해 보자!', '', 1],
    [4, '친구가 잘 해냈을 때 칭찬하는 영어 표현은 무엇일까요?', 'Well done.', 'Good night.', 'See you.', 'Please help.', '잘한 친구를 격려하는 마음을 떠올려 보자!', '', 1],
    [4, '‘I ____ Sam.’에서 자신을 소개하려면 빈칸에 무엇이 들어갈까요?', 'am', 'is', 'are', 'can', '자신을 가리키는 말에 이어지는 짝을 떠올려 보자!', '', 1],
    [4, '‘He ____ happy.’의 빈칸에 알맞은 말은 무엇일까요?', 'is', 'am', 'are', 'like', '한 사람을 가리키는 말에 이어지는 짝을 떠올려 보자!', '', 1],
    [4, '‘We ____ friends.’의 빈칸에 알맞은 말은 무엇일까요?', 'are', 'am', 'is', 'can', '여럿을 가리키는 말에 이어지는 짝을 떠올려 보자!', '', 1],
    [4, '‘I like ____.’에서 사과를 뜻하는 말은 무엇일까요?', 'apples', 'books', 'dogs', 'balls', '좋아하는 대상이 먹는 과일인지 살펴보자!', '', 1],
    [4, '‘a ____ dog’에서 크다는 뜻을 넣으려면 무엇이 알맞을까요?', 'big', 'small', 'red', 'blue', '크기를 나타내는 꾸밈말을 찾아보자!', '', 1],
    [4, '‘a ____ ball’에서 빨간색을 넣으려면 무엇이 알맞을까요?', 'red', 'blue', 'green', 'yellow', '문장 속 물건의 색을 떠올려 보자!', '', 1],
    [4, '‘____ cats’에서 고양이 두 마리를 나타내려면 무엇이 알맞을까요?', 'two', 'one', 'three', 'four', '동물 이름 앞에서 수를 나타내는 말을 찾아보자!', '', 1],
    [4, '‘I can ____.’에서 헤엄칠 수 있다고 말하려면 무엇이 알맞을까요?', 'swim', 'jump', 'sing', 'dance', '물에서 하는 움직임을 나타내는 낱말을 찾아보자!', '', 1],
    [4, '‘Good ____!’에서 아침 인사를 완성하려면 무엇이 알맞을까요?', 'morning', 'night', 'bye', 'cat', '하루가 시작되는 때를 뜻하는 낱말을 찾아보자!', '', 1],
    [4, '‘Thank ____!’에서 감사 인사를 완성하려면 무엇이 알맞을까요?', 'you', 'me', 'we', 'they', '고마운 마음을 전하는 상대를 떠올려 보자!', '', 1]
  ];
  const HARDER_CREATIVE = [
    [3, '준서는 나래보다 먼저, 나래는 다온보다 먼저, 다온은 하린보다 먼저 왔어요. 나래는 몇 번째로 왔을까요?', '둘째', '첫째', '셋째', '넷째', '먼저 온 사람부터 한 줄로 세워 보자!', '', 0],
    [3, '민호는 수아보다 뒤에, 수아는 유나보다 뒤에, 유나는 태오보다 뒤에 섰어요. 태오는 몇 번째일까요?', '첫째', '둘째', '셋째', '넷째', '뒤에 선 사람의 앞에 누가 있는지 이어 보자!', '', 0],
    [3, '주하는 예린보다 크고, 예린은 도윤보다 크고, 도윤은 지후보다 커요. 키 큰 순서로 세우면 도윤은 몇 번째일까요?', '셋째', '첫째', '둘째', '넷째', '키를 나타내는 막대 네 개를 차례로 놓아 보자!', '', 0],
    [3, '지민은 유리보다 늦게, 유리는 소미보다 늦게, 소미는 건우보다 늦게 마쳤어요. 지민은 몇 번째로 마쳤을까요?', '넷째', '첫째', '둘째', '셋째', '빨리 마친 사람부터 순서를 만들어 보자!', '', 0],
    [3, '빨간 기둥은 노란 것보다 낮고, 노란 기둥은 초록 것보다 낮고, 초록 기둥은 파란 것보다 낮아요. 높은 순서에서 노란 기둥은 몇 번째일까요?', '셋째', '첫째', '둘째', '넷째', '낮은 것부터 놓은 뒤 반대 방향으로 살펴보자!', '', 0],
    [3, '집에서 공원은 서점보다 가깝고, 서점은 빵집보다 가깝고, 빵집은 도서관보다 가까워요. 가까운 순서에서 공원은 몇 번째일까요?', '첫째', '둘째', '셋째', '넷째', '멀고 가까운 관계를 길 위에 표시해 보자!', '', 0],
    [3, '종이배를 만들어요. 지훈은 보미보다 늦게, 보미는 채은보다 늦게, 채은은 시우보다 늦게 끝냈어요. 보미는 몇 번째로 끝냈을까요?', '셋째', '첫째', '둘째', '넷째', '먼저 끝낸 사람부터 손가락으로 짚어 보자!', '', 0],
    [3, '하루는 아람보다 앞에, 아람은 누리보다 앞에, 누리는 세나보다 앞에 앉았어요. 아람은 몇 번째일까요?', '둘째', '첫째', '셋째', '넷째', '앞쪽 자리부터 한 사람씩 놓아 보자!', '', 0],
    [3, '보슬보슬 내리는 날 양손에 짐을 들어요. 몸이 덜 젖고 손도 자유로우려면 무엇이 좋을까요?', '비옷', '우산', '목도리', '모자', '젖지 않는 조건과 두 손을 쓰는 조건을 따로 확인해 보자!', '', 0],
    [3, '소풍에서 마실 것을 챙겨요. 흔들리는 가방에서 쏟아지지 않게 뚜껑도 잠그려면 무엇이 좋을까요?', '물병', '컵', '필통', '접시', '담을 수 있는지와 잠글 수 있는지를 각각 확인해 보자!', '', 0],
    [3, '밤에 그림을 그려요. 종이 주변만 환하게 하고 두 손도 쓸 수 있으려면 무엇이 좋을까요?', '스탠드', '손에 든 손전등', '천장 조명', '꽃병', '비추는 범위와 손이 자유로운지를 함께 비교해 보자!', '', 0],
    [3, '깃털이 있고 물 위에서 헤엄도 치는 동물에게 먹이를 줘요. 누가 받을까요?', '오리', '참새', '물고기', '토끼', '겉모습으로 먼저 나눈 뒤 움직임을 확인해 보자!', '', 0],
    [3, '소꿉가게에서 껍질이 노랗고 모양도 길쭉한 것을 골라요. 무엇을 담을까요?', '바나나', '레몬', '오이', '딸기', '색으로 추린 뒤 생김새도 확인해 보자!', '', 0],
    [3, '햇빛이 통과하고, 벽에도 달려 있는 것을 찾아요. 무엇일까요?', '창문', '거울', '안경', '의자', '빛이 지나는지와 놓이는 위치를 함께 생각해 보자!', '', 0],
    [3, '밖에서 웅덩이를 밟아도 젖지 않게 발을 감싸려면 무엇이 좋을까요?', '장화', '양말', '우산', '장갑', '몸의 어느 부분을 가리는지와 젖는지를 차례로 살펴보자!', '', 0],
    [3, '종이를 접지 않고 넣어요. 열어 보지 않아도 담긴 것이 보여야 한다면 무엇이 좋을까요?', '투명 파일', '속이 안 보이는 봉투', '유리컵', '작은 필통', '넣는 모양과 보이는 정도를 따로 따져 보자!', '', 0],
    [3, '밖이 쌀쌀한데 걸친 옷이 흠뻑 젖었어요. 편안히 산책하려면 어떻게 준비할까요?', '마른 외투로 갈아입어', '젖은 외투를 계속 입어', '마른 민소매만 입어', '젖은 옷 위에 리본을 달아', '추위와 축축함을 함께 해결할 방법을 골라 보자!', '', 0],
    [3, '장난감이 어두운 소파 밑으로 굴러갔어요. 팔도 닿지 않는다면 어떻게 꺼낼까요?', '손전등을 비추고 긴 집게를 써', '손전등만 비추며 바라봐', '짧은 숟가락만 뻗어', '소파 위에 인형을 놓아', '보이지 않는 문제와 거리가 먼 문제를 따로 해결해 보자!', '', 0],
    [3, '아기가 곁에서 자는데 인형에 먼지가 묻었어요. 잠을 깨우지 않고 어떻게 깨끗하게 할까요?', '물수건으로 살살 닦아', '청소기를 크게 틀어', '큰 소리로 먼지를 불어', '조용히 그대로 두어', '소음을 줄이는 방법과 더러움을 없애는 방법을 함께 생각해 보자!', '', 0],
    [3, '빗방울이 들이쳐 바닥까지 축축해졌어요. 계속 젖는 것도 막고, 이미 고인 것도 없애려면 어떻게 할까요?', '창문을 닫고 걸레로 닦아', '바닥만 닦고 계속 열어 둬', '창문만 닫고 고인 것은 둬', '가구를 밖으로 옮겨', '새로 생기는 까닭을 막은 뒤 남은 흔적을 해결해 보자!', '', 0],
    [3, '읽던 이야기를 내일 이어 보고 싶어요. 어린 동생의 낙서도 막으려면 어떻게 보관할까요?', '책갈피를 끼우고 보호자께 맡겨', '책갈피만 끼워 바닥에 놓아', '표시 없이 보호자께 맡겨', '펼쳐서 동생에게 건네', '다시 찾을 자리와 동생의 손이 닿는지를 함께 살펴보자!', '', 0],
    [3, '소풍에서 과자가 바람에 날리고 개미도 다가와요. 어떻게 보관하는 게 좋을까요?', '밀폐 용기에 담아', '무거운 접시에 펼쳐', '얇은 종이로만 덮어', '풀밭에 그대로 놓아', '날아가는 문제와 작은 벌레가 오는 문제를 함께 해결해 보자!', '', 0],
    [3, '조용한 도서관이에요. 멀리 있는 친구에게 목소리는 안 들려도 서로 얼굴은 보인다면 어떻게 인사할까요?', '손을 흔들어', '큰 소리로 불러', '작게 속삭여', '뒤돌아 숨어', '소리 없이도 상대가 알아챌 방법을 찾아보자!', '', 0],
    [3, '블록이 한 통에 섞였어요. 동그란 조각부터 찾고 그중 빨간 것만 쓰려면 어떻게 할까요?', '생김새로 모은 뒤 색을 골라', '색만 보고 모두 가져와', '동그란 조각을 전부 써', '아무 조각이나 집어', '첫 조건으로 나눈 다음 남은 조건을 적용해 보자!', '', 0],
    [3, '운동을 마쳐 땀에 젖었어요. 잠시 뒤 찬 곳으로 가야 한다면 몸이 식지 않게 어떻게 준비할까요?', '수건으로 닦고 겉옷을 걸쳐', '땀만 닦고 얇게 입어', '젖은 채로 찬 곳에 서', '부채질을 계속해', '축축함을 없앤 뒤 달라질 온도도 생각해 보자!', '', 0],
    [3, '소풍 갈 때 우유를 챙겨요. 상하지 않고, 가방 안에서 새지도 않으려면 어떻게 할까요?', '마개를 잠가 보냉 주머니에 넣어', '마개만 잠가 햇볕에 놓아', '뚜껑 없이 차가운 곳에 놓아', '따뜻한 이불로만 감싸', '새는 것을 막는 방법과 시원하게 지키는 방법을 함께 확인해 보자!', '', 0],
    [3, '빈 테두리가 있는 그림이에요. 물감은 아직 축축하고 바람에 종이도 날아가려 한다면 어떻게 할까요?', '모서리를 눌러 고정하고 말려', '젖은 면 위에 책을 덮어', '손으로 문질러', '종이를 그대로 밖에 놓아', '그린 면을 건드리지 않으면서 움직임을 막을 방법을 찾아보자!', '', 0],
    [3, '친구 둘이 같은 놀잇감을 원해요. 한 사람씩만 쓸 수 있고 먼저 할 사람도 못 정했다면 어떻게 할까요?', '가위바위보로 순번을 정해 번갈아', '가위바위보로 이긴 사람만 계속 놀아', '번갈자고만 하고 서로 먼저 쓰겠다고 다퉈', '둘이 억지로 동시에 써', '먼저 쓸 사람을 정한 뒤 나중 사람의 기회도 생각해 보자!', '', 0],
    [3, '과일에 모래가 묻었어요. 바닥에 닿으면 다시 더러워진다면 어떻게 할까요?', '헹군 뒤 깨끗한 그릇에 담아', '헹군 뒤 바닥에 놓아', '씻지 않고 그릇에 담아', '바닥에서 굴려', '처음의 더러움을 없애고 다시 묻지 않게 하는 순서를 골라 보자!', '', 0],
    [3, '그림을 붙일 벽에 먼지가 많아요. 준비한 풀도 말라서 붙지 않는다면 어떻게 할까요?', '깨끗이 닦고 새 테이프로 고정해', '먼지만 닦고 마른 풀을 계속 써', '먼지를 그대로 두고 새 테이프만 써', '그림을 바닥에 펼쳐 둬', '붙일 곳의 상태와 준비한 도구를 각각 확인해 보자!', '', 0],
    [3, '친구들이 차례를 기다리며 통로를 막고 있어요. 다른 사람도 지나갈 수 있게 어떻게 설까요?', '벽 쪽으로 붙어 일렬로 서', '문 앞을 넓게 둘러싸', '그 자리에 계속 기다려', '통로에 가로로 늘어서', '다른 사람이 지날 자리와 순서를 함께 지킬 방법을 찾아보자!', '', 0],
    [3, '공을 선반에 놓으면 굴러가요. 나중에 찾기도 쉬우려면 어떻게 정리할까요?', '속이 보이는 바구니에 담아', '속이 안 보이는 봉투에 꽁꽁 싸', '선반 가장자리에 놓아', '눈에 안 보이는 틈에 넣어', '움직임을 막는 조건과 쉽게 찾는 조건을 함께 확인해 보자!', '', 0],
    [3, '똑같은 얼음을 햇볕과 그늘에 놓았어요. 햇볕 쪽만 빨리 작아졌다면 오래 남겨 두려고 어디로 옮길까요?', '서늘한 실내', '햇볕 아래', '난로 옆', '따뜻한 방바닥', '무엇이 빨리 작아지게 했는지 찾고 반대 환경을 골라 보자!', '', 0],
    [3, '젖은 천 두 장 중 바람이 통하는 쪽이 더 빨리 말랐어요. 다음 빨래는 어떻게 널까요?', '서로 띄워 걸어', '꽁꽁 뭉쳐 놓아', '겹겹이 포개 놓아', '밀폐 상자에 넣어', '빨라진 까닭을 떠올리고 같은 효과가 생길 배치를 골라 보자!', '', 0],
    [3, '같은 양의 주스를 좁고 긴 잔에서 넓고 낮은 잔으로 남김없이 옮겼어요. 마실 수 있는 양은 어떨까요?', '변하지 않아', '더 많아져', '더 적어져', '모두 사라져', '높이와 실제로 옮겨 간 양을 구별해 보자!', '', 0],
    [3, '화분 두 개를 같은 곳에 두고 한쪽 흙만 흠뻑 적셨어요. 그쪽만 싱싱해졌다면 나머지는 어떻게 도울까요?', '물을 조금 줘', '더 큰 소음', '두꺼운 포장지', '장난감', '두 화분에서 달랐던 돌봄을 찾고 부족한 것을 생각해 보자!', '', 0],
    [3, '장난감 차를 같은 힘으로 굴렸어요. 까칠한 바닥보다 반들반들한 바닥에서 더 멀리 갔다면 새 길은 무엇으로 만들까요?', '평평한 나무판', '울퉁불퉁한 돌길', '푹신한 털실 뭉치', '두꺼운 모래밭', '멀리 간 까닭을 찾고 비슷한 표면을 새 재료에서 찾아보자!', '', 0],
    [3, '놀이에서 노란 문을 지나면 모자를 써요. 모자를 쓴 사람은 북을 친다면, 노란 문을 지난 친구는 마지막에 어떻게 할까요?', '둥둥 울려', '신발을 벗어', '바닥에 누워', '색종이를 접어', '첫 규칙의 결과가 두 번째 규칙과 어떻게 이어지는지 살펴보자!', '', 0],
    [3, '둥근 찰흙을 길게 늘렸다가 납작하게 눌렀어요. 떼어 내거나 보태지 않았다면 무게는 어떨까요?', '똑같아', '훨씬 무거워져', '아주 가벼워져', '아예 없어져', '생김새가 달라진 것과 덩이 자체가 늘고 줄었는지를 나눠 보자!', '', 0],
    [3, '박수에는 앞으로 움직이고 종소리에는 멈추는 놀이예요. 손뼉, 딸랑, 손뼉 소리를 들었다면 몇 번 이동했을까요?', '두 차례', '한 차례', '세 차례', '전혀 움직이지 않아', '들린 소리를 규칙에 맞춰 바꾸고 움직인 때만 세어 보자!', '', 0]
  ];
  [['korean', HARDER_KOREAN], ['english', HARDER_ENGLISH], ['creative', HARDER_CREATIVE]].forEach(([area, rows]) => {
    rows.forEach(([step, prompt, answer, first, second, third, hint, visual, silentOptions]) => {
      const extra = { hint, pattern: area === 'korean' ? koreanBundlePattern(prompt, 'harder') : 'harder' };
      if (visual) extra.visual = `learn:${visual}`;
      if (silentOptions) extra.silentOptions = true;
      if (area === 'creative') add(area, step, prompt, answer, [first, second, third], extra);
      else add(area, 2, prompt, answer, [first, second, third], { ...extra, level: step });
    });
  });


  // 기존 문제 id를 유지하도록 큰 수의 가르기는 마지막에 덧붙인다.
  // 낱개가 있으면 몇십과 낱개로, 정십이면 10과 나머지 몇십으로 나눈다(받아내림 없음).
  for (let total = 21; total <= 100; total++) {
    const ones = total % 10;
    const parts = ones ? [total - ones, ones] : [10, total - 10];
    for (const part of new Set(parts)) addSplitting(total, part);
  }

  // ── 2026-11-30 문제 늘리기(1.5.0). 기존 문제 id 가 바뀌지 않도록 모두 여기(맨 끝)에 덧붙인다. ──

  // 셈 빈칸(5·10까지): 「2 + □ = 5」·「5 − □ = 2」. 덧셈·뺄셈 유형이라 셈 절반에 섞여 나온다.
  for (let total = 2; total <= 10; total++) {
    for (let have = 1; have < total; have++) {
      const answer = total - have;
      const level = mathLevel(total);
      add('math', 1, `${have} + □ = ${total}`, answer, rankedDistractors(answer, total, rankTurn++ % 4), {
        kind: 'add', pattern: 'add-blank', level, hint: `${have}에서 ${total}까지 손가락을 하나씩 펴며 세어 보자!`
      });
      add('math', 1, `${total} − □ = ${have}`, answer, rankedDistractors(answer, total, rankTurn++ % 4), {
        kind: 'subtract', pattern: 'subtract-blank', level, hint: `${total}개에서 몇 개를 덜어 내야 ${have}개가 남을까?`
      });
    }
  }

  // 한글 자음 단계: 자음 순서와 그림 이름의 첫 자음.
  consonantLetters.slice(0, -1).forEach((letter, index) => {
    add('korean', 1, `‘${letter}’ 다음에 오는 자음은?`, consonantLetters[index + 1], neighbors(consonantLetters, index, [2, 5, 9]), { pattern: 'consonant-next',
      level: 1, silentOptions: true, hint: 'ㄱ, ㄴ, ㄷ, ㄹ… 차례로 불러 보자!'
    });
  });
  const firstSoundOf = word => CHO[Math.floor((word.charCodeAt(0) - 0xAC00) / 588)];
  const vowelOf = word => JUNG[Math.floor((word.charCodeAt(0) - 0xAC00) % 588 / 28)];
  // 그림(LEARN_PICTURES)이 있고 첫소리가 기본 자음인 낱말. 기존 자음 문제 그림(돼지·레몬·자전거·코끼리·피자·호랑이)은 뺐다.
  const FIRST_CONSONANT_WORDS = ['가방', '고래', '나무', '눈사람', '달팽이', '당근', '로봇', '모자', '바나나', '버스', '사과', '수박',
    '오리', '우산', '장갑', '참외', '치즈', '컵', '토끼', '토마토', '포도', '해바라기', '하늘'];
  FIRST_CONSONANT_WORDS.forEach((word, index) => {
    const answer = firstSoundOf(word);
    const others = [3, 7, 10, 12].map(step => consonantLetters[(consonantLetters.indexOf(answer) + step) % consonantLetters.length]).filter(letter => letter !== answer).slice(0, 3);
    add('korean', 1, '이 그림 이름은 어떤 자음으로 시작할까요?', answer, others, { pattern: 'picture-consonant', level: 1, visual: `learn:${word}`, silentOptions: true, hint: '그림 이름을 천천히 소리 내어 보자. 처음 소리는?' });
  });

  // 한글 모음 단계: 짧은 막대 자리 바꾸기·더하기·빼기, 그림 이름 첫 글자의 모음.
  const MIRROR_VOWELS = [['ㅏ', 'ㅓ'], ['ㅓ', 'ㅏ'], ['ㅑ', 'ㅕ'], ['ㅕ', 'ㅑ'], ['ㅗ', 'ㅜ'], ['ㅜ', 'ㅗ'], ['ㅛ', 'ㅠ'], ['ㅠ', 'ㅛ']];
  MIRROR_VOWELS.forEach(([from, to], index) => {
    add('korean', 1, `‘${from}’의 짧은 막대를 반대쪽으로 옮기면 어떤 모음일까요?`, to, neighbors(vowelLetters.filter(letter => letter !== to && letter !== from), index, [0, 3, 5]), { pattern: 'vowel-flip',
      level: 2, silentOptions: true, hint: '긴 막대는 그대로, 짧은 막대만 건너편으로!'
    });
  });
  const DOUBLE_VOWELS = [['ㅏ', 'ㅑ'], ['ㅓ', 'ㅕ'], ['ㅗ', 'ㅛ'], ['ㅜ', 'ㅠ']];
  DOUBLE_VOWELS.forEach(([single, double], index) => {
    const lures = vowelLetters.filter(letter => letter !== single && letter !== double);
    add('korean', 1, `‘${single}’에 짧은 막대를 하나 더 붙이면 어떤 모음일까요?`, double, [single, ...neighbors(lures, index * 2, [0, 3])], { pattern: 'vowel-add-bar',
      level: 2, silentOptions: true, hint: '짧은 막대가 두 개가 되는 모음을 찾아보자!'
    });
    add('korean', 1, `‘${double}’에서 짧은 막대 하나를 빼면 어떤 모음일까요?`, single, [double, ...neighbors(lures, index * 2 + 1, [0, 3])], { pattern: 'vowel-remove-bar',
      level: 2, silentOptions: true, hint: '짧은 막대가 하나만 남는 모음을 찾아보자!'
    });
  });
  // 기존 모음 문제 그림(나비·거북이·소·구름·기린·무지개·양·연필)은 뺐다.
  ['가위', '사자', '바다', '버스', '오이', '모자', '우유', '기차', '시계', '피자', '이불', '수박', '우산', '바나나', '토끼', '포도', '양말', '병아리', '얼음', '고양이']
    .forEach((word, index) => {
      const answer = vowelOf(word);
      const others = [2, 4, 7].map(step => vowelLetters[(vowelLetters.indexOf(answer) + step + index) % vowelLetters.length]).filter(letter => letter !== answer);
      while (others.length < 3) others.push(vowelLetters.find(letter => letter !== answer && !others.includes(letter)));
      add('korean', 1, '이 그림 이름의 첫 글자에 들어 있는 모음은?', answer, others, { pattern: 'picture-vowel', level: 2, visual: `learn:${word}`, silentOptions: true, hint: '첫 글자를 길게 소리 내어 보자. 끝에 남는 소리는?' });
    });

  // 영어 알파벳 단계: 네 글자 줄에서 빈칸 글자(대문자 23·소문자 15).
  function alphabetGap(letters, start, blank) {
    const row = [...letters.slice(start, start + 4)];
    const answer = row[blank];
    row[blank] = '□';
    const far = [5, 9, 14].map(step => letters[(start + blank + step) % 26]);
    add('english', 1, `${row.join(', ')} 빈칸에 들어갈 글자는?`, answer, far, { pattern: 'alphabet-gap', level: 1, silentOptions: true, hint: 'A, B, C… 노래를 부르며 차례를 따라가 보자!', spoken: `${row.join(', ').replace('□', '빈칸')}. 빈칸에 들어갈 글자는?` });
  }
  for (let start = 0; start <= 22; start++) alphabetGap(alphabet, start, 1 + start % 3);
  for (let start = 0; start <= 14; start++) alphabetGap(alphabet.toLowerCase(), start, 1 + (start + 1) % 3);

  // 시계 보기(초1 2학기 「몇 시·몇 시 30분」). 6세부터(SIX_UP, 2026-12-13 세미 님 「시계는 6세부터」), 시계 그림은 js/learning-art.js 가 ‘clock:3:00’ 값으로 그린다.
  const SIX_UP = { minLevel: 20 };
  // 폰에서 「몇 / 시 몇 분」처럼 낱말 사이에서 줄이 바뀌지 않게, 시각을 묻는 말은 줄바꿈 없는 띄어쓰기(U+00A0)로 묶는다. 읽기는 그대로다.
  const glue = text => text.replace(/ /g, '\u00a0');
  const hourAfter = (hour, step) => (hour - 1 + step + 12) % 12 + 1;
  const clockToken = (hour, minute) => `clock:${hour}:${String(minute).padStart(2, '0')}`;
  const distinct = (answer, candidates) => [...new Set(candidates.filter(value => value !== answer))].slice(0, 3);
  for (let hour = 1; hour <= 12; hour++) {
    const next = hourAfter(hour, 1), before = hourAfter(hour, -1);
    // 흔한 실수: 긴 바늘(12)을 몇 시로 읽기, 바늘 둘을 바꿔 읽기.
    add('math', 2, `시계가 가리키는 시각은 ${glue('몇 시일까요?')}`, `${hour}시`, distinct(`${hour}시`, [`${next}시`, `${before}시`, '12시', '6시']), {
      ...SIX_UP, kind: 'clock', pattern: 'clock-hour', visual: clockToken(hour, 0), hint: '짧은 바늘이 가리키는 수가 몇 시야!'
    });
    const swapped = hour === 12 ? clockToken(6, 0) : clockToken(12, hour * 5);
    add('math', 2, `${hour}시를 가리키는 시계는 ${glue('어느 것일까요?')}`, clockToken(hour, 0), distinct(clockToken(hour, 0), [clockToken(next, 0), swapped, clockToken(before, 0)]), {
      ...SIX_UP, kind: 'clock', pattern: 'clock-hour-pick', silentOptions: true, hint: '짧은 바늘이 그 수를, 긴 바늘이 12를 가리키는 시계를 찾아보자!'
    });
    add('math', 2, `시계가 가리키는 시각은 ${glue('몇 시 몇 분일까요?')}`, `${hour}시 30분`, [`${next}시 30분`, `${before}시 30분`, `${hour}시`], {
      ...SIX_UP, kind: 'clock', pattern: 'clock-half', visual: clockToken(hour, 30), hint: '긴 바늘이 6이면 30분! 짧은 바늘은 지나온 수를 읽어.'
    });
    add('math', 2, `${glue(`${hour}시 30분`)}을 가리키는 시계는 ${glue('어느 것일까요?')}`, clockToken(hour, 30), [clockToken(next, 30), clockToken(hour, 0), clockToken(before, 30)], {
      ...SIX_UP, kind: 'clock', pattern: 'clock-half-pick', silentOptions: true, hint: '긴 바늘은 6, 짧은 바늘은 두 수 사이에 있는 시계야!'
    });
  }

  // 크기·무게 비교(누리과정 측정). 실제 크기 무리 다섯 칸, 보기는 ARASAAC 그림 낱말. 쉬움은 멀리 떨어진 무리끼리, 도전은 이웃 무리끼리.
  const SIZE_TIERS = [
    ['개미', '무당벌레', '벌', '씨앗', '동전'],
    ['사과', '컵', '병아리', '달팽이', '연필'],
    ['고양이', '강아지', '토끼', '의자', '가방'],
    ['소', '말', '냉장고', '자동차', '침대'],
    ['코끼리', '기린', '고래', '비행기', '기차']
  ];
  // [쉬움 여부, 큰 것 묻기, 답 무리, 오답 무리 셋]
  const SIZE_SETS = [
    [1, true, 4, [0, 1, 1]], [1, true, 3, [0, 0, 1]], [1, true, 2, [0, 0, 0]],
    [1, false, 0, [3, 4, 4]], [1, false, 1, [4, 4, 3]], [1, false, 0, [2, 3, 4]],
    [2, true, 4, [3, 3, 2]], [2, true, 3, [2, 2, 1]], [2, true, 2, [1, 1, 0]],
    [2, false, 0, [1, 1, 2]], [2, false, 1, [2, 2, 3]], [2, false, 2, [3, 3, 4]]
  ];
  SIZE_SETS.forEach(([difficulty, biggest, answerTier, otherTiers], setIndex) => {
    for (let index = 0; index < 5; index++) {
      const answer = SIZE_TIERS[answerTier][index];
      const others = otherTiers.map((tier, slot) => SIZE_TIERS[tier][(index + slot * 2 + setIndex) % 5]);
      const heavy = index % 2 === 1;
      const prompt = biggest ? (heavy ? '이 중 가장 무거운 것은 무엇일까요?' : '이 중 가장 큰 것은 무엇일까요?') : (heavy ? '이 중 가장 가벼운 것은 무엇일까요?' : '이 중 가장 작은 것은 무엇일까요?');
      add('math', difficulty, prompt, answer, others, { kind: 'measure', pattern: biggest ? (heavy ? 'measure-heavy' : 'measure-big') : (heavy ? 'measure-light' : 'measure-small'), hint: '실제로 옆에 나란히 놓았다고 떠올려 보자!' });
    }
  });

  // 그림이 들어와야 켜는 유형(docs/art/quiz-position-money-spec.md). 문제는 늘 만들어 id 를 고정하고, pick 이 ART_READY 로 거른다.
  const ART_READY = Object.freeze({ position: true, money: true });
  // 위치(누리과정 공간): 그림 ‘position:<기준>-<위치>-<주인공>’ → img/art/position/….png.
  const POSITION_WORDS = { on: '위', under: '아래', in: '안', out: '밖', front: '앞', behind: '뒤' };
  const POSITION_THINGS = { table: '탁자', bed: '침대', box: '상자', basket: '바구니', chair: '의자', tree: '나무' };
  const POSITION_MOVERS = { cat: '고양이는', dog: '강아지는', ball: '공은', teddy: '곰 인형은' };
  const POSITION_SCENES = [
    ['table', ['on', 'under'], ['cat', 'dog', 'ball', 'teddy']], ['bed', ['on', 'under'], ['cat', 'teddy']],
    ['box', ['in', 'out'], ['cat', 'dog', 'ball', 'teddy']], ['basket', ['in', 'out'], ['ball', 'cat']],
    ['chair', ['front', 'behind'], ['cat', 'dog', 'ball', 'teddy']], ['tree', ['front', 'behind'], ['dog', 'ball']]
  ];
  // 오답은 짝(위↔아래 등)과, 그 그림에서 함께 맞다고 볼 수 있는 말을 뺀 둘(그림 대조: docs/art/quiz-position-money/position-contact-sheet-v2.png).
  // 의자 뒤는 등받이 위로 머리만 보여 「위」, 나무 뒤는 옆으로 빼꼼해 「밖」, 의자 앞은 다리 옆 바닥이라 「아래」·「밖」, 탁자·침대 아래는 다리 사이라 「앞」·「밖」, 상자 안은 머리가 테두리 위로 나와 「위」를 뺀다.
  const POSITION_LURES = {
    on: ['under', 'in', 'behind'], under: ['on', 'in', 'behind'], in: ['out', 'under', 'front'],
    out: ['in', 'on', 'under'], front: ['behind', 'on', 'in'], behind: ['front', 'under', 'in']
  };
  for (const [thing, places, movers] of POSITION_SCENES) {
    for (const place of places) {
      for (const mover of movers) {
        const answer = POSITION_WORDS[place];
        const others = POSITION_LURES[place].map(other => POSITION_WORDS[other]);
        add('math', ['front', 'behind'].includes(place) ? 2 : 1, `${POSITION_MOVERS[mover]} ${POSITION_THINGS[thing]}의 어디에 있을까요?`, answer, others, {
          kind: 'position', pattern: 'position', art: 'position', visual: `position:${thing}-${place}-${mover}`, hint: `${POSITION_THINGS[thing]}를 기준으로 살펴보자!`
        });
      }
    }
  }
  // 돈 세기(10원씩·100원씩 뛰어 세기, 도전). 그림 ‘100원’ 낱말 → img/art/money/coin-100.png(js/learning-art.js).
  const won = amount => `${amount}원`;
  const coinRow = coins => coins.map(won).join(', ');
  function addMoney(coins, distractors) {
    const total = coins.reduce((sum, coin) => sum + coin, 0);
    add('math', 2, '모두 얼마일까요?', won(total), distinct(won(total), distractors.filter(value => value > 0).map(won)), {
      kind: 'money', pattern: 'money-total', art: 'money', visual: coinRow(coins), hint: '큰 돈부터 세고, 작은 돈을 이어서 세어 보자!'
    });
  }
  for (let count = 2; count <= 9; count++) {
    const total = count * 10;
    addMoney(Array(count).fill(10), [total + 10, total - 10, count, total + 20]);
  }
  for (let count = 2; count <= 9; count++) {
    const total = count * 100;
    addMoney(Array(count).fill(100), [total + 100, total - 100, count * 10, total + 200]);
  }
  for (let hundreds = 1; hundreds <= 3; hundreds++) {
    for (let tens = 1; tens <= 4; tens++) {
      const total = hundreds * 100 + tens * 10;
      addMoney([...Array(hundreds).fill(100), ...Array(tens).fill(10)], [total + 10, total - 10, (hundreds + tens) * 10, (hundreds + tens) * 100]);
    }
  }
  for (let count = 2; count <= 4; count++) addMoney(Array(count).fill(50), [count * 50 + 50, count * 50 - 50, count * 10, count * 100]);
  for (let count = 1; count <= 4; count++) {
    const total = 500 + count * 100;
    addMoney([500, ...Array(count).fill(100)], [total + 100, total - 100, (count + 1) * 100, 500 + count * 10]);
  }
  [[100, 10, 10], [500, 100, 5], [100, 50, 2], [1000, 100, 10]].forEach(([big, small, answer]) => {
    add('math', 2, '왼쪽 돈 하나는 오른쪽 동전 몇 개와 같을까요?', `${answer}개`, distinct(`${answer}개`, [answer + 1, answer - 1, answer * 2, 3].filter(value => value > 0).map(value => `${value}개`)), {
      kind: 'money', pattern: 'money-coins', art: 'money', visual: coinRow([big, small]), hint: '오른쪽 동전으로 왼쪽 돈만큼 뛰어 세어 보자!'
    });
  });

  // 손으로 쓴 보강 문제(한글 7단계 「문장」·영어 4단계 「문장」 각 40, 창의력 쉬움·도전+ 각 40). 줄 모양은 HARDER_ 와 같다.
  const SOUND_HINT = '그 모습이나 소리를 흉내 내 보자!', END_HINT = '그렇게 하면 어떻게 느껴지는지 떠올려 보자!', CHANGE_HINT = '그다음에 무슨 일이 생길지 떠올려 보자!';
  const DO_HINT = '내가 그 자리에 있다면 어떻게 할지 생각해 보자!', ORDER_HINT = '맨 처음 하는 일부터 찾아보자!', OPPOSITE_HINT = '뜻이 거꾸로인 말을 찾아보자!';
  const NEWER_KOREAN = [
    [7, '‘강아지가 꼬리를 □ 흔들어요’ 빈칸에 어울리는 낱말은 무엇일까요?', '살랑살랑', '쿨쿨', '주룩주룩', '엉금엉금', SOUND_HINT],
    [7, '‘거북이가 □ 기어가요’ 빈칸에 어울리는 낱말은 무엇일까요?', '엉금엉금', '팔랑팔랑', '깡충깡충', '반짝반짝', SOUND_HINT],
    [7, '‘오리가 □ 울어요’ 빈칸에 어울리는 낱말은 무엇일까요?', '꽥꽥', '멍멍', '야옹', '음매', SOUND_HINT],
    [7, '‘시계가 □ 가요’ 빈칸에 어울리는 낱말은 무엇일까요?', '똑딱똑딱', '꿀꿀', '첨벙첨벙', '훨훨', SOUND_HINT],
    [7, '‘아기가 □ 웃어요’ 빈칸에 어울리는 낱말은 무엇일까요?', '방긋방긋', '엉엉', '콜록콜록', '쿵쿵', SOUND_HINT],
    [7, '‘웅덩이에서 □ 뛰어요’ 빈칸에 어울리는 낱말은 무엇일까요?', '첨벙첨벙', '사각사각', '반짝반짝', '쿨쿨', SOUND_HINT],
    [7, '‘감기에 걸려서 □ 기침해요’ 빈칸에 어울리는 낱말은 무엇일까요?', '콜록콜록', '깡충깡충', '살랑살랑', '방긋방긋', SOUND_HINT],
    [7, '‘새가 하늘을 □ 날아요’ 빈칸에 어울리는 낱말은 무엇일까요?', '훨훨', '엉금엉금', '데굴데굴', '꽥꽥', SOUND_HINT],
    [7, '‘불 앞에 서면 □’ 문장을 마치려면 무엇이 알맞을까요?', '뜨거워', '차가워', '딱딱해', '시어', END_HINT],
    [7, '‘고추를 먹으면 □’ 문장을 마치려면 무엇이 알맞을까요?', '매워', '달아', '셔', '차가워', END_HINT],
    [7, '‘돌멩이를 만지면 □’ 문장을 마치려면 무엇이 알맞을까요?', '딱딱해', '말랑해', '끈적해', '따뜻해', END_HINT],
    [7, '‘바닷물을 맛보면 □’ 문장을 마치려면 무엇이 알맞을까요?', '짜', '달아', '셔', '매워', END_HINT],
    [7, '‘풍선을 놓쳤더니 하늘로 □’ 문장을 마치려면 무엇이 알맞을까요?', '날아갔어', '가라앉았어', '녹았어', '깨졌어', CHANGE_HINT],
    [7, '‘아이스크림을 햇볕에 두었더니 □’ 문장을 마치려면 무엇이 알맞을까요?', '녹았어', '얼었어', '자랐어', '커졌어', CHANGE_HINT],
    [7, '‘씨앗에 물을 주었더니 싹이 □’ 문장을 마치려면 무엇이 알맞을까요?', '났어', '녹았어', '깨졌어', '날아갔어', CHANGE_HINT],
    [7, '‘유리컵을 바닥에 떨어뜨렸더니 □’ 문장을 마치려면 무엇이 알맞을까요?', '깨졌어', '자랐어', '녹았어', '웃었어', CHANGE_HINT],
    [7, '‘친구가 넘어져서 울어요’ 어떻게 하면 좋을까요?', '괜찮은지 물어봐', '큰 소리로 웃어', '모른 척 지나가', '장난감을 숨겨', DO_HINT],
    [7, '‘친구 발을 실수로 밟았어요’ 뭐라고 말하면 좋을까요?', '미안해', '고마워', '잘 자', '축하해', DO_HINT],
    [7, '‘오늘은 동생 생일이에요’ 뭐라고 말하면 좋을까요?', '생일 축하해', '미안해', '잘 가', '잘 먹겠습니다', DO_HINT],
    [7, '‘밥 먹기 바로 전이에요’ 뭐라고 인사할까요?', '잘 먹겠습니다', '잘 자', '다녀오겠습니다', '생일 축하해', DO_HINT],
    [7, '‘유치원에 가려고 현관에 섰어요’ 뭐라고 인사할까요?', '다녀오겠습니다', '잘 먹었습니다', '잘 자', '어서 와', DO_HINT],
    [7, '‘키우던 꽃이 시들었어요’ 마음은 어떨까요?', '속상해', '신나', '배불러', '졸려', DO_HINT],
    [7, '‘높은 미끄럼틀을 처음 타요’ 마음은 어떨까요?', '두근두근해', '배고파', '추워', '지루해', DO_HINT],
    [7, '‘길을 건너려는데 빨간불이에요’ 어떻게 할까요?', '멈춰서 기다려', '빨리 뛰어가', '눈을 감고 건너', '공을 차며 건너', DO_HINT],
    [7, '‘손에 물감이 잔뜩 묻었어요’ 어떻게 할까요?', '비누로 손을 씻어', '옷에 쓱 닦아', '그대로 밥을 먹어', '친구 손을 잡아', DO_HINT],
    [7, '‘도서관에 들어왔어요’ 목소리는 어떻게 할까요?', '작게 말해', '크게 소리쳐', '노래를 불러', '발을 쿵쿵 굴러', DO_HINT],
    [7, '‘친구도 그네를 타고 싶어 해요’ 어떻게 할까요?', '차례대로 번갈아 타', '혼자 계속 타', '그네를 숨겨', '집에 가 버려', DO_HINT],
    [7, '‘창밖에 눈이 펑펑 와요’ 밖에 나갈 때 무엇을 챙길까요?', '장갑', '부채', '수영복', '선풍기', DO_HINT],
    [7, '① 손을 닦아요 ② 비누칠을 해요 ③ 물로 헹궈요 바른 순서는 무엇일까요?', '2 → 3 → 1', '1 → 2 → 3', '3 → 2 → 1', '2 → 1 → 3', ORDER_HINT],
    [7, '① 씨앗을 심어요 ② 꽃이 피어요 ③ 물을 줘요 바른 순서는 무엇일까요?', '1 → 3 → 2', '2 → 1 → 3', '1 → 2 → 3', '3 → 1 → 2', ORDER_HINT],
    [7, '① 그릇을 놓아요 ② 시리얼을 먹어요 ③ 우유를 부어요 바른 순서는 무엇일까요?', '1 → 3 → 2', '3 → 1 → 2', '2 → 3 → 1', '1 → 2 → 3', ORDER_HINT],
    [7, '① 눈사람을 만들어요 ② 눈이 와요 ③ 장갑을 껴요 바른 순서는 무엇일까요?', '2 → 3 → 1', '1 → 2 → 3', '3 → 1 → 2', '2 → 1 → 3', ORDER_HINT],
    [7, '① 편지를 써요 ② 우체통에 넣어요 ③ 봉투에 넣어요 바른 순서는 무엇일까요?', '1 → 3 → 2', '1 → 2 → 3', '3 → 1 → 2', '2 → 3 → 1', ORDER_HINT],
    [7, '① 머리를 말려요 ② 머리를 감아요 ③ 수건으로 닦아요 바른 순서는 무엇일까요?', '2 → 3 → 1', '1 → 3 → 2', '3 → 2 → 1', '2 → 1 → 3', ORDER_HINT],
    [7, '‘가깝다’와 반대인 낱말은?', '멀다', '높다', '작다', '길다', OPPOSITE_HINT],
    [7, '‘넓다’와 반대인 낱말은?', '좁다', '짧다', '낮다', '가볍다', OPPOSITE_HINT],
    [7, '‘두껍다’와 반대인 낱말은?', '얇다', '작다', '느리다', '적다', OPPOSITE_HINT],
    [7, '‘시작’과 반대인 낱말은?', '끝', '처음', '가운데', '위', OPPOSITE_HINT],
    [7, '‘입다’와 반대인 낱말은?', '벗다', '신다', '쓰다', '먹다', OPPOSITE_HINT],
    [7, '‘주다’와 반대인 낱말은?', '받다', '가다', '보다', '놓다', OPPOSITE_HINT]
  ];
  const MEANING_HINT = '아는 영어 낱말부터 찾아 뜻을 이어 보자!', BLANK_HINT = '빈칸에 하나씩 넣어 읽어 보자!', PICTURE_SENTENCE_HINT = '그림을 보고 무엇이 어떤지 떠올려 보자!';
  const meaning = sentence => `‘${sentence}’의 뜻은 무엇일까요?`;
  const NEWER_ENGLISH = [
    [4, meaning('I see a dog.'), '강아지가 보여요.', '고양이가 보여요.', '강아지가 자요.', '강아지가 커요.', MEANING_HINT],
    [4, meaning('The cat is small.'), '고양이는 작아요.', '고양이는 커요.', '강아지는 작아요.', '고양이는 빨라요.', MEANING_HINT],
    [4, meaning('I have a red ball.'), '저는 빨간 공이 있어요.', '저는 파란 공이 있어요.', '저는 빨간 모자가 있어요.', '저는 공이 없어요.', MEANING_HINT],
    [4, meaning('The sun is hot.'), '해는 뜨거워요.', '해는 차가워요.', '달은 뜨거워요.', '해는 작아요.', MEANING_HINT],
    [4, meaning('I can run fast.'), '저는 빨리 달릴 수 있어요.', '저는 천천히 걸어요.', '저는 빨리 먹을 수 있어요.', '저는 달릴 수 없어요.', MEANING_HINT],
    [4, meaning('Open the door.'), '문을 열어요.', '문을 닫아요.', '창문을 열어요.', '상자를 열어요.', MEANING_HINT],
    [4, meaning('Turn around.'), '한 바퀴 돌아요.', '손을 흔들어요.', '앉아서 쉬어요.', '앞으로 뛰어요.', MEANING_HINT],
    [4, meaning('I am sleepy.'), '저는 졸려요.', '저는 기뻐요.', '저는 배고파요.', '저는 추워요.', MEANING_HINT],
    [4, meaning('It is raining.'), '비가 와요.', '눈이 와요.', '해가 떠요.', '바람이 불어요.', MEANING_HINT],
    [4, meaning('I like milk.'), '저는 우유를 좋아해요.', '저는 물을 좋아해요.', '저는 우유가 싫어요.', '저는 빵을 좋아해요.', MEANING_HINT],
    [4, meaning('two big dogs'), '큰 개 두 마리예요.', '작은 개 두 마리예요.', '큰 개 세 마리예요.', '큰 고양이 두 마리예요.', MEANING_HINT],
    [4, meaning('Wash your hands.'), '손을 씻어요.', '발을 씻어요.', '손을 흔들어요.', '얼굴을 씻어요.', MEANING_HINT],
    [4, meaning('See you tomorrow!'), '내일 만나요!', '어제 만났어요!', '잘 먹겠습니다!', '생일 축하해요!', MEANING_HINT],
    [4, meaning('Where is my hat?'), '제 모자는 어디 있어요?', '제 모자는 무슨 색이에요?', '제 신발은 어디 있어요?', '이건 누구 모자예요?', MEANING_HINT],
    [4, meaning('The bird can fly.'), '새는 날 수 있어요.', '새는 헤엄칠 수 있어요.', '물고기는 날 수 있어요.', '새는 노래할 수 없어요.', MEANING_HINT],
    [4, meaning('I am five years old.'), '저는 다섯 살이에요.', '저는 여섯 살이에요.', '저는 다섯 개 있어요.', '저는 키가 커요.', MEANING_HINT],
    [4, meaning("Let's play ball."), '같이 공놀이해요.', '같이 책 읽어요.', '같이 밥 먹어요.', '공을 치워요.', MEANING_HINT],
    [4, meaning('The apple is red.'), '사과는 빨개요.', '사과는 노래요.', '딸기는 빨개요.', '사과는 커요.', MEANING_HINT],
    [4, meaning('Clap your hands.'), '손뼉을 쳐요.', '손을 씻어요.', '발을 굴러요.', '손을 들어요.', MEANING_HINT],
    [4, meaning('Thank you, Mom.'), '고마워요, 엄마.', '미안해요, 엄마.', '안녕, 엄마.', '사랑해요, 아빠.', MEANING_HINT],
    [4, '‘The cat ____ black.’ 고양이 색을 말하려면 빈칸에 무엇이 알맞을까요?', 'is', 'am', 'are', 'be', BLANK_HINT],
    [4, '‘I ____ two hands.’ 손이 두 개 있다고 말하려면 빈칸에 무엇이 알맞을까요?', 'have', 'eat', 'run', 'sleep', BLANK_HINT],
    [4, '‘Look at the ____!’ 하늘의 해를 가리키려면 빈칸에 무엇이 알맞을까요?', 'sun', 'sock', 'cup', 'bed', BLANK_HINT],
    [4, '‘I eat an ____.’ 사과를 먹는다고 하려면 빈칸에 무엇이 알맞을까요?', 'apple', 'bus', 'chair', 'shoe', BLANK_HINT],
    [4, '‘The ____ says moo.’ 음매 하고 우는 동물은 무엇일까요?', 'cow', 'cat', 'dog', 'duck', BLANK_HINT],
    [4, '‘The ____ says quack.’ 꽥꽥 하고 우는 동물은 무엇일까요?', 'duck', 'cow', 'pig', 'lion', BLANK_HINT],
    [4, '‘I ____ with my eyes.’ 눈으로 하는 일은 무엇일까요?', 'see', 'hear', 'eat', 'run', BLANK_HINT],
    [4, '‘I ____ with my ears.’ 귀로 하는 일은 무엇일까요?', 'hear', 'see', 'jump', 'eat', BLANK_HINT],
    [4, '‘It is ____. Put on your coat.’ 날씨에 알맞은 낱말은 무엇일까요?', 'cold', 'hot', 'yummy', 'happy', BLANK_HINT],
    [4, '‘I brush my ____.’ 이를 닦는다고 하려면 빈칸에 무엇이 알맞을까요?', 'teeth', 'shoes', 'ball', 'milk', BLANK_HINT],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'It is a cat.', 'It is a dog.', 'It is a cup.', 'It is a car.', PICTURE_SENTENCE_HINT, '고양이'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'It is raining.', 'It is sunny.', 'It is snowing.', 'It is windy.', PICTURE_SENTENCE_HINT, '비'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'I have an umbrella.', 'I have a bag.', 'I have a ball.', 'I have a hat.', PICTURE_SENTENCE_HINT, '우산'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'The fish can swim.', 'The fish can fly.', 'The bird can swim.', 'The fish can run.', PICTURE_SENTENCE_HINT, '물고기'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'I make a snowman.', 'I make a cake.', 'I see the sun.', 'I eat a snowman.', PICTURE_SENTENCE_HINT, '눈사람'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'The train is long.', 'The train is small.', 'The bus is long.', 'The pencil is long.', PICTURE_SENTENCE_HINT, '기차'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'Happy birthday!', 'Good night!', 'Thank you!', 'I am sorry.', PICTURE_SENTENCE_HINT, '케이크'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'Brush your teeth.', 'Wash your face.', 'Comb your hair.', 'Put on your shoes.', PICTURE_SENTENCE_HINT, '칫솔'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'Go to bed.', 'Go to school.', 'Sit on the chair.', 'Open the door.', PICTURE_SENTENCE_HINT, '침대'],
    [4, '그림에 맞는 영어 문장은 무엇일까요?', 'The banana is yellow.', 'The banana is blue.', 'The apple is yellow.', 'The lemon is red.', PICTURE_SENTENCE_HINT, '바나나']
  ];
  const RIDDLE_HINT = '생김새와 하는 일을 하나씩 떠올려 보자!', GROUP_HINT = '같은 무리에 들어가는 것을 찾아보자!', ODD_HINT = '셋은 같은 무리야. 하나만 달라!', CAUSE_HINT = '그다음에 무슨 일이 생길지 떠올려 보자!';
  const LOGIC_HINT = '하나씩 차례로 견주어 보자!', COUNT_HINT = '그림을 그리거나 손가락으로 세어 보자!', RULE_HINT = '규칙을 하나씩 차례로 적용해 보자!', TEST_HINT = '두 가지가 무엇이 다른지 살펴보자!', SPACE_HINT = '머릿속으로 그 장면을 그려 보자!';
  const NEWER_CREATIVE = [
    [1, '코가 길어서 코로 물을 뿌려요. 나는 누구일까요?', '코끼리', '고양이', '개구리', '닭', RIDDLE_HINT],
    [1, '등에 집을 지고 천천히 기어가요. 나는 누구일까요?', '달팽이', '나비', '개미', '벌', RIDDLE_HINT],
    [1, '꽃에서 꿀을 모으고 윙윙 날아요. 나는 누구일까요?', '벌', '거북이', '소', '물고기', RIDDLE_HINT],
    [1, '음매 하고 울고 우유를 줘요. 나는 누구일까요?', '소', '돼지', '오리', '양', RIDDLE_HINT],
    [1, '꿀꿀 하고 울고 코가 납작해요. 나는 누구일까요?', '돼지', '말', '양', '닭', RIDDLE_HINT],
    [1, '긴 귀를 쫑긋 세우고 깡충깡충 뛰어요. 나는 누구일까요?', '토끼', '거북이', '뱀', '물고기', RIDDLE_HINT],
    [1, '물속에서 지느러미로 헤엄쳐요. 나는 누구일까요?', '물고기', '강아지', '참새', '개미', RIDDLE_HINT],
    [1, '밤에 켜면 방이 환해져요. 나는 무엇일까요?', '전등', '냄비', '의자', '신발', RIDDLE_HINT],
    [1, '음식을 차갑게 넣어 두는 큰 상자예요. 문을 열면 시원해요. 나는 무엇일까요?', '냉장고', '세탁기', '옷장', '책장', RIDDLE_HINT],
    [1, '더러운 옷을 넣으면 빙글빙글 돌면서 빨아 줘요. 나는 무엇일까요?', '세탁기', '냉장고', '선풍기', '밥솥', RIDDLE_HINT],
    [1, '바닥의 먼지를 윙 빨아들여요. 나는 무엇일까요?', '청소기', '선풍기', '전등', '시계', RIDDLE_HINT],
    [1, '씻고 나서 젖은 몸을 닦는 폭신한 천이에요. 나는 무엇일까요?', '수건', '장갑', '모자', '양말', RIDDLE_HINT],
    [1, '탈것을 골라요.', '기차', '사과', '연필', '의자', GROUP_HINT],
    [1, '추운 날 입는 옷을 골라요.', '두꺼운 외투', '반바지', '수영복', '민소매', GROUP_HINT],
    [1, '더운 여름에 입기 좋은 옷을 골라요.', '반바지', '목도리', '장갑', '두꺼운 외투', GROUP_HINT],
    [1, '밥 먹을 때 쓰는 물건을 골라요.', '숟가락', '빗', '가위', '연필', GROUP_HINT],
    [1, '연못에 사는 동물을 골라요.', '올챙이', '사슴', '닭', '기린', GROUP_HINT],
    [1, '꽃을 골라요.', '튤립', '당근', '오이', '감자', GROUP_HINT],
    [1, '하늘에서 볼 수 있는 것을 골라요.', '구름', '냄비', '의자', '신발', GROUP_HINT],
    [1, '부엌에서 쓰는 물건을 골라요.', '냄비', '썰매', '연필', '운동화', GROUP_HINT],
    [1, '털이 복슬복슬한 동물을 골라요.', '양', '뱀', '물고기', '개구리', GROUP_HINT],
    [1, '노란 과일을 골라요.', '바나나', '사과', '포도', '수박', GROUP_HINT],
    [1, '색깔 이름이 아닌 것은 무엇일까요?', '의자', '빨강', '파랑', '노랑', ODD_HINT],
    [1, '몸의 부분이 아닌 것은 무엇일까요?', '컵', '손', '발', '코', ODD_HINT],
    [1, '날씨가 아닌 것은 무엇일까요?', '숟가락', '비', '눈', '바람', ODD_HINT],
    [1, '채소가 아닌 것은 무엇일까요?', '비누', '오이', '당근', '양파', ODD_HINT],
    [1, '잠잘 때 쓰는 것이 아닌 것은 무엇일까요?', '공', '이불', '침대', '잠옷', ODD_HINT],
    [1, '계절이 아닌 것은 무엇일까요?', '아침', '봄', '여름', '겨울', ODD_HINT],
    [1, '숫자가 아닌 것은 무엇일까요?', '가', '3', '7', '9', ODD_HINT],
    [1, '물에 사는 동물이 아닌 것은 무엇일까요?', '기린', '물고기', '고래', '올챙이', ODD_HINT],
    [1, '얼음을 따뜻한 방에 두었어요. 어떻게 될까요?', '녹아', '커져', '단단해져', '날아가', CAUSE_HINT],
    [1, '풍선에 바람을 계속 넣었어요. 어떻게 될까요?', '커져', '작아져', '무거워져', '딱딱해져', CAUSE_HINT],
    [1, '비가 그치고 해가 나왔어요. 하늘에 무엇이 뜰 수 있을까요?', '무지개', '눈사람', '썰매', '낙엽', CAUSE_HINT],
    [1, '씨앗을 심고 물을 줬어요. 무엇이 나올까요?', '싹', '돌', '동전', '얼음', CAUSE_HINT],
    [1, '올챙이가 자라면 무엇이 될까요?', '개구리', '물고기', '거북이', '뱀', CAUSE_HINT],
    [1, '병아리가 자라면 무엇이 될까요?', '닭', '오리', '참새', '토끼', CAUSE_HINT],
    [1, '애벌레가 자라면 무엇이 될까요?', '나비', '개미', '벌', '달팽이', CAUSE_HINT],
    [1, '눈이 쌓인 날 만들 수 있는 것은 무엇일까요?', '눈사람', '무지개', '낙엽', '해바라기', CAUSE_HINT],
    [1, '이를 닦고 나면 입 안은 어떨까요?', '깨끗해', '끈적해', '어두워', '시끄러워', CAUSE_HINT],
    [1, '그네를 뒤에서 밀면 그네는 어떻게 움직일까요?', '앞뒤로 흔들려', '빙글빙글 돌아', '땅속으로 들어가', '하늘로 날아가', CAUSE_HINT],
    [3, '사과는 귤보다 무겁고, 귤은 딸기보다 무거워요. 가장 가벼운 것은 무엇일까요?', '딸기', '사과', '귤', '셋 다 같아', LOGIC_HINT],
    [3, '토끼는 거북이보다 빠르고, 거북이는 달팽이보다 빨라요. 가장 느린 것은 무엇일까요?', '달팽이', '토끼', '거북이', '셋 다 같아', LOGIC_HINT],
    [3, '빨간 줄은 파란 줄보다 길고, 파란 줄은 노란 줄보다 길어요. 가장 긴 줄은 무엇일까요?', '빨간 줄', '파란 줄', '노란 줄', '셋 다 같아', LOGIC_HINT],
    [3, '지우는 하나보다 키가 크고, 하나는 도윤보다 키가 커요. 키가 가운데인 아이는 누구일까요?', '하나', '지우', '도윤', '알 수 없어', LOGIC_HINT],
    [3, '수요일 다음 날 소풍을 가요. 소풍 가는 날은 무슨 요일일까요?', '목요일', '화요일', '수요일', '금요일', LOGIC_HINT],
    [3, '오늘은 월요일이에요. 이틀 뒤는 무슨 요일일까요?', '수요일', '화요일', '목요일', '일요일', LOGIC_HINT],
    [3, '줄 맨 앞에 민서, 그 뒤에 태오, 그 뒤에 유나가 서 있어요. 맨 뒤에서 둘째는 누구일까요?', '태오', '민서', '유나', '아무도 없어', LOGIC_HINT],
    [3, '빨간·파란·노란 상자 중 하나에만 공이 있어요. 빨간 상자와 파란 상자는 비었어요. 공은 어디에 있을까요?', '노란 상자', '빨간 상자', '파란 상자', '알 수 없어', LOGIC_HINT],
    [3, '사탕 6개를 두 사람이 똑같이 나누면 한 사람이 몇 개를 가질까요?', '3개', '2개', '4개', '6개', COUNT_HINT],
    [3, '의자 4개에 아이 6명이 앉으려 해요. 의자가 몇 개 더 있어야 할까요?', '2개', '4개', '6개', '10개', COUNT_HINT],
    [3, '두발자전거 2대의 바퀴는 모두 몇 개일까요?', '4개', '2개', '3개', '6개', COUNT_HINT],
    [3, '세발자전거 2대의 바퀴는 모두 몇 개일까요?', '6개', '3개', '4개', '5개', COUNT_HINT],
    [3, '강아지 2마리의 다리는 모두 몇 개일까요?', '8개', '4개', '6개', '2개', COUNT_HINT],
    [3, '양말은 두 짝이 한 켤레예요. 양말 3켤레는 모두 몇 짝일까요?', '6짝', '3짝', '5짝', '9짝', COUNT_HINT],
    [3, '쿠키를 한 번에 2개씩 먹어요. 쿠키 8개를 다 먹으려면 몇 번 먹어야 할까요?', '4번', '2번', '6번', '8번', COUNT_HINT],
    [3, '계단을 한 번에 두 칸씩 올라요. 세 번 오르면 몇 칸을 올라갈까요?', '6칸', '3칸', '5칸', '8칸', COUNT_HINT],
    [3, '초록불이면 건너고 빨간불이면 멈춰요. 신호등이 빨간불에서 초록불로 바뀌었어요. 이제 어떻게 할까요?', '좌우를 살피고 건너', '계속 멈춰 있어', '뒤로 돌아가', '눈을 감고 뛰어', RULE_HINT],
    [3, '파란 카드를 내면 한 칸, 노란 카드를 내면 두 칸 가는 놀이예요. 파란 카드와 노란 카드를 한 장씩 냈다면 모두 몇 칸 갈까요?', '세 칸', '두 칸', '한 칸', '네 칸', RULE_HINT],
    [3, '종이 한 번 울리면 손을 들고, 두 번 울리면 손을 내려요. 땡, 땡땡 울렸다면 마지막에 손은 어디에 있을까요?', '아래에 내려가 있어', '위로 들려 있어', '머리 위에 있어', '주머니 속에 있어', RULE_HINT],
    [3, '비가 오면 우산을 쓰고, 우산을 쓰면 장화도 신어요. 오늘 비가 와요. 무엇을 할까요?', '우산을 쓰고 장화를 신어', '우산만 써', '장화만 신어', '모자만 써', RULE_HINT],
    [3, '고양이는 생선을, 강아지는 뼈다귀를 좋아해요. 생선을 받고 기뻐한 친구는 누구일까요?', '고양이', '강아지', '토끼', '알 수 없어', RULE_HINT],
    [3, '모든 오리는 헤엄칠 수 있어요. 꽥꽥이는 오리예요. 꽥꽥이는 헤엄칠 수 있을까요?', '헤엄칠 수 있어', '헤엄칠 수 없어', '날기만 해', '알 수 없어', RULE_HINT],
    [3, '바구니에 사과만 들어 있어요. 눈을 감고 하나 꺼내면 무엇일까요?', '사과', '바나나', '포도', '알 수 없어', RULE_HINT],
    [3, '주머니에 빨간 구슬 3개와 파란 구슬 1개가 있어요. 눈을 감고 하나 꺼낼 때 더 나오기 쉬운 색은?', '빨간색', '파란색', '노란색', '똑같아', RULE_HINT],
    [3, '종이배와 돌멩이를 물에 넣었어요. 가라앉는 것은 무엇일까요?', '돌멩이', '종이배', '둘 다 떠', '둘 다 가라앉아', TEST_HINT],
    [3, '클립으로 길이를 재었더니 연필은 클립 5개, 크레파스는 클립 3개였어요. 더 긴 것은 무엇일까요?', '연필', '크레파스', '똑같아', '알 수 없어', TEST_HINT],
    [3, '같은 블록으로 탑을 쌓았어요. 민호 탑은 6개, 서아 탑은 4개예요. 어느 탑이 몇 개 더 높을까요?', '민호 탑이 2개 더', '서아 탑이 2개 더', '민호 탑이 6개 더', '똑같아', TEST_HINT],
    [3, '시소 한쪽에 코끼리 인형, 다른 쪽에 토끼 인형을 올렸더니 코끼리 쪽이 내려갔어요. 더 무거운 것은?', '코끼리 인형', '토끼 인형', '똑같아', '알 수 없어', TEST_HINT],
    [3, '그림자는 빛의 반대쪽에 생겨요. 해가 내 앞에 있으면 그림자는 어디에 생길까요?', '내 뒤', '내 앞', '내 머리 위', '생기지 않아', TEST_HINT],
    [3, '자석에 붙는 것은 무엇일까요?', '쇠 클립', '종이', '지우개', '나무 블록', TEST_HINT],
    [3, '물을 담은 컵을 냉동실에 오래 두었어요. 컵 속 물은 어떻게 될까요?', '얼음이 돼', '뜨거워져', '모두 사라져', '주스가 돼', TEST_HINT],
    [3, '그릇에 쌀알 10개가 있었는데 참새가 먹고 6개가 남았어요. 참새가 먹은 쌀알은 몇 개일까요?', '4개', '6개', '10개', '16개', COUNT_HINT],
    [3, '마주 보고 선 친구가 오른손을 들었어요. 내가 보기에 그 손은 내 어느 쪽에 있을까요?', '내 왼쪽', '내 오른쪽', '위쪽', '안 보여', SPACE_HINT],
    [3, '시계 긴 바늘이 12, 짧은 바늘이 3을 가리켜요. 한 시간 뒤 짧은 바늘은 어느 수를 가리킬까요?', '4', '3', '2', '12', SPACE_HINT],
    [3, '네모 종이를 반으로 한 번 접었다 펴면 몇 칸으로 나뉠까요?', '2칸', '1칸', '3칸', '4칸', SPACE_HINT],
    [3, '네모 종이를 반으로 접고 또 반으로 접었다 펴면 몇 칸이 될까요?', '4칸', '2칸', '3칸', '8칸', SPACE_HINT],
    [3, '피자 한 판을 4조각으로 잘라 2조각을 먹었어요. 남은 것은 몇 조각일까요?', '2조각', '4조각', '1조각', '6조각', COUNT_HINT],
    [3, '거울 앞에서 오른손을 흔들면 거울 속 나는 어느 쪽 손을 흔드는 것처럼 보일까요?', '왼손', '오른손', '두 손', '흔들지 않아', SPACE_HINT],
    [3, '집에서 나와 빵집을 지나고, 빵집 다음 꽃집을 지나면 시장이에요. 시장 바로 전에 지나는 곳은?', '꽃집', '빵집', '집', '학교', SPACE_HINT],
    [3, '엘리베이터를 타고 1층에서 3층 올라갔다가 1층 내려왔어요. 지금 몇 층일까요?', '3층', '4층', '2층', '1층', COUNT_HINT]
  ];
  [['korean', NEWER_KOREAN], ['english', NEWER_ENGLISH], ['creative', NEWER_CREATIVE]].forEach(([area, rows]) => {
    rows.forEach(([step, prompt, answer, first, second, third, hint, visual]) => {
      const extra = { hint, pattern: area === 'korean' ? koreanBundlePattern(prompt, 'newer') : 'newer' };
      if (visual) extra.visual = `learn:${visual}`;
      if (area === 'creative') add(area, step, prompt, answer, [first, second, third], extra);
      else add(area, 2, prompt, answer, [first, second, third], { ...extra, level: step });
    });
  });

  // 사고력 수학(1.5.4, 창의력 안 6가지 유형, 설정 선택지는 그대로). 그림은 모두 코드로 그린 SVG(‘fig:{…}’, js/learning-art.js figurePicture).
  // 쉬움(5·6세)·도전(7세)·도전+(8세·초1)마다 한 단계씩 어렵게: 도형 알기(figure)·규칙 찾기(pattern)·다른 하나(odd)·반쪽 맞추기(symmetry)·
  // 쌓기나무 세기(blocks)·조각 맞추기(pieces). 검사: .test/thinking-math.test.mjs(그림에서 답을 다시 계산한다).
  const fig = spec => `fig:${JSON.stringify(spec)}`;
  // 늘 같은 문제가 나오도록 고정 씨앗 난수(mulberry32).
  function seededRandom(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pickFrom = (random, list) => list[Math.floor(random() * list.length)];
  // 세기 보기: 정답 앞뒤 수(1 이상) 셋, 정답이 몇 번째로 큰지는 turn 으로 돌린다.
  function countOptions(answer, turn) {
    const around = [answer - 2, answer - 1, answer + 1, answer + 2, answer + 3].filter(value => value >= 1);
    const start = turn % (around.length - 2);
    return around.slice(start, start + 3);
  }

  // 칸 조각(폴리오미노): [[x, y], …]. 돌리기·뒤집기·모양 비교.
  const PIECES = {
    D2: [[0, 0], [1, 0]], I3: [[0, 0], [1, 0], [2, 0]], L3: [[0, 0], [0, 1], [1, 1]],
    I4: [[0, 0], [1, 0], [2, 0], [3, 0]], O4: [[0, 0], [1, 0], [0, 1], [1, 1]], T4: [[0, 0], [1, 0], [2, 0], [1, 1]],
    L4: [[0, 0], [0, 1], [0, 2], [1, 2]], S4: [[1, 0], [2, 0], [0, 1], [1, 1]],
    F5: [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]], L5: [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3]], N5: [[1, 0], [1, 1], [0, 2], [1, 2], [0, 3]],
    P5: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]], T5: [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]], U5: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
    V5: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]], W5: [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]], Y5: [[1, 0], [0, 1], [1, 1], [1, 2], [1, 3]]
  };
  function normalizeCells(cells) {
    const minX = Math.min(...cells.map(([x]) => x)), minY = Math.min(...cells.map(([, y]) => y));
    return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
  const turnCells = (cells, quarter) => {
    let result = cells;
    for (let step = 0; step < quarter % 4; step++) result = result.map(([x, y]) => [-y, x]);
    return normalizeCells(result);
  };
  const flipCells = cells => normalizeCells(cells.map(([x, y]) => [-x, y]));
  const cellsKey = cells => normalizeCells(cells).map(point => point.join(',')).join(' ');
  const allTurns = cells => [0, 1, 2, 3].map(quarter => cellsKey(turnCells(cells, quarter)));
  const congruent = (first, second) => [...allTurns(first), ...allTurns(flipCells(first))].includes(cellsKey(second));
  const sizeOf = cells => [Math.max(...cells.map(([x]) => x)) + 1, Math.max(...cells.map(([, y]) => y)) + 1];
  function cellsFigure(cells, color, unit) {
    const normal = normalizeCells(cells);
    const [w, h] = sizeOf(normal);
    return { k: 'cells', cells: normal.map(([x, y]) => [x, y, color]), w, h, u: unit };
  }
  const FIG_COLOR_NAMES = ['red', 'blue', 'yellow', 'green', 'purple', 'orange'];

  // 1) 도형 알기: 여러 도형 가운데 하나를 세기. 쉬움은 바로 선 세모·동그라미·네모, 도전은 돌아간 세모·직각 세모·긴 네모가 섞이고,
  //    도전+는 뾰족한 곳 수나 색과 모양을 함께 따진다. 네모와 긴 네모는 아이에게 같은 ‘네모’(수학 도형 문제와 같다). 마름모처럼 보이는 45도 네모는 쓰지 않는다.
  const FIGURE_NAMES = { tri: '세모', right: '세모', circle: '동그라미', square: '네모', rect: '네모', pent: '오각형', hex: '육각형' };
  const FIGURE_CORNERS = { tri: 3, right: 3, circle: 0, square: 4, rect: 4, pent: 5, hex: 6 };
  const SCENE_SLOTS = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) SCENE_SLOTS.push([18 + col * 32, 18 + row * 32]);
  function sceneOf(shapes, random) {
    const slots = SCENE_SLOTS.slice().sort(() => random() - 0.5).slice(0, shapes.length);
    return fig({ k: 'scene', items: shapes.map((shape, index) => ({ ...shape, x: slots[index][0], y: slots[index][1] })) });
  }
  for (let index = 0; index < 16; index++) {
    const random = seededRandom(100 + index);
    const target = ['tri', 'circle', 'square'][index % 3];
    const count = 2 + index % 4;
    const others = ['tri', 'circle', 'square'].filter(shape => shape !== target);
    const shapes = [
      ...Array.from({ length: count }, () => ({ s: target, c: pickFrom(random, FIG_COLOR_NAMES.slice(0, 4)) })),
      ...Array.from({ length: 2 + index % 3 }, (_, other) => ({ s: others[other % 2], c: pickFrom(random, FIG_COLOR_NAMES.slice(0, 4)) }))
    ];
    add('creative', 1, `${FIGURE_NAMES[target]}는 몇 개일까요?`, count, countOptions(count, index), { pattern: 'figure-count', kind: 'figure', visual: sceneOf(shapes, random), hint: '하나씩 손가락으로 짚으며 세어 보자!' });
  }
  for (let index = 0; index < 16; index++) {
    const random = seededRandom(200 + index);
    const triangles = index % 2 === 0;
    const count = 3 + index % 4;
    const targetKinds = triangles ? ['tri', 'right'] : ['square', 'rect'];
    const otherKinds = triangles ? ['square', 'rect', 'circle', 'pent'] : ['tri', 'right', 'circle', 'pent'];
    const turn = kind => kind === 'square' || kind === 'rect' ? pickFrom(random, [0, 90]) : pickFrom(random, [0, 90, 180, 270]);
    const shapes = [
      ...Array.from({ length: count }, (_, at) => { const s = targetKinds[at % 2]; return { s, c: pickFrom(random, FIG_COLOR_NAMES), r: turn(s) }; }),
      ...Array.from({ length: 8 - count }, (_, at) => { const s = otherKinds[(at + index) % 4]; return { s, c: pickFrom(random, FIG_COLOR_NAMES), r: turn(s) }; })
    ];
    add('creative', 2, `${triangles ? '세모' : '네모'}는 모두 몇 개일까요?`, count, countOptions(count, index), { pattern: 'figure-total',
      kind: 'figure', visual: sceneOf(shapes, random), hint: triangles ? '돌아가 있어도, 길쭉해도 곧은 선이 셋이면 세모야!' : '길쭉해도, 누워 있어도 곧은 선이 넷이면 네모야!'
    });
  }
  for (let index = 0; index < 16; index++) {
    const random = seededRandom(300 + index);
    const kinds = ['tri', 'right', 'square', 'rect', 'pent', 'hex', 'circle'];
    const shapes = Array.from({ length: 9 }, () => ({ s: pickFrom(random, kinds), c: pickFrom(random, FIG_COLOR_NAMES.slice(0, 4)) }))
      .map(shape => ({ ...shape, r: shape.s === 'square' || shape.s === 'rect' ? pickFrom(random, [0, 90]) : pickFrom(random, [0, 90, 180]) }));
    if (index % 2 === 0) {
      const corners = [3, 4][index / 2 % 2];
      const count = shapes.filter(shape => FIGURE_CORNERS[shape.s] === corners).length;
      if (count < 2) { shapes[0].s = corners === 3 ? 'right' : 'rect'; shapes[1].s = corners === 3 ? 'tri' : 'square'; }
      const answer = shapes.filter(shape => FIGURE_CORNERS[shape.s] === corners).length;
      add('creative', 3, `뾰족한 곳이 ${corners}개인 모양은 모두 몇 개일까요?`, answer, countOptions(answer, index), { pattern: 'figure-corners', kind: 'figure', visual: sceneOf(shapes, random), hint: '모양마다 뾰족한 곳을 하나씩 세어 보자!' });
    } else {
      const color = ['red', 'blue', 'yellow', 'green'][(index - 1) / 2 % 4];
      const family = ['tri', 'square'][(index - 1) / 2 % 2];
      const members = family === 'tri' ? ['tri', 'right'] : ['square', 'rect'];
      // 같은 색 다른 모양·같은 모양 다른 색이 꼭 섞이게 앞 세 칸을 정한다.
      shapes[0] = { ...shapes[0], s: members[0], c: color };
      shapes[1] = { ...shapes[1], s: 'circle', c: color };
      shapes[2] = { ...shapes[2], s: members[1], c: color === 'red' ? 'blue' : 'red' };
      const answer = shapes.filter(shape => members.includes(shape.s) && shape.c === color).length;
      const colorName = { red: '빨간', blue: '파란', yellow: '노란', green: '초록' }[color];
      add('creative', 3, `${colorName} ${FIGURE_NAMES[family]}는 모두 몇 개일까요?`, answer, countOptions(answer, index), { pattern: 'figure-color', kind: 'figure', visual: sceneOf(shapes, random), hint: '색과 모양을 둘 다 맞는지 하나씩 살펴보자!' });
    }
  }

  // 2) 규칙 찾기: 그림 줄(‘, ’ 로 늘어놓고 끝에 ?)에서 다음 그림. 쉬움은 두 개 되풀이(모양·색·크기·방향 가운데 하나만 바뀜),
  //    도전은 세 개 되풀이에 색과 모양이 함께 바뀜, 도전+는 늘어나거나 줄어드는 점·빙글 도는 화살표.
  const rowOf = (items, shown) => [...Array.from({ length: shown }, (_, at) => fig(items[at % items.length])), '?'].join(', ');
  const PATTERN_SHAPES = ['circle', 'tri', 'square', 'star', 'heart', 'hex'];
  for (let index = 0; index < 16; index++) {
    const random = seededRandom(400 + index);
    const style = index % 4;
    // 같은 꼴(style)끼리 모양·색이 겹치지 않게 넷마다 한 칸씩 민다.
    const base = index + Math.floor(index / 4);
    const shapeA = PATTERN_SHAPES[base % 6], shapeB = PATTERN_SHAPES[(base + 2) % 6];
    const colorA = FIG_COLOR_NAMES[base % 4], colorB = FIG_COLOR_NAMES[(base + 1) % 4];
    let pair, lures;
    if (style === 0) {
      pair = [{ k: 'shape', s: shapeA, c: colorA }, { k: 'shape', s: shapeB, c: colorA }];
      lures = [{ k: 'shape', s: PATTERN_SHAPES[(base + 4) % 6], c: colorA }, { k: 'shape', s: PATTERN_SHAPES[(base + 1) % 6], c: colorA }];
    } else if (style === 1) {
      pair = [{ k: 'shape', s: shapeA, c: colorA }, { k: 'shape', s: shapeA, c: colorB }];
      lures = [{ k: 'shape', s: shapeA, c: FIG_COLOR_NAMES[(base + 2) % 4] }, { k: 'shape', s: shapeA, c: 'purple' }];
    } else if (style === 2) {
      pair = [{ k: 'shape', s: shapeA, c: colorA }, { k: 'shape', s: shapeA, c: colorA, z: 0.55 }];
      lures = [{ k: 'shape', s: shapeB, c: colorA }, { k: 'shape', s: shapeB, c: colorA, z: 0.55 }];
    } else {
      const start = pickFrom(random, [0, 90]);
      pair = [{ k: 'arrow', r: start, c: colorA }, { k: 'arrow', r: start + 180, c: colorA }];
      lures = [{ k: 'arrow', r: start + 90, c: colorA }, { k: 'arrow', r: start + 270, c: colorA }];
    }
    const shown = 4 + index % 2;
    const answer = pair[shown % 2], other = pair[(shown + 1) % 2];
    add('creative', 1, '다음에 올 그림은?', fig(answer), [other, ...lures].map(fig), { pattern: 'row-two', kind: 'pattern', visual: rowOf(pair, shown), hint: '두 그림이 번갈아 나와. 어떤 차례인지 짚어 보자!', silentOptions: true });
  }
  for (let index = 0; index < 16; index++) {
    const shapes = [0, 2, 4].map(step => PATTERN_SHAPES[(index + step) % 6]);
    const colors = [0, 1, 2].map(step => FIG_COLOR_NAMES[(index + Math.floor(index / 6) + step * 2) % 6]);
    const triple = shapes.map((s, at) => ({ k: 'shape', s, c: colors[at] }));
    const shown = 4 + index % 2;
    const answerAt = shown % 3;
    const answer = triple[answerAt];
    // 오답: 모양은 맞고 색이 틀린 것, 색은 맞고 모양이 틀린 것, 줄에 있는 다른 그림.
    const wrongColor = { ...answer, c: colors[(answerAt + 1) % 3] };
    const wrongShape = { ...answer, s: shapes[(answerAt + 1) % 3] };
    const neighbor = triple[(answerAt + 2) % 3];
    add('creative', 2, '다음에 올 그림은?', fig(answer), [wrongColor, wrongShape, neighbor].map(fig), { pattern: 'row-three', kind: 'pattern', visual: rowOf(triple, shown), hint: '세 그림이 차례로 되풀이돼. 색과 모양을 함께 보자!', silentOptions: true });
  }
  // 도전+: 점 수가 늘거나 줄고(1~9개), 화살표가 같은 만큼씩 돈다(시계 방향).
  const GROWING = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [9, -1], [7, -1], [8, -2]];
  GROWING.forEach(([start, step], index) => {
    const color = FIG_COLOR_NAMES[index % 6];
    // 점 그림이 작아지지 않게 세 칸만 보이고 넷째를 묻는다.
    const shown = [0, 1, 2].map(at => start + at * step);
    const answer = start + shown.length * step;
    const others = [answer - step, answer + step, answer + 2 * step].filter(value => value >= 1 && value <= 9 && value !== answer);
    const spare = [answer + 1, answer - 1, answer + 2, answer - 2].filter(value => value >= 1 && value <= 9 && !others.includes(value) && value !== answer);
    const distractors = [...others, ...spare].slice(0, 3);
    add('creative', 3, '다음에 올 그림은?', fig({ k: 'dots', n: answer, c: color }), distractors.map(n => fig({ k: 'dots', n, c: color })), { pattern: 'row-dots',
      kind: 'pattern', visual: [...shown.map(n => fig({ k: 'dots', n, c: color })), '?'].join(', '), hint: '점이 몇 개씩 늘거나 줄어드는지 세어 보자!', silentOptions: true
    });
  });
  [[0, 90], [90, 90], [180, 90], [270, 90], [0, 45], [90, 45], [180, 45], [270, 45]].forEach(([start, step], index) => {
    const color = FIG_COLOR_NAMES[(index + 2) % 6];
    const arrow = turn => fig({ k: 'arrow', r: (start + turn) % 360, c: color });
    const answer = 3 * step;
    const distractors = step === 90 ? [2 * step, step, 0] : [4 * step, 2 * step, 5 * step];
    add('creative', 3, '다음에 올 그림은?', arrow(answer), distractors.map(arrow), { pattern: 'row-arrow',
      kind: 'pattern', visual: [0, step, 2 * step].map(arrow).concat('?').join(', '), hint: '화살표가 한 번에 얼마만큼 도는지 살펴보자!', silentOptions: true
    });
  });

  // 3) 다른 하나: 보기 넷 가운데 셋은 같은 모양(돌린 것), 하나만 다르다. 쉬움은 돌린 도형 셋 + 아주 다른 도형, 도전은 돌린 칸 조각 셋 +
  //    칸 수가 같은 다른 조각, 도전+는 돌린 조각 셋 + 뒤집은 조각(돌려서는 같아지지 않는다). 모두 같은 색이라 색으로는 못 고른다.
  [['tri', 'circle'], ['square', 'star'], ['heart', 'tri'], ['star', 'square'], ['hex', 'heart'], ['pent', 'circle'], ['right', 'square'], ['rect', 'tri'],
    ['tri', 'heart'], ['heart', 'square'], ['star', 'circle'], ['right', 'hex'], ['pent', 'star'], ['rect', 'heart'], ['hex', 'tri'], ['square', 'right']]
    .forEach(([same, odd], index) => {
      const color = FIG_COLOR_NAMES[index % 6];
      // 45도쯤 돌린 네모는 마름모처럼 보여(수학 도형 문제에서는 다른 이름) 직각으로만 돌린다.
      const turns = [0, 90, 180];
      add('creative', 1, '모양이 다른 하나는 어느 것일까요?', fig({ k: 'shape', s: odd, c: color, r: 90 * (index % 2) }), turns.map(r => fig({ k: 'shape', s: same, c: color, r })), { pattern: 'odd-shape',
        kind: 'odd', hint: '돌아가 있어도 모양은 그대로야!', silentOptions: true
      });
    });
  const CHIRAL = ['L4', 'L5', 'P5', 'N5', 'Y5', 'F5'];
  [['T4', 'L4'], ['L4', 'T4'], ['L4', 'S4'], ['T4', 'S4'], ['L5', 'Y5'], ['P5', 'U5'], ['T5', 'Y5'], ['F5', 'T5'],
    ['N5', 'L5'], ['Y5', 'N5'], ['U5', 'P5'], ['V5', 'L5'], ['W5', 'F5'], ['P5', 'F5'], ['T5', 'V5'], ['L4', 'I4']]
    .forEach(([same, odd], index) => {
      const color = FIG_COLOR_NAMES[index % 6];
      const start = index % 4;
      const unit = PIECES[same].length;
      add('creative', 2, '돌려 보면 모양이 다른 하나는 어느 것일까요?', fig(cellsFigure(turnCells(PIECES[odd], start + 3), color, unit)),
        [0, 1, 2].map(step => fig(cellsFigure(turnCells(PIECES[same], start + step), color, unit))), { pattern: 'odd-turn', kind: 'odd', hint: '머릿속으로 빙글 돌려 보자!', silentOptions: true });
    });
  for (let index = 0; index < 16; index++) {
    const piece = CHIRAL[index % CHIRAL.length];
    const color = FIG_COLOR_NAMES[(index + 3) % 6];
    const start = Math.floor(index / CHIRAL.length) + index % 2;
    const unit = PIECES[piece].length;
    add('creative', 3, '돌려서는 똑같아지지 않는 하나는 어느 것일까요?', fig(cellsFigure(turnCells(flipCells(PIECES[piece]), start + 1), color, unit)),
      [0, 1, 2].map(step => fig(cellsFigure(turnCells(PIECES[piece], start + step * 2 + (step === 2 ? 1 : 0)), color, unit))), { pattern: 'odd-flip', kind: 'odd', hint: '뒤집어야만 같아지는 하나를 찾아보자!', silentOptions: true });
  }

  // 4) 반쪽 맞추기: 빨간 점선으로 접으면 꼭 겹치는 오른쪽 반쪽(왼쪽을 거울에 비춘 것). 오답은 안 뒤집고 옮긴 것, 위아래로 뒤집은 것,
  //    한 칸이 다른 것. 쉬움 2×3 반쪽 한 색, 도전 3×3 두 색, 도전+ 3×4 세 색.
  const SYMMETRY_LEVELS = [[1, 2, 3, [3, 4], 1], [2, 3, 3, [4, 5], 2], [3, 3, 4, [5, 7], 3]];
  SYMMETRY_LEVELS.forEach(([difficulty, half, height, [fewest, most], colorCount]) => {
    const random = seededRandom(700 + difficulty);
    const seen = new Set();
    let made = 0;
    for (let attempt = 0; made < 16 && attempt < 5000; attempt++) {
      const palette = FIG_COLOR_NAMES.slice(difficulty, difficulty + colorCount);
      const count = fewest + Math.floor(random() * (most - fewest + 1));
      const spots = [];
      while (spots.length < count) {
        const spot = [Math.floor(random() * half), Math.floor(random() * height)];
        if (!spots.some(([x, y]) => x === spot[0] && y === spot[1])) spots.push(spot);
      }
      // 접는 선에 닿아야 펼친 모양이 한 덩어리가 된다.
      if (!spots.some(([x]) => x === half - 1)) continue;
      const left = spots.map(([x, y]) => [x, y, pickFrom(random, palette)]);
      const mirrored = left.map(([x, y, c]) => [half - 1 - x, y, c]);
      const upsideDown = mirrored.map(([x, y, c]) => [x, height - 1 - y, c]);
      const moved = mirrored.slice();
      const [mx, my, mc] = moved[0];
      const free = [[mx + 1, my], [mx - 1, my], [mx, my + 1], [mx, my - 1]].find(([x, y]) => x >= 0 && x < half && y >= 0 && y < height && !mirrored.some(([ox, oy]) => ox === x && oy === y));
      if (!free) continue;
      moved[0] = [free[0], free[1], mc];
      const half_ = cells => fig({ k: 'cells', cells: cells.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]), w: half, h: height, grid: true });
      const options = [mirrored, left, upsideDown, moved].map(half_);
      if (new Set(options).size !== 4 || seen.has(options[0])) continue;
      seen.add(options[0]);
      made++;
      add('creative', difficulty, '빨간 점선으로 접으면 꼭 겹쳐요. 오른쪽에 올 반쪽은?', options[0], options.slice(1), { pattern: 'symmetry',
        kind: 'symmetry', visual: fig({ k: 'cells', cells: left, w: half * 2, h: height, grid: true, fold: true }), hint: '접는 선에 거울을 댄 것처럼, 가까운 칸은 가깝게!', silentOptions: true
      });
    }
  });

  // 5) 쌓기나무 세기: 쉬움은 한 줄(2~3칸, 6개까지), 도전은 한 줄(4칸, 6~9개), 도전+는 두 줄로 뒤 줄 아래가 앞 줄에 가려진다
  //    (뒤 줄은 앞 줄보다 늘 높아 맨 위가 보이고, 받치는 쌓기나무가 있어야 하니 모두 셀 수 있다).
  const blockQuestion = (difficulty, heights, index, hint) => {
    const total = heights.flat().reduce((sum, value) => sum + value, 0);
    add('creative', difficulty, '쌓기나무는 모두 몇 개일까요?', total, countOptions(total, index), { pattern: 'blocks', kind: 'blocks', visual: fig({ k: 'blocks', h: heights }), hint });
  };
  [[1, 1], [2, 1], [1, 2], [2, 2], [3, 1], [1, 3], [1, 1, 1], [2, 1, 1], [1, 2, 1], [1, 1, 2], [3, 2], [2, 3], [2, 2, 1], [1, 2, 2], [3, 1, 1], [1, 3, 2]]
    .forEach((row, index) => blockQuestion(1, [row], index, '한 층씩 세어 보자!'));
  [[2, 1, 2, 1], [1, 2, 3, 1], [3, 2, 1, 1], [1, 1, 2, 3], [2, 2, 2, 1], [3, 1, 1, 2], [1, 3, 1, 2], [2, 3, 2, 1],
    [3, 3, 1, 1], [1, 2, 2, 3], [2, 1, 3, 2], [3, 2, 2, 1], [2, 2, 3, 2], [1, 3, 3, 1], [3, 1, 2, 3], [2, 3, 1, 3]]
    .forEach((row, index) => blockQuestion(2, [row], index, '줄마다 몇 층인지 세어 더해 보자!'));
  [[[2, 2, 1], [1, 1, 0]], [[3, 2, 2], [1, 1, 1]], [[2, 3, 2], [1, 2, 1]], [[3, 2], [2, 1]], [[2, 2, 2], [1, 0, 1]], [[3, 3, 2], [2, 1, 1]],
    [[2, 3, 3], [0, 1, 2]], [[3, 2, 3], [1, 1, 2]], [[2, 2], [1, 1]], [[3, 3], [1, 2]], [[2, 3, 2], [1, 1, 0]], [[3, 2, 2], [2, 0, 1]],
    [[2, 2, 3], [1, 1, 1]], [[3, 3, 3], [2, 1, 2]], [[2, 3], [1, 2]], [[3, 2, 2], [1, 1, 0]]]
    .forEach((heights, index) => blockQuestion(3, heights, index, '위에 있는 쌓기나무 밑에는 받치는 쌓기나무가 있어!'));

  // 6) 조각 맞추기: 쉬움은 3×3 판의 빈 곳(2~3칸)에 꼭 맞는 조각(같은 방향), 도전은 4×4 판의 빈 곳(4칸)에 돌려서 맞는 조각,
  //    도전+는 두 조각을 붙여 만들 수 있는 모양. 오답 조각은 돌리고 뒤집어도 빈 곳과 다른 모양이다.
  function boardWithHole(size, hole) {
    const filled = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!hole.some(([hx, hy]) => hx === x && hy === y)) filled.push([x, y, 'gray']);
    return fig({ k: 'cells', cells: filled, w: size, h: size, blank: hole });
  }
  const placed = (cells, dx, dy) => cells.map(([x, y]) => [x + dx, y + dy]);
  const EASY_HOLES = [['D2', 0, 0, 0], ['D2', 1, 1, 1], ['I3', 0, 0, 1], ['I3', 1, 1, 0], ['L3', 0, 0, 0], ['L3', 1, 1, 1], ['L3', 2, 0, 1], ['L3', 3, 1, 0],
    ['D2', 0, 1, 2], ['D2', 1, 2, 0], ['I3', 0, 0, 2], ['I3', 1, 2, 0], ['L3', 0, 1, 1], ['L3', 1, 0, 0], ['L3', 2, 1, 0], ['L3', 3, 0, 1]];
  EASY_HOLES.forEach(([name, quarter, dx, dy], index) => {
    const shape = turnCells(PIECES[name], quarter);
    const color = FIG_COLOR_NAMES[index % 6];
    const others = ['D2', 'I3', 'L3', 'O4', 'T4'].filter(other => other !== name).slice(index % 2, index % 2 + 3);
    add('creative', 1, '빈 곳에 꼭 맞는 조각은 어느 것일까요?', fig(cellsFigure(shape, color, 3)), others.map(other => fig(cellsFigure(turnCells(PIECES[other], index), color, 3))), { pattern: 'pieces-fit',
      kind: 'pieces', visual: boardWithHole(3, placed(shape, dx, dy)), hint: '빈 곳의 칸 수와 모양을 살펴보자!', silentOptions: true
    });
  });
  const TETROMINOES = ['T4', 'L4', 'S4', 'I4', 'O4'];
  const usedBoards = new Set();
  for (let index = 0; index < 16; index++) {
    const name = ['T4', 'L4', 'S4', 'L4', 'T4', 'S4', 'I4', 'L4'][index % 8];
    const flip = index % 3 === 1 && name !== 'T4' && name !== 'I4';
    const shape = turnCells(flip ? flipCells(PIECES[name]) : PIECES[name], index + Math.floor(index / 8));
    const [w, h] = sizeOf(shape);
    // 판 안 자리 가운데 아직 안 쓴 곳(같은 판이 두 번 나오지 않게).
    const spots = [];
    for (let y = 0; y <= 4 - h; y++) for (let x = 0; x <= 4 - w; x++) spots.push([x, y]);
    const [dx, dy] = spots.map((_, at) => spots[(index * 3 + at) % spots.length]).find(([x, y]) => !usedBoards.has(boardWithHole(4, placed(shape, x, y))));
    usedBoards.add(boardWithHole(4, placed(shape, dx, dy)));
    const color = FIG_COLOR_NAMES[index % 6];
    const others = TETROMINOES.filter(other => other !== name);
    const distractors = [0, 1, 2].map(step => others[(index + step) % others.length]);
    add('creative', 2, '돌려서 넣어도 돼요. 빈 곳에 꼭 맞는 조각은 어느 것일까요?', fig(cellsFigure(turnCells(shape, 1 + index % 2), color, 4)),
      distractors.map((other, step) => fig(cellsFigure(turnCells(PIECES[other], index + step), color, 4))), { pattern: 'pieces-turn',
        kind: 'pieces', visual: boardWithHole(4, placed(shape, dx, dy)), hint: '조각을 머릿속으로 돌려서 넣어 보자!', silentOptions: true
      });
  }
  // 도전+: 두 조각(돌리고 뒤집어 붙여도 됨)으로 정확히 덮이는지 하나하나 놓아 보며 확인한다.
  function canMake(target, first, second) {
    const targetKeys = new Set(target.map(point => point.join(',')));
    const [width, height] = sizeOf(target);
    const shapes = cells => [...new Set([...allTurns(cells), ...allTurns(flipCells(cells))])].map(key => key.split(' ').map(point => point.split(',').map(Number)));
    for (const shape of shapes(first)) {
      for (let dx = 0; dx < width; dx++) for (let dy = 0; dy < height; dy++) {
        const moved = placed(shape, dx, dy);
        if (!moved.every(point => targetKeys.has(point.join(',')))) continue;
        const rest = target.filter(([x, y]) => !moved.some(([mx, my]) => mx === x && my === y));
        if (rest.length === second.length && congruent(rest, second)) return true;
      }
    }
    return false;
  }
  const PAIR_PIECES = ['D2', 'I3', 'L3', 'O4', 'T4', 'L4', 'I4', 'S4'];
  {
    const random = seededRandom(900);
    const seen = new Set();
    let made = 0;
    for (let attempt = 0; made < 16 && attempt < 5000; attempt++) {
      const firstName = pickFrom(random, PAIR_PIECES), secondName = pickFrom(random, PAIR_PIECES);
      const total = PIECES[firstName].length + PIECES[secondName].length;
      if (total < 5 || total > 7) continue;
      const first = turnCells(PIECES[firstName], Math.floor(random() * 4));
      const second = turnCells(PIECES[secondName], Math.floor(random() * 4));
      const [dx, dy] = [Math.floor(random() * 4) - 1, Math.floor(random() * 4) - 1];
      const moved = placed(second, dx, dy);
      if (moved.some(([x, y]) => first.some(([fx, fy]) => fx === x && fy === y))) continue;
      const touching = moved.some(([x, y]) => first.some(([fx, fy]) => Math.abs(fx - x) + Math.abs(fy - y) === 1));
      if (!touching) continue;
      const target = normalizeCells([...first, ...moved]);
      const [width, height] = sizeOf(target);
      if (width > 4 || height > 4 || seen.has(cellsKey(target))) continue;
      // 오답 짝: 칸 수 합은 같지만 이 모양을 만들 수 없는 두 조각.
      const wrongPairs = [];
      for (const one of PAIR_PIECES) for (const two of PAIR_PIECES) {
        if (one > two || PIECES[one].length + PIECES[two].length !== total) continue;
        if ([firstName, secondName].sort().join() === [one, two].sort().join()) continue;
        if (!canMake(target, PIECES[one], PIECES[two])) wrongPairs.push([one, two]);
      }
      if (wrongPairs.length < 3) continue;
      seen.add(cellsKey(target));
      const color = FIG_COLOR_NAMES[made % 6];
      const unit = 4;
      const start = Math.floor(random() * wrongPairs.length);
      const pairs = [[firstName, secondName], ...[0, 1, 2].map(step => wrongPairs[(start + step) % wrongPairs.length])];
      const pieceFigures = pairs.map(([one, two], step) => [cellsFigure(turnCells(PIECES[one], made + step), color), cellsFigure(turnCells(PIECES[two], made + step + 1), color)]);
      // 네 보기의 칸 크기를 같게: 가장 넓은 짝(왼 조각 폭 + 1 + 오른 조각 폭)에 맞춘다.
      const span = Math.max(...pieceFigures.map(([a, b]) => Math.max(a.w + 1 + b.w, a.h, b.h)));
      const [answer, ...distractors] = pieceFigures.map(([a, b]) => fig({ k: 'pair', a, b, u: span }));
      add('creative', 3, '돌리거나 뒤집어도 돼요. 두 조각을 붙여 이 모양을 만들 수 있는 것은?', answer, distractors, { pattern: 'pieces-join',
        kind: 'pieces', visual: fig(cellsFigure(target, 'gray', unit)), hint: '큰 조각을 먼저 놓을 자리를 찾아보자!', silentOptions: true
      });
      made++;
    }
  }

  // 영어 듣기(1.6.0): 영어 음성으로 들려준 낱말·문장에 맞는 그림 고르기(보기는 그림만). 영어 음성이 없거나 소리가 꺼져 있으면
  // 내지 않는다(pick·placement 의 canListen). 단어 단계는 낱말 그림 4장, 문장 단계는 위치 그림(1.5.2) 4장.
  const LISTEN_WORDS = englishWords.filter(([visual]) => !['☀️', '🌙'].includes(visual)); // 해·달은 학습 그림이 없다.
  LISTEN_WORDS.forEach(([visual, word], index) => {
    const others = [1, 7, 17].map(offset => `learn:${LISTEN_WORDS[(index + offset) % LISTEN_WORDS.length][0]}`);
    add('english', 2, '잘 듣고, 알맞은 그림을 골라요.', `learn:${visual}`, others, { pattern: 'listen-word', level: 3, silentOptions: true, listen: word, hint: '한 번 더 듣고 싶으면 스피커를 눌러 봐!' });
  });
  const PLACE_PHRASES = { on: 'on', under: 'under', in: 'in', out: 'next to', front: 'in front of', behind: 'behind' };
  const MOVER_PHRASES = { cat: 'The cat', dog: 'The dog', ball: 'The ball', teddy: 'The teddy bear' };
  const positionScenes = POSITION_SCENES.flatMap(([thing, places, movers]) => places.flatMap(place => movers.map(mover => ({ thing, place, mover }))));
  positionScenes.forEach(({ thing, place, mover }, index) => {
    const token = scene => `position:${scene.thing}-${scene.place}-${scene.mover}`;
    // 오답: 같은 물건의 짝 자리(위↔아래 등), 그리고 같은 주인공이 다른 물건에 있는 그림 둘(물건 이름과 자리 말을 모두 들어야 한다).
    const sameMover = positionScenes.filter(scene => scene.mover === mover && !(scene.thing === thing && scene.place === place));
    const pair = sameMover.find(scene => scene.thing === thing);
    const elsewhere = sameMover.filter(scene => scene.thing !== thing);
    const start = index % elsewhere.length;
    const picks = [elsewhere[start], ...elsewhere.slice(start + 1), ...elsewhere.slice(0, start)].filter((scene, at, list) => list.findIndex(other => other.thing === scene.thing) === at).slice(0, 2);
    add('english', 2, '잘 듣고, 알맞은 그림을 골라요.', token({ thing, place, mover }), [pair, ...picks].map(token), { pattern: 'listen-position',
      level: 4, art: 'position', silentOptions: true, listen: `${MOVER_PHRASES[mover]} is ${PLACE_PHRASES[place]} the ${thing}.`, hint: '누가, 무엇의 어디에 있는지 잘 들어 봐!'
    });
  });


  // ── 2026-12-01 수학 보강(1.7.0). 기존 문제 id 가 바뀌지 않도록 모두 여기(맨 끝)에 덧붙인다(lat.md/math-patterns-1.7.0-2026-12-01.md). ──
  // 유형 구성만 초1·초2 연산 단계를 참고했고 문장·숫자는 여기서 만든다. 정답은 .test/math-patterns.test.mjs 가 문제 글에서 다시 계산한다.
  // 초2 내용(두 자리끼리 받아올림·받아내림, 세로셈, 곱셈)은 난이도 3(도전+)·수 범위 100 으로 두어 8세 줄에서만 나온다(fits).
  const SECOND_GRADE = 3;
  const hasBatchim = word => (word.charCodeAt(word.length - 1) - 0xAC00) % 28 !== 0;
  const wordWithJosa = (word, withBatchim, withoutBatchim) => `${word}${hasBatchim(word) ? withBatchim : withoutBatchim}`;
  // 수 읽기: 1~99 는 고유어(하나·스물셋), 11~100 은 한자어(십일·백)도. 100 은 고유어가 없어 「백」.
  const NATIVE_ONES = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
  const NATIVE_TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
  const SINO_DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const nativeNumber = number => number === 100 ? '백' : NATIVE_TENS[Math.floor(number / 10)] + NATIVE_ONES[number % 10];
  const sinoNumber = number => {
    if (number === 100) return '백';
    const tens = Math.floor(number / 10);
    return (tens > 1 ? SINO_DIGITS[tens] : '') + (tens ? '십' : '') + SINO_DIGITS[number % 10];
  };
  const swappedDigits = number => number >= 10 && number < 100 ? (number % 10) * 10 + Math.floor(number / 10) : null;
  for (let number = 1; number <= 100; number++) {
    const level = mathLevel(number);
    const trap = swappedDigits(number);
    const words = [...(number < 100 ? [nativeNumber(number)] : []), ...(number > 10 ? [sinoNumber(number)] : [])];
    for (const word of words) {
      // 보기(숫자)를 소리로 읽으면 한자어 문제는 답이 그대로 들리므로 보기를 읽지 않는다.
      add('math', mathDifficulty(number), `${wordWithJosa(word, '은', '는')} 몇일까요?`, number, rankedDistractors(number, trap, rankTurn++ % 4), {
        kind: 'read', pattern: 'word-to-number', level, silentOptions: true, hint: number > 10 ? '앞은 몇십, 뒤는 낱개야. 나눠서 읽어 보자!' : '하나, 둘, 셋… 세면서 찾아보자!'
      });
    }
    if (number === 100) continue;
    // 숫자 → 고유어. 문제 글의 숫자는 한자어로 읽히므로 보기는 고유어만 둔다(한자어 보기면 소리로 답이 들린다).
    const others = rankedDistractors(number, trap, rankTurn++ % 4).filter(value => value >= 1 && value <= 99).slice(0, 3);
    // 0·100 을 뺀 자리는 가까운 수로 채운다.
    for (let step = 2; others.length < 3; step++) {
      for (const value of [number - step, number + step]) if (value >= 1 && value <= 99 && others.length < 3 && !others.includes(value)) others.push(value);
    }
    add('math', mathDifficulty(number), `${numberWithJosa(number, '은', '는')} 다르게 어떻게 읽을까요?`, nativeNumber(number), others.map(nativeNumber), {
      kind: 'read', pattern: 'number-to-word', level, hint: number > 10 ? '열, 스물, 서른… 몇십부터 읽고 낱개를 붙여 보자!' : '하나, 둘, 셋… 세어 보자!'
    });
  }

  // 0이 있는 셈(5·10까지): 3 + 0, 0 + 3, 3 − 0, 3 − 3.
  for (let number = 1; number <= 10; number++) {
    const level = mathLevel(number);
    const zeroHint = '0은 아무것도 없다는 뜻이야!';
    add('math', 1, `${number} + 0 = 얼마일까요?`, number, numberDistractors(number), { kind: 'add', pattern: 'add', level, counting: { left: number, right: 0, minus: false }, hint: zeroHint });
    add('math', 1, `0 + ${number} = 얼마일까요?`, number, numberDistractors(number), { kind: 'add', pattern: 'add', level, counting: { left: 0, right: number, minus: false }, hint: zeroHint });
    add('math', 1, `${number} − 0 = 얼마일까요?`, number, numberDistractors(number), { kind: 'subtract', pattern: 'subtract', level, counting: { left: number, right: 0, minus: true }, hint: '하나도 덜어 내지 않으면 그대로야!' });
    add('math', 1, `${number} − ${number} = 얼마일까요?`, 0, numberDistractors(0), { kind: 'subtract', pattern: 'subtract', level, counting: { left: number, right: number, minus: true }, hint: '모두 덜어 내면 몇 개가 남을까?', sumHint: '모두 떠나면 몇 마리가 남을까?' });
  }

  // 빈칸 셈 넓히기: 11~20 은 받아올림·받아내림(8 + □ = 15·13 − □ = 6·□ + 7 = 15·□ − 6 = 7),
  // 21~100 은 두 자리와 한 자리의 받아올림·받아내림(46 + □ = 52 등). 빈칸은 늘 한 자리 수(앞 빈칸 뺄셈만 두 자리).
  const blankPairs = [];
  for (let total = 11; total <= 99; total++) {
    for (let part = 2; part <= 9; part++) {
      const other = total - part;
      // 받아올림이 있는 쌍만: 낱개끼리 더해 10을 넘는다.
      if (other < 2 || other % 10 + part < 10) continue;
      // 두 자리는 수가 많아 쌍을 셋 중 하나만 둔다.
      if (total > 20 && (total + part) % 3) continue;
      blankPairs.push([other, part, total]);
    }
  }
  for (const [have, part, total] of blankPairs) {
    const level = mathLevel(total);
    const difficulty = mathDifficulty(total);
    add('math', difficulty, `${have} + □ = ${total}`, part, rankedDistractors(part, total - have + 10 <= 100 ? part + 10 : null, rankTurn++ % 4), {
      kind: 'add', pattern: 'add-blank', level, hint: `${have}에서 ${total}까지 몇을 더 세야 할까?`
    });
    add('math', difficulty, `${total} − □ = ${have}`, part, rankedDistractors(part, have, rankTurn++ % 4), {
      kind: 'subtract', pattern: 'subtract-blank', level, hint: `${total}에서 몇을 덜어 내야 ${have}이 될지 거꾸로 세어 보자!`.replace(`${have}이`, numberWithJosa(have, '이', '가'))
    });
    add('math', difficulty, `□ + ${part} = ${total}`, have, rankedDistractors(have, total, rankTurn++ % 4), {
      kind: 'add', pattern: 'blank-add', level, hint: `${total}에서 ${part}만큼 거꾸로 세어 보자!`
    });
    add('math', difficulty, `□ − ${part} = ${have}`, total, rankedDistractors(total, have - part > 0 ? have - part : null, rankTurn++ % 4), {
      kind: 'subtract', pattern: 'blank-subtract', level, hint: `${have}에 ${part}만큼 더 세어 보자!`
    });
  }

  // 세 수 계산: 앞의 두 수(또는 뒤의 두 수)로 10을 만들거나 10에서 덜어 내게 짠다. 11~20 과 21~50.
  // 세 수 덧셈·뺄셈은 초1 2학기 내용이라 8세부터(2026-12-13 세미 님 「8세부터(교육과정대로)」): 세로셈·곱셈처럼 도전+(SECOND_GRADE)로 두고,
  // fits 가 도전+ 수학 문제를 「그 수 범위 이상」에서 내므로 11~20 문제도 8세(100까지)에 나온다. id 는 그대로.
  for (let first = 1; first <= 9; first++) {
    const second = 10 - first;
    for (const last of [first % 9 + 1, (first + 4) % 9 + 1, 10 + first * 3, 20 + first * 2]) {
      const total = 10 + last;
      const level = mathLevel(total);
      add('math', SECOND_GRADE, `${first} + ${second} + ${last} = 얼마일까요?`, total, rankedDistractors(total, total - 10, rankTurn++ % 4), {
        kind: 'add', pattern: 'three-add', level, hint: `${first}과 ${second}을 먼저 모으면 10이야!`.replace(`${first}과`, numberWithJosa(first, '과', '와')).replace(`${second}을`, numberWithJosa(second, '을', '를'))
      });
      // 뺄셈: 낱개를 먼저 빼서 몇십을 만든 뒤 한 자리 수를 뺀다(15 − 5 − 3).
      const start = last < 10 ? 10 + last : last + (last % 10 ? 0 : 5);
      const ones = start % 10;
      if (!ones) continue;
      const answer = start - ones - first;
      add('math', SECOND_GRADE, `${start} − ${ones} − ${first} = 얼마일까요?`, answer, rankedDistractors(answer, start - first, rankTurn++ % 4), {
        kind: 'subtract', pattern: 'three-subtract', level: mathLevel(start), hint: `${start}에서 ${ones}를 먼저 빼면 몇십이 돼!`.replace(`${ones}를`, numberWithJosa(ones, '을', '를'))
      });
    }
  }
  // 섞인 세 수: 받아올림 있는 두 수를 더한 뒤 한 자리 수를 뺀다(9 + 4 − 3). 11~20.
  for (let first = 2; first <= 9; first++) {
    for (let second = 11 - first; second <= 9; second++) {
      const last = (first * 3 + second) % 8 + 1;
      const answer = first + second - last;
      add('math', SECOND_GRADE, `${first} + ${second} − ${last} = 얼마일까요?`, answer, rankedDistractors(answer, first + second, rankTurn++ % 4), {
        kind: 'add', pattern: 'three-mixed', level: 20, hint: '앞에서부터 차례로 계산해 보자!'
      });
    }
  }
  // 8세(21~50): 두 자리 + 한 자리(받아올림) − 한 자리(25 + 6 − 4).
  for (let first = 25; first <= 48; first++) {
    const second = (first * 3) % 5 + 5;
    if (first % 10 + second < 10) continue;
    const last = (first + second) % 8 + 1;
    const answer = first + second - last;
    add('math', SECOND_GRADE, `${first} + ${second} − ${last} = 얼마일까요?`, answer, rankedDistractors(answer, first + second, rankTurn++ % 4), {
      kind: 'add', pattern: 'three-mixed', level: mathLevel(first + second), hint: '앞에서부터 차례로 계산해 보자!'
    });
  }

  // 숫자 크기 비교: 숫자 넷 가운데 가장 큰·작은 수. 두 자리는 자리를 바꾼 수(47·74)를 함께 넣는다.
  function addLargest(numbers, turn) {
    const largest = Math.max(...numbers), smallest = Math.min(...numbers);
    const level = mathLevel(largest);
    const hint = largest > 10 ? '앞자리(몇십)부터 견주고, 같으면 뒷자리를 견주어 보자!' : '수를 차례로 세어 보자!';
    const askBig = turn % 2 === 0;
    const answer = askBig ? largest : smallest;
    add('math', mathDifficulty(largest), askBig ? '가장 큰 수는 뭘까요?' : '가장 작은 수는 뭘까요?', answer, numbers.filter(value => value !== answer), {
      kind: 'compare', pattern: askBig ? 'largest' : 'smallest', level, hint
    });
  }
  let largestTurn = 0;
  for (let start = 11; start <= 16; start++) {
    addLargest([start, start + 4, start + 2, start + 1], largestTurn++);
    addLargest([start + 3, start, start + 4, start + 2], largestTurn++);
  }
  for (let tens = 2; tens <= 9; tens++) {
    for (let ones = 1; ones <= 9; ones++) {
      if (ones === tens || ones < 2) continue;
      const number = tens * 10 + ones;
      const swapped = ones * 10 + tens;
      const nearTens = tens * 10 + (ones + 4) % 10;
      const nearSwapped = ones * 10 + (tens + 3) % 10;
      const set = [number, swapped, nearTens, nearSwapped];
      if (new Set(set).size === 4) addLargest(set, largestTurn++);
    }
  }

  // 짝수·홀수: 이웃한 수 넷 가운데 짝수(홀수) 하나. 11~100.
  for (let number = 10; number <= 98; number++) {
    const even = number % 2 === 0;
    const others = [number - 1, number + 1, number + (number % 4 < 2 ? 3 : -3)];
    add('math', mathDifficulty(Math.max(number, ...others)), even ? '짝수는 어느 것일까요?' : '홀수는 어느 것일까요?', number, others, {
      kind: 'parity', pattern: even ? 'even' : 'odd', level: mathLevel(Math.max(number, ...others)),
      hint: even ? '둘씩 짝을 지어 하나도 안 남으면 짝수야. 끝자리를 보자!' : '둘씩 짝을 지으면 하나가 남는 수가 홀수야. 끝자리를 보자!'
    });
  }

  // 초2 두 자리끼리 받아올림·받아내림(38 + 47, 52 − 27). 수가 많아 일곱 쌍 중 하나만 둔다.
  // 같은 셈의 일부는 세로셈(그림 칸에 세로로, ‘vertical:38+47’ — js/learning-art.js verticalHtml)으로 낸다.
  let secondGradeTurn = 0;
  for (let first = 11; first <= 89; first++) {
    for (let second = 11; second <= 89; second++) {
      if (first % 10 === 0 || second % 10 === 0 || (first * 7 + second) % 7) continue;
      const vertical = secondGradeTurn++ % 2 === 0;
      if (first % 10 + second % 10 >= 10 && first + second <= 99) {
        const answer = first + second;
        add('math', SECOND_GRADE, vertical ? '세로셈을 계산하면 얼마일까요?' : `${first} + ${second} = 얼마일까요?`, answer, rankedDistractors(answer, answer - 10, rankTurn++ % 4), {
          kind: 'add', pattern: vertical ? 'vertical-add' : 'add', level: 100, ...(vertical ? { visual: `vertical:${first}+${second}` } : { counting: { left: first, right: second, minus: false } }),
          hint: '낱개끼리 더해 10이 넘으면 몇십으로 받아 올려!'
        });
      }
      if (first > second && first % 10 < second % 10) {
        const answer = first - second;
        add('math', SECOND_GRADE, vertical ? '세로셈을 계산하면 얼마일까요?' : `${first} − ${second} = 얼마일까요?`, answer, rankedDistractors(answer, answer + 10, rankTurn++ % 4), {
          kind: 'subtract', pattern: vertical ? 'vertical-subtract' : 'subtract', level: 100, ...(vertical ? { visual: `vertical:${first}-${second}` } : { counting: { left: first, right: second, minus: true } }),
          hint: '낱개끼리 뺄 수 없으면 10개 묶음 하나를 풀어 보자!'
        });
      }
    }
  }

  // 초2 곱셈: 같은 수를 여러 번 더하기 → 곱셈(3 + 3 + 3 + 3 = 3 × □), 곱셈구구 2~5단.
  for (let number = 2; number <= 5; number++) {
    for (let times = 2; times <= 5; times++) {
      add('math', SECOND_GRADE, `${Array(times).fill(number).join(' + ')} = ${number} × □`, times, rankedDistractors(times, number * times, rankTurn++ % 4), {
        kind: 'multiply', pattern: 'repeat-times', level: 100, hint: `${number}을 몇 번 더했는지 세어 보자!`.replace(`${number}을`, numberWithJosa(number, '을', '를'))
      });
    }
    for (let times = 1; times <= 9; times++) {
      const answer = number * times;
      add('math', SECOND_GRADE, `${number} × ${times} = 얼마일까요?`, answer, rankedDistractors(answer, number + times !== answer ? number + times : null, rankTurn++ % 4, number), {
        kind: 'multiply', pattern: 'times', level: 100, hint: `${number}씩 ${times}번 뛰어 세어 보자!`
      });
    }
  }

  // ── 2026-12-01 영어 보강(1.8.0, lat.md/english-patterns-1.8.0-2026-12-01.md). 기존 문제 id 가 바뀌지 않도록 모두 여기(맨 끝)에 덧붙인다. ──
  // 유형만 파닉스·유치원~초1 영어 학습지 목록(LetterSchool·리틀팍스·Chalkie)을 참고했고 낱말·문장은 여기서 골랐다.
  // 정답은 .test/english-patterns.test.mjs 가 낱말 목록과 따로 다시 계산한다. 조합은 불러올 때 모두 만들어 둔다.
  // 초1~2 내용(이중자음·끝 e·하나와 여럿·반대말)은 난이도 3 이라 단어 단계 + 도전+(8세)에서만 나온다(fits).
  const ENGLISH_PLUS = 3;
  // 영어 낱말 → 학습 그림 이름(img/learn, js/data/learn-pictures.js). 그림이 없는 낱말은 소리로만 낸다.
  const ENGLISH_PICTURES = {
    cat: '고양이', dog: '강아지', pig: '돼지', bus: '버스', bed: '침대', hat: '모자', cup: '컵', box: '상자', bag: '가방',
    fan: '부채', pot: '냄비', red: '빨강', sit: '앉기', frog: '개구리', milk: '우유', sheep: '양', shoe: '신발', chair: '의자',
    cheese: '치즈', chick: '병아리', whale: '고래', wheel: '바퀴'
  };
  const pictureOf = word => ENGLISH_PICTURES[word] ? { visual: `learn:${ENGLISH_PICTURES[word]}` } : {};
  const LISTEN_HINT = '한 번 더 듣고 싶으면 스피커를 눌러 봐!';

  // 1. 끝소리 듣기(파닉스): 낱말을 듣고 맨 끝 글자. 오답은 소리가 또렷이 다른 자음(C·J·Z 는 K·G·S 와 소리가 겹쳐 뺐다).
  const END_CONSONANTS = 'BDFGKLMNPRST';
  ['cat', 'dog', 'pig', 'bus', 'bed', 'hat', 'cup', 'bag', 'fan', 'pot', 'sun', 'hen', 'net', 'pen', 'map',
    'ten', 'leg', 'lip', 'mop', 'nut', 'bug', 'web', 'jam', 'van', 'rug', 'red', 'kid', 'top', 'frog', 'milk'].forEach(word => {
    const answer = word.at(-1).toUpperCase();
    const others = [3, 6, 9].map(step => END_CONSONANTS[(END_CONSONANTS.indexOf(answer) + step) % END_CONSONANTS.length]);
    add('english', 2, '잘 듣고, 맨 끝 영어 글자를 골라요.', answer, others, { pattern: 'listen-last-letter', level: 2, silentOptions: true, listen: word,
      ...pictureOf(word), hint: '낱말을 끝까지 듣고 마지막 소리를 떠올려 봐!' });
  });

  // 2. CVC 가운데 모음(파닉스): 그림 이름의 가운데 빈칸 모음. 그림이 있는 낱말만(그림이 곧 문제).
  const VOWELS = 'aeiou';
  ['cat', 'dog', 'pig', 'bus', 'bed', 'hat', 'cup', 'box', 'bag', 'fan', 'pot', 'red', 'sit'].forEach(word => {
    const answer = word[1];
    const others = [1, 2, 3].map(step => VOWELS[(VOWELS.indexOf(answer) + step) % VOWELS.length]);
    add('english', 2, `그림을 영어로 쓰면 ${word[0]} □ ${word[2]}. 빈칸에 들어갈 글자는?`, answer, others, { pattern: 'cvc-vowel', level: 2, silentOptions: true,
      ...pictureOf(word), spoken: `그림을 영어로 쓰면 ${word[0]}, 빈칸, ${word[2]}. 빈칸에 들어갈 글자는?`, hint: '그림 이름을 천천히 말하며 가운데 소리를 들어 봐!' });
  });

  // 3. 라임(단어): 끝소리가 같은 낱말. 낱말 가족(-at·-an…)마다 다음 낱말이 정답, 오답은 다른 가족 셋에서 하나씩.
  const RHYME_FAMILIES = [
    ['cat', 'hat', 'bat', 'mat', 'rat'], ['can', 'fan', 'man', 'pan', 'van'], ['big', 'dig', 'pig', 'wig'], ['hop', 'mop', 'pop', 'top'],
    ['bug', 'hug', 'mug', 'rug'], ['hen', 'men', 'pen', 'ten'], ['jet', 'net', 'pet', 'wet'], ['dot', 'hot', 'not', 'pot'],
    ['bin', 'fin', 'pin', 'win'], ['bed', 'fed', 'red']
  ];
  RHYME_FAMILIES.forEach((family, familyIndex) => {
    family.forEach((target, index) => {
      const answer = family[(index + 1) % family.length];
      const others = [1, 4, 7].map(step => {
        // 다른 가족만(1~9칸 뒤). step 이 3씩 달라 세 가족이 겹치지 않는다.
        const other = RHYME_FAMILIES[(familyIndex + 1 + (step + index) % (RHYME_FAMILIES.length - 1)) % RHYME_FAMILIES.length];
        return other[index % other.length];
      });
      add('english', 2, `‘${target}’, 끝소리가 같은 낱말을 골라요.`, answer, others, { pattern: 'rhyme', level: 3, hint: '두 낱말을 이어 말해 보고 끝이 똑같이 들리는 것을 찾아봐!' });
    });
  });

  // 4. 사이트 워드 듣기(단어): 자주 보는 낱말(Dolch 첫 단계)을 듣고 고르기. 글자 하나(a·I)와 소리가 같은 to(two)는 뺐다.
  // 오답은 첫 글자가 같거나 길이가 같은 낱말부터(모양이 비슷해 글자를 봐야 고른다).
  const SIGHT_WORDS = ['and', 'away', 'big', 'blue', 'can', 'come', 'down', 'find', 'for', 'funny', 'go', 'help', 'here', 'in', 'is', 'it', 'jump', 'little', 'look',
    'make', 'me', 'my', 'not', 'one', 'play', 'red', 'run', 'said', 'see', 'the', 'three', 'two', 'up', 'we', 'where', 'yellow', 'you'];
  SIGHT_WORDS.forEach(word => {
    const alike = other => (other[0] === word[0] ? 2 : 0) + (other.length === word.length ? 1 : 0);
    const others = SIGHT_WORDS.filter(other => other !== word).sort((a, b) => alike(b) - alike(a) || SIGHT_WORDS.indexOf(a) - SIGHT_WORDS.indexOf(b)).slice(0, 3);
    add('english', 2, '잘 듣고, 들은 낱말을 골라요.', word, others, { pattern: 'listen-sight-word', level: 3, silentOptions: true, listen: word, hint: LISTEN_HINT });
  });

  // 5·6. 수(단어): 1~20. 오답은 헷갈리는 수(7 과 17, 앞뒤 수).
  const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  const confusingNumbers = number => {
    const wanted = number <= 10 ? [number + 10, number + 1, number - 1] : [number - 10, number - 1, number + 1];
    const result = [...new Set(wanted.filter(other => other >= 1 && other <= 20 && other !== number))];
    for (let step = 2; result.length < 3; step++) if (number + step <= 20 && !result.includes(number + step)) result.push(number + step); else if (!result.includes(number - step)) result.push(number - step);
    return result;
  };
  for (let number = 1; number <= 20; number++) {
    add('english', 2, '잘 듣고, 알맞은 수를 골라요.', number, confusingNumbers(number), { pattern: 'listen-number', level: 3, silentOptions: true, listen: NUMBER_WORDS[number], hint: LISTEN_HINT });
    add('english', 2, `${numberWithJosa(number, '은', '는')} 영어로 무엇일까요?`, NUMBER_WORDS[number], confusingNumbers(number).map(other => NUMBER_WORDS[other]), {
      pattern: 'number-word', level: 3, hint: '하나, 둘, 셋을 영어로 세어 보자. one, two, three!' });
  }

  // 7. 그림 문장 빈칸(단어): ‘This is ____.’ 에 그림 낱말을 a·an 과 함께. 셀 수 없는 것(milk·cheese·bread)과 여럿(socks)은 뺐다.
  const article = word => /^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`;
  const SENTENCE_WORDS = LISTEN_WORDS.filter(([, word]) => !['milk', 'cheese', 'bread', 'socks'].includes(word));
  SENTENCE_WORDS.forEach(([visual, word], index) => {
    const others = [1, 7, 17].map(step => article(SENTENCE_WORDS[(index + step) % SENTENCE_WORDS.length][1]));
    add('english', 2, '‘This is ____.’ 그림에 알맞은 말은 무엇일까요?', article(word), others, { pattern: 'picture-sentence', level: 3, visual: `learn:${visual}`,
      hint: '그림 이름을 영어로 떠올려 보자. 모음(a·e·i·o·u)으로 시작하면 an!' });
  });

  // 8. 알파벳 순서(알파벳): 네 글자 중 알파벳 순서로 가장 먼저 오는 글자. 대문자·소문자 각 19묶음.
  const ORDER_GAPS = [[0, 2, 4, 6], [0, 1, 3, 5], [0, 3, 5, 7], [0, 2, 3, 6]];
  [alphabet, alphabet.toLowerCase()].forEach(letters => {
    for (let start = 0; start <= 18; start++) {
      const [first, ...rest] = ORDER_GAPS[start % ORDER_GAPS.length].map(gap => letters[start + gap]);
      add('english', 1, '알파벳 순서로 가장 먼저 오는 글자는?', first, rest, { pattern: 'abc-first', level: 1, silentOptions: true, hint: 'A, B, C… 노래를 부르며 먼저 나오는 글자를 찾아봐!' });
    }
  });

  // 9. 이중자음 듣기(초1~2, 도전+): 맨 앞 소리 sh·ch·th·wh. th 는 혀를 무는 소리(thumb)만.
  const DIGRAPH_WORDS = { sh: ['ship', 'shoe', 'shell', 'sheep', 'shark', 'shirt'], ch: ['chair', 'cheese', 'chick', 'chin', 'chip', 'cherry'],
    th: ['thumb', 'three', 'thin', 'think', 'thick'], wh: ['whale', 'wheel', 'white', 'whip'] };
  const DIGRAPHS = Object.keys(DIGRAPH_WORDS);
  DIGRAPHS.forEach(digraph => DIGRAPH_WORDS[digraph].forEach(word => {
    add('english', ENGLISH_PLUS, '잘 듣고, 맨 앞 소리 글자를 골라요.', digraph, DIGRAPHS.filter(other => other !== digraph), { pattern: 'listen-digraph', level: 3, silentOptions: true,
      listen: word, ...pictureOf(word), hint: 'sh 는 「쉬」, ch 는 「치」, th 는 혀를 살짝 물고, wh 는 「우」 하고 시작해!' });
  }));

  // 10. 끝 e 듣기(초1~2, 도전+): kit·kite 처럼 끝에 e 가 붙으면 앞 모음이 제 이름 소리. 오답은 짝 낱말과 다른 짝 둘.
  const MAGIC_E = [['cap', 'cape'], ['tap', 'tape'], ['can', 'cane'], ['mad', 'made'], ['plan', 'plane'], ['kit', 'kite'], ['pin', 'pine'], ['bit', 'bite'],
    ['hid', 'hide'], ['slid', 'slide'], ['hop', 'hope'], ['not', 'note'], ['rob', 'robe'], ['cub', 'cube'], ['tub', 'tube'], ['cut', 'cute']];
  MAGIC_E.forEach((pair, index) => {
    const otherPair = MAGIC_E[(index + 5) % MAGIC_E.length];
    pair.forEach((word, side) => {
      add('english', ENGLISH_PLUS, '잘 듣고, 들은 낱말을 골라요.', word, [pair[1 - side], ...otherPair], { pattern: 'listen-magic-e', level: 3, silentOptions: true, listen: word,
        hint: '끝에 e 가 붙으면 앞 모음이 자기 이름 소리를 내!' });
    });
  });

  // 11. 하나와 여럿(초1~2, 도전+): 같은 그림 1~4개에 알맞은 말. 오답은 s 가 틀린 것·수가 틀린 것·낱말이 틀린 것.
  const PLURAL_NOUNS = [['apple', '사과'], ['cat', '고양이'], ['dog', '강아지'], ['pig', '돼지'], ['duck', '오리'], ['frog', '개구리'],
    ['bird', '새'], ['ball', '공'], ['car', '자동차'], ['book', '책'], ['cup', '컵'], ['star', '별']];
  const countPhrase = (count, noun) => `${NUMBER_WORDS[count]} ${count === 1 ? noun : `${noun}s`}`;
  PLURAL_NOUNS.forEach(([noun, picture], index) => {
    for (let count = 1; count <= 4; count++) {
      const wrongS = count === 1 ? `one ${noun}s` : `${NUMBER_WORDS[count]} ${noun}`;
      const other = PLURAL_NOUNS[(index + count) % PLURAL_NOUNS.length][0];
      add('english', ENGLISH_PLUS, '그림에 알맞은 영어는 무엇일까요?', countPhrase(count, noun), [wrongS, countPhrase(count % 4 + 1, noun), countPhrase(count, other)], {
        pattern: 'plural', level: 3, visual: Array(count).fill(`learn:${picture}`).join(', '), hint: '하나보다 많으면 낱말 끝에 s 를 붙여!' });
    }
  });

  // 12. 반대말(초1~2, 도전+): 짝마다 양쪽으로. 오답은 다른 짝 셋에서 하나씩.
  const OPPOSITES = [['big', 'small'], ['hot', 'cold'], ['up', 'down'], ['open', 'close'], ['long', 'short'], ['fast', 'slow'], ['happy', 'sad'], ['day', 'night'],
    ['in', 'out'], ['wet', 'dry'], ['full', 'empty'], ['left', 'right'], ['yes', 'no'], ['on', 'off'], ['black', 'white']];
  OPPOSITES.forEach((pair, index) => {
    pair.forEach((word, side) => {
      const others = [2, 5, 9].map((step, at) => OPPOSITES[(index + step) % OPPOSITES.length][(side + at) % 2]);
      add('english', ENGLISH_PLUS, `‘${word}’의 반대말은 무엇일까요?`, pair[1 - side], others, { pattern: 'opposite', level: 3, hint: '뜻을 먼저 떠올리고, 거꾸로인 말을 찾아봐!' });
    });
  });

  // ── 1.10.0 한글 보강(2026-12-02 세미 님, lat.md/korean-patterns-1.10.0-2026-12-02.md). 기존 문제 id 가 바뀌지 않도록 맨 끝에 덧붙인다. ──
  // 유형만 초1·2 국어 목차·자모 학습지·받아쓰기 급수표·교육 태블릿 소개에서 참고했고 낱말·문장은 직접 골랐다.
  // 검사: .test/korean-patterns.test.mjs 가 모든 조합의 정답을 글자 짜임·낱말 목록에서 다시 계산한다.
  const choseongOf = char => CHO[Math.floor((char.charCodeAt(0) - 0xAC00) / 588)];
  const jungseongOf = char => JUNG[Math.floor((char.charCodeAt(0) - 0xAC00) % 588 / 28)];
  const jongseongOf = char => JONG[(char.charCodeAt(0) - 0xAC00) % 28];

  // 1. 자음 모양 바꾸기(자음, 5세): 획을 더하면 거센 자음, 두 번 겹쳐 쓰면 된 자음.
  // 오답에는 같은 자음에서 획을 더 더한 자음(ㄴ → ㄷ 인데 ㅌ)·ㄷ 과 닮은 ㄹ 을 넣지 않는다.
  const STROKE_CONSONANTS = [['ㄱ', 'ㅋ'], ['ㄴ', 'ㄷ'], ['ㄷ', 'ㅌ'], ['ㅁ', 'ㅂ'], ['ㅂ', 'ㅍ'], ['ㅅ', 'ㅈ'], ['ㅈ', 'ㅊ'], ['ㅇ', 'ㅎ']];
  const STROKE_REACH = { 'ㄴ': ['ㅌ', 'ㄹ'], 'ㄷ': ['ㄹ'], 'ㅁ': ['ㅍ'], 'ㅅ': ['ㅊ'] };
  STROKE_CONSONANTS.forEach(([from, to], index) => {
    const blocked = [from, to, ...(STROKE_REACH[from] || [])];
    const others = neighbors(consonantLetters.filter(letter => !blocked.includes(letter)), index, [0, 4, 8]);
    add('korean', 1, `‘${from}’에 획을 더하면 어떤 자음이 될까요?`, to, others, { pattern: 'consonant-stroke', level: 1, silentOptions: true, hint: '모양은 그대로 두고 선만 더 그은 자음을 찾아보자!' });
  });
  const DOUBLE_CONSONANTS = [['ㄱ', 'ㄲ', 'ㅋ'], ['ㄷ', 'ㄸ', 'ㅌ'], ['ㅂ', 'ㅃ', 'ㅍ'], ['ㅅ', 'ㅆ', 'ㅈ'], ['ㅈ', 'ㅉ', 'ㅊ']];
  DOUBLE_CONSONANTS.forEach(([single, double, stroked], index) => {
    const otherDouble = DOUBLE_CONSONANTS[(index + 2) % DOUBLE_CONSONANTS.length][1];
    add('korean', 1, `‘${single}’을 두 번 겹쳐 쓰면 어떤 자음이 될까요?`, double, [single, stroked, otherDouble], { pattern: 'consonant-stroke', level: 1, silentOptions: true, hint: '똑같은 자음 두 개가 나란히 붙은 글자야!' });
  });

  // 2. 예사·된·거센소리 듣고 고르기(글자, 6세): 들려준 글자(한국어 목소리)를 같은 짝 글자 사이에서 고른다.
  // 소리가 꺼져 있으면 내지 않는다(영어 듣기와 같은 규칙, pick·placement 의 canListen).
  const SOUND_FAMILIES = [['ㄱ', 'ㄲ', 'ㅋ'], ['ㄷ', 'ㄸ', 'ㅌ'], ['ㅂ', 'ㅃ', 'ㅍ'], ['ㅈ', 'ㅉ', 'ㅊ'], ['ㅅ', 'ㅆ']];
  const FAMILY_SPARE = ['ㄴ', 'ㅁ', 'ㅎ', 'ㄹ'];
  SOUND_FAMILIES.forEach((family, familyIndex) => {
    easyVowels.forEach((vowel, vowelIndex) => {
      const letters = family.map(first => syllable(first, vowel));
      const spare = [FAMILY_SPARE[(familyIndex + vowelIndex) % 4], FAMILY_SPARE[(familyIndex + vowelIndex + 1) % 4]].map(first => syllable(first, vowel));
      letters.forEach(answer => {
        const others = [...letters.filter(letter => letter !== answer), ...spare].slice(0, 3);
        add('korean', 1, '잘 듣고, 들리는 글자를 골라요.', answer, others, { pattern: 'listen-tense', level: 3, silentOptions: true, listen: answer, hint: '목에 힘을 주면 된소리, 바람이 세게 나오면 거센소리야!' });
      });
    });
  });

  // 3. 이중모음 만들기(글자, 6세): 두 모음을 합친 모음. 모음 이름은 받침이 없어 ‘와’·‘를’.
  const COMPOUND_VOWELS = [['ㅏ', 'ㅣ', 'ㅐ'], ['ㅓ', 'ㅣ', 'ㅔ'], ['ㅑ', 'ㅣ', 'ㅒ'], ['ㅕ', 'ㅣ', 'ㅖ'], ['ㅗ', 'ㅏ', 'ㅘ'], ['ㅗ', 'ㅐ', 'ㅙ'], ['ㅗ', 'ㅣ', 'ㅚ'],
    ['ㅜ', 'ㅓ', 'ㅝ'], ['ㅜ', 'ㅔ', 'ㅞ'], ['ㅜ', 'ㅣ', 'ㅟ'], ['ㅡ', 'ㅣ', 'ㅢ']];
  COMPOUND_VOWELS.forEach(([first, second, answer], index) => {
    const others = [1, 4, 7].map(step => COMPOUND_VOWELS[(index + step) % COMPOUND_VOWELS.length][2]);
    add('korean', 1, `‘${first}’와 ‘${second}’를 합치면 어떤 모음이 될까요?`, answer, others, { pattern: 'vowel-combine', level: 3, silentOptions: true, hint: '앞 모음을 먼저 쓰고 뒤 모음을 바로 옆에 붙여 보자!' });
  });

  // 4. 글자 세기(글자, 6세): 그림 이름이 몇 글자인지. 이름이 하나로 정해지는 그림만 골랐다.
  const COUNT_WORDS = ['곰', '공', '귀', '귤', '꽃', '발', '뱀', '벌', '별', '빵', '소', '손', '컵', '코', '책', '새',
    '가방', '가위', '고래', '기린', '기차', '나무', '나비', '당근', '딸기', '로봇', '모자', '버스', '사과', '사자', '수박', '시계', '오리', '우산', '우유', '토끼', '포도', '피자', '풍선', '연필',
    '강아지', '개구리', '거북이', '고양이', '고구마', '달팽이', '바나나', '병아리', '비행기', '코끼리', '호랑이', '무지개', '자동차', '자전거', '지우개', '토마토',
    '해바라기', '무당벌레', '오토바이', '연필깎이'];
  COUNT_WORDS.forEach(word => {
    const count = word.length;
    const others = [1, 2, 3, 4, 5].filter(number => number !== count).sort((a, b) => Math.abs(a - count) - Math.abs(b - count) || a - b).slice(0, 3);
    add('korean', 1, '이 그림 이름은 몇 글자일까요?', count, others, { pattern: 'syllable-count', level: 3, visual: `learn:${word}`, hint: '그림 이름을 말하면서 손뼉을 쳐 보자. 손뼉 한 번이 한 글자야!' });
  });

  // 5. 이중모음 글자 합치기(받침, 7세): 자음 + ㅐ·ㅔ·ㅘ·ㅝ·ㅟ. 오답은 같은 자음의 다른 모음(ㅐ ↔ ㅔ 처럼 헷갈리는 짝 포함).
  const COMPOUND_JOIN = [['ㅐ', 'ㅔ', 'ㅏ'], ['ㅔ', 'ㅐ', 'ㅓ'], ['ㅘ', 'ㅝ', 'ㅏ'], ['ㅝ', 'ㅘ', 'ㅓ'], ['ㅟ', 'ㅚ', 'ㅜ']];
  consonantLetters.forEach((first, index) => {
    COMPOUND_JOIN.forEach(([vowel, near, base], vowelIndex) => {
      const far = [2, 3, 4].map(step => COMPOUND_JOIN[(vowelIndex + step + index) % COMPOUND_JOIN.length][0]).find(other => other !== vowel && other !== near);
      add('korean', 2, `${first} + ${vowel} = 어떤 글자일까요?`, syllable(first, vowel), [near, base, far].map(other => syllable(first, other)),
        { pattern: 'compound-join', level: 4, silentOptions: true, spoken: `${first} 더하기 ${vowel}는 어떤 글자일까요?` });
    });
  });

  // 6. 글자 나누기(받침, 7세): 받침 글자를 첫소리·가운데 소리·받침으로. 보기 하나만 정답이고 나머지는 한 자리씩 다르다.
  const SPLIT_FIRSTS = ['ㄱ', 'ㄴ', 'ㄷ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ'];
  const splitParts = (first, vowel, final) => `${first} + ${vowel} + ${final}`;
  SPLIT_FIRSTS.forEach((first, firstIndex) => {
    easyFinals.forEach((final, finalIndex) => {
      const vowel = easyVowels[(firstIndex + finalIndex) % 4];
      const letter = syllable(first, vowel, final);
      const others = [
        splitParts(first, vowel, easyFinals[(finalIndex + 2) % easyFinals.length]),
        splitParts(first, easyVowels[(firstIndex + finalIndex + 1) % 4], final),
        splitParts(SPLIT_FIRSTS[(firstIndex + 3) % SPLIT_FIRSTS.length], vowel, final)
      ];
      add('korean', 2, `‘${letter}’은 어떻게 이루어졌을까요?`, splitParts(first, vowel, final), others, { pattern: 'syllable-split', level: 4, silentOptions: true,
        spoken: `${letter}은 어떤 자음과 모음과 받침으로 이루어졌을까요?`, hint: '처음 소리, 가운데 소리, 끝소리를 차례로 들어 보자!' });
    });
  });

  // 7. 듣고 낱말 고르기(받침, 7세, 받아쓰기 기초): 오답은 모음·첫소리·받침(ㄴ·ㅁ·ㅇ)이 다른 말이라 소리로 구별된다.
  // 소리가 같은 말(꽃·꼳, 시계·시게, ㅐ·ㅔ)은 넣지 않는다 — 그건 8세 「소리와 다르게 쓰는 말」.
  const KOREAN_LISTEN_WORDS = [
    ['하늘', '하날', '허늘', '하놀'], ['나무', '너무', '나모', '누무'], ['바다', '버다', '바더', '파다'], ['토끼', '도끼', '토기', '투끼'],
    ['사과', '사고', '서과', '사구'], ['우유', '우요', '오유', '유우'], ['모자', '모저', '무자', '모차'], ['가방', '가반', '거방', '가밤'],
    ['친구', '친고', '친거', '진구'], ['연필', '염필', '연풀', '연빌'], ['수박', '수밥', '소박', '수팍'], ['별', '벌', '볼', '멸'],
    ['감자', '간자', '검자', '감차'], ['바람', '바랑', '버람', '바란'], ['우산', '우삼', '오산', '우상'], ['수건', '수검', '수곤', '주건'],
    ['그림', '그링', '구림', '그린'], ['동생', '동산', '둥생', '통생'], ['선물', '선문', '성물', '선멀'], ['운동', '운둥', '윤동', '운돈'],
    ['딸기', '달기', '탈기', '딸고'], ['자전거', '자정거', '차전거', '자전고'], ['신발', '심발', '싱발', '신벌'], ['도서관', '도서간', '토서관', '도소관'],
    ['놀이터', '놀이처', '놀어터', '놀이더'], ['그네', '그나', '크네', '구네'], ['할머니', '할머미', '할마니', '할머리'], ['병아리', '벙아리', '병오리', '병아니'],
    ['고구마', '고구머', '고쿠마', '거구마'], ['달팽이', '달팡이', '탈팽이', '달펑이'], ['장난감', '장난간', '잔난감', '장넌감'], ['비행기', '비행거', '피행기', '비힝기'],
    ['기차', '기자', '키차', '기초'], ['풍선', '풍산', '붕선', '풍서'], ['눈사람', '눈사랑', '눈서람', '눈사란'], ['시소', '시수', '지소', '시서'],
    ['양말', '양멀', '얀말', '양날'], ['구름', '구른', '구룸', '고름'], ['우체통', '우체동', '우치통', '우체텅']
  ];
  KOREAN_LISTEN_WORDS.forEach(([answer, ...others]) => add('korean', 2, '잘 듣고, 들은 낱말을 골라요.', answer, others, { pattern: 'listen-word', level: 4, silentOptions: true, listen: answer, hint: LISTEN_HINT }));

  // 8. 글자 순서 맞추기(통글자, 7세): 세 글자 그림 이름을 바르게 놓은 것. 오답은 같은 글자를 다른 순서로.
  const ORDER_WORDS = ['강아지', '개구리', '거북이', '고양이', '고구마', '달팽이', '병아리', '비행기', '코끼리', '호랑이', '무지개', '자동차', '자전거', '지우개',
    '냉장고', '눈사람', '돋보기', '무당벌레', '물고기', '반바지', '발자국', '색종이', '선풍기', '세탁기', '송아지', '숟가락', '오렌지', '올챙이', '우체통', '운동화',
    '잠자리', '젓가락', '지렁이', '청소기', '해바라기', '얼룩말', '돛단배', '수영복', '복숭아', '해바라기'].filter((word, index, list) => word.length === 3 && list.indexOf(word) === index);
  const ORDERS = [[0, 2, 1], [1, 0, 2], [2, 1, 0], [1, 2, 0], [2, 0, 1]];
  ORDER_WORDS.forEach((word, index) => {
    const letters = [...word];
    const others = [0, 2, 4].map(step => ORDERS[(index + step) % ORDERS.length].map(at => letters[at]).join(''));
    add('korean', 2, '그림 이름이 되게 글자를 바르게 놓은 것은?', word, others, { pattern: 'syllable-order', level: 5, visual: `learn:${word}`, silentOptions: true, hint: '그림 이름을 소리 내어 말하고, 첫 글자부터 찾아보자!' });
  });

  // 9. 끝말잇기(통글자, 7세): 앞 낱말의 끝 글자로 시작하는 낱말. 오답은 그 글자로 시작하지 않는 그림 낱말. 보기를 읽어 준다.
  const CHAIN_WORDS = ['가방', '가위', '가지', '감자', '강아지', '개구리', '개미', '거북이', '고구마', '고래', '고양이', '공책', '구름', '국자', '기린', '기차', '나무', '나비',
    '날개', '냄비', '냉장고', '달팽이', '당근', '돼지', '딸기', '레몬', '로봇', '마구간', '모자', '무지개', '물고기', '바나나', '박수', '반바지', '발자국', '번개',
    '벌집', '복숭아', '비누', '비옷', '비행기', '사자', '새장', '선풍기', '수건', '수박', '시계', '신발', '양말', '양파', '오리', '오이', '옷장', '의자', '이불',
    '자동차', '자전거', '장갑', '장미', '전등', '접시', '지렁이', '지우개', '집게', '참새', '책상', '토끼', '토마토', '파랑', '포도', '풍선', '피자', '호랑이', '계란'];
  const CHAIN_DISTRACTORS = ['우산', '연필', '토끼', '나무', '포도', '오리', '모자', '사과', '기린', '바나나', '고래', '버스'];
  CHAIN_WORDS.forEach((word, index) => {
    const next = CHAIN_WORDS.find(other => other !== word && other[0] === word.at(-1));
    if (!next) return;
    const others = CHAIN_DISTRACTORS.filter(other => other[0] !== word.at(-1) && other !== word);
    add('korean', 2, `‘${word}’ 다음에 끝말잇기로 이어 말할 낱말은?`, next, neighbors(others, index, [0, 3, 7]), { pattern: 'word-chain', level: 5, hint: `‘${word}’의 끝 글자로 시작하는 낱말을 찾아보자!` });
  });

  // 10. 소리와 다르게 쓰는 말(문장, 8세): 들려준 말을 바르게 쓴 것. 소리 나는 대로 쓴 말(머거요)이 늘 오답에 있다.
  const SOUND_SPELLINGS = [
    ['먹어요', '머거요', '멋어요', '먹거요'], ['옷이', '오시', '옷히', '옷시'], ['읽어요', '일거요', '익어요', '읽거요'], ['국어', '구거', '국거', '굳어'],
    ['음악', '으막', '음막', '은악'], ['책을', '채글', '책글', '챙을'], ['꽃이', '꼬치', '꼿이', '꽂이'], ['밥을', '바블', '밥블', '밥를'],
    ['손을', '소늘', '손늘', '송을'], ['낮에', '나제', '낟에', '낫에'], ['앉아요', '안자요', '앉자요', '안사요'], ['같이', '가치', '같치', '갇이'],
    ['해돋이', '해도지', '해돗이', '해돋지'], ['국물', '궁물', '국믈', '굼물'], ['박물관', '방물관', '박뭉관', '밤물관'], ['설날', '설랄', '선날', '설알'],
    ['학교', '학꾜', '학고', '핵교'], ['식당', '식땅', '싣당', '식탕'], ['젓가락', '저까락', '젖가락', '젓까락'], ['좋아요', '조아요', '좋하요', '존아요'],
    ['많이', '마니', '만히', '많히'], ['싫어', '시러', '실허', '싫러'], ['놓아요', '노아요', '놓하요', '논아요'], ['넣어요', '너어요', '넣허요', '넌어요'],
    ['닭이', '달기', '닥이', '닭기'], ['밝아요', '발가요', '박아요', '밝가요'], ['깨끗이', '깨끄시', '깨끗히', '깨끝이'], ['일찍이', '일찌기', '일찍히', '일직이'],
    ['꽃밭', '꽃받', '꽂밭', '꽃밧'], ['옷장', '옷짱', '오짱', '옷잔'], ['숟가락', '숫가락', '숟까락', '숱가락'], ['웃어요', '우서요', '웃서요', '웃써요'],
    ['있어요', '이써요', '있서요', '잇어요'], ['없어요', '업서요', '엎어요', '없서요'], ['맛있어요', '마시써요', '맛잇어요', '맛있서요'], ['신라', '실라', '신나', '실나']
  ];
  SOUND_SPELLINGS.forEach(([answer, ...others]) => add('korean', 2, '잘 듣고, 바르게 쓴 것을 골라요.', answer, others, { pattern: 'sound-spelling', level: 7, silentOptions: true, listen: answer,
    hint: '소리 나는 대로가 아니라, 낱말의 본래 모양을 살려 써!' }));

  // 11. 겹받침(문장, 8세): 낱말에 있는 겹받침. 오답은 다른 겹받침.
  const DOUBLE_FINAL_WORDS = ['닭', '흙', '삶', '앉다', '많다', '읽다', '넓다', '짧다', '여덟', '값', '없다', '몫', '넋', '괜찮다', '싫다', '핥다', '젊다', '밟다', '굶다', '맑다'];
  const DOUBLE_FINALS = ['ㄳ', 'ㄵ', 'ㄶ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄾ', 'ㅀ', 'ㅄ'];
  DOUBLE_FINAL_WORDS.forEach((word, index) => {
    const answer = [...word].map(jongseongOf).find(final => DOUBLE_FINALS.includes(final));
    const others = neighbors(DOUBLE_FINALS.filter(final => final !== answer), index, [0, 3, 6]);
    add('korean', 2, `‘${word}’에 있는 겹받침은?`, answer, others, { pattern: 'double-final', level: 7, visual: word, silentOptions: true, hint: '받침 자리에 자음이 두 개 있는 글자를 찾아보자!' });
  });

  // 12. 헷갈리는 말(문장, 8세): 짝 낱말 중 문장에 맞는 것. 오답은 그 짝과 다른 짝 둘.
  const CONFUSABLE = [
    [['선생님이 한글을 □ 주셨어요', '가르쳐'], ['손가락으로 하늘의 달을 □', '가리켜']],
    [['퀴즈 정답을 □', '맞혀'], ['퍼즐 조각을 □', '맞춰']],
    [['내 신발과 동생 신발은 색이 □', '달라'], ['셈을 □ 다시 했어요', '틀려']],
    [['공원에서 모자를 □', '잃어버렸어'], ['친구 전화번호를 □', '잊어버렸어']],
    [['신발이 발보다 □', '작아'], ['남은 사탕 개수가 □', '적어']],
    [['감기가 다 □', '나았어'], ['닭이 알을 □', '낳았어']],
    [['공책에 스티커를 □', '붙여'], ['할머니께 편지를 □', '부쳐']],
    [['숙제는 □ 끝내야 해', '반드시'], ['의자에 허리를 펴고 □ 앉아', '반듯이']],
    [['종이가 아주 □', '얇아'], ['실이 아주 □', '가늘어']],
    [['강아지가 멍멍 □', '짖어'], ['새가 나무 위에 둥지를 □', '지어']],
    [['아빠가 아기를 등에 □', '업어'], ['물컵을 거꾸로 □ 놓아', '엎어']],
    [['신발 끈을 꼭 □', '매'], ['가방을 어깨에 □', '메']]
  ];
  CONFUSABLE.forEach((pair, index) => {
    const otherPair = CONFUSABLE[(index + 5) % CONFUSABLE.length];
    pair.forEach(([sentence, answer], side) => {
      add('korean', 2, `‘${sentence}’ 빈칸에 알맞은 말은?`, answer, [pair[1 - side][1], otherPair[0][1], otherPair[1][1]], { pattern: 'confusable', level: 7, hint: '두 낱말의 뜻을 떠올리고 문장에 넣어 읽어 보자!' });
    });
  });

  // 13. 문장 부호(문장, 8세): 문장 끝에 붙일 부호. 보기는 부호와 이름을 함께 보이고 읽는다(쉼표는 늘 오답).
  const PUNCTUATION = { '?': '물음표 ?', '.': '마침표 .', '!': '느낌표 !', ',': '쉼표 ,' };
  const PUNCTUATION_SENTENCES = [
    ['어디 가니', '?'], ['몇 살이에요', '?'], ['이건 뭐예요', '?'], ['같이 놀래', '?'], ['점심 먹었니', '?'], ['왜 울어요', '?'], ['언제 와요', '?'], ['무슨 색을 좋아해', '?'], ['이름이 뭐니', '?'], ['어느 쪽으로 갈까', '?'],
    ['나는 사과를 좋아해요', '.'], ['오늘은 하늘이 맑아요', '.'], ['동생이 낮잠을 자요', '.'], ['고양이가 우유를 마셔요', '.'], ['우리 집은 삼 층이에요', '.'], ['아빠와 공원에 갔어요', '.'], ['꽃에 물을 주었어요', '.'], ['내일은 소풍을 가요', '.'], ['책상 위에 연필이 있어요', '.'], ['나는 일곱 살이에요', '.'],
    ['와, 정말 크다', '!'], ['우아, 눈이 온다', '!'], ['만세, 우리가 이겼다', '!'], ['앗, 뜨거워', '!'], ['어머나, 깜짝이야', '!'], ['불이야', '!'], ['야호, 신난다', '!'], ['우와, 무지개다', '!'], ['와, 정말 맛있다', '!'], ['이야, 멋지다', '!']
  ];
  PUNCTUATION_SENTENCES.forEach(([sentence, mark]) => {
    const others = Object.keys(PUNCTUATION).filter(other => other !== mark).map(other => PUNCTUATION[other]);
    add('korean', 2, `‘${sentence}’ 끝에 알맞은 문장 부호는?`, PUNCTUATION[mark], others, { pattern: 'punctuation', level: 7, hint: '묻는 말에는 물음표, 놀라거나 신나면 느낌표, 그냥 말하면 마침표!' });
  });

  // 14. 띄어쓰기(문장, 8세): 바르게 띄어 쓴 문장(띄어쓰기를 뺀 글자 9자까지 — 아이패드 가로 보기 칸에서 줄이 안 바뀐다). 오답은 모두 붙인 것·첫 낱말을 쪼갠 것·두 낱말을 붙인 것.
  const SPACING_SENTENCES = ['나는 밥을 먹어요', '동생이 노래를 불러요', '고양이가 잠을 자요', '하늘에 별이 많아요', '친구와 공을 차요', '엄마가 책을 읽어 줘요',
    '개가 멍멍 짖어요', '우리는 손을 씻어요', '아기가 방긋 웃어요', '새가 높이 날아요', '바람이 쌩쌩 불어요', '누나가 그림을 그려요',
    '토끼가 당근을 먹어요', '비가 주룩주룩 와요', '아빠가 차를 닦아요', '오늘은 학교에 가요', '꽃밭에 나비가 있어요', '할머니 댁에 가요',
    '물고기가 헤엄을 쳐요', '형이 자전거를 타요', '눈이 펑펑 와요', '우유를 한 컵 마셔요', '곰이 꿀을 먹어요', '나는 일곱 살이야'];
  SPACING_SENTENCES.forEach(sentence => {
    const words = sentence.split(' ');
    const others = [
      words.join(''),
      [words[0][0], words[0].slice(1), ...words.slice(1)].join(' '),
      [words[0] + words[1], ...words.slice(2)].join(' ')
    ];
    add('korean', 2, '바르게 띄어 쓴 문장은?', sentence, others, { pattern: 'spacing', level: 7, silentOptions: true, hint: '낱말과 낱말 사이를 띄우고, ‘는·가·를’ 같은 말은 앞 낱말에 붙여!' });
  });

  // 수학 측정·규칙 보강(2026-12-13, lat.md/thinking-math-measure-2026-12-13.md): 길이·들이 비교, 빠진 무늬, 블록·자로 재기, 몇 시 몇 분, 시간 뒤.
  // 나이(세미 님 「시계는 6세부터」「cm 재기는 6세부터, 중간부터 재기는 7세」): 5세부터는 쉬움(1)·도전(2) 두 벌, 6세부터는 SIX_UP,
  // 7세부터는 도전(2). 그림은 모두 코드 SVG(js/learning-art.js fig bar·ruler·units·cup, clockm). 답은 .test/thinking-math-measure.test.mjs 가 그림 값에서 다시 계산한다.
  const BAR_COLORS = ['red', 'blue', 'yellow', 'green'];
  // 가장 긴·짧은 막대(5세부터). 쉬움: 왼쪽 맞춤·2칸 이상 차이. 도전: 시작이 다르고 1칸 차이, 끝이 가장 먼(가까운) 막대가 답이 아닌 미끼.
  const barOptions = (bars, turn) => bars.map(([n, s], index) => fig({ k: 'bar', n, s, u: bars.some(([, start]) => start) ? 12 : 10, c: BAR_COLORS[(index + turn) % 4] }));
  [[2, 4, 6, 8], [3, 5, 7, 9], [4, 6, 8, 10], [1, 3, 6, 9], [2, 5, 7, 10], [3, 6, 8, 10]].forEach((lengths, turn) => {
    for (const longest of [true, false]) {
      const bars = barOptions(lengths.map(n => [n, 0]), turn);
      const answerIndex = longest ? lengths.length - 1 : 0;
      add('math', 1, `가장 ${longest ? '긴' : '짧은'} 막대는 ${glue('어느 것일까요?')}`, bars[answerIndex], bars.filter((_, index) => index !== answerIndex), {
        kind: 'length', pattern: 'length-compare', silentOptions: true, hint: '왼쪽 끝이 같으니 오른쪽 끝을 견주어 보자!'
      });
    }
  });
  for (let size = 5; size <= 10; size++) {
    // 가장 긴: 답(size, 0칸에서) · 미끼(size − 1, 2칸에서 — 끝이 가장 멂) · 나머지 둘.
    const longBars = barOptions([[size, 0], [size - 1, 2], [size - 2, 1], [size - 3, 3]], size);
    add('math', 2, `가장 긴 막대는 ${glue('어느 것일까요?')}`, longBars[0], longBars.slice(1), {
      kind: 'length', pattern: 'length-compare', silentOptions: true, hint: '시작하는 곳이 달라! 막대가 차지한 칸을 세어 보자.'
    });
    // 가장 짧은: 답(short, 3칸에서) · 미끼(short + 1, 0칸에서 — 끝이 가장 가까움) · 나머지 둘.
    const short = size - 3;
    const shortBars = barOptions([[short, 3], [short + 1, 0], [short + 2, 1], [short + 3, 2]], size + 1);
    add('math', 2, `가장 짧은 막대는 ${glue('어느 것일까요?')}`, shortBars[0], shortBars.slice(1), {
      kind: 'length', pattern: 'length-compare', silentOptions: true, hint: '시작하는 곳이 달라! 막대가 차지한 칸을 세어 보자.'
    });
  }
  // 물이 가장 많이 든 컵(5세부터). 쉬움: 같은 컵, 물 높이만 다름. 도전: 물 높이가 같고 컵 너비만 다름(높이·너비가 함께 다른 컵은 내지 않는다).
  [[.3, .5, .7, .9], [.2, .4, .6, .8], [.25, .45, .65, .85], [.35, .55, .75, .95]].forEach(levels => {
    for (const w of [36, 44]) {
      const cups = levels.map(f => fig({ k: 'cup', w, f }));
      add('math', 1, `물이 가장 많이 든 컵은 ${glue('어느 것일까요?')}`, cups[3], cups.slice(0, 3), {
        kind: 'capacity', pattern: 'capacity-compare', silentOptions: true, hint: '같은 컵이면 물이 높이 찬 컵에 물이 많아!'
      });
    }
  });
  [.5, .6, .7, .8].forEach(f => {
    for (const widths of [[24, 32, 40, 48], [28, 36, 44, 52]]) {
      const cups = widths.map(w => fig({ k: 'cup', w, f }));
      add('math', 2, `물이 가장 많이 든 컵은 ${glue('어느 것일까요?')}`, cups[3], cups.slice(0, 3), {
        kind: 'capacity', pattern: 'capacity-compare', silentOptions: true, hint: '물 높이가 같으면 넓은 컵에 물이 더 많아!'
      });
    }
  });
  // 빠진 무늬(5세부터): 되풀이되는 모양 줄 가운데 빈칸. 쉬움 AB, 도전 ABC·AAB. 미끼는 모양 규칙(shape-next)처럼 색만·모양만 다른 것.
  const GAP_FORMS = [['AB', [0, 1, 0, '?', 0, 1], 1], ['AB', [0, 1, '?', 1, 0, 1], 0], ['ABC', [0, 1, 2, 0, '?', 2], 1], ['AAB', [0, 0, 1, 0, '?', 1], 0]];
  SHAPE_NAMES.slice(0, 6).forEach((_, shapeIndex) => {
    GAP_FORMS.forEach(([name, order, answerIndex], formIndex) => {
      const shapeAt = offset => SHAPE_NAMES[(shapeIndex + offset) % SHAPE_NAMES.length];
      const colorAt = offset => SHAPE_COLORS[(shapeIndex + formIndex + offset) % SHAPE_COLORS.length];
      const items = [0, 1, 2].map(index => [colorAt(index), shapeAt([0, 3, 5][index])]);
      const used = name === 'ABC' ? 3 : 2;
      const [answerColor, answerShape] = items[answerIndex];
      const [otherColor, otherShape] = items[answerIndex === 0 ? 1 : 0];
      const others = [...items.slice(0, used).filter((_, index) => index !== answerIndex), [otherColor, answerShape], [answerColor, otherShape]]
        .map(item => item.join(' ')).slice(0, 3);
      add('math', name === 'AB' ? 1 : 2, '빈칸에 들어갈 모양은 뭘까요?', items[answerIndex].join(' '), others, {
        kind: 'shape', pattern: 'shape-gap', visual: order.map(index => index === '?' ? '?' : items[index].join(' ')).join(', '),
        hint: '빈칸 앞뒤를 보고 되풀이되는 모양을 찾아보자!'
      });
    });
  });
  // 블록 몇 개만큼(6세부터): 연필 아래 블록 줄, 연필 끝까지 블록을 센다.
  for (const blocks of [10, 9]) {
    for (let length = 3; length <= 8; length++) {
      const wrong = [length - 1, length + 1, length + 2 <= blocks ? length + 2 : length - 2];
      add('math', 2, `연필의 길이는 ${glue('블록 몇 개만큼일까요?')}`, `${length}개`, wrong.map(value => `${value}개`), {
        ...SIX_UP, kind: 'length', pattern: 'length-units', visual: fig({ k: 'units', n: length, u: blocks }), hint: '연필 끝까지 블록을 하나씩 세어 보자!'
      });
    }
  }
  // 자로 재기(cm): 0에서 시작한 막대는 6세부터, 2·3cm 에서 시작한 막대는 7세부터(도전). 미끼는 끝 눈금을 그대로 읽은 값·±1.
  for (let length = 2; length <= 9; length++) {
    add('math', 2, '막대의 길이는 몇 cm일까요?', `${length}cm`, [length + 1, length - 1, length + 2].map(value => `${value}cm`), {
      ...SIX_UP, kind: 'length', pattern: 'length-ruler', visual: fig({ k: 'ruler', s: 0, n: length }), hint: '막대 오른쪽 끝이 가리키는 수를 읽어 보자!'
    });
  }
  for (const start of [2, 3]) {
    for (let length = 2; length <= 7; length++) {
      add('math', 2, '막대의 길이는 몇 cm일까요?', `${length}cm`, [start + length, length + 1, length - 1].map(value => `${value}cm`), {
        kind: 'length', pattern: 'length-ruler', visual: fig({ k: 'ruler', s: start, n: length }), hint: '0이 아닌 곳에서 시작했어! 1cm 칸을 하나씩 세어 보자.'
      });
    }
  }
  // 몇 시 몇 분(7세부터, 5분 단위, 0·30분은 몇 시·30분 패턴에 있다). 미끼: 긴 바늘 숫자를 그대로 분으로(3시 5분), 짧은 바늘 다음 수(4시 25분), ±5분.
  const FIVE_MINUTES = [5, 10, 15, 20, 25, 35, 40, 45, 50, 55];
  const minuteClock = (hour, minute) => `clockm:${hour}:${String(minute).padStart(2, '0')}`;
  const nearMinute = minute => FIVE_MINUTES.includes(minute + 5) ? minute + 5 : minute - 5;
  for (let hour = 1; hour <= 12; hour++) {
    for (const minute of [FIVE_MINUTES[(hour * 3) % 10], FIVE_MINUTES[(hour * 3 + 5) % 10]]) {
      const time = (h, m) => `${h}시 ${m}분`;
      add('math', 2, `시계가 가리키는 시각은 ${glue('몇 시 몇 분일까요?')}`, time(hour, minute), [time(hour, minute / 5), time(hourAfter(hour, 1), minute), time(hour, nearMinute(minute))], {
        kind: 'clock', pattern: 'clock-minutes', visual: minuteClock(hour, minute), hint: '긴 바늘이 1이면 5분, 2면 10분! 5씩 뛰어 세어 보자.'
      });
    }
  }
  // 시계 고르기(7세부터). 미끼: 두 바늘을 바꿔 놓은 시계, 좌우 거울(15분 ↔ 45분), 다음 시. 겹치면 ±5분·앞 시로 채운다. 0·30분 시계는 미끼로도 쓰지 않는다.
  for (let hour = 1; hour <= 12; hour++) {
    for (const minute of [FIVE_MINUTES[(hour * 7 + 2) % 10], FIVE_MINUTES[(hour * 7 + 7) % 10]]) {
      const answer = minuteClock(hour, minute);
      const swappedMinute = (hour * 5) % 60;
      const candidates = [
        FIVE_MINUTES.includes(swappedMinute) ? minuteClock(minute / 5, swappedMinute) : null,
        minuteClock(hour, 60 - minute),
        minuteClock(hourAfter(hour, 1), minute),
        minuteClock(hour, nearMinute(minute)),
        minuteClock(hourAfter(hour, -1), minute)
      ];
      add('math', 2, `${glue(`${hour}시 ${minute}분`)}을 가리키는 시계는 ${glue('어느 것일까요?')}`, answer, distinct(answer, candidates.filter(Boolean)), {
        kind: 'clock', pattern: 'clock-minutes-pick', silentOptions: true, hint: '짧은 바늘은 몇 시를, 긴 바늘은 몇 분을 가리켜!'
      });
    }
  }
  // 시간 뒤: 정각에서 1시간 뒤는 6세부터, 30분 뒤는 7세부터. 시계 그림은 지금 시각(몇 시·30분 시계 그대로).
  // 시작 시각은 문제 글에 쓰지 않고 그림으로만 보인다(2026-12-14): 「3시에서 30분 뒤」는 답 「3시 30분」을 글의 두 말로 이어 붙이게 된다.
  for (let hour = 1; hour <= 12; hour++) {
    const next = hourAfter(hour, 1);
    add('math', 2, `시계에서 1시간 뒤는 ${glue('몇 시일까요?')}`, `${next}시`, [`${hour}시`, `${hourAfter(hour, -1)}시`, `${hour}시 30분`], {
      ...SIX_UP, kind: 'clock', pattern: 'clock-later', visual: clockToken(hour, 0), hint: '1시간이 지나면 짧은 바늘이 다음 수로 가!'
    });
    if (hour % 2) {
      add('math', 2, `시계에서 30분 뒤는 ${glue('몇 시 몇 분일까요?')}`, `${hour}시 30분`, [`${next}시`, `${next}시 30분`, `${hour}시`], {
        kind: 'clock', pattern: 'clock-later', visual: clockToken(hour, 0), hint: '30분이 지나면 긴 바늘이 반 바퀴 돌아 6을 가리켜!'
      });
    } else {
      add('math', 2, `시계에서 30분 뒤는 ${glue('몇 시일까요?')}`, `${next}시`, [`${hour}시`, `${next}시 30분`, `${hourAfter(hour, 2)}시`], {
        kind: 'clock', pattern: 'clock-later', visual: clockToken(hour, 30), hint: '30분이 지나면 긴 바늘이 반 바퀴 돌아 12를 가리켜!'
      });
    }
  }

  function shuffle(items, random = Math.random) {
    const shuffled = items.slice();
    for (let index = shuffled.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
    }
    return shuffled;
  }

  // ── 같은 글자 만들기(한글 syllable-build, lat.md/syllable-build-2026-12-13.md). 그림 낱말의 모든 글자를 첫 글자부터 차례로 자음판·모음판으로
  // 눌러 똑같이 만든다(2026-12-19 세미 님 「아예 다 글자 쓰게 하면 안되나?」, 그 전에는 낱말에서 글자 하나만 만들었다). 맞히기가 아니라 만들기라서
  // 만들 낱말을 보여 준다(문제 글 답 가리기 규칙의 예외). 보기가 없고(따라 쓰기처럼) 마지막 글자까지 만들면 바로 공격한다.
  // 낱말 조건: 모든 글자가 기본 자음 14·기본 모음 10(쌍자음·겹모음·겹받침 없음)이고, 다른 자음이 6개·모음이 4개를 넘지 않아 판 하나로 끝까지 만들 수 있고,
  // 학습 그림(LEARN_PICTURES)이 있다. 판: 자음 6개·모음 4개(정답 자모 + 모양이 닮은 자모, 가나다 차례), 한 문제 안에서 바뀌지 않는다.
  // 검사: .test/syllable-build.test.mjs.
  const BUILD_CONSONANTS = consonantLetters;
  const BUILD_VOWELS = vowelLetters;
  const BUILD_CONSONANT_KEYS = 6, BUILD_VOWEL_KEYS = 4;
  const CONSONANT_LOOKALIKES = { 'ㄱ': 'ㅋㄴㄷ', 'ㄴ': 'ㄷㄹㄱ', 'ㄷ': 'ㅌㄹㄴ', 'ㄹ': 'ㄷㄴㅌ', 'ㅁ': 'ㅂㅇㅍ', 'ㅂ': 'ㅁㅍㄷ', 'ㅅ': 'ㅈㅊㅇ',
    'ㅇ': 'ㅎㅁㅅ', 'ㅈ': 'ㅅㅊㄷ', 'ㅊ': 'ㅈㅅㅎ', 'ㅋ': 'ㄱㅌㄹ', 'ㅌ': 'ㄷㄹㅋ', 'ㅍ': 'ㅂㅁㅌ', 'ㅎ': 'ㅇㅊㅅ' };
  const VOWEL_LOOKALIKES = { 'ㅏ': 'ㅓㅑㅣ', 'ㅑ': 'ㅕㅏㅓ', 'ㅓ': 'ㅏㅕㅗ', 'ㅕ': 'ㅑㅓㅛ', 'ㅗ': 'ㅜㅛㅡ', 'ㅛ': 'ㅠㅗㅕ', 'ㅜ': 'ㅗㅠㅡ', 'ㅠ': 'ㅛㅜㅑ', 'ㅡ': 'ㅜㅣㅗ', 'ㅣ': 'ㅡㅏㅓ' };
  // 정답 자모를 먼저 넣고, 닮은 자모(모자라면 닮은 자모의 닮은 자모)로 size 개를 채운 뒤 가나다 차례로 놓는다(위치로 답을 알 수 없게).
  function buildKeys(wanted, lookalikes, order, size) {
    const keys = [...new Set(wanted)];
    for (let index = 0; keys.length < size && index < keys.length; index++) {
      for (const near of lookalikes[keys[index]]) if (keys.length < size && !keys.includes(near)) keys.push(near);
    }
    return keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
  // levels: 그 낱말을 내는 한글 단계(나이 표 1·3·4·7 = 5·6·7·8세). 옛 기록의 2·5·6 단계에는 내지 않는다(fits).
  // 낱말을 더할 때는 id 가 바뀌지 않게 이 표의 맨 끝에 새 줄로 붙인다.
  const BUILD_WORDS = [
    // 받침 없는 한 글자: 5세. 두 글자 이상: 5·6세.
    { levels: [1], words: ['코', '소', '자', '이', '비'] },
    { levels: [1, 3], words: ['가지', '나비', '나무', '바나나', '사자', '모자', '오리', '오이', '기차', '우유', '포도', '피자', '토마토', '고구마', '바다', '비누',
      '버스', '치즈', '포크', '보라', '오토바이'] },
    // 받침 글자가 든 한 글자: 7세. 두 글자 이상: 7·8세.
    { levels: [4], words: ['곰', '공', '귤', '손', '발', '별', '컵', '눈', '물', '불', '돌', '밤', '솜', '풀', '말', '벌', '빗', '양', '입'] },
    { levels: [4, 7], words: ['수박', '연필', '당근', '우산', '풍선', '장갑', '양말', '감자', '사슴', '달걀', '학교', '안경', '인형', '창문', '신발', '목도리', '수건',
      '숟가락', '접시', '옷장', '동전', '청소기', '칫솔', '박수', '호랑이', '거북이', '기린', '가방', '강아지', '고양이', '병아리', '송아지', '물고기', '얼룩말',
      '지렁이', '잠자리', '구름', '하늘', '바람', '얼음', '고드름', '눈사람', '낙엽', '장미', '튤립', '벌집', '복숭아', '양파', '자동차', '자전거', '로봇', '선풍기',
      '돋보기', '상자', '식탁', '이불', '전등', '난로', '밥솥', '국자', '젓가락', '어항', '비옷', '잠옷', '반바지', '수영복', '슬리퍼', '발자국', '친구',
      '검정', '노랑', '초록', '파랑'] }
  ];
  // 틀렸을 때 힌트: 지금 만들 글자의 칸 수(받침 없음 2·있음 3)로 고른다.
  const BUILD_HINTS = { 2: '첫소리 자음, 모음 차례로 눌러 보자!', 3: '첫소리 자음, 모음, 받침 차례로 눌러 보자!' };
  // 글자 하나만 만들던 옛 문제 109개(korean-1131 ~ korean-1239)의 번호는 다시 쓰지 않는다. 기기에 남은 옛 번호(최근 문제·다시 풀 문제)가 다른 낱말을
  // 가리키지 않고, 없는 문제로 지나간다.
  counts.korean += 109;
  for (const { levels, words } of BUILD_WORDS) {
    for (const word of words) {
      const letters = [...word].map(letter => [choseongOf(letter), jungseongOf(letter), jongseongOf(letter)].filter(Boolean));
      const keys = {
        consonants: buildKeys(letters.flatMap(([first, , final]) => final ? [first, final] : [first]), CONSONANT_LOOKALIKES, BUILD_CONSONANTS, BUILD_CONSONANT_KEYS),
        vowels: buildKeys(letters.map(([, vowel]) => vowel), VOWEL_LOOKALIKES, BUILD_VOWELS, BUILD_VOWEL_KEYS)
      };
      const hints = letters.map(parts => BUILD_HINTS[parts.length]);
      add('korean', levels[0] < 4 ? 1 : 2, `‘${word}’${objectJosa(word)} 똑같이 만들어 볼까요?`, word, [], {
        pattern: 'syllable-build', level: levels[0], visual: `learn:${word}`, build: { letters, keys, levels, hints }, silentOptions: true, hint: hints[0]
      });
    }
  }

  // ── 수학 단계(1.19.0, lat.md/math-steps-2026-12-21.md)에 더한 문제. 기존 문제 id 가 바뀌지 않도록 모두 여기(맨 끝)에 덧붙인다. ──

  // 모으기: 두 무더기를 나란히 보고 모두 몇인지 고른다(2~10의 모든 조합). 그림은 크기 비교처럼 사이에 기호가 없다.
  for (let total = 2; total <= 10; total++) {
    for (let left = 1; left < total; left++) {
      const right = total - left;
      const distractors = rankedDistractors(total, Math.max(left, right), rankTurn++ % 4).filter(value => value >= 1 && value <= 10);
      for (let value = 1; distractors.length < 3; value++) if (value !== total && !distractors.includes(value)) distractors.push(value);
      add('math', 1, `${numberWithJosa(left, '과', '와')} ${numberWithJosa(right, '을', '를')} 모으면 몇일까요?`, total, distractors, {
        kind: 'split', pattern: 'join', level: mathLevel(total), counting: { left, right, minus: false, versus: true }, hint: '양쪽을 이어서 세어 보자!'
      });
    }
  }
  // 두 수의 짝 보기 「3과 4」. 오답은 한쪽만 하나 다른 짝이라 모으면 total 이 되지 않는다.
  const pairText = (left, right) => `${numberWithJosa(left, '과', '와')} ${right}`;
  function wrongPairs(total, left, turn) {
    const right = total - left;
    const near = [[left, right + 1], [left - 1, right], [left + 1, right], [left, right - 1], [left + 1, right + 1], [left + 2, right], [left - 2, right]];
    const usable = near.filter(([first, second]) => first >= 1 && second >= 1 && first <= 9 && second <= 9);
    return [0, 1, 2].map(index => pairText(...usable[(turn + index) % usable.length]));
  }
  // 가르기 고르기: 그림 한 무더기를 어떻게 나눌지 짝을 고른다(3~9). 문제 글은 작은 가로 폰에서 그림이 잘리지 않게 한 줄로 짧게.
  for (let total = 3; total <= 9; total++) {
    for (let left = 1; left < total; left++) {
      add('math', 1, `${numberWithJosa(total, '을', '를')} 어떻게 나눌까요?`, pairText(left, total - left), wrongPairs(total, left, total + left), {
        kind: 'split', pattern: 'split-pick', level: mathLevel(total), ...ballPicture(total), hint: '그림을 두 무더기로 나눠 보자!'
      });
    }
  }
  // 10 짝: 모으면 10이 되는 짝을 고른다.
  for (let left = 1; left <= 9; left++) {
    add('math', 1, '10이 되는 짝은 뭘까요?', pairText(left, 10 - left), wrongPairs(10, left, left), {
      kind: 'make', pattern: 'ten-pair', level: 10, ...ballPicture(10), hint: '두 수를 이어서 세어 보자!'
    });
  }
  // 빈칸 셈(받아올림·받아내림 없음): 21~30 과 31~50. 받아올림이 있는 21~99 는 위에 있고 8세(100까지)에서만 낸다.
  for (let total = 21; total <= 50; total++) {
    for (let part = 1; part <= total % 10; part++) {
      // 수가 많아 21~30 은 둘 중 하나, 31~50 은 셋 중 하나만 둔다.
      if ((total + part) % (total <= 30 ? 2 : 3)) continue;
      const have = total - part;
      const level = mathLevel(total);
      add('math', 2, `${have} + □ = ${total}`, part, rankedDistractors(part, part + 10, rankTurn++ % 4), {
        level, kind: 'add', pattern: 'add-blank', hint: `${have}에서 ${total}까지 몇을 더 세야 할까?`
      });
      add('math', 2, `${total} − □ = ${have}`, part, rankedDistractors(part, have, rankTurn++ % 4), {
        level, kind: 'subtract', pattern: 'subtract-blank', hint: `${total}에서 몇을 덜어 내야 ${numberWithJosa(have, '이', '가')} 될지 거꾸로 세어 보자!`
      });
      add('math', 2, `□ + ${part} = ${total}`, have, rankedDistractors(have, total, rankTurn++ % 4), {
        level, kind: 'add', pattern: 'blank-add', hint: `${total}에서 ${part}만큼 거꾸로 세어 보자!`
      });
      add('math', 2, `□ − ${part} = ${have}`, total, rankedDistractors(total, have - part, rankTurn++ % 4), {
        level, kind: 'subtract', pattern: 'blank-subtract', hint: `${have}에 ${part}만큼 더 세어 보자!`
      });
    }
  }

  // 수학 문제가 처음 나오는 단계(question.step, 이름·나이는 js/core.js MATH_STEPS): 1 10까지 · 2 가르기·모으기 · 3 10 만들기 · 4 20까지 ·
  // 5 30까지 · 6 50까지 · 7 100까지. 수 범위가 없는 문제(도형·크기·시계 등)는 단계가 없고 전처럼 나이(난이도)로 낸다.
  function mathStepOf(question) {
    if (question.level === undefined) return undefined;
    // 초2 내용(두 자리끼리 받아올림·세로셈·곱셈)과 세 수 계산은 8세.
    if (question.difficulty === 3) return 7;
    const isSum = SUM_KINDS.includes(question.kind);
    // 앞이 빈칸인 식(□ + 7 = 15)은 처음 수를 거꾸로 찾아야 해서 7세부터(2026-12-21 세미 님, lat.md/blank-slots-2026-12-21.md).
    const blankFirst = ['blank-add', 'blank-subtract'].includes(question.pattern);
    if (question.level <= 10) {
      if (question.kind === 'split' || question.pattern === 'even-up') return 2;
      return isSum || question.kind === 'make' ? 3 : 1;
    }
    // 11~20 의 빼기 빈칸(15 − □ = 8)은 더하기 빈칸이 익숙해진 다음 단계(30까지)에서. 10까지의 빼기 빈칸은 5세에 그대로 둔다.
    if (question.level === 20) return blankFirst ? 6 : question.pattern === 'subtract-blank' ? 5 : 4;
    // 짝수·홀수는 교육과정이 20까지로 한정한다. 21 넘는 것은 전처럼 8세에서만.
    if (question.level === 100 || question.kind === 'parity') return 7;
    const numbers = [...question.prompt.replace('□', question.answer).matchAll(/\d+/g)].map(match => Number(match[0]));
    if (isSum) {
      // 21~50 의 받아올림·받아내림(18 + 5)은 8세에서만.
      const [first, second] = numbers;
      if (question.kind === 'add' ? first % 10 + second % 10 >= 10 : first % 10 < second % 10) return 7;
    }
    const { counting } = question;
    if (counting) numbers.push(counting.left, counting.right, counting.split ? counting.left + counting.right : 0);
    if (['largest', 'smallest'].includes(question.pattern)) numbers.push(...question.options.map(Number));
    if (/^\d+$/.test(question.answer)) numbers.push(Number(question.answer));
    return Math.max(...numbers) <= 30 && !blankFirst ? 5 : 6;
  }
  for (const question of questions) {
    if (question.area !== 'math') continue;
    question.step = mathStepOf(question);
    Object.assign(question, blankStory(question));
  }

  const AREAS = ['math', 'korean', 'english', 'creative'];
  // 단계가 정해진 영역은 그 단계 문제만, 아니면 쉬움·도전으로 고른다. 수 범위 10은 5까지, 100은 50까지의 셈도 포함한다.
  // difficulty 는 모든 과목 같은 수 하나, 또는 과목별 { math, korean, english, creative }(1.9.0 과목별 나이, GameRules.learning).
  // 한글 나이별 단계 섞기(1.10.0 세미 님): 나이 표(core.js AGE_LEVELS)의 한글 단계는 1·3·4·7 이라 모음(2)·통글자(5)·낱말(6) 문제가 어느 나이에도
  // 나오지 않았다. 나이 표는 그대로 두고(저장값·나이 칩 판정 유지) 5세 자음+모음, 7세 받침+통글자, 8세 낱말+문장으로 섞는다. 옛 기록의 2·5·6 단계는 그 단계만.
  const KOREAN_LEVEL_MIX = { 1: [1, 2], 4: [4, 5], 7: [6, 7] };
  function fits(question, difficulties, levels) {
    const difficulty = typeof difficulties === 'object' && difficulties ? difficulties[question.area] : difficulties;
    const level = levels[question.area];
    // 6세부터 나오는 수 범위 없는 수학 문제(minLevel: 20 — 시계 몇 시·30분, 1시간 뒤, 블록·자 0부터 재기, 2026-12-13 세미 님):
    // 수 범위가 그 이상이면 난이도와 상관없이 낸다. 도전(2) 이상이면 전처럼 내서 나이 없는 옛 기록(10까지·도전)도 보던 문제를 잃지 않는다.
    if (question.area === 'math' && question.minLevel) return (level || 0) >= question.minLevel || difficulty >= 2;
    if (level && question.level !== undefined) {
      if (question.area !== 'math') {
        // 영어 초1~2 내용(난이도 3)은 도전+일 때만. 단어 단계 + 도전+(8세)는 문장 단계(4)도 섞는다(1.8.0 세미 님: 7세와 8세 영어가 같았다).
        if (question.difficulty === 3 && difficulty !== 3) return false;
        // 같은 글자 만들기는 낱말마다 낼 단계를 적어 둔다(5세와 6세, 7세와 8세가 낱말을 같이 쓴다).
        if (question.build) return question.build.levels.includes(level);
        if (question.area === 'korean') return (KOREAN_LEVEL_MIX[level] || [level]).includes(question.level);
        return question.level === level || (question.area === 'english' && level === 3 && difficulty === 3 && question.level === 4);
      }
      // 수학 초2 내용(난이도 3)은 도전+일 때만. 100까지는 21~50(50 단계)도 섞는다(2026-12-01 세미 님: 8세가 21~50 수를 못 봤다).
      if (question.difficulty === 3 && difficulty !== 3) return false;
      // 도전+ 수학 문제는 그 수 범위 이상에서 낸다: 20까지의 세 수 계산(초1 2학기)도 8세(100까지)에 나온다.
      if (question.difficulty === 3) return level >= question.level;
      return question.level === level || (level === 10 && question.level === 5) || (level === 100 && question.level === 50);
    }
    // 도전+(3)는 창의력 문제만 따로 있고, 다른 영역은 도전(2) 문제를 낸다.
    const wanted = difficulty === 3 && question.area !== 'creative' ? 2 : difficulty;
    return !wanted || question.difficulty === wanted;
  }
  // 절반을 고르는 바탕 유형: 수학은 셈(덧셈·뺄셈·곱셈), 창의력은 유형 없는 기존 문제(수수께끼·분류 등). 나머지 절반은 다른 유형에서 고르게.
  const CALCULATION_KINDS = ['add', 'subtract', 'multiply'];
  const isBaseKind = kind => kind === undefined || CALCULATION_KINDS.includes(kind);
  // 패턴(문제 틀, question.pattern) 기록 값. 영역마다 이름이 겹칠 수 있어(따라 쓰기 등) 영역을 붙인다.
  const patternKey = question => `${question.area}:${question.pattern}`;
  // 반복 막기(2026-12-01 세미 님 「문제 단위가 아니라 패턴 단위로」, lat.md/math-patterns-1.7.0-2026-12-01.md):
  // recentPatterns 는 최근에 낸 패턴(오래된 것부터, patternKey). 과목마다 나올 수 있는 패턴을 한 바퀴씩 쓰고
  // 새 바퀴에서는 직전 패턴을 피한다. 셈과 그 밖의 묶음 안에서는 안 낸 패턴, 가장 오래전에 낸 패턴 순으로 고른다.
  // exclude 는 최근에 낸 문제 id(오래된 것부터)로, 고른 패턴 안에서 최근에 낸 숫자·낱말 조합을 피한다(다 봤으면 가장 오래전 것).
  // review 는 다시 풀 문제 id(처음 고른 답이 틀렸던 문제, 오래된 것부터, game.js 가 기기에 계정별로 둔다, GameRules.updateReview).
  // 한 판에 하나만, 지금 과목·단계에 맞고 최근 REVIEW_GAP 문제(약 다섯 판) 안에 내지 않은 것 중 가장 오래된 것을 먼저 낸다(review: true).
  const REVIEW_GAP = 10;
  // 듣기 문제(listen 이 있는 문제, 한글 6패턴·영어 8패턴)는 소리를 들어야 푸는 문제라 들려줄 수 없으면(canListen 이 거짓 —
  // game.js canListen: 게임 설정의 소리가 꺼졌거나 그 말을 읽을 음성이 없는 브라우저) 내지 않고 같은 나이의 남은 패턴을 낸다
  // (2026-12-13 세미 님, lat.md/answer-hidden-2026-12-13.md). 다시 풀 문제도 같이 빠진다.
  const heardOnly = question => Boolean(question.listen);
  // 영어 6세(영어 단계 2)는 소리가 꺼지면 듣기 두 패턴이 빠져 `more`·`cvc-vowel` 둘만 남는다. 그때만 5세 알파벳 문제(단계 1, 따라 쓰기 빼고 —
  // 모두 글자를 보고 푸는 문제)를 같이 낸다(2026-12-13 세미 님 「5세 알파벳 문제도 섞기」). 다른 나이·과목에는 빌려 오지 않는다.
  // 빌린 문제는 borrowed 를 붙여 내고, game.js 는 과목별 자동 조절 기록에 넣지 않는다(5세 문제로 6세 성적이 바뀌지 않게).
  const ENGLISH_HEARD = questions.find(question => question.area === 'english' && heardOnly(question));
  const borrowsAlphabet = (levels, canListen) => levels.english === 2 && !canListen(ENGLISH_HEARD);
  const borrowedAlphabet = question => question.area === 'english' && question.level === 1 && !question.trace && !heardOnly(question);
  // 수학 단계(1.19.0): mathStep(1~7)을 주면 수 범위가 있는 수학 문제는 levels.math 대신 단계로 고른다 — 지금 단계와 앞 두 단계.
  // 7단계(100까지)는 50까지·30까지를 함께 내 전과 같은 문제가 나온다. mathStep 이 없으면(나이 표 사이 값인 옛 기록) 전처럼 levels 로.
  const EARLIER_STEPS = 2;
  // 한 틀에 지금 단계 숫자와 앞 단계 숫자가 다 있으면 넷 중 셋은 지금 단계.
  const NOW_SHARE = .75;
  // 3단계까지는 절반을 「그 단계에서 새로 나온 틀」에서, 4단계(20까지)부터는 전처럼 셈에서 고른다.
  const CALCULATION_STEP = 4;
  // 창의력 낱말 문제는 틀이 달라도 같은 것을 묻는 짝이 있다(「매애 우는 동물」·「털이 복슬복슬한 동물」→ 양, 2026-12-25 「중복 문제가 꽤 나오네」).
  // 최근 ANSWER_GAP 문제에 나온 정답은 고른 틀 안에서 피한다. 틀의 문제가 모두 걸리면 평소대로 고른다.
  const SAME_ANSWER_PATTERNS = new Set(['riddle', 'more', 'harder', 'newer']);
  const ANSWER_GAP = 100;
  const answerKey = question => question && question.area === 'creative' && SAME_ANSWER_PATTERNS.has(question.pattern) ? question.answer : null;
  let answersById = null;

  function pick({ area, difficulty, levels = {}, mathStep = null, count = 2, exclude = [], recentPatterns = [], review = [], random = Math.random, allowTrace = true, canListen = () => true } = {}) {
    const seenAt = new Map(exclude.map((id, index) => [id, index]));
    const oldest = list => list.reduce((best, question) => (seenAt.get(question.id) ?? -1) < (seenAt.get(best.id) ?? -1) ? question : best);
    const patternSeenAt = new Map(recentPatterns.map((key, index) => [key, index]));
    const wanted = Math.max(0, Math.floor(count));
    const areaNames = !area || area === 'mixed' ? shuffle(AREAS, random) : [area];
    const borrowing = borrowsAlphabet(levels, canListen);
    // 그림이 아직 없는 유형(ART_READY 가 꺼진 것)은 내지 않는다. allowTrace 가 거짓(오늘의 연습)이면 따라 쓰기·같은 글자 만들기(배틀에만 있는 판)를 뺀다.
    const pools = areaNames.map(name => questions.filter(question => question.area === name && (allowTrace || (!question.trace && !question.build)) &&
      (!heardOnly(question) || canListen(question)) && (!question.art || ART_READY[question.art]) &&
      (mathStep && question.step ? question.step <= mathStep && question.step >= mathStep - EARLIER_STEPS
        : fits(question, difficulty, levels) || (borrowing && borrowedAlphabet(question)))));
    const isNow = question => Boolean(mathStep) && question.step === mathStep;
    const picked = [];
    const usedPatterns = new Set();
    let lastPattern = recentPatterns.at(-1);
    answersById ||= new Map(questions.filter(answerKey).map(question => [question.id, question.answer]));
    const answered = new Set(exclude.slice(-ANSWER_GAP).map(id => answersById.get(id)).filter(Boolean));
    const remember = question => {
      picked.push(question);
      if (answerKey(question)) answered.add(answerKey(question));
      lastPattern = patternKey(question);
      usedPatterns.add(lastPattern);
      patternSeenAt.set(lastPattern, recentPatterns.length + picked.length - 1);
    };
    const tooSoon = new Set(exclude.slice(-REVIEW_GAP));
    const due = wanted ? review.map(id => pools.flat().find(question => question.id === id)).find(question => question && !tooSoon.has(question.id)) : null;
    if (due) remember(due);
    const choose = list => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
    // 영역마다 문항 수가 크게 달라도 골고루 나오도록 영역을 돌아가며 한 문제씩 고른다.
    for (let slot = 0; picked.length < wanted && slot < wanted * pools.length; slot++) {
      const pool = pools[slot % pools.length].filter(question => !picked.includes(question));
      if (!pool.length) continue;
      const firstOf = new Map();
      for (const question of pool) if (!firstOf.has(patternKey(question))) firstOf.set(patternKey(question), question);
      const patterns = [...firstOf.keys()];
      let unused = patterns.filter(key => !usedPatterns.has(key));
      if (!unused.length) {
        for (const key of patterns) usedPatterns.delete(key);
        unused = patterns;
      }
      const different = unused.filter(key => key !== lastPattern);
      if (different.length) unused = different;
      // 수학은 절반을 셈, 나머지 절반을 다른 패턴에서 고른다(2026-11-13 사용자: 계산 문제가 잘 안 나온다).
      // 창의력도 절반은 기존 문제, 절반은 사고력 여섯 유형. 한글·영어는 모두 바탕이라 묶음 하나.
      const newPatterns = mathStep && mathStep < CALCULATION_STEP ? new Set(pool.filter(isNow).map(patternKey)) : new Set();
      const isBase = key => newPatterns.size ? newPatterns.has(key) : isBaseKind(firstOf.get(key).kind);
      const bases = unused.filter(isBase);
      const others = unused.filter(key => !isBase(key));
      const candidates = bases.length && others.length ? (random() < .5 ? bases : others) : unused;
      // 한 바퀴: 안 낸 패턴이 먼저, 다 냈으면 가장 오래전에 낸 패턴.
      const neverShown = candidates.filter(key => !patternSeenAt.has(key));
      const patternKeyPicked = neverShown.length
        ? choose(neverShown)
        : candidates.reduce((best, key) => patternSeenAt.get(key) < patternSeenAt.get(best) ? key : best);
      const wholePattern = pool.filter(question => patternKey(question) === patternKeyPicked);
      const now = wholePattern.filter(isNow);
      const samePattern = !now.length || now.length === wholePattern.length ? wholePattern
        : random() < NOW_SHARE ? now : wholePattern.filter(question => question.step && !isNow(question));
      const fresh = samePattern.filter(question => !seenAt.has(question.id));
      const unasked = fresh.filter(question => !answered.has(answerKey(question)));
      const other = samePattern.filter(question => !answered.has(answerKey(question)));
      remember(unasked.length ? choose(unasked) : other.length ? oldest(other) : fresh.length ? choose(fresh) : oldest(samePattern));
    }
    return picked.map(question => ({ ...question, ...(question === due ? { review: true } : {}),
      ...(borrowing && borrowedAlphabet(question) ? { borrowed: true } : {}), options: shuffle(question.options, random) }));
  }

  // 시작 진단(1.11.0, GameRules.placementNext): plan 나이에서 새로 나오는 문제 하나. below 는 한 칸 아래 나이의 출제 값(없으면 null)이고
  // 그 범위에서도 나오는 문제는 뺀다. 따라 쓰기는 처음 고른 답이 없어 뺀다. 같은 글자 만들기도 자모판이 배틀에만 있어 뺀다. used(이 진단에서 낸 패턴, patternKey)는 피하고, 다 썼으면 다시 쓴다.
  // 수학은 단계로 맞춘다(1.19.0): mathStep 을 주면 그 단계에서 새로 나오는 문제만 낸다.
  function placement({ area, plan, below = null, mathStep = null, used = [], random = Math.random, canListen = () => true } = {}) {
    const fitsPlan = (question, learning) => fits(question, learning.difficulty, learning.levels);
    const pool = questions.filter(question => question.area === area && !question.trace && !question.build && (!heardOnly(question) || canListen(question)) && (!question.art || ART_READY[question.art]) &&
      (mathStep ? question.step === mathStep : fitsPlan(question, plan) && !(below && fitsPlan(question, below))));
    const fresh = pool.filter(question => !used.includes(patternKey(question)));
    const list = fresh.length ? fresh : pool;
    if (!list.length) return null;
    const patterns = [...new Set(list.map(patternKey))];
    const chosenPattern = patterns[Math.min(patterns.length - 1, Math.floor(random() * patterns.length))];
    const same = list.filter(question => patternKey(question) === chosenPattern);
    const question = same[Math.min(same.length - 1, Math.floor(random() * same.length))];
    return { ...question, options: shuffle(question.options, random) };
  }

  window.QUESTIONS = questions;
  window.QuestionBank = Object.freeze({ pick, placement, shuffle, patternKey, hidden: HIDDEN, artReady: ART_READY, areas: AREAS, levels: Object.freeze({ math: MATH_LEVELS, korean: KOREAN_LEVELS, english: ENGLISH_LEVELS }) });
})();
