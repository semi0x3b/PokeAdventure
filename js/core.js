/* 순수 게임 규칙. 화면과 저장소에 의존하지 않는다. */
(function (root) {
  'use strict';
  const REGIONS = {
    forest: { name: '초록 숲', subtitle: '풀잎 사이로 살랑살랑', types: ['grass', 'bug', 'poison', 'flying', 'fairy'], color: '#a9d77a' },
    city: { name: '반짝 도시', subtitle: '새로운 친구가 기다려요', types: ['normal', 'electric', 'fighting', 'psychic', 'steel', 'ghost'], color: '#a9c5e8' },
    desert: { name: '모래 사막', subtitle: '따뜻한 모래 위를 사뿐', types: ['fire', 'ground', 'rock', 'dragon', 'dark'], color: '#ecd08a' },
    sea: { name: '파랑 바다', subtitle: '시원한 파도를 따라서', types: ['water', 'ice'], color: '#8ed2e5' }
  };
  function generation(all, caught, legendary) {
    const found = new Set(caught);
    const max = Math.max(...all.map(p => p.gen));
    for (let gen = 1; gen <= max; gen++) {
      if (all.some(p => p.gen === gen && (p.tier === 'legend') === legendary && !found.has(p.id))) return gen;
    }
    return max;
  }
  // 등급(2026-11-13 사용자): 일반(처음 모습)·고급(진화해서 나오는 모습, 자료의 evolved)·희귀·전설.
  // 나오는 비율은 일반 60 · 고급 35 · 희귀 4.95 · 전설 0.01. 한 등급을 다 모으면 그 등급은 빼고 남은 등급끼리 비율을 다시 나눈다.
  const GRADE_WEIGHTS = Object.freeze({ basic: 60, advanced: 35, rare: 4.95, legend: 0.01 });
  const GRADE_LABELS = Object.freeze({ basic: '일반', advanced: '고급', rare: '희귀', legend: '전설' });
  function grade(pokemon) {
    if (pokemon.tier === 'legend') return 'legend';
    if (pokemon.tier === 'rare') return 'rare';
    return pokemon.evolved ? 'advanced' : 'basic';
  }
  // 포켓몬 그림 크기 배율(0.5~1). 화면마다 「가장 큰 포켓몬」 크기를 정해 두고 여기에 곱한다(배틀·필드 동행·내 마당 공용).
  // 키(pokemon-details heightMeters)를 로그 눈금으로 줄여 쓴다: 키가 두 배면 0.13 커지고, 3.5m 이상(롱스톤 등)은 1에서 멈추고,
  // 아주 작은 포켓몬(디그다 0.2m)도 알아보게 0.5 아래로는 줄이지 않는다. 피카츄 0.6·이상해씨 0.7·1m 0.77·잠만보 0.9.
  // 실제 비율 그대로면 디그다가 롱스톤의 1/44 이라 보이지 않는다. 키를 모르면 1m 로 본다.
  const BODY_SIZE_MIN = 0.5;
  // 서로 다른 포켓몬을 50마리 잡으면 같이 다닐 친구 한 칸이 더 열린다. 첫 동행은 계속 배틀 대표다.
  function companionCapacity(caught = []) { return new Set(caught).size >= 50 ? 3 : 2; }
  function bodySize(id) {
    const meters = Number(root.POKEMON_DETAILS?.[id]?.heightMeters) || 1;
    return Math.min(1, Math.max(BODY_SIZE_MIN, 0.77 + 0.42 * Math.log10(meters)));
  }
  // 출석 선물은 길에서 만나는 것보다 특별하게(전설이 금방 바닥나지 않을 만큼만): 일반 40 · 고급 40 · 희귀 15 · 전설 5.
  const GIFT_GRADE_WEIGHTS = Object.freeze({ basic: 40, advanced: 40, rare: 15, legend: 5 });
  function gradePools(candidates, weights) {
    const groups = {};
    for (const pokemon of candidates) (groups[grade(pokemon)] ||= []).push(pokemon);
    const grades = Object.keys(weights).filter(name => groups[name]);
    return { groups, grades, total: grades.reduce((sum, name) => sum + weights[name], 0) };
  }
  function pickFromGrades({ groups, grades, total }, random, weights) {
    if (!grades.length) return null;
    let roll = random() * total;
    let chosen = grades[grades.length - 1];
    for (const name of grades) {
      roll -= weights[name];
      if (roll < 0) { chosen = name; break; }
    }
    const list = groups[chosen];
    return list[Math.floor(random() * list.length)];
  }
  function pickByGrade(candidates, random = Math.random, weights = GRADE_WEIGHTS) {
    return pickFromGrades(gradePools(candidates, weights), random, weights);
  }
  // 아직 못 잡았고 세대가 열린 포켓몬(일반·고급·희귀는 일반 세대, 전설은 전설 세대). region 이 있으면 그 지역 타입만.
  function unlocked(all, caught, region = null) {
    const found = new Set(caught);
    const normalGen = generation(all, caught, false);
    const legendGen = generation(all, caught, true);
    return all.filter(p => !found.has(p.id) && (p.tier === 'legend' ? p.gen <= legendGen : p.gen <= normalGen) &&
      (!region || p.types.some(type => REGIONS[region].types.includes(type))));
  }
  function pool(all, caught, region, gold) {
    const open = unlocked(all, caught, region);
    // 금색 볼은 특별한 포켓몬(희귀·전설)만. 빨간 볼은 모든 등급을 등급 비율로.
    return gold ? open.filter(p => p.tier === 'legend' || p.tier === 'rare') : open;
  }
  // 인기 포켓몬 먼저(2026-11-13 사용자 요청 「파이리 이상해씨 꼬부기 이브이는 초반에 나오게」, 2026-11-14 「기존 유저들에게도 같은 경험」):
  // 인기 포켓몬 중 못 잡은 것이 하나라도 있으면(잡은 수와 상관없이) 빨간 볼 만남은 EARLY_FAVORITES_CHANCE 확률로 그중 하나(지역 타입과 상관없이).
  // 피카츄(25)도 넣는다: 새 계정은 튜토리얼에서 받지만 그 전부터 놀던 계정에는 없을 수 있다. 다 잡으면 원래 규칙(등급 비율)만.
  const EARLY_FAVORITES = Object.freeze([1, 4, 7, 25, 133]);
  const EARLY_FAVORITES_CHANCE = 0.6;
  // types(배 위 물 타입 등)가 있으면 그 타입인 인기 포켓몬만.
  function earlyFavorites(all, caught, types) {
    const found = new Set(caught);
    return all.filter(p => EARLY_FAVORITES.includes(p.id) && !found.has(p.id) && (!types || p.types.some(type => types.includes(type))));
  }
  const TARGET_ENCOUNTER_CHANCE = 0.3;
  function boostTarget(selected, target, baseChance, random) {
    if (baseChance >= TARGET_ENCOUNTER_CHANCE) return selected;
    // 목표가 빗나간 만남에서만 보정하면 다른 후보들끼리의 출현 비율은 유지된다.
    const chanceOnMiss = (TARGET_ENCOUNTER_CHANCE - baseChance) / (1 - baseChance);
    return random() < chanceOnMiss ? target : selected;
  }
  function chooseRegular(all, caught, available, random, types, target) {
    const favorites = earlyFavorites(all, caught, types);
    const favoriteChance = favorites.length ? EARLY_FAVORITES_CHANCE : 0;
    const favorite = favoriteChance && random() < favoriteChance ? favorites[Math.floor(random() * favorites.length)] : null;
    if (favorite && (!target || favorite === target)) return favorite;

    const grades = gradePools(available, GRADE_WEIGHTS);
    const selected = favorite || pickFromGrades(grades, random, GRADE_WEIGHTS);
    if (!target || selected === target) return selected;

    const targetGrade = grade(target);
    const chanceByGrade = GRADE_WEIGHTS[targetGrade] / grades.total / grades.groups[targetGrade].length;
    const chanceAsFavorite = favorites.includes(target) ? favoriteChance / favorites.length : 0;
    const baseChance = chanceAsFavorite + (1 - favoriteChance) * chanceByGrade;
    return boostTarget(selected, target, baseChance, random);
  }
  function chooseGold(available, difficulty, random, target) {
    const legends = available.filter(p => p.tier === 'legend');
    const rare = available.filter(p => p.tier !== 'legend');
    // 금색 볼의 전설은 쉬움 10%·도전 25%. 희귀가 다 잡혔을 때만 반드시 전설.
    const legendChance = difficulty >= 2 ? 0.25 : 0.1;
    const choices = legends.length && (random() < legendChance || !rare.length) ? legends : rare;
    const selected = choices[Math.floor(random() * choices.length)];
    if (!target || selected === target) return selected;

    const isLegend = target.tier === 'legend';
    const group = isLegend ? legends : rare;
    const groupChance = isLegend ? legendChance : 1 - legendChance;
    const baseChance = (legends.length && rare.length ? groupChance : 1) / group.length;
    return boostTarget(selected, target, baseChance, random);
  }
  // types: 그 타입만(배를 타고 물 위를 지날 때 물 타입). 열린 포켓몬 중 그 타입이 하나도 없으면 지역 전체에서 고른다.
  function choose(all, caught, region, gold, difficulty, random = Math.random, types = null, targetId = null) {
    const open = pool(all, caught, region, gold);
    const typed = types ? open.filter(p => p.types.some(type => types.includes(type))) : open;
    const available = typed.length ? typed : open;
    if (!available.length) return null;
    const target = targetId === null ? null : available.find(p => p.id === targetId);
    return gold ? chooseGold(available, difficulty, random, target) : chooseRegular(all, caught, available, random, types, target);
  }
  // 이름을 쓰는 포켓몬이 뽑혔으면 같은 등급에서 다시 고른다. 같은 등급이 비었을 때만 나머지 등급에서 고른다.
  function wordGift(all, caught, random = Math.random, redraw = null) {
    const open = unlocked(all, caught);
    if (!redraw) return pickByGrade(open, random);
    const alternatives = open.filter(pokemon => pokemon.id !== redraw.id);
    const sameGrade = alternatives.filter(pokemon => grade(pokemon) === grade(redraw));
    return pickByGrade(sameGrade.length ? sameGrade : alternatives, random);
  }
  // 풀숲 만나기: 풀숲에서 tiles 칸 걸었을 때. 한 칸마다 chance 확률, 처음엔 first 칸·만난 뒤엔 rest 칸 쉰다. state 는 { walk, rest }.
  // 평균 약 12초 걸어야 한 번(걷기 1초 4.5칸 기준: 쉬는 20칸 4.4초 + 평균 33칸 7.4초). 2026-11-13: 5%·8칸은 6초마다라 잦았다.
  // 걷다가 만나는 칸은 지역마다 다르다(2026-11-13 사용자 「지역마다 다르게」, 칸 종류는 js/field-map.js FieldWorld.encounterAt):
  // 풀숲(숲·도시 공원·사막 마른 덤불), 꽃밭·분수 둘레(도시), 맨 모래(사막), 물가(바다). 칸 종류별 한 칸 확률(chance)은 아래 표.
  // 평균 만남 간격(그 칸만 계속 걸을 때) = (쉼 rest 20칸 + 1/확률)칸 ÷ 걷는 속도 4.5칸/초:
  // 풀숲 3% → 53칸 ≈ 12초 · 꽃밭 4% → 45칸 = 10초 · 물가 4% → 10초 · 맨 모래 1.5% → 87칸 ≈ 19초(모래가 넓어 가장 낮게).
  // 꽃밭·물가는 좁은 띠라 한 번에 오래 걷지 못해 풀숲보다 조금 높다. 처음 first 칸은 쉰다.
  // 배 위(boat, 바다 지역에서 배를 타고 물 위를 지날 때, 물 타입만): 3% → 풀숲과 같은 12초.
  const GRASS = Object.freeze({ rest: 20, first: 3, chance: Object.freeze({ grass: 0.03, garden: 0.04, shore: 0.04, sand: 0.015, boat: 0.03 }) });
  function grassStep(state, tiles, random = Math.random, kind = 'grass') {
    const chance = GRASS.chance[kind] || 0;
    let walk = (state.walk || 0) + tiles, rest = (state.rest ?? GRASS.first) - tiles, met = false;
    while (walk >= 1) { walk -= 1; if (rest <= 0 && random() < chance) met = true; }
    return { walk, rest: met ? GRASS.rest : rest, met };
  }
  function newBattle(pokemon, gold) {
    const total = (pokemon?.gen ?? 1) + 1 + (gold ? 2 : 0);
    return { pokemon, gold, total, hearts: 3, phase: 'silhouette', index: 0, wrong: [] };
  }
  // 한 문제에서 두 번째로 틀렸을 때만 하트(화면 HP 100) 하나를 잃는다. 첫 오답은 그 보기만 잠근다.
  // 오답 보기는 3개뿐이라 세 번째 오답에는 더 잃지 않는다. 다음 문제로 넘어가면 오답 기록이 비워진다.
  const DAMAGE_ON_MISS = 2;
  function answer(battle, selected, correct) {
    if (!['silhouette', 'question'].includes(battle.phase) || battle.wrong.includes(selected)) return false;
    if (selected !== correct) {
      battle.wrong.push(selected);
      // 튜토리얼 첫 배틀(battle.tutorial)은 HP 를 잃지 않아 도망가지 않는다. 오답은 보기 잠금·힌트만.
      if (battle.wrong.length === DAMAGE_ON_MISS && !battle.tutorial) battle.hearts--;
      if (battle.hearts <= 0) { battle.hearts = 0; battle.phase = 'fled'; }
      return false;
    }
    battle.wrong = [];
    if (battle.phase === 'silhouette') battle.phase = 'reveal';
    else {
      battle.index++;
      if (battle.index === battle.total) battle.phase = 'capture';
    }
    return true;
  }
  function startQuestions(battle) { if (battle.phase === 'reveal') battle.phase = 'question'; }
  // 출석 선물: 열린 세대의 못 만난 포켓몬 중 선물 등급 비율(GIFT_GRADE_WEIGHTS)로 하나. 다 모은 등급은 빼고 다시 나눈다.
  function stampGift(all, caught, random = Math.random) { return pickByGrade(unlocked(all, caught), random, GIFT_GRADE_WEIGHTS); }
  const PLAY_LIMIT_MAX = Object.freeze({ catches: 493, time: 24 * 60 });
  const PLAY_MINUTE_MS = 60 * 1000;
  function validPlayLimitAmount(mode, amount) {
    return mode === 'none' ? amount === 0 : Object.hasOwn(PLAY_LIMIT_MAX, mode) && Number.isInteger(amount) && amount > 0 && amount <= PLAY_LIMIT_MAX[mode];
  }
  function playLimitUsed(limit) {
    if (limit?.mode === 'catches') return limit.caught.length;
    if (limit?.mode === 'time') return Object.values(limit.elapsedByDevice).reduce((total, elapsed) => total + elapsed, 0);
    return 0;
  }
  function playLimitReached(limit) {
    if (limit?.mode === 'catches') return playLimitUsed(limit) >= limit.amount;
    return limit?.mode === 'time' && playTimeLeft(limit) === 0;
  }
  function playTimeLeft(limit) { return Math.max(0, limit.amount * PLAY_MINUTE_MS - playLimitUsed(limit)); }
  // 폴짝 달리기(js/jump-run.js)는 포켓몬을 잡지 않아 「잡기」 한도가 줄지 않는다. 마릿수 한도만 건 놀이에서는 잠그고,
  // 시간 한도는 달리는 시간도 세고, 한도가 없으면 자유롭게 한다(2026-12-15 세미 님).
  function jumpRunLocked(limit) { return limit?.mode === 'catches'; }
  // 프레임이 끊긴 동안은 브라우저가 멈춰 있었을 수 있다. 숨김 경계에서도 마지막으로 보인 프레임부터만 센다.
  function playTimeDelta(previous, now) {
    const elapsed = Math.floor(now) - Math.floor(previous);
    return elapsed >= 0 && elapsed <= 2000 ? elapsed : 0;
  }
  function recordPlayCatch(limit, id) {
    if (limit?.mode !== 'catches' || limit.caught.includes(id)) return limit;
    return { ...limit, caught: [...limit.caught, id].sort((a, b) => a - b) };
  }
  function captureProgress(state, id, { tutorial = false } = {}) {
    if (state.caught.includes(id)) return null;
    const caught = [...state.caught, id];
    const companions = [...(state.companions || (state.companion ? [state.companion] : []))];
    const partyChanged = companions.length < companionCapacity(caught);
    if (partyChanged) companions.push(id);
    const playLimit = tutorial ? state.playLimit : recordPlayCatch(state.playLimit, id);
    return { patch: { caught, companions, companion: companions[0] ?? null, playLimit }, preferences: partyChanged };
  }
  function recordPlayTime(limit, device, elapsed) {
    if (limit?.mode !== 'time' || !Number.isSafeInteger(elapsed) || elapsed <= 0) return limit;
    const used = Math.min(elapsed, playTimeLeft(limit));
    if (!used) return limit;
    return { ...limit, elapsedByDevice: { ...limit.elapsedByDevice, [device]: (limit.elapsedByDevice[device] || 0) + used } };
  }
  function copyPlayLimit(limit) {
    if (limit?.mode === 'catches') return { ...limit, caught: [...limit.caught] };
    if (limit?.mode === 'time') return { ...limit, elapsedByDevice: { ...limit.elapsedByDevice } };
    return limit && { ...limit };
  }
  // 부모가 다시 시작할 때만 놀이 경계가 바뀐다. 같은 놀이의 포획은 합집합, 시간은 기기별 큰 값의 합이다.
  function mergePlayLimit(a, b) {
    if (!a || !b) return copyPlayLimit(a || b);
    const order = a.startedAt - b.startedAt || a.id.localeCompare(b.id) || a.mode.localeCompare(b.mode) || a.amount - b.amount;
    if (order) return copyPlayLimit(order > 0 ? a : b);
    if (a.mode === 'catches') return { ...a, caught: [...new Set([...a.caught, ...b.caught])].sort((left, right) => left - right) };
    if (a.mode === 'time') return { ...a, elapsedByDevice: mergeDeviceCounts(a.elapsedByDevice, b.elapsedByDevice) };
    return { ...a };
  }
  function copyYards(yards) { return Object.fromEntries(Object.entries(yards).map(([key, ids]) => [key, [...ids]])); }
  const NEW_YARD_KEY_COSTS = Object.freeze({ pond: 1, harbor: 1, train: 2, cloud: 3 });
  const GENERATION_YARDS = Object.freeze({
    picnic: { generation: 2, cost: 1, name: '피크닉 마을' },
    treehouse: { generation: 2, cost: 2, name: '나무집 마을' },
    coral: { generation: 3, cost: 1, name: '산호 해변' },
    hotSpring: { generation: 3, cost: 2, name: '온천 마을' },
    lantern: { generation: 4, cost: 1, name: '등불 마을' },
    observatory: { generation: 4, cost: 3, name: '별빛 전망대' }
  });
  const YARD_KEY_COSTS = Object.freeze({
    forest: 1, sea: 1, doll: 1, robot: 1, car: 1, dino: 2, sweets: 2, cherry: 1,
    space: 3, gem: 2, desert: 2, autumn: 2, flower: 1, ...NEW_YARD_KEY_COSTS,
    ...Object.fromEntries(Object.entries(GENERATION_YARDS).map(([id, yard]) => [id, yard.cost]))
  });
  const YARD_EXPANSIONS = Object.freeze([
    { generation: 2, cost: 21, capacity: 12, rows: 5, columns: 4 },
    { generation: 3, cost: 42, capacity: 14, rows: 5, columns: 5 }
  ]);
  const YARD_BASE = Object.freeze({ capacity: 10, rows: 4, columns: 4 });
  const FURNITURE = Object.freeze({
    planter: { generation: 2, name: '꽃 화분', cost: 3, width: 1, height: 1, sheet: 'flower', frame: 4 },
    bench: { generation: 2, name: '통나무 벤치', cost: 6, width: 2, height: 1, sheet: 'forest', frame: 4 },
    table: { generation: 2, name: '작은 탁자', cost: 9, width: 2, height: 1 },
    stoneLamp: { generation: 2, name: '돌등', cost: 6, width: 1, height: 1, sheet: 'cherry', frame: 4 },
    picnicTable: { generation: 2, name: '피크닉 탁자', cost: 9, width: 2, height: 1 },
    tent: { generation: 2, name: '작은 텐트', cost: 12, width: 2, height: 2 },
    shell: { generation: 3, name: '조개 장식', cost: 6, width: 1, height: 1, sheet: 'sea', frame: 0 },
    bathChair: { generation: 3, name: '온천 의자', cost: 12, width: 2, height: 1 },
    coralLamp: { generation: 3, name: '산호 조명', cost: 15, width: 1, height: 1 },
    starLamp: { generation: 4, name: '별 조명', cost: 9, width: 1, height: 1, sheet: 'space', frame: 2 },
    viewingChair: { generation: 4, name: '관측 의자', cost: 15, width: 2, height: 1 },
    telescope: { generation: 4, name: '망원경', cost: 21, width: 2, height: 2 }
  });
  function yardGeneration(state) {
    return root.POKEMON?.length && state?.caught?.length >= 146 ? generation(root.POKEMON, state.caught, false) : 1;
  }
  function yardAvailable(id, state) {
    return !Object.hasOwn(GENERATION_YARDS, id) || yardGeneration(state) >= GENERATION_YARDS[id].generation;
  }
  function yardOpened(state, id) {
    return id === 'meadow' || (id === 'snow' ? state.caught.length >= YARD_SNOW_AT : state.yardsOpen?.includes(id));
  }
  function yardStage(state, id) { return state.furniture?.expansions?.[id]?.length || 0; }
  function yardSize(state, id) { return YARD_EXPANSIONS[yardStage(state, id) - 1] || YARD_BASE; }
  function expansionOffer(state, id) {
    const next = YARD_EXPANSIONS[yardStage(state, id)];
    return next && yardOpened(state, id) && yardGeneration(state) >= next.generation ? next : null;
  }
  function stars(state) {
    const { captures = [], words = {}, practice = [], owned = {}, expansions = {} } = state.furniture || {};
    const earned = 2 * (captures.length + practice.length) + Object.values(words).filter(ids => ids.length === 0).length;
    const purchases = Object.keys(owned).reduce((sum, id) => sum + FURNITURE[id].cost, 0);
    const expanded = Object.values(expansions).reduce((sum, steps) =>
      sum + steps.reduce((cost, _, index) => cost + YARD_EXPANSIONS[index].cost, 0), 0);
    return { earned, spent: purchases + expanded, balance: Math.max(0, earned - purchases - expanded) };
  }
  function awardWord(state, day, id) {
    if (yardGeneration(state) < 2 || !id) return null;
    const furniture = state.furniture || {};
    const words = { ...furniture.words };
    const previous = words[day];
    if (previous && (!previous.length || previous.includes(id))) return null;
    words[day] = previous?.length === 4 ? [] : [...(previous || []), id].sort();
    return { ...furniture, words };
  }
  function awardPractice(state, day) {
    const furniture = state.furniture || {};
    const practice = furniture.practice || [];
    if (state.caught.length !== 493 || practice.includes(day)) return null;
    return { ...furniture, practice: [...practice, day].sort() };
  }
  function buyFurniture(state, order) {
    const { kind, id, step, requestId } = order;
    const furniture = state.furniture || {};
    if (kind === 'furniture' && furniture.owned?.[id] ||
        kind === 'expansion' && furniture.expansions?.[id]?.[step - 1]) return { status: 'owned' };
    const offer = kind === 'furniture' ? Object.hasOwn(FURNITURE, id) && FURNITURE[id] : expansionOffer(state, id);
    if (!offer || yardGeneration(state) < offer.generation || (kind === 'expansion' && step !== yardStage(state, id) + 1)) return { status: 'locked' };
    if (stars(state).balance < offer.cost) return { status: 'short' };
    const purchased = kind === 'furniture'
      ? { owned: { ...furniture.owned, [id]: requestId } }
      : { expansions: { ...furniture.expansions, [id]: [...(furniture.expansions?.[id] || []), requestId] } };
    return { status: 'bought', furniture: { ...furniture, ...purchased } };
  }
  // 통로를 각 구역의 위·왼쪽에 남긴다. 물과 울타리는 바깥쪽 테두리에 둔다.
  function furnitureCells(size) {
    const cells = [];
    for (let row = 1; row < size.rows; row++) {
      for (let column = 1; column < size.columns; column++) {
        if (column === 1) continue;
        cells.push(row * 5 + column);
      }
    }
    // 오른쪽 확장에선 새 통로 두 칸을 비워 둔다.
    return cells.filter(cell => size.columns !== 5 || (cell !== 9 && cell !== 24));
  }
  function footprint(item, cell) {
    if (!item || !Number.isInteger(cell) || cell < 0 || cell % 5 + item.width > 5) return [];
    const cells = [];
    for (let y = 0; y < item.height; y++) for (let x = 0; x < item.width; x++) cells.push(cell + y * 5 + x);
    return cells;
  }
  function furnitureFits(state, id, yard, cell) {
    const cells = footprint(FURNITURE[id], cell);
    if (!cells.length || !yardOpened(state, yard)) return false;
    const available = furnitureCells(yardSize(state, yard));
    const moves = Object.entries(state.furniture?.moves || {});
    return cells.every(spot => available.includes(spot) && !moves.some(([other, move]) =>
      other !== id && move[1] === yard && footprint(FURNITURE[other], move[2]).includes(spot)));
  }
  function moveFurniture(state, id, yard, cell, now) {
    const furniture = state.furniture;
    if (!furniture?.owned?.[id] || (yard ? !furnitureFits(state, id, yard, cell) : !furniture.moves?.[id]?.[1])) return null;
    const time = Math.max(now, (furniture.moves?.[id]?.[0] || 0) + 1);
    const move = yard ? [time, yard, cell] : [time];
    return { ...furniture, moves: { ...furniture.moves, [id]: move } };
  }
  function union(a = [], b = []) { return [...new Set([...a, ...b])].sort(); }
  function mergeFurniture(saved, incoming, state) {
    if (!saved && !incoming) return undefined;
    const a = saved || {}, b = incoming || {};
    const words = { ...a.words };
    for (const [day, ids] of Object.entries(b.words || {})) {
      const previous = words[day];
      const combined = union(previous, ids);
      words[day] = previous?.length === 0 || !ids.length || combined.length >= 5 ? [] : combined;
    }
    const expansions = { ...a.expansions };
    for (const [id, steps] of Object.entries(b.expansions || {})) {
      const previous = expansions[id] || [];
      expansions[id] = [...previous, ...steps.slice(previous.length)];
    }
    const moves = { ...a.moves };
    for (const [id, move] of Object.entries(b.moves || {})) {
      const previous = moves[id];
      if (!previous || move[0] > previous[0] || (move[0] === previous[0] && move.length === 1)) moves[id] = move;
    }
    const merged = { captures: union(a.captures, b.captures).sort((left, right) => left - right),
      words, practice: union(a.practice, b.practice), owned: { ...b.owned, ...a.owned }, expansions, moves: {} };
    const confirmed = ([id, move]) => a.moves?.[id]?.join() === move.join() ? 0 : 1;
    for (const entry of Object.entries(moves).sort((left, right) =>
      confirmed(left) - confirmed(right) || left[1][0] - right[1][0] || left[0].localeCompare(right[0]))) {
      const [id, move] = entry;
      if (merged.owned[id]) merged.moves[id] = move.length === 1 || furnitureFits({ ...state, furniture: merged }, id, move[1], move[2]) ? move : [move[0]];
    }
    return merged;
  }
  const YARD_SNOW_AT = 10;
  const YARD_KEY_EVERY = 10;
  const YARD_KEY_MAX = Object.values(YARD_KEY_COSTS).reduce((sum, cost) => sum + cost, 0);
  function yardKeysEarned(count) {
    return Math.min(YARD_KEY_MAX, Math.max(0, Math.floor((count - YARD_SNOW_AT) / YARD_KEY_EVERY)));
  }
  function yardKeySpending(state) {
    const opened = Array.isArray(state?.yardsOpen) ? state.yardsOpen : [];
    return Object.fromEntries(opened.map(id => [id, state.yardKeySpent?.[id] ?? 1]));
  }
  function yardKeysSpent(state) {
    return Object.values(yardKeySpending(state)).reduce((sum, cost) => sum + cost, 0);
  }
  function openYard(state, id) {
    const cost = Object.hasOwn(YARD_KEY_COSTS, id) ? YARD_KEY_COSTS[id] : 0;
    const opened = state?.yardsOpen || [];
    if (!cost || !yardAvailable(id, state) || opened.includes(id) || yardKeysEarned(state?.caught?.length || 0) - yardKeysSpent(state) < cost) return null;
    return { yardsOpen: [...opened, id], yardKeySpent: { ...yardKeySpending(state), [id]: cost } };
  }
  // 같은 수첩의 개방을 합친다. 이미 열린 같은 마을의 지출은 저장된 쪽(동기화에서는 서버)을 우선한다.
  // 다른 기기에 없던 마을의 배치는 남기되, 나중에 바꾼 쪽이 이미 다른 마당에 둔 친구는 뺀다(한 친구가 두 마당에 생기지 않게).
  // 같은 마을의 배치는 기존 설정 시각을 따르고 빈 배열도 반영한다.
  function mergeYardProgress(saved, incoming) {
    const [newer, older] = (incoming.preferencesUpdatedAt || 0) > (saved.preferencesUpdatedAt || 0) ? [incoming, saved] : [saved, incoming];
    const progress = {};
    if (newer.yards || older.yards) {
      const placed = new Set([newer.yard || [], ...Object.values(newer.yards || {})].flat());
      const unplaced = ids => ids.filter(id => !placed.has(id));
      const olderYards = Object.entries(older.yards || {}).map(([key, ids]) => [key, unplaced(ids)]);
      // 풀밭을 한 번도 고르지 않은 쪽이 나중이면 풀밭은 먼저 쪽 것을 쓴다.
      if (!Array.isArray(newer.yard) && Array.isArray(older.yard)) progress.yard = unplaced(older.yard);
      progress.yards = copyYards({ ...Object.fromEntries(olderYards), ...newer.yards });
    }
    if (saved.yardsOpen || incoming.yardsOpen) {
      const spent = { ...yardKeySpending(incoming), ...yardKeySpending(saved) };
      progress.yardsOpen = Object.keys(spent).sort();
      if (progress.yardsOpen.length) progress.yardKeySpent = Object.fromEntries(progress.yardsOpen.map(id => [id, spent[id]]));
    }
    return progress;
  }
  // 기록 한 벌을 그대로 옮겨 담는다(배열·설정은 새로).
  function copyState(state) {
    return {
      ...state,
      caught: [...(state.caught || [])], stamps: [...(state.stamps || [])], settings: { ...(state.settings || {}) },
      ...(Array.isArray(state.companions) ? { companions: [...state.companions] } : {}),
      ...(Array.isArray(state.yard) ? { yard: [...state.yard] } : {}),
      ...(state.yards && typeof state.yards === 'object' ? { yards: copyYards(state.yards) } : {}),
      ...(Array.isArray(state.yardsOpen) ? { yardsOpen: [...state.yardsOpen] } : {}),
      ...(state.yardKeySpent ? { yardKeySpent: { ...state.yardKeySpent } } : {}),
      ...(Array.isArray(state.seen) ? { seen: [...state.seen] } : {}),
      ...(moodsOf(state) ? { moods: { ...state.moods } } : {}),
      ...(wordsByDeviceOf(state) ? { wordsByDevice: { ...state.wordsByDevice } } : {})
    };
  }
  // 쓴 낱말 수를 기기별로 센 칸(기기 id → 그 기기에서 쓴 수). 두 기기가 따로 쓴 수를 더할 수 있게 한다.
  // 칸은 기기마다 그 기기만 늘리므로 합칠 때는 칸마다 큰 값, 전체 수는 칸의 합과 옛 wordsWritten 중 큰 값.
  function wordsByDeviceOf(state) { return state.wordsByDevice && typeof state.wordsByDevice === 'object' ? state.wordsByDevice : null; }
  function wordsTotal(state) {
    const counts = wordsByDeviceOf(state);
    const sum = counts ? Object.values(counts).reduce((total, count) => total + count, 0) : 0;
    return Math.max(state.wordsWritten || 0, sum);
  }
  function mergeDeviceCounts(server, local) {
    const merged = { ...server };
    for (const [device, count] of Object.entries(local || {})) merged[device] = Math.max(merged[device] || 0, count);
    return merged;
  }
  // 하루 기분 스티커(출석 도장 창). 날짜(한국시간) → 기분 id. 보상과는 상관없다.
  const MOODS = Object.freeze(['joy', 'sad', 'calm', 'angry']);
  function moodsOf(state) { return state.moods && typeof state.moods === 'object' ? state.moods : null; }
  function mergeState(server, local) {
    // 처음부터 다시 하기(서버가 매긴 resetAt): 두 쪽 초기화 시각이 다르면 나중에 초기화한 쪽을 통째로 쓴다(앞선 쪽 기록은 섞지 않는다).
    const serverReset = server.resetAt || 0, localReset = local.resetAt || 0;
    const limit = mergePlayLimit(server.playLimit, local.playLimit);
    const play = limit ? { playLimit: limit } : {};
    if (serverReset !== localReset) return { ...copyState(serverReset > localReset ? server : local), ...play };
    // 내 마당은 설정처럼 나중에 바꾼 쪽(preferencesUpdatedAt)을 따른다. 그쪽에 마당 기록이 없으면 다른 쪽 것을 쓴다.
    const [newer, older] = (local.preferencesUpdatedAt || 0) > (server.preferencesUpdatedAt || 0) ? [local, server] : [server, local];
    const yard = Array.isArray(newer.yard) ? newer.yard : older.yard;
    // 처음 화면 안내를 본 기록(seen: 소개를 본 것·들어가 본 메뉴)은 서버처럼 합집합. 두 쪽 다 없으면 넣지 않는다.
    const seenLists = [server.seen, local.seen].filter(Array.isArray);
    // 기분 스티커는 날짜별 합집합. 같은 날을 두 쪽이 다르게 골랐으면 나중에 저장한(updatedAt) 쪽. 두 쪽 다 없으면 넣지 않는다.
    const [moodNewer, moodOlder] = (local.updatedAt || 0) >= (server.updatedAt || 0) ? [local, server] : [server, local];
    const moods = moodsOf(server) || moodsOf(local) ? { ...moodsOf(moodOlder), ...moodsOf(moodNewer) } : null;
    const wordsByDevice = mergeDeviceCounts(wordsByDeviceOf(server), wordsByDeviceOf(local));
    const merged = {
      ...server, ...local,
      stampRewards: Math.max(server.stampRewards || 0, local.stampRewards || 0),
      wordsWritten: Math.max(wordsTotal(server), wordsTotal(local), wordsTotal({ wordsByDevice })),
      wordRewards: Math.max(server.wordRewards || 0, local.wordRewards || 0),
      caught: [...new Set([...(server.caught || []), ...(local.caught || [])])].sort((a,b) => a-b),
      stamps: [...new Set([...(server.stamps || []), ...(local.stamps || [])])].sort(),
      settings: { ...server.settings, ...local.settings },
      ...(Array.isArray(yard) ? { yard: [...yard] } : {}),
      ...mergeYardProgress(server, local),
      ...(seenLists.length ? { seen: [...new Set(seenLists.flat())].sort() } : {}),
      ...(moods ? { moods } : {}),
      ...(wordsByDeviceOf(server) || wordsByDeviceOf(local) ? { wordsByDevice } : {}),
      ...play
    };
    const furniture = mergeFurniture(server.furniture, local.furniture, merged);
    return furniture ? { ...merged, furniture } : merged;
  }
  function shuffle(items, random = Math.random) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  // 나이를 고르면 정해지는 학습 단계(2026-11-30 세미 님 설정 단순화 시안 A, 2026-12-02 과목별로 나눔).
  // 한 줄이 한 나이이고, 과목마다 그 줄의 자기 값만 쓴다: 수학 mathMax·difficulty, 한글 koreanLevel, 영어 englishLevel·difficulty, 창의력 difficulty.
  // 나이 칩을 더하거나 값을 바꿀 때는 이 표만 고친다. 값은 QuestionBank.levels 와 storage.js 허용값 안에서.
  // 한글: 1 자음·2 모음·3 글자·4 받침·5 통글자·6 낱말·7 문장 / 영어: 1 알파벳·2 파닉스·3 단어·4 문장 / 난이도: 1 쉬움·2 도전·3 도전+
  const AGE_LEVELS = [
    { age: 5, mathMax: 10, koreanLevel: 1, englishLevel: 1, difficulty: 1 },
    { age: 6, mathMax: 20, koreanLevel: 3, englishLevel: 2, difficulty: 1 },
    { age: 7, mathMax: 20, koreanLevel: 4, englishLevel: 3, difficulty: 2 },
    // 8세 = 초등 1학년(2026-11-30 세미 님 확정). 100까지는 21~50 도 섞이고(1.7.0), 초2 내용(두 자리끼리 받아올림·세로셈·곱셈구구)은 도전+(3)에서만 나온다.
    { age: 8, mathMax: 100, koreanLevel: 7, englishLevel: 3, difficulty: 3 }
  ];
  const MAX_DIFFICULTY = 3; // 쉬움 1 · 도전 2 · 도전+ 3(서버 허용 범위와 같다)
  // 과목별 나이(2026-12-02 세미 님, lat.md/subject-age-2026-12-02.md): 저장은 과목마다 나이 하나(mathAge·koreanAge·englishAge·creativeAge).
  // 나이가 없는 과목(옛 기록)은 옛 값(mathMax·koreanLevel·englishLevel·difficulty)으로 그대로 문제를 내서 진도가 줄지 않는다.
  // 수학 단계(1.19.0 세미 님 「수학 이런 순서로 난이도 설정해」, lat.md/math-steps-2026-12-21.md): 수학 나이 안을 더 잘게 나눈 일곱 단계. settings.mathStep 은 1부터 센 번호.
  // 어느 문제가 어느 단계인지는 js/data/questions.js mathStepOf 가 정한다. 같은 나이의 단계는 이어져 있어야 한다.
  // 단계는 안에서만 쓰고 화면에는 나이만 보인다(2026-12-21 세미 님 「그냥 나이만 남겨」). 그래서 이름은 자료가 아니라 여기 주석에만 둔다.
  const MATH_STEPS = Object.freeze([
    { age: 5 }, // 1 10까지
    { age: 5 }, // 2 가르기·모으기
    { age: 5 }, // 3 10 만들기
    { age: 6 }, // 4 20까지
    { age: 6 }, // 5 30까지
    { age: 7 }, // 6 50까지
    { age: 8 } //  7 100까지
  ].map(Object.freeze));
  const SUBJECTS = Object.freeze(['math', 'korean', 'english', 'creative']);
  const AGE_KEYS = Object.freeze({ math: 'mathAge', korean: 'koreanAge', english: 'englishAge', creative: 'creativeAge' });
  const LEVEL_KEYS = Object.freeze({ math: 'mathMax', korean: 'koreanLevel', english: 'englishLevel' });
  const LEVEL_DEFAULTS = Object.freeze({ math: 10, korean: 1, english: 1 }); // 값 없으면(새 수첩) 5세와 같은 값
  // 과목 하나의 출제 값 { level, difficulty }. 창의력은 level 이 없다.
  function fromRow(row, subject) {
    return subject === 'creative' ? { difficulty: row.difficulty } : { level: row[LEVEL_KEYS[subject]], difficulty: row.difficulty };
  }
  function subjectLearning(settings, subject) {
    const current = settings || {};
    const row = AGE_LEVELS.find(candidate => candidate.age === current[AGE_KEYS[subject]]);
    if (row) return fromRow(row, subject);
    const difficulty = current.difficulty || 1;
    return subject === 'creative' ? { difficulty } : { level: current[LEVEL_KEYS[subject]] || LEVEL_DEFAULTS[subject], difficulty };
  }
  // 문제가 실제로 달라지는 값만 비교한다: 한글은 단계만(난이도 3 문제가 없다), 영어는 단계와 도전+ 여부(questions.js fits).
  function compared({ level, difficulty }, subject) {
    if (subject === 'korean') return [level];
    if (subject === 'english') return [level, difficulty === 3 ? 1 : 0];
    if (subject === 'creative') return [difficulty];
    return [level, difficulty];
  }
  const sameValues = (a, b) => a.every((value, index) => value === b[index]);
  // 나이를 저장하지 않은 옛 기록이 나이 표 한 줄과 모든 과목에서 같으면 그 줄(옛 나이 칩 그대로). 창의력 5·6세처럼 값이 같은 줄이 있어 과목 하나로는 못 정한다.
  function storedNone(settings) { return SUBJECTS.every(subject => !AGE_LEVELS.some(row => row.age === (settings || {})[AGE_KEYS[subject]])); }
  function legacyRow(settings) {
    if (!storedNone(settings)) return null;
    return AGE_LEVELS.find(row => SUBJECTS.every(subject => sameValues(compared(subjectLearning(settings, subject), subject), compared(fromRow(row, subject), subject)))) || null;
  }
  // 과목 나이: 저장된 나이 → 옛 나이 칩 줄 → 옛 값과 같은 줄(같으면 어린 쪽) → 표 사이 값이면 그보다 낮은 줄 중 가장 높은 줄.
  function subjectAge(settings, subject) {
    const stored = (settings || {})[AGE_KEYS[subject]];
    if (AGE_LEVELS.some(row => row.age === stored)) return stored;
    const common = legacyRow(settings);
    if (common) return common.age;
    const mine = compared(subjectLearning(settings, subject), subject);
    const rows = AGE_LEVELS.map(row => ({ age: row.age, values: compared(fromRow(row, subject), subject) }));
    const exact = rows.find(row => sameValues(row.values, mine));
    if (exact) return exact.age;
    const below = rows.filter(row => row.values.every((value, index) => value <= mine[index]));
    return below.length ? below[below.length - 1].age : AGE_LEVELS[0].age;
  }
  // 네 과목이 같은 나이면 그 나이(나이 칩이 켜진다), 다르면 null.
  function ageOf(settings) {
    const ages = new Set(SUBJECTS.map(subject => subjectAge(settings, subject)));
    return ages.size === 1 ? [...ages][0] : null;
  }
  // 나이 칩: 네 과목을 그 나이로. 수학은 그 나이의 첫 단계이고, settings 를 주면 이미 그 나이인 수학 단계는 그대로 둔다.
  function ageSettings(age, settings = null) {
    if (!AGE_LEVELS.some(row => row.age === age)) return null;
    const mathStep = settings && subjectAge(settings, 'math') === age ? mathPosition(settings) : firstMathStep(age);
    return { ...Object.fromEntries(SUBJECTS.map(subject => [AGE_KEYS[subject], age])), mathStep };
  }
  const firstMathStep = age => MATH_STEPS.findIndex(step => step.age === age) + 1;
  // 지금 수학 단계(1~7). 저장된 단계가 없거나 수학 나이와 어긋나면(1.18.2 까지의 앱이 나이만 바꿈) 그 나이의 첫 단계.
  // 나이 표에 없는 값을 쓰던 옛 기록은 단계가 없다(null): 전처럼 옛 값으로 문제를 낸다.
  function mathStep(settings) {
    const stored = (settings || {})[AGE_KEYS.math];
    const age = AGE_LEVELS.some(row => row.age === stored) ? stored : legacyRow(settings)?.age;
    if (!age) return null;
    return MATH_STEPS[settings?.mathStep - 1]?.age === age ? settings.mathStep : firstMathStep(age);
  }
  // 자동 조절과 다시 맞추기의 출발 단계. 단계가 없는 옛 기록은 화면 나이의 단계로 보되, 5세는 이미 10까지의 셈을 다 보던 기록이라 5세의 마지막 단계로 본다.
  function mathPosition(settings) {
    const age = subjectAge(settings, 'math');
    return mathStep(settings) ?? (age === 5 ? firstMathStep(6) - 1 : firstMathStep(age));
  }
  const mathStepSettings = step => MATH_STEPS[step - 1] ? { mathAge: MATH_STEPS[step - 1].age, mathStep: step } : null;
  // 나이를 한 살 바꿀 때의 수학 단계: 올리면 다음 나이의 첫 단계, 내리면 앞 나이의 마지막 단계. 표 끝을 넘으면 0(없는 단계).
  const mathStepByAge = (age, step) => step > 0 ? firstMathStep(age + 1) : firstMathStep(age) - 1;
  // 설정의 − +: 과목 하나를 한 살 올리거나(step 1) 내린다(-1). 표 끝이면 null.
  function stepAge(settings, subject, step) {
    if (subject !== 'math') return stepSubject(settings, subject, step);
    return withLegacyAges(settings, mathStepSettings(mathStepByAge(subjectAge(settings, 'math'), step)));
  }
  // 자동 조절: 과목 하나를 한 살, 수학은 한 단계 올리거나(step 1) 내린다(-1). 표 끝이면 null.
  function stepSubject(settings, subject, step) {
    if (subject === 'math') return withLegacyAges(settings, mathStepSettings(mathPosition(settings) + step));
    const next = subjectAge(settings, subject) + step;
    return withLegacyAges(settings, AGE_LEVELS.some(row => row.age === next) ? { [AGE_KEYS[subject]]: next } : null);
  }
  // 옛 나이 칩 줄 그대로인 기록은 네 과목 나이를 함께 적는다(다른 과목이 보이는 나이 그대로 남게). 표 사이 값인 옛 기록은 바꾼 과목만 적어 다른 과목 진도를 지킨다.
  function withLegacyAges(settings, patch) {
    if (!patch) return null;
    const common = legacyRow(settings);
    return { ...(common ? ageSettings(common.age) : {}), ...patch };
  }
  // QuestionBank.pick 에 넘길 과목별 값. mathStep 이 있으면 수 범위가 있는 수학 문제는 levels.math 대신 단계로 고른다.
  function learning(settings) {
    const bySubject = Object.fromEntries(SUBJECTS.map(subject => [subject, subjectLearning(settings, subject)]));
    return {
      levels: { math: bySubject.math.level, korean: bySubject.korean.level, english: bySubject.english.level },
      difficulty: Object.fromEntries(SUBJECTS.map(subject => [subject, bySubject[subject].difficulty])),
      mathStep: mathStep(settings)
    };
  }
  // 과목 나이는 지우는 동작이 없다. 과목 나이를 모르는 옛 앱(1.8.0 까지)이 나이 없이 올린 설정과 합칠 때 앞 기록의 나이를 남긴다(서버 api/sync.mjs·기기 storage.js 합치기).
  // 수학 단계(mathStep)도 같다: 단계를 모르는 1.18.1 까지의 앱이 빼고 올려도 앞 기록의 단계를 남긴다.
  function keepSubjectAges(settings, previous) {
    const kept = { ...settings };
    for (const key of [...Object.values(AGE_KEYS), 'mathStep']) if (!Object.hasOwn(kept, key) && previous && Object.hasOwn(previous, key)) kept[key] = previous[key];
    return kept;
  }
  // 옛 앱은 모르는 설정 키가 든 서버 기록을 받으면 맞추기를 거절하므로, 서버는 과목 나이를 아는 앱(X-Save-Format: subject-age)에만 나이를 보낸다.
  function withoutSubjectAges(state) {
    const settings = { ...state.settings };
    for (const key of Object.values(AGE_KEYS)) delete settings[key];
    return { ...state, settings };
  }
  // 수학 단계도 단계를 아는 앱(X-Save-Format: math-step)에만 보낸다.
  function withoutMathStep(state) {
    const { mathStep, ...settings } = state.settings;
    return { ...state, settings };
  }
  // 시작 진단(1.11.0 세미 님, lat.md/placement-1.11.0-2026-12-04.md): 과목마다 따로 계단식. 첫 문제는 출발 나이,
  // 맞히면 한 칸 위·틀리면 한 칸 아래 문제를 내고, 방향이 바뀌거나 표 끝이거나 PLACEMENT_MAX 문제를 냈으면 끝.
  // 칸은 문제가 실제로 달라지는 나이 묶음이다(창의력 5·6세는 같은 문제라 한 칸). history: [{ age, right }] 그 과목에서 낸 순서.
  // 수학은 나이 대신 단계 번호(1~7)로 오르내린다(1.19.0): start·age·추천이 모두 단계 번호다.
  const PLACEMENT_MAX = 3;
  function placementSteps(subject) {
    if (subject === 'math') return MATH_STEPS.map((_, index) => [index + 1]);
    const steps = [];
    for (const row of AGE_LEVELS) {
      const last = steps[steps.length - 1];
      const same = last && sameValues(compared(fromRow(row, subject), subject), compared(fromRow(AGE_LEVELS.find(item => item.age === last[0]), subject), subject));
      if (same) last.push(row.age); else steps.push([row.age]);
    }
    return steps;
  }
  const stepIndex = (subject, age) => placementSteps(subject).findIndex(step => step.includes(age));
  // 다음에 낼 나이, 끝났으면 null. 칸 안에서는 출발 나이가 들어 있으면 그 나이, 아니면 칸의 가장 높은 나이.
  function placementNext(subject, start, history = []) {
    if (!history.length) return start;
    const last = history[history.length - 1];
    if (history.length >= PLACEMENT_MAX) return null;
    if (history.length >= 2 && history[history.length - 2].right !== last.right) return null;
    const steps = placementSteps(subject);
    const next = steps[stepIndex(subject, last.age) + (last.right ? 1 : -1)];
    if (!next) return null;
    return next.includes(start) ? start : next[next.length - 1];
  }
  // 추천 나이: 맞힌 문제 중 가장 높은 나이, 하나도 못 맞혔으면 마지막으로 낸 나이(가장 낮은 나이).
  function placementResult(history) {
    const right = history.filter(item => item.right).map(item => item.age);
    return right.length ? Math.max(...right) : history[history.length - 1].age;
  }
  // 진단 문제는 「그 나이에서 새로 나오는 문제」라 한 칸 아래 나이(없으면 null)의 출제 범위를 뺀다.
  function placementBelow(subject, age) {
    const below = placementSteps(subject)[stepIndex(subject, age) - 1];
    return below ? below[below.length - 1] : null;
  }
  // 금색 볼·전설 확률(도전 이상이면 더 자주)은 가장 높은 과목 난이도를 따른다.
  function topDifficulty(settings) { return Math.max(...SUBJECTS.map(subject => subjectLearning(settings, subject).difficulty)); }
  // 과목별 자동 조절(2026-12-02 세미 님). 과목마다 최근 결과(1 처음 고른 답이 정답, 0 한 번이라도 틀림·도망) RESULT_WINDOW 개를 기기에 둔다.
  // 그 과목 최근 10문제를 모두 처음에 맞히면 올리기 카드, 10문제 중 6개 이상 틀리면 내리기 카드. 카드를 닫으면(어느 버튼이든) 그 과목 기록을 비워
  // 그 과목 문제를 10개 새로 푼 뒤에야 다시 판단한다. 배틀 하나가 끝나면 카드는 하나만: 내리기 먼저(가장 많이 틀린 과목), 다음이 올리기.
  const RESULT_WINDOW = 10, EASIER_MISSES = 6;
  // 수학 단계(1.19.0): 지금 단계에서 새로 나온 문제만 세고(step), 어느 단계의 기록인지 mathStep 에 적어 단계가 바뀌면(부모·다른 기기) 새로 센다.
  function addResult(results, subject, firstTry, step = null) {
    const current = results && typeof results === 'object' ? results : {};
    const moved = subject === 'math' && step !== null && current.mathStep !== step;
    const list = Array.isArray(current[subject]) && !moved ? current[subject] : [];
    return { ...current, ...(moved ? { mathStep: step } : {}), [subject]: [...list, firstTry ? 1 : 0].slice(-RESULT_WINDOW) };
  }
  // 틀린 문제 다시 풀기(1.10.0 세미 님, lat.md/korean-patterns-1.10.0-2026-12-02.md): 처음 고른 답이 틀린 문제 id 를 모든 과목 합쳐
  // 최근 REVIEW_LIMIT 개(오래된 것부터) 기기에 둔다. 다시 내서 처음에 맞히면 뺀다. 또 틀리면 맨 뒤로 옮겨 나중에 다시 낸다.
  const REVIEW_LIMIT = 20;
  function updateReview(list, id, solved) {
    const kept = (Array.isArray(list) ? list : []).filter(item => typeof item === 'string' && item !== id);
    return solved ? kept : [...kept, id].slice(-REVIEW_LIMIT);
  }
  // 수학은 최근 10개 중 9개를 처음에 맞히면 올린다(1.19.0). 10개 모두로 두면 80% 맞히는 아이도 한 단계에 29문제쯤 걸리고, 8개면 절반만 아는 아이도 다섯에 하나는 지나간다.
  const MATH_HARDER_MISSES = 1;
  // { subject, step } 또는 null. 이미 끝 나이(단계)면 그 방향은 내지 않는다.
  function levelSuggestion(results, settings) {
    const now = mathStep(settings);
    const full = SUBJECTS.filter(subject => Array.isArray(results?.[subject]) && results[subject].length >= RESULT_WINDOW &&
      (subject !== 'math' || now === null || results.mathStep === now));
    const misses = subject => results[subject].filter(result => !result).length;
    const easier = full.filter(subject => misses(subject) >= EASIER_MISSES && stepSubject(settings, subject, -1)).sort((a, b) => misses(b) - misses(a));
    if (easier.length) return { subject: easier[0], step: -1 };
    const allowed = subject => subject === 'math' && now !== null ? MATH_HARDER_MISSES : 0;
    const harder = full.find(subject => misses(subject) <= allowed(subject) && stepSubject(settings, subject, 1));
    return harder ? { subject: harder, step: 1 } : null;
  }
  // 같은 나이 안의 수학 단계는 카드 없이 옮긴다(만 4세가 카드를 자주 읽고 고르지 않게). 옮길 것이 있으면 저장할 설정, 없으면 null.
  function quietMathStep(results, settings) {
    if (mathStep(settings) === null) return null;
    const suggestion = levelSuggestion({ math: results?.math, mathStep: results?.mathStep }, settings);
    const patch = suggestion && stepSubject(settings, 'math', suggestion.step);
    return patch?.mathAge === subjectAge(settings, 'math') ? patch : null;
  }
  // 이름 찾기(도감·같이 다닐 친구 고르기 공용, 2026-12-13 세미 님 「데리고다닐 포켓몬 선택이랑 도감에 이름 검색 넣어줘」, lat.md/name-search-2026-12-13.md).
  // 한글 자판은 「피카」를 ㅍ → 피 → 핔 → 피카 순서로 만든다. 글자 그대로 견주면 치는 도중(ㅍ·핔)에 맞는 이름이 사라졌다 나타나므로,
  // 이름과 찾는 말을 자판에서 누르는 낱자 순서로 풀어 견준다(겹모음·겹받침도 누르는 낱자 둘로). 찾는 말이 이름 어느 글자의 첫 낱자부터 이어지면 맞는다.
  // 자음만 치면 글자마다 첫소리끼리 견준다(ㅍㅋㅊ → 피카츄). 빈칸은 빼고 영어는 대소문자를 가리지 않는다. 빈 말은 모든 이름에 맞는다.
  const NAME_FIRST = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const NAME_MIDDLE = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const NAME_LAST = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  const NAME_TWO_KEYS = { 'ㅘ': 'ㅗㅏ', 'ㅙ': 'ㅗㅐ', 'ㅚ': 'ㅗㅣ', 'ㅝ': 'ㅜㅓ', 'ㅞ': 'ㅜㅔ', 'ㅟ': 'ㅜㅣ', 'ㅢ': 'ㅡㅣ',
    'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ' };
  // 한 글자를 누르는 낱자 순서로: 「핔」 → 「ㅍㅣㅋ」, 「과」 → 「ㄱㅗㅏ」. 한글 글자가 아니면 그대로(영어는 소문자).
  function nameKeys(character) {
    const syllable = character.charCodeAt(0) - 0xac00;
    if (syllable < 0 || syllable > 11171) return NAME_TWO_KEYS[character] || character.toLowerCase();
    const letters = NAME_FIRST[Math.floor(syllable / 588)] + NAME_MIDDLE[Math.floor(syllable % 588 / 28)] + NAME_LAST[syllable % 28].trim();
    return [...letters].map(letter => NAME_TWO_KEYS[letter] || letter).join('');
  }
  function nameMatches(name, query) {
    const wanted = [...String(query ?? '').replace(/\s/g, '')].map(nameKeys).join('');
    if (!wanted) return true;
    const letters = [...String(name)].map(nameKeys);
    if (/^[ㄱ-ㅎ]+$/.test(wanted)) return letters.map(keys => keys[0]).join('').includes(wanted);
    return letters.some((keys, start) => letters.slice(start).join('').startsWith(wanted));
  }
  // 같은 글자 만들기(한글 syllable-build, lat.md/syllable-build-2026-12-13.md): 낱말의 모든 글자를 첫 글자부터, 글자마다 첫소리 → 모음 → 받침 차례로 누른다.
  // letters: 글자마다 누를 자모 배열. progress: at(지금 글자), made(그 글자에서 맞게 누른 자모), locked(지금 칸에서 틀린 자모),
  // missed(이 문제에서 한 번이라도 틀림 — 글자마다 실수를 다시 세어도 「처음에 맞힘」 기록은 문제에 한 번이라 따로 둔다).
  const BUILD_START = Object.freeze({ at: 0, made: Object.freeze([]), locked: Object.freeze([]), missed: false });
  function buildDone(letters, { at, made }) { return at === letters.length - 1 && made.length === letters[at].length; }
  // 자모 하나를 누른 뒤의 진행. 틀린 자모는 칸에 넣지 않고 지금 칸에서만 잠근다(다음 칸으로 가면 푼다 — 첫소리에서 틀린 ㄱ 이 받침에서는 맞을 수 있다).
  // 글자 하나를 다 만들면 바로 다음 글자로 간다. 마지막 글자는 다 채운 채로 남는다(buildDone).
  function buildPress(letters, progress, jamo) {
    const { at, made, locked } = progress;
    if (buildDone(letters, progress) || locked.includes(jamo)) return progress;
    if (letters[at][made.length] !== jamo) return { ...progress, locked: [...locked, jamo], missed: true };
    const filled = { ...progress, made: [...made, jamo], locked: [] };
    const letterDone = filled.made.length === letters[at].length;
    return letterDone && at < letters.length - 1 ? { ...filled, at: at + 1, made: [] } : filled;
  }
  // 「한 칸 지우기」: 지금 만드는 글자 안에서만 지운다. 다 만든 앞 글자는 건드리지 않는다.
  function buildUndo(progress) { return { ...progress, made: progress.made.slice(0, -1), locked: [] }; }
  // 만드는 칸에 보일 글자: 첫소리만 있으면 그 자음, 모음까지 있으면 조립한 글자(받침 포함). 아무것도 없으면 빈 글자.
  function buildLetter(made) {
    const [first, middle, last = ''] = made;
    if (!first) return '';
    if (!middle) return first;
    return String.fromCharCode(0xac00 + (NAME_FIRST.indexOf(first) * 21 + NAME_MIDDLE.indexOf(middle)) * 28 + NAME_LAST.indexOf(last || ' '));
  }
  root.GameRules = { companionCapacity, MOODS, MAX_DIFFICULTY, AGE_LEVELS, SUBJECTS, AGE_KEYS, subjectAge, subjectLearning, ageOf, ageSettings, MATH_STEPS, mathStep, mathPosition, firstMathStep, mathStepSettings, mathStepByAge, stepAge, stepSubject, learning, PLACEMENT_MAX, placementSteps, placementNext, placementResult, placementBelow, topDifficulty, keepSubjectAges, withoutMathStep, withoutSubjectAges, RESULT_WINDOW, EASIER_MISSES, addResult, levelSuggestion, quietMathStep, REVIEW_LIMIT, updateReview, REGIONS, generation, pool, choose, newBattle, answer, startQuestions, mergeState, wordsTotal, stampGift, wordGift, grassStep, GRASS, grade, pickByGrade, bodySize, GRADE_WEIGHTS, GRADE_LABELS, EARLY_FAVORITES, EARLY_FAVORITES_CHANCE, GIFT_GRADE_WEIGHTS, shuffle, STAMPS_PER_GIFT: 5, WORDS_PER_GIFT: 5,
    NEW_YARD_KEY_COSTS, GENERATION_YARDS, YARD_KEY_COSTS, YARD_SNOW_AT, YARD_KEY_EVERY, yardKeysEarned, yardKeySpending, yardKeysSpent, openYard, mergeYardProgress,
    FURNITURE, YARD_EXPANSIONS, YARD_BASE, yardGeneration, yardAvailable, yardOpened, yardStage, yardSize, expansionOffer, stars, awardWord, awardPractice, buyFurniture, furnitureCells, footprint, furnitureFits, moveFurniture, mergeFurniture };
  Object.assign(root.GameRules, { nameMatches, BUILD_START, buildDone, buildPress, buildUndo, buildLetter, PLAY_LIMIT_MAX, PLAY_MINUTE_MS, validPlayLimitAmount, playLimitUsed, playLimitReached, playTimeLeft, jumpRunLocked, playTimeDelta, recordPlayCatch, recordPlayTime, mergePlayLimit, captureProgress });
})(window);
