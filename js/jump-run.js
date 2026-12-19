// 폴짝 달리기: 마당 안에서 여는 놀이. 고른 친구가 그 마을의 길 위를 저절로 달리고, 화면 어디든 누르면 폴짝 뛰어 장애물을 넘는다.
// 문제도 보상도 없다 — 넘은 수만 센다(2026-12-15 세미 님 「보상 없이 넘은 수만」). 최고 기록과 마지막에 달린 친구는 이 기기에만 둔다.
// 바닥은 마당과 같은 마을 판 그림(YardScene.drawGround), 그 위에 길 띠·장애물(img/jump, docs/art/jump-art-spec.md)을 얹는다.
// 달리는 친구는 필드 동행·마당과 같은 픽셀 걷기 시트(CompanionView.animationFor)의 오른쪽 줄이다.
(function (global) {
  'use strict';

  // ---------- 규칙(순수 함수) ----------
  // 길이는 칸(도트 16개), 시간은 초. 다섯 살도 넘을 수 있게 잡은 시작값이고 기기 확인 뒤 여기 숫자만 고친다.
  // 누르면 넘어가는 시간의 폭은 .test/jump-run.test.mjs 가 단계마다 다시 계산한다(가장 느린 4.5칸에서 낮은 것 0.35초, 높은 것 0.27초).
  const RULES = Object.freeze({
    SPEED_FULL_AT: 20,       // 이만큼 넘으면 그 단계의 가장 빠른 속도
    AIR_TIME: .9,            // 한 번 뛰어 떠 있는 시간
    JUMP_HEIGHT: 2,          // 뛰는 높이
    RUNNER_WIDTH: .8,        // 달리는 친구 판정 폭(종과 상관없이 같다)
    OBSTACLE_WIDTH: 1,
    HEIGHTS: Object.freeze({ low: .6, high: .9 }),
    GAP_EXTRA: .8,           // 장애물 사이를 이만큼(초)까지 더 벌린다
    BUFFER: .12,             // 착지 이만큼 전에 누르면 착지하자마자 뛴다
    EASY_COUNT: 5,           // 처음 이만큼은 낮은 장애물만
    HIGH_RATE: .4,           // 그 뒤 높은 장애물이 나올 비율
    FIRST_AT: 12,            // 첫 장애물까지 거리
    SPAWN_AHEAD: 40          // 이만큼 앞까지 장애물을 미리 놓는다(어느 화면보다 넓다)
  });

  // 난이도 세 단계(2026-12-15 세미 님 「난이도조절 넣어주고」). 단계마다 다른 것은 달리는 빠르기(출발·가장 빠를 때, 1초에 몇 칸)와
  // 장애물 사이 간격(rest: 착지 뒤 다음 장애물까지 적어도 쉬는 초)뿐이다. 뛰는 높이·떠 있는 시간·판정은 모든 단계가 같다.
  // 「천천히」보다 더 느리게 하지 않는다: 느릴수록 장애물 위에 오래 머물러 누를 수 있는 시간의 폭이 좁아진다(4.5칸에서 높은 것 0.27초).
  // 「빠르게」의 가장 빠른 속도는 폰 화면(친구 앞 5.9칸)에 장애물이 보인 뒤 누를 때까지 0.4초가 남는 값이다.
  const LEVELS = Object.freeze({
    slow: Object.freeze({ label: '천천히', speedStart: 4.5, speedMax: 5.2, rest: 1 }),
    normal: Object.freeze({ label: '보통', speedStart: 5.2, speedMax: 6.5, rest: .6 }),
    fast: Object.freeze({ label: '빠르게', speedStart: 6, speedMax: 7.4, rest: .45 })
  });
  const DEFAULT_LEVEL = 'slow';
  // 모르는 값(옛 기록·없는 단계)은 처음 값 「천천히」로 본다.
  function levelKey(value) { return Object.hasOwn(LEVELS, value) ? value : DEFAULT_LEVEL; }

  function speedAt(cleared, level) {
    const { speedStart, speedMax } = LEVELS[levelKey(level)];
    const progress = Math.min(1, Math.max(0, cleared) / RULES.SPEED_FULL_AT);
    return speedStart + (speedMax - speedStart) * progress;
  }
  // 지금 떠 있는 높이(칸). 땅에 있으면 0.
  function jumpHeight(run) {
    if (run.jumpAt === null) return 0;
    const progress = Math.min(1, Math.max(0, (run.time - run.jumpAt) / RULES.AIR_TIME));
    return 4 * RULES.JUMP_HEIGHT * progress * (1 - progress);
  }
  function newRun(level) {
    return { level: levelKey(level), time: 0, distance: 0, cleared: 0, jumpAt: null, queued: false, obstacles: [], spawned: 0, nextX: RULES.FIRST_AT, flagX: null, over: false, finished: false };
  }
  // 누름 한 번. 땅에 있으면 뛰고('jump'), 착지 직전이면 착지하자마자 뛰게 맡아 둔다('queued').
  function press(run) {
    if (run.over || run.finished) return '';
    if (run.jumpAt === null) { run.jumpAt = run.time; return 'jump'; }
    if (run.time >= run.jumpAt + RULES.AIR_TIME - RULES.BUFFER) { run.queued = true; return 'queued'; }
    return '';
  }
  // dt 초만큼 나아간다. 일어난 일을 돌려준다: 'land'·'jump'(맡아 둔 누름)·'clear'(하나 넘음)·'hit'(부딪힘, 끝)·'finish'(도착 깃발, 끝).
  function step(run, dt, random = Math.random) {
    const events = [];
    if (run.over || run.finished) return events;
    run.time += dt;
    run.distance += speedAt(run.cleared, run.level) * dt;
    if (run.jumpAt !== null && run.time >= run.jumpAt + RULES.AIR_TIME) {
      const landedAt = run.jumpAt + RULES.AIR_TIME;
      events.push('land');
      run.jumpAt = run.queued ? landedAt : null;
      if (run.queued) events.push('jump');
      run.queued = false;
    }
    // 도착 깃발이 오는 중에는 새 장애물을 놓지 않는다.
    while (run.flagX === null && run.nextX < run.distance + RULES.SPAWN_AHEAD) {
      const kind = run.spawned < RULES.EASY_COUNT || random() >= RULES.HIGH_RATE ? 'low' : 'high';
      run.obstacles.push({ x: run.nextX, kind, art: kind === 'high' ? 2 : Math.floor(random() * 2), passed: false });
      run.spawned++;
      const speed = speedAt(run.spawned, run.level);
      run.nextX += speed * (RULES.AIR_TIME + LEVELS[run.level].rest + random() * RULES.GAP_EXTRA) + RULES.OBSTACLE_WIDTH + RULES.RUNNER_WIDTH;
    }
    const reach = (RULES.OBSTACLE_WIDTH + RULES.RUNNER_WIDTH) / 2;
    const height = jumpHeight(run);
    for (const obstacle of run.obstacles) {
      if (obstacle.passed) continue;
      const offset = obstacle.x - run.distance;
      if (offset < -reach) { obstacle.passed = true; run.cleared++; events.push('clear'); continue; }
      if (offset < reach && height < RULES.HEIGHTS[obstacle.kind]) { run.over = true; events.push('hit'); return events; }
    }
    // 지나간 지 오래된 장애물은 버린다.
    if (run.obstacles.length > 12) run.obstacles = run.obstacles.filter(obstacle => obstacle.x > run.distance - RULES.SPAWN_AHEAD);
    if (run.flagX !== null && run.distance >= run.flagX) { run.finished = true; events.push('finish'); }
    return events;
  }
  // 놀이 시간이 끝났다: 화면에 보이는(ahead 칸 안) 장애물까지만 두고 그 뒤에 도착 깃발을 세운다.
  function finish(run, ahead) {
    if (run.flagX !== null || run.over || run.finished) return;
    run.obstacles = run.obstacles.filter(obstacle => obstacle.x <= run.distance + ahead);
    const last = run.obstacles.reduce((far, obstacle) => Math.max(far, obstacle.x), run.distance);
    run.flagX = Math.max(run.distance + ahead + 1, last + 3);
  }

  // 달리는 친구의 도트 배율: 필드 동행처럼 선 높이(오른쪽 걷기 장면들의 가운데 높이)를 목표 px 에 맞춘다.
  // 기기 픽셀 단위로 반올림해 도트가 번지지 않는다. 마당식 같은 배율이면 종마다 여덟 배까지 달라 길 밖으로 나간다.
  const WIDE_LIMIT = 1.6;
  function runnerScale(data, targetPixels, devicePixelRatio = 1) {
    const steps = Math.max(1, Math.round(devicePixelRatio || 1));
    const motion = data?.walk;
    const row = Number(motion?.directionRows?.right ?? 0);
    const bounds = (motion?.frameGeometry?.[row] || []).map(geometry => geometry?.bounds).filter(Array.isArray);
    const heights = bounds.map(box => box[3]).filter(value => value > 0).sort((a, b) => a - b);
    const line = heights[Math.floor(heights.length / 2)] || motion?.frameHeight * .6 || 24;
    // 걸을 때 땅속에 있는 디그다(높이 8·폭 30도트)처럼 납작한 그림은 높이에 맞추면 길을 다 덮는다. 폭이 목표의 WIDE_LIMIT 배를 넘지 않게 줄인다.
    const widest = Math.max(0, ...bounds.map(box => box[2] || 0));
    const fit = Math.min(targetPixels / line, widest ? targetPixels * WIDE_LIMIT / widest : Infinity);
    return Math.max(1 / steps, Math.round(fit * steps) / steps);
  }

  // ---------- 이 기기에만 두는 기록 ----------
  function recordKey(owner) { return 'pokemon-adventure:jump-run:' + owner; }
  function loadRecord(owner) {
    try {
      const saved = JSON.parse(global.localStorage?.getItem(recordKey(owner)) || '{}');
      return { best: Number.isInteger(saved.best) && saved.best > 0 ? saved.best : 0, runner: Number.isInteger(saved.runner) ? saved.runner : null, played: saved.played === true, level: levelKey(saved.level) };
    } catch (error) { return { best: 0, runner: null, played: false, level: DEFAULT_LEVEL }; }
  }
  function saveRecord(owner, record) {
    try { global.localStorage?.setItem(recordKey(owner), JSON.stringify(record)); } catch (error) { /* 저장이 막혀도 놀이는 계속한다 */ }
  }
  function forget(owner) {
    try { global.localStorage?.removeItem(recordKey(owner)); } catch (error) { /* 저장소가 막혀 있으면 지울 것도 없다 */ }
  }
  // 달릴 친구: 지난번 친구 → 이 마당 친구 → 같이 다니는 친구 → 잡은 첫 친구. 지금 잡은 친구가 아니면 건너뛴다.
  function defaultRunner(state, yardIds, saved) {
    const caught = Array.isArray(state?.caught) ? state.caught : [];
    return [saved, ...(yardIds || []), ...(state?.companions || []), caught[0]].find(id => caught.includes(id)) ?? null;
  }

  // ---------- 화면 ----------
  const LANE_ROWS = 3;      // 길 띠 높이(칸)
  const CORNER = 76;        // 위쪽 모서리 버튼 하나(「이전」·☰)가 차지하는 폭
  const CARD = { width: 320, height: 154, gap: 8 }; // 결과 카드(css .jump-card)가 가장 클 때의 크기와 위쪽 막대 아래 틈
  const HEADROOM = 4.5;     // 길 위로 그릴 높이(칸): 뛴 높이 + 그림 키
  const GROUND_ROW = 2.25;  // 길 띠 위에서 발 닿는 줄(칸)
  const LINE_HEIGHT = 1.5;  // 달리는 친구 선 높이(칸): 아이패드 72px, 폰 48px
  const RUN_FRAME_RATE = 1.5; // 걷기 장면을 이만큼 빨리 넘겨 달리기로
  const SQUASH_TIME = .08;  // 착지 때 눌리는 시간
  const COUNT_EVERY = 10;   // 이만큼 넘을 때마다 수를 읽어 준다
  const RESULT_SHOW_MS = 2500; // 놀이 시간이 끝난 판의 결과를 적어도 이만큼 보여 준 뒤 쉰다
  const SOURCE_TILE = 16;
  const CELL = 32;          // 장애물·깃발 한 칸(도트)

  // 길 띠는 화면 가운데 조금 아래(25개 마을 판 그림에서 걷는 땅이 있는 높이), 칸 격자에 맞춘다.
  function laneTopFor({ height, tile }) { return Math.round(height * .56 / tile) * tile - tile * LANE_ROWS / 2; }
  // 바닥 그림을 가리는 것: 위쪽 두 모서리 버튼, 결과 카드, 길 띠, 아래 버튼(actions). 여기에 걸리는 나무·꽃·배는 반쪽으로 남기지 않고 빼고 그린다.
  // 달리는 중에는 카드·버튼이 안 보여도 같은 자리를 비운다(끝나는 순간 바닥이 바뀌지 않게).
  function coveredBoxes(layout, actions) {
    const { width, height, inside } = layout;
    const barBottom = inside.top + CARD.gap;
    const laneTop = laneTopFor(layout);
    return [
      { left: 0, right: inside.left + CORNER, top: 0, bottom: barBottom },
      { left: inside.right - CORNER, right: width, top: 0, bottom: barBottom },
      { left: (width - CARD.width) / 2, right: (width + CARD.width) / 2, top: barBottom, bottom: barBottom + CARD.height },
      { left: 0, right: width, top: laneTop, bottom: laneTop + layout.tile * LANE_ROWS },
      { left: actions.left, right: actions.right, top: actions.top, bottom: height }
    ];
  }

  function mount(container, options = {}) {
    const document = container.ownerDocument;
    const browser = document.defaultView || global;
    const yard = global.YardScene;
    const companionView = global.CompanionView;
    const assets = global.PokemonAssets;
    const sprites = global.FIELD_SPRITES || {};
    const pokemonList = global.POKEMON || [];
    const storage = options.storage;
    const owner = options.owner || '';
    const themeId = options.theme || 'meadow';
    const sound = options.sound || (() => {});
    const read = options.read || (() => Promise.resolve(false));
    const motionQuery = browser.matchMedia?.('(prefers-reduced-motion: reduce)');
    const record = loadRecord(owner);
    const cleanups = [];
    const images = new Map();
    const groundImages = {};
    let destroyed = false;
    let frameRequest = 0;
    let lastTime = 0;
    let layout = null;
    let view = null;          // 길·친구 자리(화면 px)
    let phase = 'ready';      // ready(출발선) → running → result
    let level = record.level; // 고른 단계(LEVELS 의 이름). 달리는 판의 단계는 run.level
    let run = newRun(level);
    let outcome = '';         // 끝난 까닭: 'hit' | 'finish'
    let newBest = false;
    let runnerId = defaultRunner(storage?.state, options.yardIds, record.runner);
    let clock = 0;            // 걷기 장면 시계
    let squash = 0;
    let resultBusy = null;    // 결과를 읽어 주는 동안의 약속(놀이 시간이 끝나도 그동안은 쉼 화면을 미룬다)
    let hintShown = false;

    const root = document.createElement('section');
    root.className = 'jump-screen';
    root.dataset.phase = phase;
    root.dataset.jumpTheme = themeId;
    root.setAttribute('aria-labelledby', 'jump-title');
    root.innerHTML = `<canvas class="jump-ground" aria-hidden="true"></canvas>
<canvas class="jump-lane" aria-hidden="true"></canvas>
<span class="yard-safe" aria-hidden="true"></span>
<h1 class="jump-title" id="jump-title" tabindex="-1">폴짝 달리기</h1>
<p class="jump-count" aria-hidden="true"></p>
<p class="jump-level" aria-hidden="true"></p>
<p class="jump-hint" aria-hidden="true" hidden>톡!</p>
<div class="jump-card" role="status" aria-live="polite" hidden></div>
<div class="jump-actions">
  <div class="toggle-group jump-levels" role="group" aria-label="빠르기">${Object.entries(LEVELS).map(([key, { label }]) => `<button type="button" data-jump-level="${key}">${label}</button>`).join('')}</div>
  <button class="button jump-start" type="button" data-jump-action="start">출발!</button>
  <button class="button secondary" type="button" data-jump-action="friend">친구 바꾸기</button>
</div>`;
    container.replaceChildren(root);
    const groundCanvas = root.querySelector('.jump-ground');
    const laneCanvas = root.querySelector('.jump-lane');
    const safeProbe = root.querySelector('.yard-safe');
    const countElement = root.querySelector('.jump-count');
    const levelElement = root.querySelector('.jump-level');
    const hintElement = root.querySelector('.jump-hint');
    const cardElement = root.querySelector('.jump-card');
    const startButton = root.querySelector('.jump-start');

    function listen(target, event, handler, listenerOptions) {
      target.addEventListener(event, handler, listenerOptions);
      cleanups.push(() => target.removeEventListener(event, handler, listenerOptions));
    }
    function loadImage(source) {
      if (!images.has(source)) {
        const entry = { image: new browser.Image(), ready: false, failed: false };
        entry.image.crossOrigin = 'anonymous';
        entry.image.onload = () => { entry.ready = true; };
        entry.image.onerror = () => { entry.failed = true; };
        entry.image.src = source;
        images.set(source, entry);
      }
      return images.get(source);
    }
    const laneArt = loadImage(`img/jump/lane-${themeId}.png`);
    const obstacleArt = loadImage(`img/jump/obstacles-${themeId}.png`);
    const flagArt = loadImage('img/jump/flag.png');
    const starArt = loadImage('img/yard/emote-star.png');
    // 「친구 바꾸기」 버튼이 지금 달릴 친구 이름을 알려 준다(그림만으로는 화면 읽기가 알 수 없다).
    function nameFriend() {
      const name = pokemonList.find(pokemon => pokemon.id === runnerId)?.name;
      root.querySelector('[data-jump-action="friend"]').setAttribute('aria-label', name ? `친구 바꾸기, 지금 ${name}` : '친구 바꾸기');
    }

    // ---- 크기 맞추기 ----
    function relayout() {
      const width = root.clientWidth || browser.innerWidth;
      const height = root.clientHeight || browser.innerHeight;
      const box = safeProbe.getBoundingClientRect();
      const safe = { top: Math.max(0, box.top), left: Math.max(0, box.left), right: Math.max(0, browser.innerWidth - box.right), bottom: Math.max(0, browser.innerHeight - box.bottom) };
      layout = yard.yardLayout(width, height, safe);
      const tile = layout.tile;
      const ratio = Math.max(1, Math.min(3, browser.devicePixelRatio || 1));
      const laneTop = laneTopFor(layout);
      const runnerX = Math.round(Math.max(tile * 2.2, width * .22));
      view = {
        width, height, tile, ratio, laneTop, runnerX,
        unit: Math.max(1, Math.round(layout.scale * ratio)),           // 도트 한 칸의 기기 픽셀 수
        canvasTop: laneTop - Math.round(tile * HEADROOM),
        canvasHeight: Math.round(tile * (HEADROOM + LANE_ROWS)),
        groundY: Math.round(tile * (HEADROOM + GROUND_ROW)),           // 캔버스 안에서 발 닿는 줄
        ahead: (width - runnerX) / tile + 1                            // 친구 앞으로 보이는 칸 수
      };
      root.style.setProperty('--jump-lane-top', laneTop + 'px');
      root.style.setProperty('--jump-tile', tile + 'px');
      root.style.setProperty('--jump-runner-x', runnerX + 'px');
      laneCanvas.style.top = view.canvasTop + 'px';
      laneCanvas.style.height = view.canvasHeight + 'px';
      laneCanvas.width = Math.round(width * ratio);
      laneCanvas.height = Math.round(view.canvasHeight * ratio);
      paintGround();
    }
    const groundSources = yard.groundSources(themeId);
    function paintGround() {
      if (!layout || Object.keys(groundSources).some(name => groundImages[name] === undefined)) return;
      yard.drawGround(groundCanvas, groundImages, layout, browser.devicePixelRatio, themeId, null, coveredBoxes(layout, root.querySelector('.jump-actions').getBoundingClientRect()));
    }

    // ---- 그리기(길 띠 캔버스 한 장) ----
    // 도트 타원 그림자: 가운데 줄이 넓고 위아래 줄이 좁다.
    function drawShadow(context, centerX, groundY, halfDots, unit) {
      context.fillStyle = 'rgba(43, 34, 52, .28)';
      context.fillRect(centerX - halfDots * unit, groundY - unit, halfDots * 2 * unit, unit * 2);
      context.fillRect(centerX - (halfDots - 2) * unit, groundY - unit * 2, (halfDots - 2) * 2 * unit, unit * 4);
    }
    function drawRunner(context, groundY, unit) {
      const ratio = view.ratio;
      const centerX = Math.round(view.runnerX * ratio);
      const lift = Math.round(jumpHeight(run) * SOURCE_TILE * unit);
      const data = sprites[runnerId];
      const reduced = Boolean(motionQuery?.matches);
      const running = phase === 'running';
      const frame = data && companionView ? companionView.animationFor(data, 'right', running, clock, reduced) : null;
      const entry = frame ? loadImage(frame.src) : null;
      const usable = entry?.ready && entry.image.naturalWidth === frame.width * frame.columns && entry.image.naturalHeight === frame.height * frame.rows;
      drawShadow(context, centerX, groundY, Math.round(7 - 3 * jumpHeight(run) / RULES.JUMP_HEIGHT), unit);
      let headY = groundY - lift;
      if (usable) {
        // 도트 배율은 기기 픽셀 정수배(runnerScale 이 CSS px 을 기기 픽셀 단위로 맞춘다).
        const scale = Math.max(1, Math.round(runnerScale(data, view.tile * LINE_HEIGHT, ratio) * ratio));
        // 피카츄는 꼬리 때문에 발 기준점이 몸 가운데에서 벗어나 몸 가운데로 맞춘다(js/yard.js drawActor 와 같은 기준).
        const anchorX = runnerId === 25 && frame.body ? frame.body[0] : frame.ground[0];
        const width = frame.width * scale;
        const height = frame.height * scale;
        const pressed = squash > 0 && !reduced ? scale : 0; // 착지 때 도트 한 칸 눌린다
        const left = centerX - Math.round(anchorX * scale);
        const top = groundY - lift - Math.round(frame.ground[1] * scale);
        context.drawImage(entry.image, frame.column * frame.width, frame.row * frame.height, frame.width, frame.height, left, top + pressed, width, height - pressed);
        headY = top + frame.bounds[1] * scale;
      } else if (assets?.image && runnerId !== null) {
        // 픽셀 시트가 없거나 못 받으면 마당처럼 앞모습 그림을 대신 보여 준다.
        const fallback = loadImage(assets.image(runnerId));
        const size = Math.round(view.tile * LINE_HEIGHT * 1.2 * ratio);
        if (fallback.ready) context.drawImage(fallback.image, centerX - size / 2, groundY - lift - size, size, size);
        headY = groundY - lift - size;
      }
      if (phase === 'result' && outcome === 'hit' && starArt.ready) {
        const star = starArt.image;
        context.drawImage(star, centerX - Math.round(star.naturalWidth * unit / 2), headY - (star.naturalHeight + 2) * unit, star.naturalWidth * unit, star.naturalHeight * unit);
      }
    }
    function draw() {
      if (!view) return;
      const context = laneCanvas.getContext('2d');
      const { ratio, unit } = view;
      const tileDevice = SOURCE_TILE * unit;
      const groundY = Math.round(view.groundY * ratio);
      const laneY = Math.round(view.tile * HEADROOM * ratio);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.imageSmoothingEnabled = false;
      context.clearRect(0, 0, laneCanvas.width, laneCanvas.height);
      const runnerDevice = Math.round(view.runnerX * ratio);
      const travelled = Math.round(run.distance * tileDevice);
      if (laneArt.ready) {
        const stripWidth = laneArt.image.naturalWidth * unit;
        for (let x = -(travelled % stripWidth); x < laneCanvas.width; x += stripWidth) {
          context.drawImage(laneArt.image, x, laneY, stripWidth, laneArt.image.naturalHeight * unit);
        }
      }
      const screenX = worldX => runnerDevice + Math.round(worldX * tileDevice) - travelled;
      if (obstacleArt.ready) {
        for (const obstacle of run.obstacles) {
          const x = screenX(obstacle.x);
          if (x < -CELL * unit || x > laneCanvas.width + CELL * unit) continue;
          drawShadow(context, x, groundY, 8, unit);
          context.drawImage(obstacleArt.image, obstacle.art * CELL, 0, CELL, CELL, x - CELL * unit / 2, groundY - CELL * unit, CELL * unit, CELL * unit);
        }
      }
      if (run.flagX !== null && flagArt.ready) {
        const x = screenX(run.flagX);
        context.drawImage(flagArt.image, x - CELL * unit / 2, groundY - CELL * unit, CELL * unit, CELL * unit);
      }
      drawRunner(context, groundY, unit);
    }

    // ---- 흐름 ----
    function setPhase(next) {
      phase = next;
      root.dataset.phase = next;
      startButton.textContent = next === 'result' ? '다시 달리기' : '출발!';
      countElement.textContent = next === 'running' ? String(run.cleared) : record.best && next === 'ready' ? `최고 기록 ${record.best}개` : '';
      levelElement.textContent = next === 'running' ? LEVELS[run.level].label : '';
      cardElement.hidden = next !== 'result';
      hintElement.hidden = true;
    }
    function startRun() {
      if (phase === 'running' || runnerId === null) return;
      run = newRun(level);
      outcome = '';
      newBest = false;
      clock = 0;
      squash = 0;
      lastTime = 0;
      hintShown = false;
      setPhase('running');
      sound('tap');
    }
    function endRun(reason) {
      outcome = reason;
      newBest = run.cleared > record.best;
      if (newBest) record.best = run.cleared;
      record.played = true;
      record.runner = runnerId;
      saveRecord(owner, record);
      const headline = (reason === 'finish' ? '도착! ' : '') + `${run.cleared}개 넘었어!`;
      cardElement.innerHTML = `<strong>${headline}</strong>${newBest ? '<span class="jump-new">새 기록!</span>' : record.best ? `<span>최고 기록 ${record.best}개</span>` : ''}<small class="jump-card-level">${LEVELS[run.level].label}</small>`;
      setPhase('result');
      sound(reason === 'hit' ? 'wrong' : 'correct');
      // 놀이 시간이 끝났으면 결과를 읽은 뒤(길어도 읽기 상한까지) 쉼 화면으로 간다(game.js enforcePlayLimit 이 holdsRest 를 본다).
      const reading = Promise.resolve(read(headline + (newBest ? ' 새 기록!' : ''))).catch(() => false);
      const shown = new Promise(resolve => { const timer = browser.setTimeout(resolve, RESULT_SHOW_MS); cleanups.push(() => browser.clearTimeout(timer)); });
      const done = Promise.all([reading, shown]);
      resultBusy = done;
      // 그 사이 다시 달려 새 결과가 떴으면 새 결과의 약속을 지우지 않는다.
      done.then(() => { if (resultBusy === done) resultBusy = null; });
      startButton.focus({ preventScroll: true });
    }
    function jump() {
      if (phase !== 'running') return;
      const result = press(run);
      if (result === 'jump') sound('tap');
      if (result && !hintElement.hidden) hintElement.hidden = true;
    }
    function setRunner(id) {
      if (phase === 'running' || !storage?.state?.caught?.includes(id)) return;
      runnerId = id;
      record.runner = id;
      saveRecord(owner, record);
      nameFriend();
      draw();
    }
    // 단계 고르기: 달리는 중에는 버튼이 없다. 고른 단계는 다음 판부터 쓰고 이 기기에 기억한다.
    function showLevel() {
      for (const button of root.querySelectorAll('[data-jump-level]')) {
        const chosen = button.dataset.jumpLevel === level;
        button.classList.toggle('active', chosen);
        button.setAttribute('aria-pressed', String(chosen));
      }
    }
    function setLevel(next) {
      if (phase === 'running' || !Object.hasOwn(LEVELS, next) || next === level) return;
      level = next;
      record.level = next;
      saveRecord(owner, record);
      showLevel();
      sound('tap');
    }
    // 놀이 시간이 끝났다(game.js). 달리는 중이면 도착 깃발을 세우고, 결과를 다 읽을 때까지 쉼 화면을 미루게 true 를 돌려준다.
    function holdsRest() {
      if (phase === 'running') {
        if (run.flagX === null) finish(run, view ? view.ahead : 20);
        return true;
      }
      return Boolean(resultBusy);
    }

    function frame(time) {
      frameRequest = 0;
      if (destroyed) return;
      if (!root.isConnected) { destroy(); return; }
      const dt = lastTime ? Math.min(.05, Math.max(0, (time - lastTime) / 1000)) : 0;
      lastTime = time;
      if (phase === 'running') {
        const airborne = run.jumpAt !== null;
        if (!airborne) clock += dt * RUN_FRAME_RATE;
        squash = Math.max(0, squash - dt);
        for (const event of step(run, dt)) {
          if (event === 'land') squash = SQUASH_TIME;
          else if (event === 'jump') sound('tap');
          else if (event === 'clear') {
            countElement.textContent = String(run.cleared);
            if (run.cleared % COUNT_EVERY === 0) void read(`${run.cleared}개!`);
          } else if (event === 'hit' || event === 'finish') endRun(event);
        }
        // 처음 하는 판: 첫 장애물이 뛸 자리에 오면 「톡!」을 한 번 보여 준다.
        if (phase === 'running' && !record.played && !hintShown && run.cleared === 0 && run.obstacles[0]) {
          const offset = run.obstacles[0].x - run.distance;
          if (offset < speedAt(0, run.level) * RULES.AIR_TIME / 2 + 2.5) {
            hintShown = true;
            hintElement.hidden = false;
            void read('톡!');
          }
        }
      } else {
        clock += dt;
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
      cleanups.splice(0).forEach(cleanup => cleanup());
    }

    // ---- 입력 ----
    // 달리는 동안에는 화면 어디를 눌러도 뛴다(버튼은 감춰져 있다). 실물 키보드는 스페이스.
    listen(root, 'pointerdown', event => {
      if (event.button > 0 || phase !== 'running') return;
      event.preventDefault();
      jump();
    });
    listen(root, 'click', event => {
      const action = event.target.closest('[data-jump-action]')?.dataset.jumpAction;
      const picked = event.target.closest('[data-jump-level]')?.dataset.jumpLevel;
      if (picked) { setLevel(picked); return; }
      if (action === 'start') startRun();
      else if (action === 'friend' && phase !== 'running') options.onPickFriend?.(runnerId, setRunner);
    });
    listen(document, 'keydown', event => {
      if (event.key !== ' ' || event.repeat || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('#modal-root')?.firstChild) return;
      if (phase === 'running') { event.preventDefault(); jump(); return; }
      if (!event.target.closest?.('button')) { event.preventDefault(); startRun(); }
    });
    listen(browser, 'resize', () => { relayout(); draw(); });
    // 앱을 떠나면 그 판은 거기서 끝난다(돌아왔을 때 장애물이 코앞에 있지 않게).
    listen(document, 'visibilitychange', () => {
      if (!document.hidden) { start(); return; }
      stop();
      if (phase === 'running') endRun('hit');
    });

    // ---- 시작 ----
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
    if (runnerId !== null) {
      const data = sprites[runnerId];
      if (data && assets?.sprite) { loadImage(assets.sprite(data.walk) || ''); loadImage(assets.sprite(data.idle) || ''); }
    }
    nameFriend();
    showLevel();
    setPhase('ready');
    start();

    const session = {
      destroy, holdsRest, setRunner,
      // 시험용: 지금 판과 화면 자리
      snapshot: () => ({ phase, outcome, runnerId, level, cleared: run.cleared, best: record.best, flagX: run.flagX, resultBusy: Boolean(resultBusy), view, run })
    };
    current = session;
    return session;
  }
  let current = null;
  global.JumpRun = Object.freeze({ RULES, LEVELS, DEFAULT_LEVEL, speedAt, jumpHeight, newRun, press, step, finish, runnerScale, defaultRunner, coveredBoxes, forget, mount, current: () => current?.snapshot() || null });
})(window);
