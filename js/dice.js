// 주사위 굴리기(1.20.0 lat.md/dice-and-brush-2026-12-26.md, 판은 1.22.0 lat.md/dice-board-2026-12-29.md): 주사위 1~8개, 포켓몬을 고른 여섯 명까지 차례대로 굴린다.
// 길 계산은 js/dice-sim.js, 판과 주사위 그리기는 js/dice-view.js, 여기는 규칙·차례·화면.
// 보상·기록은 없다. 고른 친구·적은 이름·개수는 이 화면에 있는 동안만 기억하고, 나가면 사라진다.
(function (global) {
  'use strict';
  const MAX_DICE = 8, MAX_PLAYERS = 6, NAME_MAX = 6, NOBODY = 25;
  // 아직 몇 마리 못 잡은 아이도 여섯 명이 놀 수 있게 늘 고를 수 있는 친구: 이상해씨·파이리·꼬부기·피카츄·푸린·이브이.
  const ALWAYS = Object.freeze([1, 4, 7, 25, 39, 133]);
  const COLORS = Object.freeze({ r: 'red', b: 'blue', g: 'green', y: 'yellow', p: 'purple', k: 'pink', n: 'brown', a: 'gray', l: 'black', w: 'white' });
  // 주사위는 굴리는 포켓몬의 색이고, 1은 그 포켓몬 얼굴이다. 고른 친구가 없으면 피카츄(NOBODY).
  const colorOf = id => COLORS[global.POKEMON_COLORS?.[id - 1]] || 'red';

  const newGame = () => ({ players: [], turn: 0, count: 2, faces: [1, 6] });
  // 0~255 를 6으로 나누면 앞 숫자가 조금 더 나온다. 252 이상은 버리고 다시 뽑아 여섯 면이 똑같이 나오게 한다.
  function fairFace(byte) {
    for (;;) { const value = byte(); if (value < 252) return value % 6 + 1; }
  }
  const secureByte = () => global.crypto.getRandomValues(new Uint8Array(1))[0];
  function setCount(game, count) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_DICE) return false;
    game.faces = Array.from({ length: count }, (_, index) => game.faces[index] || index % 6 + 1);
    game.count = count;
    return true;
  }
  const cleanName = value => [...String(value ?? '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  // 같은 포켓몬을 여럿이 골라도 된다. 이름은 자리에 붙어 있어 포켓몬을 바꿔도 남는다.
  function setPlayer(game, slot, id) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS || slot > game.players.length) return false;
    game.players[slot] = { id, name: game.players[slot]?.name || '' };
    return true;
  }
  function setName(game, slot, value) {
    if (!game.players[slot]) return false;
    game.players[slot].name = cleanName(value);
    return true;
  }
  // 앞 사람이 빠져도 지금 차례인 친구는 그대로다. 차례인 친구가 빠지면 그 다음 친구 차례가 된다.
  function removePlayer(game, slot) {
    if (!game.players[slot]) return false;
    game.players.splice(slot, 1);
    if (slot < game.turn) game.turn--;
    if (game.turn >= game.players.length) game.turn = 0;
    return true;
  }
  // 한 번 굴리고 다음 친구 차례로 넘긴다. 나온 눈을 더한 수는 세지도 보이지도 않는다(아이가 직접 센다).
  function roll(game, byte = secureByte) {
    game.faces = Array.from({ length: game.count }, () => fairFace(byte));
    const player = game.players[game.turn] || null;
    if (player) game.turn = (game.turn + 1) % game.players.length;
    return { player: player?.id ?? null, next: player ? game.turn : null };
  }
  const choices = (pokemon, caught) => pokemon.filter(p => ALWAYS.includes(p.id) || caught.includes(p.id));

  // 다음 차례가 판 가운데에 크게 떴다가(pop) 머물고(hold) 작아지며 아래 줄로 들어가는(shrink) 시간(ms). 작아지기 시작하면 던질 수 있다.
  const TURN = Object.freeze({ pop: 300, hold: 850, shrink: 350 });
  const LEAD_MS = 90; // 누른 뒤 튀어 나가기 전에 살짝 웅크린다
  const RESULT_MS = 600; // 멈춘 뒤 나온 면이 다 커져 「다음」을 누를 수 있기까지
  const SWIPE = 24; // 이만큼(px) 넘게 밀면 던지는 쪽을 따른다
  const HINT_MS = 4000; // 아무도 안 누르면 손가락 그림이 누를 곳을 두드린다
  const clamp = value => Math.min(1, Math.max(0, value));
  const smooth = t => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;
  const overshoot = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2; // 조금 넘쳤다가 돌아온다
  // 화면 크기마다 아래 줄의 치수(px). 이름은 어디서나 15px 이상이고 지금 차례가 가장 크다.
  function sizes(width, height) {
    if (width >= 500 && width > height && height <= 520) return { flat: true, art: Math.min(52, height * .16), base: 26, disc: 24, stand: 104, name: 18, sideName: 15, next: 72, side: 80, top: 6, bottom: 8 };
    if (width >= 700) return { art: 96, base: 40, disc: 42, stand: 158, name: 22, sideName: 18, next: 96, side: 44, top: 76, bottom: 16 };
    return { art: Math.min(84, height * .115), base: 30, disc: 34, stand: 108, name: 18, sideName: 15, next: 76, side: 24, top: 76, bottom: 16 };
  }
  const SIDE_SCALE = .7; // 이전·다음 사람은 이만큼 작게
  // 판·아래 줄·「다음」의 자리. 판은 「다음」 때문에 줄지 않는다: 버튼은 아래 줄의 오른쪽 끝에 있고, 좁으면 아래 줄이 왼쪽으로 비킨다.
  // free: 기기 가장자리(노치 등)를 뺀 네모, limitLeft: 놀이 한도 표시의 왼쪽 끝(없으면 화면 폭)
  function arrange(width, height, free, total, limitLeft = width) {
    const size = sizes(width, height), row = total ? size.base + size.disc * .42 + size.art : 0;
    const left = free.left + size.side, right = Math.min(free.right - size.side, size.flat ? limitLeft - 10 : width);
    const top = free.top + size.top, bottom = free.bottom - size.bottom - (row ? row + (size.flat ? 4 : 6) : 0);
    // 네모에 가깝게: 세로로 1.4배, 가로로 1.45배(낮은 폰 가로는 2.1배)까지만
    const tall = Math.min(bottom - top, (right - left) * 1.4), wide = Math.min(right - left, tall * (size.flat ? 2.1 : 1.45));
    const board = { left: (left + right - wide) / 2, top: top + (bottom - top - tall) / 2, width: wide, height: tall };
    const next = { size: size.next, left: free.right - 14 - size.next, top: free.bottom - size.bottom - size.next };
    let stand = size.stand, gap = stand * (size.flat ? 1.12 : .98), center = width / 2;
    if (total > 1 && center + gap + stand * SIDE_SCALE / 2 + 12 > next.left) {
      const from = free.left + 10, room = next.left - 10 - from;
      stand = Math.min(stand, room / 2.6); gap = Math.min(gap, (room - stand * SIDE_SCALE) / 2); center = from + room / 2;
    }
    return { ...size, row, board, next, stand, gap, center, floor: free.bottom - size.bottom };
  }

  // 두 단계: 준비(친구·이름·개수를 고르고 「시작!」) → 놀이(판을 누르거나 밀면 굴러가고, 「다음」을 누르면 차례가 넘어간다).
  function mount(container, options) {
    const { pokemon, image, sound = () => {}, read = () => {}, escape = String, reduced = () => false } = options;
    // [고르기용, 머지 전에 지움] 주소 뒤 ?dice=b·c 로 다른 느낌을 해 본다. B: 높이 통통 튀고 멈추면 별이 크게 터짐, C: 사방으로 흩어지고 멈추면 하나씩 콩콩. 없으면 A.
    const trial = ['b', 'c'].find(name => name === new global.URLSearchParams(global.location?.search).get('dice')) || '';
    const game = newGame();
    const species = id => pokemon.find(p => p.id === id)?.name || '';
    // 부르는 말: 적은 이름, 없으면 포켓몬 이름.
    const call = player => player.name || species(player.id);
    let playing = false, destroyed = false, frame = 0;
    // 놀이의 네 때: turn(차례가 크게 뜸) → ready(던지기를 기다림) → roll(굴러감) → result(나온 면이 커짐)
    let phase = 'ready', phaseAt = 0, turnNo = 0, touchedAt = 0;
    let dice = [], path = null, held = [], heardHits = 0, enlarged = null, wasEnlarged = null, look = null, room = null, size = null;

    container.innerHTML = `<section class="dice-screen" aria-label="주사위 굴리기">
      <div class="dice-ready">
        <h2>누가 굴릴까?</h2>
        <div class="dice-players" role="group" aria-label="같이 굴릴 친구"></div>
        <div class="dice-count" role="group" aria-label="주사위 개수"><span>주사위</span><button type="button" class="dice-step" data-dice-step="-1" aria-label="주사위 하나 빼기">−</button><output></output><button type="button" class="dice-step" data-dice-step="1" aria-label="주사위 하나 더하기">+</button></div>
        <button type="button" class="button" data-dice-start>시작!</button>
      </div>
      <div class="dice-play">
        <canvas class="dice-canvas" aria-hidden="true"></canvas>
        <button type="button" class="dice-tray" data-dice-roll aria-label="주사위 굴리기"></button>
        <div class="dice-line"></div>
        <button type="button" class="button dice-next" data-dice-next disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l9 8-9 8"/></svg>다음</button>
        <div class="dice-turn" hidden><i></i><img alt=""><strong role="status"></strong></div>
        <img class="dice-hand" src="img/art/ui/tap-hand.png" alt="" hidden>
        <div class="dice-pictures" hidden></div>
      </div></section>`;
    const root = container.querySelector('.dice-screen'), find = selector => root.querySelector(selector);
    const tray = find('.dice-tray'), line = find('.dice-line'), next = find('.dice-next'), hand = find('.dice-hand'), pictures = find('.dice-pictures');
    const banner = find('.dice-turn'), bannerRays = banner.querySelector('i'), bannerImage = banner.querySelector('img'), bannerName = banner.querySelector('strong');
    const colors = global.getComputedStyle(root), color = name => colors.getPropertyValue(name).trim();
    const view = global.DiceView.create(find('.dice-canvas'), { ink: color('--c-ink'), floor: color('--c-paper'), wall: color('--c-purple'), wallDark: color('--c-purple-press') });

    function drawReady() {
      const slots = game.players.map((player, slot) => `<button type="button" class="dice-player" data-dice-slot="${slot}" aria-label="${escape(call(player))}, 바꾸기"><b>${slot + 1}</b><img src="${image(player.id)}" alt=""><strong>${escape(call(player))}</strong></button>`);
      if (game.players.length < MAX_PLAYERS) slots.push(`<button type="button" class="dice-player dice-player--add" data-dice-slot="${game.players.length}" aria-label="친구 더하기"><span aria-hidden="true">+</span></button>`);
      find('.dice-players').innerHTML = slots.join('');
      find('.dice-count output').textContent = game.count + '개';
      for (const step of root.querySelectorAll('[data-dice-step]')) { const count = game.count + Number(step.dataset.diceStep); step.disabled = count < 1 || count > MAX_DICE; }
    }

    // ---------- 자리 ----------
    // 나온 눈을 판 가운데에 나란히 놓는다(처음과, 굴러갈 수 없을 때).
    function lineUp() {
      const columns = Math.ceil(Math.sqrt(game.count)), rows = Math.ceil(game.count / columns);
      dice = game.faces.map((value, i) => {
        const row = Math.floor(i / columns), inRow = Math.min(columns, game.count - row * columns), yaw = [.2, -.28, .1, -.15][i % 4];
        return { value, x: (i % columns - (inRow - 1) / 2) * 1.35, y: ((rows - 1) / 2 - row) * 1.35, yaw, end: global.DiceSim.multiply(global.DiceSim.around([0, 0, 1], yaw), global.DiceSim.UP[value]) };
      });
    }
    function layout() {
      if (!playing || !root.clientWidth) return;
      const width = root.clientWidth, height = root.clientHeight, edge = side => parseFloat(colors.getPropertyValue('padding-' + side)) || 0;
      const limit = global.document.querySelector('.play-limit-status:not([hidden])')?.getBoundingClientRect();
      const free = { left: edge('left'), right: width - edge('right'), top: edge('top'), bottom: height - edge('bottom') };
      size = arrange(width, height, free, game.players.length, limit?.width ? limit.left : width);
      const { board } = size, before = room && `${room.w} ${room.d}`;
      room = view.resize({ width, height }, board, game.count);
      // 화면을 돌리면 판 모양이 달라져 굴러가던 길을 쓸 수 없다. 나온 눈을 그대로 놓는다.
      if (before !== `${room.w} ${room.d}`) { if (phase === 'roll') stopRolling(); lineUp(); enlarged &&= view.spread(dice); wasEnlarged = null; }
      Object.assign(tray.style, { left: board.left + 'px', top: board.top + 'px', width: board.width + 'px', height: board.height + 'px' });
      Object.assign(next.style, { left: size.next.left + 'px', top: size.next.top + 'px', width: size.next.size + 'px', height: size.next.size + 'px' });
      for (const [name, value] of Object.entries({ art: size.art, base: size.base, disc: size.disc, stand: size.stand, row: size.row })) root.style.setProperty(`--dice-${name}`, value + 'px');
      size.banner = Math.min(board.height * .86, board.width * .9, 430);
      root.style.setProperty('--dice-banner', size.banner + 'px');
      fitBanner();
    }
    // 긴 이름도 화면 안에 한 줄로 들어가게 글씨를 줄인다.
    function fitBanner() {
      bannerName.style.fontSize = '';
      const wide = bannerName.offsetWidth, most = root.clientWidth - 40;
      if (wide > most) bannerName.style.fontSize = Math.floor(parseFloat(global.getComputedStyle(bannerName).fontSize) * most / wide) + 'px';
    }
    const playerAt = turn => game.players[(turn % game.players.length + game.players.length) % game.players.length];
    // 주사위 색과 눈 1 의 그림은 굴리는 사람의 것이고, 다음 사람이 굴릴 때까지 그대로 둔다.
    function wear(id) {
      root.dataset.color = colorOf(id);
      look = { color: color('--die'), pip: color('--pip'), picture: pictures.querySelector(`[data-id="${id}"]`) };
    }

    // ---------- 때 바꾸기 ----------
    function enter(name, now) { phase = name; phaseAt = now; touchedAt = now; root.dataset.moment = name; next.disabled = true; }
    function announce(now) {
      enter('turn', now);
      const player = playerAt(turnNo);
      bannerImage.src = image(player.id); bannerName.textContent = `${call(player)} 차례!`;
      banner.hidden = false; fitBanner();
      read(bannerName.textContent);
    }
    function start() {
      playing = true; game.turn = turnNo = 0; path = enlarged = wasEnlarged = null; room = null;
      root.dataset.phase = 'play';
      pictures.innerHTML = [...new Set([NOBODY, ...game.players.map(player => player.id)])].map(id => `<img data-id="${id}" src="${escape(image(id))}" alt="">`).join('');
      line.replaceChildren(); stands.clear();
      next.hidden = game.players.length < 2;
      wear(game.players[0]?.id ?? NOBODY);
      layout(); sound('tap'); options.onPhase?.();
      const now = global.performance.now();
      if (game.players.length) announce(now); else { enter('ready', now); banner.hidden = true; read('주사위를 눌러!'); }
      tray.setAttribute('aria-label', '주사위 굴리기');
      frame = global.requestAnimationFrame(loop);
    }
    // 놀이에서 「이전」을 누르면 준비로 돌아온다.
    function back() {
      if (!playing) return false;
      playing = false; global.cancelAnimationFrame(frame);
      root.dataset.phase = 'ready'; drawReady(); options.onPhase?.();
      return true;
    }
    const alone = () => game.players.length < 2;
    // 던질 수 있는 때: 기다리는 중, 차례 표시가 작아지기 시작한 뒤, 혼자일 때는 나온 면이 다 커진 뒤.
    function canThrow(now) {
      if (phase === 'ready') return true;
      if (phase === 'turn') return now - phaseAt >= TURN.pop + TURN.hold;
      return phase === 'result' && alone() && now - phaseAt >= RESULT_MS;
    }
    function throwDice(aim, power) {
      const now = global.performance.now();
      if (!playing) return;
      if (!canThrow(now)) {
        // 나온 눈을 보고 있을 때 판을 또 누르면 「다음」이 콩콩 뛰어 누를 곳을 알린다.
        if (phase === 'result' && !next.disabled && !reduced()) next.animate?.([{ scale: 1 }, { scale: 1.18 }, { scale: 1 }], { duration: 320, iterations: 2 });
        return;
      }
      held = posesAt(now, reduced());
      banner.hidden = true;
      const player = game.players[game.turn];
      roll(game); wear(player?.id ?? NOBODY);
      enlarged = wasEnlarged = null; heardHits = 0;
      path = reduced() ? null : global.DiceSim.toss({ room, starts: dice, values: game.faces, style: global.DiceSim.TRIAL[trial] || global.DiceSim.STYLE, aim, power, seed: global.crypto.getRandomValues(new Uint32Array(1))[0] });
      enter('roll', now);
      sound('tap');
      if (!path) { dice = dice.map((die, i) => ({ ...die, value: game.faces[i], end: global.DiceSim.multiply(global.DiceSim.around([0, 0, 1], die.yaw), global.DiceSim.UP[game.faces[i]]) })); showResult(now); }
    }
    function stopRolling() { path = null; showResult(global.performance.now()); }
    function showResult(now) {
      if (path) dice = path.dice;
      path = null; enlarged = trial ? null : view.spread(dice); trialRang = 0;
      enter('result', now);
      tray.setAttribute('aria-label', `주사위 굴리기, 지금 ${game.faces.join(', ')}`);
      if (trial !== 'c') sound('gold');
    }
    function passTurn() {
      if (phase !== 'result' || next.disabled) return;
      turnNo++; wasEnlarged = enlarged; enlarged = null;
      layout(); sound('tap');
      announce(global.performance.now());
    }

    // ---------- 그리기 ----------
    let trialRang = 0;
    const trialAt = i => trial === 'c' ? 120 + i * Math.min(260, 1200 / game.count) : 40;
    const resting = die => ({ p: [die.x, die.y, global.DiceSim.HALF], q: die.end, big: 1 });
    // 나온 면이 앞을 보며 커진 모습. k 0 은 바닥에 놓인 그대로, 1 은 다 커진 것
    function facingUs(die, i, plan, k) {
      const rest = resting(die), [x, y] = plan.spots[i];
      return { p: [mix(die.x, x, k), mix(die.y, y, k), rest.p[2] + .5 * k], q: global.DiceSim.blend(die.end, global.DiceView.facing(die.value), clamp(k)), big: mix(1, plan.big, k) };
    }
    function posesAt(now, still) {
      const t = now - phaseAt;
      if (phase === 'roll' && path) {
        const ms = t - LEAD_MS;
        if (ms >= 0) return path.dice.map(die => ({ ...global.DiceSim.pose(die, ms), big: 1 }));
        // 웅크리며 던질 자리로 간다. 눈이 바뀌는 순간이 보이지 않게 앞 절반에만 돌린다.
        const k = clamp(t / LEAD_MS), dip = Math.sin(k * Math.PI);
        return path.dice.map((die, i) => { const first = global.DiceSim.pose(die, 0), from = held[i]; return { p: [0, 1, 2].map(j => mix(from.p[j], first.p[j], k) - (j === 2 ? .08 * dip : 0)), q: k < .5 ? from.q : first.q, big: mix(from.big, 1, k) - .1 * dip }; });
      }
      if (enlarged) { const k = still ? 1 : t < 60 ? 0 : overshoot(clamp((t - 60) / 380)); return dice.map((die, i) => facingUs(die, i, enlarged, k)); }
      if (wasEnlarged && t < 250 && !still) { const k = 1 - smooth(t / 250); return dice.map((die, i) => facingUs(die, i, wasEnlarged, k)); }
      const poses = dice.map(resting);
      if (trial && phase === 'result' && !still) poses.forEach((pose, i) => { const hop = Math.sin(clamp((t - trialAt(i)) / 360) * Math.PI); pose.p[2] += .4 * hop; pose.big = 1 + .18 * hop; });
      // 기다리는 동안 하나씩 살짝 들썩인다.
      if (!still && phase === 'ready') poses[Math.floor(now / 2417) % poses.length].p[2] += .28 * Math.max(0, Math.sin(now / 385)) ** 6;
      return poses;
    }
    // 아래 줄: 이전·지금·다음. 두 명이면 지금·다음, 혼자면 지금만. 누르는 곳이 아니다.
    const stands = new Map();
    function drawLine(now, still) {
      const total = game.players.length;
      if (!total) return;
      const t = now - phaseAt, sliding = phase === 'turn' && turnNo > 0 && !still ? 1 - smooth(clamp(t / TURN.pop)) : 0;
      const shown = total === 1 ? [0] : total === 2 ? [0, 1] : [-1, 0, 1];
      if (sliding && total > 1) shown.unshift(shown[0] - 1);
      const keep = new Set(shown.map(offset => turnNo + offset));
      for (const [turn, stand] of stands) if (!keep.has(turn)) { stand.box.remove(); stands.delete(turn); }
      for (const offset of shown) {
        const turn = turnNo + offset;
        let stand = stands.get(turn);
        if (!stand) {
          const player = playerAt(turn), box = global.document.createElement('div');
          box.className = 'dice-stand';
          box.innerHTML = `<div><i></i><img src="${escape(image(player.id))}" alt=""></div><strong>${escape(call(player))}</strong>`;
          line.append(box);
          stand = { box, body: box.firstChild, picture: box.querySelector('img'), shadow: box.querySelector('i'), name: box.lastChild };
          stands.set(turn, stand);
        }
        // spot 0 이 가운데, ±1 이 옆. 넘어가는 동안 한 칸씩 왼쪽으로 민다.
        const spot = offset + sliding, far = clamp(Math.abs(spot)), scale = mix(1, SIDE_SCALE, far), out = Math.max(0, Math.abs(spot) - 1), leaving = total === 2 && spot < 0 ? clamp(-spot) : 0;
        stand.box.classList.toggle('is-now', far < .5);
        stand.box.style.opacity = (1 - out) * (1 - leaving);
        stand.box.style.transform = `translate(${size.center + spot * size.gap - size.stand / 2}px, ${size.floor - size.row}px)`;
        stand.body.style.transform = `scale(${scale})`; stand.body.style.opacity = mix(1, .72, far);
        stand.name.style.fontSize = mix(size.name, size.sideName, far) + 'px';
        stand.name.style.height = (size.base + size.disc * .5) * scale + 'px';
        const inBanner = far < .5 && phase === 'turn' && !banner.hidden && !still, bob = far < .5 && !still ? phase === 'result' && t < 1500 ? Math.abs(Math.sin(t / 160)) : phase === 'ready' ? Math.max(0, Math.sin(now / 420)) * .35 : 0 : 0;
        stand.picture.style.visibility = stand.shadow.style.visibility = inBanner ? 'hidden' : '';
        stand.picture.style.transform = bob ? `translateY(${-bob * 10}px) scale(${1 - bob * .04}, ${1 + bob * .05})` : '';
      }
    }
    // 차례 표시: 판 가운데에 크게 떴다가 작아지며 아래 줄의 그 포켓몬 자리로 들어간다.
    function drawBanner(now, still) {
      if (banner.hidden) return;
      const t = now - phaseAt, big = size.banner, { board } = size, middle = board.top + board.height / 2;
      const k = still ? 0 : smooth(clamp((t - TURN.pop - TURN.hold) / TURN.shrink)), small = size.art / (big * .78);
      const scale = still ? 1 : t < TURN.pop ? Math.max(.05, mix(.25, 1, overshoot(t / TURN.pop))) : mix(1, small, k);
      const landing = size.floor - size.row + size.art / 2 + big * .11 * small, x = mix(board.left + board.width / 2, size.center, k);
      banner.style.transform = `translate(${x - big / 2}px, ${mix(middle, landing, k) - big / 2}px) scale(${scale})`;
      bannerRays.style.opacity = (1 - clamp(k * 2.5)) * (still ? 1 : clamp(t / 200));
      bannerRays.style.rotate = still ? '' : t / 40 + 'deg';
      bannerName.style.opacity = 1 - clamp(k * 2 - .8);
      bannerImage.style.transform = !still && t > TURN.pop && k === 0 ? `translateY(${-Math.abs(Math.sin((t - TURN.pop) / 210)) * big * .04}px)` : '';
    }
    function drawHand(now, still) {
      const idle = now - touchedAt - HINT_MS, onNext = phase === 'result' && !alone();
      hand.hidden = idle < 0 || !(phase === 'ready' || phase === 'result');
      if (hand.hidden) return;
      const tap = still ? 0 : Math.abs(Math.sin(idle / 420));
      const [x, y, px] = onNext ? [size.next.left + size.next.size * .55, size.next.top + size.next.size * .75, size.next.size * .7] : view.at(dice[0].x, dice[0].y, 1);
      hand.style.width = px * 1.1 + 'px';
      hand.style.transform = `translate(${x - px * .1}px, ${y - px * (.95 + tap * .3)}px)`;
    }
    function render(now) {
      const still = reduced();
      let t = now - phaseAt;
      if (phase === 'turn' && t >= TURN.pop + TURN.hold + TURN.shrink) { enter('ready', now); banner.hidden = true; wasEnlarged = null; t = 0; }
      if (phase === 'roll' && path && t - LEAD_MS >= path.ms) { showResult(now); t = 0; }
      if (phase === 'result' && !alone() && next.disabled && t >= (trial === 'c' ? trialAt(game.count) + 200 : RESULT_MS)) next.disabled = false;
      if (trial === 'c' && phase === 'result' && !still && trialRang < game.count && t >= trialAt(trialRang)) { trialRang++; sound('tap'); }
      const ms = t - LEAD_MS;
      // 부딪힌 순간마다 그 세기로 소리를 낸다.
      if (path) for (; heardHits < path.hits.length && path.hits[heardHits].ms <= ms; heardHits++) { const hit = path.hits[heardHits]; sound('dice', hit.hard, hit.wall); }
      view.draw({ dice: posesAt(now, still), look, hits: path?.hits, ms, stars: trial && phase === 'result' && !still ? dice.map((die, i) => ({ x: die.x, y: die.y, k: (t - trialAt(i) - (trial === 'c' ? 300 : 40)) / 620, burst: trial === 'b' })) : enlarged && !still ? dice.map(die => ({ x: die.x, y: die.y, k: (t - 80) / 620 })) : [] });
      drawLine(now, still); drawBanner(now, still); drawHand(now, still);
    }
    function loop() {
      if (destroyed || !playing) return;
      render(global.performance.now());
      frame = global.requestAnimationFrame(loop);
    }

    // ---------- 고르기와 누르기 ----------
    function pick(slot, id) {
      if (destroyed || playing) return;
      if (id === null ? removePlayer(game, slot) : setPlayer(game, slot, id)) { drawReady(); if (id !== null) options.cry?.(id); }
    }
    function rename(slot, value) {
      if (destroyed || playing || !setName(game, slot, value)) return;
      drawReady();
      if (game.players[slot].name) read(`${game.players[slot].name}!`);
    }
    // 밀면 민 쪽과 빠르기로 던지고, 누르기만 하면 뒤쪽으로 던진다.
    let down = null;
    tray.addEventListener('pointerdown', event => { touchedAt = global.performance.now(); down = { x: event.clientX, y: event.clientY, at: touchedAt }; tray.setPointerCapture?.(event.pointerId); });
    tray.addEventListener('pointercancel', () => { down = null; });
    tray.addEventListener('pointerup', event => {
      if (!down) return;
      const right = event.clientX - down.x, up = down.y - event.clientY, far = Math.hypot(right, up), speed = far / Math.max(16, global.performance.now() - down.at);
      down = null;
      if (far > SWIPE) throwDice(Math.atan2(up, right), Math.min(1.3, .75 + speed * .3));
    });
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || target.disabled) return;
      if (target.dataset.diceStep && setCount(game, game.count + Number(target.dataset.diceStep))) { drawReady(); sound('tap'); }
      else if (target.dataset.diceSlot) { const slot = Number(target.dataset.diceSlot); options.onPick?.(slot, choices(pokemon, options.caught()), game.players[slot] || null); }
      else if ('diceStart' in target.dataset) start();
      else if ('diceNext' in target.dataset) passTurn();
      else if ('diceRoll' in target.dataset) throwDice(Math.PI / 2 + (Math.random() - .5) * 1.4, 1);
    });
    const observer = global.ResizeObserver ? new global.ResizeObserver(layout) : null;
    observer?.observe(root);
    root.dataset.phase = 'ready'; drawReady();
    return { back, pick, rename, player: slot => game.players[slot] || null, destroy() { destroyed = true; global.cancelAnimationFrame(frame); observer?.disconnect(); } };
  }
  global.DiceRoll = Object.freeze({ MAX_DICE, MAX_PLAYERS, NAME_MAX, ALWAYS, colorOf, newGame, fairFace, setCount, setPlayer, setName, removePlayer, roll, choices, arrange, mount });
})(window);
