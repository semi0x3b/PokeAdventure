/* 가구 가게, 보관함, 마당 격자. 가격과 자리 판정은 서버와 같은 GameRules를 쓴다. */
(function (root) {
  'use strict';
  const R = root.GameRules;
  const F = R.FURNITURE;
  const PAGE_SIZE = 6;
  const stateOf = storage => storage.state;
  const board = theme => '/' + (root.YardScene.boardSheet(theme) || 'img/yard/board-forest.png');
  const image = (id, label = '') => {
    const item = F[id];
    const source = item.sheet ? 'props-' + item.sheet : 'furniture-' + id;
    const sheet = item.sheet ? ` style="--frame:${item.frame};--asset:url('/img/yard/${source}.png')"` : ` style="--asset:url('/img/yard/${source}.png')"`;
    return `<span class="furniture-art${item.sheet ? ' from-sheet' : ''}"${sheet}${label ? ` role="img" aria-label="${label}"` : ' aria-hidden="true"'}></span>`;
  };
  const stars = count => `<span class="furniture-stars"><img src="img/art/icons/star.png" alt="">${count}별</span>`;
  const dimensions = item => item.height === 1 ? item.width + '칸' : `${item.width}×${item.height}칸`;
  const panelButton = (action, label, disabled = false) =>
    `<button class="button secondary" type="button" data-furniture="${action}"${disabled ? ' disabled' : ''}>${label}</button>`;
  function placed(state, theme) {
    return Object.entries(state.furniture?.moves || {}).filter(([, move]) => move[1] === theme);
  }
  function anchors(state, theme, actionable) {
    return placed(state, theme).map(([id, move]) => {
      const item = F[id], cell = move[2];
      const css = `--x:${cell % 5 + 1};--y:${Math.floor(cell / 5) + 1};--w:${item.width};--h:${item.height}`;
      return actionable
        ? `<button type="button" class="furniture-anchor" data-placed="${id}" style="${css}" aria-label="${item.name} 선택">${image(id)}</button>`
        : `<span class="furniture-anchor" style="${css}">${image(id)}</span>`;
    }).join('');
  }
  // 마당 화면에서 가구 칸(5열 × 5줄)이 놓이는 자리. 넓힌 단계와 상관없이 같아 놓은 가구가 움직이지 않는다.
  function yardCells(layout) {
    const { left, right, top, bottom, reach } = layout.plot || layout.walk;
    const room = Math.min((right - left) * .64 / 5, (bottom - top) * .67 / 5);
    // 구름 섬(reach)에서는 가구가 놓이는 셋째~다섯째 열이 섬 가운데에 온다. 다른 마을처럼 두면 다섯째 열이 하늘에 걸린다.
    const cell = Math.max(1, Math.floor(reach ? Math.min(room, reach / 1.8) : room));
    const before = reach ? 7 : 4;
    return { cell, left: Math.round((left + right - cell * before) / 2), top: Math.round(top + (bottom - top - cell * 5) * .44) };
  }
  // 가구를 마을 바닥에 바로 놓고 그림의 화면 상자를 돌려준다(css .furniture-anchor 의 그림 크기와 같다). 칸과 넓힌 자리는 「꾸미기」에서만 보인다.
  function placeInYard(layout, state, theme, layer) {
    const { cell, left, top } = yardCells(layout);
    const here = placed(state, theme);
    layer.innerHTML = here.length ? `<div class="furniture-on-ground" style="--plot-x:${left}px;--plot-y:${top}px;--cell:${cell}px;--cols:5;--rows:5">${anchors(state, theme, false)}</div>` : '';
    return here.map(([id, move]) => {
      const item = F[id];
      const size = Math.min(item.width * .9, 1) * cell;
      const x = left + (move[2] % 5 + item.width / 2) * cell - size / 2;
      const y = top + (Math.floor(move[2] / 5) + item.height / 2) * cell - size / 2;
      return { left: x, right: x + size, top: y, bottom: y + size };
    });
  }

  function mount(container, { storage, theme, leave, start = 'decorate', notify, sound }) {
    const host = container.ownerDocument;
    const screen = host.createElement('section');
    screen.className = 'furniture-screen';
    container.replaceChildren(screen);
    let view = start, page = 0, selected = '', moving = false, pending = false, message = '', destroyed = false;
    let rendered = '';
    const sync = root.DeviceSync;
    const refresh = () => render();
    const labels = { decorate: '마당 꾸미기', inventory: '보관함', shop: '가구 가게', expand: '마당 넓히기' };

    function show(next) {
      view = next;
      message = '';
      page = 0;
      render();
      screen.querySelector('h1')?.focus({ preventScroll: true });
    }
    function back() {
      if (view === 'product') { view = 'shop'; render(); return; }
      if (view !== 'decorate') { selected = ''; moving = false; show('decorate'); return; }
      if (moving || selected) { selected = ''; moving = false; message = ''; render(); return; }
      leave();
    }
    function pages(cards, renderCard) {
      const count = Math.ceil(cards.length / PAGE_SIZE);
      page = Math.max(0, Math.min(page, count - 1));
      const tiles = cards.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(renderCard).join('');
      return `<div class="furniture-catalog">${tiles}</div>${count > 1 ? `<nav class="furniture-pages" aria-label="가구 목록 쪽">
        ${panelButton('previous', '앞 쪽', page === 0)}
        <span>${page + 1} / ${count}</span>
        ${panelButton('next', '다음 쪽', page + 1 >= count)}
      </nav>` : ''}`;
    }
    function card(id, description, action) {
      return `<button type="button" class="furniture-card" data-furniture="${action}" data-item="${id}">
        ${image(id)}<span class="furniture-card-name">${F[id].name}</span><span class="furniture-card-description">${description}</span>
      </button>`;
    }
    function grid(state, size, preview = false) {
      const cells = R.furnitureCells(size);
      const oldSize = R.yardSize(state, theme);
      const occupied = new Set(placed(state, theme).filter(([id]) => !moving || id !== selected)
        .flatMap(([id, move]) => R.footprint(F[id], move[2])));
      const fits = moving && cells.filter(cell => R.furnitureFits(state, selected, theme, cell));
      const spots = [];
      for (let y = 0; y < size.rows; y++) {
        for (let x = 0; x < size.columns; x++) {
          const cell = y * 5 + x;
          const live = cells.includes(cell);
          const added = preview && (y >= oldSize.rows || x >= oldSize.columns);
          const css = `style="--x:${x + 1};--y:${y + 1}"`;
          const classes = ['furniture-cell', live ? 'can-place' : 'path', occupied.has(cell) ? (moving ? 'conflict' : 'taken') : '',
            added ? 'is-added' : '', fits && fits.includes(cell) ? 'is-valid' : ''].filter(Boolean).join(' ');
          const label = `${y + 1}줄 ${x + 1}번째 칸`;
          spots.push(moving && !preview && live ? `<button class="${classes}" type="button" ${css} data-cell="${cell}" aria-label="${label}${fits.includes(cell) ? ', 놓을 수 있어요' : ', 놓을 수 없어요'}" aria-disabled="${!fits.includes(cell)}"></button>`
            : `<span class="${classes}" ${css} aria-hidden="true"></span>`);
        }
      }
      return `<div class="furniture-grid-wrap"><div class="furniture-grid" style="--cols:${size.columns};--rows:${size.rows};--board:url('${board(theme)}')"
        aria-label="마당 ${size.rows}줄 ${size.columns}칸">${spots.join('')}${anchors(state, theme, !preview && !moving)}</div></div>`;
    }
    function orderButton(label, available) {
      return `<button class="button" type="button" data-furniture="buy"${pending || !available ? ' disabled' : ''}>${pending ? '확인 중' : label}</button>`;
    }
    function render() {
      if (destroyed) return;
      const state = stateOf(storage);
      const balance = R.stars(state).balance;
      const owned = state.furniture?.owned || {};
      const size = R.yardSize(state, theme);
      const offer = R.expansionOffer(state, theme);
      const item = F[selected];
      const canBuy = sync.shopAvailable();
      let title = labels[view];
      let contents;
      if (view === 'decorate') {
        const free = R.furnitureCells(size).length - placed(state, theme).reduce((sum, [id]) => sum + F[id].width * F[id].height, 0);
        const tools = selected ? `<strong>${item.name}</strong>${moving ? '<p>빛나는 칸을 골라요</p>' :
          `${panelButton('move', '옮기기')}${panelButton('remove', '치우기')}`}`
          : `${panelButton('inventory', '보관함')}${panelButton('shop', '가구 가게')}${offer ? panelButton('expand', '마당 넓히기') : ''}`;
        contents = `<div class="furniture-workspace">${grid(state, size)}
          <div class="furniture-tools"><p class="furniture-yard-info">${size.capacity}마리 · 빈 가구 칸 ${free}</p>${tools}</div></div>`;
      } else if (view === 'inventory') {
        const items = Object.keys(owned).sort((a, b) => F[a].generation - F[b].generation);
        contents = items.length ? pages(items, id => {
          const position = state.furniture?.moves?.[id]?.[1];
          return card(id, position ? root.YardScene.themeName(position) : '보관 중', 'pick');
        }) : '<p class="furniture-empty">보관함이 비어 있어요</p>';
      } else if (view === 'shop') {
        const items = Object.keys(F).filter(id => F[id].generation <= R.yardGeneration(state));
        contents = pages(items, id => card(id, owned[id] ? '가지고 있어요' : stars(F[id].cost), 'details'));
      } else if (view === 'product') {
        title = item.name;
        const bought = Boolean(owned[selected]);
        const enough = balance >= item.cost;
        const label = bought ? '가지고 있어요' : !canBuy ? '연결되면 살 수 있어요' : enough ? `사고 나면 ${balance - item.cost}별` : `${item.cost - balance}별 더 필요해요`;
        contents = `<div class="furniture-detail">${image(selected)}<div class="furniture-price">
          <p>${stars(item.cost)} · ${dimensions(item)}</p><p>${label}</p>${bought ? '' : orderButton('사기', enough && canBuy)}</div></div>`;
      } else if (view === 'expand') {
        const next = offer || size;
        const enough = offer && balance >= offer.cost;
        const label = !offer ? '마당이 넓어졌어요!' : !canBuy ? '연결되면 넓힐 수 있어요' : enough
          ? `넓히고 나면 ${balance - offer.cost}별` : `${offer.cost - balance}별 더 필요해요`;
        contents = `<div class="furniture-workspace">${grid(state, next, Boolean(offer))}
          <div class="furniture-tools furniture-price"><p>${size.capacity}${offer ? ' → ' + next.capacity : ''}마리</p>
          ${offer ? `<p>${stars(offer.cost)}</p>` : ''}<p>${label}</p>
          ${offer ? orderButton('넓히기', enough && canBuy) : ''}</div></div>`;
      }
      const balanceBadge = ['shop', 'expand', 'product'].includes(view) ? stars(balance) : '';
      const html = `<header class="furniture-heading"><h1 tabindex="-1">${title}</h1>${balanceBadge}</header>
        <div class="furniture-content" data-view="${view}">${contents}</div>
        <p class="furniture-message" role="status"${message ? '' : ' hidden'}>${message}</p>`;
      if (html === rendered) return;
      screen.innerHTML = rendered = html;
    }

    function place(cell) {
      const state = stateOf(storage);
      if (!R.furnitureFits(state, selected, theme, cell)) {
        message = '여기에는 놓을 수 없어요';
      } else if (storage.placeFurniture(selected, theme, cell)) {
        message = `${F[selected].name}을 놓았어요!`;
        moving = false;
        selected = '';
        sound('correct');
      } else { message = '가구를 저장하지 못했어요'; }
      render();
    }
    async function buy() {
      if (pending) return;
      const purchaseView = view;
      const id = selected;
      const step = R.yardStage(stateOf(storage), theme) + 1;
      pending = true;
      render();
      let result;
      try {
        result = purchaseView === 'expand' ? await sync.purchase('expansion', theme, step) : await sync.purchase('furniture', id);
      } catch { result = 'save'; }
      pending = false;
      if (destroyed) return;
      if (result === 'bought') {
        sound('gift');
        if (view !== purchaseView) {
          notify(purchaseView === 'expand' ? '마당이 넓어졌어요!' : '가구를 보관함에 넣었어요!');
          render();
          return;
        }
        if (purchaseView === 'expand') show('decorate');
        message = purchaseView === 'expand' ? '마당이 넓어졌어요!' : '가구를 보관함에 넣었어요!';
      } else if (result === 'offline') message = '인터넷에 연결되면 다시 해 봐요';
      else if (result === 'save') message = '저장 공간을 확인해 주세요';
      else if (result === 'locked') message = '마당 기록이 바뀌었어요';
      else if (result === 'short') message = '별을 조금 더 모아 와요';
      else message = '이미 가지고 있어요';
      render();
    }
    function click(event) {
      const element = event.target.closest('button');
      if (!element || element.disabled) return;
      const { furniture, item, placed: position, cell } = element.dataset;
      if (cell !== undefined) { place(Number(cell)); return; }
      if (position) { selected = position; moving = false; message = ''; render(); return; }
      if (['shop', 'inventory', 'expand'].includes(furniture)) { show(furniture); return; }
      if (furniture === 'buy') { void buy(); return; }
      if (furniture === 'details') {
        selected = item; view = 'product'; message = ''; render();
        screen.querySelector('h1')?.focus({ preventScroll: true });
        return;
      }
      if (furniture === 'pick') { selected = item; moving = true; show('decorate'); return; }
      if (furniture === 'move') { moving = true; message = ''; }
      if (furniture === 'remove') {
        const removed = storage.placeFurniture(selected, null, null);
        message = removed ? '보관함에 넣었어요' : '가구를 저장하지 못했어요';
        if (removed) selected = '';
      }
      if (furniture === 'next') page++;
      if (furniture === 'previous') page--;
      render();
    }
    screen.addEventListener('click', click);
    root.addEventListener('savechange', refresh);
    root.addEventListener('syncchange', refresh);
    root.addEventListener('online', refresh);
    root.addEventListener('offline', refresh);
    render();
    return {
      back,
      destroy() {
        destroyed = true;
        screen.removeEventListener('click', click);
        for (const event of ['savechange', 'syncchange', 'online', 'offline']) root.removeEventListener(event, refresh);
      }
    };
  }
  root.FurnitureScene = { mount, placeInYard, yardCells };
})(window);
