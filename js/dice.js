// 주사위 굴리기(1.20.0, lat.md/dice-and-brush-2026-12-26.md): 주사위 1~8개, 색 여섯 가지, 포켓몬을 고른 여섯 명까지 차례대로 굴린다.
// 보상·기록은 없다. 고른 친구·개수·색은 앱을 켜 둔 동안만 기억하고 어디에도 저장하지 않는다.
(function (global) {
  'use strict';
  const MAX_DICE = 8, MAX_PLAYERS = 6, ROLL_MS = 800, FACE_MS = 90;
  // 아직 몇 마리 못 잡은 아이도 여섯 명이 놀 수 있게 늘 고를 수 있는 친구: 이상해씨·파이리·꼬부기·피카츄·푸린·이브이.
  const ALWAYS = Object.freeze([1, 4, 7, 25, 39, 133]);
  const COLORS = Object.freeze([['red', '빨강'], ['blue', '파랑'], ['green', '초록'], ['yellow', '노랑'], ['purple', '보라'], ['white', '하양']]);
  const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  const newGame = () => ({ players: [], turn: 0, count: 2, color: 'red', faces: [1, 6] });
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
  function setPlayer(game, slot, id) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS || slot > game.players.length) return false;
    if (game.players.some((player, index) => player.id === id && index !== slot)) return false;
    game.players[slot] = { id, score: game.players[slot]?.score ?? null };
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
  // 한 번 굴린다. 한 바퀴가 끝나고 첫 친구가 다시 굴리면 지난 바퀴의 수를 지운다.
  function roll(game, byte = secureByte) {
    game.faces = Array.from({ length: game.count }, () => fairFace(byte));
    const total = game.faces.reduce((sum, face) => sum + face, 0);
    const player = game.players[game.turn] || null;
    if (player) {
      if (game.turn === 0) for (const other of game.players) other.score = null;
      player.score = total;
      game.turn = (game.turn + 1) % game.players.length;
    }
    return { total, player: player?.id ?? null, next: game.players.length > 1 ? game.players[game.turn].id : null };
  }
  function choices(pokemon, caught, game, slot) {
    const used = game.players.filter((_, index) => index !== slot).map(player => player.id);
    return pokemon.filter(p => (ALWAYS.includes(p.id) || caught.includes(p.id)) && !used.includes(p.id));
  }
  // 칸 안에 n개를 가장 크게 놓는 줄 수와 크기.
  function fit(count, width, height, gap = 14, most = 150) {
    let best = { columns: 1, size: 0 };
    for (let columns = 1; columns <= count; columns++) {
      const rows = Math.ceil(count / columns);
      const size = Math.floor(Math.min(most, (width - gap * (columns + 1)) / columns, (height - gap * (rows + 1)) / rows));
      // 같은 크기면 옆으로 나란히 놓는다.
      if (size >= best.size) best = { columns, size };
    }
    return best;
  }
  function face(value) {
    const dots = PIPS[value].map(cell => `<circle cx="${26 + cell % 3 * 24}" cy="${26 + Math.floor(cell / 3) * 24}" r="${value === 1 ? 12 : 8.5}"/>`).join('');
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${dots}</svg>`;
  }

  // 앱을 켜 둔 동안 수첩마다 하나씩. 다른 수첩의 친구가 섞이지 않게 이름으로 나눈다.
  const games = new Map();
  function mount(container, options) {
    const { owner, pokemon, image, sound = () => {}, read = () => {}, escape = String, reduced = () => false } = options;
    if (!games.has(owner)) games.set(owner, newGame());
    const game = games.get(owner);
    const name = id => pokemon.find(p => p.id === id)?.name || '';
    let rolling = false, timer = null, faceTimer = null, destroyed = false, message = '';

    container.innerHTML = `<section class="dice-screen" aria-label="주사위 굴리기">
      <div class="dice-players" role="group" aria-label="같이 굴릴 친구"></div>
      <div class="dice-tray"><div class="dice-row"></div></div>
      <p class="dice-say" role="status"></p>
      <div class="dice-controls">
        <div class="dice-count" role="group" aria-label="주사위 개수"><button type="button" class="dice-step" data-dice-step="-1" aria-label="주사위 하나 빼기">−</button><output></output><button type="button" class="dice-step" data-dice-step="1" aria-label="주사위 하나 더하기">+</button></div>
        <div class="dice-colors" role="group" aria-label="주사위 색">${COLORS.map(([id, label]) => `<button type="button" class="dice-color" data-dice-color="${id}" aria-label="${label}"></button>`).join('')}</div>
        <button type="button" class="button dice-roll" data-dice-roll>굴리기!</button>
      </div></section>`;
    const root = container.querySelector('.dice-screen');
    const tray = root.querySelector('.dice-tray'), row = root.querySelector('.dice-row'), say = root.querySelector('.dice-say');

    const turnText = () => game.players.length ? `${name(game.players[game.turn].id)} 차례!` : '';
    function layout() {
      const { columns, size } = fit(game.count, tray.clientWidth, tray.clientHeight);
      row.style.setProperty('--dice-columns', columns);
      row.style.setProperty('--dice-size', Math.max(24, size) + 'px');
    }
    function drawFaces(values) {
      row.innerHTML = values.map(value => `<span class="die">${face(value)}</span>`).join('');
      row.setAttribute('role', 'img');
      row.setAttribute('aria-label', '주사위 ' + values.join(', '));
    }
    function draw() {
      root.dataset.color = game.color;
      root.classList.toggle('is-rolling', rolling);
      const slots = game.players.map((player, slot) => {
        const active = slot === game.turn;
        return `<button type="button" class="dice-player${active ? ' active' : ''}" data-dice-slot="${slot}"${active ? ' aria-current="true"' : ''} aria-label="${escape(name(player.id))}${player.score === null ? '' : ', ' + player.score}${active ? ', 지금 차례' : ''}, 바꾸기"><img src="${image(player.id)}" alt=""><strong>${player.score ?? ''}</strong></button>`;
      });
      if (game.players.length < MAX_PLAYERS) slots.push(`<button type="button" class="dice-player dice-player--add" data-dice-slot="${game.players.length}" aria-label="친구 더하기"><span aria-hidden="true">+</span>${game.players.length ? '' : '<em>누가 굴릴까?</em>'}</button>`);
      root.querySelector('.dice-players').innerHTML = slots.join('');
      root.querySelector('.dice-count output').textContent = game.count + '개';
      for (const step of root.querySelectorAll('[data-dice-step]')) step.disabled = rolling || !(game.count + Number(step.dataset.diceStep) >= 1 && game.count + Number(step.dataset.diceStep) <= MAX_DICE);
      for (const color of root.querySelectorAll('[data-dice-color]')) color.setAttribute('aria-pressed', String(color.dataset.diceColor === game.color));
      for (const locked of root.querySelectorAll('[data-dice-slot], [data-dice-color], [data-dice-roll]')) locked.disabled = rolling;
      say.textContent = message;
      layout();
    }
    function settle() {
      global.clearInterval(faceTimer);
      if (destroyed) return;
      const result = roll(game);
      rolling = false;
      message = (result.player === null ? `${result.total}!` : `${name(result.player)} ${result.total}!`) + (result.next === null ? '' : ` 다음은 ${name(result.next)}`);
      drawFaces(game.faces);
      draw();
      sound('correct');
      read(message);
    }
    function startRoll() {
      if (rolling) return;
      rolling = true;
      message = '';
      sound('tap');
      draw();
      if (reduced()) { timer = global.setTimeout(settle, 200); return; }
      // 구르는 동안 보이는 눈은 그림일 뿐이고, 나온 수는 멈출 때 새로 뽑는다.
      faceTimer = global.setInterval(() => drawFaces(game.faces.map(() => fairFace(secureByte))), FACE_MS);
      timer = global.setTimeout(settle, ROLL_MS);
    }
    function pick(slot, id) {
      if (destroyed || rolling) return;
      if (id === null ? removePlayer(game, slot) : setPlayer(game, slot, id)) { message = turnText(); draw(); if (id !== null) options.cry?.(id); }
    }
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || target.disabled) return;
      if (target.dataset.diceStep && setCount(game, game.count + Number(target.dataset.diceStep))) { message = turnText(); drawFaces(game.faces); draw(); sound('tap'); }
      else if (target.dataset.diceColor) { game.color = target.dataset.diceColor; draw(); sound('tap'); }
      else if (target.dataset.diceSlot) { const slot = Number(target.dataset.diceSlot); options.onPick?.(slot, choices(pokemon, options.caught(), game, slot), game.players[slot]?.id ?? null); }
      else if ('diceRoll' in target.dataset) startRoll();
    });
    const observer = global.ResizeObserver ? new global.ResizeObserver(layout) : null;
    observer?.observe(tray);
    message = turnText();
    drawFaces(game.faces);
    draw();
    return { pick, destroy() { destroyed = true; global.clearTimeout(timer); global.clearInterval(faceTimer); observer?.disconnect(); } };
  }
  global.DiceRoll = Object.freeze({ MAX_DICE, MAX_PLAYERS, ALWAYS, COLORS, newGame, fairFace, setCount, setPlayer, removePlayer, roll, choices, fit, face, mount });
})(window);
