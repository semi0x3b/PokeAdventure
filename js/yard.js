// 내 마당: 잡은 포켓몬을 10마리까지 풀어 두고 노는 도트 장면.
// 바닥·나무·울타리는 Ninja Adventure(CC0) 16px 타일을 정수배로 키워 캔버스에 한 번 그리고,
// 포켓몬은 필드 동행과 같은 외부 원본 픽셀 걷기 시트로 requestAnimationFrame 하나에서 움직인다.
(function (global) {
  'use strict';

  const LIMIT = 10;
  const SOURCE_TILE = 16;
  const BERRY_LIMIT = 5; // 땅에 한꺼번에 놓을 수 있는 먹이 수
  const MEAL_LIMIT = 10; // 마당에 한 번 들어가 있는 동안 놓을 수 있는 먹이 수
  const TOUCH = 52; // tokens.css 의 --touch 와 같은 값(모서리 버튼 높이)
  const DOUBLE_TAP_MS = 350; // 창이 바뀐 뒤 이 안에 들어온 누르기는 같은 손가락의 두 번째 누르기로 본다

  // ---------- 마당 여러 개 ----------

  // 마당은 여러 개를 모으는 구조(lat 기획 「테마 마당」: 고정 크기·각 10마리·N개 보유). 기본 풀밭 마당은 옛 저장 칸 yard 를 그대로 쓰고,
  // 다른 마당은 yards[id] 에 따로 저장한다. 옛 기록에는 같은 포켓몬이 여러 마당에 있을 수 있다.
  // 여는 규칙(2026-11-19 사용자 「처음 열리는 마을은 눈의 마을로 해주고 이후는 본인들이 열 수 있게」):
  // 풀밭 마당은 처음부터, 눈의 마을은 포켓몬 SNOW_AT 마리에 저절로 열린다. 그 뒤 KEY_EVERY 마리마다 마당 열쇠 하나를 받고,
  // 아이가 목록에서 열고 싶은 마을을 고른다. 연 마을과 실제 가격을 함께 저장한다(js/core.js).
  const rules = global.GameRules;
  const { YARD_SNOW_AT: SNOW_AT, YARD_KEY_EVERY: KEY_EVERY, YARD_KEY_COSTS, openYard: openTheme } = rules;
  // 모양: 바닥(floor 시트 블록)·나무·덤불·꽃·작은 풀·날리는 것(particles)·소품(props: img/yard/props-<id>.png 의 32px 칸 수).
  // 소품 도트는 GPT 이미지 생성(docs/art/yard-props-*)으로 이 묶음 그림체에 맞춰 만들고 tools/pixel-props.py 로 32px 격자에 되돌렸다(img/yard/LICENSE.txt).
  // 2026-11-19 「여아 남아 모두 좋아할 수 있게」·「픽셀로 만들어 다른 맵 그림체랑 맞게」.
  const THEMES = [
    { id: 'meadow', name: '풀밭 마당', fixed: true },
    { id: 'snow', name: '눈의 마을', fixed: true, props: 5 },
    { id: 'forest', name: '숲 마을', props: 6 },
    { id: 'sea', name: '바다 마을', props: 6 },
    { id: 'doll', name: '인형 마을', props: 6 },
    { id: 'robot', name: '로봇 마을', props: 6 },
    { id: 'car', name: '자동차 마을', props: 6 },
    { id: 'dino', name: '공룡 마을', props: 6 },
    { id: 'sweets', name: '과자 마을', props: 6 },
    { id: 'cherry', name: '벚꽃 마을', props: 6 },
    { id: 'space', name: '우주 마을', props: 6 },
    { id: 'gem', name: '보석 동굴', props: 6 },
    { id: 'desert', name: '사막 마을', props: 6 },
    { id: 'autumn', name: '단풍 마을', props: 6 },
    { id: 'flower', name: '꽃밭 마을', props: 6 },
    { id: 'pond', name: '연못 마을' },
    { id: 'harbor', name: '작은 항구' },
    { id: 'train', name: '기차 마을' },
    { id: 'cloud', name: '구름 마을' },
    ...Object.entries(rules.GENERATION_YARDS).map(([id, item]) => ({ id, name: item.name }))
  ];
  const CHOOSABLE = THEMES.filter(item => !item.fixed).map(item => item.id);
  const PROP_SIZE = 32;
  function propSheet(id) { return theme(id).props ? `img/yard/props-${theme(id).id}.png` : ''; }
  function theme(id) { return THEMES.find(item => item.id === id) || THEMES[0]; }
  function caughtCount(state) { return Array.isArray(state?.caught) ? state.caught.length : 0; }
  // 지금까지 받은 마당 열쇠 수(눈의 마을 뒤 KEY_EVERY 마리마다 하나)와 아직 안 쓴 열쇠.
  function keysEarned(state) { return rules.yardKeysEarned(caughtCount(state)); }
  function keysLeft(state) { return Math.max(0, keysEarned(state) - rules.yardKeysSpent(state)); }
  function themeOpen(id, state) {
    return Boolean(rules.yardOpened({ caught: [], ...state }, theme(id).id));
  }
  // 다음 열쇠(눈의 마을 전이면 눈의 마을)까지 더 잡아야 하는 수.
  function nextUnlockIn(state) {
    const count = caughtCount(state);
    if (count < SNOW_AT) return SNOW_AT - count;
    return KEY_EVERY - ((count - SNOW_AT) % KEY_EVERY);
  }
  // 잡은 수가 before → after 로 늘 때 새로 열린 것: 'snow'(눈의 마을) 또는 'key'(열쇠 하나 더). 축하 카드에 쓴다.
  function unlocksBetween(before, after) {
    const events = [];
    if (before < SNOW_AT && after >= SNOW_AT) events.push('snow');
    const was = rules.yardKeysEarned(before);
    const now = rules.yardKeysEarned(after);
    for (let index = was; index < now; index++) events.push('key');
    return events;
  }
  // 「열까?」 창에 보일 열쇠 수: 지금 가진 수, 열면 남는 수, 모자라면 몇 마리 더 잡아야 받는지.
  function keyStatus(state, id) {
    const have = keysLeft(state);
    const need = YARD_KEY_COSTS[id];
    const target = SNOW_AT + KEY_EVERY * (rules.yardKeysSpent(state) + need);
    return { have, need, remaining: Math.max(0, have - need), missing: Math.max(0, need - have), more: Math.max(0, target - caughtCount(state)) };
  }
  function openThemes(state) {
    return THEMES.filter(item => themeOpen(item.id, state));
  }
  // 열린 마을을 위로, 잠긴 마을은 낮은 열쇠값부터. 같은 가격에서는 기존 마을 뒤에 새 마을을 둔다.
  function sortedThemes(state) {
    const opened = openThemes(state);
    const locked = THEMES.filter(item => !opened.includes(item) && rules.yardAvailable(item.id, state));
    locked.sort((a, b) => (YARD_KEY_COSTS[a.id] ?? 0) - (YARD_KEY_COSTS[b.id] ?? 0));
    return [...opened, ...locked];
  }
  function adjacentThemes(state, id) {
    const opened = openThemes(state);
    const index = opened.findIndex(item => item.id === id);
    if (index < 0) return { previous: null, next: null };
    return { previous: opened[index - 1] ?? null, next: opened[index + 1] ?? null };
  }
  // 저장할 때 쓸 바꿈 조각(풀밭 마당은 yard, 나머지는 yards 안 한 칸).
  function yardPatch(state, id, ids) {
    if (theme(id).id === 'meadow') return { yard: ids };
    return { yards: { ...(state?.yards || {}), [theme(id).id]: ids } };
  }

  // ---------- 저장된 마당 목록 ----------

  // 풀밭 마당은 저장된 목록이 없으면(처음 열었을 때) 모험 파트너부터 잡은 포켓몬을 10마리까지 보여 준다. 저장은 고를 때 처음 한다.
  // 다른 마당은 처음엔 비어 있다.
  function yardIds(state, themeId = 'meadow') {
    const caught = Array.isArray(state?.caught) ? state.caught : [];
    const caughtSet = new Set(caught);
    const limit = rules.yardSize(state || {}, themeId).capacity;
    if (theme(themeId).id !== 'meadow') {
      const saved = state?.yards?.[theme(themeId).id];
      return Array.isArray(saved) ? [...new Set(saved)].filter(id => caughtSet.has(id)).slice(0, limit) : [];
    }
    if (Array.isArray(state?.yard)) {
      return [...new Set(state.yard)].filter(id => caughtSet.has(id)).slice(0, limit);
    }
    const party = Array.isArray(state?.companions) ? state.companions : (state?.companion ? [state.companion] : []);
    return [...new Set([...party, ...caught])].filter(id => caughtSet.has(id)).slice(0, limit);
  }

  // 옛 기록에 여러 마당이 있으면 지금 마당, 다른 열린 마당, 잠긴 마당 순으로 보여 준다.
  function pickerState(state, themeId) {
    const here = theme(themeId);
    const ids = yardIds(state, here.id);
    const active = new Set(ids);
    const locations = new Map(ids.map(id => [id, [here]]));
    for (const item of sortedThemes(state)) {
      if (item.id === here.id) continue;
      for (const id of yardIds(state, item.id)) {
        const yards = locations.get(id) || [];
        yards.push(item);
        locations.set(id, yards);
      }
    }
    const caught = Array.isArray(state?.caught) ? state.caught : [];
    const choices = new Map();
    for (const id of caught) {
      const inYard = active.has(id);
      const yards = locations.get(id) || [];
      const destination = inYard ? null : (yards[0]?.id ?? null);
      choices.set(id, { inYard, where: yards.map(item => item.name), destination });
    }
    return { ids, choices };
  }

  function pickerPokemon(pokemonList, choices) {
    const available = [];
    const elsewhere = [];
    for (const pokemon of pokemonList) {
      const choice = choices.get(pokemon.id);
      if (!choice) continue;
      (choice.destination ? elsewhere : available).push(pokemon);
    }
    return [...available, ...elsewhere];
  }

  // 다른 마당에만 있는 친구를 고르면 배치 대신 방문할 마당을 돌려준다.
  function toggleYard(state, themeId, id) {
    const { ids, choices } = pickerState(state, themeId);
    const choice = choices.get(id);
    if (!choice) return { ids, result: 'invalid' };
    if (choice.destination) return { ids, result: 'visit', destination: choice.destination };
    if (choice.inYard) return { ids: ids.filter(other => other !== id), result: 'removed' };
    if (ids.length >= rules.yardSize(state, themeId).capacity) return { ids, result: 'full' };
    return { ids: [...ids, id], result: 'added' };
  }

  // 다른 열린 마당의 친구(id)와 이 마당 친구(otherId)의 자리를 바꾼다. 이 마당이 비었으면 otherId 없이 데려오기만 한다.
  // 저장할 조각 하나에 두 마당을 함께 담는다. 그새 기록이 바뀌어 할 수 없으면(이미 여기 있음·마을이 잠김·여기 친구가 빠짐) null.
  // 옛 기록에서 두 친구가 또 다른 마당에도 있었으면 거기서는 뺀다 — 바꾼 뒤에는 저마다 한 마당에만 있다.
  function swapYards(state, themeId, id, otherId = null) {
    const { ids, result, destination } = toggleYard(state, themeId, id);
    if (result !== 'visit' || !themeOpen(destination, state)) return null;
    const possible = otherId === null ? ids.length === 0 : ids.includes(otherId);
    if (!possible) return null;
    const here = theme(themeId).id;
    const arriving = { [here]: id, [destination]: otherId };
    const lists = { ...state.yards, [here]: ids, [destination]: yardIds(state, destination), meadow: yardIds(state) };
    const moved = Object.entries(lists).map(([key, list]) => {
      const newcomer = arriving[key] ?? null;
      const replaced = list.map(other => other === id || other === otherId ? newcomer : other);
      return [key, [...new Set([...replaced, newcomer])].filter(other => other !== null)];
    });
    const { meadow, ...yards } = Object.fromEntries(moved);
    return { patch: { yard: meadow, yards }, destination };
  }

  // ---------- 크기·배율 ----------

  // 타일 배율은 정수(2~4)만 쓴다. 화면의 짧은 변에 16px 타일이 8칸쯤 들어가게 고른다.
  function tileScale(width, height) {
    const shorter = Math.min(width, height);
    return Math.max(2, Math.min(4, Math.round(shorter / (SOURCE_TILE * 8))));
  }

  // 마당 포켓몬은 모두 같은 배율로 그린다(타일 배율보다 한 단계 작게: 아이패드 3배, 폰 2배). 도트 한 칸 크기가 모두 같아
  // 그림이 큰 포켓몬은 크게, 작은 포켓몬은 작게 보인다(2026-12-13 세미 님이 고른 시안 3안, docs/qa/pixel-pokemon-size).
  // 전에는 포켓몬마다 날개를 다 편 장면의 가장 긴 변이 키에 비례한 크기가 되게 배율을 따로 골라, 파이어처럼 날개 큰 포켓몬만 도트가 작았다.
  function pokemonScale(layout) {
    return Math.max(1, layout.scale - 1);
  }

  // 발(그릴 때 기준점)에서 그림이 왼쪽·오른쪽·위·아래로 가장 멀리 나가는 거리(도트). 걷기·서 있기 모든 장면을 합친다.
  // mode('walk'|'idle')와 row(보는 쪽 줄)를 주면 그 자세의 장면만 합친다(누르는 상자·이름표 자리).
  // 장면 정보가 빠진 칸은 그릴 때(companion.js animationFor)와 같은 기본값으로 센다. 시트 정보가 없으면 null.
  function spriteReach(data, id, mode = null, row = null) {
    const reach = { left: 0, right: 0, up: 0, down: 0 };
    let found = false;
    for (const motion of mode ? [data?.[mode]] : [data?.walk, data?.idle]) {
      const frameWidth = motion?.frameWidth;
      const frameHeight = motion?.frameHeight;
      if (!(frameWidth > 0) || !(frameHeight > 0)) continue;
      const rows = Array.isArray(motion.frameGeometry) && motion.frameGeometry.length ? motion.frameGeometry : [[null]];
      const picked = row === null ? rows : [rows[row] || rows[0]];
      for (const frames of picked) {
        for (const geometry of Array.isArray(frames) && frames.length ? frames : [null]) {
          const hasBounds = Array.isArray(geometry?.bounds) && geometry.bounds.length >= 4 && geometry.bounds.every(Number.isFinite);
          const hasGround = Array.isArray(geometry?.ground) && geometry.ground.length >= 2 && geometry.ground.every(Number.isFinite);
          const [boundsX, boundsY, boundsWidth, boundsHeight] = hasBounds ? geometry.bounds : [0, 0, frameWidth, frameHeight];
          const ground = hasGround ? geometry.ground : [frameWidth / 2, frameHeight * .8];
          // 피카츄는 꼬리 때문에 발 기준점이 몸 가운데에서 벗어나 몸 가운데로 맞춘다(drawActor 와 같은 기준).
          const anchorX = id === 25 && Array.isArray(geometry?.body) && Number.isFinite(geometry.body[0]) ? geometry.body[0] : ground[0];
          reach.left = Math.max(reach.left, anchorX - boundsX);
          reach.right = Math.max(reach.right, boundsX + boundsWidth - anchorX);
          reach.up = Math.max(reach.up, ground[1] - boundsY);
          reach.down = Math.max(reach.down, boundsY + boundsHeight - ground[1]);
          found = true;
        }
      }
    }
    return found ? reach : null;
  }
  // 도트 거리(spriteReach)를 발 기준 px 상자로.
  function reachBox(reach, scale) {
    return { left: -reach.left * scale, right: reach.right * scale, top: -reach.up * scale, bottom: reach.down * scale };
  }

  // 화면 크기와 기기 안전 여백으로 타일 크기·울타리 줄·포켓몬이 걸을 수 있는 칸을 정한다.
  function yardLayout(width, height, safe = {}) {
    const top = safe.top || 0;
    const right = safe.right || 0;
    const bottom = safe.bottom || 0;
    const left = safe.left || 0;
    const scale = tileScale(width, height);
    const tile = SOURCE_TILE * scale;
    // 울타리는 위쪽 모서리 버튼 줄 아래 끝에 걸치게 둔다(버튼 뒤에는 나무만 보인다).
    const fenceY = Math.round(Math.max(tile * .75, top + TOUCH + 8 - tile * .6));
    const walk = {
      left: Math.round(left + tile * .9),
      right: Math.round(width - right - tile * .9),
      top: Math.round(fenceY + tile * 1.25),
      bottom: Math.round(height - bottom - tile * .4)
    };
    if (walk.bottom - walk.top < tile) walk.bottom = walk.top + tile;
    // inside: 포켓몬 그림이 다 보여야 하는 화면 범위(위쪽은 모서리 버튼 줄 아래 끝, 아래쪽은 안전영역 위 끝).
    const inside = { left, right: width - right, top: top + TOUCH + 8, bottom: height - bottom };
    return { width, height, scale, tile, fenceY, walk, inside, pokemonSize: Math.round(tile * 1.35) };
  }

  // 그림 상자(발 기준 px)가 화면 안에 다 보이는 발 자리 범위. 걷는 칸(layout.walk)보다 넓어지지는 않는다.
  // 도트 배율이 같아진 뒤(pokemonScale) 날개 넓은 포켓몬은 가장자리에서 화면 밖으로, 키 큰 포켓몬은 위쪽 버튼 줄 뒤로 나갔다.
  function standRoom(layout, box) {
    const walk = layout.walk;
    const room = {
      left: Math.max(walk.left, layout.inside.left - box.left),
      right: Math.min(walk.right, layout.inside.right - box.right),
      top: Math.max(walk.top, layout.inside.top - box.top),
      bottom: walk.bottom
    };
    // 그림이 걷는 칸보다 크면(좁은 구름 마을의 큰 포켓몬) 칸 가운데·아래 끝에 세운다.
    if (room.left > room.right) room.left = room.right = (walk.left + walk.right) / 2;
    if (room.top > room.bottom) room.top = room.bottom;
    return room;
  }

  function clampPoint(point, bounds) {
    return {
      x: Math.max(bounds.left, Math.min(bounds.right, point.x)),
      y: Math.max(bounds.top, Math.min(bounds.bottom, point.y))
    };
  }

  // ---------- 움직임(순수 함수) ----------

  function randomPoint(bounds, random) {
    return {
      x: bounds.left + random() * (bounds.right - bounds.left),
      y: bounds.top + random() * (bounds.bottom - bounds.top)
    };
  }

  // 발 자리 a·b 에 선 두 그림 상자(발 기준 px)가 겹친 넓이. 상자가 없는 쪽이 있으면 0.
  function boxOverlap(a, boxA, b, boxB) {
    if (!boxA || !boxB) return 0;
    const width = Math.min(a.x + boxA.right, b.x + boxB.right) - Math.max(a.x + boxA.left, b.x + boxB.left);
    const height = Math.min(a.y + boxA.bottom, b.y + boxB.bottom) - Math.max(a.y + boxA.top, b.y + boxB.top);
    return width > 0 && height > 0 ? width * height : 0;
  }

  // 설 자리를 tries 번 뽑아 고른다(처음 놓을 때·새 목적지).
  // 1) 다른 포켓몬과 그림 상자(box·other.box)가 겹치지 않는 자리를 먼저 고른다. tries 번 안에 그런 자리가 안 뽑히면 나올 때까지
  //    SPOT_TRIES_MAX 번까지 더 뽑고, 그래도 없을 때만 겹친 넓이가 가장 작은 자리로 겹침을 허용한다.
  // 2) 안 겹치는 자리가 여럿이면 다른 포켓몬 그림과의 사이(가운데 거리 − 두 반폭)가 가장 넓은 자리.
  // allowed 가 있으면 그 자리(모서리 버튼 밑이 아닌 곳)만 고른다. 뽑은 자리가 모두 안 되면 처음 뽑은 자리.
  // 도트 배율이 같아진 뒤 가운데 거리만 재서는 날개 넓은·키 큰 포켓몬끼리 쉬는 자리가 포개졌다(2026-12-13).
  // 처음부터 많이 뽑아 사이가 가장 넓은 자리만 고르면 늘 자기가 비운 자리 근처라 마당을 돌아다니지 않는다 — 넉넉히 뽑는 것은 빈 자리를 못 찾았을 때만.
  const SPOT_TRIES_MAX = 60;
  function freeSpot(bounds, others, random, tries = 10, allowed = null, box = null) {
    const half = box ? (box.right - box.left) / 2 : 0;
    let best = randomPoint(bounds, random);
    let bestOverlap = Infinity;
    let bestDistance = -Infinity;
    for (let attempt = 0; attempt < Math.max(tries, SPOT_TRIES_MAX); attempt++) {
      if (attempt >= tries && bestOverlap === 0) break;
      const candidate = randomPoint(bounds, random);
      if (allowed && !allowed(candidate)) continue;
      let overlap = 0;
      let nearest = Infinity;
      for (const other of others) {
        overlap += boxOverlap(candidate, box, other, other.box);
        const otherHalf = other.box ? (other.box.right - other.box.left) / 2 : 0;
        nearest = Math.min(nearest, Math.hypot(candidate.x - other.x, candidate.y - other.y) - half - otherHalf);
      }
      if (overlap < bestOverlap || (overlap === bestOverlap && nearest > bestDistance)) {
        best = candidate;
        bestOverlap = overlap;
        bestDistance = nearest;
      }
    }
    return best;
  }

  // 가까운 포켓몬에게서 밀어내는 방향(겹칠수록 크다). 여러 마리면 합친다.
  // 떨어질 거리는 포켓몬 크기를 따른다(half·tall: 지금 자세의 그림 반폭·키 px, 없으면 0). 옆으로는 radius 와 두 반폭 합의
  // BODY_SPACING 배 중 큰 쪽, 위아래로는 radius/1.6(위아래로는 덜 떨어져도 겹쳐 보이지 않는다)과 앞에 선(아래쪽) 포켓몬 키의
  // TALL_SPACING 배 중 큰 쪽 — 도트 배율이 같아진 뒤 큰 포켓몬이 뒤에 선 작은 포켓몬을 가리지 않게.
  const BODY_SPACING = .85;
  const TALL_SPACING = .7;
  function avoidance(self, others, radius) {
    let pushX = 0;
    let pushY = 0;
    for (const other of others) {
      if (other === self) continue;
      const front = self.y > other.y ? self : other;
      const roomX = Math.max(radius, ((self.half || 0) + (other.half || 0)) * BODY_SPACING);
      const roomY = Math.max(radius / 1.6, (front.tall || 0) * TALL_SPACING);
      const dx = (self.x - other.x) / roomX;
      const dy = (self.y - other.y) / roomY;
      const distance = Math.hypot(dx, dy); // 1이면 딱 떨어질 거리
      if (distance >= 1) continue;
      if (distance < .001) {
        pushX += self.id > other.id ? 1 : -1;
        continue;
      }
      // 밀어내기 + 옆걸음(진행 방향의 오른쪽). 마주 걸어도 서로 반대쪽 옆으로 비켜 지나간다.
      const strength = 1 - distance;
      const awayX = dx / distance;
      const awayY = dy / distance;
      pushX += (awayX - awayY * .8) * strength;
      pushY += (awayY + awayX * .8) * strength;
    }
    return { x: pushX, y: pushY };
  }

  // 움직이는 쪽으로 4방향(앞·뒤·왼쪽·오른쪽)을 정한다. 거의 안 움직이면 이전 방향을 유지한다.
  function directionFor(dx, dy, previous = 'front') {
    if (Math.abs(dx) < .01 && Math.abs(dy) < .01) return previous;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'front' : 'back';
  }

  // 서서 두리번거릴 때 볼 쪽. 얼굴이 보이게 뒤돌기는 넣지 않는다(뒷모습은 위로 걸어갈 때만).
  const LOOK_AROUND = ['front', 'left', 'right', 'front'];

  // 한 마리를 dt초만큼 움직인다. 걷기 → 도착하면 잠깐 서서 두리번 → 새 목적지로 걷기.
  // 반환값: 이번에 일어난 일('arrived' | 'look' | null). 화면 효과는 부르는 쪽이 붙인다.
  function stepActor(actor, others, dt, bounds, random, options = {}) {
    const speed = options.speed || 40;
    const radius = options.radius || 40;
    actor.clock += dt;
    if (actor.mode === 'idle') {
      actor.wait -= dt;
      // 서 있는데 다른 포켓몬과 겹쳐 있으면 기다리지 않고 비어 있는 곳으로 옮겨 간다.
      const crowd = avoidance(actor, others, radius);
      if (Math.hypot(crowd.x, crowd.y) > .55) actor.wait = 0;
      if (actor.wait > 0) {
        if (random() < dt * .7) {
          actor.dir = LOOK_AROUND[Math.floor(random() * LOOK_AROUND.length)];
          return 'look';
        }
        return null;
      }
      // 걷고 있는 포켓몬은 가서 쉴 자리(목적지)를 차지한 것으로 본다.
      const taken = others.filter(other => other !== actor).map(other => other.target ? { ...other.target, box: other.box } : other);
      actor.target = freeSpot(bounds, taken, random, 12, options.allowed, actor.box);
      actor.mode = 'walk';
      actor.boost = 1;
    }
    const goal = actor.target || actor;
    const toGoalX = goal.x - actor.x;
    const toGoalY = goal.y - actor.y;
    const distance = Math.hypot(toGoalX, toGoalY);
    if (distance < 3) {
      actor.mode = 'idle';
      actor.wait = 1.4 + random() * 3;
      actor.target = null;
      const wasCalled = actor.boost > 1;
      actor.boost = 1;
      return wasCalled ? 'arrived' : null;
    }
    const push = avoidance(actor, others, radius);
    const step = speed * (actor.boost || 1) * dt;
    const moveX = toGoalX / distance + push.x * 1.4;
    const moveY = toGoalY / distance + push.y * 1.4;
    const length = Math.hypot(moveX, moveY) || 1;
    const next = clampPoint({ x: actor.x + moveX / length * Math.min(step, distance), y: actor.y + moveY / length * Math.min(step, distance) }, bounds);
    actor.dir = directionFor(toGoalX, toGoalY, actor.dir);
    actor.x = next.x;
    actor.y = next.y;
    return null;
  }

  // 마당 빈 곳을 누르면 가까운 몇 마리가 그 둘레로 모인다(서로 겹치지 않게 둥글게).
  function gatherTargets(point, actors, count, spacing, bounds) {
    const nearest = [...actors]
      .sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))
      .slice(0, count);
    return nearest.map((actor, index) => {
      const angle = Math.PI / 2 + index * (Math.PI * 2 / Math.max(1, nearest.length));
      const ring = nearest.length > 1 ? spacing : 0;
      return { actor, target: clampPoint({ x: point.x + Math.cos(angle) * ring, y: point.y + Math.sin(angle) * ring * .6 }, bounds) };
    });
  }

  // ---------- 멘트 ----------

  const LINES = {
    enter: ['마당에 왔다!', '다들 신나게 놀고 있어!', '오늘도 같이 놀자!', '바람이 살랑살랑 불어!', '모두 반가워!'],
    pet: ['기분 좋대!', '폴짝폴짝!', '간질간질 좋아!', '또 놀아 줘!', '우리 친구 최고!'],
    call: ['이리 와!', '모두 모여라!', '여기야 여기!', '누가 먼저 올까?', '같이 달려 보자!'],
    add: ['새 친구가 놀러 왔어!', '어서 와, 반가워!', '마당이 북적북적!', '같이 놀자!'],
    remove: ['잠깐 쉬러 갔어!', '다음에 또 놀자!', '안녕, 또 만나!', '푹 쉬고 와!'],
    full: ['마당이 꽉 찼어!', '열 마리가 다 모였어!', '더는 못 들어와!', '한 마리를 빼면 들어올 수 있어!'],
    empty: ['친구를 데려와 볼까?', '마당이 텅 비었어!', '누구랑 놀까?', '포켓몬을 불러 보자!'],
    feedOn: ['땅을 눌러 라즈베리를 놓자!', '어디에 놓을까?'],
    feedOff: ['먹이 주기 끝!', '배불리 먹었대!'],
    feedFull: ['먹이가 벌써 많아!', '다 먹고 나면 또 주자!'],
    enterSnow: ['눈의 마을에 왔다!', '하얀 눈이 펑펑!', '눈사람 만들자!', '발이 시려워도 신나!'],
    eat: ['냠냠 맛있다!', '라즈베리 최고!', '고마워, 맛있어!', '배가 든든해!'],
    mealsGone: ['배불러! 다른 데 놀다 오면 또 먹을래!'],
    jumpLocked: ['달리기는 쉬는 날이야. 포켓몬을 만나러 가자!']
  };

  // 상황에 맞는 멘트 하나. 바로 전에 한 말은 다시 고르지 않는다.
  function pickLine(kind, previous, random = Math.random) {
    const lines = LINES[kind] || [];
    const choices = lines.length > 1 ? lines.filter(line => line !== previous) : lines;
    return choices[Math.floor(random() * choices.length)] || '';
  }

  // 이 마당에서 더 줄 수 있는 먹이({ theme, left }). 화면이 바뀔 때마다 지금 것을 넘겨 다음 것을 받는다(game.js setScreen).
  // 꾸미기는 같은 마당이 이어지는 것이라 그대로 두고, 다른 마당·다른 화면에 다녀오면 새로 센다. 저장하지 않는다.
  function mealsFor(current, screen, themeId) {
    if (screen === 'furniture') return current;
    if (screen !== 'yard') return null;
    return current?.theme === themeId ? current : { theme: themeId, left: MEAL_LIMIT };
  }
  // 먹이를 하나 놓을 수 있으면 남은 수를 줄이고 'ok'. 땅에 꽉 차서 못 놓은 것은 세지 않는다.
  function serveMeal(meals, onGround) {
    if (meals.left <= 0) return 'mealsGone';
    if (onGround >= BERRY_LIMIT) return 'feedFull';
    meals.left--;
    return 'ok';
  }

  // ---------- 바닥 그리기 ----------

  const TILE_IMAGES = {
    floor: 'img/yard/tileset-floor.png',
    nature: 'img/yard/tileset-nature.png',
    house: 'img/yard/tileset-house.png',
    detail: 'img/yard/tileset-floor-detail.png'
  };
  // 그림 안 위치(원본 16px 칸 단위 또는 px). [시트, x, y, 너비, 높이] — 모두 원본 픽셀.
  const PIECES = {
    grass: ['floor', 0, 192, 16, 16],
    grassMarks: [['floor', 16, 192], ['floor', 32, 192], ['floor', 48, 192], ['floor', 64, 192], ['floor', 32, 176], ['floor', 48, 176]],
    // 흙밭 9칸: [위·가운데·아래][왼쪽·가운데·오른쪽]
    dirt: {
      top: { left: [0, 112], middle: [16, 112], right: [32, 112] },
      middle: { left: [0, 128], middle: [16, 128], right: [32, 128] },
      bottom: { left: [0, 144], middle: [16, 144], right: [32, 144] }
    },
    dirtDetails: [[0, 176], [16, 176]],
    fence: ['house', 176, 80, 16, 16],
    trees: [['nature', 0, 0, 32, 32], ['nature', 224, 0, 32, 32], ['nature', 256, 0, 32, 32], ['nature', 32, 0, 32, 32], ['nature', 288, 0, 32, 32]],
    bigTrees: [['nature', 0, 288, 48, 48], ['nature', 48, 288, 48, 48]],
    bushes: [['nature', 0, 160, 16, 16], ['nature', 16, 160, 16, 16], ['nature', 32, 160, 16, 16]],
    flowers: [['nature', 0, 176, 16, 16], ['nature', 48, 176, 16, 16], ['nature', 96, 176, 16, 16], ['nature', 32, 176, 16, 16], ['detail', 80, 32, 16, 16]],
    tufts: [['detail', 0, 32, 16, 16], ['detail', 16, 32, 16, 16], ['detail', 32, 32, 16, 16], ['detail', 96, 32, 16, 16]]
  };

  // 다른 마을의 바닥: TilesetFloor 는 16px 칸으로 [열, 줄] 블록이 4×2 개다. 블록마다 왼쪽 위 3×3 이 웅덩이(9칸 이어 붙이기),
  // 5줄 아래가 민 바닥. 열 0 은 모래·풀·눈·얼음, 열 11 은 분홍·짙은 풀·갈색·주황 블록.
  const tile16 = (column, row) => [column * 16, row * 16];
  function nineSlice(column, row) {
    const at = (dx, dy) => tile16(column + dx, row + dy);
    return {
      top: { left: at(0, 0), middle: at(1, 0), right: at(2, 0) },
      middle: { left: at(0, 1), middle: at(1, 1), right: at(2, 1) },
      bottom: { left: at(0, 2), middle: at(1, 2), right: at(2, 2) }
    };
  }
  function floorOf(plain, marks, rate) { return { grass: ['floor', ...tile16(...plain), 16, 16], grassMarks: marks.map(mark => ['floor', ...tile16(...mark)]), markRate: rate }; }
  const FLOORS = {
    sand: floorOf([1, 1], [[1, 4], [0, 4]], .04),
    sandDark: floorOf([0, 5], [[1, 5], [2, 5], [3, 5], [4, 5]], .2),
    pinkDark: floorOf([11, 5], [[12, 5], [13, 5], [14, 5]], .18),
    darkGrass: floorOf([11, 12], [[12, 12], [13, 12], [14, 12], [15, 12]], .22),
    brown: floorOf([11, 19], [[12, 19], [13, 19], [14, 19]], .18),
    snow: floorOf([3, 18], [[0, 18], [1, 18]], .06)
  };
  const NATURE = {
    green: ['nature', 0, 0, 32, 32], pine: ['nature', 32, 0, 32, 32], dead: ['nature', 64, 0, 32, 32], roots: ['nature', 96, 0, 32, 32],
    snowPine: ['nature', 160, 0, 32, 32], snowPineGreen: ['nature', 128, 0, 32, 32], white: ['nature', 192, 0, 32, 32], pink: ['nature', 224, 0, 32, 32],
    green2: ['nature', 256, 0, 32, 32], green3: ['nature', 288, 0, 32, 32],
    bigPink: ['nature', 0, 288, 48, 48], bigGreen: ['nature', 48, 288, 48, 48], bigWhite: ['nature', 96, 288, 48, 48], bigOrange: ['nature', 144, 288, 48, 48],
    brownRock: ['nature', 208, 128, 32, 32], greyRock: ['nature', 256, 128, 32, 32], stump: ['nature', 0, 128, 32, 32], stumpOrange: ['nature', 32, 128, 32, 32],
    sunflower: ['nature', 0, 176, 16, 16], sunflower2: ['nature', 16, 176, 16, 16], clover: ['nature', 32, 176, 16, 16], redFlower: ['nature', 48, 176, 16, 16], whiteFlower: ['nature', 96, 176, 16, 16],
    bush1: ['nature', 0, 160, 16, 16], bush2: ['nature', 16, 160, 16, 16], bush3: ['nature', 32, 160, 16, 16],
    snowRock: ['nature', 64, 192, 16, 16], snowBall: ['nature', 80, 192, 16, 16], tealRock: ['nature', 112, 192, 16, 16], snowTeal: ['nature', 144, 192, 16, 16], snowPile: ['nature', 160, 192, 16, 16],
    frost1: ['nature', 128, 208, 16, 16], frost2: ['nature', 144, 208, 16, 16], snowBall2: ['nature', 160, 208, 16, 16], greyBall: ['nature', 176, 208, 16, 16],
    crystalOrange: ['nature', 0, 224, 16, 16], crystalTeal: ['nature', 16, 224, 16, 16], crystalPink: ['nature', 32, 224, 16, 16], crystalGreen: ['nature', 48, 224, 16, 16],
    gemOrange: ['nature', 0, 240, 16, 16], gemTeal: ['nature', 16, 240, 16, 16], gemPink: ['nature', 32, 240, 16, 16], gemGreen: ['nature', 48, 240, 16, 16],
    ore1: ['nature', 64, 224, 16, 16], ore2: ['nature', 80, 224, 16, 16], ore3: ['nature', 96, 224, 16, 16],
    leafOrange: ['nature', 192, 192, 16, 16], sprout: ['nature', 208, 192, 16, 16]
  };
  const pick = names => names.map(name => NATURE[name]);
  // 마을마다 풀밭 마당(PIECES)에서 바꾸는 것만 적는다. 판 그림(BOARDS)이 있는 마을은 이 모양을 그림을 못 받았을 때만 쓴다. patch: 웅덩이 9칸 위치(열, 줄), big: 웅덩이를 크게(바다·호수).
  const LOOKS = {
    snow: { floor: 'snow', patch: [0, 21], trees: ['snowPineGreen', 'snowPine', 'white'], big: ['bigWhite', 'bigWhite'], bushes: ['snowRock', 'snowBall', 'snowPile'], flowers: ['snowBall', 'snowBall2', 'snowTeal'], tufts: ['frost1', 'frost2'], particles: 'snow' },
    forest: { floor: 'darkGrass', patch: [11, 7], trees: ['pine', 'roots', 'green', 'pine'], big: ['bigGreen', 'bigGreen'], bushes: ['bush1', 'bush2', 'bush3'], flowers: ['clover', 'sprout', 'stump'], tufts: ['bush2'], particles: 'leaves' },
    sea: { floor: 'sand', patch: [0, 21], patchSize: 'big', patchFill: true, trees: ['green2', 'green3'], big: ['bigGreen', 'bigGreen'], bushes: ['tealRock', 'bush1'], flowers: ['tealRock', 'greyBall'], tufts: [], particles: 'none' },
    doll: { floor: 'pinkDark', patch: [11, 0], trees: ['pink', 'white'], big: ['bigPink', 'bigWhite'], bushes: ['bush1', 'bush2'], flowers: ['redFlower', 'whiteFlower', 'crystalPink'], tufts: ['clover'], particles: 'petals' },
    robot: { floor: 'brown', patch: [11, 14], trees: ['greyRock', 'brownRock'], big: ['bigGreen', 'bigGreen'], bushes: ['greyBall', 'tealRock'], flowers: ['ore1', 'ore2', 'ore3'], tufts: ['greyBall'], particles: 'none' },
    car: { floor: 'sandDark', patch: [0, 0], trees: ['green', 'green2'], big: ['bigGreen', 'bigOrange'], bushes: ['bush1', 'bush3'], flowers: ['greyBall'], tufts: ['sprout'], particles: 'none' },
    dino: { floor: 'darkGrass', patch: [11, 7], trees: ['roots', 'pine', 'brownRock'], big: ['bigGreen', 'bigGreen'], bushes: ['bush1', 'bush2', 'bush3'], flowers: ['sprout', 'clover', 'ore2'], tufts: ['bush2'], particles: 'leaves' },
    sweets: { floor: 'pinkDark', patch: [11, 0], trees: ['white', 'pink'], big: ['bigWhite', 'bigPink'], bushes: ['bush1'], flowers: ['gemPink', 'gemOrange', 'whiteFlower'], tufts: ['clover'], particles: 'petals' },
    cherry: { floor: 'grass', trees: ['pink', 'pink', 'white'], big: ['bigPink', 'bigPink'], bushes: ['bush1', 'bush2'], flowers: ['redFlower', 'whiteFlower', 'clover'], tufts: ['sprout'], particles: 'petals' },
    space: { floor: 'brown', patch: [11, 14], trees: ['greyRock', 'brownRock'], big: ['bigWhite', 'bigWhite'], bushes: ['greyBall', 'snowRock'], flowers: ['crystalTeal', 'gemTeal', 'greyBall'], tufts: ['ore1'], particles: 'stars' },
    gem: { floor: 'brown', patch: [11, 14], trees: ['brownRock', 'greyRock'], big: ['bigWhite', 'bigOrange'], bushes: ['greyBall', 'ore1'], flowers: ['crystalOrange', 'crystalTeal', 'crystalPink', 'crystalGreen', 'gemPink', 'gemTeal'], tufts: ['ore2', 'ore3'], particles: 'stars' },
    desert: { floor: 'sandDark', patch: [0, 0], trees: ['dead', 'brownRock'], big: ['bigOrange', 'bigOrange'], bushes: ['sprout', 'leafOrange'], flowers: ['ore2', 'leafOrange'], tufts: ['sprout'], particles: 'none' },
    autumn: { floor: 'grass', trees: ['dead', 'roots', 'stumpOrange'], big: ['bigOrange', 'bigOrange'], bushes: ['bush3', 'leafOrange'], flowers: ['leafOrange', 'redFlower', 'sprout'], tufts: ['leafOrange'], particles: 'leaves' },
    flower: { floor: 'grass', trees: ['green', 'pink', 'green3'], big: ['bigPink', 'bigGreen'], bushes: ['bush1', 'bush2'], flowers: ['sunflower', 'sunflower2', 'redFlower', 'whiteFlower'], tufts: ['clover'], flowerRate: .2, particles: 'petals' }
  };
  // 마을 바닥 판 그림(img/yard/board-<id>.png): 화면 전체 바닥·둘레를 마을 주제로 한 장에 그린 것.
  // 2026-11-29 사용자 「각 마을 배경들도 마을에 맞게 맞춰. 예를 들면 자동차 마을은 서킷 트랙」→「화면 전체 바닥을 주제로 다시」
  // ·「트랙 등이 세로로 길게 있어도」. 그림은 Codex 이미지 생성(docs/art/yard-boards-*) → tools/pixel-board.py 로 도트 격자에 되돌렸다.
  // 화면 크기에 맞추는 법은 25곳이 모두 같다(boardRegions): 가운데 그림은 자르지 않고, 남는 폭은 길·물건이 없는 세로 띠로, 남는 높이는 이음매가 맞는 줄로 되돌아가 채운다.
  // 전에는 짧은 주기를 되풀이하고 모자라면 가운데를 잘라 붙여, 길이 어긋나고 나무·쿠키·연못이 반쪽으로 줄지어 섰다(2026-12-19, docs/qa/yard-board-fit).
  // walls: 늘 화면 양 끝에 서는 나무·꽃밭의 폭(왼·오른), gaps: 남는 폭을 채울 띠 [시작, 끝)(왼·오른). 거울처럼 접어 이어 이음매가 없다(repeat 이면 주기 그대로).
  // gapRows: 길이 넓어 세로 전체가 빈 띠가 없는 마을은 이 줄들만 되풀이한다. crown: 위쪽 나무줄은 나무 사이에서 접는다(rows 까지).
  // loop: 화면이 그림보다 길면 둘째 줄에서 첫째 줄로 되돌아간다(wallLoops 는 양 끝 나무). skip: 화면이 until 보다 짧으면 이 줄들을 건너뛴다.
  // edge: 그림 밖을 채울 16도트 무늬의 시작 칸(왼·오른)과 줄(위·아래). landmarks: 마을을 알아보게 하는 물건의 상자 — 늘 통째로 보이게 배율을 정한다(boardView).
  // emblem: 달리기에서도 하나는 꼭 보일 물건(자리가 좁으면 배율을 줄인다). rise: 첫 물건 바로 위의 줄들 — 물건을 내리거나 올릴 때 접거나 뺀다.
  const BOARDS = {
    snow: { walls: [20, 22], gaps: [[22, 46], [90, 122]], loop: [76, 194], wallLoops: [[73, 179], [106, 171]], crown: { rows: 14, gaps: [[22, 46], [90, 122]] } },
    forest: { walls: [23, 24], gaps: [[97, 120], [97, 120]], loop: [102, 191], wallLoops: [[122, 160], [100, 154]], crown: { rows: 22, gaps: [[23, 57], [88, 121]] } },
    sea: { gaps: [[0, 72], [73, 145]], loop: [122, 185] },
    doll: { gaps: [[0, 29], [116, 145]], repeat: true, loop: [46, 181] },
    robot: { walls: [8, 8], gaps: [[8, 41], [105, 138]], repeat: true, loop: [68, 156], wallLoops: [[106, 193], [51, 168]] },
    // 둥근 서킷은 잘리면 길이 끊긴다. 곧은 구간만 늘이고 줄인다(boardSpans).
    car: { border: [48, 56, 48, 46], period: [48, 41] },
    dino: { walls: [24, 24], gaps: [[24, 54], [90, 121]], loop: [109, 179] },
    sweets: { walls: [8, 8], gaps: [[9, 28], [110, 137]], loop: [78, 192], wallLoops: [[105, 185], [93, 207]], crown: { rows: 36, gaps: [[2, 24], [122, 144]] } },
    cherry: { walls: [13, 14], gaps: [[13, 50], [98, 131]], gapRows: [[18, 59], [82, 116]], loop: [40, 152], wallLoops: [[124, 188], [59, 188]], crown: { rows: 18, gaps: [[13, 58], [82, 127]] } },
    space: { gaps: [[0, 62], [79, 145]], loop: [96, 152], once: [[24, 4, 40, 19, 58, 2], [99, 2, 122, 16, 40, 2]] },
    gem: { walls: [12, 13], gaps: [[13, 43], [99, 132]], loop: [23, 177], wallLoops: [[32, 163], [116, 151]], crown: { rows: 18, gaps: [[22, 48], [95, 116]] } },
    desert: { gaps: [[0, 54], [89, 145]], loop: [30, 217], skip: [118, 166], until: 240 },
    autumn: { walls: [13, 14], gaps: [[14, 52], [90, 131]], gapRows: [[86, 119], [128, 161]], loop: [68, 153], wallLoops: [[131, 174], [67, 154]], crown: { rows: 18, walls: [20, 19], gaps: [[20, 58], [82, 126]] } },
    flower: { walls: [24, 24], gaps: [[24, 60], [84, 121]], loop: [130, 208], wallLoops: [[133, 200], [135, 202]] },
    pond: { edge: [0, 144, 0, 240], landmarks: 'all', emblem: [[64, 37, 123, 106]] },
    harbor: { edge: [0, 144, 0, 240], landmarks: 'all', emblem: [[58, 50, 126, 86]] },
    train: { edge: [144, 144, 0, 240], landmarks: 'all' },
    // 구름 섬은 친구가 서는 땅이라 버튼 밑에 조금 들어가도 된다(underControls: landmarks 의 첫 상자).
    cloud: { edge: [0, 144, 0, 240], landmarks: [[23, 32, 140, 224]], underControls: true }
  };
  // 2~4세대 마을은 있는 마을 판을 바닥으로 쓰고 물건을 올린 그림이라 채우는 법도 그 마을과 같다(tools/pixel-furniture.py scene).
  Object.assign(BOARDS, {
    picnic: { ...BOARDS.flower, landmarks: [[30, 50, 57, 72], [30, 90, 55, 116], [89, 48, 119, 73]], emblem: [[89, 48, 119, 73], [30, 50, 57, 72]], rise: [38, 48] },
    treehouse: { ...BOARDS.forest, loop: [102, 191], landmarks: [[29, 39, 91, 101], [96, 84, 120, 108]], emblem: [[29, 39, 91, 101]], rise: [24, 39] },
    coral: { ...BOARDS.sea, landmarks: [[47, 86, 101, 134], [107, 89, 134, 113]], emblem: [[47, 86, 101, 134]], rise: [80, 86] },
    hotSpring: { ...BOARDS.pond, landmarks: [[50, 48, 110, 102], [115, 74, 141, 98]], emblem: [[50, 48, 110, 102]] },
    lantern: { ...BOARDS.cherry, loop: [87, 195], landmarks: [[26, 37, 49, 66], [92, 91, 115, 120], [22, 147, 45, 176]], emblem: [[26, 37, 49, 66], [92, 91, 115, 120], [22, 147, 45, 176]], rise: [19, 37] },
    observatory: { ...BOARDS.cloud, landmarks: [...BOARDS.cloud.landmarks, [54, 48, 110, 100]], emblem: [[54, 48, 110, 100]] }
  });
  // 판 그림의 크기와 그림 속 물건(js/data/yard-boards.js, tools/board-covers.py 가 만든다). boxes 는 물건의 상자, pieces 는 그 자리를 덮을 바닥 [바닥 x, y, 너비, 높이, 놓을 x, y].
  // 화면 끝·버튼·달리기 길에 걸리는 물건은 반쪽으로 남기지 않고 통째로 바닥이 된다.
  const ratioNow = () => Math.max(1, Math.min(3, global.devicePixelRatio || 1));
  // 노치 있는 폰은 이름 줄이 내려와 집 꼭대기에 걸린다. 첫 물건 바로 윗줄을 이만큼까지 더 그려 물건을 내린다(view.top 이 음수).
  const SINK_ROWS = 6;
  const boardSize = id => global.YARD_BOARDS?.[id]?.size || [160, 256];
  const BOARD_THINGS = Object.fromEntries(Object.keys(BOARDS).map(id => {
    const thing = row => row.boxes ? row : {
      boxes: [row.slice(0, 4)],
      pieces: row.length === 5 ? row[4] : [[row[4], row[5], row[2] - row[0], row[3] - row[1], row[0], row[1]]]
    };
    const once = (BOARDS[id].once || []).map(row => ({ ...thing(row), once: true, single: true }));
    // 텐트·평상처럼 마을에 하나뿐인 물건은 남는 폭을 거울로 채운 쪽에 또 나오지 않게 한다(single).
    const { landmarks } = BOARDS[id];
    const isLandmark = ({ boxes }) => Array.isArray(landmarks) && landmarks.some(([left, top, right, bottom]) => boxes[0][0] < right && boxes[0][2] > left && boxes[0][1] < bottom && boxes[0][3] > top);
    const things = (global.YARD_BOARDS?.[id]?.things || []).map(thing).map(item => ({ ...item, single: isLandmark(item) }));
    return [id, [...once, ...things]];
  }));
  const composedBoard = id => Object.hasOwn(rules.NEW_YARD_KEY_COSTS, id) || Object.hasOwn(rules.GENERATION_YARDS, id);
  function boardSheet(themeId) { return BOARDS[theme(themeId).id] ? `img/yard/board-${theme(themeId).id}.png` : ''; }
  const span = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);

  const BIG = 2000; // 배·연못·역처럼 큰 물건의 넓이(도트 칸)
  const areaOf = boxes => boxes.reduce((sum, [left, top, right, bottom]) => sum + (right - left) * (bottom - top), 0);
  // 어떤 도트 배율(unit: 도트 하나의 기기 픽셀 수)로 그림의 어느 칸·줄부터 보여 줄지(left·top 은 화면 왼쪽 위 끝에 오는 그림 도트, 음수면 그 앞을 채운다).
  // 마을을 알아보게 하는 물건(landmarks)이 잘리거나 버튼에 가려지지 않을 때까지 배율을 한 단계(기기 픽셀 하나)씩 줄이고, 가운데에서 가장 덜 움직인 자리를 쓴다.
  // blocked 를 주면(달리기: 길·버튼·결과 칸) 배율은 그대로 두고 물건이 가장 많이 통째로 보이는 높이를 찾는다.
  function boardView(layout, ratio, themeId, blocked = null) {
    const board = BOARDS[themeId];
    const [boardWidth, boardHeight] = boardSize(themeId);
    const fullUnit = Math.max(1, Math.round(layout.scale * ratio));
    const centered = unit => ({
      unit,
      left: Math.trunc((boardWidth - Math.ceil(Math.round(layout.width * ratio) / unit)) / 2),
      top: board.edge ? Math.trunc((boardHeight - Math.ceil(Math.round(layout.height * ratio) / unit)) / 2) : 0
    });
    if (!board.landmarks) return centered(fullUnit);
    const wide = layout.width > layout.height;
    // 가로 화면은 낮아서 그림 전체가 안 들어간다. 큰 물건만 지키고, 걸리는 나무·꽃은 바닥으로 덮는다(boardPlan).
    const all = BOARD_THINGS[themeId].flatMap(thing => thing.boxes);
    const things = board.landmarks === 'all' ? all.filter(box => !wide || areaOf([box]) >= BIG) : board.landmarks;
    const controls = controlBoxes(layout);
    const boxOn = (view, [left, top, right, bottom]) => {
      const dot = view.unit / ratio;
      return { left: (left - view.left) * dot, right: (right - view.left) * dot, top: (top - view.top) * dot, bottom: (bottom - view.top) * dot };
    };
    const inScreen = box => box.left >= 0 && box.top >= 0 && box.right <= layout.width && box.bottom <= layout.height;
    if (blocked) {
      // 배·연못·역처럼 큰 물건과 마을에 하나뿐인 물건만 본다.
      const big = BOARD_THINGS[themeId].flatMap(({ boxes, alone, single }) => [{ boxes, single }, ...(alone ? [{ boxes: boxes.slice(-1) }] : [])])
        .map(item => ({ ...item, area: areaOf(item.boxes), emblem: item.boxes.some(box => board.emblem?.some(other => String(other) === String(box))) }))
        .filter(({ area, single }) => single || area >= BIG);
      const nearest = (less, more) => span(-less, more + 1).sort((a, b) => Math.abs(a) - Math.abs(b));
      const clear = box => box.left >= 8 && box.top >= 0 && box.right <= layout.width - 8 && box.bottom <= layout.height && !blocked.some(other => boxesTouch(box, other));
      const bestAt = unit => {
        const middle = centered(unit);
        const columns = Math.ceil(layout.width * ratio / unit);
        // 가운데 그림을 옆으로 얼마까지 옮길지: 바깥을 무늬로 채우는 그림은 화면 절반, 띠로 채우는 그림은 남는 폭의 절반.
        const spare = Math.max(0, board.edge ? Math.ceil(columns / 2) : Math.trunc(-middle.left));
        const downs = board.edge ? nearest(boardHeight, boardHeight) : board.rise ? nearest(140, board.crown ? board.rise[1] - board.rise[0] : board.rise[0] - 20) : [0];
        let best = { view: middle, area: 0, emblem: false };
        for (const aside of nearest(spare, spare)) {
          // 구름 섬은 화면 옆으로 잘리지 않는 만큼만 옮긴다.
          const island = board.underControls && boxOn({ ...middle, left: middle.left + aside }, board.landmarks[0]);
          if (island && (island.left < 0 || island.right > layout.width)) continue;
          for (const down of downs) {
            const view = { ...middle, top: middle.top + down, left: middle.left + aside };
            const seen = big.filter(({ boxes }) => boxes.every(box => clear(boxOn(view, box))));
            const area = seen.reduce((sum, item) => sum + item.area, 0);
            const emblem = seen.some(item => item.emblem);
            if (emblem > best.emblem || (emblem === best.emblem && area > best.area)) best = { view, area, emblem };
          }
        }
        return best;
      };
      // 마을을 나타내는 물건 하나는 보이게, 도트를 3분의 1까지 한 단계씩 줄여 본다. 그래도 자리가 없으면 원래 배율에서 가장 나은 자리.
      const first = bestAt(fullUnit);
      if (first.emblem || !board.emblem) return first.view;
      for (let unit = fullUnit - 1; unit >= fullUnit / 3; unit--) {
        const best = bestAt(unit);
        if (best.emblem) return best.view;
      }
      return first.view;
    }
    const firstRow = Math.min(...(board.landmarks === 'all' ? all : things).map(thing => thing[1]));
    const bigOnes = board.landmarks === 'all' ? all.filter(box => areaOf([box]) >= BIG) : things.slice(board.underControls ? 1 : 0);
    const line = lineBox(layout);
    const fits = (view, walls, underLine) => {
      const dot = view.unit / ratio;
      // 낮은 가로 화면은 아래쪽 물건이 통째로 화면 밖에 있어도 된다. 위쪽 물건은 이름 줄(말풍선을 비킬 때는 말풍선) 바로 아래 한 칸 안에서 시작한다.
      if (wide && board.edge && (firstRow - view.top) * dot > (underLine ? layout.inside.top : line.bottom) + SOURCE_TILE * dot) return false;
      if (!underLine && bigOnes.some(thing => boxesTouch(boxOn(view, thing), line))) return false;
      return things.every((thing, index) => {
        const box = boxOn(view, thing);
        if (wide && box.top >= layout.height) return true;
        if (!inScreen(box)) return false;
        if (board.underControls && index === 0) return true;
        // 화살표에는 작은 나무·돌만 걸려도 된다(바닥으로 덮는다).
        const arrows = bigOnes.includes(thing) ? controls.slice(3, BUTTON_BOXES) : [];
        return ![...walls, ...arrows].some(wall => boxesTouch(box, wall));
      });
    };
    // 배·망원경은 되도록 말풍선 밑에도 두지 않는다. 그 때문에 도트를 5분의 3보다 더 줄이지는 않는다.
    for (const underLine of [false, true]) {
      for (let unit = fullUnit; unit >= (underLine ? 1 : fullUnit * .6); unit--) {
        const middle = centered(unit);
        const lefts = [middle.left];
        // 가로 화면은 오른쪽 버튼 줄이 더 길다. 화면 가운데에서 버튼에 걸리면 두 버튼 줄 사이 가운데로 옮겨 본다.
        if (wide && board.edge) lefts.push(middle.left + Math.round((layout.width - controls[1].left - controls[2].right) / 2 * ratio / unit));
        const tops = board.edge ? span(0, boardHeight + 1).flatMap(shift => shift ? [middle.top - shift, middle.top + shift] : [middle.top]) : span(0, SINK_ROWS + 1).map(row => -row);
        // 화살표와 놀이 한도 표시 자리는 비울 수 있으면 비우고, 그 때문에 그림을 더 줄이지는 않는다. 
        for (const walls of [controls, controls.slice(0, 3)]) {
          for (const left of lefts) for (const top of tops) if (fits({ unit, left, top }, walls, underLine)) return { unit, left, top };
        }
      }
    }
    return centered(fullUnit);
  }
  const boxesTouch = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  // gap 띠를 count 칸만큼 편다. side 'left' 는 그림에 닿는 오른쪽 끝에서, 'right' 는 왼쪽 끝에서 시작해 거울처럼 오간다.
  // between: 반대쪽 끝에도 나무가 서 있으면 양 끝이 같은 칸에서 시작해 가운데서 만난다(두 끝 모두 그림에서 이웃한 칸이라 이음매가 없다).
  function foldGap([from, to], count, side, { repeat = false, between = false } = {}) {
    const size = to - from;
    const steps = span(0, count).map(index => {
      const step = between ? Math.min(index, count - 1 - index) : index;
      if (repeat) return side === 'left' ? size - 1 - index % size : index % size;
      const lap = step % (2 * size - 2);
      const inward = lap < size ? lap : 2 * size - 2 - lap;
      return side === 'left' ? inward : size - 1 - inward;
    }).map(step => from + step);
    return side === 'left' ? steps.reverse() : steps;
  }
  // 그림보다 긴 화면의 줄: loop [a, b] 의 b 줄에 닿으면 a 줄로 돌아간다(두 줄 둘레가 거의 같아 이음매가 안 보인다).
  function loopRows(total, count, loop) {
    if (count <= total || !loop) return span(0, count).map(row => Math.min(row, total - 1));
    const rows = [];
    for (let row = 0; rows.length < count; row = row + 1 === loop[1] ? loop[0] : row + 1) rows.push(row);
    return rows;
  }
  // 첫 물건(rise 의 끝 줄)을 내리거나(top 음수) 올린 줄 차례. 내릴 때는 바로 윗줄들을 거울처럼 접어 넣고, 올릴 때는 그 줄들을(하늘·나무줄이 없으면 맨 위부터) 뺀다.
  function shiftRows(rows, { rise: [from, to], crown }, top) {
    if (top > 0) return crown ? [...rows.slice(0, from), ...rows.slice(from + top)] : rows.slice(top);
    return [...rows.slice(0, to), ...foldGap([from, to], -top, 'right', { between: true }), ...rows.slice(to)];
  }
  // 화면을 채우는 네모들 { x, y, columns, rows }: 화면 도트 (x+i, y+j) 에 그림의 (columns[i], rows[j]) 칸을 그린다. copy 는 남는 폭을 채운 띠.
  // open 이면 양 끝 나무를 세우지 않는다(달리기: 나무가 길에 잘려 보인다).
  function boardRegions(themeId, width, height, view, open = false) {
    const board = BOARDS[themeId];
    const [boardWidth, boardHeight] = boardSize(themeId);
    if (board.border) {
      const [left, top, right, bottom] = board.border;
      const line = spans => spans.sort((a, b) => a[2] - b[2]).flatMap(([from, length]) => span(from, from + length));
      return [{ x: 0, y: 0, columns: line(boardSpans(boardWidth, width, left, right, board.period[0])), rows: line(boardSpans(boardHeight, height, top, bottom, board.period[1])) }];
    }
    if (board.edge) {
      const [left, right, top, bottom] = board.edge;
      const line = (from, count, total, before, after) => span(from, from + count).map(at => at >= 0 && at < total ? at : at < 0 ? before + (at % SOURCE_TILE + SOURCE_TILE) % SOURCE_TILE : after + (at - total) % SOURCE_TILE);
      return [{ x: 0, y: 0, columns: line(view.left, width, boardWidth, left, right), rows: line(view.top, height, boardHeight, top, bottom) }];
    }
    // 물건을 올리면(view.top 양수) 그만큼 줄이 더 든다.
    let rows = loopRows(boardHeight, height + Math.max(0, board.edge ? 0 : view.top), board.loop);
    if (board.skip && height < board.until) rows = loopRows(boardHeight, height * 2, board.loop).filter(row => row < board.skip[0] || row >= board.skip[1]).slice(0, height);
    if (!board.edge && view.top) rows = shiftRows(rows, board, view.top).slice(0, height);
    const wallRows = side => board.wallLoops ? loopRows(boardHeight, height, board.wallLoops[side]) : rows;
    const regions = [];
    const bands = [{ ...board, from: 0, to: height }];
    if (board.crown) {
      bands[0].from = board.crown.rows;
      bands.unshift({ walls: board.walls, ...board.crown, from: 0, to: board.crown.rows, top: true });
    }
    for (const band of bands) {
      const [wallLeft, wallRight] = band.walls || [0, 0];
      const standing = !open;
      const inner = span(standing && width < boardWidth ? 0 : wallLeft, standing && width < boardWidth ? boardWidth : boardWidth - wallRight);
      const wallsWidth = standing && width >= boardWidth ? wallLeft + wallRight : 0;
      const extra = width - wallsWidth - inner.length;
      const start = wallsWidth ? wallLeft : 0;
      // 남는 폭이 있으면 그림의 칸이 boardView 가 정한 자리(view.left)에 정확히 온다.
      const extraLeft = extra < 0 ? Math.floor(extra / 2) : Math.max(0, Math.min(extra, inner[0] - start - view.left));
      const put = (x, columns, lines, copy = false) => { if (columns.length) regions.push({ x, y: band.from, columns, rows: lines.slice(band.from, Math.min(band.to, height)), copy }); };
      if (extra < 0) { put(0, inner.slice(-extraLeft, -extraLeft + width), rows); continue; }
      const fold = { repeat: board.repeat, between: wallsWidth > 0 };
      const gapLines = side => {
        if (band.top || !board.gapRows) return rows;
        const [top, bottom] = board.gapRows[side];
        return rows.map((_, index) => top + (index + height - band.from) % (bottom - top));
      };
      if (wallsWidth) {
        put(0, span(0, wallLeft), band.top ? rows : wallRows(0));
        put(width - wallRight, span(boardWidth - wallRight, boardWidth), band.top ? rows : wallRows(1));
      }
      put(start, foldGap(band.gaps[0], extraLeft, 'left', fold), gapLines(0), true);
      put(start + extraLeft, inner, rows);
      put(start + extraLeft + inner.length, foldGap(band.gaps[1], extra - extraLeft, 'right', fold), gapLines(1), true);
    }
    return regions;
  }
  // 화면 칸 목록에서 그림 칸이 하나씩 이어지는 토막 [화면 시작, 그림 시작, 길이, 방향].
  function runsOf(line) {
    const runs = [];
    for (let at = 0; at < line.length;) {
      const step = line[at + 1] - line[at];
      let end = at + 1;
      if (Math.abs(step) === 1) while (line[end] - line[end - 1] === step) end++;
      runs.push([at, line[at], end - at, Math.abs(step) === 1 ? step : 1]);
      at = end;
    }
    return runs;
  }
  // 그림의 [from, to) 가 화면에 놓인 토막마다 { cells: [[화면 칸, 그림 칸] …], whole }.
  function placesOf(line, offset, from, to) {
    return runsOf(line).map(([at, source, length, step]) => {
      const cells = span(0, length).map(index => [offset + at + index, source + index * step]).filter(([, cell]) => cell >= from && cell < to);
      return { cells, whole: cells.length === to - from };
    }).filter(place => place.cells.length);
  }
  // 이 화면에 그릴 네모(regions)와, 걸려서 바닥으로 덮을 조각(covers), 남아 보이는 물건의 화면 상자(boxes, CSS px).
  // blocked 는 버튼·달리기 길처럼 물건을 가리는 화면 상자.
  // furniture 는 마당에 놓은 가구의 화면 상자: 겹치는 나무·꽃·돌은 덮고, 연못·집·배처럼 큰 물건은 가구 뒤에 그대로 둔다.
  function boardPlan(layout, ratio, themeId, { blocked = [], open = false, furniture = [] } = {}) {
    const view = boardView(layout, ratio, themeId, open ? blocked : null);
    const { unit } = view;
    const dot = unit / ratio;
    const pixelWidth = Math.round(layout.width * ratio);
    const pixelHeight = Math.round(layout.height * ratio);
    const regions = boardRegions(themeId, Math.ceil(pixelWidth / unit), Math.ceil(pixelHeight / unit), view, open);
    const covers = [];
    const boxes = [];
    // 달리기에서는 길 띠·결과 칸에 잘려 토막만 남는 흙길을 길에 놓인 돌과 함께 뺀다(연못·나무집).
    const trail = open && global.YARD_BOARDS?.[themeId]?.trail;
    for (const [sourceX, sourceY, width, height, toX, toY] of trail ? trail.pieces : []) {
      const moved = (place, to, source) => place.cells.map(([at, cell]) => [at, cell - to + source]);
      for (const { x, y, columns, rows } of regions) for (const down of placesOf(rows, y, toY, toY + height)) {
        for (const across of placesOf(columns, x, toX, toX + width)) covers.push([moved(across, toX, sourceX), moved(down, toY, sourceY)]);
      }
    }
    for (const thing of BOARD_THINGS[themeId]) {
      if (trail && trail.stones.some(stone => String(stone) === String(thing.boxes[0]))) continue;
      const places = [];
      const covering = areaOf(thing.boxes) >= BIG ? blocked : [...blocked, ...furniture];
      for (const { x, y, columns, rows, copy } of regions) {
        for (const source of thing.boxes) {
          const [left, top, right, bottom] = source;
          const downs = placesOf(rows, y, top, bottom);
          if (!downs.length) continue;
          for (const across of placesOf(columns, x, left, right)) for (const down of downs) {
            const xs = across.cells.map(cell => cell[0]);
            const ys = down.cells.map(cell => cell[0]);
            const box = { left: Math.min(...xs) * dot, right: (Math.max(...xs) + 1) * dot, top: Math.min(...ys) * dot, bottom: (Math.max(...ys) + 1) * dot };
            const seen = across.whole && down.whole && !(copy && thing.single) && box.right * ratio <= pixelWidth && box.bottom * ratio <= pixelHeight &&
              (thing.once || !covering.some(other => boxesTouch(box, other)));
            places.push({ source, across, down, box, seen });
          }
        }
      }
      // 상자 여럿이 한 물건이면(잔교와 배) 하나라도 걸릴 때 함께 덮는다.
      const together = thing.boxes.length > 1 && places.some(place => !place.seen);
      const last = thing.boxes.at(-1);
      const alone = together && thing.alone && places.some(place => place.seen && place.source === last);
      for (const { source, across, down, box, seen } of places) {
        const stays = seen && (!together || (alone && source === last));
        if (stays) boxes.push(box);
        if (stays && !together) continue;
        for (const [sourceX, sourceY, width, height, toX, toY] of alone ? thing.alone : thing.pieces) {
          const move = (cells, to, size, source) => cells.filter(([, cell]) => cell >= to && cell < to + size).map(([at, cell]) => [at, cell - to + source]);
          covers.push([move(across.cells, toX, width, sourceX), move(down.cells, toY, height, sourceY)]);
        }
      }
    }
    return { view, regions, covers, boxes };
  }
  // [화면 칸, 그림 칸] 을 이어지는 것끼리 묶은 [그림 시작, 길이, 화면 시작].
  function stripsOf(cells) {
    const strips = [];
    for (const [at, source] of [...cells].sort((a, b) => a[0] - b[0])) {
      const last = strips.at(-1);
      if (last && last[0] + last[1] === source && last[2] + last[1] === at) last[1]++;
      else strips.push([source, 1, at]);
    }
    return strips;
  }
  // 구름 섬 마을(구름·전망대)에서는 친구가 섬 위만 걷고, 가구도 섬 위에 놓인다(furniture.js yardCells 가 plot 을 쓴다).
  function keepOnIsland(layout, themeId) {
    if (themeId !== 'cloud' && themeId !== 'observatory') return;
    const area = { ...layout.walk };
    const ratio = ratioNow();
    const view = boardView(layout, ratio, themeId);
    const dot = view.unit / ratio;
    const middle = (boardSize(themeId)[1] / 2 - view.top) * dot;
    layout.plot = { ...area, reach: 45 * dot }; // reach: 섬 가운데에서 윗면 끝까지
    layout.walk.left = Math.max(layout.walk.left, Math.round(layout.width / 2 - 29 * dot));
    layout.walk.right = Math.min(layout.walk.right, Math.round(layout.width / 2 + 29 * dot));
    layout.walk.top = Math.max(layout.walk.top, Math.round(middle - 56 * dot));
    layout.walk.bottom = Math.min(layout.walk.bottom, Math.round(middle + 60 * dot));
  }
  // 나무·바위·연못처럼 판에 그려진 것의 화면 상자: 따로 놓는 장식(propsFor)이 그 위에 겹치지 않게 비운다. 길은 비우지 않는다.
  function boardObstacles(layout, themeId, blocked = controlBoxes(layout).slice(0, BUTTON_BOXES)) {
    const id = theme(themeId).id;
    const board = BOARDS[id];
    if (!board || !global.YARD_BOARDS) return [];
    const { view, boxes } = boardPlan(layout, ratioNow(), id, { blocked });
    const dot = view.unit / ratioNow();
    const hidden = Math.max(0, view.left); // 좁은 화면에서 화면 밖으로 나간 나무 폭
    const walls = (board.walls || [0, 0]).map(wall => Math.max(0, wall - hidden) * dot).map((width, side) => (
      { left: side ? layout.width - width : 0, right: side ? layout.width : width, top: 0, bottom: layout.height }
    )).filter(wall => wall.right > wall.left);
    // 디딤돌·쿠키·조약돌(도트 360칸 밑)은 길처럼 밟는 바닥이고 양 끝 나무는 잎만 가리므로, 자리가 모자라면(soft) 그 위에 놓아도 된다.
    const flat = box => (box.right - box.left) * (box.bottom - box.top) < 360 * dot * dot;
    return [...boxes.map(box => ({ ...box, soft: flat(box) })), ...walls.map(wall => ({ ...wall, soft: true }))];
  }
  // 자동차 서킷 한 축의 그리기 조각 [원본 시작, 길이, 화면 시작](도트). 둘레는 그대로 두 끝에, 안쪽은 원본을 가운데 두고
  // 모자라면 가운데를 자르고, 남으면 안쪽 양 끝 주기만큼을 바깥으로 되풀이한다.
  function boardSpans(sourceLength, screenLength, before, after, period) {
    const inner = sourceLength - before - after;
    const room = screenLength - before - after;
    const spans = [[0, before, 0], [sourceLength - after, after, screenLength - after]];
    if (room <= inner) {
      spans.push([before + Math.floor((inner - room) / 2), Math.max(0, room), before]);
      return spans.filter(span => span[1] > 0);
    }
    const leftExtra = Math.floor((room - inner) / 2);
    const middleStart = before + leftExtra;
    spans.push([before, inner, middleStart]);
    for (let end = middleStart; end > before;) {
      const length = Math.min(period, end - before);
      spans.push([before + period - length, length, end - length]);
      end -= length;
    }
    for (let start = middleStart + inner; start < screenLength - after;) {
      const length = Math.min(period, screenLength - after - start);
      spans.push([sourceLength - after - period, length, start]);
      start += length;
    }
    return spans.filter(span => span[1] > 0);
  }
  function particlesFor(themeId) {
    if (composedBoard(themeId)) return 'none';
    return LOOKS[theme(themeId).id]?.particles || 'meadow';
  }
  // 마당에서 바닥 장식이 들어가면 버튼에 가려지는 칸(css/yard.css·furniture.css 의 자리와 같은 값).
  // 버튼은 세대·친구 수에 따라 생기고 사라지지만 장식은 늘 같은 자리에 있게, 안 보일 때도 비워 둔다.
  const BUTTON_BOXES = 5; // 늘 있는 버튼. 그 뒤에 오는 놀이 한도 표시는 한도를 건 날에만 나온다.
  function controlBoxes(layout) {
    const { left, right, top, bottom } = layout.inside;
    const gap = 14; // --gap-m
    const button = TOUCH + 8;
    const row = { top: bottom - gap - button, bottom: layout.height };
    const middle = { top: (layout.height - TOUCH) / 2, bottom: (layout.height + TOUCH) / 2 };
    const boxes = [
      { left: 0, right: layout.width, top: 0, bottom: top }, // 「이전」·이름·☰
      { left: right - 3 * (gap + button), right: layout.width, ...row }, // 달리기·먹이·친구
      { left: 0, right: left + gap + 88, ...row }, // 「꾸미기」
      { left: 0, right: left + 8 + TOUCH, ...middle }, // 앞 마당 화살표
      { left: right - 8 - TOUCH, right: layout.width, ...middle } // 다음 마당 화살표
    ];
    // 좁은 화면의 놀이 한도 표시는 이름 줄 아래 가운데에 있다.
    if (layout.width <= 520) boxes.push({ left: (left + right) / 2 - 50, right: (left + right) / 2 + 50, top, bottom: top + 8 + TOUCH });
    return boxes;
  }
  // 마당에 들어가거나 포켓몬을 누르면 잠깐 뜨는 말풍선(css .yard-line). 자리가 모자라면(soft) 장식이 그 밑에 있어도 된다.
  function lineBox(layout) {
    const middle = (layout.inside.left + layout.inside.right) / 2;
    const half = Math.min(140, layout.width / 2);
    return { left: middle - half, right: middle + half, top: layout.inside.top, bottom: layout.inside.top + 6 + 24 + layout.scale * 14, soft: true };
  }
  const boxAt = (left, top, width, height = width) => ({ left, top, right: left + width, bottom: top + height });
  // 장식 count 개의 상자. draw(번호) 가 뽑은 첫 자리를 그대로 쓰고, 다른 장식이나 blocked 칸과 겹치는 것만 다시 뽑는다.
  // 전에는 겹침을 보지 않아, 화면 높이에 따라 마을 카드 그림과 마당 장식이 포개졌다(2026-12-19, docs/qa/yard-decor-overlap).
  const SCATTER_ROUNDS = 2400;
  function scatter(count, draw, blocked = []) {
    const spots = Array(count).fill(null);
    let best = [];
    let walls = blocked;
    const isFree = spot => ![...walls, ...spots].some(box => box && boxesTouch(spot, box));
    for (let round = 1; round <= SCATTER_ROUNDS; round++) {
      for (let index = 0; index < count; index++) {
        if (spots[index]) continue;
        const spot = draw(index);
        if (isFree(spot)) spots[index] = spot;
      }
      if (spots.every(Boolean)) return spots;
      if (spots.filter(Boolean).length > best.filter(Boolean).length) best = [...spots];
      // 먼저 놓은 것들이 남은 자리를 막으면 모두 처음부터 다시 놓는다.
      if (round % 12 === 0) spots.fill(null);
      // 되도록 비킬 칸(soft: 풀밭의 흙밭·디딤돌·말풍선 자리)은 좁아서 자리가 안 나면 놓아 준다.
      if (round === SCATTER_ROUNDS / 8) walls = blocked.filter(box => !box.soft);
    }
    // ponytail: 폭 320 풀밭의 몇몇 높이(496·530·535)에서만 여기로 온다. 가장 많이 놓인 배치를 쓰고, 자리를 못 찾은 것만 빼지 않고 겹친 채 둔다. 더 좁은 화면을 챙기려면 장식 수를 줄인다.
    return Array.from({ length: count }, (_, index) => best[index] || draw(index));
  }
  // 소품(그림 문자) 자리: 걷는 칸 안에 화면 크기마다 같은 자리로 흩어 둔다. 포켓몬은 그 위를 지나다닌다.
  // size 는 그릴 크기, limit 은 앞에서부터 몇 개만 쓸지(마을 카드 3개), blocked 는 비워 둘 칸.
  function propsFor(themeId, layout, { size = PROP_SIZE * Math.max(1, layout.scale - 1), limit = 7, blocked = [...controlBoxes(layout), lineBox(layout), ...boardObstacles(layout, themeId)] } = {}) {
    const props = theme(themeId).props || 0;
    if (!props) return [];
    const random = seededRandom(Math.round(layout.width) * 101 + Math.round(layout.height) * 7 + props);
    const area = layout.walk;
    const count = Math.max(4, Math.min(7, Math.round((area.right - area.left) * (area.bottom - area.top) / (layout.tile * layout.tile * 8))));
    const draw = () => boxAt(
      Math.round(area.left + random() * (area.right - area.left)) - size / 2,
      Math.round(area.top + layout.tile * .4 + random() * (area.bottom - area.top - layout.tile * .4)) - size,
      size
    );
    return scatter(Math.min(count, limit), draw, blocked)
      .map(({ left, bottom }, index) => ({ index: index % props, x: left + size / 2, y: bottom }));
  }
  // 풀밭 마당에서 흔들리는 데이지·풀 포기 자리(한 타일 크기)와 흔들림을 엇갈리게 하는 시간.
  // ground 는 바닥에 그린 꽃·덤불·흙밭 상자(groundPlan 의 boxes) — 그 위에 겹쳐 세우지 않는다.
  function plantsFor(layout, ground = []) {
    const random = seededRandom(Math.round(layout.width) * 31 + Math.round(layout.height) * 17);
    const area = layout.walk;
    const count = Math.max(3, Math.min(8, Math.round((area.right - area.left) * (area.bottom - area.top) / (layout.tile * layout.tile * 6))));
    // 한 타일(16도트) 안에서 그림이 보이는 줄: 데이지(짝수 번째) 2~16, 풀 포기(홀수 번째) 8~14.
    const draw = index => {
      const x = Math.round(area.left - layout.tile * .5 + random() * (area.right - area.left));
      const y = Math.round(area.top + random() * (area.bottom - area.top) - layout.tile);
      const [from, to] = index % 2 === 0 ? [2, 16] : [8, 14];
      return { x, y, ...boxAt(x, y + from * layout.scale, layout.tile, (to - from) * layout.scale), delay: random() * 3 };
    };
    return scatter(count, draw, [...controlBoxes(layout), ...ground]);
  }
  const LOOK_PIECES = {};
  function piecesFor(themeId) {
    const id = theme(themeId).id;
    const look = LOOKS[id];
    if (!look) return PIECES;
    if (LOOK_PIECES[id]) return LOOK_PIECES[id];
    const floor = look.floor === 'grass' ? {} : FLOORS[look.floor];
    return LOOK_PIECES[id] = {
      ...PIECES, ...floor,
      dirt: look.patch ? nineSlice(...look.patch) : PIECES.dirt,
      dirtDetails: look.patch ? [] : PIECES.dirtDetails,
      patchSize: look.patchSize || 'normal',
      patchFill: Boolean(look.patchFill),
      trees: pick(look.trees), bigTrees: pick(look.big), bushes: pick(look.bushes),
      flowers: pick(look.flowers), tufts: look.tufts.length ? pick(look.tufts) : pick(look.flowers),
      flowerRate: look.flowerRate || .11
    };
  }

  // 같은 화면 크기면 늘 같은 마당이 되도록 정해진 씨앗으로 뽑는 난수.
  function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 흙밭 하나(타일 칸 단위 사각형). 마당 가운데 왼쪽쯤, 걷는 칸 안에 둔다.
  function dirtPatch(layout, size = 'normal') {
    const columns = Math.ceil(layout.width / layout.tile);
    const walkTopRow = Math.ceil(layout.walk.top / layout.tile);
    const walkBottomRow = Math.floor(layout.walk.bottom / layout.tile);
    const big = size === 'big';
    const rows = Math.max(2, Math.min(big ? 6 : 3, walkBottomRow - walkTopRow - 1));
    const width = Math.max(3, Math.min(big ? 9 : 5, Math.round(columns * (big ? .6 : .3))));
    const column = Math.max(1, Math.round(columns * .16));
    const row = walkTopRow + Math.max(0, Math.round((walkBottomRow - walkTopRow - rows) * .55));
    return { column, row, width, rows };
  }

  // 바닥 시트 + 그 마을 바닥 판 그림(이름 → 주소). 마당과 폴짝 달리기(js/jump-run.js)가 같은 바닥을 그린다.
  function groundSourcesFor(themeId) {
    return boardSheet(themeId) ? { ...TILE_IMAGES, board: boardSheet(themeId) } : TILE_IMAGES;
  }
  // controls 를 주면(마당 화면) 바닥에 그리는 꽃도 서로·버튼과 겹치지 않게 놓는다. 마을 카드·달리기 바닥은 그대로다.
  // blocked 를 주면(폴짝 달리기) 길·버튼·결과 칸에 걸리는 물건을 그리지 않는다.
  function drawGround(canvas, images, layout, devicePixelRatio, themeId = 'meadow', controls = null, blocked = null, furniture = []) {
    const ratio = Math.max(1, Math.min(3, devicePixelRatio || 1));
    // 원본 1픽셀을 기기 픽셀 정수 개로 그린다. 기기 배율이 정수(대부분)면 CSS 배율도 정확히 scale 배다.
    const unit = Math.max(1, Math.round(layout.scale * ratio));
    const pixelWidth = Math.round(layout.width * ratio);
    const pixelHeight = Math.round(layout.height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.setTransform(1, 0, 0, 1, 0, 0);
    // 0) 판 그림이 있는 마을은 그 한 장이 바닥·둘레 전부다.
    if (BOARDS[theme(themeId).id] && images.board) {
      const { view, regions, covers } = boardPlan(layout, ratio, theme(themeId).id, { blocked: blocked || controls?.slice(0, BUTTON_BOXES), open: Boolean(blocked), furniture });
      const put = (columns, rows) => {
        for (const [sx, sw, dx] of stripsOf(columns)) for (const [sy, sh, dy] of stripsOf(rows)) {
          context.drawImage(images.board, sx, sy, sw, sh, dx * view.unit, dy * view.unit, sw * view.unit, sh * view.unit);
        }
      };
      for (const { x, y, columns, rows } of regions) put(columns.map((cell, index) => [x + index, cell]), rows.map((cell, index) => [y + index, cell]));
      for (const [columns, rows] of covers) put(columns, rows);
      return { unit: view.unit, patch: null };
    }

    const { patch, pieces } = groundPlan(layout, devicePixelRatio, themeId, controls, blocked, furniture);
    for (const [sheet, sx, sy, sw, sh, dx, dy] of pieces) {
      if (images[sheet]) context.drawImage(images[sheet], sx, sy, sw, sh, dx, dy, sw * unit, sh * unit);
    }
    return { unit, patch };
  }

  // 판 그림이 없는 바닥(풀밭)에 그릴 조각 [시트, 원본 x·y·너비·높이, 기기 픽셀 x·y] 을 그리는 순서대로.
  // boxes 는 그 가운데 꽃·풀 포기(flowers 개)와 덤불·꽃나무·흙밭의 CSS px 상자.
  function groundPlan(layout, devicePixelRatio, themeId = 'meadow', controls = null, blocked = null, furniture = []) {
    const PIECES = piecesFor(themeId);
    const ratio = Math.max(1, Math.min(3, devicePixelRatio || 1));
    const unit = Math.max(1, Math.round(layout.scale * ratio));
    const pixelWidth = Math.round(layout.width * ratio);
    const pixelHeight = Math.round(layout.height * ratio);
    const deviceTile = SOURCE_TILE * unit;
    const toDevice = cssPixels => Math.round(cssPixels * ratio);
    const pieces = [];
    const draw = (...piece) => { pieces.push(piece); return piece; };
    const random = seededRandom(Math.round(layout.width) * 7919 + Math.round(layout.height));
    const columns = Math.ceil(pixelWidth / deviceTile) + 1;
    const rows = Math.ceil(pixelHeight / deviceTile) + 1;

    // 1) 풀밭: 대부분 민 풀, 가끔 풀 무늬
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const marked = random() < (PIECES.markRate ?? .22);
        const [sheet, sx, sy] = marked ? PIECES.grassMarks[Math.floor(random() * PIECES.grassMarks.length)] : PIECES.grass;
        draw(sheet, sx, sy, 16, 16, column * deviceTile, row * deviceTile);
      }
    }

    // 2) 흙밭(9칸 이어 붙이기)
    const patch = dirtPatch(layout, PIECES.patchSize);
    const beforePatch = pieces.length;
    for (let row = 0; row < patch.rows; row++) {
      for (let column = 0; column < patch.width; column++) {
        const vertical = row === 0 ? 'top' : row === patch.rows - 1 ? 'bottom' : 'middle';
        const horizontal = column === 0 ? 'left' : column === patch.width - 1 ? 'right' : 'middle';
        // patchFill: 가장자리 칸이 바닥색과 안 맞는 웅덩이(바다)는 가운데 칸만 채운다.
        const [sx, sy] = PIECES.patchFill ? PIECES.dirt.middle.middle : PIECES.dirt[vertical][horizontal];
        draw('floor', sx, sy, 16, 16, (patch.column + column) * deviceTile, (patch.row + row) * deviceTile);
      }
    }
    if (PIECES.dirtDetails.length && patch.width > 2 && patch.rows > 2) {
      const [sx, sy] = PIECES.dirtDetails[Math.floor(random() * PIECES.dirtDetails.length)];
      draw('floor', sx, sy, 16, 16, (patch.column + 1) * deviceTile, (patch.row + 1) * deviceTile);
    }
    const patchPieces = pieces.slice(beforePatch);
    const onPatch = (column, row) => column >= patch.column - 1 && column <= patch.column + patch.width && row >= patch.row - 1 && row <= patch.row + patch.rows;

    // 3) 꽃·풀 포기(걷는 칸 안 흩뿌리기, 흙밭 둘레는 비운다)
    const flowers = [];
    const walkTopRow = Math.ceil(layout.walk.top / layout.tile);
    for (let row = walkTopRow; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        if (onPatch(column, row) || random() > (PIECES.flowerRate || .11)) continue;
        const pool = random() < .6 ? PIECES.flowers : PIECES.tufts;
        const [sheet, sx, sy, sw, sh] = pool[Math.floor(random() * pool.length)];
        const nudgeX = Math.floor(random() * 5) - 2;
        const nudgeY = Math.floor(random() * 5) - 2;
        flowers.push(draw(sheet, sx, sy, sw, sh, column * deviceTile + nudgeX * unit, row * deviceTile + nudgeY * unit));
      }
    }

    // 4) 양옆 덤불(화면 가장자리에 반쯤 걸친다)
    const bushes = [];
    const sideStep = Math.round(deviceTile * 1.3);
    for (let y = toDevice(layout.fenceY + layout.tile * .6); y < pixelHeight; y += sideStep) {
      for (const side of [0, 1]) {
        const [sheet, sx, sy, sw, sh] = PIECES.bushes[Math.floor(random() * PIECES.bushes.length)];
        const x = side === 0 ? -Math.round(deviceTile * .35) : pixelWidth - Math.round(deviceTile * .65);
        bushes.push(draw(sheet, sx, sy, sw, sh, x, y));
      }
    }

    // 5) 위쪽 숲: 뒷줄·앞줄 나무를 엇갈려 세운다. 나무 밑동이 울타리 바로 뒤에 온다.
    const fenceTop = toDevice(layout.fenceY);
    const treeWidth = Math.max(...PIECES.trees.map(piece => piece[3])) * unit;
    const treeStep = Math.round(treeWidth * .82);
    for (const [rowIndex, offsetY] of [[0, -Math.round(deviceTile * 1.05)], [1, -Math.round(deviceTile * .35)]]) {
      const shift = rowIndex === 0 ? Math.round(treeStep / 2) : 0;
      for (let x = -treeWidth + shift; x < pixelWidth + treeWidth; x += treeStep) {
        const [sheet, sx, sy, sw, sh] = PIECES.trees[Math.floor(random() * PIECES.trees.length)];
        draw(sheet, sx, sy, sw, sh, x, fenceTop + offsetY - sh * unit + deviceTile);
      }
    }

    // 6) 울타리 한 줄
    const [fenceSheet, fx, fy, fw, fh] = PIECES.fence;
    for (let x = 0; x < pixelWidth; x += deviceTile) draw(fenceSheet, fx, fy, fw, fh, x, fenceTop);

    // 7) 아래 두 모서리에 큰 꽃나무(반쯤 화면 밖)
    const [bigSheet, bx, by, bw, bh] = PIECES.bigTrees[0];
    const [bigSheet2, bx2, by2, bw2, bh2] = PIECES.bigTrees[1];
    bushes.push(
      draw(bigSheet, bx, by, bw, bh, -Math.round(bw * unit * .55), pixelHeight - Math.round(bh * unit * .55)),
      draw(bigSheet2, bx2, by2, bw2, bh2, pixelWidth - Math.round(bw2 * unit * .45), pixelHeight - Math.round(bh2 * unit * .55))
    );

    // 8) 마당 화면에서는 덤불·흙밭·버튼·다른 꽃과 겹친 꽃만 빈 자리로 옮긴다.
    const boxOf = ([, , , sw, sh, dx, dy]) => boxAt(dx / ratio, dy / ratio, sw * unit / ratio, sh * unit / ratio);
    const soil = { ...boxAt(patch.column * deviceTile / ratio, patch.row * deviceTile / ratio, patch.width * deviceTile / ratio, patch.rows * deviceTile / ratio), soft: true };
    const fixed = [...bushes.map(boxOf), soil];
    if (controls) {
      const { walk } = layout;
      const moved = seededRandom(Math.round(layout.width) * 53 + Math.round(layout.height) * 29);
      const tried = new Set();
      const spots = scatter(flowers.length, index => {
        const first = boxOf(flowers[index]);
        if (!tried.has(index)) { tried.add(index); return first; }
        const width = first.right - first.left;
        const height = first.bottom - first.top;
        const left = Math.round(walk.left + moved() * (walk.right - walk.left - width));
        const top = Math.round(walk.top + moved() * (walk.bottom - walk.top - height));
        return boxAt(left, top, width, height);
      }, [...controls, ...fixed]);
      flowers.forEach((piece, index) => { piece[5] = toDevice(spots[index].left); piece[6] = toDevice(spots[index].top); });
    }
    // 9) 달리기 화면에서는 길·버튼·결과 칸·화면 끝에 걸리는 꽃·덤불·흙밭을 그리지 않는다(반쪽만 보인다).
    if (blocked) {
      const isCut = box => box.left < 0 || box.right > layout.width || box.bottom > layout.height || blocked.some(other => boxesTouch(box, other));
      const hidden = new Set([...flowers, ...bushes].filter(piece => isCut(boxOf(piece))).concat(isCut(soil) ? patchPieces : []));
      return { patch, pieces: pieces.filter(piece => !hidden.has(piece)), flowers: 0, boxes: [] };
    }
    // 놓은 가구와 겹치는 꽃도 그리지 않는다.
    const covered = new Set(flowers.filter(piece => furniture.some(other => boxesTouch(boxOf(piece), other))));
    return { patch, pieces: pieces.filter(piece => !covered.has(piece)), flowers: flowers.length, boxes: [...flowers.map(boxOf), ...fixed] };
  }

  // ---------- 화면 ----------

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  // 옆 마당 화살표의 꺾쇠(‹). 글자로 쓰면 기기마다 모양이 달라 선으로 그린다. 다음 마당 쪽은 css 가 뒤집는다.
  const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>';

  function mount(container, options = {}) {
    const document = container.ownerDocument;
    const browser = document.defaultView || global;
    const storage = options.storage || global.GameStorage;
    const cry = options.cry || (() => {});
    const sound = options.sound || (() => {});
    const showModal = options.showModal;
    const closeModal = options.closeModal || (() => {});
    const pokemonList = global.POKEMON || [];
    const sprites = global.FIELD_SPRITES || {};
    const companionView = global.CompanionView;
    const themeId = theme(options.theme).id;
    const themeName = theme(themeId).name;
    const motionQuery = browser.matchMedia?.('(prefers-reduced-motion: reduce)');
    const random = Math.random;
    let reduced = Boolean(motionQuery?.matches);
    let destroyed = false;
    let frameRequest = 0;
    let lastTime = 0;
    let layout = null;
    let things = []; // 판에 그려진 물건의 화면 상자(boardObstacles)
    let layoutKey = '';
    let furnitureKey = '';
    let furnitureBoxes = []; // 놓은 가구의 화면 상자
    let lastLine = '';
    let lineTimer = 0;
    let feeding = false;
    const berries = [];
    const meals = options.meals || mealsFor(null, 'yard', themeId);
    const timers = new Set();
    const actors = [];
    const imageCache = new Map();
    const groundImages = {};
    const cleanups = [];

    const root = document.createElement('section');
    root.className = 'yard-screen yard-screen--' + themeId;
    root.dataset.yardTheme = themeId;
    root.setAttribute('aria-labelledby', 'yard-title');
    root.innerHTML = `<canvas class="yard-ground" aria-hidden="true"></canvas>
<div class="yard-decor" aria-hidden="true"></div>
<div class="yard-furniture" aria-hidden="true"></div>
<div class="yard-field"></div>
<div class="yard-clouds" aria-hidden="true"><i></i><i></i></div>
<span class="yard-safe" aria-hidden="true"></span>
<h1 class="yard-title" id="yard-title" tabindex="-1">${escapeHtml(themeName)}<span class="yard-title-count"></span></h1>
<button class="yard-arrow" type="button" data-yard-direction="previous" hidden>${CHEVRON}</button>
<button class="yard-arrow" type="button" data-yard-direction="next" hidden>${CHEVRON}</button>
<p class="yard-line" role="status" aria-live="polite"></p>
<div class="yard-empty" hidden></div>
<button class="corner-button yard-jump-button" type="button" data-yard-action="jump" aria-label="폴짝 달리기"><img src="img/jump/button.png" alt="" draggable="false"><span class="ui-icon icon-lock" aria-hidden="true"></span></button>
<button class="corner-button yard-feed-button" type="button" data-yard-action="feed" aria-label="먹이 주기" aria-pressed="false"><img src="${escapeHtml(global.PokemonAssets?.berry?.() || '')}" alt="" draggable="false"><span class="yard-meal-count" aria-hidden="true"></span></button>
<button class="corner-button yard-party-button" type="button" data-yard-action="party" aria-label="마당 친구 고르기"><span class="ui-icon icon-partner" aria-hidden="true"></span></button>
<button class="corner-button yard-decorate" type="button" data-yard-action="decorate" hidden>꾸미기</button>`;
    container.replaceChildren(root);
    const canvas = root.querySelector('.yard-ground');
    const decor = root.querySelector('.yard-decor');
    const furnitureLayer = root.querySelector('.yard-furniture');
    const decorateButton = root.querySelector('.yard-decorate');
    const fieldLayer = root.querySelector('.yard-field');
    const lineElement = root.querySelector('.yard-line');
    const emptyElement = root.querySelector('.yard-empty');
    const partyButton = root.querySelector('.yard-party-button');
    const feedButton = root.querySelector('.yard-feed-button');
    const jumpButton = root.querySelector('.yard-jump-button');
    const countElement = root.querySelector('.yard-title-count');
    const safeProbe = root.querySelector('.yard-safe');
    const yardArrows = root.querySelectorAll('[data-yard-direction]');

    // 폴짝 달리기 버튼: 「잡기」 한도만 건 놀이에서는 자물쇠를 달고, 누르면 열지 않고 까닭을 말해 준다(js/core.js jumpRunLocked).
    // 한도는 다른 기기에서도 바뀌므로 저장이 바뀔 때마다 다시 본다.
    function updateJump() {
      const locked = Boolean(options.jumpLocked?.());
      jumpButton.classList.toggle('is-locked', locked);
      jumpButton.setAttribute('aria-label', locked ? '폴짝 달리기, 오늘은 쉬는 날' : '폴짝 달리기');
    }
    function updateArrows() {
      const neighbors = adjacentThemes(storage?.state, themeId);
      for (const arrow of yardArrows) {
        const direction = arrow.dataset.yardDirection;
        const destination = neighbors[direction];
        arrow.hidden = !destination;
        if (!destination) continue;
        const side = direction === 'previous' ? '왼쪽' : '오른쪽';
        arrow.setAttribute('aria-label', `${destination.name}, ${side} 마당으로 이동`);
      }
    }

    function listen(target, event, handler, listenerOptions) {
      target.addEventListener(event, handler, listenerOptions);
      cleanups.push(() => target.removeEventListener(event, handler, listenerOptions));
    }
    function later(callback, delay) {
      const timer = browser.setTimeout(() => {
        timers.delete(timer);
        if (!destroyed) callback();
      }, delay);
      timers.add(timer);
      return timer;
    }
    // 매 프레임 같은 값을 다시 쓰지 않는다(서 있는 포켓몬은 스타일 계산을 건너뛴다).
    const writtenStyles = new WeakMap();
    function setStyle(element, property, value) {
      let written = writtenStyles.get(element);
      if (!written) writtenStyles.set(element, written = {});
      if (written[property] === value) return;
      written[property] = value;
      element.style[property] = value;
    }
    function pokemonName(id) { return pokemonList.find(pokemon => pokemon.id === id)?.name || '포켓몬'; }
    function currentIds() { return yardIds(storage?.state, themeId); }
    function capacity() { return rules.yardSize(storage.state, themeId).capacity; }
    function caughtIds() { return Array.isArray(storage?.state?.caught) ? storage.state.caught : []; }

    function loadImage(source) {
      if (!imageCache.has(source)) {
        const record = { image: new browser.Image(), failed: false, ready: false };
        record.image.crossOrigin = 'anonymous';
        record.image.onload = () => { record.ready = true; };
        record.image.onerror = () => { record.failed = true; };
        record.image.src = source;
        imageCache.set(source, record);
      }
      return imageCache.get(source);
    }

    // 말풍선을 가운데에(정수 px). 떠 있는 동안 화면을 돌려도 다시 맞춘다.
    function centerLine() {
      lineElement.style.left = Math.floor((root.clientWidth - (parseFloat(lineElement.style.width) || 0)) / 2) + 'px';
    }
    function say(kind, text) {
      const line = text || pickLine(kind, lastLine, random);
      if (!line) return;
      lastLine = line;
      lineElement.textContent = line;
      // 도트 말풍선 판(9칸 늘이기)이 반 픽셀에 걸리면 이음매가 비쳐 보여, 너비(짝수라 가운데 꼬리 자리도 정수)·높이·
      // 왼쪽 자리를 정수 px 로 고정한다.
      lineElement.style.width = '';
      lineElement.style.height = '';
      const box = browser.getComputedStyle(lineElement);
      const natural = Math.ceil(parseFloat(box.width));
      const width = natural + natural % 2;
      lineElement.style.height = Math.ceil(parseFloat(box.height)) + 'px';
      lineElement.style.width = width + 'px';
      centerLine();
      lineElement.classList.remove('visible');
      void lineElement.offsetWidth;
      lineElement.classList.add('visible');
      browser.clearTimeout(lineTimer);
      lineTimer = browser.setTimeout(() => lineElement.classList.remove('visible'), 2600);
    }

    // ---- 크기 맞추기 ----
    function readSafeArea() {
      const box = safeProbe.getBoundingClientRect();
      const width = browser.innerWidth;
      const height = browser.innerHeight;
      return { top: Math.max(0, box.top), left: Math.max(0, box.left), right: Math.max(0, width - box.right), bottom: Math.max(0, height - box.bottom) };
    }
    function relayout() {
      const width = root.clientWidth || browser.innerWidth;
      const height = root.clientHeight || browser.innerHeight;
      const safe = readSafeArea();
      const key = [width, height, safe.top, safe.right, safe.bottom, safe.left, browser.devicePixelRatio].join(':');
      if (key === layoutKey) return false;
      const previous = layout;
      layoutKey = key;
      layout = yardLayout(width, height, safe);
      keepOnIsland(layout, themeId);
      root.style.setProperty('--yard-scale', String(layout.scale));
      root.style.setProperty('--yard-tile', layout.tile + 'px');
      things = boardObstacles(layout, themeId).filter(box => !box.soft);
      placeFurniture();
      for (const actor of actors) {
        if (previous) {
          // 화면이 바뀌면 같은 비율 자리로 옮긴다.
          const ratioX = (actor.x - previous.walk.left) / Math.max(1, previous.walk.right - previous.walk.left);
          const ratioY = (actor.y - previous.walk.top) / Math.max(1, previous.walk.bottom - previous.walk.top);
          actor.x = layout.walk.left + ratioX * (layout.walk.right - layout.walk.left);
          actor.y = layout.walk.top + ratioY * (layout.walk.bottom - layout.walk.top);
        }
        measureActor(actor);
        Object.assign(actor, clampPoint(actor, actor.bounds));
        actor.target = actor.target ? clampPoint(actor.target, actor.bounds) : null;
        // 돌린 뒤의 자리가 배·연못 위나 버튼 밑이면 빈자리로 옮긴다.
        if (previous && !actor.canRest(actor)) Object.assign(actor, freeSpot(actor.bounds, actors.filter(other => other !== actor), random, SPOT_TRIES_MAX, actor.canRest, actor.box));
      }
      centerLine();
      for (const berry of berries) {
        if (previous) {
          const ratioX = (berry.x - previous.walk.left) / Math.max(1, previous.walk.right - previous.walk.left);
          const ratioY = (berry.y - previous.walk.top) / Math.max(1, previous.walk.bottom - previous.walk.top);
          berry.x = layout.walk.left + ratioX * (layout.walk.right - layout.walk.left);
          berry.y = layout.walk.top + ratioY * (layout.walk.bottom - layout.walk.top);
        }
        Object.assign(berry, clampPoint(berry, layout.walk));
        placeBerry(berry);
        if (berry.eater) berry.eater.target = clampPoint(berry, berry.eater.bounds);
      }
      return true;
    }
    // 바닥 시트 + 이 마을 바닥 그림. 바닥 그림을 못 받으면 흙밭으로 그린다(null).
    const groundSources = groundSourcesFor(themeId);
    function paintGround() {
      if (!layout || Object.keys(groundSources).some(name => groundImages[name] === undefined)) return;
      drawGround(canvas, groundImages, layout, browser.devicePixelRatio, themeId, controlBoxes(layout), null, furnitureBoxes);
    }
    // 가구는 마을 바닥에 바로 놓인다. 가구와 겹치는 바닥 물건과 장식은 그리지 않는다.
    const furnitureKeyOf = state => JSON.stringify([rules.yardGeneration(state) >= 2, state.furniture?.moves]);
    function placeFurniture() {
      const state = storage.state;
      const canDecorate = rules.yardGeneration(state) >= 2;
      furnitureKey = furnitureKeyOf(state);
      decorateButton.hidden = !canDecorate;
      furnitureBoxes = canDecorate && global.FurnitureScene ? global.FurnitureScene.placeInYard(layout, state, themeId, furnitureLayer) : [];
      paintGround();
      placeDecor();
    }
    const underFurniture = box => furnitureBoxes.some(other => boxesTouch(box, other));
    // 바람에 흔들리는 데이지·풀, 날아가는 나뭇잎. 자리는 바닥과 같은 씨앗으로 정한다.
    function placeDecor() {
      decor.replaceChildren();
      const particles = particlesFor(themeId);
      for (const prop of propsFor(themeId, layout)) {
        const size = PROP_SIZE * Math.max(1, layout.scale - 1);
        if (underFurniture(boxAt(prop.x - size / 2, prop.y - size, size))) continue;
        const piece = document.createElement('i');
        piece.className = 'yard-prop';
        piece.style.backgroundImage = `url('${propSheet(themeId)}')`;
        piece.style.setProperty('--prop-index', String(prop.index));
        piece.style.translate = `${prop.x}px ${prop.y}px`;
        decor.append(piece);
      }
      if (particles === 'snow' || particles === 'stars') {
        // 내리는 눈송이·반짝이는 별(CSS yard-snowfall·yard-twinkle). 움직임 줄이기면 css 가 숨긴다.
        const flakeRandom = seededRandom(Math.round(layout.width) * 13 + Math.round(layout.height));
        for (let index = 0; index < 24; index++) {
          const flake = document.createElement('i');
          flake.className = (particles === 'snow' ? 'yard-snowflake' : 'yard-star') + (index % 3 === 0 ? ' big' : '');
          flake.style.left = (flakeRandom() * 100).toFixed(1) + '%';
          if (particles === 'stars') flake.style.top = (flakeRandom() * 100).toFixed(1) + '%';
          flake.style.animationDuration = (7 + flakeRandom() * 6).toFixed(1) + 's, ' + (2.5 + flakeRandom() * 2).toFixed(1) + 's';
          flake.style.animationDelay = `${-(flakeRandom() * 12).toFixed(1)}s, ${-(flakeRandom() * 3).toFixed(1)}s`;
          decor.append(flake);
        }
        return;
      }
      if (particles === 'none') return;
      if (particles === 'petals' || particles === 'leaves') {
        const area = layout.walk;
        for (let index = 0; index < 5; index++) {
          const leaf = document.createElement('i');
          leaf.className = 'yard-leaf' + (particles === 'petals' ? ' pink' : '');
          leaf.style.top = Math.round(area.top + (index + .5) / 5 * (area.bottom - area.top) - layout.tile) + 'px';
          leaf.style.animationDelay = `${-(index * 3.1).toFixed(1)}s, 0s`;
          decor.append(leaf);
        }
        return;
      }
      const area = layout.walk;
      plantsFor(layout, groundPlan(layout, browser.devicePixelRatio, themeId, controlBoxes(layout)).boxes).forEach(({ x, y, delay }, index) => {
        if (underFurniture(boxAt(x, y, layout.tile))) return;
        const piece = document.createElement('i');
        piece.className = index % 2 === 0 ? 'yard-daisy' : 'yard-tuft';
        piece.style.translate = `${x}px ${y}px`;
        piece.style.animationDelay = `${-delay.toFixed(2)}s`;
        decor.append(piece);
      });
      for (let index = 0; index < 3; index++) {
        const leaf = document.createElement('i');
        leaf.className = 'yard-leaf' + (index === 1 ? ' pink' : '');
        leaf.style.top = Math.round(area.top + (index + .5) / 3 * (area.bottom - area.top) - layout.tile) + 'px';
        leaf.style.animationDelay = `${-(index * 4.3).toFixed(1)}s, 0s`;
        decor.append(leaf);
      }
    }

    // ---- 포켓몬 ----
    // 발 자리 point 에 서면 그림 상자 box 가 아래쪽 모서리 버튼(꾸미기·달리기·먹이·친구)이나 양옆 화살표에 가려지는지.
    function underButton(point, box) {
      const rootBox = root.getBoundingClientRect();
      for (const button of [decorateButton, jumpButton, feedButton, partyButton, ...yardArrows]) {
        if (button.hidden) continue;
        const rect = button.getBoundingClientRect();
        if (!rect.width) continue;
        const aside = point.x + box.right <= rect.left - rootBox.left || point.x + box.left >= rect.right - rootBox.left;
        const above = point.y + box.bottom <= rect.top - rootBox.top;
        const below = point.y + box.top >= rect.bottom - rootBox.top;
        if (!aside && !above && !below) return true;
      }
      return false;
    }
    // 발 자리 point 가 판에 그려진 물건(연못·집·나무) 위인지. 지나갈 수는 있어도 그 위에서 쉬지는 않는다.
    function onThing(point) {
      return things.some(box => point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom);
    }
    // 서로 비킬 때 재는 크기(avoidance): 그림 반폭과 키.
    function bodySize(actor, box) {
      actor.half = (box.right - box.left) / 2;
      actor.tall = -box.top;
    }
    // 포켓몬 한 마리의 배율, 모든 장면을 합친 그림 상자(발 기준 px), 그 그림이 화면 안에 다 보이는 발 자리 범위.
    // 화면 크기가 바뀌거나 픽셀 그림을 못 받아 3D 그림으로 바뀌면 다시 잰다.
    function measureActor(actor) {
      const reach = actor.fallback ? null : spriteReach(actor.data, actor.id);
      if (reach) {
        const scale = pokemonScale(layout);
        actor.scale = scale;
        actor.box = reachBox(reach, scale);
      } else {
        const size = Math.round(layout.pokemonSize * 1.05);
        actor.scale = 1;
        actor.box = { left: -size / 2, right: size / 2, top: -size, bottom: 0 };
      }
      bodySize(actor, actor.box);
      actor.bounds = standRoom(layout, actor.box);
      actor.canRest = point => !underButton(point, actor.box) && !onThing(point);
      actor.frameKey = '';
    }
    // order: 처음 들어올 때 하나씩 차례로 튀어나오게 하는 순번(나중에 더한 포켓몬은 0).
    function createActor(id, order) {
      const shadow = document.createElement('span');
      shadow.className = 'yard-shadow';
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'yard-pokemon';
      node.dataset.yardId = String(id);
      node.setAttribute('aria-label', pokemonName(id));
      const sprite = document.createElement('span');
      sprite.className = 'yard-sprite';
      node.append(sprite);
      fieldLayer.append(shadow, node);
      const data = sprites[id];
      const actor = {
        id, x: 0, y: 0, target: null, mode: 'idle', wait: 0,
        dir: 'front', clock: 0, boost: 1, node, sprite, shadow, data,
        scale: 1, frameKey: '', fallback: !data || !companionView, leaving: false
      };
      measureActor(actor);
      // 처음 놓을 때는 넉넉히 뽑아 고르게 흩어 놓는다(뒤에 놓는 포켓몬이 설 빈 자리가 남게).
      Object.assign(actor, freeSpot(actor.bounds, actors, random, SPOT_TRIES_MAX, actor.canRest, actor.box));
      actor.wait = .6 + random() * 2.5;
      actor.clock = random() * 3;
      if (data) {
        loadImage(global.PokemonAssets.sprite(data.walk) || '');
        loadImage(global.PokemonAssets.sprite(data.idle) || '');
      }
      if (!reduced) {
        // 등장 톡: css/yard.css yard-pop 1.24초, 한 마리씩 0.32초 간격(2026-11-13 「2배 느리게」).
        for (const element of [sprite, shadow]) {
          element.classList.add('is-popping');
          element.style.animationDelay = (order * .32).toFixed(2) + 's';
        }
        later(() => {
          for (const element of [sprite, shadow]) {
            element.classList.remove('is-popping');
            element.style.animationDelay = '';
          }
        }, 1400 + order * 320);
      }
      actors.push(actor);
      return actor;
    }
    function removeActor(actor) {
      if (actor.leaving) return;
      actor.leaving = true;
      releaseBerry(actor);
      const finish = () => {
        actor.node.remove();
        actor.shadow.remove();
        const index = actors.indexOf(actor);
        if (index >= 0) actors.splice(index, 1);
      };
      if (reduced) { finish(); return; }
      actor.sprite.classList.add('is-leaving');
      actor.shadow.classList.add('is-leaving');
      later(finish, 360);
    }
    // 저장된 마당 목록과 화면의 포켓몬을 맞춘다(고르기·다른 기기 저장·새로고침 모두 이 길로 온다).
    function reconcile(entering = false) {
      if (!layout) return;
      const ids = currentIds();
      for (const actor of [...actors]) if (!ids.includes(actor.id)) removeActor(actor);
      let order = 0;
      for (const id of ids) {
        if (actors.some(actor => actor.id === id && !actor.leaving)) continue;
        createActor(id, entering ? order : 0);
        order++;
      }
      countElement.textContent = ids.length ? ` ${ids.length}마리` : '';
      updateEmpty(ids);
      draw();
    }
    function updateEmpty(ids) {
      const caught = caughtIds();
      if (!caught.length) {
        emptyElement.hidden = false;
        emptyElement.innerHTML = '<p>포켓몬을 잡아서 데려오자!</p><button class="button" type="button" data-action="regions">모험 가기</button>';
        partyButton.hidden = true;
        feedButton.hidden = true;
        jumpButton.hidden = true;
        return;
      }
      emptyElement.hidden = true;
      emptyElement.replaceChildren();
      partyButton.hidden = false;
      jumpButton.hidden = false;
      feedButton.hidden = !ids.length;
      if (!ids.length && feeding) setFeeding(false, true);
      partyButton.classList.toggle('is-calling', ids.length === 0);
    }

    // 픽셀 시트의 지금 프레임을 그린다. 시트가 없거나 못 읽으면 3D 앞모습을 작게 대신 보여 준다.
    function drawActor(actor) {
      const moving = actor.mode === 'walk' && !reduced;
      const frame = !actor.fallback ? companionView.animationFor(actor.data, actor.dir, moving, actor.clock, reduced) : null;
      const record = frame ? loadImage(frame.src) : null;
      const wasFallback = actor.fallback;
      if (record?.failed) actor.fallback = true;
      const ready = frame && record?.ready && record.image.naturalWidth === frame.width * frame.columns && record.image.naturalHeight === frame.height * frame.rows;
      if (frame && record?.ready && !ready) actor.fallback = true;
      if (actor.fallback && !wasFallback) {
        measureActor(actor);
        Object.assign(actor, clampPoint(actor, actor.bounds));
      }
      const node = actor.node;
      const sprite = actor.sprite;
      if (ready) {
        const scale = actor.scale;
        const width = frame.width * scale;
        const height = frame.height * scale;
        const sheetKey = frame.src + ':' + frame.row + ':' + scale;
        if (actor.frameKey !== sheetKey) {
          actor.frameKey = sheetKey;
          // 노드(누르는 상자·강조 테두리·이름표 기준)는 지금 자세(걷기·서기, 보는 쪽)의 그림 상자다. 장면 칸 전체로 두면
          // 파이어(80×96도트 칸)는 아이패드에서 240×288px 가 되어 둘레 땅과 뒤에 선 작은 포켓몬을 누를 수 없다.
          actor.shown = reachBox(spriteReach(actor.data, actor.id, frame.mode, frame.row), scale);
          bodySize(actor, actor.shown);
          node.classList.remove('is-fallback');
          node.style.width = actor.shown.right - actor.shown.left + 'px';
          node.style.height = actor.shown.bottom - actor.shown.top + 'px';
          sprite.style.width = width + 'px';
          sprite.style.height = height + 'px';
          sprite.style.backgroundImage = `url("${frame.src}")`;
          sprite.style.backgroundSize = `${width * frame.columns}px ${height * frame.rows}px`;
        }
        setStyle(sprite, 'backgroundPosition', `${-frame.column * width}px ${-frame.row * height}px`);
        const anchorX = actor.id === 25 && frame.body ? frame.body[0] : frame.ground[0];
        const left = Math.round(actor.x - anchorX * scale);
        const top = Math.round(actor.y - frame.ground[1] * scale);
        const nodeLeft = Math.round(actor.x + actor.shown.left);
        const nodeTop = Math.round(actor.y + actor.shown.top);
        setStyle(node, 'transform', `translate(${nodeLeft}px, ${nodeTop}px)`);
        // 장면 칸은 노드 안에서 발 기준점이 맞는 자리에 둔다.
        setStyle(sprite, 'translate', `${left - nodeLeft}px ${top - nodeTop}px`);
        const [boundsX, boundsY, boundsWidth, boundsHeight] = frame.bounds;
        actor.visible = { left: left + boundsX * scale, top: top + boundsY * scale, right: left + (boundsX + boundsWidth) * scale, bottom: top + (boundsY + boundsHeight) * scale };
        const shadowWidth = Math.round(Math.max(24, frame.bounds[2] * scale * .8));
        setStyle(actor.shadow, 'width', shadowWidth + 'px');
        setStyle(actor.shadow, 'transform', `translate(${Math.round(actor.x - shadowWidth / 2)}px, ${Math.round(actor.y - 5)}px)`);
        if (node.dataset.spriteKind !== 'pixel') node.dataset.spriteKind = 'pixel';
        if (node.dataset.direction !== actor.dir) node.dataset.direction = actor.dir;
      } else if (actor.fallback) {
        const size = actor.box.right - actor.box.left;
        const sheetKey = 'model:' + size;
        if (actor.frameKey !== sheetKey) {
          actor.frameKey = sheetKey;
          actor.shown = actor.box;
          node.classList.add('is-fallback');
          node.style.width = size + 'px';
          node.style.height = size + 'px';
          sprite.style.width = size + 'px';
          sprite.style.height = size + 'px';
          sprite.style.backgroundImage = `url("${global.PokemonAssets.image(actor.id)}")`;
          sprite.style.backgroundSize = 'contain';
          sprite.style.backgroundPosition = 'center bottom';
        }
        setStyle(sprite, 'scale', actor.dir === 'right' ? '-1 1' : '');
        setStyle(sprite, 'translate', '');
        setStyle(node, 'transform', `translate(${Math.round(actor.x - size / 2)}px, ${Math.round(actor.y - size)}px)`);
        actor.visible = { left: actor.x - size / 2, top: actor.y - size, right: actor.x + size / 2, bottom: actor.y };
        setStyle(actor.shadow, 'width', Math.round(size * .6) + 'px');
        setStyle(actor.shadow, 'transform', `translate(${Math.round(actor.x - size * .3)}px, ${Math.round(actor.y - 5)}px)`);
        if (node.dataset.spriteKind !== 'fallback') node.dataset.spriteKind = 'fallback';
        if (node.dataset.direction !== actor.dir) node.dataset.direction = actor.dir;
      } else {
        setStyle(node, 'transform', `translate(${Math.round(actor.x)}px, ${Math.round(actor.y)}px)`);
      }
      // 앞뒤 순서는 발밑 y. 말풍선을 띄운 포켓몬은 잠깐 맨 앞으로.
      setStyle(node, 'zIndex', String(10 + Math.round(actor.y) + (actor.talking ? 4000 : 0)));
    }
    function draw() {
      if (!layout) return;
      for (const actor of actors) drawActor(actor);
    }

    function showEmote(actor, name) {
      actor.node.querySelector('.yard-emote')?.remove();
      const emote = document.createElement('img');
      emote.className = 'yard-emote';
      emote.alt = '';
      emote.src = `img/yard/emote-${name}.png`;
      actor.node.append(emote);
      later(() => emote.remove(), 1300);
    }
    function showName(actor, duration = 1700) {
      actor.node.querySelector('.yard-name')?.remove();
      const bubble = document.createElement('span');
      bubble.className = 'yard-name';
      bubble.textContent = pokemonName(actor.id);
      actor.node.append(bubble);
      // 이름표가 위쪽 버튼 줄 뒤나 화면 옆으로 나가면 그만큼 안으로 옮긴다(머리 위에 자리가 없으면 머리에 겹쳐 보인다).
      const box = actor.shown || actor.box;
      const center = Math.round(actor.x + box.left) + (box.right - box.left) / 2;
      const half = bubble.offsetWidth / 2;
      let shiftX = Math.max(0, layout.inside.left + 4 - (center - half)) + Math.min(0, layout.inside.right - 4 - (center + half));
      const shiftY = Math.max(0, layout.inside.top - (Math.round(actor.y + box.top) + bubble.offsetTop));
      // 옆 마당 화살표 밑에 들어가는 이름표는 화살표 안쪽으로 비킨다.
      const top = Math.round(actor.y + box.top) + bubble.offsetTop + shiftY;
      for (const arrow of yardArrows) {
        const arrowRight = arrow.offsetLeft + arrow.offsetWidth;
        const aside = center + shiftX + half <= arrow.offsetLeft || center + shiftX - half >= arrowRight;
        const apart = top + bubble.offsetHeight <= arrow.offsetTop || top >= arrow.offsetTop + arrow.offsetHeight;
        if (arrow.hidden || aside || apart) continue;
        shiftX = arrow.dataset.yardDirection === 'previous' ? arrowRight + 4 + half - center : arrow.offsetLeft - 4 - half - center;
      }
      if (shiftX || shiftY) bubble.style.translate = `calc(-50% + ${Math.round(shiftX)}px) ${Math.round(shiftY)}px`;
      actor.talking = true;
      later(() => {
        if (!bubble.isConnected) return;
        bubble.remove();
        actor.talking = false;
      }, duration);
    }
    function highlight(id) {
      const actor = actors.find(item => item.id === id && !item.leaving);
      if (!actor) return;
      const duration = 3600;
      actor.node.classList.add('is-highlighted');
      showName(actor, duration);
      actor.node.focus({ preventScroll: true });
      draw();
      later(() => actor.node.classList.remove('is-highlighted'), duration);
    }
    function hop(actor) {
      if (reduced) return;
      actor.sprite.classList.remove('is-hopping');
      void actor.sprite.offsetWidth;
      actor.sprite.classList.add('is-hopping');
      later(() => actor.sprite.classList.remove('is-hopping'), 520);
    }
    function pet(actor) {
      actor.mode = 'idle';
      actor.wait = 1.6 + random();
      actor.target = null;
      actor.boost = 1;
      actor.dir = 'front';
      hop(actor);
      cry(actor.id);
      showEmote(actor, ['heart', 'happy', 'star'][Math.floor(random() * 3)]);
      showName(actor);
      say('pet');
      draw();
    }
    // ---- 먹이 주기 ----
    function placeBerry(berry) {
      berry.node.style.left = Math.round(berry.x) + 'px';
      berry.node.style.top = Math.round(berry.y) + 'px';
      berry.node.style.zIndex = String(9 + Math.round(berry.y));
    }
    function setFeeding(on, quiet = false) {
      feeding = on;
      root.classList.toggle('is-feeding', on);
      feedButton.setAttribute('aria-pressed', String(on));
      updateMeals();
      if (!quiet) say(on ? 'feedOn' : 'feedOff');
    }
    // 남은 수는 먹이 주기를 켰을 때만 보인다(css). 다 쓰면 흐리게 두고, 누르면 까닭을 말해 주려고 disabled 로 두지 않는다.
    function updateMeals() {
      const gone = meals.left <= 0;
      feedButton.querySelector('.yard-meal-count').textContent = meals.left;
      feedButton.classList.toggle('is-used-up', gone);
      feedButton.setAttribute('aria-label', gone ? '먹이 주기, 지금은 배불러요' : `먹이 주기, ${meals.left}번 남음`);
    }
    function releaseBerry(actor) {
      const berry = berries.find(item => item.eater === actor);
      if (berry) berry.eater = null;
      actor.berry = null;
      assignBerries();
    }
    // 먹이마다 가장 가까운 한가한 포켓몬이 달려간다.
    function assignBerries() {
      for (const berry of berries) {
        if (berry.eater) continue;
        let best = null;
        let bestDistance = Infinity;
        for (const actor of actors) {
          if (actor.leaving || actor.berry) continue;
          const distance = Math.hypot(actor.x - berry.x, actor.y - berry.y);
          if (distance < bestDistance) { best = actor; bestDistance = distance; }
        }
        if (!best) return;
        berry.eater = best;
        best.berry = berry;
        showEmote(best, 'exclaim');
        if (reduced) continue;
        best.target = clampPoint(berry, best.bounds);
        best.mode = 'walk';
        best.boost = 2.2;
      }
    }
    function dropBerry(point) {
      const served = serveMeal(meals, berries.length);
      if (served !== 'ok') { say(served); return; }
      if (meals.left > 0) updateMeals();
      else setFeeding(false, true);
      const spot = clampPoint(point, layout.walk);
      const node = document.createElement('img');
      node.className = 'yard-berry';
      node.alt = '';
      node.draggable = false;
      node.src = global.PokemonAssets?.berry?.() || '';
      fieldLayer.append(node);
      const berry = { x: spot.x, y: spot.y, node, eater: null };
      berries.push(berry);
      placeBerry(berry);
      sound('tap');
      assignBerries();
      // 움직임을 줄인 설정에서는 걷지 않으므로 바로 먹는다.
      if (reduced && berry.eater) eat(berry.eater);
    }
    function eat(actor) {
      const berry = actor.berry;
      if (!berry) return;
      berry.node.remove();
      const index = berries.indexOf(berry);
      if (index >= 0) berries.splice(index, 1);
      actor.berry = null;
      actor.mode = 'idle';
      actor.wait = 1.6 + random();
      actor.target = null;
      actor.boost = 1;
      actor.dir = 'front';
      hop(actor);
      cry(actor.id);
      showEmote(actor, 'heart');
      showName(actor);
      say(meals.left <= 0 && !berries.length ? 'mealsGone' : 'eat');
      assignBerries();
      draw();
    }
    function callTo(point) {
      const walking = actors.filter(actor => !actor.leaving);
      if (!walking.length) return;
      const spacing = layout.tile * .9;
      const picked = gatherTargets(clampPoint(point, layout.walk), walking, Math.min(3, walking.length), spacing, layout.walk);
      for (const { actor, target } of picked) {
        showEmote(actor, 'exclaim');
        if (reduced) continue;
        actor.target = clampPoint(target, actor.bounds);
        actor.mode = 'walk';
        actor.boost = 2.2;
      }
      global.AdventureMotion?.ripple?.(point.x, point.y, root);
      say('call');
    }

    // ---- 고르기 창 ----
    function pickerTitle(count) {
      const limit = capacity();
      return `<h2 id="modal-title" class="yard-picker-title" aria-label="마당 친구 ${count}마리, ${limit}마리까지"><img src="img/art/balls/ball-red-small.png" alt=""><span class="yard-count${count >= limit ? ' full' : ''}">${count} / ${limit}</span></h2>`;
    }
    function openPicker() {
      if (typeof showModal !== 'function') return;
      asking = null;
      showModal(pickerTitle(currentIds().length), '<div class="yard-picker-tools"><button type="button" class="button secondary small yard-clear" data-yard-action="clear"><span class="ui-icon icon-eraser" aria-hidden="true"></span>모두 빼기</button></div><div class="yard-picker"></div>', 'modal--wide yard-picker-modal');
      updatePicker();
    }
    function createPickerCard(pokemon) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'yard-choice';
      card.dataset.yardPick = pokemon.id;
      card.innerHTML = `<img src="${global.PokemonAssets.image(pokemon.id, 'thumb')}" alt="" loading="lazy"><span class="yard-choice-mark" aria-hidden="true"></span><span class="yard-choice-where" aria-hidden="true"></span>`;
      return card;
    }
    function layoutPicker(picker) {
      const scrollTop = picker.scrollTop;
      picker.style.gridTemplateRows = '';
      const height = picker.clientHeight;
      const lastCard = picker.lastElementChild;
      if (lastCard && lastCard.offsetTop + lastCard.offsetHeight > height) {
        // 실제 줄 높이를 재고 첫 화면의 온전한 줄들에 여유를 나눠, 다음 줄의 윗부분만 드러낸다.
        const peek = 14;
        const rows = [];
        for (const card of picker.children) {
          const top = card.offsetTop;
          if (top + peek > height) break;
          if (top !== rows.at(-1)?.top) rows.push({ top, height: card.offsetHeight });
        }
        const next = rows.pop();
        if (rows.length) {
          const extra = (height - peek - next.top) / rows.length;
          picker.style.gridTemplateRows = rows.map(row => `minmax(${row.height + extra}px, max-content)`).join(' ');
        }
      }
      picker.scrollTop = scrollTop;
    }
    function updatePicker() {
      const picker = document.querySelector('.yard-picker');
      if (!picker) return;
      const { ids, choices } = pickerState(storage?.state, themeId);
      const limit = capacity();
      const full = ids.length >= limit;
      const shown = pickerPokemon(pokemonList, choices);
      let cards = [...picker.querySelectorAll('[data-yard-pick]')];
      const focusedCard = picker.contains(document.activeElement) ? document.activeElement : null;
      const scrollTop = picker.scrollTop;
      const focusWasVisible = focusedCard && focusedCard.offsetTop + focusedCard.offsetHeight > scrollTop &&
        focusedCard.offsetTop < scrollTop + picker.clientHeight;
      const orderChanged = cards.length !== shown.length || shown.some((pokemon, index) => Number(cards[index].dataset.yardPick) !== pokemon.id);
      let layoutChanged = orderChanged || !picker.firstChild;
      if (layoutChanged) {
        const existing = new Map(cards.map(card => [Number(card.dataset.yardPick), card]));
        cards = shown.map(pokemon => existing.get(pokemon.id) || createPickerCard(pokemon));
        if (cards.length) picker.replaceChildren(...cards);
        else picker.innerHTML = '<p class="yard-picker-empty">포켓몬을 잡아서 데려오자!</p>';
      }
      // 「모두 빼기」는 마당에 한 마리라도 있을 때만 누를 수 있다.
      const clear = document.querySelector('.yard-picker-tools [data-yard-action="clear"]');
      if (clear) clear.disabled = ids.length === 0;
      for (const [index, card] of cards.entries()) {
        const { id, name } = shown[index];
        const { inYard, where, destination } = choices.get(id);
        const elsewhere = Boolean(destination);
        const locked = full && !inYard && !elsewhere;
        const location = where.join(', ');
        const label = card.querySelector('.yard-choice-where');
        const linesChanged = label.childElementCount !== where.length;
        if (linesChanged || where.some((name, index) => label.children[index].textContent !== name)) {
          if (linesChanged) layoutChanged = true;
          label.replaceChildren(...where.map(name => {
            const line = document.createElement('span');
            line.textContent = name;
            return line;
          }));
        }
        card.classList.toggle('active', inYard);
        card.classList.toggle('elsewhere', elsewhere);
        card.classList.toggle('locked', locked);
        card.setAttribute('aria-label', location ? `${name}, ${location}` : name);
        if (elsewhere) card.removeAttribute('aria-pressed');
        else card.setAttribute('aria-pressed', String(inYard));
        if (locked) card.setAttribute('aria-disabled', 'true');
        else card.removeAttribute('aria-disabled');
      }
      const title = document.querySelector('.yard-picker-title');
      if (title) {
        title.setAttribute('aria-label', `마당 친구 ${ids.length}마리, ${limit}마리까지`);
        const count = title.querySelector('.yard-count');
        count.textContent = `${ids.length} / ${limit}`;
        count.classList.toggle('full', full);
      }
      if (layoutChanged) layoutPicker(picker);
      if (orderChanged) picker.scrollTop = scrollTop;
      if (focusedCard && picker.contains(focusedCard)) {
        if (document.activeElement !== focusedCard) focusedCard.focus({ preventScroll: true });
        if (layoutChanged && focusWasVisible) focusedCard.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    function pick(id, choice) {
      const change = toggleYard(storage.state, themeId, id);
      if (change.result === 'invalid') return;
      if (change.result === 'visit') {
        asking = { id, scrollTop: choice.closest('.yard-picker').scrollTop };
        if (themeOpen(change.destination, storage.state)) askElsewhere();
        else options.confirmOpen?.(change.destination, { pokemonId: id, pokemonName: pokemonName(id), onCancel: backToPicker });
        return;
      }
      if (change.result === 'full') {
        say('full');
        sound('wrong');
        const count = document.querySelector('.yard-count');
        for (const element of [count, choice]) {
          if (!element || reduced) continue;
          element.classList.remove('is-shaking');
          void element.offsetWidth;
          element.classList.add('is-shaking');
        }
        return;
      }
      storage.update(yardPatch(storage.state, themeId, change.ids), true);
      if (change.result === 'added') { cry(id); say('add'); }
      else say(change.ids.length ? 'remove' : 'empty');
    }
    // ---- 다른 마당 친구: 그 마을로 가기 / 여기 친구랑 바꾸기 ----
    // asking: 지금 묻고 있는 친구와 고르기 창의 보던 자리. 창이 바뀌자마자 들어온 두 번째 누르기는 새 창의 버튼을 누르지 않게 거른다.
    let asking = null;
    let windowChangedAt = -DOUBLE_TAP_MS;
    function doubleTap() { return browser.performance.now() - windowChangedAt < DOUBLE_TAP_MS; }
    function backToPicker() {
      if (destroyed) return;
      const { id, scrollTop } = asking;
      openPicker();
      const picker = document.querySelector('.yard-picker');
      picker.scrollTop = scrollTop;
      picker.querySelector(`[data-yard-pick="${id}"]`)?.focus({ preventScroll: true });
    }
    function thumb(id) { return `<img class="yard-ask-friend" src="${global.PokemonAssets.image(id, 'thumb')}" alt="">`; }
    function askKey() { return JSON.stringify([toggleYard(storage.state, themeId, asking.id), themeOpen(toggleYard(storage.state, themeId, asking.id).destination, storage.state)]); }
    function showAsk(title, content, spoken) {
      asking.key = askKey();
      windowChangedAt = browser.performance.now();
      showModal(`<h2 id="modal-title">${title}</h2>`, content, 'modal--form yard-ask-modal');
      // 닫기·창 바깥·Esc 는 모두 이 버튼을 누른다(game.js showModal). 창을 다 닫지 않고 고르기 창의 보던 자리로 간다.
      document.querySelector('.yard-ask-modal .close-button').addEventListener('click', event => {
        event.stopPropagation();
        backToPicker();
      });
      options.read?.(spoken);
    }
    function askElsewhere() {
      const { id } = asking;
      const { ids, destination } = toggleYard(storage.state, themeId, id);
      const place = theme(destination).name;
      const { josa } = global.PokemonText;
      const toPlace = josa(place, '으로/로');
      const waiting = `${josa(pokemonName(id), '이/가')} 기다리고 있어!`;
      const arrow = '<span class="ui-icon icon-arrow-right"></span>';
      const bring = ids.length === 0;
      // 풀밭 마당은 판 그림 파일이 없어 바닥 타일로 그린다.
      const sheet = boardSheet(destination);
      const placeArt = sheet ? `<img class="yard-ask-place" src="${sheet}" alt="">` : '<canvas class="yard-ask-place"></canvas>';
      const moveArt = bring
        ? `${thumb(id)}${arrow}<span class="ui-icon icon-yard"></span>`
        : `${thumb(id)}<span class="yard-ask-arrows">${arrow}${arrow}</span>${thumb(ids[0])}`;
      showAsk(escapeHtml(waiting), `<div class="yard-ask-choices">
        <button type="button" class="button secondary yard-ask-choice" data-yard-ask="go"><span class="yard-ask-art" aria-hidden="true">${placeArt}</span><span>${escapeHtml(toPlace)} 가기</span></button>
        <button type="button" class="button secondary yard-ask-choice" data-yard-ask="${bring ? 'bring' : 'swap'}"><span class="yard-ask-art" aria-hidden="true">${moveArt}</span><span>${bring ? '여기로 데려오기' : '여기 친구랑 바꾸기'}</span></button>
      </div>`, `${waiting} ${toPlace} 갈까? ${bring ? '여기로 데려올까?' : '여기 친구랑 바꿀까?'}`);
      const canvasArt = document.querySelector('canvas.yard-ask-place');
      if (canvasArt) {
        const { board, ...tiles } = groundImages;
        const height = Math.round(240 * canvasArt.clientHeight / canvasArt.clientWidth);
        drawGround(canvasArt, tiles, yardLayout(240, height, { top: -TOUCH - 8 }), 1, destination);
      }
      document.querySelector('[data-yard-ask="go"]').focus({ preventScroll: true });
    }
    function askSwapFriend() {
      asking.choosing = true;
      const ids = currentIds(); // 맵에 나와 있는 친구(reconcile)와 같은 목록
      const columns = ids.length > 5 ? Math.ceil(ids.length / 2) : ids.length;
      const cards = ids.map(id => `<button type="button" class="yard-choice" data-yard-swap="${id}" aria-label="${escapeHtml(pokemonName(id))}"><img src="${global.PokemonAssets.image(id, 'thumb')}" alt=""></button>`).join('');
      showAsk(`${thumb(asking.id)}누구랑 바꿀까?`, `<div class="yard-swap-list" style="--columns:${columns}">${cards}</div>`, '누구랑 바꿀까?');
      document.querySelector('[data-yard-swap]').focus({ preventScroll: true });
    }
    // 묻는 사이 다른 기기·다른 창의 기록이 합쳐져 두 마당이 바뀌었으면 지금 기록으로 다시 묻고, 물을 것이 없어졌으면 고르기 창으로 돌아간다.
    function refreshAsk() {
      if (!asking?.key) return;
      if (!document.querySelector('.yard-ask-modal')) { asking = null; return; }
      if (asking.key === askKey()) return;
      const { ids, result, destination } = toggleYard(storage.state, themeId, asking.id);
      if (result !== 'visit' || !themeOpen(destination, storage.state)) backToPicker();
      else if (asking.choosing && ids.length) askSwapFriend();
      else askElsewhere();
    }
    function swapFriend(otherId) {
      const { id, scrollTop } = asking;
      asking = null; // 저장 알림(savechange)이 이 창을 다시 그리지 않게 먼저 비운다.
      let swapped = null;
      const saved = storage.updateYards(state => {
        swapped = swapYards(state, themeId, id, otherId);
        return swapped?.patch;
      });
      if (destroyed) return;
      if (!saved) {
        asking = { id, scrollTop };
        backToPicker();
        if (swapped) options.notify?.(storage.status);
        return;
      }
      windowChangedAt = browser.performance.now();
      closeModal();
      const { josa } = global.PokemonText;
      const line = otherId === null
        ? `${josa(pokemonName(id), '이/가')} 왔어!`
        : `${josa(pokemonName(otherId), '은/는')} ${josa(theme(swapped.destination).name, '으로/로')} 갔어!`;
      say('', line);
      standBelowLine(id);
      highlight(id);
      options.read?.(line);
    }
    // 새로 온 친구의 이름과 그림이 말풍선에 가리지 않게 그 아래에 세운다.
    function standBelowLine(id) {
      const actor = actors.find(item => item.id === id && !item.leaving);
      if (!actor) return;
      const nameHeight = 32;
      const top = lineElement.offsetTop + lineElement.offsetHeight + nameHeight;
      const clear = point => point.y + actor.box.top >= top;
      if (clear(actor)) return;
      const others = actors.filter(item => item !== actor);
      Object.assign(actor, freeSpot(actor.bounds, others, random, SPOT_TRIES_MAX, point => clear(point) && actor.canRest(point), actor.box));
    }
    function answer(choice) {
      if (choice === 'swap') { askSwapFriend(); return; }
      if (choice === 'bring') { swapFriend(null); return; }
      const { id } = asking;
      const { destination } = toggleYard(storage.state, themeId, id);
      asking = null;
      closeModal();
      options.onPick?.(destination, false, id);
    }
    // 「모두 빼기」(2026-11-14 사용자 「마당에 새로 포켓몬 풀어둘때 전체 체크 해제하는 기능」): 마당을 한 번에 비우고 새로 고르게 한다.
    // 고른 적 없는 처음 마당(잡은 포켓몬 10마리 기본값)도 빈 마당으로 저장한다.
    function clearYard() {
      if (!currentIds().length) return;
      storage.update(yardPatch(storage.state, themeId, []), true);
      updatePicker();
      say('empty');
    }

    // ---- 입력 ----
    listen(root, 'pointerdown', event => {
      if (event.button > 0 || !layout || doubleTap()) return;
      if (event.target.closest('button, a, .yard-empty')) return;
      const box = root.getBoundingClientRect();
      const point = { x: event.clientX - box.left, y: event.clientY - box.top };
      if (feeding) dropBerry(point);
      else callTo(point);
    });
    listen(root, 'click', event => {
      if (doubleTap()) return;
      if (event.target.closest('[data-yard-action="decorate"]')) { options.onDecorate?.(); return; }
      const arrow = event.target.closest('[data-yard-direction]');
      if (arrow && !arrow.hidden) {
        const destination = adjacentThemes(storage?.state, themeId)[arrow.dataset.yardDirection];
        if (destination) options.onPick?.(destination.id, event.detail === 0);
        return;
      }
      const pokemonButton = event.target.closest('[data-yard-id]');
      if (pokemonButton) {
        const actor = actors.find(item => item.id === Number(pokemonButton.dataset.yardId) && !item.leaving);
        if (actor) pet(actor);
        return;
      }
      if (event.target.closest('[data-yard-action="jump"]')) {
        if (options.jumpLocked?.()) say('', LINES.jumpLocked[0]);
        else options.onJump?.();
        return;
      }
      if (event.target.closest('[data-yard-action="feed"]')) {
        if (meals.left <= 0) say('mealsGone');
        else setFeeding(!feeding);
        return;
      }
      if (event.target.closest('[data-yard-action="party"]')) openPicker();
    });
    // 고르기 창은 공통 창(#modal-root) 안에 열리므로 문서에서 받는다.
    listen(document, 'click', event => {
      if (event.target.closest('.yard-picker-tools [data-yard-action="clear"]')) { clearYard(); return; }
      const choice = event.target.closest('[data-yard-pick]');
      if (choice) { pick(Number(choice.dataset.yardPick), choice); return; }
      const asked = event.target.closest('[data-yard-ask], [data-yard-swap]');
      if (!asked?.isConnected || !asking || doubleTap()) return;
      if (asked.dataset.yardAsk) answer(asked.dataset.yardAsk);
      else swapFriend(Number(asked.dataset.yardSwap));
    });
    listen(browser, 'savechange', () => {
      if (destroyed) return;
      updateArrows();
      updateJump();
      reconcile(false);
      updatePicker();
      refreshAsk();
      const state = storage.state;
      if (layout && furnitureKey !== furnitureKeyOf(state)) placeFurniture();
    });
    listen(browser, 'resize', () => {
      if (relayout()) draw();
      const picker = document.querySelector('.yard-picker');
      if (picker) layoutPicker(picker);
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) stop();
      else start();
    });
    const onMotionChange = () => {
      reduced = Boolean(motionQuery?.matches);
      for (const actor of actors) if (reduced) { actor.mode = 'idle'; actor.target = null; }
      draw();
    };
    if (motionQuery?.addEventListener) {
      motionQuery.addEventListener('change', onMotionChange);
      cleanups.push(() => motionQuery.removeEventListener('change', onMotionChange));
    }

    // ---- 한 개의 움직임 루프 ----
    function frame(time) {
      frameRequest = 0;
      if (destroyed) return;
      if (!root.isConnected) { destroy(); return; }
      const dt = lastTime ? Math.min(.05, Math.max(0, (time - lastTime) / 1000)) : 0;
      lastTime = time;
      if (!reduced && layout) {
        const speed = layout.tile * .85;
        const radius = layout.pokemonSize * .7;
        for (const actor of actors) {
          if (actor.leaving) continue;
          // 쓰다듬기·부르기로 멈췄어도 먹이가 있으면 다시 그쪽으로 간다.
          if (actor.berry && (actor.mode === 'idle' || !actor.target)) { actor.target = clampPoint(actor.berry, actor.bounds); actor.mode = 'walk'; actor.boost = 2.2; }
          const event = stepActor(actor, actors, dt, actor.bounds, random, { speed, radius, allowed: actor.canRest });
          if (actor.berry && (event === 'arrived' || Math.hypot(actor.x - actor.berry.x, actor.y - actor.berry.y) < layout.pokemonSize * .35)) { eat(actor); continue; }
          if (event === 'arrived') { hop(actor); showEmote(actor, 'heart'); }
          else if (event === 'look' && random() < .03) showEmote(actor, 'question');
        }
      }
      draw();
      frameRequest = browser.requestAnimationFrame(frame);
    }
    function start() {
      if (destroyed || frameRequest || document.hidden) return;
      lastTime = 0;
      frameRequest = browser.requestAnimationFrame(frame);
    }
    function stop() {
      if (frameRequest) browser.cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (current === session) current = null;
      stop();
      browser.clearTimeout(lineTimer);
      for (const timer of timers) browser.clearTimeout(timer);
      timers.clear();
      cleanups.splice(0).forEach(cleanup => cleanup());
    }

    // ---- 시작 ----
    updateArrows();
    updateJump();
    updateMeals();
    relayout();
    let loaded = 0;
    for (const [name, source] of Object.entries(groundSources)) {
      const image = new browser.Image();
      const done = value => {
        groundImages[name] = value;
        loaded++;
        if (loaded === Object.keys(groundSources).length && !destroyed) paintGround();
      };
      image.onload = () => done(image);
      if (name === 'board') image.onerror = () => done(null);
      image.src = source;
    }
    reconcile(true);
    if (caughtIds().length) say(currentIds().length ? (themeId === 'snow' ? 'enterSnow' : 'enter') : 'empty', currentIds().length && themeId !== 'meadow' && themeId !== 'snow' ? themeName + '에 왔다!' : '');
    start();

    const session = {
      destroy, highlight,
      inviteFriends() { if (!currentIds().length) say('empty', LINES.empty[0]); },
      // 시험용: 지금 마당 상태(걷는 칸, 포켓몬 발밑 위치와 그림이 보이는 상자)
      snapshot: () => ({
        layout,
        actors: actors.filter(actor => !actor.leaving).map(({ id, x, y, mode, dir, fallback, visible, scale, box, bounds }) => ({ id, x, y, mode, dir, fallback, visible, scale, box, bounds }))
      })
    };
    current = session;
    return session;
  }
  let current = null;

  // ---- 마당 고르기 목록(마당에 들어가면 먼저 보인다) ----
  // 폰 세로 2열, 아이패드·PC·폰 가로 3열 큰 카드, 아래로 스크롤(1.11.6). 제목·열쇠 수 줄은 위에 붙어 있다(css/yard.css).
  // 열린 마을은 실제 바닥·소품과 친구 수, 잠긴 마을은 자물쇠와 열쇠값을 보여 준다.
  function mountList(container, options = {}) {
    const document = container.ownerDocument;
    const browser = document.defaultView || global;
    const storage = options.storage || global.GameStorage;
    const root = document.createElement('section');
    root.className = 'yard-list-screen';
    root.setAttribute('aria-label', '마을 고르기');
    container.replaceChildren(root);
    let destroyed = false;
    let lineTimer = 0;
    let rendered = '';
    const images = {};
    let loaded = 0;
    const ready = () => loaded === Object.keys(TILE_IMAGES).length;

    function lockedHint(item, state) {
      if (item.id === 'snow') return `${nextUnlockIn(state)}마리 더 만나면 열려요`;
      return `열쇠 ${YARD_KEY_COSTS[item.id]}개`;
    }
    function render(justOpened = '') {
      const state = storage?.state;
      const keys = keysLeft(state);
      const upcoming = Object.values(rules.GENERATION_YARDS).filter(item => item.generation === rules.yardGeneration(state) + 1);
      const cards = sortedThemes(state).map(item => {
        const open = themeOpen(item.id, state);
        return { item, open, count: open ? yardIds(state, item.id).length : 0, hint: open ? '' : lockedHint(item, state) };
      });
      const next = JSON.stringify([keys, cards, upcoming, state?.furniture?.expansions]);
      if (next === rendered && !justOpened) return;
      rendered = next;
      const focus = root.contains(document.activeElement) ? document.activeElement.dataset.yardTheme : '';
      const scroll = browser.scrollY;
      const tiles = cards.map(({ item, open, count, hint }, index) => {
        const canOpen = !open && keys >= YARD_KEY_COSTS[item.id];
        const name = `<span class="yard-tile-name">${escapeHtml(item.name)}</span>`;
        const art = composedBoard(item.id)
          ? `<img class="yard-tile-art" src="${boardSheet(item.id)}" alt="">`
          : '<canvas class="yard-tile-art" aria-hidden="true"></canvas>';
        const body = open
          ? `${art}${name}<span class="yard-tile-count">${count} / ${rules.yardSize(state, item.id).capacity}</span>`
          : `<span class="yard-tile-lock" aria-hidden="true"><img src="${boardSheet(item.id)}" alt=""><span class="ui-icon icon-lock"></span></span>${name}<span class="yard-tile-hint">${escapeHtml(hint)}</span>`;
        const label = open ? `${item.name}, 친구 ${count}마리` : `${item.name}, 잠김. ${hint}`;
        const classes = ['yard-tile', open ? '' : 'is-locked', canOpen ? 'can-open' : '', item.id === justOpened ? 'is-opened' : ''].filter(Boolean).join(' ');
        return `<button type="button" class="${classes}" style="--order:${index}" data-yard-theme="${item.id}" aria-label="${escapeHtml(label)}">${body}</button>`;
      }).join('');
      const keyBadge = `<p class="yard-key-count" aria-label="마당 열쇠 ${keys}개"><i class="yard-key-art" aria-hidden="true"></i> ${keys}</p>`;
      const notice = upcoming.length ? `<p class="yard-next-bundle">${upcoming[0].generation}세대 · ${upcoming.map(item => item.name).join(' · ')}</p>` : '';
      root.innerHTML = `<header class="yard-list-head"><h1 class="yard-list-title">어느 마을에 갈까?</h1>${keyBadge}<p class="yard-list-line" role="status" aria-live="polite"></p></header><div class="yard-list">${tiles}${notice}</div>`;
      if (focus) root.querySelector(`[data-yard-theme="${focus}"]`)?.focus({ preventScroll: true });
      if (scroll) browser.scrollTo(0, scroll);
      if (ready()) paint();
    }
    function paint() {
      for (const tileCanvas of root.querySelectorAll('canvas.yard-tile-art')) {
        const id = tileCanvas.closest('[data-yard-theme]').dataset.yardTheme;
        // 마당 한쪽을 2배 타일로 크게 그린 뒤 CSS 로 타일 칸에 맞춰 줄인다(울타리·숲·연못이 함께 보이게). 칸 비율은 그대로.
        const ratio = (tileCanvas.clientHeight || 160) / (tileCanvas.clientWidth || 120);
        const layout = yardLayout(240, Math.round(240 * ratio), { top: -TOUCH - 8 });
        const board = boardImages[id];
        drawGround(tileCanvas, board?.complete && board.naturalWidth ? { ...images, board } : images, layout, 1, id);
        const sheet = propImages[id];
        if (sheet?.complete && sheet.naturalWidth) {
          const context = tileCanvas.getContext('2d');
          context.imageSmoothingEnabled = false;
          const size = PROP_SIZE * layout.scale;
          for (const prop of propsFor(id, layout, { size, limit: 3, blocked: boardObstacles(layout, id, []) })) context.drawImage(sheet, prop.index * PROP_SIZE, 0, PROP_SIZE, PROP_SIZE, Math.round(prop.x - size / 2), Math.round(prop.y - size), size, size);
        }
      }
    }
    function say(text) {
      const line = root.querySelector('.yard-list-line');
      if (!line) return;
      line.textContent = text;
      line.classList.add('visible');
      browser.clearTimeout(lineTimer);
      lineTimer = browser.setTimeout(() => line.classList.remove('visible'), 3200);
      options.read?.(text);
    }
    function shake(tile) {
      tile.classList.remove('is-shaking');
      void tile.offsetWidth;
      tile.classList.add('is-shaking');
    }
    for (const [name, source] of Object.entries(TILE_IMAGES)) {
      const image = new browser.Image();
      image.onload = () => { images[name] = image; loaded++; if (!destroyed && ready()) paint(); };
      image.src = source;
    }
    // 소품 시트는 늦게 와도 그 마을 그림만 다시 그린다.
    const propImages = {};
    for (const item of THEMES) {
      if (!item.props) continue;
      const image = new browser.Image();
      image.onload = () => { if (!destroyed && ready()) paint(); };
      image.src = propSheet(item.id);
      propImages[item.id] = image;
    }
    const boardImages = {};
    for (const item of THEMES) {
      if (!boardSheet(item.id)) continue;
      const image = new browser.Image();
      image.onload = () => { if (!destroyed && ready()) paint(); };
      image.src = boardSheet(item.id);
      boardImages[item.id] = image;
    }
    const onClick = event => {
      const tile = event.target.closest('[data-yard-theme]');
      if (!tile || !root.contains(tile)) return;
      const id = tile.dataset.yardTheme;
      const state = storage?.state;
      if (themeOpen(id, state)) { options.onPick?.(id); return; }
      if (id === 'snow') {
        options.sound?.('wrong');
        shake(tile);
        say(`포켓몬 ${nextUnlockIn(state)}마리 더 만나면 눈의 마을이 열려요!`);
        return;
      }
      if (options.confirmOpen) options.confirmOpen(id);
      else render(storage.openYard(id) ? id : '');
    };
    const onSave = event => { if (event.detail?.remote) render(); };
    const onResize = () => { if (ready()) paint(); };
    root.addEventListener('click', onClick);
    browser.addEventListener('savechange', onSave);
    browser.addEventListener('resize', onResize);
    render();
    return { destroy() {
      destroyed = true;
      browser.clearTimeout(lineTimer);
      root.removeEventListener('click', onClick);
      browser.removeEventListener('savechange', onSave);
      browser.removeEventListener('resize', onResize);
    }, render };
  }
  function themeName(id) { return theme(id).name; }

  // 열쇠를 저장한 직후만 부른다. 읽기·효과음·그림이 끝나기를 기다리지 않는다.
  function playOpening(modalRoot, { id, spent, showModal, onReveal, onFinish, shop = false }) {
    const document = modalRoot.ownerDocument;
    const browser = document.defaultView || global;
    const reduced = Boolean(browser.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const title = shop ? '가구 가게가 열렸어요!' : `${global.PokemonText.josa(themeName(id), '이/가')} 열렸어요!`;
    const keys = reduced ? '' : Array.from({ length: spent }, (_, index) =>
      `<i class="yard-opening-key yard-key-art" style="--key-order:${index};--key-lane:${index - (spent - 1) / 2}"></i>`
    ).join('');
    const seal = reduced ? '' : `<div class="yard-opening-seal">
      <img src="img/art/icons/lock.png" class="yard-opening-locked" alt="">
      <img src="img/art/icons/unlock.png" class="yard-opening-unlocked" alt="">
    </div><img src="img/battle/fx-sparkle.webp" class="yard-opening-sparkle" alt="">`;
    const stars = !reduced && (spent === 3 || shop) ? '<span class="yard-opening-stars"><i></i><i></i><i></i><i></i></span>' : '';
    showModal(`<h2 id="modal-title">${shop ? '2세대가 열렸어요!' : '마을 열기'}</h2>`, `<div class="yard-opening-art" aria-hidden="true">
      <img class="yard-opening-board" src="${boardSheet(id)}" alt="">
      ${seal}${keys}${stars}
    </div><div class="yard-opening-caption">
      <p class="yard-opening-title" role="status">${escapeHtml(title)}</p>
      <button class="button secondary yard-opening-skip" type="button" data-action="close-modal">건너뛰기</button>
    </div>`, `yard-opening-modal${reduced ? ' is-reduced' : ''}`);
    const dialog = modalRoot.querySelector('.yard-opening-modal');
    dialog.querySelector('.modal-header .close-button').remove();
    dialog.querySelector('.yard-opening-skip').focus({ preventScroll: true });
    const listeners = new AbortController();
    // CSS 에서 열쇠 사이 간격은 170ms. 마지막 열쇠가 돌아간 뒤 바닥 판을 펼친다.
    const revealAt = reduced ? 0 : shop ? 320 : 560 + 170 * (spent - 1);
    const revealTimer = browser.setTimeout(() => {
      if (!dialog.isConnected) return;
      dialog.classList.add('is-revealed');
      onReveal(title);
    }, revealAt);
    const endTimer = browser.setTimeout(finish, reduced ? 1750 : 2800);
    function finish() {
      if (listeners.signal.aborted) return;
      listeners.abort();
      browser.clearTimeout(revealTimer);
      browser.clearTimeout(endTimer);
      if (dialog.isConnected) onFinish();
    }
    dialog.addEventListener('click', event => { event.stopPropagation(); finish(); }, { signal: listeners.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, { signal: listeners.signal });
    browser.addEventListener('pagehide', finish, { signal: listeners.signal });
  }

  global.YardScene = Object.freeze({
    LIMIT, BERRY_LIMIT, MEAL_LIMIT, mealsFor, serveMeal, THEMES, CHOOSABLE, SNOW_AT, KEY_EVERY, LINES, mount, mountList, playOpening, themeOpen, yardPatch, keysEarned, keysLeft, keyStatus, sortedThemes, adjacentThemes, openTheme, unlocksBetween, nextUnlockIn, controlBoxes, propsFor, plantsFor, propSheet, themeName, current: () => current?.snapshot() || null, yardIds, toggleYard, swapYards, tileScale, pokemonScale, spriteReach, standRoom, SPOT_TRIES_MAX, yardLayout, clampPoint,
    pickerState, pickerPokemon, BOARDS, BOARD_THINGS, boardSize, boardSheet, boardSpans, boardView, boardPlan, boardObstacles, keepOnIsland, freeSpot, avoidance, directionFor, stepActor, gatherTargets, pickLine, seededRandom, dirtPatch,
    drawGround, groundPlan, groundSources: groundSourcesFor
  });
})(window);
