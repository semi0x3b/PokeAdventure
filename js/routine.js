// 오늘 할 일(1.20.0, lat.md/routine-2026-12-26.md): 아침·저녁 할 일을 요일마다 골라 두고, 하나씩 하트를 채운다.
// 그 시간대의 할 일을 모두 하면 포켓몬 스티커를 하나 붙인다. 고른 할 일·체크·스티커는 수첩마다 이 기기에만 둔다(서버로 보내지 않는다).
(function (global) {
  'use strict';
  const SLOTS = Object.freeze({ morning: '아침', evening: '저녁' });
  const DAYS = Object.freeze(['월', '화', '수', '목', '금', '토', '일']);
  const EVENING = 15; // 오후 3시부터 저녁(한국 시간)
  const KEEP = 730, CUSTOM_MAX = 8, NAME_MAX = 10;
  // 고를 수 있는 할 일. 화면에도 이 차례로 나온다. 그림은 img/routine/<id>.webp(480×400, 배경 투명) 자리에 들어간다.
  const TASKS = Object.freeze({
    morning: [['wake', '일어나기'], ['blanket', '이불 개기'], ['toilet', '화장실 가기'], ['face', '세수하기'], ['breakfast', '아침 먹기'], ['brush', '양치하기'], ['clothes', '옷 입기'], ['hair', '머리 빗기'], ['bag', '가방 챙기기'], ['hug', '포옹하기'], ['shoes', '신발 신기'], ['bye', '인사하기']],
    evening: [['hands', '손 씻기'], ['homework', '숙제하기'], ['dinner', '저녁 먹기'], ['toys', '장난감 정리'], ['bath', '목욕하기'], ['pajama', '잠옷 입기'], ['brush', '양치하기'], ['bag', '가방 챙기기'], ['book', '책 읽기'], ['hug', '포옹하기'], ['sleep', '잠자기']]
  });
  // 그림 파일을 넣으면 그 id 를 여기에 적는다. 파일과 어긋나면 .test/routine.test.mjs 가 잡는다.
  const ART_READY = Object.freeze([]);
  const DEFAULTS = { morning: ['wake', 'toilet', 'face', 'breakfast', 'brush', 'clothes', 'shoes'], evening: ['hands', 'dinner', 'bath', 'pajama', 'brush', 'book', 'sleep'] };

  // ---- 기록 ----
  const key = owner => `pokemon-adventure:routine:${owner}`;
  function moment(now = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(part => [part.type, part.value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    return { date, slot: Number(parts.hour) >= EVENING ? 'evening' : 'morning', day: (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 };
  }
  const cleanName = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  // 망가진 기록은 그 부분만 처음 값으로 돌린다.
  function normalize(saved) {
    const raw = saved && typeof saved === 'object' ? saved : {}, seen = new Set();
    const custom = (Array.isArray(raw.custom) ? raw.custom : []).filter(item => item && SLOTS[item.slot] && /^c\d{1,6}$/.test(item.id) && cleanName(item.name) && !seen.has(item.id) && seen.add(item.id)).map(item => ({ id: item.id, slot: item.slot, name: cleanName(item.name) }));
    const record = { plan: {}, custom, checked: { date: '', morning: [], evening: [] }, stickers: [] };
    for (const slot of Object.keys(SLOTS)) {
      const known = tasks({ custom }, slot).map(task => task.id), pick = list => known.filter(id => list.includes(id));
      record.plan[slot] = DAYS.map((_, day) => pick(Array.isArray(raw.plan?.[slot]?.[day]) ? raw.plan[slot][day] : DEFAULTS[slot]));
      if (Array.isArray(raw.checked?.[slot])) record.checked[slot] = pick(raw.checked[slot]);
    }
    if (typeof raw.checked?.date === 'string') record.checked.date = raw.checked.date;
    if (Array.isArray(raw.stickers)) record.stickers = raw.stickers.filter(item => item && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && SLOTS[item.slot] && Number.isInteger(item.id)).slice(-KEEP);
    return record;
  }
  function tasks(record, slot) {
    return [...TASKS[slot].map(([id, name]) => ({ id, name })), ...record.custom.filter(item => item.slot === slot).map(({ id, name }) => ({ id, name, custom: true }))];
  }
  function load(owner) {
    try { return normalize(JSON.parse(global.localStorage?.getItem(key(owner)) || '{}')); } catch { return normalize({}); }
  }
  function save(owner, record) { try { global.localStorage?.setItem(key(owner), JSON.stringify(record)); return true; } catch { return false; } }
  function forget(owner) { try { global.localStorage?.removeItem(key(owner)); } catch { /* 저장소가 막혀 있으면 지울 것도 없다 */ } }
  const planned = (record, slot, day) => tasks(record, slot).filter(task => record.plan[slot][day].includes(task.id));
  const checked = (record, slot, date) => record.checked.date === date ? record.checked[slot] : [];
  function mark(record, slot, id, on, at) {
    if (!record.plan[slot][at.day].includes(id)) return false;
    if (record.checked.date !== at.date) record.checked = { date: at.date, morning: [], evening: [] };
    record.checked[slot] = record.checked[slot].filter(item => item !== id);
    if (on) record.checked[slot].push(id);
    return true;
  }
  // 그날 그 시간대의 할 일을 다 했으면 스티커를 한 번만 붙인다. 붙인 스티커는 체크를 풀어도 남는다.
  function settle(record, slot, at, pick) {
    const list = planned(record, slot, at.day), done = checked(record, slot, at.date);
    if (!list.length || list.some(task => !done.includes(task.id))) return null;
    if (record.stickers.some(item => item.date === at.date && item.slot === slot)) return null;
    const sticker = { date: at.date, slot, id: pick() };
    record.stickers = [...record.stickers, sticker].slice(-KEEP);
    return sticker;
  }
  function setPlan(record, slot, day, id, on) {
    const ids = record.plan[slot][day];
    record.plan[slot][day] = tasks(record, slot).map(task => task.id).filter(item => item === id ? on : ids.includes(item));
  }
  function copyToAll(record, slot, day) { record.plan[slot] = DAYS.map(() => [...record.plan[slot][day]]); }
  function addCustom(record, slot, value, day) {
    const name = cleanName(value);
    if (!name || record.custom.length >= CUSTOM_MAX || tasks(record, slot).some(task => task.name === name)) return null;
    const id = 'c' + (Math.max(0, ...record.custom.map(item => Number(item.id.slice(1)))) + 1);
    record.custom.push({ id, slot, name });
    setPlan(record, slot, day, id, true);
    return id;
  }
  function removeCustom(record, id) {
    record.custom = record.custom.filter(item => item.id !== id);
    for (const slot of Object.keys(SLOTS)) {
      record.plan[slot] = record.plan[slot].map(ids => ids.filter(item => item !== id));
      record.checked[slot] = record.checked[slot].filter(item => item !== id);
    }
  }
  // 오늘이 든 월요일~일요일.
  function week(date) {
    const day = new Date(date + 'T00:00:00Z'), monday = day.getTime() - (day.getUTCDay() + 6) % 7 * 86400000;
    return DAYS.map((_, index) => new Date(monday + index * 86400000).toISOString().slice(0, 10));
  }
  // 스티커가 될 포켓몬: 1세대에서 전설과 최근 스무 장을 뺀다. 도감에는 넣지 않는다.
  function friend(pokemon, stickers, random = Math.random) {
    const recent = new Set(stickers.slice(-20).map(item => item.id));
    const pool = pokemon.filter(p => p.gen === 1 && p.tier !== 'legend' && !recent.has(p.id));
    return pool[Math.floor(random() * pool.length)].id;
  }
  // 카드가 스크롤 없이 가장 크게 들어가는 칸 수와 높이(px). own 은 「지우기」가 붙는 직접 쓴 할 일의 수다.
  // 칸이 낮으면 「지우기」를 아래가 아니라 옆에 붙이고(split) 두 칸을 쓴다. 누르는 곳은 테두리를 빼고도 44px 이상, 그림은 24px 이상이다.
  const TOUCH = 44, CARD = Object.freeze({ gap: 8, least: TOUCH + 6, slim: 64, wide: 200, high: 215, big: 104, line: 84, heart: 150, picture: 24, spare: 112 });
  function fitCards(count, own, width, height, hearts, long = own > 0) {
    const { gap, least, slim } = CARD, total = count + own;
    let best = null;
    for (const split of own ? [false, true] : [false]) for (let columns = split ? 2 : 1; columns <= Math.max(2, total); columns++) {
      const pairs = Math.floor(columns / 2), beside = count % columns ? Math.floor((columns - count % columns) / 2) : 0;
      const rows = split ? Math.ceil(count / columns) + Math.ceil(Math.max(0, own - beside) / pairs) : Math.ceil(total / columns);
      const cellWidth = Math.min(CARD.wide, (width - gap * (columns - 1)) / columns), cellHeight = Math.min(CARD.high, Math.floor((height - gap * (rows - 1)) / rows));
      if (cellWidth < slim || cellHeight < least || own && !split && cellHeight < TOUCH * 2 + 32) continue;
      // 글씨 자리: 넓은 칸 18px 한 줄, 84px 부터 15px 한 줄, 더 좁으면 15px 두 줄(직접 쓴 이름은 길어서 세 줄).
      const text = cellWidth >= CARD.big ? 26 : cellWidth >= CARD.line ? 22 : long ? 58 : 40, heart = hearts && cellHeight >= CARD.heart ? 42 : 0;
      const picture = Math.min(cellWidth - 14, cellHeight - text - heart - 14 - (own && !split ? TOUCH + 4 : 0));
      if (picture >= CARD.picture && (!best || picture > best.picture)) best = { columns, height: cellHeight, split, picture, narrow: cellWidth < CARD.big, low: cellHeight < CARD.heart, scroll: false };
    }
    // 직접 쓴 할 일이 아주 많거나 화면 키보드가 올라와 다 못 들어가면 카드만 그 자리에서 스크롤된다.
    return best || { columns: Math.max(2, Math.floor((width + gap) / (CARD.line + gap))), height: CARD.spare, split: false, picture: CARD.picture, narrow: true, low: true, scroll: true };
  }
  // 양치하기를 마쳤을 때(js/brush.js): 지금 시간대에 양치가 있으면 하트를 채운다. 구한 친구가 스티커가 된다.
  function brushed(owner, savedId, at = moment()) {
    const record = load(owner);
    if (!mark(record, at.slot, 'brush', true, at)) return { listed: false, sticker: null, slot: at.slot };
    const sticker = settle(record, at.slot, at, () => savedId);
    save(owner, record);
    return { listed: true, sticker, slot: at.slot };
  }

  // ---- 화면 ----
  function mount(container, options) {
    const { owner, pokemon, image, thumb = image, escape = String, sound = () => {}, read = () => {} } = options;
    let record = load(owner), at = moment(), slot = at.slot, editing = false, day = at.day;
    container.innerHTML = '<section class="routine-page"><div class="routine-screen"></div><div class="routine-next" hidden></div></section>';
    const root = container.querySelector('.routine-screen'), waiting = container.querySelector('.routine-next');
    const name = id => pokemon.find(p => p.id === id)?.name || '';
    const picture = task => `<span class="routine-art" data-art="${task.custom ? 'custom' : task.id}">${ART_READY.includes(task.id) ? `<img src="img/routine/${task.id}.webp" alt="">` : global.RoutineArt?.picture(task.id) || ''}</span>`;
    const heart = '<svg class="routine-heart" viewBox="0 0 32 30" aria-hidden="true"><path d="M16 27C-6 13 5-2 16 7C27-2 38 13 16 27Z"/></svg>';
    const tabs = () => `<div class="toggle-group routine-tabs" role="tablist" aria-label="시간대">${Object.entries(SLOTS).map(([value, label]) => `<button type="button" role="tab" data-routine-slot="${value}" aria-selected="${value === slot}" class="${value === slot ? 'active' : ''}">${label}</button>`).join('')}</div>`;
    function board() {
      const cell = (date, row) => {
        const item = record.stickers.find(entry => entry.date === date && entry.slot === row);
        return `<td class="${date === at.date && row === slot ? 'is-now' : ''}">${item ? `<img src="${thumb(item.id)}" alt="${escape(name(item.id))}">` : ''}</td>`;
      };
      const dates = week(at.date);
      return `<table class="routine-board" aria-label="이번 주 스티커"><tr><th></th>${DAYS.map(label => `<th scope="col">${label}</th>`).join('')}</tr>${Object.entries(SLOTS).map(([row, label]) => `<tr><th scope="row">${label}</th>${dates.map(date => cell(date, row)).join('')}</tr>`).join('')}</table>`;
    }
    // 다음에 붙일 스티커를 미리 정하고 그림을 받아 둔다. 다 했을 때 이 <img> 를 그대로 창에 넣어 빈칸이 없다.
    let coming = null;
    function prepareSticker() {
      if (coming !== null || Object.keys(SLOTS).every(row => record.stickers.some(item => item.date === at.date && item.slot === row))) return;
      coming = friend(pokemon, record.stickers);
      waiting.innerHTML = `<img src="${image(coming)}" alt=""><img src="${thumb(coming)}" alt="">`;
    }
    // 아직 못 받았으면 올 때까지 물음표를 보인다.
    function putPicture(place, picture) {
      if (!place || !picture) return;
      const show = () => { if (picture.naturalWidth) place.classList.add('is-ready'); };
      picture.addEventListener('load', show);
      place.append(picture); show();
    }
    function drawToday() {
      const list = planned(record, slot, at.day), done = checked(record, slot, at.date);
      const cards = list.map((task, index) => {
        const on = done.includes(task.id);
        return `<div class="routine-card${on ? ' is-done' : ''}"><button type="button" data-routine-check="${task.id}" aria-pressed="${on}"><b>${index + 1}</b>${picture(task)}<span>${escape(task.name)}</span>${heart}</button></div>`;
      }).join('');
      root.innerHTML = `<header>${tabs()}<h1>${DAYS[at.day]}요일 ${SLOTS[slot]} 할 일</h1></header>
        ${list.length ? `<div class="routine-cards">${cards}</div>` : `<p class="routine-empty">${SLOTS[slot]} 할 일이 없어요.</p>`}
        <aside>${board()}<button type="button" class="button secondary small" data-routine-edit>할 일 고르기</button></aside>`;
    }
    function drawEdit() {
      const chosen = record.plan[slot][day];
      root.innerHTML = `<header>${tabs()}<h1>할 일 고르기</h1></header>
        <div class="toggle-group routine-days" role="group" aria-label="요일">${DAYS.map((label, index) => `<button type="button" data-routine-day="${index}" aria-label="${label}요일" aria-pressed="${index === day}" class="${index === day ? 'active' : ''}">${label}</button>`).join('')}</div>
        <div class="routine-cards routine-choices">${tasks(record, slot).map(task => {
          const on = chosen.includes(task.id);
          return `<div class="routine-card${on ? ' is-chosen' : ''}"><button type="button" data-routine-pick="${task.id}" aria-pressed="${on}">${picture(task)}<span>${escape(task.name)}</span></button>${task.custom ? `<button type="button" class="routine-remove" data-routine-remove="${task.id}" aria-label="${escape(task.name)} 지우기">지우기</button>` : ''}</div>`;
        }).join('')}</div>
        <aside><form class="routine-add"><input name="task" maxlength="${NAME_MAX}" autocomplete="off" enterkeyhint="done" aria-label="새 할 일" placeholder="새 할 일 쓰기"><button class="button secondary small">더하기</button></form>
        <button type="button" class="button secondary small" data-routine-copy>모든 요일에 똑같이</button></aside>`;
    }
    // 카드 말고 다른 줄이 쓰고 남은 높이에 카드를 맞춘다. 가로 폰의 탭 줄은 위쪽 막대 줄에 있어(css) 빼고 센다.
    function layout() {
      const cards = root.querySelector('.routine-cards');
      if (!cards || !root.clientWidth) return;
      const style = global.getComputedStyle(root), gap = parseFloat(style.rowGap);
      const rows = [...root.children].filter(child => child !== cards && global.getComputedStyle(child).position !== 'absolute');
      const free = root.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - rows.reduce((sum, child) => sum + child.offsetHeight + gap, 0);
      const written = cards.querySelectorAll('[data-art=custom]').length, own = editing ? written : 0;
      const fit = fitCards(cards.children.length - own, own, cards.clientWidth, free, !editing, written > 0);
      cards.style.setProperty('--cols', fit.columns); cards.style.setProperty('--row', fit.height + 'px');
      cards.classList.toggle('is-narrow', fit.narrow); cards.classList.toggle('is-low', fit.low); cards.classList.toggle('is-split', fit.split);
      cards.classList.toggle('is-tight', fit.picture < 48); cards.style.maxHeight = fit.scroll ? Math.max(free, fit.height) + 'px' : '';
    }
    // 다시 그려도 보던 자리와 누른 버튼을 지킨다.
    function draw(focus) {
      const top = root.scrollTop;
      if (editing) drawEdit(); else drawToday();
      root.classList.toggle('is-editing', editing);
      root.parentElement.dataset.slot = slot;
      layout(); prepareSticker();
      root.scrollTop = top;
      if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
    }
    const store = () => { if (!save(owner, record)) options.notify?.('저장 공간이 없어 할 일을 남기지 못했어요.'); };
    function finish() {
      const sticker = settle(record, slot, at, () => coming ?? friend(pokemon, record.stickers));
      const picture = sticker && waiting.querySelector('img');
      if (sticker) coming = null;
      store(); draw(`[data-routine-slot="${slot}"]`);
      if (!sticker) return false;
      sound('caught');
      const title = `${SLOTS[slot]} 할 일 끝!`, note = `${name(sticker.id)} 스티커를 붙였어!`;
      options.showModal?.(`<h2 id="modal-title">${title}</h2>`, `<div class="routine-prize"><div class="routine-prize-art"><b aria-hidden="true">?</b></div><p>${escape(note)}</p></div>`, 'modal--pop');
      putPicture(document.querySelector('.routine-prize-art'), picture);
      read(`${title} ${note}`);
      return true;
    }
    // 화면을 켜 둔 채 날이나 시간대가 바뀌면 그때의 할 일로 맞춘다. 고르는 중에는 탭을 옮기지 않는다.
    function refresh() {
      const now = moment(), moved = now.date !== at.date || now.slot !== at.slot;
      at = now;
      if (moved && !editing) { slot = at.slot; draw(); }
      return moved;
    }
    root.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      const data = target.dataset;
      if (data.routineSlot) { slot = data.routineSlot; sound('tap'); root.scrollTop = 0; draw(`[data-routine-slot="${slot}"]`); }
      else if (data.routineCheck) {
        if (refresh()) return;
        const id = data.routineCheck, on = !checked(record, slot, at.date).includes(id);
        if (!mark(record, slot, id, on, at)) return;
        if (on && finish()) return;
        store(); sound(on ? 'correct' : 'tap'); draw(`[data-routine-check="${id}"]`);
      }
      else if ('routineEdit' in data) { editing = true; day = at.day; sound('tap'); root.scrollTop = 0; draw(`[data-routine-slot="${slot}"]`); options.onPhase?.(); }
      else if (data.routineDay) { day = Number(data.routineDay); sound('tap'); draw(`[data-routine-day="${day}"]`); }
      else if (data.routinePick) { const id = data.routinePick; setPlan(record, slot, day, id, !record.plan[slot][day].includes(id)); store(); sound('tap'); draw(`[data-routine-pick="${id}"]`); }
      else if (data.routineRemove) { removeCustom(record, data.routineRemove); store(); sound('tap'); draw(); }
      else if ('routineCopy' in data) { copyToAll(record, slot, day); store(); sound('correct'); options.notify?.(`모든 요일 ${SLOTS[slot]} 할 일을 똑같이 맞췄어요.`); }
    });
    root.addEventListener('submit', event => {
      event.preventDefault();
      const input = root.querySelector('.routine-add input');
      if (!cleanName(input.value)) return;
      if (record.custom.length >= CUSTOM_MAX) { options.notify?.(`새 할 일은 ${CUSTOM_MAX}개까지 만들 수 있어요.`); return; }
      const id = addCustom(record, slot, input.value, day);
      if (!id) { options.notify?.('벌써 있는 할 일이에요.'); return; }
      store(); sound('correct'); draw();
      root.querySelector(`[data-routine-pick="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    });
    // 고르기에서 「이전」을 누르면 할 일로 돌아온다.
    function back() {
      if (!editing) return false;
      editing = false; at = moment(); root.scrollTop = 0;
      finish(); options.onPhase?.();
      return true;
    }
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', visible);
    const observer = global.ResizeObserver ? new global.ResizeObserver(layout) : null;
    observer?.observe(root);
    document.fonts?.ready.then(layout);
    draw();
    return { back, snapshot: () => ({ slot, day, editing }), destroy() { observer?.disconnect(); document.removeEventListener('visibilitychange', visible); } };
  }
  global.Routine = Object.freeze({ SLOTS, DAYS, TASKS, ART_READY, CUSTOM_MAX, NAME_MAX, moment, normalize, load, save, forget, tasks, planned, checked, mark, settle, setPlan, copyToAll, addCustom, removeCustom, week, friend, fitCards, brushed, mount });
})(window);
