// 몸 놀이(1.21.0, lat.md/move-play-2026-12-26.md): 앞 카메라 거울 앞에서 몸을 움직여 하는 놀이 셋. 혼자 또는 화면을 반으로 나눠 둘이 한다.
// 카메라 화면을 아주 작은 칸(긴 쪽 96칸)으로 줄여 바로 앞 칸과 색이 달라진 곳만 센다. 얼굴·몸을 알아보지 않는다.
// 칸은 이 화면의 메모리에 두 장만 있고 다음 칸이 오면 덮어쓴다. 담거나 저장하거나 보내지 않는다. 점수도 저장하지 않는다.
(function (global) {
  'use strict';
  const GAMES = Object.freeze({
    berry: { name: '나무열매 잡기', ms: 40000, say: '떨어지는 열매를 손으로 건드려!' },
    flap: { name: '파닥파닥 날기', ms: 40000, say: '팔을 파닥파닥 흔들어! 별까지 날아가자!' },
    freeze: { name: '얼음 땡', ms: 60000, say: '움직이면 달려! 잠만보가 깨면 얼음!' }
  });
  const FRIENDS = Object.freeze({ berry: [25, 133], flap: [18, 12], freeze: [25, 133] }), SLEEPER = 143;
  const GRID = 96, SAMPLE_MS = 80, CHANGED = 20, SHAKEN = .7; // 칸 색(0~255) 차이, 화면의 70%가 한꺼번에 바뀌면 기기가 흔들린 것
  const WARM_MS = 900, WARM_LIMIT = 12000, WARM_SHARE = .008, DONE_MS = 6000;
  const BERRY = Object.freeze({ every: 1000, fall: 4200, rest: 300, touch: .28 });
  const FLAP = Object.freeze({ rise: 3500, sink: 9000, still: .15 });
  const FREEZE = Object.freeze({ sleep: [3000, 5500], warn: 900, look: 2600, grace: 800, caught: 240, run: 13000, back: .15, still: .3 });

  // ---- 움직임 재기(순수) ----
  // 두 칸 묶음의 달라진 자리. 방 밝기나 카메라 노출이 통째로 변한 만큼은 뺀다.
  // 칸마다 빨강·초록·파랑 셋을 따로 본다: 베이지 벽 앞의 살색 팔은 흑백으로는 거의 같은 밝기라 움직여도 보이지 않는다.
  function changes(before, after) {
    const cells = after.length / 3, mask = new Uint8Array(cells);
    if (!before || before.length !== after.length) return mask;
    const shift = [0, 0, 0];
    for (let i = 0; i < after.length; i++) shift[i % 3] += (after[i] - before[i]) / cells;
    let count = 0;
    for (let i = 0; i < after.length; i++) if (!mask[(i / 3) | 0] && Math.abs(after[i] - before[i] - shift[i % 3]) > CHANGED) { mask[(i / 3) | 0] = 1; count++; }
    return count > cells * SHAKEN ? mask.fill(0) : mask;
  }
  // 네모(화면의 0~1 좌표) 안에서 달라진 칸의 비율.
  function share(mask, columns, rows, [left, top, right, bottom]) {
    const x0 = Math.max(0, Math.floor(left * columns)), x1 = Math.min(columns, Math.ceil(right * columns)), y0 = Math.max(0, Math.floor(top * rows)), y1 = Math.min(rows, Math.ceil(bottom * rows));
    let sum = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += mask[y * columns + x];
    return sum / Math.max(1, (x1 - x0) * (y1 - y0));
  }
  // 거울은 화면을 꽉 채우고 넘치는 쪽을 자른다(object-fit: cover). 보이는 부분만 읽는다.
  function crop(videoWidth, videoHeight, width, height) {
    const scale = Math.max(width / videoWidth, height / videoHeight), w = width / scale, h = height / scale;
    return [(videoWidth - w) / 2, (videoHeight - h) / 2, w, h];
  }

  // ---- 놀이 규칙(순수) ----
  const between = ([from, to], random) => from + random() * (to - from);
  function newRound(kind, players, random = Math.random) {
    const round = { kind, left: GAMES[kind].ms, scores: Array(players).fill(0), random };
    if (kind === 'berry') Object.assign(round, { berries: [], next: 0, id: 0 });
    if (kind === 'flap') round.heights = Array(players).fill(0);
    if (kind === 'freeze') Object.assign(round, { mode: 'sleep', modeLeft: between(FREEZE.sleep, random), moved: Array(players).fill(0), sent: Array(players).fill(false) });
    return round;
  }
  // motion.energy: 사람마다 0~1. motion.touch(열매): 그 자리에서 움직임이 있는지. 일어난 일을 돌려준다.
  function advance(round, elapsed, motion) {
    const events = [], ms = Math.max(0, elapsed), players = round.scores.length;
    round.left = Math.max(0, round.left - ms);
    if (round.kind === 'berry') {
      round.next -= ms;
      // 둘이 할 때 두 사람에게 같은 자리·같은 때에 떨어진다. 떨어질 시간이 모자라면 새로 내지 않는다.
      if (round.next <= 0 && round.left > BERRY.fall * .6) {
        round.next += BERRY.every; if (round.next <= 0) round.next = BERRY.every;
        const x = .14 + round.random() * .72, look = Math.floor(round.random() * 3);
        for (let player = 0; player < players; player++) round.berries.push({ id: ++round.id, player, x, look, age: 0 });
      }
      round.berries = round.berries.filter(berry => {
        berry.age += ms;
        if (berry.age >= BERRY.rest && motion.touch(berry)) { round.scores[berry.player]++; events.push({ type: 'got', player: berry.player, berry }); return false; }
        return berry.age < BERRY.fall;
      });
    } else if (round.kind === 'flap') {
      for (let player = 0; player < players; player++) {
        const energy = motion.energy[player];
        round.heights[player] = Math.max(0, round.heights[player] + (energy > FLAP.still ? energy * ms / FLAP.rise : -ms / FLAP.sink));
        if (round.heights[player] >= 1) { round.heights[player] = 0; round.scores[player]++; events.push({ type: 'got', player }); }
      }
    } else {
      round.modeLeft -= ms;
      const open = round.mode === 'look' && FREEZE.look - round.modeLeft > FREEZE.grace;
      for (let player = 0; player < players; player++) {
        const energy = motion.energy[player];
        if (round.mode !== 'look') { if (energy > FLAP.still) round.scores[player] = Math.min(1, round.scores[player] + energy * ms / FREEZE.run); continue; }
        // 팔을 흔들면 방향이 바뀔 때 잠깐씩 멈춘다. 그 틈에 0 으로 되돌리지 않고 천천히 줄인다.
        round.moved[player] = !open ? 0 : energy > FREEZE.still ? round.moved[player] + ms : Math.max(0, round.moved[player] - ms / 3);
        if (round.moved[player] >= FREEZE.caught && !round.sent[player]) { round.sent[player] = true; round.scores[player] = Math.max(0, round.scores[player] - FREEZE.back); events.push({ type: 'caught', player }); }
      }
      if (round.scores.some(score => score >= 1)) round.left = 0;
      else if (round.modeLeft <= 0) {
        round.mode = { sleep: 'warn', warn: 'look', look: 'sleep' }[round.mode];
        round.modeLeft = round.mode === 'sleep' ? between(FREEZE.sleep, round.random) : FREEZE[round.mode];
        if (round.mode === 'look') { round.moved.fill(0); round.sent.fill(false); }
        events.push({ type: round.mode });
      }
    }
    if (!round.left) events.push({ type: 'end' });
    return events;
  }
  // 끝난 뒤의 말.
  function verdict(round, names) {
    const [mine, other] = round.scores;
    if (round.scores.length === 1) return round.kind === 'berry' ? `열매 ${mine}개 잡았다!` : round.kind === 'flap' ? `별까지 ${mine}번 날았다!` : mine >= 1 ? '안 들키고 도착!' : '거의 다 왔어! 멋졌어!';
    return mine === other ? '비겼다! 둘 다 멋져!' : `${names[mine > other ? 0 : 1]} 이겼다!`;
  }

  // ---- 그림 ----
  const INK = 'var(--c-ink)', LEAF = `<path d="M40 22 Q42 8 58 8 Q56 22 40 22Z" fill="#51cf66"/>`;
  const FRUITS = [
    `<path d="M40 24 Q14 10 10 38 Q10 70 40 72 Q70 70 70 38 Q66 10 40 24Z" fill="#ff6b6b"/>`,
    `<path d="M40 22 Q70 20 68 40 Q62 66 40 74 Q18 66 12 40 Q10 20 40 22Z" fill="#ffa94d"/>`,
    `<g fill="#b197fc"><circle cx="26" cy="34" r="13"/><circle cx="54" cy="34" r="13"/><circle cx="40" cy="42" r="13"/><circle cx="32" cy="56" r="13"/><circle cx="50" cy="56" r="13"/></g>`
  ];
  const fruit = look => `<svg viewBox="0 0 80 80" aria-hidden="true"><g stroke="${INK}" stroke-width="4" stroke-linejoin="round">${FRUITS[look]}${LEAF}</g></svg>`;
  const star = `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M40 6l10 22 24 3-18 16 5 24-21-12-21 12 5-24L6 31l24-3Z" fill="var(--c-gold)" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/></svg>`;
  const flag = `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M22 74V8" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M24 10H68L56 26L68 42H24Z" fill="var(--c-primary)" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/></svg>`;

  let active = null;
  function mount(container, options) {
    const { pokemon, image, sound = () => {}, read = () => {}, escape = String } = options;
    const name = id => pokemon.find(p => p.id === id)?.name || '';
    let kind = 'berry', players = 1, phase = 'ready', round = null, destroyed = false, doneUntil = 0, wakeLock = null;
    let frame = 0, lastAt = 0, sampledAt = 0, warmLeft = 0, warm = [], peak = [], full = [], energy = [], grid = null, before = null, mask = null;
    const cover = { berry: fruit(0), flap: `<img src="${image(18)}" alt="">`, freeze: `<img src="${image(SLEEPER)}" alt="">` };
    container.innerHTML = `<section class="move-screen" data-phase="ready">
      <video class="brush-mirror" muted autoplay playsinline aria-label="거울" hidden></video>
      <div class="move-ready">
        <h2>몸으로 놀자!</h2>
        <div class="move-games" role="group" aria-label="놀이 고르기">${Object.entries(GAMES).map(([id, game]) => `<button type="button" data-move-game="${id}">${cover[id]}<span>${game.name}</span></button>`).join('')}</div>
        <div class="toggle-group move-players" role="group" aria-label="몇 명이 할까"><button type="button" data-move-players="1">혼자</button><button type="button" data-move-players="2">둘이</button></div>
        <button type="button" class="button" data-move-start>시작!</button>
        <p class="brush-note">기기를 세워 두고 두 걸음 뒤로 가요. 둘레에 부딪힐 물건을 치워 주세요.<br>카메라는 움직임을 보는 데만 쓰고 저장하거나 보내지 않아요.</p>
      </div>
      <div class="move-play">
        <div class="brush-time move-time" role="progressbar" aria-label="남은 시간" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <div class="move-top"><p class="move-line" role="status"></p><div class="move-sleeper" hidden><img src="${image(SLEEPER)}" alt=""><b></b></div></div>
        <div class="move-areas"></div>
      </div>
      <div class="move-done"></div>
    </section>`;
    const root = container.querySelector('.move-screen'), find = selector => root.querySelector(selector);
    const video = find('video'), bar = find('.move-time'), line = find('.move-line'), sleeper = find('.move-sleeper'), areas = find('.move-areas'), done = find('.move-done');
    const camera = global.MirrorCamera.create(video), sheet = document.createElement('canvas'), pen = sheet.getContext('2d', { willReadFrequently: true });
    const friends = () => FRIENDS[kind].slice(0, players);

    function draw() {
      if (root.dataset.phase !== phase) { root.dataset.phase = phase; options.onPhase?.(); }
      root.dataset.game = kind; root.dataset.players = players;
      for (const button of root.querySelectorAll('[data-move-game], [data-move-players]')) {
        const chosen = button.dataset.moveGame === kind || Number(button.dataset.movePlayers) === players;
        button.classList.toggle('active', chosen); button.setAttribute('aria-pressed', String(chosen));
      }
    }
    function say(text) { line.textContent = text; read(text); }
    function drawAreas() {
      areas.innerHTML = friends().map(id => `<div class="move-area"><div class="move-field"></div>${kind === 'flap' ? `<div class="move-sky"><span>${star}</span><img src="${image(id)}" alt=""></div>` : ''}
        ${kind === 'freeze' ? `<div class="move-track"><img src="${image(id)}" alt=""><span>${flag}</span></div>` : `<div class="move-score"><img src="${image(id)}" alt="${escape(name(id))}"><strong>0</strong></div>`}<div class="move-warm"><i></i></div></div>`).join('');
      sleeper.hidden = kind !== 'freeze';
      delete root.dataset.mode;
    }
    // 화면에서 보이는 자리(0~1). 열매가 떨어지는 칸은 css .move-field 가 정한다.
    function place(berry) {
      const field = areas.children[berry.player].querySelector('.move-field').getBoundingClientRect(), size = parseFloat(getComputedStyle(root).getPropertyValue('--berry'));
      const x = field.left + berry.x * (field.width - size), y = field.top + berry.age / BERRY.fall * (field.height - size);
      return { x, y, size, box: [x / innerWidth, y / innerHeight, (x + size) / innerWidth, (y + size) / innerHeight] };
    }
    const areaBox = player => [player / players, 0, (player + 1) / players, 1];

    // 새 칸을 읽어 달라진 자리와 사람마다의 힘을 갱신한다.
    function sample() {
      if (!video.videoWidth || video.readyState < 2) return false;
      const width = innerWidth, height = innerHeight, long = Math.max(width, height), columns = Math.round(GRID * width / long), rows = Math.round(GRID * height / long);
      if (sheet.width !== columns || sheet.height !== rows) { sheet.width = columns; sheet.height = rows; before = null; }
      pen.setTransform(-1, 0, 0, 1, columns, 0); // 거울처럼 좌우를 뒤집는다
      pen.drawImage(video, ...crop(video.videoWidth, video.videoHeight, width, height), 0, 0, columns, rows);
      const pixels = pen.getImageData(0, 0, columns, rows).data, after = new Uint8Array(columns * rows * 3);
      for (let i = 0; i < after.length; i++) after[i] = pixels[((i / 3) | 0) * 4 + i % 3];
      mask = changes(before, after); before = after; grid = [columns, rows];
      return true;
    }
    function forgetFrames() { before = mask = grid = null; pen.clearRect(0, 0, sheet.width, sheet.height); }
    function measure() {
      const raw = Array.from({ length: players }, (_, player) => share(mask, ...grid, areaBox(player)));
      // 얼음 땡은 멈춘 것이 바로 보여야 해서 덜 부드럽게 한다.
      energy = raw.map((value, player) => { const now = Math.min(1, value / full[player]); return (energy[player] || 0) * (kind === 'freeze' ? .3 : .6) + now * (kind === 'freeze' ? .7 : .4); });
      return raw;
    }
    function loop(now) {
      if (destroyed || !['warm', 'play'].includes(phase)) return;
      frame = global.requestAnimationFrame(loop);
      const elapsed = Math.min(250, now - lastAt); lastAt = now;
      let fresh = false;
      if (now - sampledAt >= SAMPLE_MS && sample()) { sampledAt = now; fresh = true; }
      if (phase === 'warm') warmUp(elapsed, fresh); else if (grid) play(elapsed, fresh);
    }
    // 몸풀기: 저마다 화면 안에 있는지 보고, 그 사람이 크게 움직일 때의 크기를 힘의 기준으로 삼는다.
    function warmUp(elapsed, fresh) {
      warmLeft -= elapsed;
      if (fresh) measure().forEach((raw, player) => {
        if (raw > WARM_SHARE) { warm[player] += SAMPLE_MS; peak[player] = Math.max(peak[player], raw); }
        areas.children[player].querySelector('.move-warm').style.setProperty('--warm', Math.min(1, warm[player] / WARM_MS));
      });
      if (!warm.every(ms => ms >= WARM_MS) && warmLeft > 0) return;
      full = peak.map(value => value ? Math.min(.2, Math.max(.015, value * .7)) : .04);
      energy = Array(players).fill(0);
      round = newRound(kind, players); phase = 'play';
      if (kind === 'freeze') root.dataset.mode = round.mode;
      draw(); drawRound(); sound('gold'); say(GAMES[kind].say);
    }
    function play(elapsed, fresh) {
      if (fresh) measure();
      const touch = berry => fresh && share(mask, ...grid, place(berry).box) >= BERRY.touch;
      for (const event of advance(round, elapsed, { energy, touch })) {
        const area = areas.children[event.player];
        if (event.type === 'got') { sound('gold'); pop(area, event.berry); }
        else if (event.type === 'caught') { sound('wrong'); area.classList.add('is-caught'); say('들켰다! 조금 뒤로!'); }
        else if (event.type === 'warn') { sound('shake'); line.textContent = '깰 것 같아…'; }
        else if (event.type === 'look') { sound('hit'); say('얼음!'); }
        else if (event.type === 'sleep') { for (const each of areas.children) each.classList.remove('is-caught'); say('잔다! 움직여!'); }
        else if (event.type === 'end') { drawRound(); finish(); return; }
      }
      drawRound();
    }
    function pop(area, berry) {
      const badge = area.querySelector('.move-score');
      badge.classList.remove('is-up'); void badge.offsetWidth; badge.classList.add('is-up');
      if (berry) { const drop = areas.querySelector(`[data-berry="${berry.id}"]`); if (drop) { delete drop.dataset.berry; drop.classList.add('is-got'); global.setTimeout(() => drop.remove(), 300); } }
    }
    function drawRound() {
      const ratio = round.left / GAMES[kind].ms;
      bar.style.setProperty('--brush-left', ratio); bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      if (kind === 'berry') {
        const alive = new Set(round.berries.map(berry => String(berry.id)));
        for (const drop of areas.querySelectorAll('[data-berry]')) if (!alive.has(drop.dataset.berry)) drop.remove();
        for (const berry of round.berries) {
          let drop = areas.querySelector(`[data-berry="${berry.id}"]`);
          if (!drop) { drop = document.createElement('span'); drop.className = 'move-berry'; drop.dataset.berry = berry.id; drop.innerHTML = fruit(berry.look); areas.children[berry.player].append(drop); }
          const { x, y } = place(berry); drop.style.translate = `${x}px ${y}px`;
        }
      }
      if (kind === 'freeze') { root.dataset.mode = round.mode; sleeper.querySelector('b').textContent = { sleep: 'Zzz', warn: '…?', look: '!' }[round.mode]; }
      [...areas.children].forEach((area, player) => {
        if (kind === 'flap') area.querySelector('.move-sky').style.setProperty('--up', round.heights[player]);
        if (kind === 'freeze') area.querySelector('.move-track').style.setProperty('--run', round.scores[player]);
        else area.querySelector('.move-score strong').textContent = round.scores[player];
      });
    }
    async function keepAwake() {
      try { const lock = await global.navigator.wakeLock?.request('screen'); if (['warm', 'play'].includes(phase) && !destroyed) wakeLock = lock; else lock?.release(); } catch { /* 지원하지 않는 기기 */ }
    }
    function close() {
      global.cancelAnimationFrame(frame); camera.stop(); forgetFrames();
      wakeLock?.release?.()?.catch?.(() => {}); wakeLock = null;
    }
    function toReady() { close(); phase = 'ready'; round = null; done.replaceChildren(); draw(); }
    async function start() {
      if (phase !== 'ready' && phase !== 'done') return;
      phase = 'opening'; round = null;
      done.replaceChildren(); drawAreas(); line.textContent = '카메라를 켜 줘!';
      bar.style.setProperty('--brush-left', 1); bar.setAttribute('aria-valuenow', '100');
      sound('tap'); draw();
      const result = await camera.start();
      if (result === 'stale' || destroyed) return;
      if (result === 'refused') { toReady(); options.notify?.('카메라를 켤 수 없어요. 몸 놀이는 카메라가 있어야 해요.'); return; }
      if (document.hidden) { toReady(); return; }
      warm = Array(players).fill(0); peak = Array(players).fill(0); full = Array(players).fill(.1); energy = Array(players).fill(0);
      warmLeft = WARM_LIMIT; lastAt = sampledAt = global.performance.now(); phase = 'warm'; draw();
      say(players === 1 ? '내가 보이면 팔을 흔들어 봐!' : '한 칸씩 서서 팔을 흔들어 봐!');
      frame = global.requestAnimationFrame(loop);
      void keepAwake();
    }
    function finish() {
      phase = 'done'; doneUntil = global.performance.now() + DONE_MS;
      close();
      const names = friends().map(name), text = verdict(round, names), best = Math.max(...round.scores), draws = players === 2 && round.scores[0] === round.scores[1];
      const shown = players === 1 || draws ? friends() : friends().filter((_, player) => round.scores[player] === best);
      done.innerHTML = `<div class="brush-saved"><div class="move-winners">${shown.map(id => `<img src="${image(id)}" alt="${escape(name(id))}">`).join('')}</div><h2>${escape(text)}</h2>${players === 2 && kind !== 'freeze' ? `<p>${round.scores.join(' : ')}</p>` : ''}</div>
        <div class="brush-start"><button type="button" class="button" data-move-start>한 번 더!</button><button type="button" class="button secondary" data-move-back>다른 놀이</button></div>`;
      draw(); sound('caught'); read(text);
    }
    // 앱을 내리면 카메라를 바로 끄고 고르는 화면으로 돌아간다.
    function visibility() { if (document.hidden && ['opening', 'warm', 'play'].includes(phase)) toReady(); }
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      if (target.dataset.moveGame) { kind = target.dataset.moveGame; draw(); sound('tap'); }
      else if (target.dataset.movePlayers) { players = Number(target.dataset.movePlayers); draw(); sound('tap'); }
      else if ('moveStart' in target.dataset) void start();
      else if ('moveBack' in target.dataset) { sound('tap'); toReady(); }
    });
    document.addEventListener('visibilitychange', visibility);
    draw();
    const session = {
      // 고르는 화면이 아니면 「이전」은 카메라를 끄고 고르는 화면으로 간다.
      back() { if (phase === 'ready') return false; toReady(); return true; },
      // 놀이 시간이 끝나도 하던 판은 마치고 결과를 본 뒤 쉰다(game.js enforcePlayLimit).
      holdsRest: () => ['opening', 'warm', 'play'].includes(phase) || phase === 'done' && global.performance.now() < doneUntil,
      snapshot: () => ({ phase, kind, players, camera: camera.on(), energy: [...energy], round: round && { left: round.left, scores: [...round.scores], mode: round.mode ?? null, berries: (round.berries || []).map(berry => ({ ...place(berry), id: berry.id, age: berry.age, player: berry.player })) } }),
      destroy() {
        destroyed = true;
        if (active === session) active = null;
        close(); document.removeEventListener('visibilitychange', visibility);
      }
    };
    active = session;
    return session;
  }
  global.MovePlay = Object.freeze({ GAMES, BERRY, FLAP, FREEZE, changes, share, crop, newRound, advance, verdict, mount, busy: () => Boolean(active?.holdsRest()), current: () => active?.snapshot() || null });
})(window);
