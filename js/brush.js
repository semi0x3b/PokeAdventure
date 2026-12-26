// 포켓몬과 양치하기(1.20.0, lat.md/dice-and-brush-2026-12-26.md): 앞 카메라를 거울처럼 보여 주고, 시간 막대가 줄어드는 동안 고른 포켓몬이 응원한다.
// 카메라 화면은 이 화면의 <video> 에만 보인다. 사진·영상으로 담거나 저장하거나 보내지 않고, 소리(마이크)는 요청하지 않는다.
// 양치가 끝나거나 화면을 떠나거나 앱을 내리면 카메라를 바로 끈다. 카메라가 없거나 허락하지 않아도 양치는 그대로 할 수 있다.
(function (global) {
  'use strict';
  const FRIENDS = Object.freeze([25, 7, 4, 1, 133]); // 피카츄·꼬부기·파이리·이상해씨·이브이
  const MINUTES = Object.freeze([1, 2, 3]);
  const DEFAULT_MINUTES = 2, CHEER_EVERY_MS = 9000, LAST_MS = 15000, TICK_MS = 100, DONE_MS = 5000;
  const CHEERS = Object.freeze(['힘내! 쓱싹쓱싹!', '잘하고 있어!', '안쪽도 쓱싹쓱싹!', '우아, 멋지다!', '윗니도 쓱싹쓱싹!', '아랫니도 쓱싹쓱싹!', '힘내! 힘내!']);
  const HALF = '벌써 반이나 했어!', LAST = '조금만 더! 힘내!', DONE = '다 닦았다! 반짝반짝해!';

  const newRun = minutes => ({ total: minutes * 60000, left: minutes * 60000, nextCheer: 0, cheer: 0, half: false, last: false });
  // 지난 시간(ms)만큼 줄이고 이번에 할 말을 돌려준다(없으면 null). 반·마지막 말이 먼저다.
  function step(run, elapsed) {
    run.left = Math.max(0, run.left - Math.max(0, elapsed));
    if (!run.left) return DONE;
    const passed = run.total - run.left;
    let line = null;
    if (!run.last && run.left <= LAST_MS) { run.last = true; run.half = true; line = LAST; }
    else if (!run.half && run.left <= run.total / 2) { run.half = true; line = HALF; }
    else if (!run.last && passed >= run.nextCheer) line = CHEERS[run.cheer++ % CHEERS.length];
    if (line) run.nextCheer = passed + CHEER_EVERY_MS;
    return line;
  }

  let active = null;
  function mount(container, options) {
    const { pokemon, image, sound = () => {}, read = () => {}, cry = () => {}, escape = String } = options;
    let friend = FRIENDS[0], minutes = DEFAULT_MINUTES, phase = 'ready', wantCamera = true;
    let run = null, stream = null, asking = 0, timer = null, lastAt = 0, doneUntil = 0, wakeLock = null, destroyed = false;
    const name = id => pokemon.find(p => p.id === id)?.name || '';
    container.innerHTML = `<section class="brush-screen" data-phase="ready">
      <video class="brush-mirror" muted autoplay playsinline aria-label="거울" hidden></video>
      <div class="brush-ready">
        <h2>누구랑 양치할까?</h2>
        <div class="brush-friends" role="group" aria-label="같이 양치할 친구">${FRIENDS.map(id => `<button type="button" data-brush-friend="${id}"><img src="${image(id)}" alt=""><span>${escape(name(id))}</span></button>`).join('')}</div>
        <div class="toggle-group brush-minutes" role="group" aria-label="양치 시간">${MINUTES.map(value => `<button type="button" data-brush-minutes="${value}">${value}분</button>`).join('')}</div>
        <div class="brush-start"><button type="button" class="button" data-brush-start="camera">양치 시작!</button><button type="button" class="button secondary small" data-brush-start="plain">카메라 없이 시작</button></div>
        <p class="brush-note">카메라 화면은 거울로만 쓰고 저장하거나 보내지 않아요.</p>
      </div>
      <div class="brush-time" role="progressbar" aria-label="남은 양치 시간" aria-valuemin="0" aria-valuemax="100"><i></i></div>
      <div class="brush-cheer"><p role="status"></p><img alt=""></div>
      <button type="button" class="button brush-again" data-brush-again>한 번 더!</button>
    </section>`;
    const root = container.querySelector('.brush-screen'), video = root.querySelector('video');
    const bar = root.querySelector('.brush-time'), line = root.querySelector('.brush-cheer p'), buddy = root.querySelector('.brush-cheer img');

    function draw() {
      root.dataset.phase = phase;
      for (const button of root.querySelectorAll('[data-brush-friend]')) {
        const chosen = Number(button.dataset.brushFriend) === friend;
        button.classList.toggle('active', chosen); button.setAttribute('aria-pressed', String(chosen));
      }
      for (const button of root.querySelectorAll('[data-brush-minutes]')) {
        const chosen = Number(button.dataset.brushMinutes) === minutes;
        button.classList.toggle('active', chosen); button.setAttribute('aria-pressed', String(chosen));
      }
    }
    function drawTime() {
      const ratio = run ? run.left / run.total : 1;
      bar.style.setProperty('--brush-left', ratio);
      bar.classList.toggle('is-last', Boolean(run?.last));
      bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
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
      const now = global.performance.now();
      const text = step(run, now - lastAt);
      lastAt = now;
      drawTime();
      if (!run.left) finish(); else if (text) cheer(text);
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
      buddy.src = image(friend);
      line.textContent = camera ? '거울을 켜 줘!' : '';
      sound('tap');
      draw(); drawTime();
      if (camera) {
        const result = await startCamera();
        if (result === 'stale' || destroyed) return;
        if (result === 'refused') { wantCamera = false; options.notify?.('카메라를 켤 수 없어 거울 없이 시작해요.'); }
      }
      if (document.hidden) { stopCamera(); phase = 'paused'; draw(); return; }
      phase = 'running'; draw(); resume();
    }
    function finish() {
      global.clearInterval(timer);
      phase = 'done';
      doneUntil = global.performance.now() + DONE_MS;
      stopCamera(); allowSleep(); draw();
      sound('correct'); cheer(DONE);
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
      else if ('brushAgain' in target.dataset && phase === 'done') { phase = 'ready'; run = null; draw(); }
    });
    document.addEventListener('visibilitychange', visibility);
    draw(); drawTime();
    const session = {
      // 놀이 시간이 끝나도 하던 양치는 마치고, 마지막 말을 들은 뒤 쉰다(game.js enforcePlayLimit).
      holdsRest: () => ['opening', 'running', 'paused'].includes(phase) || phase === 'done' && global.performance.now() < doneUntil,
      snapshot: () => ({ phase, friend, minutes, left: run?.left ?? null, camera: Boolean(stream) }),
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
  global.BrushTime = Object.freeze({ FRIENDS, MINUTES, DEFAULT_MINUTES, CHEERS, HALF, LAST, DONE, newRun, step, mount, busy: () => Boolean(active?.holdsRest()), current: () => active?.snapshot() || null });
})(window);
