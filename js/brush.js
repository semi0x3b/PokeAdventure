// 포켓몬과 양치하기(1.20.0, lat.md/dice-and-brush-2026-12-26.md): 앞 카메라를 거울처럼 보여 주고, 입 그림이 가리키는 곳을 차례로 닦는 동안
// 고른 포켓몬이 거품으로 세균을 하나씩 없앤다. 다 없애면 거품에 갇힌 친구를 구하고 아침·저녁 스티커를 하나 붙인다.
// 세균은 시간에 맞춰 사라질 뿐이다. 카메라로 양치를 알아보거나 재지 않는다.
// 카메라 화면은 이 화면의 <video> 에만 보인다. 사진·영상으로 담거나 저장하거나 보내지 않고, 소리(마이크)는 요청하지 않는다.
// 양치가 끝나거나 화면을 떠나거나 앱을 내리면 카메라를 바로 끈다. 카메라가 없거나 허락하지 않아도 양치는 그대로 할 수 있다.
(function (global) {
  'use strict';
  const FRIENDS = Object.freeze([25, 7, 4, 1, 133]); // 피카츄·꼬부기·파이리·이상해씨·이브이
  const MINUTES = Object.freeze([1, 2, 3]);
  const DEFAULT_MINUTES = 2, TICK_MS = 100, SHOT_MS = 750, DONE_MS = 7000, SWEEP_MS = 1500;
  // 닦는 차례. 세균 수가 그대로 시간 몫이다(이 닦는 곳 셋씩, 혀는 둘 → 2분이면 한 곳에 18초, 혀 12초).
  const ZONES = Object.freeze([
    { jaw: 'up', side: 'out', name: '윗니 바깥쪽', germs: 3 }, { jaw: 'down', side: 'out', name: '아랫니 바깥쪽', germs: 3 },
    { jaw: 'up', side: 'in', name: '윗니 안쪽', germs: 3 }, { jaw: 'down', side: 'in', name: '아랫니 안쪽', germs: 3 },
    { jaw: 'up', side: 'chew', name: '윗니 씹는 면', germs: 3 }, { jaw: 'down', side: 'chew', name: '아랫니 씹는 면', germs: 3 },
    { jaw: 'tongue', side: 'tongue', name: '혀', germs: 2 }
  ]);
  const GERMS = ZONES.reduce((sum, zone) => sum + zone.germs, 0);
  const CHEERS = Object.freeze(['힘내! 잘하고 있어!', '세균이 도망간다!', '우아, 멋지다!', '친구가 보인다! 힘내!', '거품 발사!']);
  const HALF = '벌써 반이나 했어!', LAST = '마지막이야! 혀도 살살 쓱싹!';
  const zoneLine = index => index === ZONES.length - 1 ? LAST : `${ZONES[index].name}을 쓱싹쓱싹!`;
  const zoneStart = index => ZONES.slice(0, index).reduce((sum, zone) => sum + zone.germs, 0);
  function zoneOf(popped) {
    let index = 0;
    while (index < ZONES.length - 1 && popped >= zoneStart(index + 1)) index++;
    return index;
  }

  const newRun = minutes => ({ total: minutes * 60000, left: minutes * 60000, popped: 0, zone: 0, cheer: 0, half: false });
  // 지난 시간(ms)만큼 나아간다. 이번에 없앤 세균 수, 새 곳으로 넘어갔는지, 할 말, 끝났는지를 돌려준다.
  function step(run, elapsed) {
    run.left = Math.max(0, run.left - Math.max(0, elapsed));
    const popped = run.left ? Math.min(GERMS - 1, Math.floor((run.total - run.left) * GERMS / run.total + 1e-9)) : GERMS;
    const gone = popped - run.popped;
    run.popped = popped;
    if (!run.left) return { gone, moved: false, line: null, finished: true };
    const zone = zoneOf(popped), moved = zone !== run.zone;
    run.zone = zone;
    let line = null;
    if (moved) line = zoneLine(zone);
    else if (gone && popped >= GERMS / 2 && !run.half) { run.half = true; line = HALF; }
    else if (gone) line = CHEERS[run.cheer++ % CHEERS.length];
    return { gone, moved, line, finished: false };
  }

  // ---- 스티커: 하루에 아침 하나·저녁 하나(한국 시간, 오후 3시부터 저녁). 수첩마다 이 기기에만 둔다. ----
  const EVENING = 15, KEEP = 730;
  const stickerKey = owner => `pokemon-adventure:brush-stickers:${owner}`;
  function moment(now = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(part => [part.type, part.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, slot: Number(parts.hour) >= EVENING ? 'evening' : 'morning' };
  }
  const validSticker = item => item && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && ['morning', 'evening'].includes(item.slot) && Number.isInteger(item.id);
  function stickers(owner) {
    try { const saved = JSON.parse(global.localStorage?.getItem(stickerKey(owner)) || '[]'); return Array.isArray(saved) ? saved.filter(validSticker) : []; } catch { return []; }
  }
  // 같은 때에 두 번 닦으면 먼저 붙인 스티커를 그대로 둔다.
  function addSticker(owner, id, at = moment()) {
    const list = stickers(owner);
    if (list.some(item => item.date === at.date && item.slot === at.slot)) return { added: false, list };
    const next = [...list, { ...at, id }].slice(-KEEP);
    try { global.localStorage?.setItem(stickerKey(owner), JSON.stringify(next)); } catch { return { added: false, list }; }
    return { added: true, list: next };
  }
  function forget(owner) { try { global.localStorage?.removeItem(stickerKey(owner)); } catch { /* 저장소가 막혀 있으면 지울 것도 없다 */ } }
  // 오늘이 든 월요일~일요일.
  function week(date) {
    const day = new Date(date + 'T00:00:00Z'), monday = day.getTime() - (day.getUTCDay() + 6) % 7 * 86400000;
    return Array.from({ length: 7 }, (_, index) => new Date(monday + index * 86400000).toISOString().slice(0, 10));
  }
  // 구할 친구: 1세대 가운데 전설과 같이 닦는 다섯 친구를 빼고, 최근에 구한 스무 마리는 피한다. 도감에는 넣지 않는다.
  function rescue(pokemon, list, random = Math.random) {
    const recent = new Set(list.slice(-20).map(item => item.id));
    const pool = pokemon.filter(p => p.gen === 1 && p.tier !== 'legend' && !FRIENDS.includes(p.id) && !recent.has(p.id));
    return pool[Math.floor(random() * pool.length)].id;
  }

  // ---- 그림 ----
  const INK = 'var(--c-ink)';
  // 벌린 입을 앞에서 본 그림. 이마다 입술 쪽이 바깥쪽, 입안 쪽이 안쪽이다.
  const arc = (jaw, radius) => jaw === 'up' ? `M${100 - radius} 96 A${radius} ${radius * .94} 0 0 1 ${100 + radius} 96` : `M${100 - radius} 108 A${radius} ${radius * .94} 0 0 0 ${100 + radius} 108`;
  const zonePath = zone => zone.jaw === 'tongue' ? 'M76 138 Q100 118 124 138' : arc(zone.jaw, { out: 74, chew: 63, in: 52 }[zone.side]);
  function teeth(jaw) {
    return Array.from({ length: 8 }, (_, index) => {
      const angle = Math.PI * (index + .5) / 8, x = 100 - Math.cos(angle) * 63, y = jaw === 'up' ? 96 - Math.sin(angle) * 59 : 108 + Math.sin(angle) * 59;
      const turn = (jaw === 'up' ? 1 : -1) * (angle * 180 / Math.PI - 90);
      return `<rect x="${(x - 11).toFixed(1)}" y="${(y - 14).toFixed(1)}" width="22" height="28" rx="7" transform="rotate(${turn.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    }).join('');
  }
  const mouthPicture = () => `<svg viewBox="0 0 200 204" aria-hidden="true"><rect x="5" y="5" width="190" height="194" rx="88" fill="#ff9aa8" stroke="${INK}" stroke-width="6"/><rect x="17" y="17" width="166" height="170" rx="78" fill="#8c2f45"/>
    <path d="M66 146 Q64 112 100 112 Q136 112 134 146 Q118 158 100 158 Q82 158 66 146Z" fill="#ff8093"/><g fill="#fff" stroke="${INK}" stroke-width="3">${teeth('up')}${teeth('down')}</g>
    ${ZONES.map((zone, index) => `<path class="brush-zone" data-zone="${index}" d="${zonePath(zone)}"/>`).join('')}<image class="brush-tool" href="img/art/icons/brush.png" width="54" height="54"/></svg>`;
  const germPicture = color => `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M40 8l7 10 12-4 1 12 12 3-5 11 9 9-11 6 1 12-12 0-5 11-10-7-10 7-5-11-12 0 1-12-11-6 9-9-5-11 12-3 1-12 12 4Z" fill="${color}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="30" cy="37" r="7" fill="#fff"/><circle cx="50" cy="37" r="7" fill="#fff"/><circle cx="31" cy="39" r="3.5" fill="${INK}"/><circle cx="49" cy="39" r="3.5" fill="${INK}"/><path d="M30 28l8 4M50 28l-8 4M31 53q9-8 18 0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/></svg>`;
  const GERM_COLORS = ['#b197fc', '#8bd450', '#ffa94d'];
  // 거울 위 자리(%). 얼굴이 오는 가운데는 비운다.
  const PLACES = { up: [[2, 30], [50, 0], [98, 30]], down: [[2, 70], [50, 100], [98, 70]], tongue: [[8, 60], [92, 60]] };
  const FOAM = Array.from({ length: GERMS }, (_, index) => [15 + index % 5 * 17.5, 14 + Math.floor(index / 5) * 24]);

  let active = null;
  function mount(container, options) {
    const { owner, pokemon, image, thumb = image, sound = () => {}, read = () => {}, cry = () => {}, escape = String, reduced = () => false } = options;
    let friend = FRIENDS[0], minutes = DEFAULT_MINUTES, phase = 'ready', wantCamera = true;
    let run = null, saved = null, stream = null, asking = 0, timer = null, lastAt = 0, shotAt = 0, sweep = 0, doneUntil = 0, wakeLock = null, destroyed = false;
    const name = id => pokemon.find(p => p.id === id)?.name || '';
    container.innerHTML = `<section class="brush-screen" data-phase="ready">
      <video class="brush-mirror" muted autoplay playsinline aria-label="거울" hidden></video>
      <div class="brush-ready">
        <h2>누구랑 양치할까?</h2>
        <div class="brush-friends" role="group" aria-label="같이 양치할 친구">${FRIENDS.map(id => `<button type="button" data-brush-friend="${id}"><img src="${image(id)}" alt=""><span>${escape(name(id))}</span></button>`).join('')}</div>
        <div class="brush-options"><div class="toggle-group" role="group" aria-label="양치 시간">${MINUTES.map(value => `<button type="button" data-brush-minutes="${value}">${value}분</button>`).join('')}</div><button type="button" class="button secondary small" data-brush-stickers>내 스티커</button></div>
        <div class="brush-start"><button type="button" class="button" data-brush-start="camera">양치 시작!</button><button type="button" class="button secondary small" data-brush-start="plain">카메라 없이 시작</button></div>
        <p class="brush-note">카메라 화면은 거울로만 쓰고 저장하거나 보내지 않아요.</p>
      </div>
      <div class="brush-play">
        <div class="brush-time" role="progressbar" aria-label="남은 양치 시간" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <div class="brush-captive" aria-label="거품에 갇힌 친구"><img alt="">${FOAM.map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join('')}</div>
        <div class="brush-germs" aria-hidden="true"></div>
        <div class="brush-guide"><strong></strong>${mouthPicture()}</div>
        <p class="brush-line" role="status"></p>
        <img class="brush-buddy" alt="">
        <div class="brush-shots" aria-hidden="true"></div>
      </div>
      <div class="brush-done"></div>
    </section>`;
    const root = container.querySelector('.brush-screen'), find = selector => root.querySelector(selector);
    const video = find('video'), bar = find('.brush-time'), line = find('.brush-line'), buddy = find('.brush-buddy'), germs = find('.brush-germs'), shots = find('.brush-shots'), tool = find('.brush-tool');
    const captive = find('.brush-captive'), done = find('.brush-done');

    function draw() {
      root.dataset.phase = phase;
      for (const [key, value] of [['brushFriend', friend], ['brushMinutes', minutes]]) for (const button of root.querySelectorAll(key === 'brushFriend' ? '[data-brush-friend]' : '[data-brush-minutes]')) {
        const chosen = Number(button.dataset[key]) === value;
        button.classList.toggle('active', chosen); button.setAttribute('aria-pressed', String(chosen));
      }
    }
    function drawTime() {
      const ratio = run ? run.left / run.total : 1;
      bar.style.setProperty('--brush-left', ratio);
      bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    }
    function drawZone() {
      const zone = ZONES[run.zone];
      find('.brush-guide strong').textContent = zone.name;
      for (const path of root.querySelectorAll('.brush-zone')) {
        const index = Number(path.dataset.zone);
        path.classList.toggle('is-now', index === run.zone); path.classList.toggle('is-clean', index < run.zone);
      }
      germs.innerHTML = PLACES[zone.jaw].map(([x, y], index) => `<span class="brush-germ" style="--x:${x / 100};--y:${y / 100}">${germPicture(GERM_COLORS[(run.zone + index) % 3])}</span>`).join('');
      drawGerms();
    }
    function drawGerms() {
      const gone = run.popped - zoneStart(run.zone);
      [...germs.children].forEach((germ, index) => { germ.classList.toggle('is-gone', index < gone); germ.classList.toggle('is-target', index === gone); });
      [...captive.querySelectorAll('i')].forEach((foam, index) => foam.classList.toggle('is-gone', (index * 7) % GERMS < run.popped));
    }
    // 칫솔이 지금 닦을 곳을 따라 왔다 갔다 한다. 솔 끝이 그 줄 위에 온다.
    function moveBrush(now) {
      const path = root.querySelector('.brush-zone.is-now');
      if (!path) return;
      const turn = reduced() ? .5 : now % (SWEEP_MS * 2) / SWEEP_MS, ratio = turn > 1 ? 2 - turn : turn;
      const point = path.getPointAtLength(path.getTotalLength() * ratio);
      tool.setAttribute('x', (point.x - 32).toFixed(1)); tool.setAttribute('y', (point.y - 13.5).toFixed(1));
    }
    function shoot() {
      const target = germs.querySelector('.is-target');
      if (!target || reduced() || !shots.animate) return;
      const from = buddy.getBoundingClientRect(), to = target.getBoundingClientRect(), x = to.left + to.width / 2, y = to.top + to.height / 2, startX = from.left + from.width * .35, startY = from.top + from.height * .3;
      for (let index = 0; index < 3; index++) {
        const bubble = document.createElement('i');
        shots.append(bubble);
        const flight = bubble.animate([{ transform: `translate(${startX}px, ${startY}px) scale(.5)` }, { transform: `translate(${(startX + x) / 2}px, ${Math.min(startY, y) - 30}px) scale(1)` }, { transform: `translate(${x + (index - 1) * 14}px, ${y}px) scale(1.3)`, opacity: .4 }], { duration: 420, delay: index * 90, easing: 'ease-in', fill: 'both' });
        flight.onfinish = flight.oncancel = () => bubble.remove();
      }
    }
    function cheer(text) {
      line.textContent = text;
      buddy.classList.remove('is-cheering'); void buddy.offsetWidth; buddy.classList.add('is-cheering');
      read(text);
    }
    function stopCamera() {
      asking++;
      for (const track of stream?.getTracks() || []) track.stop();
      stream = null;
      video.srcObject = null;
      video.hidden = true;
    }
    // 허락 창이 떠 있는 사이 화면을 떠났으면 늦게 온 카메라도 바로 끈다.
    async function startCamera() {
      const request = ++asking;
      let opened = null;
      try { opened = await global.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); }
      catch { return request === asking ? 'refused' : 'stale'; }
      if (request !== asking || destroyed) { for (const track of opened.getTracks()) track.stop(); return 'stale'; }
      stream = opened;
      video.srcObject = opened;
      video.hidden = false;
      video.play?.()?.catch?.(() => {});
      return 'on';
    }
    // 양치하는 동안에는 화면을 만지지 않는다. 화면이 저절로 꺼지지 않게 부탁하고, 안 되는 기기에서는 그냥 둔다.
    async function keepAwake() {
      try { const lock = await global.navigator.wakeLock?.request('screen'); if (phase === 'running' && !destroyed) wakeLock = lock; else lock?.release(); } catch { /* 지원하지 않는 기기 */ }
    }
    function allowSleep() { wakeLock?.release?.()?.catch?.(() => {}); wakeLock = null; }
    function tick() {
      if (phase !== 'running') return;
      const now = global.performance.now(), result = step(run, now - lastAt);
      sweep += now - lastAt;
      lastAt = now;
      drawTime();
      if (result.finished) { finish(); return; }
      if (result.moved) drawZone(); else if (result.gone) drawGerms();
      if (result.gone) sound('hit');
      if (result.line) cheer(result.line);
      moveBrush(sweep);
      if (now - shotAt >= SHOT_MS) { shotAt = now; shoot(); }
    }
    function resume() {
      lastAt = global.performance.now();
      global.clearInterval(timer);
      timer = global.setInterval(tick, TICK_MS);
      tick();
      void keepAwake();
    }
    async function start(camera) {
      if (phase !== 'ready') return;
      wantCamera = camera;
      phase = 'opening';
      run = newRun(minutes);
      saved = rescue(pokemon, stickers(owner));
      buddy.src = image(friend);
      captive.querySelector('img').src = image(saved);
      line.textContent = camera ? '거울을 켜 줘!' : '';
      sound('tap');
      draw(); drawTime(); drawZone(); moveBrush(0);
      if (camera) {
        const result = await startCamera();
        if (result === 'stale' || destroyed) return;
        if (result === 'refused') { wantCamera = false; options.notify?.('카메라를 켤 수 없어 거울 없이 시작해요.'); }
      }
      if (document.hidden) { stopCamera(); phase = 'paused'; draw(); return; }
      phase = 'running'; draw(); cheer(zoneLine(0)); resume();
    }
    const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
    function board(list, fresh = false) {
      const today = moment(), dates = week(today.date);
      const cell = (date, slot) => {
        const item = list.find(entry => entry.date === date && entry.slot === slot), now = date === today.date && slot === today.slot;
        return `<td class="${now ? 'is-now' : ''}${now && fresh ? ' is-fresh' : ''}">${item ? `<img src="${thumb(item.id)}" alt="${escape(name(item.id))}">` : ''}</td>`;
      };
      return `<table class="brush-board" aria-label="이번 주 양치 스티커"><tr><th></th>${DAYS.map(day => `<th scope="col">${day}</th>`).join('')}</tr>${[['morning', '아침'], ['evening', '저녁']].map(([slot, label]) => `<tr><th scope="row">${label}</th>${dates.map(date => cell(date, slot)).join('')}</tr>`).join('')}</table>`;
    }
    function finish() {
      global.clearInterval(timer);
      phase = 'done';
      doneUntil = global.performance.now() + DONE_MS;
      stopCamera(); allowSleep();
      shots.replaceChildren();
      const { added, list } = addSticker(owner, saved);
      const today = moment(), had = !added && list.some(item => item.date === today.date && item.slot === today.slot), when = today.slot === 'morning' ? '아침' : '저녁';
      const note = added ? `${when} 스티커를 붙였어!` : had ? `${when} 스티커는 벌써 있어!` : '';
      done.innerHTML = `<div class="brush-saved"><img src="${image(saved)}" alt=""><h2>${escape(name(saved))} 구했다!</h2></div><div class="brush-result"><p>${note}</p>${board(list, added)}<small>마무리는 부모님이 한 번 더 닦아 주세요.</small><button type="button" class="button" data-brush-again>한 번 더!</button></div>`;
      draw();
      sound('caught');
      read(`${name(saved)} 구했다! 반짝반짝해! ${note}`);
    }
    // 앱을 내리면 카메라와 시간을 멈추고, 돌아오면 남은 시간부터 이어 간다.
    async function visibility() {
      if (document.hidden) {
        if (phase !== 'running') return;
        tick();
        if (phase !== 'running') return;
        global.clearInterval(timer); stopCamera(); allowSleep(); phase = 'paused'; draw();
      } else if (phase === 'paused') {
        phase = 'opening'; draw();
        if (wantCamera) { const result = await startCamera(); if (result === 'stale' || destroyed) return; if (result === 'refused') wantCamera = false; }
        if (document.hidden) { stopCamera(); phase = 'paused'; draw(); return; }
        phase = 'running'; draw(); resume();
      }
    }
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      if (target.dataset.brushFriend) { friend = Number(target.dataset.brushFriend); draw(); cry(friend); }
      else if (target.dataset.brushMinutes) { minutes = Number(target.dataset.brushMinutes); draw(); sound('tap'); }
      else if (target.dataset.brushStart) void start(target.dataset.brushStart === 'camera');
      else if ('brushStickers' in target.dataset) { const list = stickers(owner); options.showModal?.('<h2 id="modal-title">양치 스티커</h2>', `<div class="brush-album">${board(list)}<p>모두 ${list.length}장 모았어!</p></div>`, 'modal--pop'); }
      else if ('brushAgain' in target.dataset && phase === 'done') { phase = 'ready'; run = null; done.replaceChildren(); draw(); }
    });
    document.addEventListener('visibilitychange', visibility);
    draw(); drawTime();
    const session = {
      // 놀이 시간이 끝나도 하던 양치는 마치고, 구한 친구를 본 뒤 쉰다(game.js enforcePlayLimit).
      holdsRest: () => ['opening', 'running', 'paused'].includes(phase) || phase === 'done' && global.performance.now() < doneUntil,
      snapshot: () => ({ phase, friend, minutes, saved, left: run?.left ?? null, popped: run?.popped ?? null, zone: run?.zone ?? null, camera: Boolean(stream) }),
      destroy() {
        destroyed = true;
        if (active === session) active = null;
        global.clearInterval(timer); stopCamera(); allowSleep();
        document.removeEventListener('visibilitychange', visibility);
      }
    };
    active = session;
    return session;
  }
  global.BrushTime = Object.freeze({ FRIENDS, MINUTES, DEFAULT_MINUTES, ZONES, GERMS, CHEERS, HALF, LAST, zoneLine, newRun, step, moment, stickers, addSticker, forget, week, rescue, mount, busy: () => Boolean(active?.holdsRest()), current: () => active?.snapshot() || null });
})(window);
