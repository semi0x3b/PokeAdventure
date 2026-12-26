// 주사위 굴리기(1.20.0, lat.md/dice-and-brush-2026-12-26.md): 주사위 1~8개, 포켓몬을 고른 여섯 명까지 차례대로 굴린다.
// 보상·기록은 없다. 고른 친구·적은 이름·개수는 수첩마다 이 기기에만 둔다(서버로 보내지 않는다).
(function (global) {
  'use strict';
  const MAX_DICE = 8, MAX_PLAYERS = 6, NAME_MAX = 6, NOBODY = 25, ROLL_MS = 1150;
  // 아직 몇 마리 못 잡은 아이도 여섯 명이 놀 수 있게 늘 고를 수 있는 친구: 이상해씨·파이리·꼬부기·피카츄·푸린·이브이.
  const ALWAYS = Object.freeze([1, 4, 7, 25, 39, 133]);
  const COLORS = Object.freeze({ r: 'red', b: 'blue', g: 'green', y: 'yellow', p: 'purple', k: 'pink', n: 'brown', a: 'gray', l: 'black', w: 'white' });
  // 주사위는 굴리는 포켓몬의 색이고, 1은 그 포켓몬 얼굴이다. 고른 친구가 없으면 피카츄(NOBODY).
  const colorOf = id => COLORS[global.POKEMON_COLORS?.[id - 1]] || 'red';
  const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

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
  const key = owner => `pokemon-adventure:dice:${owner}`;
  // 못 만난 포켓몬이나 망가진 기록은 버린다.
  function restore(saved, allowed) {
    const game = newGame();
    for (const player of Array.isArray(saved?.players) ? saved.players : []) if (allowed.includes(player?.id) && setPlayer(game, game.players.length, player.id)) setName(game, game.players.length - 1, player.name);
    setCount(game, saved?.count);
    return game;
  }
  function load(owner, allowed) { try { return restore(JSON.parse(global.localStorage?.getItem(key(owner)) || '{}'), allowed); } catch { return newGame(); } }
  function save(owner, game) { try { global.localStorage?.setItem(key(owner), JSON.stringify({ players: game.players, count: game.count })); } catch { /* 저장이 막혀도 놀이는 계속한다 */ } }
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
  function face(value, picture = '') {
    if (value === 1 && picture) return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="die-one" cx="50" cy="50" r="42"/><image href="${picture}" x="14" y="14" width="72" height="72"/></svg>`;
    const dots = PIPS[value].map(cell => `<circle cx="${26 + cell % 3 * 24}" cy="${26 + Math.floor(cell / 3) * 24}" r="${value === 1 ? 12 : 8.5}"/>`).join('');
    return `<svg viewBox="0 0 100 100" aria-hidden="true">${dots}</svg>`;
  }

  // 둘레에 앉는 자리: 아래 가운데가 첫 친구, 시계 방향으로 같은 간격. 값은 자리 줄(네모)의 0~1 좌표.
  function seatPoint(ratio, width, height) {
    const around = 2 * (width + height);
    let way = ((ratio % 1) + 1) % 1 * around;
    const sides = [[width / 2, t => [width / 2 - t, height]], [height, t => [0, height - t]], [width, t => [t, 0]], [height, t => [width, t]], [width / 2, t => [width - t, height]]];
    for (const [length, point] of sides) { if (way <= length) return point(way); way -= length; }
    return [width / 2, height];
  }
  // 정육면체: 마주 보는 면의 합은 7. 나온 눈의 면이 앞으로 오는 각도.
  const SIDES = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 2: 'rotateX(90deg)', 5: 'rotateX(-90deg)' };
  const FRONT = { 1: [0, 0], 6: [0, -180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] };
  const turned = (value, x = 0, y = 0) => `rotateX(${FRONT[value][0] + x}deg) rotateY(${FRONT[value][1] + y}deg)`;

  // 앱을 켜 둔 동안 수첩마다 하나씩. 다른 수첩의 친구가 섞이지 않게 이름으로 나눈다.
  const games = new Map();
  function forget(owner) { games.delete(owner); try { global.localStorage?.removeItem(key(owner)); } catch { /* 저장소가 막혀 있으면 지울 것도 없다 */ } }
  // 두 단계: 준비(친구·이름·개수를 고르고 「시작!」) → 놀이(친구들이 둘러앉고, 주사위 판을 누르면 굴러간다).
  function mount(container, options) {
    const { owner, pokemon, image, sound = () => {}, read = () => {}, escape = String, reduced = () => false } = options;
    if (!games.has(owner)) games.set(owner, load(owner, choices(pokemon, options.caught()).map(p => p.id)));
    const game = games.get(owner);
    const species = id => pokemon.find(p => p.id === id)?.name || '';
    // 부르는 말: 적은 이름, 없으면 포켓몬 이름.
    const call = player => player.name || species(player.id);
    let playing = false, rolling = false, timer = null, destroyed = false, message = '';
    // 지금 차례로 보이는 자리와 주사위 색의 주인. 주사위가 멈춘 뒤에 다음 자리로 넘어가고, 색은 다음에 굴릴 때 바뀐다.
    let seat = 0, shown;

    container.innerHTML = `<section class="dice-screen" aria-label="주사위 굴리기">
      <div class="dice-ready">
        <h2>누가 굴릴까?</h2>
        <div class="dice-players" role="group" aria-label="같이 굴릴 친구"></div>
        <div class="dice-count" role="group" aria-label="주사위 개수"><span>주사위</span><button type="button" class="dice-step" data-dice-step="-1" aria-label="주사위 하나 빼기">−</button><output></output><button type="button" class="dice-step" data-dice-step="1" aria-label="주사위 하나 더하기">+</button></div>
        <button type="button" class="button" data-dice-start>시작!</button>
      </div>
      <p class="dice-say" role="status"></p>
      <div class="dice-table">
        <button type="button" class="dice-tray" data-dice-roll aria-label="주사위 굴리기"><span class="dice-row"></span></button>
        <div class="dice-seats"></div>
      </div></section>`;
    const root = container.querySelector('.dice-screen'), find = selector => root.querySelector(selector);
    const table = find('.dice-table'), tray = find('.dice-tray'), row = find('.dice-row'), say = find('.dice-say'), seats = find('.dice-seats');

    function drawReady() {
      const slots = game.players.map((player, slot) => `<button type="button" class="dice-player" data-dice-slot="${slot}" aria-label="${escape(call(player))}, 바꾸기"><b>${slot + 1}</b><img src="${image(player.id)}" alt=""><strong>${escape(call(player))}</strong></button>`);
      if (game.players.length < MAX_PLAYERS) slots.push(`<button type="button" class="dice-player dice-player--add" data-dice-slot="${game.players.length}" aria-label="친구 더하기"><span aria-hidden="true">+</span></button>`);
      find('.dice-players').innerHTML = slots.join('');
      find('.dice-count output').textContent = game.count + '개';
      for (const step of root.querySelectorAll('[data-dice-step]')) { const count = game.count + Number(step.dataset.diceStep); step.disabled = count < 1 || count > MAX_DICE; }
    }
    function layout() {
      if (!playing) return;
      const { columns, size } = fit(game.count, tray.clientWidth, tray.clientHeight);
      row.style.setProperty('--dice-columns', columns);
      row.style.setProperty('--dice-size', Math.max(24, size) + 'px');
      const box = seats.getBoundingClientRect();
      for (const place of seats.children) {
        const at = Number(place.dataset.at), [x, y] = seatPoint(at, box.width, box.height);
        place.style.left = x + 'px'; place.style.top = y + 'px';
        if (place.matches('.dice-way')) { const [nx, ny] = seatPoint(at + .01, box.width, box.height); place.style.rotate = Math.atan2(ny - y, nx - x) + 'rad'; }
      }
    }
    function drawSeats() {
      const total = game.players.length;
      seats.innerHTML = game.players.map((player, index) => `<div class="dice-seat${index === seat ? ' active' : ''}" data-at="${index / total}"><img src="${image(player.id)}" alt=""><strong>${escape(call(player))}</strong></div>`).join('') +
        (total > 1 ? game.players.map((_, index) => `<svg class="dice-way" data-at="${(index + .5) / total}" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l9 8-9 8"/></svg>`).join('') : '');
    }
    function drawDice() {
      const picture = escape(image(shown ?? NOBODY));
      root.dataset.color = colorOf(shown ?? NOBODY);
      row.innerHTML = game.faces.map(value => `<span class="die"><span class="cube" style="transform:translateZ(calc(var(--dice-size) / -2)) ${turned(value)}">${[1, 2, 3, 4, 5, 6].map(side => `<span class="die-side" style="transform:${SIDES[side]} translateZ(calc(var(--dice-size) / 2))">${face(side, picture)}</span>`).join('')}</span></span>`).join('');
      tray.setAttribute('aria-label', `주사위 굴리기, 지금 ${game.faces.join(', ')}`);
    }
    function draw() {
      root.dataset.phase = playing ? 'play' : 'ready';
      if (playing) { drawSeats(); drawDice(); layout(); } else drawReady();
      say.textContent = message;
    }
    function start() {
      playing = true; game.turn = seat = 0; shown = game.players[0]?.id;
      message = game.players.length ? `${call(game.players[0])} 차례! 주사위를 눌러!` : '주사위를 눌러!';
      sound('tap'); draw(); options.onPhase?.();
      read(message);
    }
    // 놀이에서 「이전」을 누르면 준비로 돌아온다.
    function back() {
      if (!playing) return false;
      stop(); playing = false; message = ''; draw(); options.onPhase?.();
      return true;
    }
    function stop() { global.clearTimeout(timer); rolling = false; root.classList.remove('is-rolling'); }
    function settle() {
      if (destroyed) return;
      stop();
      seat = game.turn;
      message = game.players.length > 1 ? `다음은 ${call(game.players[seat])}!` : game.players.length ? `${call(game.players[0])}, 또 굴려!` : '';
      drawSeats(); layout(); say.textContent = message;
      if (message) read(message);
    }
    function startRoll() {
      if (rolling || !playing) return;
      rolling = true;
      root.classList.add('is-rolling');
      shown = game.players[game.turn]?.id;
      roll(game);
      message = ''; say.textContent = '';
      drawDice();
      if (reduced() || !row.animate) { sound('tap'); timer = global.setTimeout(settle, 200); return; }
      sound('dice');
      timer = global.setTimeout(settle, throwDice());
    }
    // 차례인 친구 자리(혼자면 판 아래)에서 날아와 두 번 튀고 구르다 멈춘다. 마지막 각도가 나온 눈이다.
    function throwDice() {
      const from = (seats.querySelector('.dice-seat.active') || tray).getBoundingClientRect(), startX = from.left + from.width / 2, startY = seats.querySelector('.dice-seat.active') ? from.top + from.height / 2 : from.bottom;
      let longest = 0;
      [...row.children].forEach((die, index) => {
        const box = die.getBoundingClientRect(), x = startX - box.left - box.width / 2, y = startY - box.top - box.height / 2, hop = box.height * .7;
        const duration = ROLL_MS + Math.random() * 300, delay = index * 45, spin = () => (Math.random() < .5 ? -1 : 1) * 360 * (2 + Math.floor(Math.random() * 2));
        const spinX = spin(), spinY = spin(), drift = (Math.random() - .5) * box.width;
        die.animate([
          { transform: `translate(${x}px, ${y}px) scale(.35)`, easing: 'ease-out' },
          { transform: `translate(${x * .45 + drift}px, ${y * .45 - hop}px) scale(1.25)`, offset: .3, easing: 'ease-in' },
          { transform: `translate(${x * .2 + drift * .7}px, ${y * .2}px) scale(.95)`, offset: .52, easing: 'ease-out' },
          { transform: `translate(${x * .08 + drift * .3}px, ${y * .08 - hop * .4}px) scale(1.1)`, offset: .68, easing: 'ease-in' },
          { transform: 'translate(0, 0) scale(.97)', offset: .85, easing: 'ease-out' },
          { transform: 'none' }
        ], { duration, delay, fill: 'backwards' });
        const rest = `translateZ(calc(var(--dice-size) / -2)) `, value = game.faces[index];
        die.firstChild.animate([{ transform: rest + turned(value, spinX, spinY) }, { transform: rest + turned(value) }], { duration: duration * .95, delay, fill: 'backwards', easing: 'cubic-bezier(.2, .6, .35, 1)' });
        longest = Math.max(longest, duration + delay);
      });
      return longest + 120;
    }
    function pick(slot, id) {
      if (destroyed || playing) return;
      if (id === null ? removePlayer(game, slot) : setPlayer(game, slot, id)) { save(owner, game); draw(); if (id !== null) options.cry?.(id); }
    }
    function rename(slot, value) {
      if (destroyed || playing || !setName(game, slot, value)) return;
      save(owner, game); draw();
      if (game.players[slot].name) read(`${game.players[slot].name}!`);
    }
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || target.disabled) return;
      if (target.dataset.diceStep && setCount(game, game.count + Number(target.dataset.diceStep))) { save(owner, game); draw(); sound('tap'); }
      else if (target.dataset.diceSlot) { const slot = Number(target.dataset.diceSlot); options.onPick?.(slot, choices(pokemon, options.caught()), game.players[slot] || null); }
      else if ('diceStart' in target.dataset) start();
      else if ('diceRoll' in target.dataset) startRoll();
    });
    const observer = global.ResizeObserver ? new global.ResizeObserver(layout) : null;
    observer?.observe(table);
    draw();
    return { back, pick, rename, player: slot => game.players[slot] || null, destroy() { destroyed = true; global.clearTimeout(timer); observer?.disconnect(); } };
  }
  global.DiceRoll = Object.freeze({ MAX_DICE, MAX_PLAYERS, NAME_MAX, ALWAYS, colorOf, newGame, fairFace, setCount, setPlayer, setName, restore, forget, removePlayer, roll, choices, fit, face, seatPoint, mount });
})(window);
