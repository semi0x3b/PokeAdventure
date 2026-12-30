(function () {
  'use strict';
  const R = GameRules;
  const S = GameStorage;
  let sessionLocked = !S.user;
  const main = document.querySelector('#main');
  const modalRoot = document.querySelector('#modal-root');
  const playLimitStatus = document.querySelector('#play-limit-status');
  const images = new Map();
  const keys = new Set();
  let screen = 'title';
  let region = 'forest';
  let field = null;
  let battle = null;
  let questions = [];
  let nameOptions = [];
  let busy = false;
  let finishingBattleAnswer = false;
  let captureResultPending = false;
  let giftResultUntil = 0;
  let playClock = null;
  let playPageHidden = false;
  let dexFilter = 'all';
  let dexGen = 1;
  // 도감 이름 찾기 칸에 친 말. 말이 있는 동안은 세대·「친구들만」 대신 잡은 친구 전체에서 이름으로 찾는다.
  let dexQuery = '';
  let dexRefreshLater = false;
  // 스티커 수첩 도감(2026-11-29): 오른쪽 쪽에 펼친 포켓몬, 오른쪽 쪽 내용(상세 pokemon·친구 party),
  // 폰 세로에서 보이는 쪽(list 왼쪽·right 오른쪽), 세대 탭마다 목록 스크롤 위치.
  let dexSelected = null;
  let dexPage = 'list';
  // 도감에서 출발한 목표는 잡거나 수첩을 닫을 때까지 이 페이지에서만 기억한다.
  let encounterTargetId = null;
  const dexScroll = {};
  let partyAtLastSave = '';
  let caughtAtLastSave = S.state.caught;
  let returnScreen = 'title';
  let toastTimer;
  let previousTime = 0;
  let wordbookSession = null;
  let yardSession = null;
  let jumpSession = null;
  let diceSession = null, brushSession = null, routineSession = null, moveSession = null, diceSlot = 0, diceList = []; // 주사위(js/dice.js)·양치하기(js/brush.js)·오늘 할 일(js/routine.js)·몸 놀이(js/move-play.js)
  let yardTheme = 'meadow';
  let yardMeals = null; // 지금 마당에서 더 줄 수 있는 먹이(js/yard.js mealsFor)
  let furnitureSession = null;
  let dailyPractice = null;
  let answerMotionId = 0;
  let lastCaughtId = null;
  let partySlot = 0;
  // 필드 가방 창을 연 채 친구를 고르는 중인지(고른 뒤 가방 창으로 돌아온다).
  // 같이 다닐 친구 안내 중 도감에서 반짝이는 파트너 칸(없으면 null). 칸에서 포켓몬을 고르거나 도감을 떠나면 끝난다.
  let partyGuideSlot = null;
  let newBadgeId = null;
  const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const fieldSpriteImages = new Map();
  const areas = { mixed: '골고루', math: '수학', korean: '한글', english: '영어', creative: '창의력' };
  function escape(value) {
    return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }
  // 과목 나이 한 줄 「수학 − 7세 +」(설정 과목별·시작 진단 결과 공통). attribute: 누르면 처리할 data 이름.
  function ageStepper(subject, age, attribute) {
    const firstAge = R.AGE_LEVELS[0].age, lastAge = R.AGE_LEVELS[R.AGE_LEVELS.length - 1].age;
    return `<div class="subject-age" role="group" aria-label="${areas[subject]} 나이">` +
      `<button ${attribute}="${subject}" data-step="-1" aria-label="${areas[subject]} 한 살 쉽게"${age <= firstAge ? ' disabled' : ''}>−</button>` +
      `<output aria-live="polite"><span class="subject-age-name">${areas[subject]}</span>${age}세</output>` +
      `<button ${attribute}="${subject}" data-step="1" aria-label="${areas[subject]} 한 살 어렵게"${age >= lastAge ? ' disabled' : ''}>+</button></div>`;
  }
  function button(label, action, secondary = false, small = false) {
    return `<button class="button${secondary ? ' secondary' : ''}${small ? ' small' : ''}" data-action="${action}">${label}</button>`;
  }
  // 이름 찾기 칸(2026-12-13 세미 님 「데리고다닐 포켓몬 선택이랑 도감에 이름 검색 넣어줘」): 도감과 같이 다닐 친구 고르기 창이 같은 칸·같은 규칙(R.nameMatches)을 쓴다.
  // 모양은 로그인 이름 칸과 같은 .form-field 입력 칸. 치는 동안 이 칸은 다시 그리지 않고 목록만 바꾼다(칸을 새로 만들면 키보드가 닫히고 한글 조합이 끊긴다).
  // 지우기 단추는 두지 않는다 — 고르기 창의 닫기(X)와 나란히 놓여 같은 모양 단추가 둘이 된다. 도감은 세대 탭을 누르면 찾기를 그만둔다.
  const NAME_SEARCH_EMPTY = '그런 친구는 아직 없어';
  function nameSearchField(value = '') {
    return `<label class="form-field name-search"><input type="text" data-name-search value="${escape(value)}" placeholder="이름 찾기" aria-label="이름으로 찾기" maxlength="10" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>`;
  }
  function partyIds() {
    const stored = Array.isArray(S.state.companions) ? S.state.companions : (S.state.companion ? [S.state.companion] : []);
    return [...new Set(stored)].filter(id => S.state.caught.includes(id)).slice(0, R.companionCapacity(S.state.caught));
  }
  function chooseParty(ids) {
    const companions = [...new Set(ids)].filter(id => S.state.caught.includes(id)).slice(0, R.companionCapacity(S.state.caught));
    S.update({ companions, companion: companions[0] || null }, true);
  }
  // 1번 칸이 배틀에 나가는 대표. 50마리를 잡으면 세 번째 필드 동행 칸이 열린다.
  const PARTY_ROLES = ['대표', '동행', '동행'];
  // 도감 맨 위 친구 줄(폰·아이패드 같음). 늘 세 칸으로 보여 주고 아직 안 열린 세 번째 칸은 자물쇠와 「50마리」(누르지 않는 칸).
  // 같이 다닐 친구 안내(partyGuideSlot)는 이 줄의 한 칸만 반짝인다.
  function partyPanel() {
    if (!S.state.caught.length) return '<section class="party-panel"><p class="party-hint">포켓몬을 잡아 보자!</p></section>';
    const ids = partyIds();
    const capacity = R.companionCapacity(S.state.caught);
    const locked = capacity < PARTY_ROLES.length
      ? '<div class="party-slot party-slot--locked"><span class="ui-icon icon-lock" aria-hidden="true"></span><strong>50마리 잡으면 열려</strong></div>'
      : '';
    const slots = PARTY_ROLES.slice(0, capacity).map((role, slot) => {
      const pokemon = POKEMON.find(p => p.id === ids[slot]);
      const body = pokemon
        ? `<img src="${pokemonImage(pokemon, true)}" alt=""><strong>${escape(pokemon.name)}</strong>`
        : '<img class="party-empty" src="img/art/balls/ball-red-small.png" alt=""><strong>비어 있어</strong>';
      const label = `${role} ${pokemon ? escape(pokemon.name) : '비어 있음'}`;
      return `<button class="party-slot${pokemon ? '' : ' empty'}${slot === partyGuideSlot ? ' is-guided' : ''}" data-party-slot="${slot}" aria-label="${label}"><span class="party-tag"><span class="ui-icon icon-partner" aria-hidden="true"></span>${role}</span>${body}</button>`;
    }).join('');
    return `<section class="party-panel" aria-label="모험 파트너"><div class="party-slots">${slots}${locked}</div></section>`;
  }
  // ☰ 창: 게임의 모든 기능으로 바로 간다. 지금 있는 화면 칸은 뺀다(2026-11-29 사용자 「현재 위치는 햄버거 메뉴에서 안보여줘도 돼」).
  // 왼쪽 위 「이전」이 가는 곳과 같은 칸도 뺀다(한 화면에 같은 곳으로 가는 버튼 둘을 두지 않는다, 2026-11-29 사용자 「중복되는 기능 … 검수해 항상」).
  // 칸의 화면 목록 첫째가 그 칸이 가는 곳이다.
  // 출석 도장은 처음 화면 카드로, 같이 다닐 친구(예전 필드 「가방」 창)는 도감 맨 위 친구 줄로 연다(2026-11-29 사용자 「도감에서 애들 고를 수 있으니 도감이면 될거같은데」).
  // 칸 수가 홀수면 마지막 칸이 한 줄을 다 쓴다(css).
  const MENU_ITEMS = [
    ['home', '처음 화면', 'home', '--c-blue', ['title']],
    ['regions', '지도', 'map', '--c-green', ['regions']],
    ['yard', '내 마당', 'yard', '--c-purple', ['yards', 'yard', 'furniture', 'jump']],
    ['dex', '도감', 'dex', '--c-primary', ['dex']],
    ['wordbook', '글자 쓰기', 'pencil', '--c-gold', ['wordbook']],
    ['practice', '오늘의 연습', 'play', '--c-gold', ['practice']],
    ['routine', '오늘 할 일', 'done', '--c-green', ['routine']],
    ['dice', '주사위', 'dice', '--c-primary', ['dice']],
    // 양치하기('brush')·몸 놀이('move')는 메뉴에서 빼 두었다(2026-12-28 사용자 「일단 빼놔 메뉴에서」). 화면 코드는 남아 있다.
    ['settings', '설정', 'settings', '--c-purple', []]
  ];
  function openDice() { void travelTo('dice', 'travel', '주사위를 굴리자!'); }
  function openRoutine() { void travelTo('routine', 'travel', '오늘 할 일을 해 보자!'); }
  function menuModal() {
    const locked = sessionLocked || !S.user;
    // 처음 화면: 카드로 이미 있는 곳은 뺀다. 수첩을 열기 전에는 설정도 없다.
    const onTitle = action => screen === 'title' && Boolean(main.querySelector(`.title-menu [data-action="${action === 'regions' ? 'start' : action}"]`));
    const tiles = MENU_ITEMS
      .filter(([action]) => !onTitle(action) && !(locked && ['regions', 'practice', 'settings'].includes(action)))
      .filter(([action]) => (action !== 'practice' || S.state.caught.length === POKEMON.length) &&
        !(action === 'regions' && screen === 'yard' && main.querySelector('.yard-empty:not([hidden]) [data-action="regions"]')))
      .filter(([, , , , screens]) => !screens.includes(screen) && !(screens.length && screens[0] === backDestination()))
      .map(([action, label, iconName, color]) => `<button class="menu-tile" type="button" data-action="${action}" style="--tile:color-mix(in srgb, var(${color}) 24%, white)"><span class="ui-icon icon-${iconName}" aria-hidden="true"></span><span>${label}</span></button>`)
      .join('');
    showModal('<h2 id="modal-title">어디로 갈까?</h2>', `<nav class="menu-grid" aria-label="메뉴">${tiles}</nav>`, 'modal--menu');
  }
  function partyPicker(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= R.companionCapacity(S.state.caught)) return;
    const caught = POKEMON.filter(p => S.state.caught.includes(p.id));
    if (!caught.length) return;
    partySlot = slot;
    const ids = partyIds();
    const current = ids[slot];
    const choices = caught.map(p => {
      const assigned = ids.indexOf(p.id);
      const tag = assigned >= 0 ? `<span class="party-tag">${PARTY_ROLES[assigned]}</span>` : '';
      return `<button class="party-choice${p.id === current ? ' active' : ''}" data-party-pick="${p.id}" aria-pressed="${p.id === current}">${tag}<img src="${pokemonImage(p, true)}" alt="" loading="lazy"><span>${escape(p.name)}</span></button>`;
    }).join('');
    // 이름 찾기 칸은 위에 붙어 있는 제목 줄에 둔다(목록을 내려도, 키보드가 올라와도 보인다). 창을 열 때 키보드가 저절로 뜨지 않게 처음 초점은 닫기 버튼(showModal).
    showModal(`<h2 id="modal-title">${PARTY_ROLES[slot]} 포켓몬</h2>${nameSearchField()}`, `<div class="party-picker">${choices}</div><p class="name-search-empty" role="status" hidden>${NAME_SEARCH_EMPTY}</p>${current ? `<div class="modal-actions">${button('비우기', 'party-clear', true)}</div>` : ''}`, 'modal--wide modal--pop');
    window.VoiceGuide?.say('partyPick');
  }
  // 고르기 창 이름 찾기: 칸은 그대로 두고 맞지 않는 친구만 감춘다(그림을 다시 받지 않는다).
  function filterPartyPicker(query) {
    const choices = Array.from(modalRoot.querySelectorAll('[data-party-pick], [data-jump-pick], [data-dice-pick]'));
    for (const choice of choices) choice.hidden = !R.nameMatches(POKEMON.find(p => p.id === Number(choice.dataset.partyPick ?? choice.dataset.jumpPick ?? choice.dataset.dicePick)).name, query);
    const empty = modalRoot.querySelector('.name-search-empty');
    if (empty) empty.hidden = choices.some(choice => !choice.hidden);
  }
  // 지정한 칸이 톡 튀며 울음소리를 낸다. 목록을 다시 그린 뒤 부른다.
  function popPartySlot(slot, id) {
    const element = main.querySelector(`[data-party-slot="${slot}"]`);
    if (element && !motionPreference?.matches) {
      element.classList.add('is-popped');
      element.addEventListener('animationend', () => element.classList.remove('is-popped'), { once: true });
    }
    cry(id);
  }
  function setPartner(slot, id) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= R.companionCapacity(S.state.caught) || !S.state.caught.includes(id)) return;
    const ids = partyIds();
    // 다른 칸에 있던 포켓몬을 고르면 맞바꾼다. 비어 있는 칸은 앞으로 당긴다.
    const other = ids.indexOf(id);
    if (other >= 0 && other !== slot) ids[other] = ids[slot];
    ids[slot] = id;
    chooseParty(ids.filter(Boolean));
  }
  function clearPartner(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= R.companionCapacity(S.state.caught)) return;
    const ids = partyIds();
    ids.splice(slot, 1);
    chooseParty(ids);
  }
  function pokemonImage(pokemon, small = false) { return window.PokemonAssets.image(pokemon.id, small ? 'thumb' : 'artwork'); }
  // 배틀과 필드의 앞·뒤 3D 그림은 실행할 때 PokeAPI 원본 자료원에서 받는다.
  function modelImagePath(id, back = false) { return window.PokemonAssets.image(id, back ? 'back' : 'front'); }
  function getImage(id) {
    if (!images.has(id)) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = pokemonImage({ id });
      images.set(id, image);
    }
    return images.get(id);
  }
  // 처음 화면(잠긴 화면 포함)은 아래쪽이 메뉴·출석 카드·부모용 버튼이라, 알림을 버튼이 없는 포켓몬 자리 아래쪽(메뉴 바로 위, 가로 화면은
  // 오른쪽 칸 아래)에 띄운다(1.14.0 — 「수첩을 지웠어요.」가 「홈 화면에 추가」·「이용 안내」를 덮던 것). 포켓몬 자리는 화면 크기·방향마다
  // 달라 처음 화면을 그릴 때와 알림을 띄울 때 재서 #toast 의 변수로 넘기고, 자리 규칙은 css/app.css 가 처음 화면에서만 쓴다.
  function placeTitleToast() {
    const box = main.querySelector?.('.title-party')?.getBoundingClientRect?.();
    const style = document.querySelector('#toast')?.style;
    if (!style?.setProperty) return;
    // 창이 떠 있으면 포켓몬 자리가 창에 가려 있으니 원래 자리(아래 가운데)를 쓴다.
    if (modalRoot.firstChild) {
      for (const name of ['--title-toast-x', '--title-toast-bottom', '--title-toast-width']) style.removeProperty(name);
      return;
    }
    if (!box?.width) return;
    style.setProperty('--title-toast-x', `${Math.round(box.left + box.width / 2)}px`);
    style.setProperty('--title-toast-bottom', `${Math.round(window.innerHeight - box.bottom)}px`);
    style.setProperty('--title-toast-width', `${Math.round(box.width)}px`);
  }
  // keep: 튜토리얼 첫 카드가 가입 알림을 거둘 때도 남길 알림(고르지 않은 한도를 적용했다는 안내).
  function toast(message, keep = false) {
    const element = document.querySelector('#toast');
    element.textContent = message;
    element.dataset.keep = String(keep);
    placeTitleToast();
    element.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('visible'), 3300);
  }
  // 소리 설정 하나(2026-11-15 사용자 「설정에서 소리 너무 옵셔널해 1개 설정으로 해줘」): 효과음·울음소리·배경 음악·징글·문제 읽기·음성 안내·
  // 기능 소개 말·글자 쓰기 읽기가 모두 settings.sound 하나만 본다(js/voice-guide.js·js/feature-tour.js 도 같은 값). 옛 계정에 남은
  // music·readAloud·voiceGuide 가 서로 달라도 보지 않는다. 바꿀 때는 넷을 같은 값으로 저장한다(soundSettings, 배포 전에 열린 탭도 같게 들린다).
  function soundOn() { return Boolean(S.user) && !sessionLocked && screen !== 'rest' && S.state.settings.sound !== false; }
  function soundSettings(on) { return { sound: on, music: on, readAloud: on, voiceGuide: on }; }
  let audioPreference = null;
  // 끄면(이 기기 설정 창·다른 기기 저장) 효과음·음악·울음소리와 하던 읽기·안내를 바로 멈춘다. 켜면 Sfx 가 지금 화면 곡을 다시 튼다(읽기는 다시 시작하지 않음).
  function syncAudio() {
    const on = soundOn();
    if (audioPreference === on) return;
    audioPreference = on;
    window.Sfx?.setOn(on);
    if (!on) { window.Narration?.cancel(); window.VoiceGuide?.cancel(); }
  }
  function sound(kind, ...details) {
    syncAudio();
    if (kind === 'throw' && window.Sfx?.capture) { if(!motionPreference?.matches)Sfx.capture();return; }
    const names = { encounter: 'battle' };
    window.Sfx?.play(names[kind] || kind, ...details);
  }
  // 징글(js/audio.js, Ninja Adventure): 'caught' 잡은 순간 Success3, 'gift' 선물 상자가 열릴 때 Secret1. 못 받았으면 합성 「잡았다」 효과음.
  function jingle(name) {
    syncAudio();
    if (window.Sfx?.jingle) Sfx.jingle(name); else window.Sfx?.play('caught');
  }
  function cry(id) { syncAudio(); window.Sfx?.cry(id); }
  // 화면 곡(js/audio.js trackFor): 필드는 지역 곡, 배틀은 Fight(금색 볼 Mystical), 잡았다·도망은 음악 없음, 나머지 화면은 처음 화면 곡.
  function musicForScreen() {
    if (!window.Sfx?.music) return;
    syncAudio();
    Sfx.music(Sfx.trackFor ? Sfx.trackFor({ screen, region, phase: battle?.phase, gold: Boolean(battle?.gold) }) : null);
  }
  // 위쪽 막대는 모든 화면에서 같다(2026-11-29 사용자 「모든 메뉴에서 왼쪽은 이전, 오른쪽에는 햄버거로 각 기능으로」): 왼쪽 「이전」, 오른쪽 「☰」(menuModal).
  // 처음 화면만 ☰ 대신 같은 자리에 「설정」(본문 카드가 지도·도감·글자 쓰기·내 마당이라 ☰ 에 남는 게 설정뿐, 사용자 「홈에서는 햄버거 아니고 설정 바로」, css/app.css).
  // 소리·음악·계정·저장 상태는 모두 ☰ 안 설정 창에서 바꾸고 본다.
  function updateHeader() {
    const topbar = document.querySelector('.topbar');
    if (topbar) topbar.hidden = screen === 'rest';
    const skip = document.querySelector('#tutorial-skip');
    if (skip) skip.hidden = !canSkipTutorial();
    // 왼쪽 위 버튼: 처음 화면으로 가면 집 아이콘, 한 단계 뒤로 가면 화살표(몬스터볼은 뒤로 가기로 알아보기 어려웠다, 2026-11-13 사용자).
    const back = document.querySelector('#home-button');
    const toTitle = backDestination() === 'title';
    if (back?.setAttribute) back.setAttribute('aria-label', ['yards', 'yard', 'furniture', 'jump', 'practice'].includes(screen) ? '이전' : toTitle ? '처음 화면' : '뒤로');
    back?.querySelector?.('.ui-icon')?.setAttribute?.('class', 'ui-icon ' + (toTitle ? 'icon-home' : 'icon-back'));
    updatePlayLimitStatus();
    syncAudio();
  }
  function tutorialFirst(next) {
    // 처음부터 다시 한 바로 뒤, 그리고 튜토리얼에서 「처음 화면」으로 나온 뒤의 처음 화면은 한 번 그대로 보여 준다(「시작」을 누르면 아래 규칙대로 튜토리얼).
    if (titleHeld(next)) return false;
    return Boolean(window.Tutorial?.needed(S)) && !['tutorial', 'battle'].includes(next);
  }
  function canSkipTutorial() {
    return Boolean(window.Tutorial?.needed(S)) &&
      (screen === 'tutorial' || screen === 'battle' && battle?.tutorial === true);
  }
  // 튜토리얼을 떠날 때: 진행 중이던 답변·포획 처리가 나중에 화면이나 기록을 되돌리지 않게 먼저 무효화한다.
  function stopTutorialScene() {
    answerMotionId++;
    battle = null;
    busy = false;
    window.EncounterIntro?.clear();
    window.AdventureMotion?.cancel();
    window.Narration?.cancel();
    window.VoiceGuide?.cancel();
    tracingPad?.destroy();
    tracingPad = null;
  }
  function skipTutorial() {
    if (!canSkipTutorial()) return;
    stopTutorialScene();
    const id = Tutorial.STARTER;
    S.update({ caught: [...new Set([...S.state.caught, id])], companions: [id], companion: id }, true);
    void travelTo('regions', 'travel', '피카츄와 모험을 떠나자!');
  }
  // 튜토리얼에서 처음 화면으로(2026-12-12 세미 님 「튜토리얼에도 처음부터 … 버튼 만들어서 홈으로」): 카드·캐릭터 고르기는 왼쪽 위 「처음 화면」,
  // 첫 배틀은 문제 창 왼쪽 아래 글씨(js/battle-view.js runAwayLink). 전에는 「처음 화면」을 눌러도 튜토리얼 첫 카드로 되돌아왔다.
  // 튜토리얼 진행은 저장하지 않는다(잡은 포켓몬이 없으면 튜토리얼). 하던 첫 배틀은 버리고, 다시 들어오면 첫 카드부터 한다.
  function leaveTutorial() {
    if (!canSkipTutorial()) return;
    stopTutorialScene();
    holdTitle();
  }
  // 피카츄를 잡은 뒤 단계에서 처음 화면으로(2026-12-12 세미 님 「잡았다 카드·나이 고르기·시작 진단에도 처음 화면 버튼」):
  // 잡았다 카드는 보조 버튼, 나이 고르기·진단 결과는 왼쪽 위 「처음 화면」, 진단 문제 창은 「건너뛰기」 옆 글씨.
  // 피카츄는 이미 저장됐다. 진단 진행은 원래 저장하지 않으니 버리고, 다시 들어오면 나이 고르기부터 한다. 설정에서 연 다시 진단에는 없다(「그만하기」·「바꾸지 않기」가 있다).
  function leaveAfterTutorial() {
    const caughtCard = screen === 'battle' && battle?.tutorial === true && battle.phase === 'caught';
    const starting = screen === 'startLevel' || (['placement', 'placementResult'].includes(screen) && placement?.from === 'start');
    if (!caughtCard && !starting) return;
    if (enterPlayRest()) return;
    placement = null;
    stopTutorialScene();
    holdTitle();
  }
  function holdTitle() {
    titleHeldFor = S.user.name;
    void travelTo('title', 'return');
  }
  // 튜토리얼·시작 단계가 남아 있어도 처음 화면을 한 번 그대로 둘 계정 이름(처음부터 다시 하기 뒤·튜토리얼이나 시작 단계에서 나온 뒤). 다른 화면으로 가면 null.
  let titleHeldFor = null;
  function titleHeld(next) { return next === 'title' && titleHeldFor !== null && titleHeldFor === S.user?.name; }
  // 같이 다닐 친구 안내(2026-11-13 사용자 「세 마리 잡고 나면 같이 다닐 포켓몬을 정할 수 있다고」): 잡은 포켓몬이 3마리 이상이 된 뒤
  // 잡았다 화면을 떠나거나(「계속」·도감 등 어느 버튼이든) 출석·글자 쓰기 선물 장면을 닫을 때 카드 한 장.
  // 둘째 포켓몬은 잡을 때 빈 동행 칸에 저절로 들어가므로, 셋째부터 누구와 다닐지 고를 거리가 생긴다.
  // ponytail: 본 것은 이 기기에 계정별로만 기억한다(새 서버 저장 필드 없음). 기기를 바꾸면 한 번 더 볼 수 있음. 서버 기록은 그게 문제가 되면.
  const PARTY_GUIDE_AT = 3;
  function partyGuideKey() { return 'pokemon-adventure:party-guide:' + S.user.name; }
  function partyGuideDue() {
    return Boolean(window.Tutorial && S.user) && S.state.caught.length >= PARTY_GUIDE_AT && readLocal(partyGuideKey()) !== '1';
  }
  // 난이도 올리기 제안(2026-11-14 사용자 「정답률 100% 가 10번 넘으면 난이도 조절 안내」): 배틀마다 틀림 없이 끝내면 연속 +1, 학습 문제를 하나라도 틀리면 0
  // (튜토리얼 배틀·그림자 이름 맞히기는 세지 않는다). 계정별로 이 기기 localStorage 에만 둔다(서버 저장 필드 없음, 새로고침해도 유지).
  // 잡았다 카드를 떠날 때(같이 다닐 친구 카드가 먼저, 그 뒤에) 카드 한 장. 올릴 단계가 없으면 묻지 않는다.
  // 최근에 낸 문제(오래된 것부터, 최근 RECENT_QUESTIONS 개). 계정별로 이 기기 localStorage 에만 둔다(서버 저장 필드 없음).
  // 새로고침·앱 다시 열기 뒤에도 남아, 고른 패턴 안에서 최근에 낸 숫자·낱말 조합을 피한다(QuestionBank.pick).
  const RECENT_QUESTIONS = 300;
  function recentQuestionsKey() { return 'pokemon-adventure:recent-questions:' + S.user.name; }
  function recentQuestions() {
    if (!S.user) return [];
    try { const ids = JSON.parse(readLocal(recentQuestionsKey()) || '[]'); return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []; } catch { return []; }
  }
  function rememberQuestions(ids) {
    if (!S.user) return;
    const recent = recentQuestions().filter(id => !ids.includes(id));
    writeLocal(recentQuestionsKey(), JSON.stringify([...recent, ...ids].slice(-RECENT_QUESTIONS)));
  }
  // 최근에 낸 패턴(문제 틀, QuestionBank.patternKey — 오래된 것부터, 같은 패턴은 마지막에 낸 자리 하나만). 계정별로 이 기기 localStorage 에만 둔다
  // (2026-12-01 세미 님: 기기마다 따로). 나올 수 있는 패턴을 한 바퀴 다 내기 전에는 같은 패턴을 다시 내지 않는다(QuestionBank.pick).
  const RECENT_PATTERNS = 200;
  function recentPatternsKey() { return 'pokemon-adventure:recent-patterns:' + S.user.name; }
  function recentPatterns() {
    if (!S.user) return [];
    try { const keys = JSON.parse(readLocal(recentPatternsKey()) || '[]'); return Array.isArray(keys) ? keys.filter(key => typeof key === 'string') : []; } catch { return []; }
  }
  function rememberPatterns(keys) {
    if (!S.user) return;
    const recent = new Set(recentPatterns());
    for (const key of keys) {
      recent.delete(key);
      recent.add(key);
    }
    writeLocal(recentPatternsKey(), JSON.stringify([...recent].slice(-RECENT_PATTERNS)));
  }
  // 틀린 문제 다시 풀기(1.10.0, GameRules.updateReview): 처음 고른 답이 틀린 문제 id 를 계정별로 이 기기에만 둔다(서버·기기 같이 하기로 보내지 않음,
  // 아이패드·아이폰 기기마다 따로). 다음 배틀들에서 QuestionBank.pick 이 하나씩 먼저 다시 낸다.
  function reviewKey() { return 'pokemon-adventure:review-questions:' + S.user.name; }
  function reviewQuestions() {
    if (!S.user) return [];
    try { const ids = JSON.parse(readLocal(reviewKey()) || '[]'); return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []; } catch { return []; }
  }
  function rememberReview(id, solved) { if (S.user) writeLocal(reviewKey(), JSON.stringify(R.updateReview(reviewQuestions(), id, solved))); }
  // 과목별 자동 조절 기록(GameRules.addResult·levelSuggestion): 과목마다 최근 10문제 결과를 기기에 계정별로 둔다(서버로 보내지 않음).
  function resultsKey() { return 'pokemon-adventure:subject-results:' + S.user.name; }
  function subjectResults() {
    if (!S.user) return {};
    try { const results = JSON.parse(readLocal(resultsKey()) || '{}'); return results && typeof results === 'object' ? results : {}; } catch { return {}; }
  }
  function recordResult(subject, firstTry, mathStep = null) { if (S.user && R.SUBJECTS.includes(subject)) writeLocal(resultsKey(), JSON.stringify(R.addResult(subjectResults(), subject, firstTry, mathStep))); }
  // 수학 결과(1.19.0): 지금 단계에서 새로 나온 문제만 센다(도형·시계·앞 단계 문제는 세지 않는다). 같은 나이 안의 단계는 카드 없이 바로 옮기고,
  // 다음 판부터 문제가 바뀐다. 나이가 바뀌는 단계는 배틀 뒤 카드로 묻는다(levelGuideScreen).
  function recordMathResult(question, firstTry) {
    const step = R.mathStep(S.state.settings);
    if (step !== null && question.step !== step) return;
    recordResult('math', firstTry, step);
    const patch = S.user && R.quietMathStep(subjectResults(), S.state.settings);
    if (!patch) return;
    S.update({ settings: patch }, true);
    clearResults('math');
  }
  function clearResults(subject) { if (S.user) writeLocal(resultsKey(), JSON.stringify({ ...subjectResults(), [subject]: [] })); }
  function levelSuggestion() { return S.user ? R.levelSuggestion(subjectResults(), S.state.settings) : null; }
  function levelGuideDue() { return Boolean(window.Tutorial && S.user) && Boolean(levelSuggestion()); }
  let levelGuideReturn = 'field', levelGuideSlot = null;
  function levelGuideFirst(next) {
    return !['levelGuide', 'partyGuide', 'battle', 'tutorial', 'startLevel', 'placement', 'placementResult'].includes(next) && levelGuideDue() &&
      ((screen === 'battle' && ['caught', 'fled'].includes(battle?.phase)) || screen === 'partyGuide');
  }
  // 시작 단계 고르기(2026-12-02 세미 님): 피카츄만 잡은 계정이 과목 나이를 아직 한 번도 정하지 않았으면 튜토리얼 바로 뒤 한 번.
  // 고르면 네 과목 나이가 저장되어(서버 기록 settings 로 다른 기기에도) 다시 뜨지 않는다. 이미 진행 중인 계정(2마리 이상)은 띄우지 않는다.
  let startLevelReturn = 'regions';
  function startLevelDue() {
    if (!S.user || S.state.caught.length !== 1) return false;
    return !R.SUBJECTS.some(subject => Object.hasOwn(S.state.settings, R.AGE_KEYS[subject]));
  }
  function startLevelFirst(next) { return !['startLevel', 'placement', 'placementResult', 'tutorial', 'battle'].includes(next) && !titleHeld(next) && startLevelDue(); }
  function partyGuideFirst(next) { return screen === 'battle' && battle?.phase === 'caught' && next !== 'battle' && partyGuideDue(); }
  const PARENT_MODALS = '.modal--settings, .modal--form, .modal--play-limit, .modal--confirm';
  const PLAY_CHECKPOINT_MS = 1000;
  function updatePlayLimitStatus() {
    if (!playLimitStatus) return;
    const limit = S.state.playLimit;
    const time = limit?.mode === 'time';
    playLimitStatus.hidden = sessionLocked || !S.user || screen === 'rest' ||
      (!time && limit?.mode !== 'catches') || Boolean(modalRoot.querySelector(PARENT_MODALS));
    if (playLimitStatus.hidden) return;

    let label, value, description, ratio;
    if (time) {
      const left = R.playTimeLeft(limit);
      const seconds = Math.ceil(left / 1000);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor(seconds / 60) % 60;
      const remainder = seconds % 60;
      const clock = `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
      label = '남은 시간';
      value = hours ? `${hours}:${clock}` : clock;
      description = `${label} ${hours ? `${hours}시간 ` : ''}${minutes}분 ${remainder}초`;
      ratio = left / (limit.amount * R.PLAY_MINUTE_MS);
    } else {
      const caught = R.playLimitUsed(limit);
      label = '잡은 수';
      value = `${caught}/${limit.amount}`;
      description = `${label} ${caught}마리, 목표 ${limit.amount}마리`;
      ratio = Math.min(1, caught / limit.amount);
    }
    playLimitStatus.querySelector('.play-limit-label').textContent = label;
    playLimitStatus.querySelector('.play-limit-value').textContent = value;
    playLimitStatus.querySelector('.play-limit-description').textContent = description;
    playLimitStatus.style.setProperty('--play-limit-ratio', ratio);
  }
  function playLimitReached() { return R.playLimitReached(S.state.playLimit); }
  // 보이고 초점이 있는 게임 프레임만 센다. 숨김·잠금·부모 창 경계에서는 남은 구간도 바로 저장한다.
  function checkpointPlayTime(pauseClock = false) {
    const limit = S.state.playLimit;
    if (!S.user || sessionLocked || limit?.mode !== 'time') { playClock = null; return; }
    const left = R.playTimeLeft(limit);
    const active = !pauseClock && !playPageHidden && !document.hidden && document.hasFocus() && screen !== 'rest' && left > 0 && !modalRoot.querySelector(PARENT_MODALS);
    const now = performance.now();
    if (playClock?.id !== limit.id) playClock = active ? { id: limit.id, at: now, elapsed: 0 } : null;
    if (!playClock) return;
    playClock.elapsed += R.playTimeDelta(playClock.at, now);
    playClock.at = now;
    const elapsed = playClock.elapsed;
    if (!active) playClock = null;
    else if (elapsed < Math.min(left, PLAY_CHECKPOINT_MS)) return;
    else playClock.elapsed = 0;
    if (elapsed && left) {
      S.addPlayTime(limit.id, elapsed);
      if (playLimitReached()) window.DeviceSync?.flush(pauseClock);
    }
  }
  function enterPlayRest() {
    checkpointPlayTime();
    if (sessionLocked || !S.user || !playLimitReached()) return false;
    if (screen !== 'rest') setScreen('rest');
    return true;
  }
  function battleQuestionOpen() {
    return screen === 'battle' && battlePopup && !battleChoosing && !window.EncounterIntro?.active && ['silhouette', 'question'].includes(battle?.phase);
  }
  function enforcePlayLimit() {
    if (!S.user || sessionLocked) return;
    const reached = playLimitReached();
    if (screen === 'battle' && battle?.phase === 'caught') {
      const actions = main.querySelector('.gb-result-actions');
      if (actions && actions.hidden !== reached) actions.hidden = reached;
    }
    if (!reached) {
      // 맞춘 기기의 부모님이 새 놀이를 열면 여기서도 이어 한다.
      if (screen === 'rest') setScreen('title');
      return;
    }
    if (screen === 'rest') return;
    if (document.querySelector('.gift-scene')) {
      if (performance.now() >= giftResultUntil) enterPlayRest();
      return;
    }
    if (screen === 'battle') {
      if (battleQuestionOpen() || finishingBattleAnswer || ['capture', 'throwing'].includes(battle?.phase)) return;
      if (battle?.phase === 'caught' && captureResultPending) return;
    }
    if ((screen === 'placement' && placement?.question) || (screen === 'wordbook' && wordbookSession?.questionOpen) ||
        (screen === 'practice' && dailyPractice?.questions[dailyPractice.index])) return;
    // 폴짝 달리기: 달리던 판은 도착 깃발까지 가고 결과를 읽은 뒤 쉰다(js/jump-run.js holdsRest).
    if (screen === 'jump' && jumpSession?.holdsRest()) return;
    // 양치하기: 하던 양치는 끝까지 하고 쉰다(js/brush.js holdsRest).
    if (screen === 'brush' && brushSession?.holdsRest()) return;
    // 몸 놀이: 하던 판과 결과까지 보고 쉰다(js/move-play.js holdsRest).
    if (screen === 'move' && moveSession?.holdsRest()) return;
    enterPlayRest();
  }
  function setScreen(next) {
    if (sessionLocked || !S.user) next = 'title';
    else if (playLimitReached()) next = 'rest';
    if (next === 'rest') {
      playClock = null;
      travelEpoch++; travelTarget = null;
      window.SceneFX?.cancel?.();
      document.querySelector('#toast')?.classList.remove('visible');
      closeModal();
      tracingPad?.destroy(); tracingPad = null;
      placement = null; battle = null; field = null;
    } else {
      if (next !== 'title') titleHeldFor = null;
      // 피카츄를 잡기 전에는 튜토리얼과 첫 배틀을 거친다.
      if (tutorialFirst(next)) next = 'tutorial';
      if (startLevelFirst(next)) { startLevelReturn = next; next = 'startLevel'; }
      if (partyGuideFirst(next)) { if (next !== 'dex') returnScreen = next; next = 'partyGuide'; }
      if (levelGuideFirst(next)) { levelGuideReturn = next; levelGuideSlot = partyGuideSlot; next = 'levelGuide'; }
    }
    if (next !== 'dex') partyGuideSlot = null;
    countingResize?.disconnect();
    wordbookSession?.destroy();wordbookSession=null;
    yardSession?.destroy();yardSession=null;
    jumpSession?.destroy(); jumpSession = null;
    diceSession?.destroy(); diceSession = null; brushSession?.destroy(); brushSession = null; routineSession?.destroy(); routineSession = null; moveSession?.destroy(); moveSession = null;
    furnitureSession?.destroy(); furnitureSession = null;
    if (next !== 'practice') dailyPractice = null;
    answerMotionId++;
    window.EncounterIntro?.clear();
    window.AdventureMotion?.cancel();
    busy = false;
    finishingBattleAnswer = false;
    captureResultPending = false;
    giftResultUntil = 0;
    document.querySelector('.gift-scene')?.remove();
    window.Narration?.cancel();
    window.VoiceGuide?.cancel();
    document.querySelector('#battle-speech')?.remove();
    screen = next;
    yardMeals = window.YardScene?.mealsFor(yardMeals, next, yardTheme) ?? null;
    keys.clear();
    document.body.dataset.screen = next;
    render();
    musicForScreen();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (next !== 'rest' && (yardUnlocks.length || shopOpening)) setTimeout(yardUnlockCard, 900);
  }
  // 처음부터 다시 하기가 장면 전환 도중에 오면 덮는 중이던 이동은 버린다(전환 뒤에는 처음 화면이 그대로 드러난다).
  let travelEpoch = 0;
  // 장면 전환이 가는 중인 화면(가운데 지점에서 setScreen 하기 전까지). 처음 화면이 다른 화면으로 넘어가는 동안 도장판을 띄우지 않는 데 쓴다.
  let travelTarget = null;
  function travelTo(next, kind, title, subtitle = '', onArrive = null) {
    keys.clear();
    if (enterPlayRest()) return Promise.resolve();
    if (!window.SceneFX) { setScreen(next);if (screen !== 'rest') onArrive?.();return Promise.resolve(); }
    const epoch = travelEpoch;
    // 이미 전환 중이면 SceneFX 가 그 전환을 돌려주고 이 이동은 버린다(scene-fx.js inFlight) — 그때는 가는 곳을 바꾸지 않는다.
    if (!SceneFX.active) travelTarget = next;
    const arrived = () => { if (travelTarget === next) travelTarget = null; };
    return SceneFX.travel({ kind, title, subtitle, onMidpoint: () => {arrived();if(epoch!==travelEpoch)return;setScreen(next);if(screen!=='rest')onArrive?.();} }).finally(arrived);
  }
  // 도장 몇 개마다 선물 하나인지는 core.js 가 정한다(루트 792f5dd: 5개). 그 값이 없는 옛 core.js 에서도 5개로 본다.
  const STAMPS_PER_GIFT = R.STAMPS_PER_GIFT || 5;
  function stampCycle() {
    // 도장 STAMPS_PER_GIFT 개가 한 판. 선물을 받을 때마다 다음 판으로 넘어간다. 연속 출석이 아니어도 된다.
    const claimed = S.state.stampRewards || 0;
    const stamps = [...S.state.stamps].sort().slice(claimed * STAMPS_PER_GIFT);
    return { claimed, stamps: stamps.slice(0, STAMPS_PER_GIFT), ready: stamps.length >= STAMPS_PER_GIFT };
  }
  // 아이에게 하는 말: 상황마다 여러 문장 중 하나를 고르고, 바로 전에 한 말은 피한다. {이름:이/가}는 받침에 맞춘 조사.
  const LINES = {
    giftArrived: ['{name:이/가} 찾아왔다!', '짜잔! {name:이/가} 친구가 됐어!', '상자에서 {name:이/가} 나왔어!', '와! {name:이/가} 놀러 왔어!'],
    regions: ['어디로 갈까?', '어디서 모험할까?', '오늘은 어디 갈까?', '어디서 놀아 볼까?'],
    depart: ['{place}에 가 보자!', '좋아, {place} 출발!', '{place} 친구들을 만나러 가자!', '두근두근, {place}에서 누굴 만날까?']
  };
  const lastLines = new Map();
  function line(key, fill = {}) {
    const choices = LINES[key];
    const fresh = choices.filter(text => text !== lastLines.get(key));
    const picked = fresh[Math.floor(Math.random() * fresh.length)] || choices[0];
    lastLines.set(key, picked);
    return picked.replace(/\{(\w+)(?::([^}]+))?\}/g, (_, name, pair) => {
      const value = String(fill[name] ?? '');
      return pair && window.PokemonText ? PokemonText.josa(value, pair) : value;
    });
  }
  // 출석 배지 그림은 이 한 곳에서 고른다. Codex 새 배지(img/art/badges/badge-N.png, 안 찍힌 칸은 -off)를 먼저 쓰고,
  // 파일이 없으면 data-fallback 의 옛 배지 조각으로 바꾼다(아래 error 처리). 옛 조각에는 회색 칸이 없어 흐리게(badge-dim) 보인다.
  function badgeSource(index, collected) {
    return {
      src: `img/art/badges/badge-${index}${collected ? '' : '-off'}.png`,
      fallback: `img/ui-art/badge-${Math.min(7, index)}.webp`,
      dim: !collected
    };
  }
  function badgeImage(index, collected, alt = '') {
    const { src, fallback, dim } = badgeSource(index, collected);
    return `<img src="${src}" data-fallback="${fallback}"${dim ? ' data-fallback-class="badge-dim"' : ''} alt="${escape(alt)}">`;
  }
  function todayKey() { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()); }
  function readLocal(key) { try { return window.localStorage?.getItem(key) ?? null; } catch { return null; } }
  function writeLocal(key, value) { try { window.localStorage?.setItem(key, value); } catch { /* 저장 공간이 없으면 다음에 한 번 더 보여 준다 */ } }
  function removeLocal(key) { try { window.localStorage?.removeItem(key); } catch { /* 저장소가 막혀 있으면 지울 것도 없다 */ } }
  // 오늘 도장판을 이 기기에서 본 날(계정별). 처음부터 다시 하면 지운다.
  function stampBoardKey(name) { return 'pokemon-adventure:stamp-board:' + name; }
  // 서버 계정 확인(S.init)이 끝났는지. 그 전의 첫 처음 화면은 로그인 계정도 손님으로 그려지므로 기능 소개(js/feature-tour.js)를 띄우지 않는다.
  let booted = false;
  // 잠긴 처음 화면(1.13.0, 2026-12-13 세미 님 「잠금 화면은 모험 시작 누를 때 나오게, 처음 말고」): 앱을 열거나 잠기면 수첩 기록 없는 처음 화면을
  // 먼저 보여 주고, 「모험 시작」(또는 메뉴 카드)을 누를 때 수첩 고르기·비밀번호가 나온다(openNotebooks). 유휴 잠금·로그아웃·수첩 지운 뒤도 여기로 온다.
  // 화면 이름은 그대로 'locked'(위쪽 막대 숨김, css/parent-lock.css).
  // 안드로이드 카카오톡 안 화면에는 글을 읽어 주는 기능(speechSynthesis)이 없어 문제를 읽지 못한다(1.21.2). 처음 화면에서 이 기기에 한 번만 알린다.
  const KAKAO_NOTICE_KEY = 'poke-adventure:kakao-notice:v1';
  function kakaoNotice() {
    const agent = window.navigator?.userAgent || '';
    if (!booted || window.speechSynthesis || !/KAKAOTALK/i.test(agent) || !/Android/i.test(agent) || modalRoot.firstChild || readLocal(KAKAO_NOTICE_KEY)) return;
    writeLocal(KAKAO_NOTICE_KEY, '1');
    const move = S.hasAccount ? '<p>여기서 만든 수첩은 크롬에서도 같은 이름과 비밀번호로 열려요.</p>' : '';
    showModal('<h2 id="modal-title">크롬으로 열면 문제를 읽어 줘요</h2>', `<div class="parent-notes"><p>카카오톡 안에서는 문제를 소리로 읽어 주지 못해요.</p><p>카카오톡 화면 아래 점 세 개를 누르고 「다른 브라우저로 열기」를 눌러 주세요.</p>${move}</div><div class="modal-actions">${button('알겠어요', 'close-modal')}</div>`);
    // 머리의 X 는 「알겠어요」와 같은 일이라 뺀다(confirmModal 과 같은 방식).
    modalRoot.querySelector('.modal-header .close-button')?.remove();
    modalRoot.querySelector('.modal-actions .button')?.focus({ preventScroll: true });
  }
  function lockedScreen() {
    document.body.dataset.screen = 'locked';
    updateHeader();
    // 수첩 확인(S.init)이 끝난 뒤 처음 그릴 때만 톡톡 등장한다. 그 전의 한순간과 다시 그릴 때는 그대로 둔다.
    const shown = main.querySelector?.('.title-scene.is-locked');
    const entering = booted && (!shown || shown.dataset.waiting === 'true');
    main.innerHTML = TitlePoster.render({ locked: true, entering, ambient: window.AmbientScene?.html('forest') || '' });
    placeTitleToast();
    if (!booted) main.querySelector?.('.title-scene')?.setAttribute('data-waiting', 'true');
    kakaoNotice();
    window.Narration?.cancel();window.VoiceGuide?.cancel();window.Sfx?.setOn(false);
    document.querySelector('.gift-scene')?.remove();
    document.querySelector('#battle-speech')?.remove();
  }
  function playRestScreen() {
    updateHeader();
    main.innerHTML = `<section class="title-scene play-rest">
      <div class="title-backdrop" aria-hidden="true"></div>
      <div class="play-rest-card">
        <div class="play-rest-greeting">
          <span class="play-rest-sticker" aria-hidden="true"></span>
          <h1 tabindex="-1">조금 쉬고 다시 만나자!</h1>
          <p>같이 모험해서 즐거웠어.</p>
        </div>
        <form class="play-rest-form">
          <label for="play-rest-pin">부모님 비밀번호</label>
          <div class="form-field play-rest-actions">
            <input id="play-rest-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off" enterkeyhint="go" placeholder="숫자 4자리" aria-describedby="play-rest-error">
            <button class="button secondary" type="submit" disabled>다시 놀기</button>
          </div>
          <p class="form-error" id="play-rest-error" role="alert"></p>
          <button class="button secondary small play-rest-logout" type="button" data-action="logout">로그아웃</button>
        </form>
      </div>
    </section>`;
    main.querySelector('.play-rest h1').focus({ preventScroll: true });
    const form = main.querySelector('.play-rest-form');
    const pin = form.querySelector('#play-rest-pin');
    const submit = form.querySelector('[type="submit"]');
    const errorLine = form.querySelector('.form-error');
    pin.addEventListener('input', () => {
      pin.value = pin.value.normalize('NFKC').replace(/\D/g, '').slice(0, 4);
      submit.disabled = pin.readOnly || pin.value.length !== 4;
      errorLine.textContent = '';
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled || !form.isConnected || document.hidden) return;
      submit.disabled = true;
      submit.textContent = '확인 중…';
      pin.readOnly = true;
      try {
        if (await S.restartPlayLimit(pin.value)) {
          window.DeviceSync?.flush();
          enforcePlayLimit();
        } else {
          errorLine.textContent = '놀이가 바뀌었어요. 비밀번호를 다시 입력해 주세요.';
        }
      } catch (error) {
        errorLine.textContent = error.message;
      } finally {
        pin.value = '';
        pin.readOnly = false;
        submit.textContent = '다시 놀기';
        if (form.isConnected) pin.focus({ preventScroll: true });
      }
    });
  }
  // 로그아웃·잠금 전에 서버에 올리는 것을 기다리는 시간. 넘으면 다음에 열 때 올린다.
  const LOGOUT_SYNC_MS = 1000;
  async function lockSession() {
    checkpointPlayTime(true);
    sessionLocked = true;
    encounterTargetId = null;
    answerMotionId++;travelEpoch++;
    window.SceneFX?.cancel?.();window.EncounterIntro?.clear();window.AdventureMotion?.cancel();
    window.Narration?.cancel();window.VoiceGuide?.cancel();window.Sfx?.setOn(false);
    wordbookSession?.destroy();wordbookSession=null;yardSession?.destroy();yardSession=null;yardMeals=null;
    furnitureSession?.destroy(); furnitureSession = null; dailyPractice = null;
    jumpSession?.destroy(); jumpSession = null;
    diceSession?.destroy(); diceSession = null; brushSession?.destroy(); brushSession = null; routineSession?.destroy(); routineSession = null; moveSession?.destroy(); moveSession = null;
    tracingPad?.destroy();tracingPad=null;field=null;battle=null;busy=false;
    // 다음에 여는 수첩이 다른 수첩일 수 있다: 만들어 둔 연결 코드·방금 잡은 친구·보던 도감 자리를 넘기지 않는다.
    questions = []; nameOptions = []; lastCaughtId = null; newBadgeId = null; partyGuideSlot = null; levelGuideSlot = null;
    dexFilter = 'all'; dexGen = 1; dexSelected = null; dexPage = 'list'; for (const key in dexScroll) delete dexScroll[key];
    closeModal();screen='title';lockedScreen();
    await window.DeviceSync?.settle(LOGOUT_SYNC_MS);
    try { await S.logout(); } catch (error) { toast(error.message); }
    lockedScreen();
  }
  function titleInput(cycle = stampCycle()) {
    return {
      trainerName: S.user?.name, caught: S.state.caught.length, collected: cycle.stamps.length, per: STAMPS_PER_GIFT, ready: cycle.ready,
      complete: S.state.caught.length === POKEMON.length,
      badge: badgeSource(Math.max(1, cycle.stamps.length), cycle.stamps.length > 0),
      mood: todayMood(), moodAt: cycle.stamps.indexOf(todayKey())
    };
  }
  // 처음 화면 위 도장판에서 기분을 고른 뒤: 출석 카드만 새로 그린다(장면 전체를 다시 그리면 등장 움직임·안내가 다시 나온다).
  function refreshTitleStampCard() {
    const card = main.querySelector?.('.title-scene .stamp-card');
    if (!card) return;
    const box = document.createElement('div');
    box.innerHTML = TitlePoster.render(titleInput());
    const fresh = box.querySelector('.stamp-card');
    if (!fresh) return;
    fresh.classList.remove('pop');
    card.replaceWith(fresh);
  }
  function title() {
    if (sessionLocked || !S.user) { lockedScreen(); return; }
    document.body.dataset.screen = 'title';
    // 처음 화면을 직접 그리는 길(앱 시작·로그인 확인 뒤)도 피카츄를 잡기 전이면 튜토리얼로.
    if (tutorialFirst('title')) { setScreen('tutorial'); return; }
    if (startLevelFirst('title')) { setScreen('title'); return; }
    const cycle = stampCycle();
    // 처음 들어올 때만 차례로 톡톡 등장한다. 로그인 확인 등으로 다시 그릴 때는 그대로 둔다.
    const entering = !main.querySelector?.('.title-scene:not(.is-locked)');
    main.innerHTML = TitlePoster.render({ ...titleInput(cycle), entering, ambient: window.AmbientScene?.html('forest') || '' });
    placeTitleToast();
    // 오늘 도장판이 저절로 뜨면(아래) 그 안내가 대신한다.
    if (entering) window.VoiceGuide?.say('title', { guard: () => screen === 'title' && !modalRoot.firstChild });
    // 메뉴 반짝 표시와 한 번만 보는 기능 소개. 소개는 아래 오늘 도장판·선물 장면이 닫히고 안내 말이 끝난 뒤에 시작한다.
    // 처음부터 다시 한 바로 뒤(잡은 포켓몬 0마리)의 처음 화면에서는 소개·오늘 도장판을 띄우지 않는다. 새 계정처럼 튜토리얼 뒤 처음 화면에서 본다.
    const beforeTutorial = Boolean(window.Tutorial?.needed(S));
    kakaoNotice();
    window.FeatureTour?.title(booted && !beforeTutorial);
    if (!S.user || beforeTutorial || modalRoot.firstChild || document.querySelector('.gift-scene')) return;
    // 도장판은 그날 처음 도장이 찍힐 때만 저절로 띄운다(기기마다 하루 한 번). 그 밖에는 출석 카드를 눌러야 연다(2026-11-13 사용자).
    const seenKey = stampBoardKey(S.user.name);
    const today = todayKey();
    const firstToday = S.state.stamps.includes(today) && readLocal(seenKey) !== today;
    if (!firstToday) return;
    // 처음 화면에서 다른 화면으로 넘어가는 전환 중(서버 확인이 늦게 끝나 처음 화면을 다시 그린 순간 등)에는 띄우지 않는다.
    // 그대로 띄우면 넘어간 화면(내 마당 등) 위에 도장판이 남는다. 다음에 처음 화면을 그릴 때 띄운다(처음 화면으로 오는 전환은 그대로 띄움).
    if (travelTarget && travelTarget !== 'title') return;
    writeLocal(seenKey, today);
    stampsModal(true);
    // 저절로 뜬 도장판은 오늘 도장이 쾅 찍히는 연출(약 1.6초)이 끝나면 스르르 닫혀 「모험 시작」을 가리지 않는다(2026-11-13 Aside QA).
    // 선물 상자가 열릴 차례면 「열기!」를 눌러야 하니 그대로 둔다. 아이가 먼저 닫았거나 다른 창을 열었으면 손대지 않는다.
    // 오늘 기분을 아직 안 골랐으면 고를 때까지 둔다(고르면 pickMood 가 닫는다).
    if (stampCycle().ready || !todayMood()) return;
    closeStampBoardSoon();
  }
  function closeStampBoardSoon() {
    const board = modalRoot.querySelector?.('.modal--stamps');
    const stillBoard = () => board?.isConnected && modalRoot.querySelector?.('.modal--stamps') === board;
    setTimeout(() => {
      if (!stillBoard()) return;
      board.closest?.('.modal-backdrop')?.classList.add('is-leaving');
      setTimeout(() => { if (stillBoard()) closeModal(); }, STAMP_BOARD_FADE_MS);
    }, STAMP_BOARD_AUTO_CLOSE_MS);
  }
  const STAMP_BOARD_AUTO_CLOSE_MS = 2500;
  const STAMP_BOARD_FADE_MS = 350;
  function openStampGift() {
    closeModal();
    if (!S.user || !stampCycle().ready || document.querySelector('.gift-scene')) return;
    const gift = R.stampGift(POKEMON, S.state.caught);
    if (!gift) { toast('모든 포켓몬을 이미 만났다!'); return; }
    // 수령은 먼저 한 번 기록하고 연출 중 이탈해도 잃어버리지 않는다.
    S.update({ caught:[...S.state.caught,gift.id], stampRewards:stampCycle().claimed + 1 });
    lastCaughtId = gift.id;
    giftScene(gift, '출석 선물');
  }
  // 선물 연출(상자 흔들림 → 열림 → 포켓몬). 출석 선물과 글자 쓰기 선물이 함께 쓴다. 선물 기록은 부르기 전에 끝낸다.
  function giftScene(gift, label) {
    const owner = S.user.name;
    giftResultUntil = performance.now() + 9400;
    const scene = document.createElement('div');
    scene.className = 'gift-scene';
    scene.setAttribute('role','dialog');
    scene.setAttribute('aria-modal','true');
    scene.setAttribute('aria-label',label);
    scene.innerHTML = `<div class="gift-rays" aria-hidden="true"></div><img class="gift-chest-closed" src="img/art/gift/gift-box.webp" alt=""><img class="gift-chest-open" src="img/art/gift/gift-box-open.webp" alt=""><div class="gift-ball" aria-hidden="true"></div><img class="gift-pokemon" src="${pokemonImage(gift)}" alt="${escape(gift.name)}"><p class="gift-message" role="status">${escape(line('giftArrived', { name: gift.name }))}</p>${button('<span class="ui-icon icon-done" aria-hidden="true"></span>신난다!','gift-close')}`;
    document.body.appendChild(scene);
    const guard = () => scene.isConnected && S.user?.name === owner;
    window.VoiceGuide?.say('gift', { text: scene.querySelector('.gift-message')?.textContent || '', guard });
    // 상자가 열리고 포켓몬이 나오는 순간(5.8초)의 징글 Secret1 을 미리 받아 둔다(2026-11-15 부모 승인, 합성 「잡았다」 효과음 대신).
    window.Sfx?.prepare?.('gift');
    // 2026-11-13 「2배 느리게」: 두근두근 기다림 → 상자 열림 → 볼 흔들림 4번(1.1초 간격) → 짜잔. 3.2초 → 6.2초.
    // 시각은 css/app.css .gift-scene 애니메이션 길이와 맞춘다.
    const steps = [
      {at:0,run:()=>{scene.dataset.giftBeat='expect';if(!motionPreference?.matches)sound('shake');}},
      {at:800,run:()=>{scene.dataset.giftBeat='opening';scene.classList.add('opening');}},
      ...[1300,2400,3500,4600].map((at,index)=>({at,run:()=>{scene.dataset.giftBeat='shake-'+(index+1);if(!motionPreference?.matches)sound('shake');}})),
      {at:5800,run:()=>{
        scene.dataset.giftBeat='revealed';scene.classList.add('revealed');jingle('gift');
        scene.querySelector('button').focus({preventScroll:true});
      }},
      {at:6200,run:()=>cry(gift.id)},
      {at:7800,run:()=>readAloud('gift-' + gift.id, scene.querySelector('.gift-message')?.textContent.trim() || '')}
    ];
    if (window.AdventureMotion) {
      void AdventureMotion.sequence(steps,{duration:7800,guard}).then(done=>{if(!done)scene.remove();});
    } else {
      setTimeout(()=>{if(guard())steps[steps.length-3].run();else scene.remove();},5800);
    }
  }
  function closeStampGift() {
    window.AdventureMotion?.cancel();
    document.querySelector('.gift-scene')?.remove();
    giftResultUntil = 0;
    if (enterPlayRest()) return;
    if (partyGuideDue()) { returnScreen = screen; setScreen('partyGuide'); return; }
    if (screen === 'title') title();
    if (yardUnlocks.length || shopOpening) setTimeout(yardUnlockCard, 600);
  }
  function regions() {
    const starters = { forest: 1, city: 25, desert: 4, sea: 7 };
    // 카드 전체를 장소 그림으로 채우고 그 위에는 이름과 남은 포켓몬 수만 둔다. 카드 자체가 누르는 버튼이다.
    const entering = !main.querySelector?.('.region-screen');
    const heading = entering ? line('regions') : main.querySelector('.screen-title')?.textContent || line('regions');
    const cards = Object.entries(R.REGIONS).map(([id, data], index) => {
      const remaining = R.pool(POKEMON, S.state.caught, id, false).length + R.pool(POKEMON, S.state.caught, id, true).length;
      return `<button class="region-card pop" data-region="${id}" style="--order:${index + 1};--float-delay:${(-index * .45).toFixed(2)}s"><img class="region-art" src="img/ui-art/field-${id}.webp" alt="" draggable="false"><span class="region-pokemon"><img src="${modelImagePath(starters[id])}" alt="" draggable="false"></span><span class="region-label"><strong>${data.name}</strong><span>새 포켓몬 ${remaining}마리</span></span></button>`;
    }).join('');
    main.innerHTML = `<section class="region-screen${entering ? ' is-entering' : ''}"><h2 class="screen-title pop">${escape(heading)}</h2><div class="regions">${cards}</div></section>`;
    if (entering) window.VoiceGuide?.say('regions');
  }
  // ---------- 필드 ----------
  // 필드는 16px 도트 타일 지도(js/field-map.js)다. 타일을 정수배(2~4배)로만 키워 선명하게 그리고,
  // 지도 한 변(40칸)은 화면의 2~3배라 어느 화면에서도 둘러볼 곳이 있다.
  // 좌표는 지도 기준 0~1이고 카메라(보이는 화면의 왼쪽 위)도 같은 단위다. 화면 좌표 = (세계 좌표 − 카메라) × 지도 크기.
  // 볼 개수: 화면이 좁으면(짧은 변 600px 미만 = 폰) 2개, 태블릿·컴퓨터는 3개. 화면이 작을수록 볼이 붙어 다녀 너무 자주 만나지 않게.
  function ballCount(view) { return Math.min(view.width, view.height) < 600 ? 2 : 3; }
  const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
  let fieldHintShown = false;
  let safeInsetCache = { key: '', value: NO_INSETS };
  function clamp(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); }
  // 금색 볼이 나올 확률: 쉬움 3%·도전 6%(2026-11-13 사용자: 너무 자주 나온다, 10%·20%에서 낮춤). 볼이 새로 생길 때마다 한 번 굴린다.
  function goldChance() { return R.topDifficulty(S.state.settings) >= 2 ? 0.06 : 0.03; }
  // 도감에서 찾으러 온 희귀·전설이 지금 지역에 나올 수 있는지(못 잡았고 세대가 열렸고 이 지역 타입). 그동안은 첫 볼이 늘 금색이다(settleHuntColors).
  function huntingGold() {
    return encounterTargetId !== null && R.pool(POKEMON, S.state.caught, region, true).some(pokemon => pokemon.id === encounterTargetId);
  }
  function fieldMap() { return FieldWorld.build(region); }
  // 타일 배율: 화면 짧은 변 130px 마다 1배(2~4배, 정수). 지도가 화면보다 작아지지는 않게 한다. 거기에 확대·축소 단계를 더한다.
  function tileScale(width, height) {
    const side = FieldWorld.SIZE * FieldWorld.TILE;
    const base = Math.max(clamp(Math.round(Math.min(width, height) / 130), 2, 4), Math.ceil(Math.max(width, height) / side));
    return Math.max(1, base + fieldZoom);
  }
  // 지도 확대·축소(2026-11-13 사용자 「맵 확대 축소」): 기기 타일 배율에 정수 단계(-1·0·+1·+2, 휴대폰 3배 기준 약 0.7·1·1.3·1.7배)를
  // 더한다. 도트가 고르게 보이도록 정수 배율만 쓴다. 두 손가락 벌리기·오므리기와 휠·ctrl+휠로만 바꾼다(화면 +/− 버튼은 사용자 지시로 뺐다).
  // 고른 단계는 이 기기에 기억한다(계정 무관).
  // 지도가 화면보다 작아져도(큰 모니터) 카메라는 트레이너를 가운데에 두고, 지도 밖은 그 지역 장식으로 채워 그린다.
  const ZOOM_KEY = 'pokemon-adventure:field-zoom';
  const ZOOM_MIN = -1, ZOOM_MAX = 2;
  let fieldZoom = clamp(Math.round(Number(readLocal(ZOOM_KEY)) || 0), ZOOM_MIN, ZOOM_MAX);
  function setZoom(next) {
    const step = clamp(next, ZOOM_MIN, ZOOM_MAX);
    if (step === fieldZoom) return false;
    fieldZoom = step;
    writeLocal(ZOOM_KEY, String(step));
    // 바꾼 배율에서도 트레이너가 화면 가운데에 오게 카메라를 다시 둔다.
    if (field) {
      const canvas = document.querySelector('#field-canvas');
      const view = fieldView(canvas?.clientWidth || window.innerWidth || 1, canvas?.clientHeight || window.innerHeight || 1);
      field.camera = centeredCamera(view);
      field.framed = view.width + 'x' + view.height;
    }
    return true;
  }
  function fieldView(width, height) {
    const scale = tileScale(width, height);
    const size = FieldWorld.SIZE * FieldWorld.TILE * scale;
    return { size, scale, width, height, w: width / size, h: height / size };
  }
  // 도트 한 칸(16px)이 화면에서 차지하는 크기로 트레이너(몸 높이)·볼·동행 크기를 정한다.
  function actorSizes(view) {
    const tile = FieldWorld.TILE * view.scale;
    // 동행 도트는 지도 타일 배율(확대·축소 단계 포함)을 기준으로 그린다(2026-11-13 사용자 「필드 동행 배율」).
    // 포켓몬마다 몸통이 같은 크기가 되게 배율을 고른다(companionShape, 2026-11-14 「다 같은 크기로해」).
    // companionLine: 동행 선 높이(px). 세로 폰처럼 좁아 동행 셋이 안 들어가면 그만큼만 낮춘다(fittedCompanionLine).
    return { tile, trainer: trainerHeight(view.scale), ball: 12 * view.scale, companion: view.scale, companionLine: fittedCompanionLine(view, tile) };
  }
  // 노치·홈 막대 안쪽 여백(px). 필드 안의 숨은 요소에 tokens.css 의 --safe-* 를 padding 으로 걸어 읽는다.
  function safeInsets(width, height) {
    const key = width + 'x' + height;
    if (safeInsetCache.key === key) return safeInsetCache.value;
    const probe = document.querySelector('.field-safe-probe');
    if (!probe || !window.getComputedStyle) return NO_INSETS;
    const style = getComputedStyle(probe);
    const value = { top: parseFloat(style.paddingTop) || 0, right: parseFloat(style.paddingRight) || 0, bottom: parseFloat(style.paddingBottom) || 0, left: parseFloat(style.paddingLeft) || 0 };
    safeInsetCache = { key, value };
    return value;
  }
  // 위쪽 모서리 버튼 줄 높이(px): tokens.css 의 --gap-s(8) + --touch(52) + 여유 6.
  const HUD_HEIGHT = 66;
  // 발이 지도 가장자리에 너무 붙으면 카메라가 지도 끝에 멈춘 상태에서 트레이너가 화면(노치 포함) 밖으로 잘리거나
  // 위쪽 버튼 줄 밑에 가린다. 그만큼 띄운다.
  function walkMargin(view, sizes, insets) {
    return {
      left: (insets.left + sizes.tile * .5) / view.size,
      right: (insets.right + sizes.tile * .5) / view.size,
      top: (insets.top + HUD_HEIGHT + sizes.trainer) / view.size,
      bottom: (insets.bottom + 14) / view.size,
    };
  }
  // 카메라는 늘 트레이너를 화면 가운데에 둔다(2026-11-13 사용자 「지우가 항상 가운데, 이동하려고 누를 자리가 너무 작다」).
  // 지도 끝에 서도 멈추지 않고, 화면에 보이는 지도 밖은 그 지역 장식(숲·바위·바다, field-map.js beyond)으로 채워 그린다.
  // 걸을 수 있는 범위는 그대로이고, 지도 밖을 누르면 그쪽의 가장 가까운 걸을 수 있는 곳으로 걷는다(walkTargetAt).
  function centeredCamera(view) { return { x: field.player.x - view.w / 2, y: field.player.y - view.h / 2 }; }
  function followCamera(view, ratio) {
    const goal = centeredCamera(view);
    field.camera = { x: field.camera.x + (goal.x - field.camera.x) * ratio, y: field.camera.y + (goal.y - field.camera.y) * ratio };
  }
  function frameStart(view) {
    field.camera = centeredCamera(view);
    field.framed = view.width + 'x' + view.height;
  }
  const FIELD_TOP_HUD = '.topbar button, .field-place, .play-limit-status';
  // 볼 단추와 출구 이름에는 위쪽 버튼·표시와 미니맵 둘레에 16px 여유를 준다.
  let hudCache = { key: '', rects: [] };
  function hudRects(view) {
    const key = view.width + 'x' + view.height + ':' + region + ':' + playLimitStatus?.hidden;
    if (hudCache.key === key) return hudCache.rects;
    const rects = [];
    if (!window.getComputedStyle) return rects;
    for (const node of document.querySelectorAll(FIELD_TOP_HUD + ', .field-mini')) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      rects.push({ left: box.left - 16, top: box.top - 16, right: box.right + 16, bottom: box.bottom + 16 });
    }
    if (document.querySelector('.field-place')) hudCache = { key, rects };
    return rects;
  }
  // 볼 단추(--touch 정사각, 볼 그림 가운데 기준)가 버튼 자리와 겹치는지. point 는 지도 좌표.
  function ballUnderHud(view, sizes, point, rects) {
    const half = field.ballHalf || 26;
    const x = (point.x - field.camera.x) * view.size, y = (point.y - field.camera.y) * view.size - sizes.tile / 2;
    return rects.some(rect => x + half > rect.left && x - half < rect.right && y + half > rect.top && y - half < rect.bottom);
  }
  // 볼 단추(누르는 영역 전체)가 화면과 노치·홈 막대 안쪽(safe-area)에 다 들어오는지. point 는 지도 좌표.
  function ballOnScreen(view, sizes, point, insets) {
    const half = field.ballHalf || 26;
    const x = (point.x - field.camera.x) * view.size, y = (point.y - field.camera.y) * view.size - sizes.tile / 2;
    return x - half >= insets.left && x + half <= view.width - insets.right && y - half >= insets.top && y + half <= view.height - insets.bottom;
  }
  // 새 볼은 보이는 화면 안(위쪽 버튼 줄·이름표와 가장자리는 빼고), 걸을 수 있고 나무·지붕·높은 풀에 가리지 않는 곳,
  // 트레이너와 떨어진 자리에 놓는다.
  // 처음 볼 하나(inView)는 지금 보이는 화면 안에, 나머지와 다시 생기는 볼은 지도 전체에 서로·트레이너와 멀리 고루 놓는다
  // (2026-11-13 사용자: 볼이 처음에 가운데만 나온다). 지도 쪽은 후보 여러 개 중 가장 외딴 곳을 고른다(best-candidate).
  function placeBallOnMap(ball, view, margin, sizes) {
    const map = ball.water ? fieldMap().openWaterMap : fieldMap();
    const edge = 2 / FieldWorld.SIZE;
    const others = field.balls.filter(other => other !== ball && Number.isFinite(other.x));
    const far = point => Math.min(Math.hypot(point.x - field.player.x, point.y - field.player.y) * 1.2, ...others.map(other => Math.hypot(point.x - other.x, point.y - other.y)));
    let spot = null, best = -1;
    for (let tries = 0; tries < 16; tries++) {
      const point = FieldWorld.randomWalkable(map, [edge, edge, 1 - edge, 1 - edge], margin);
      if (!point || FieldWorld.isCovered(map, point)) continue;
      const score = far(point);
      if (score > best) { best = score; spot = point; }
    }
    if (!spot) { placeBall(ball, view, margin, NO_INSETS, sizes); return; }
    Object.assign(ball, { x: spot.x, y: spot.y, heading: Math.random() * Math.PI * 2, turn: 1 + Math.random() * 2, roll: 0, spawn: 0, seen: false });
  }
  // covers: 볼을 가리는 자리(화면 px 사각형, 위쪽 버튼 말고 트레이너·동행·말풍선). 찾는 금색 볼만 넘긴다.
  function placeBall(ball, view, margin, insets, sizes, covers = []) {
    const map = fieldMap();
    const size = view.size;
    // 보이는 화면 안쪽(지도 밖이 보이면 지도 안으로 줄인다).
    const edge = 2 / FieldWorld.SIZE;
    const box = [
      Math.max(edge, field.camera.x + (insets.left + 32) / size),
      Math.max(edge, field.camera.y + (insets.top + HUD_HEIGHT + 6 + sizes.ball) / size),
      Math.min(1 - edge, field.camera.x + view.w - (insets.right + 32) / size),
      Math.min(1 - edge, field.camera.y + view.h - (insets.bottom + 24) / size),
    ];
    const hud = hudRects(view), rects = [...hud, ...covers];
    let spot = null;
    for (let tries = 0; tries < 12 && !spot; tries++) {
      const point = FieldWorld.randomWalkable(map, box, margin);
      if (!point || ballUnderHud(view, sizes, point, rects) || !ballOnScreen(view, sizes, point, insets)) continue;
      if (Math.hypot((point.x - field.player.x) * size, (point.y - field.player.y) * size) > sizes.tile * 2.5) spot = point;
    }
    // 낮은 화면·크게 확대한 화면에서 못 찾으면 보이는 칸을 모두 훑어 트레이너와 가장 먼 칸에.
    if (!spot) spot = farthestVisibleSpot(map, view, margin, insets, sizes, hud);
    if (!spot) spot = FieldWorld.nearestWalkable(map, { x: field.player.x + sizes.tile * 3 / size, y: field.player.y }, margin);
    Object.assign(ball, { x: spot.x, y: spot.y, heading: Math.random() * Math.PI * 2, turn: 1 + Math.random() * 2, roll: 0, spawn: 0, seen: false });
  }
  function farthestVisibleSpot(map, view, margin, insets, sizes, rects) {
    let spot = null, best = 0;
    for (let cell = 0; cell < map.size * map.size; cell++) {
      const point = { x: (cell % map.size + .5) / map.size, y: (Math.floor(cell / map.size) + .5) / map.size };
      if (!FieldWorld.isWalkable(map, point, margin) || FieldWorld.isCovered(map, point) || FieldWorld.isTallGrass(map, point) || FieldWorld.exitAt(map, point)) continue;
      if (!ballOnScreen(view, sizes, point, insets) || ballUnderHud(view, sizes, point, rects)) continue;
      const distance = Math.hypot(point.x - field.player.x, point.y - field.player.y);
      if (distance > best) { best = distance; spot = point; }
    }
    return spot;
  }
  // 트레이너 머리 위 말풍선 자리와, 트레이너부터 줄지어 선 동행까지의 자리(화면 px). 여기에 놓은 볼은 가려서 안 보인다.
  const SAY_HALF_WIDTH = 150, SAY_HEIGHT = 100;
  function crowdRects(view, sizes) {
    const toScreen = point => ({ x: (point.x - field.camera.x) * view.size, y: (point.y - field.camera.y) * view.size });
    const player = toScreen(field.player);
    const followers = field.followers.filter(Boolean);
    // 막 들어온 필드는 동행이 아직 없고, 걸어온 길(history) 첫 점까지 줄지어 선다.
    const line = [player, ...(followers.length ? followers : [field.history[0]]).map(toScreen)];
    const xs = line.map(point => point.x), ys = line.map(point => point.y);
    return [
      { left: player.x - SAY_HALF_WIDTH, right: player.x + SAY_HALF_WIDTH, top: player.y - sizes.trainer - SAY_HEIGHT, bottom: player.y },
      { left: Math.min(...xs) - sizes.tile, right: Math.max(...xs) + sizes.tile, top: Math.min(...ys) - sizes.tile * 2.5, bottom: Math.max(...ys) },
    ];
  }
  // 도감에서 찾으러 온 희귀·전설(huntingGold): 첫 볼을 금색으로, 나머지는 빨간색으로 둔다. 첫 볼은 바다에서도 늘 땅에 있다(물 위 볼은 마지막).
  // 필드 화면을 그릴 때마다(도착·배틀 뒤·도감에서 돌아올 때) 부른다. 다 찾았거나 여기 안 나오면 그 볼은 원래 확률로 돌아간다.
  function settleHuntColors() {
    const hunting = huntingGold();
    if (hunting) field.balls.forEach((ball, index) => { ball.gold = index === 0; });
    else if (field.hunting && field.balls[0]) field.balls[0].gold = Math.random() < goldChance();
    field.hunting = hunting;
  }
  // 금색 볼이 화면 밖이거나 높은 풀·버튼·말풍선·동행에 가리면 보이는 자리로 옮긴다. 필드 화면을 그린 뒤라 버튼·미니맵 자리를 잴 수 있다.
  function showHuntBall(canvas) {
    if (!field.hunting) return;
    const view = fieldView(canvas.clientWidth || window.innerWidth || 1, canvas.clientHeight || window.innerHeight || 1);
    const sizes = actorSizes(view), insets = safeInsets(view.width, view.height);
    frameStart(view);
    const ball = field.balls[0], covers = crowdRects(view, sizes);
    if (ballOnScreen(view, sizes, ball, insets) && !FieldWorld.isTallGrass(fieldMap(), ball) && !ballUnderHud(view, sizes, ball, [...hudRects(view), ...covers])) return;
    placeBall(ball, view, walkMargin(view, sizes, insets), insets, sizes, covers);
  }
  // 이 지역에서 만날 새 포켓몬이 없으면(지역 카드의 「새 포켓몬 0마리」) 볼을 두지 않고 다른 곳으로 가자고 말한다(2026-12-25).
  function regionCleared() { return !R.pool(POKEMON, S.state.caught, region, false).length; }
  // from: 출구로 넘어왔으면 떠나온 지역. 그 지역으로 돌아가는 출구 앞에서 지도 안쪽을 보고 선다.
  function createField(from = null) {
    const view = fieldView(window.innerWidth || 1, window.innerHeight || 1);
    const sizes = actorSizes(view);
    const map = fieldMap();
    const gate = from ? FieldWorld.exitTo(map, from) : null;
    const start = gate ? gate.arrival : map.start;
    // 동행이 처음부터 트레이너 옆에 줄지어 서도록 열린 칸 수에 맞춰 걸어온 길을 깔아 둔다.
    // 아래쪽·아치 안쪽 길로 깔면 동행이 트레이너 머리 위나 발 위로 겹쳐 서고 말풍선·가방 그림에 가렸다(2026-11-14 플레이테스트).
    // 출구 도착도 같다 — 출구 앞 칸은 길 한 칸 폭이라 위아래는 아치지만 옆은 열려 있다.
    const trailTiles = R.companionCapacity(S.state.caught) * 2;
    const lineOpen = side => Array.from({ length: trailTiles }, (_, index) => index + 1).every(step => FieldWorld.isWalkable(map, { x: start.x + side * step / FieldWorld.SIZE, y: start.y }));
    const lineSide = lineOpen(-1) || !lineOpen(1) ? -1 : 1;
    const trail = { x: start.x + lineSide * trailTiles / FieldWorld.SIZE, y: start.y };
    field = {
      player: { x: start.x, y: start.y, direction: gate?.arrival.direction || 'front' }, camera: { x: 0, y: 0 },
      target: null, chase: null, drag: null, marker: null, moving: false, stuck: 0, time: 0, cooldown: 0,
      history: [trail, { x: start.x, y: start.y }], followers: [], freshEntry: true, dust: [], dustTimer: 0,
      hint: fieldHintShown ? 0 : 2, intro: true, greeted: false, say: null, lastLine: '', goldSaidAt: -99,
      // 배(바다 지역): 부두 끝에 매여 있다가 닿으면 탄다. 탄 상태는 이 필드(지역)에서만이고 저장하지 않는다. boatCall: 배를 눌러 걸어가는 자리.
      boat: map.boat ? { x: map.boat.x, y: map.boat.y, direction: 'right' } : null, riding: false, boatReady: true, boatCall: null,
    };
    fieldHintShown = true;
    // 동행 도트 그림(걷기·서 있기)을 미리 불러 둔다. 걷기 시작할 때 그림이 늦게 와 3D 그림이 잠깐 보이던 것을 막는다.
    for (const id of partyIds()) for (const motion of ['walk', 'idle']) { const source = window.PokemonAssets.sprite(window.FIELD_SPRITES?.[id]?.[motion]); if (source) spriteImage(source); }
    frameStart(view);
    // 2번째 볼만 금색이 될 수 있다(빨간 볼은 늘 하나 이상).
    // 배가 있는 지역(바다)은 마지막 볼이 물 위에 둥실 떠 있다(배를 타야 닿는다).
    const count = ballCount(view);
    field.balls = Array.from({ length: count }, (_, index) => ({ gold: index % 2 === 1 && Math.random() < goldChance(), water: Boolean(map.boat) && index === count - 1 }));
    // 노치·홈 막대 여백: 출구로 넘어올 때는 지난 필드 화면에서 잰 값이 있어 그대로 쓴다(없으면 0 — 첫 프레임에 걸을 수 있는 곳으로 옮겨진다).
    // 0 으로만 두면 노치 기기에서 위쪽 여백 안(걸을 수 없는 띠)에 볼이 놓인 채 전환 중(필드 멈춤)에 보일 수 있었다(2026-11-13 바다 → 사막).
    const insets = safeInsets(view.width, view.height), margin = walkMargin(view, sizes, insets);
    field.balls.forEach((ball, index) => index === 0 ? placeBall(ball, view, margin, insets, sizes) : placeBallOnMap(ball, view, margin, sizes));
  }
  // 화면을 누른 자리(캔버스 안 px)를 지도 좌표로. 걸을 수 없는 곳이면 가장 가까운 걸을 수 있는 점.
  // 누른 자리(지도 좌표, 걸을 수 있는지와 상관없이)와 그때의 걷기 여백.
  function tapPoint(canvas, clientX, clientY) {
    // 줌아웃(transform) 중에도 맞도록 화면에 보이는 크기와 레이아웃 크기의 비율로 바꾼다.
    const bounds = canvas.getBoundingClientRect();
    const width = canvas.clientWidth || bounds.width, height = canvas.clientHeight || bounds.height;
    const view = fieldView(width, height);
    const margin = walkMargin(view, actorSizes(view), safeInsets(width, height));
    const x = (clientX - bounds.left) / (bounds.width || 1) * width, y = (clientY - bounds.top) / (bounds.height || 1) * height;
    return { point: { x: field.camera.x + x / view.size, y: field.camera.y + y / view.size }, margin };
  }
  function walkTargetAt(canvas, clientX, clientY) {
    const { point, margin } = tapPoint(canvas, clientX, clientY);
    const map = fieldMap();
    // 배를 탄 채 물을 누르면 그 물 위로(바위면 그 곁), 땅을 누르면 그쪽 땅으로(물가에 닿으면 내린다).
    if (field.riding && !FieldWorld.isWalkable(map, point, margin) && waterAt(map, point)) return FieldWorld.nearestWalkable(map.waterMap, point, margin);
    return FieldWorld.nearestWalkable(map, point, margin);
  }
  function waterAt(map, point) {
    const x = Math.floor(point.x * map.size), y = Math.floor(point.y * map.size);
    return x >= 0 && y >= 0 && x < map.size && y < map.size && Boolean(map.water[y * map.size + x]);
  }
  // 걷는 동안 배 그림(몸통 사각형) 위를 누르면: 누른 곳(물)에서 가장 가까운 땅이 아니라 배와 가장 가까운 땅·부두 자리. 그 자리를 field.boatCall
  // 로도 두어 닿으면 탄다(updateBoat). 배가 아니면 null.
  function boatCallAt(canvas, clientX, clientY) {
    if (!field.boat || field.riding) return null;
    const { point, margin } = tapPoint(canvas, clientX, clientY);
    return FieldWorld.boatGap(field.boat, point) > 0 ? null : FieldWorld.boardingSpot(fieldMap(), field.boat, margin);
  }
  function chaseBall(index) {
    field.chase = index;
    field.target = null;
    field.hint = 0;
  }
  // ---------- 배(바다 지역, 2026-11-13 사용자 「부두랑 배 타기」) ----------
  // 배 몸통(FieldWorld.BOAT_BODY, 큰 배 그림의 불투명 사각형)에서 BOARD_REACH 칸 안으로 다가가면 탄다. 탄 동안은 물 위만 다니고(moveTrainer),
  // 뱃머리가 땅·부두에 닿으면 그 앞으로 내린다. 내린 뒤에는 몸통에서 BOARD_READY 칸 넘게 한 번 떨어져야 다가가서 다시 탄다(내리자마자
  // 다시 타지 않게 — 내린 자리는 몸통에 붙어 있다). 배 그림을 누르면(boatCallAt) 배와 가장 가까운 땅·부두 자리까지 걸어가 바로 탄다
  // (아이가 배를 골랐으니 떨어졌는지는 보지 않는다). 동행은 함께 타서 배 칸에 앉고(seatCompanions, 2026-11-14), 내리면 끈 따라오기로
  // 땅까지 건너온다. 지역을 떠나면(새 필드) 배는 부두 끝으로 돌아가고 탄 상태는 끝난다.
  // 2026-11-14 「배를 내려가니 다시 안 타지네. 모래사장 쪽에서 내렸거든」: 전에는 배 가운데에서 2.3칸 안이면 타고 3.3칸 넘게 떨어져야
  // 다시 탈 준비였다. 모래사장 물가에 내리면 트레이너는 배 가운데에서 1.84~1.91칸이라, 배를 누르면 그 물가 자리로만 걸어가고
  // (누른 곳에서 가장 가까운 땅) 모래 안쪽 1칸·물가 따라 2칸쯤 걸었다 와서는 준비가 안 돼 가만히 서 있었다.
  // 칸: 몸통 왼쪽 끝(x 33.6)이 부두 끝(x 34)에 6도트 걸쳐 있어 부두 끝 칸에서 x 33.1 을 지나면 탄다(전 2.3칸 규칙은 33.2~33.3).
  // 다시 탈 준비는 떨어지는 폭이 전과 같은 1칸(2.3 → 3.3 처럼 0.5 → 1.5).
  const BOARD_REACH = .5, BOARD_READY = BOARD_REACH + 1;
  function updateBoat() {
    const boat = field.boat;
    if (!boat) return;
    // 배는 늘 가로 모습이라 뱃머리 쪽(direction)은 왼쪽·오른쪽으로 갈 때만 바뀐다(위·아래로 가면 앞 쪽 그대로 — 앉는 칸 앞뒤).
    if (field.riding) {
      boat.x = field.player.x;
      boat.y = field.player.y;
      if (field.player.direction === 'left' || field.player.direction === 'right') boat.direction = field.player.direction;
      return;
    }
    const gap = FieldWorld.boatGap(boat, field.player);
    // 배를 눌러 걸어가는 중: 몸통 가까이 오거나 그 자리에 닿으면 탄다. 다른 곳을 누르거나 방향키·볼 쫓기로 목적지가 바뀌면 끝.
    const call = field.boatCall;
    if (call) {
      if (gap < BOARD_REACH || Math.hypot(field.player.x - call.x, field.player.y - call.y) * FieldWorld.SIZE < .2) { boardBoat(); return; }
      if (field.target !== call) field.boatCall = null;
    }
    if (!field.boatReady) { field.boatReady = gap > BOARD_READY; return; }
    if (gap < BOARD_REACH) boardBoat();
  }
  function boardBoat() {
    field.riding = true;
    field.player.x = field.boat.x;
    field.player.y = field.boat.y;
    field.target = null; field.chase = null; field.path = null; field.pathKey = ''; field.boatCall = null;
    field.boatReady = false;
    fieldSay('boat');
  }
  function leaveBoat(spot) {
    const map = fieldMap();
    field.riding = false;
    field.boat.x = field.player.x;
    field.boat.y = field.player.y;
    field.player.x = spot.x;
    field.player.y = spot.y;
    field.path = null; field.pathKey = ''; field.boatCall = null;
    field.boatReady = false;
    pushOffShore(map);
    // 걸어온 길을 새로: 내린 자리에서 배 반대쪽(땅 안쪽) 1.5칸을 걸어온 것처럼. 배에 앉아 있던 동행은 땅에 닿을 때까지 트레이너 쪽으로
    // 곧장 건너온다(aboard, updateCompanions).
    const unit = 1.5 / FieldWorld.SIZE;
    const away = [[unit, 0], [-unit, 0], [0, unit], [0, -unit]].map(([dx, dy]) => ({ x: spot.x + dx, y: spot.y + dy }))
      .filter(point => FieldWorld.isWalkable(map, point))
      .sort((a, b) => Math.hypot(b.x - field.boat.x, b.y - field.boat.y) - Math.hypot(a.x - field.boat.x, a.y - field.boat.y))[0];
    field.history = [away || { x: spot.x, y: spot.y }, { x: spot.x, y: spot.y }];
    for (const state of field.followers) if (state) state.aboard = true;
  }
  // 내릴 때는 가는 쪽 뱃머리만 보므로(moveTrainer) 물가를 따라 가다 내리면 큰 배 옆이 땅·부두에 걸쳐 있다. 네 방향 끝(BOAT_HALF 에서
  // 3도트 안쪽 — 부두에 매인 배처럼 끝만 살짝 걸치는 건 둔다)이 땅이 아닐 때까지 배를 한 도트씩 물 쪽으로 밀고(배 가운데는 물 위로만),
  // 앉아 있던 동행도 같이 옮겨 배에서 건너오게 한다.
  function pushOffShore(map) {
    const boat = field.boat, dot = mapDot(), from = { x: boat.x, y: boat.y };
    for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let pushed = 0; pushed < BOAT_HALF.x; pushed++) {
        const tip = { x: boat.x + ex * (BOAT_HALF.x - 3) * dot, y: boat.y + ey * (BOAT_HALF.y - 3) * dot };
        const back = { x: boat.x - ex * dot, y: boat.y - ey * dot };
        if (!FieldWorld.isWalkable(map, tip) || !FieldWorld.isSailable(map, back)) break;
        boat.x = back.x;
        boat.y = back.y;
      }
    }
    for (const state of field.followers) if (state) { state.x += boat.x - from.x; state.y += boat.y - from.y; }
  }
  // 출구 칸에 닿으면 그 지역으로 넘어간다(지역 고르기와 같은 출발 인사·장면 전환). 지역·필드는 화면이 다 덮인 뒤(중간)에 바꾼다.
  // 전환 중에는 SceneFX.active 라 필드가 멈춰 다시 닿지 않는다.
  function leaveBy(exit) {
    const from = region;
    field.target = null;
    field.chase = null;
    field.drag = null;
    keys.clear();
    const arrive = () => { region = exit.to; createField(from); setScreen('field'); };
    if (!window.SceneFX) { arrive(); return; }
    void SceneFX.travel({ kind: 'travel', title: line('depart', { place: R.REGIONS[exit.to].name }), onMidpoint: arrive });
  }
  // ---------- 필드 말풍선 ----------
  // 짧은 한마디를 트레이너 머리 위에 잠깐 띄운다. 같은 상황에서도 매번 다른 말(바로 앞과 같은 말은 피한다).
  const FIELD_LINES = {
    enter: {
      forest: ['풀숲에 누가 숨어 있을까?', '숲 냄새가 상쾌해!', '바스락! 무슨 소리지?', '나무 사이를 살펴보자!', '시냇물 소리가 들려!'],
      city: ['광장이 북적북적해!', '분수 옆에 누가 있을까?', '골목골목 찾아보자!', '오늘은 누구를 만날까?', '반짝 도시에 왔어!'],
      desert: ['모래가 따끈따끈해!', '오아시스까지 가 볼까?', '선인장 뒤를 살펴보자!', '바위 틈에 누가 있을까?', '모래바람 조심!'],
      sea: ['파도 소리가 좋아!', '부두 끝까지 가 볼까?', '모래사장에 발자국 꾹!', '바닷가 친구를 찾아보자!', '물가를 살펴보자!'],
    },
    gold: ['반짝! 금색 볼이다!', '저기 금색 볼이 있어!', '특별한 볼을 찾았어!', '금색 볼, 잡으러 가자!', '와, 반짝반짝 빛나!'],
    boat: ['배를 타고 출발!', '출렁출렁, 바다로 가자!', '물 위 친구를 찾아보자!', '꽉 잡아, 출발!'],
    done: ['다 만났어! 다른 곳에 가 보자!', '모두 만났네! 다른 지역에 가 보자!'],
  };
  function fieldSay(kind) {
    if (!field) return;
    const pool = kind === 'enter' ? FIELD_LINES.enter[region] || FIELD_LINES.enter.forest : FIELD_LINES[kind];
    if (!pool?.length) return;
    const choices = pool.length > 1 ? pool.filter(line => line !== field.lastLine) : pool;
    const line = choices[Math.floor(Math.random() * choices.length)] || pool[0];
    field.lastLine = line;
    field.say = { line, until: field.time + 2.4 };
    window.VoiceGuide?.say('field-' + kind, { say: line });
    const bubble = document.querySelector('.field-say');
    if (bubble) { bubble.textContent = line; bubble.hidden = false; bubble.classList.remove('is-popping'); void bubble.offsetWidth; bubble.classList.add('is-popping'); }
  }
  function fieldScreen() {
    // 다 잡아 볼을 치웠던 필드에 새 포켓몬이 열렸으면 다시 만든다.
    if (field && !field.balls.length && !regionCleared()) field = null;
    if (!field) createField();
    if (regionCleared()) { field.balls = []; field.chase = null; }
    field.ballHalf = 0;
    settleHuntColors();
    // 볼에 닿자마자 배틀 배경이 바로 보이도록 이 지역 배틀 배경(가로·세로)을 미리 읽어 둔다.
    for (const shape of ['landscape', 'portrait']) spriteImage('img/battle/bg-' + region + '-' + shape + '.webp');
    const ambient = window.AmbientScene?.field?.(region) || { world: '', weather: '' };
    const balls = field.balls.map((ball, index) => `<button class="field-ball-target" data-field-ball="${index}" data-gold="${ball.gold}" aria-label="${ball.gold ? '금색' : '빨간'} 몬스터볼까지 걸어가기"><span class="field-ball-body"><span class="field-ball-art"></span></span><span class="field-ball-sparkle"></span><span class="field-ball-sparkle"></span></button>`).join('');
    // 출구 아치 위의 갈 지역 이름(fieldFrame 이 자리를 옮긴다).
    const exitNames = fieldMap().exits.map((exit, index) => `<span class="field-exit-name" data-field-exit="${index}" hidden>${R.REGIONS[exit.to].name}</span>`).join('');
    // 새로 들어온 필드만 카메라가 살짝 물러나며(줌아웃) 시작한다. 배틀에서 돌아올 때는 그대로.
    const intro = field.intro ? ' data-intro="true"' : '';
    // 배틀에서 돌아왔을 때(새로 들어온 필드는 첫 말풍선 때 field-enter 안내).
    if (!field.intro) window.VoiceGuide?.say('fieldReturn');
    field.intro = false;
    main.innerHTML = `<section class="field-screen" data-region="${region}"${intro}><div class="field-wrap"><canvas id="field-canvas" class="field-canvas" tabindex="0" aria-label="${R.REGIONS[region].name} 지도. 누르거나 누른 채 움직이면 그쪽으로 걸어가고, 몬스터볼에 닿으면 포켓몬을 만나요. 위아래 끝의 돌 아치로 가면 다른 지역으로 가요."></canvas>${ambient.world}${balls}<span id="field-companion" class="field-companion" role="img" aria-label="대표 포켓몬" hidden></span><span id="field-companion-2" class="field-companion" role="img" aria-label="두 번째 동행 포켓몬" hidden></span>${R.companionCapacity(S.state.caught) > 2 ? '<span id="field-companion-3" class="field-companion" role="img" aria-label="세 번째 동행 포켓몬" hidden></span>' : ''}<canvas id="field-actor" class="field-actor" aria-hidden="true"></canvas><canvas id="field-over" class="field-over" aria-hidden="true"></canvas>${exitNames}${ambient.weather}<p class="field-say" role="status" hidden></p><span class="field-alert" aria-hidden="true" hidden><img src="img/yard/emote-exclaim.png" alt="" draggable="false"></span></div><p class="field-place">${R.REGIONS[region].name}</p><div class="field-mini" aria-hidden="true"><canvas class="field-mini-map"></canvas><canvas class="field-mini-dots"></canvas></div><span class="field-safe-probe" aria-hidden="true"></span></section>`;
    const canvas = main.querySelector('#field-canvas');
    const screenNode = main.querySelector('.field-screen');
    miniDrawn = '';
    // 두 손가락 벌리기·오므리기로 확대·축소. 두 번째 손가락이 닿으면 걷기를 멈추고, 손가락을 모두 뗄 때까지 걷기 입력을 막는다
    // (화면 전체에서 먼저 받아 지도·볼 단추로 가지 않게 한다). 거리가 1.25배 벌어지거나 0.8배로 좁아질 때마다 한 단계.
    const touches = new Map();
    let pinch = null;
    const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    screenNode.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2 && !pinch) {
        pinch = { distance: spread() };
        field.target = null; field.chase = null; field.drag = null; field.marker = null;
      }
      if (pinch) event.stopPropagation();
    }, true);
    screenNode.addEventListener('pointermove', event => {
      if (!touches.has(event.pointerId)) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!pinch) return;
      event.stopPropagation();
      if (touches.size < 2) return;
      const ratio = spread() / pinch.distance;
      if (ratio > 1.25 || ratio < .8) { setZoom(fieldZoom + (ratio > 1 ? 1 : -1)); pinch.distance = spread(); }
    }, true);
    const lift = event => {
      if (!touches.delete(event.pointerId)) return;
      if (pinch) { event.stopPropagation(); field.drag = null; }
      if (!touches.size) pinch = null;
    };
    screenNode.addEventListener('pointerup', lift, true);
    screenNode.addEventListener('pointercancel', lift, true);
    // 마우스 휠·트랙패드(두 손가락 오므리기는 ctrl+휠로 온다): 움직인 양을 모아 한 단계씩, 연달아 넘어가지 않게 잠깐 쉰다.
    const wheel = { sum: 0, at: 0, last: 0 };
    screenNode.addEventListener('wheel', event => {
      event.preventDefault();
      const now = performance.now();
      if (now - wheel.last > 300) wheel.sum = 0;
      wheel.last = now;
      wheel.sum += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      if (now - wheel.at < 250 || Math.abs(wheel.sum) < 40) return;
      setZoom(fieldZoom + (wheel.sum < 0 ? 1 : -1));
      wheel.sum = 0;
      wheel.at = now;
    }, { passive: false });
    // 톡 누르면 그곳으로, 누른 채 움직이면 손가락을 계속 따라 걷고, 떼면 그 자리까지 걷고 멈춘다.
    canvas.addEventListener('pointerdown', event => {
      // 트레이너 위를 눌러도 다른 곳과 같다: 누른 자리로 걷는다(2026-11-14 가방은 오른쪽 위 「가방」 버튼으로 옮김). 배를 탄 채면 물을 누르면
      // 그 물 위로, 바로 옆 부두·모래를 누르면(앉은 트레이너 둘레여도) 거기로 내린다(walkTargetAt).
      // 걷는 동안 배 그림을 누르면 배 곁 땅·부두로 걸어가 탄다(boatCallAt·updateBoat).
      field.boatCall = boatCallAt(canvas, event.clientX, event.clientY);
      field.target = field.boatCall || walkTargetAt(canvas, event.clientX, event.clientY);
      field.chase = null;
      field.drag = event.pointerId;
      field.hint = 0;
      field.marker = { x: field.target.x, y: field.target.y, age: 0 };
      canvas.setPointerCapture?.(event.pointerId);
      canvas.focus({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', event => {
      if (field.drag !== event.pointerId) return;
      field.boatCall = boatCallAt(canvas, event.clientX, event.clientY);
      field.target = field.boatCall || walkTargetAt(canvas, event.clientX, event.clientY);
    });
    const release = event => { if (field.drag === event.pointerId) field.drag = null; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    for (const ballButton of main.querySelectorAll('[data-field-ball]')) {
      ballButton.addEventListener('pointerdown', event => {
        event.preventDefault();
        chaseBall(Number(ballButton.dataset.fieldBall));
        canvas.focus({ preventScroll: true });
      });
      ballButton.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          chaseBall(Number(ballButton.dataset.fieldBall));
        }
      });
    }
    updateHeader();
    showHuntBall(canvas);
  }
  // 배틀 화면 상태(게임 규칙이 아니라 보이는 방식). 문제 팝업이 열렸는지, 문제 아래 힌트, 카메라 위치, 방금 잠근 보기,
  // 등장·잡았다·도망 순간의 한 줄.
  let battlePopup = false;
  let battleHint = '';
  let battleCamera = 'wide';
  let battleLastWrong = null;
  let battleCallout = '';
  // 공개 뒤 첫 문제 전 「어떻게 잡을까?」(공격하기·먹이 주기) 팝업이 떠 있는지. 고른 방법은 battle.method('attack'·'feed')에 둔다.
  let battleChoosing = false;
  // 시점(ms). 보기 표시 → 팝업 닫힘 → 장면 연출. AdventureMotion.feedback 의 타격 시점과 HP 막대가 함께 움직인다.
  // 2026-11-13 사용자: 전환이 너무 빨라 긴장감이 없다 → 고른 답을 오래 보이고, 카메라·타격·공개를 천천히.
  // 같은 날 「아직도 빨라 2배 느리게」: 연출(팝업 열고 닫기·카메라·공개·포획)을 1.5~2배로. 답을 누른 뒤 다음 문제까지
  // 기다리는 시간은 아이가 지루하지 않게 약 3.7초(표시 0.9 + 닫힘 0.5 + 공격 2.3)로 둔다.
  // 짝: css/battle-view.css 팝업 닫힘 .5s·카메라 1.3s, js/adventure-motion.js feedback 타격 0.76초.
  const ANSWER_MARK_MS = 900;
  // 따라 쓰기를 끝까지 맞게 써서 초록이 되면 「다 썼어요」 없이 바로 공격(2026-11-30 「다썼어요 안눌러도 초록 되면 바로 공격」).
  // 아이가 초록을 볼 틈: 초록 칸이 톡 튀는 gb-pop(.5s)이 끝나는 만큼.
  const TRACE_DONE_MARK_MS = 500;
  const POPUP_CLOSE_MS = 500;
  const CAMERA_MS = 1400;
  const HP_IMPACT_MS = 800;
  const ENCOUNTER_ALERT_MS = 750; // 필드 「!」가 떠 있는 시간
  const REVEAL_SUSPENSE_MS = 1200;
  const REVEAL_HOLD_MS = 1800;
  const RUN_AWAY_MS = 1400;
  const CAUGHT_READ_MS = 2600; // 카드 등장과 포켓몬 점프, 징글·울음소리 뒤에 읽는다.
  const CAUGHT_CRY_WAIT_MS = 2300; // 울음소리가 남았을 때 더 기다릴 최대 시간.
  const ENCOUNTER_READ_MS = 1700; // 그림자 만남 글이 뜨는 때(css/encounter-intro.css 1.6초)
  const ENCOUNTER_CRY_MS = 4300; // 글 읽기(2.5초 안팎)가 끝난 뒤
  const FALLBACK_HINTS = { math: '그림을 하나씩 세어 보자!', korean: '글자 모양을 천천히 다시 보자!', english: '그림을 보고 소리 내어 말해 보자!', creative: '문제를 한 번 더 천천히 읽어 보자!' };
  // 몬스터볼 그림은 여기 한 곳에서 정한다. Codex 새 그림(img/art/balls/*.png)이 있으면 CSS 변수(--gb-<이름>-art)로 바꿔 끼우고,
  // 없으면 battle-view.css 의 기본값(같은 새 그림 img/art/balls/ball-red.png·ball-gold.png)을 쓴다.
  const BALL_ART_DIR = 'img/art/balls/';
  // 흔들림 그림(ball-red-wiggle-*.png)은 쓰지 않는다: 같은 볼을 기울이는 흔들림이 맞다(css/battle-view.css --gb-turn, 2026-11-14 사용자).
  const BALL_ART = ['ball-red', 'ball-gold', 'ball-red-open', 'ball-gold-open', 'ball-shadow', 'ball-red-small'];
  function useBallArt() {
    if (typeof Image !== 'function' || !document.documentElement?.style) return;
    const apply = (name, source) => document.documentElement.style.setProperty(`--gb-${name}-art`, `url("${source}")`);
    // 첫 그림이 없으면 나머지도 아직 안 들어온 것으로 보고 더 묻지 않는다(콘솔 404 를 한 번만).
    const probe = new Image();
    probe.onload = () => {
      apply(BALL_ART[0], probe.src);
      for (const name of BALL_ART.slice(1)) { const image = new Image(); image.onload = () => apply(name, image.src); image.src = BALL_ART_DIR + name + '.png'; }
    };
    probe.src = BALL_ART_DIR + BALL_ART[0] + '.png';
  }
  useBallArt();
  // 배틀 멘트(목록은 battle-view.js 의 LINES 한 곳). 화면 모듈이 없을 때(시험 계측)는 빈 문장.
  // 우리 편 자리에 포켓몬 없이 트레이너만 있는 배틀(튜토리얼 첫 배틀). 이때는 공격 대신 열매로 마음을 연다.
  function trainerAlone() { return Boolean(document.querySelector('.go-battle .gb-trainer')); }
  // 그림자 정체 읽기: 울음소리가 끝난 뒤 말하고 끝날 때까지(최대 3초) 기다린다. 소리 꺼짐·말 못 함이면 바로 넘어간다. false 면 그사이 화면이 바뀌었다.
  async function revealSpeech(line, guard) {
    const crying = window.Sfx?.cryLeft?.() || 0;
    if (crying && (!await pause(crying, guard, true) || !guard())) return false;
    if (!window.VoiceGuide?.say('reveal', { text: line, guard })) return true;
    if (!await pause(250, guard, true) || !guard()) return false;
    for (let waited = 0; waited < 3000 && window.speechSynthesis?.speaking; waited += 100) {
      if (!await pause(100, guard, true) || !guard()) return false;
    }
    return true;
  }
  function battleLine(kind, name) { return window.BattleView?.line ? BattleView.line(kind, name) : ''; }
  function chooseEncounter(gold, types = null) {
    return R.choose(POKEMON, S.state.caught, region, gold, R.topDifficulty(S.state.settings), Math.random, types, encounterTargetId);
  }
  // tutorialPokemon: 튜토리얼 첫 배틀(필드 없이 정해 둔 포켓몬). 도망가지 않고(core.js) 그림자 팝업은 글 대신 보기가 차례로 톡톡 반짝여 누를 곳을 알려 준다.
  function encounter(gold, tutorialPokemon = null, picked = null) {
    if (enterPlayRest()) return;
    const selected = tutorialPokemon || picked || chooseEncounter(gold);
    if (!selected) {
      fieldSay('done');
      field.cooldown = 3;
      return;
    }
    getImage(selected.id);
    battle = R.newBattle(selected, gold);
    battle.tutorial = Boolean(tutorialPokemon);
    // 대표 포켓몬 없이 트레이너뿐인 배틀(튜토리얼 첫 배틀 포함)은 「어떻게 잡을까?」를 묻지 않고 늘 열매로 마음을 연다.
    // 상대 칸도 먹이 주기처럼 처음부터 「마음」 막대가 0 에서 차오르게(예전에는 열매를 던지는데 HP 가 줄었다, 2026-11-14). 연출·HP 규칙은 그대로.
    if (battle.tutorial || !POKEMON.some(p => p.id === S.state.companion)) battle.method = 'feed';
    battlePopup = false; battleHint = ''; battleLastWrong = null; battleCallout = ''; building = null;
    battleChoosing = false;
    // 발견 순간에는 카메라가 상대 쪽으로 당겨져 있다가, 그림자 소개가 끝나면 전경으로 물러난다.
    battleCamera = 'enemy';
    const decoys = R.shuffle(POKEMON.filter(p => p.id !== selected.id && p.gen <= Math.max(1, selected.gen))).slice(0, 3);
    nameOptions = R.shuffle([selected.name, ...decoys.map(p => p.name)]);
    for(const pokemon of [selected,...decoys])spriteImage(modelImagePath(pokemon.id));
    // 문제 수는 만난 포켓몬의 세대와 볼로 정한다. 최근에 낸 문제는 되도록 다시 내지 않는다.
    // 과목마다 그 과목 나이의 단계·난이도로 고른다(GameRules.learning).
    const plan = R.learning(S.state.settings);
    questions = QuestionBank.pick({ area: S.state.settings.area, difficulty: plan.difficulty, levels: plan.levels, mathStep: plan.mathStep, count: battle.total, exclude: recentQuestions(), recentPatterns: recentPatterns(), review: reviewQuestions(), canListen });
    rememberQuestions(questions.map(q => q.id));
    rememberPatterns(questions.map(QuestionBank.patternKey));
    sound('encounter');
    // 잡은 순간의 징글 Success3 를 미리 받아 둔다(2026-11-15, 잡았다 카드 동안은 음악 없이 이 징글 한 번).
    window.Sfx?.prepare?.('caught');
    const appeared=battle,owner=S.user?.name;
    const stillHere=()=>screen==='battle'&&battle===appeared&&!appeared.runningAway&&S.user?.name===owner;
    // 필드에서 만나면 먼저 트레이너 머리 위에 「!」가 톡 뜨고(「뜨든—」), 잠깐 뒤 번쩍·소용돌이 전환으로 배틀에 들어간다(2026-11-13 사용자).
    const alertMs = screen === 'field' && field && !tutorialPokemon && !motionPreference?.matches ? ENCOUNTER_ALERT_MS : 0;
    if (alertMs) { field.alertUntil = field.time + alertMs / 1000; keys.clear(); field.target = null; field.chase = null; field.drag = null; }
    const enterBattle = () => {
    if (alertMs && (screen !== 'field' || battle !== appeared || S.user?.name !== owner)) return;
    // 배틀에서 돌아왔을 때 「!」가 남지 않게(필드 시간은 배틀 동안 멈춰 있다, 2026-11-13 Aside QA).
    if (field) field.alertUntil = 0;
    // 울음소리는 그림자가 다 떠오른 순간(전환 1.24초 + 떠오름 1.8초 안팎)에.
    void travelTo('battle','battle','야생의 포켓몬을 발견했다!','',()=>{
      // 그림자 소개와 카메라가 물러나는 동안은 답을 받지 않는다(팝업도 아직 없다).
      busy=true;
      const intro=window.EncounterIntro?EncounterIntro.show({id:selected.id,region,gold,guard:stillHere}):Promise.resolve(true);
      // 그림자 글(1.6초에 뜸)을 읽어 주고, 읽기가 끝난 뒤 울음소리. 둘 다 그 뒤 문제 읽기와 겹치지 않는다(문제 팝업은 소개가 끝난 뒤).
      setTimeout(()=>{const message=document.querySelector('.encounter-intro p')?.textContent.trim();if(stillHere()&&message)readAloud('encounter-'+selected.id,message);},ENCOUNTER_READ_MS);
      setTimeout(()=>{if(stillHere())cry(selected.id);},ENCOUNTER_CRY_MS);
      void intro.then(async()=>{
        if(!stillHere())return;
        setCamera('wide');
        await pause(CAMERA_MS,stillHere);
        if(!stillHere())return;
        busy=false;
        openBattlePopup();
      });
    });
    };
    if (alertMs) setTimeout(enterBattle, alertMs); else enterBattle();
  }
  function currentQuestion() { return questions[battle.index]; }
  // 듣기 문제를 소리로 들려줄 수 있는지. 영어는 영어 음성, 한글(1.10.0)은 한국어 음성이 있어야 한다.
  function canListen(question) { return soundOn() && Boolean(question?.area === 'english' ? window.Narration?.englishVoice?.() : window.Narration?.voice?.()); }
  // 문제 창 제목(배틀·오늘의 연습·시작 진단 공통). 듣기 문제(question.listen, 영어·한글)는 들려줄 수 없으면 아예 내지 않는다
  // (QuestionBank.pick·placement 의 canListen). 문제를 고른 뒤에 소리가 꺼진 드문 경우(오늘의 연습 ☰ → 설정)에만 풀 수 있게 들을 말을 글자로 보인다 —
  // 가린 문제(QuestionBank.hidden 을 글자 수만큼)는 가린 자리에, 그 밖의 듣기 문제는 제목 뒤에.
  function questionHeading(question) {
    const heading = window.PokemonText ? PokemonText.questionPrompt(question.prompt, question.area) : question.prompt;
    if (!question.listen || canListen(question)) return heading;
    const hiddenWord = QuestionBank.hidden.repeat([...question.listen].length);
    return heading.includes(hiddenWord) ? heading.replace(hiddenWord, question.listen) : `${heading} ‘${question.listen}’`;
  }
  function readBattle(repeat = false) {
    if (!window.Narration || !battle) return false;
    const question = battle.phase === 'silhouette'
      ? { id: 'silhouette-' + battle.pokemon.id, prompt: '누구일까? 그림자를 보고 포켓몬을 골라 보자!', options: nameOptions }
      : battle.phase === 'question' ? currentQuestion() : null;
    if (!question) { Narration.cancel(); return false; }
    return readQuestion(question, repeat);
  }
  // 화면 글과 같은 말투(반말)로 읽는다. 읽는 문장(spoken)도 같은 다듬기를 거친다(배틀·시작 진단 공통).
  function readQuestion(question, repeat = false) {
    if (!window.Narration) return false;
    const tone = text => window.PokemonText && text ? PokemonText.questionPrompt(text, question.area) : text;
    // 이야기가 보이는 빈칸 셈은 이야기만 읽는다(식까지 읽으면 같은 말을 두 번 듣는다).
    const story = storyOf(question)?.join(' ');
    return Narration.read({ ...question, prompt: tone(question.prompt), spoken: story || tone(question.spoken) }, { repeat, enabled: soundOn() });
  }
  // 수학 나이 6세 이하에서는 덧셈·뺄셈에 세어 볼 그림 힌트(question.sum, js/learning-art.js sumHtml)를 그린다. 7세부터는 전과 같다.
  // 시작 진단은 저장된 나이가 아니라 지금 진단하는 나이(placementAge)로 가른다(lat.md/math-picture-hints-2026-12-13.md).
  const SUM_PICTURE_MAX_AGE = 6;
  function sumPictured(question) {
    if (!question?.sum) return false;
    return (question.placementAge ?? R.subjectAge(S.state.settings, 'math')) <= SUM_PICTURE_MAX_AGE;
  }
  // 6세 이하 빈칸 셈의 이야기 문장(questions.js blankStory). 그림 힌트가 보일 때만 같이 보이고 읽는다.
  const storyOf = question => sumPictured(question) && question.story || null;
  function countingPicture({ left, right, minus, versus, split }, question = currentQuestion()) {
    if (split) return LearningArt.splittingHtml({ left, right }, question);
    // 식의 왼쪽 수는 왼쪽에, 오른쪽 수는 오른쪽에 그린다(낱개 그림은 countingArt). 10개는 한 묶음(다섯 개씩 두 줄 상자), 나머지는 낱개다.
    // 빼기도 흐리게 하지 않는다. 낱개 크기(--ball)는 그린 뒤 fitCounting 이 팝업 그림 칸에 맞춘다.
    // versus: 크기 비교라 두 무더기 사이에 +·− 대신 빈 간격만 둔다.
    // split: 가르기. 왼쪽(떼어 놓은 수)은 색 테두리, 오른쪽(구할 수)은 점선 테두리 위에 ? 를 단다. 사이 기호 없음.
    const balls = count => '<i></i>'.repeat(count);
    const drawn = left + right;
    const size = drawn <= 20 ? 'large' : drawn <= 60 ? 'medium' : drawn <= 120 ? 'small' : 'tiny';
    const compact = size === 'small' || size === 'tiny';
    const block = count => {
      const packs = Math.floor(count / 10), ones = count % 10;
      // 큰 수는 묶음을 세 줄까지만 쌓아 그림 칸 높이를 넘지 않게 한다.
      const columns = compact ? Math.ceil(packs / 3) : Math.min(3, packs);
      const packHtml = packs ? `<span class="gb-count-packs" style="--columns:${columns}">${`<span class="gb-ten">${balls(10)}</span>`.repeat(packs)}</span>` : '';
      const onesHtml = ones ? `<span class="gb-count-ones" style="--columns:${Math.min(5, ones)}">${balls(ones)}</span>` : '';
      return `<span class="gb-count-block">${packHtml}${onesHtml}</span>`;
    };
    const between = split ? '' : versus ? '<b style="width:var(--ball)"></b>' : `<b>${minus ? '−' : '+'}</b>`;
    const leftHtml = split ? `<span class="gb-count-part">${block(left)}</span>` : block(left);
    const rightHtml = split ? `<span class="gb-count-part is-unknown"><b class="gb-count-mark">?</b>${block(right)}</span>` : block(right);
    // 낱개 그림: 문제마다 도트 포켓몬·낱말 그림 중 하나(문제 글이 몬스터볼을 말하면 몬스터볼). js/learning-art.js countingArt.
    const art = window.LearningArt?.countingArt?.(question);
    return `<div class="gb-count gb-count--${size}${art ? ' ' + art.className : ''}"${art ? ` style="${art.style}"` : ''} aria-hidden="true">${leftHtml}${right ? between + rightHtml : ''}</div>`;
  }
  // 학습 그림(그림판 한 칸) 또는 큰 글자(ㄱ·A 등).
  function visualPicture(visual) {
    const html = LearningArt.html(visual);
    const shape = html.includes('learning-vertical') ? ' is-vertical' : html.includes('learning-picture') ? '' : ' is-letter';
    const letterLength = shape === ' is-letter' ? ` style="--letter-length:${Math.max(1, [...visual].length)}"` : '';
    return `<div class="gb-visual${shape}"${letterLength}><span>${html}</span></div>`;
  }
  // 아이콘 + 짧은 글자 버튼. 아이콘은 공통 부품(.ui-icon .icon-이름).
  function battleButton(label, action, iconName, secondary = false, spoken = label) {
    return `<button class="gb-button${secondary ? ' is-secondary' : ''}" data-action="${action}" aria-label="${spoken}"><span class="ui-icon icon-${iconName}" aria-hidden="true"></span><span>${label}</span></button>`;
  }
  // options.scene: 팝업·버튼 없이 장면만(공격·피격 연출용). stay: 팝업을 다시 띄우는 효과 없이 내용만 바꿈.
  // hpDelay: HP 막대가 줄기 시작하는 시점. revealing: 공개 연출 직전이라 그림자를 유지.
  function battleScreen(options = {}) {
    const pokemon = battle.pokemon;
    const phase = battle.phase;
    // choosing: 문제 팝업 대신 「어떻게 잡을까?」 팝업(같은 자리). 그동안 문제는 그리지도 읽지도 않는다.
    const choosing = !options.scene && battlePopup && battleChoosing && phase === 'question';
    const popup = !options.scene && battlePopup && !choosing && ['silhouette', 'question'].includes(phase);
    let heading = '', story = null, controls = '', artwork = '', questionId = null, trace = false, build = false, area = '';
    if (phase === 'silhouette') {
      heading = '이 그림자는 누구일까?';
      artwork = `<img class="gb-art-silhouette" src="${modelImagePath(pokemon.id)}" alt="이름을 맞혀 볼 포켓몬 그림자" draggable="false">`;
      controls = answerButtons(nameOptions, true);
    } else if (phase === 'question' && !choosing) {
      const question = currentQuestion();
      questionId = question.id;
      area = question.area;
      heading = questionHeading(question);
      story = storyOf(question);
      build = Boolean(question.build);
      artwork = build ? buildArtwork(question) : sumPictured(question) ? LearningArt.sumHtml(question)
        : question.counting ? countingPicture(question.counting) : question.visual && question.visual !== question.trace ? visualPicture(question.visual) : '';
      trace = Boolean(question.trace);
      controls = build ? buildControls(question) : trace
        ? `<div class="gb-trace" data-guided="${guidedTrace(question.trace)}"><div class="gb-trace-box"><canvas class="gb-trace-pad" id="trace-canvas" aria-label="${escape(question.trace)} 따라 쓰기"></canvas></div><div class="gb-trace-buttons">${battleButton('한 획', 'undo-trace', 'undo', true, '한 획 지우기')}${battleButton('다 지우기', 'clear-trace', 'eraser', true)}${battleButton('다 썼어요', 'check-trace', 'done')}</div></div>`
        // 그림이 문제에 이미 있으면(그림 보고 낱말 고르기) 보기에 그림을 붙이면 답이 드러나므로 글자만.
        : answerButtons(question.options, false, !question.visual && !question.counting);
    } else if (phase === 'reveal' || phase === 'caught' || phase === 'fled') {
      heading = battleCallout;
      // 잡았다·도망 화면은 큰 버튼 하나만(도감은 필드 모서리 버튼으로 간다).
      // 튜토리얼 첫 포획 뒤에는 필드가 없으니 지역 고르기로 간다.
      if (phase !== 'reveal') controls = battle.tutorial ? battleButton('모험 떠나기', 'regions', 'map') + battleButton('처음 화면', 'tutorial-home', 'home', true) : battleButton('계속', 'back-field', 'map') + battleButton('다른 마을 가기', 'regions', 'map', true);
    }
    const companionId = S.state.companion;
    const companionPokemon = POKEMON.find(p => p.id === companionId);
    const previousOwnHp = Number(document.querySelector('.gb-hp--own')?.getAttribute?.('aria-valuenow'));
    const previousEnemyHp = Number(document.querySelector('.gb-hp--enemy')?.getAttribute?.('aria-valuenow'));
    // 먹이 주기의 마음 막대(.gb-hp--heart)도 같은 방식으로 차오른다. 공격 → 마음으로 바뀌는 순간은 막대 이름이 달라 움직이지 않는다.
    const previousHeart = Number(document.querySelector('.gb-hp--heart')?.getAttribute?.('aria-valuenow'));
    main.innerHTML = BattleView.render({
      battle, region, heading, story, controls, artwork, questionId, trace, build, popup, choosing, area, soundEnabled: soundOn(),
      hint: popup ? battleHint : '', stay: options.stay === true, scene: options.scene === true, revealing: options.revealing === true,
      camera: battleCamera, userName: S.user?.name || '트레이너', ambient: window.AmbientScene?.html(region) || '',
      companion: companionPokemon ? {id:companionId,name:companionPokemon.name,backUrl:modelImagePath(companionId, true)} : null
    });
    if (!motionPreference?.matches) {
      for (const [selector, previous] of [['.gb-hp--own',previousOwnHp],['.gb-hp--enemy',previousEnemyHp],['.gb-hp--heart',previousHeart]]) {
        const bar = document.querySelector(selector);
        const fill = bar?.querySelector?.('.gb-hp-fill');
        if (fill?.animate && Number.isFinite(previous)) {
          const maximum = Number(bar.getAttribute('aria-valuemax'));
          const current = Number(bar.getAttribute('aria-valuenow'));
          if (previous !== current) fill.animate([{transform:'scaleX(' + previous/maximum + ')'},{transform:'scaleX(' + current/maximum + ')'}], {duration:1100,delay:options.hpDelay||0,easing:'ease-out',fill:'backwards'});
        }
      }
    }
    // 획 순서 시범은 팝업이 새로 뜰 때(통통 커진 뒤)와 힌트와 함께 남는 오답 뒤(traceDemo)에만. 화면을 돌려 다시 그릴 때(stay)는 쓰던 것만 잇는다.
    if (popup && phase === 'question' && trace) traceWhenSettled(currentQuestion().trace, !options.stay || options.traceDemo === true);
    else { tracingPad?.destroy(); tracingPad = null; }
    observeCounting();
    // 튜토리얼 그림자 문제: 안내 글 대신 그림자가 두근거리고 보기 버튼이 차례로 톡톡 반짝인다(2026-11-13 사용자: 글로 말고 화면으로).
    if (popup && battle.tutorial && phase === 'silhouette') document.querySelector('.go-battle .gb-popup')?.classList?.add('gb-guide');
    // 피카츄 그림은 꼬리를 제외한 몸통 축을 가운데로 맞춘 투명 여백을 갖는다.
    // 꼬리까지 세는 무게 중심 보정을 또 하면 몸통이 다시 옆으로 밀린다.
    if (phase === 'caught' && Number(battle.pokemon.id) !== 25) centerByMass(document.querySelector('.go-battle .gb-result-pokemon'));
    // 문제는 팝업이 처음 뜰 때만 읽는다. 장면만 보일 때는 읽던 것을 멈춘다(선택 팝업은 음성 안내가 한마디 하므로 끊지 않는다).
    if (popup) { if (!options.stay) readBattle(); }
    else if (!choosing) window.Narration?.cancel();
    musicForScreen();
    updateHeader();
  }
  // showPokemon: 그림자 퀴즈(보기마다 3D 앞모습). withPictures: 모든 보기에 그림이 있을 때만 그림+낱말.
  // question·wrong: 지금 문제와 잠긴 오답(기본은 배틀, 시작 진단은 진단 문제·잠금 없음).
  function answerButtons(options, showPokemon = false, withPictures = false, question = currentQuestion(), wrong = battle?.wrong || []) {
    // 그림만 있는 보기(같다·다르다의 ‘pokemon:25#1’ 등)는 이름을 가린다.
    const pictureOnly = !showPokemon && options.every(option => window.LearningArt?.tokenPicture?.(option));
    // 문제에 그림이 이미 있으면 낱말 그림은 빼고, 도형 보기(‘빨간 세모’ 등)만 그림으로 고른다.
    // 단, 그림 줄 규칙 문제(‘사과, 바나나, ?’)는 줄에 보기 그림이 이미 보여 답을 알려 주지 않으니 보기도 그림으로.
    const pictureRow = !showPokemon && /, \?$/.test(question?.visual || '');
    const learned = showPokemon ? null : window.LearningArt?.optionPictures?.(options, { shapesOnly: !withPictures && !pictureRow }) || null;
    // 긴 글이나 그림과 이름을 함께 놓을 때는 줄바꿈과 그림을 위한 높이를 확보한다.
    const multiline = !pictureOnly && (showPokemon || learned || options.some(option => labelWidth(option) > 4.8));
    return `<div class="gb-answers${multiline ? ' gb-answers--multiline' : ''}">${options.map((option, index) => {
      const pokemon = showPokemon ? POKEMON.find(item => item.name === option) : null;
      const locked = wrong.includes(option);
      const picture = pokemon ? `<img class="gb-answer-picture" src="${modelImagePath(pokemon.id)}" alt="" draggable="false">`
        : learned ? `<img class="gb-answer-picture${LearningArt.isSmall(option) ? ' learning-small' : ''}" src="${learned[index]}" alt="" draggable="false">` : '';
      // 그림만 있는 보기도 값은 숨긴 글자로 남긴다(화면·읽기에는 안 나오고, 브라우저 시험이 보기 값으로 답을 찾는다).
      const label = `<span class="gb-answer-label${JAMO_ONLY.test(option) ? ' is-jamo' : ''}"${pictureOnly ? ' hidden' : ''}>${escape(option)}</span>`;
      // 화면에서 숨긴 번호는 다시 읽는 보기 순서·키보드 번호와 같다.
      return `<button class="gb-answer${locked && option === battleLastWrong ? ' just-locked' : ''}" data-answer="${index}" aria-keyshortcuts="${index + 1}"${pictureOnly ? ` aria-label="그림 ${index + 1}"` : ''}${locked || busy ? ' disabled' : ''}>` +
        `<span class="gb-answer-no" aria-hidden="true">${index + 1}</span><span class="gb-answer-content">${picture}${label}</span></button>`;
    }).join('')}</div>`;
  }
  // 자음·모음 하나(ㄱ·ㅏ 등 호환 자모)는 글꼴이 글자보다 훨씬 작게 그려서 따로 키운다.
  const JAMO_ONLY = /^[\u3131-\u318E]$/;
  // 글자 폭 어림(em): 한글·기호는 1, 영문·숫자는 0.6.
  function labelWidth(value) { return [...String(value)].reduce((sum, character) => sum + (/[\x20-\x7e]/.test(character) ? 0.6 : 1), 0); }
  // 팝업이 통통 튀며 커지는 동안에는 연습장 크기를 재지 않는다(작게 잰 크기로 글자를 그리지 않게). 다 커진 뒤에 만든다(시범도 그때부터).
  function traceWhenSettled(letter, demo = false) {
    tracingPad?.destroy(); tracingPad = null;
    const card = document.querySelector('.go-battle .gb-card');
    const running = card?.getAnimations?.() || [];
    if (!running.length) { setupTracing(letter, demo); return; }
    const canvas = document.querySelector('#trace-canvas');
    void Promise.all(running.map(animation => animation.finished.catch(() => {}))).then(() => {
      if (canvas?.isConnected && document.querySelector('#trace-canvas') === canvas) setupTracing(letter, demo);
    });
  }
  // 그림 상자 가운데가 아니라 포켓몬 몸(칠해진 부분)의 무게 중심이 칸 가운데에 오도록 옆으로 옮긴다.
  // 피카츄처럼 한쪽으로 긴 꼬리가 있으면 몸이 한쪽으로 쏠려 보이던 것(2026-11-13 사용자). 옮기는 폭은 칸 너비의 20%까지.
  function centerByMass(image) {
    if (!image || typeof document.createElement !== 'function') return;
    const apply = () => {
      const width = image.clientWidth, height = image.clientHeight, naturalWidth = image.naturalWidth, naturalHeight = image.naturalHeight;
      if (!width || !height || !naturalWidth || !naturalHeight) return;
      const canvas = document.createElement('canvas');
      const sample = 48;
      canvas.width = sample;
      canvas.height = Math.max(1, Math.round(sample * naturalHeight / naturalWidth));
      const context = canvas.getContext?.('2d', { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      let weighted = 0, total = 0;
      try {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index] < 40) continue;
          weighted += ((index - 3) / 4 % canvas.width + .5) * pixels[index];
          total += pixels[index];
        }
      } catch { return; }
      if (!total) return;
      const drawnWidth = naturalWidth * Math.min(width / naturalWidth, height / naturalHeight);
      const shift = clamp(drawnWidth * (.5 - weighted / total / canvas.width), -width * .2, width * .2);
      image.style.translate = `${Math.round(shift)}px 0`;
    };
    if (image.complete && image.naturalWidth) apply(); else image.addEventListener?.('load', apply, { once: true });
  }
  function setCamera(value) {
    battleCamera = value;
    const node = document.querySelector('.go-battle');
    if (node?.dataset) node.dataset.camera = value;
  }
  // 시간만 기다리는 단계. 화면·계정·전투가 바뀌거나 AdventureMotion.cancel()이 오면 false.
  // keepTime: 모션 줄이기에서도 멈춘 화면을 그만큼 보여 준다(움직임만 뺀다).
  function pause(milliseconds, guard, keepTime = false) {
    if (!window.AdventureMotion) return new Promise(resolve => setTimeout(() => resolve(guard()), milliseconds));
    return AdventureMotion.sequence([], { duration: milliseconds, guard, keepTime });
  }
  function openBattlePopup() {
    if (enterPlayRest()) return;
    // 배틀 중 창이 떠 있으면 창을 닫은 뒤에 띄운다(창 뒤에서 팝업이 뜨고 문제를 읽어 아이가 못 듣지 않게).
    if (deferBattleStep(openBattlePopup)) return;
    battlePopup = true;
    battleScreen();
  }
  function closeBattlePopup(guard) {
    battlePopup = false;
    const popup = document.querySelector('.go-battle .gb-popup');
    if (!popup?.classList || motionPreference?.matches) return Promise.resolve(guard());
    popup.classList.add('is-closing');
    return pause(POPUP_CLOSE_MS, guard);
  }
  // 셈 그림을 팝업 그림 칸에 꼭 맞춘다. 묶음을 몇 줄로 쌓을지(--columns)와 볼 하나 크기(--ball)를 바꿔 보며
  // 칸을 넘지 않는 가장 큰 볼을 고른다. 묶음 수는 그대로라 10개 한 묶음은 지켜진다.
  function fitCounting(art) {
    const picture = art.querySelector('.gb-count');
    const packs = [...picture.querySelectorAll('.gb-count-packs')];
    const most = Math.max(1, ...packs.map(node => node.children.length));
    const fits = () => picture.offsetWidth <= art.clientWidth && picture.offsetHeight <= art.clientHeight;
    const largest = () => {
      let small = 0, large = 64;
      for (let step = 0; step < 8; step++) {
        const size = (small + large) / 2;
        picture.style.setProperty('--ball', size + 'px');
        if (fits()) small = size; else large = size;
      }
      return Math.floor(small);
    };
    // 낱개는 항상 한 줄 최대5개: 7개는5+2다. 화면이 좁으면 배열 대신 그림 크기를 줄인다.
    const ones = [...picture.querySelectorAll('.gb-count-ones')];
    // 묶음과 낱개를 위아래(column)로 둘지 나란히(row)로 둘지도 고른다. 세로 폰의 큰 수 비교(37 vs 27)는 위아래가 훨씬 크다(2026-11-13 Aside QA).
    const mixed = [...picture.querySelectorAll('.gb-count-block')].some(node => node.children.length > 1);
    // 6세 이하 그림 힌트(.gb-sum)는 무더기를 식처럼 옆으로 늘어놓고, 위아래로 쌓아야 훨씬 클 때만(세로 폰의 세 수 계산 등) 쌓는다.
    const stacks = picture.classList.contains('gb-sum') ? ['row', 'column'] : [null];
    const STACK_GAIN = 1.15;
    const layout = ({ flow, columns, stack }) => {
      picture.dataset.flow = flow;
      if (stack) picture.dataset.stack = stack;
      for (const node of packs) node.style.setProperty('--columns', Math.min(columns, node.children.length));
      for (const node of ones) node.style.setProperty('--columns', Math.min(5, node.children.length));
    };
    let best = { size: 0, flow: 'column', columns: 1, stack: stacks[0] };
    for (const stack of stacks) {
      const needed = stack === 'column' ? best.size * STACK_GAIN : best.size;
      let found = null;
      for (const flow of mixed ? ['column', 'row'] : ['column']) {
        for (let columns = 1; columns <= Math.min(most, 5); columns++) {
          layout({ flow, columns, stack });
          const size = largest();
          if (size > (found ? found.size : needed)) found = { size, flow, columns, stack };
        }
      }
      if (found) best = found;
    }
    layout(best);
    picture.style.setProperty('--ball', best.size + 'px');
  }
  // 그림 칸만 본다. 문장 줄바꿈·글꼴 로드·회전으로 칸이 달라지면 배틀과 진단의 셈 그림을 다시 맞춘다.
  const countingResize = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(entries => {
    for (const { target } of entries) if (target.isConnected) fitCounting(target);
  }) : null;
  function observeCounting() {
    countingResize?.disconnect();
    const art = main.querySelector('.gb-art:has(.gb-count)');
    if (!art) return;
    if (countingResize) countingResize.observe(art);
    else fitCounting(art);
  }
  function hintFor(question) {
    if (!question) {
      const first = [...battle.pokemon.name][0];
      const code = first.charCodeAt(0) - 0xAC00;
      return `첫 글자는 ‘${first}’${code >= 0 && code < 11172 && code % 28 ? '이야' : '야'}!`;
    }
    // 같은 글자 만들기: 지금 만드는 글자에 받침이 있는지에 맞춘 차례.
    if (question.build) return question.build.hints[buildProgress(question).at];
    return (sumPictured(question) && question.sumHint) || question.hint || FALLBACK_HINTS[question.area] || '천천히 다시 생각해 보자!';
  }
  function selectAnswer(index) {
    if (busy || !battleQuestionOpen()) return;
    const options = battle.phase === 'silhouette' ? nameOptions : currentQuestion().options;
    const correct = battle.phase === 'silhouette' ? battle.pokemon.name : currentQuestion().answer;
    const selected = options[index];
    if (selected === undefined || battle.wrong.includes(selected)) return;
    judgeAnswer(selected, correct, index);
  }
  function recordBattleResult(question, firstTry) {
    if (!question || battle.tutorial) return;
    // 소리 꺼짐 영어 6세에 섞어 낸 5세 알파벳 문제(QuestionBank.pick borrowed)는 6세 자동 조절 기록에 넣지 않는다.
    if (question.area === 'math') recordMathResult(question, firstTry);
    else if (!question.borrowed) recordResult(question.area, firstTry);
    rememberReview(question.id, firstTry);
  }
  function finishBattleAnswer(incorrect = null) {
    finishingBattleAnswer = false;
    busy = false;
    if (!playLimitReached()) return false;
    recordBattleResult(incorrect, false);
    return enterPlayRest();
  }
  // index: 누른 보기 위치(따라 쓰기는 없음). 고른 칸에 정답(톡)·오답(흔들림) 표시를 먼저 보인다.
  function judgeAnswer(selected, correct, index = null, markMs = ANSWER_MARK_MS) {
    checkpointPlayTime();
    // 보기를 누르는(따라 쓰기는 「다 썼어요」) 순간 문제·보기 읽기를 멈춘다. 오답 힌트·다음 문제 읽기는 이 뒤에 새로 시작한다.
    window.Narration?.cancel();
    const asked = battle.phase === 'question' ? currentQuestion() : null;
    const motionBattle = battle, motionOwner = S.user?.name;
    const motionId = ++answerMotionId;
    window.AdventureMotion?.cancel();
    const guard = () => battle === motionBattle && screen === 'battle' && S.user?.name === motionOwner && answerMotionId === motionId;
    const heartsBefore = battle.hearts;
    // 같은 글자 만들기는 글자마다 실수를 다시 세므로(battle.wrong 을 비움) 문제 전체에서 틀린 적이 있는지 따로 본다.
    const firstTry = !battle.wrong.length && !(asked?.build && buildProgress(asked).missed);
    const right = R.answer(battle, selected, correct);
    const fled = battle.phase === 'fled';
    // 과목별 자동 조절: 문제 하나가 끝날 때(맞히거나 도망) 한 번 적는다. 처음 고른 답이 정답이면 1, 아니면 0.
    if (right || fled) recordBattleResult(asked, right && firstTry);
    sound(right ? 'correct' : fled ? 'flee' : 'wrong');
    if (!right && battle.hearts === heartsBefore) {
      // 첫 오답(또는 더 잃지 않는 세 번째 오답): 팝업은 그대로 두고 고른 보기를 회색으로 잠근 뒤 문제 아래에 힌트를 보인다.
      // 따라 쓰기는 새 빈 연습장에 획 순서 시범을 한 번 더 보인다(traceDemo).
      battleHint = hintFor(asked);
      battleLastWrong = selected;
      battleScreen({ stay: true, traceDemo: true });
      battleSpeech(battleLine('firstMiss'), 'wrong');
      if (soundOn()) window.Narration?.read({ id: `hint-${asked?.id || 'silhouette'}-${battle.wrong.length}`, area: asked?.area, prompt: battleHint, options: [] }, { repeat: true });
      if (playLimitReached()) {
        busy = true;
        finishingBattleAnswer = true;
        void pause(markMs, guard, true).then(() => { if (guard()) finishBattleAnswer(asked); });
      }
      return;
    }
    battleLastWrong = null;
    if (right) battleHint = '';
    if (fled && asked) battle.missedAnswer = asked.answer;
    // 표시 → 팝업 닫힘 → 장면 연출 동안은 입력을 잠근다. 늦은 단계는 guard 가 막는다.
    busy = true;
    finishingBattleAnswer = true;
    void playAnswer(right, fled, guard, index, markMs, asked);
  }
  async function playAnswer(right, fled, guard, index, markMs, asked) {
    const chosen = index === null ? document.querySelector('.go-battle .gb-trace-box, .go-battle .gb-build-boxes') : document.querySelector(`.go-battle .gb-answer[data-answer="${index}"]`);
    if (chosen?.classList) {
      chosen.classList.add(right ? 'is-right' : 'is-wrong');
      if (!await pause(markMs, guard, true) || !guard()) return;
    }
    if (!await closeBattlePopup(guard) || !guard()) return;
    const name = battle.pokemon.name;
    // 먹이 주기로 잡는 중이거나 우리 편이 트레이너뿐이면 공격 대신 열매(맞히면 냠냠, 두 번째 오답이면 고개를 홱). HP 규칙은 공격과 같다.
    const feeding = battle.method === 'feed';
    if (!right) {
      // 두 번째 오답: 상대의 공격을 맞고 HP 100이 줄어든다. 남아 있으면 같은 문제 팝업이 다시 뜬다(잠긴 보기·힌트 유지).
      battleScreen({ scene: true, hpDelay: HP_IMPACT_MS });
      battleSpeech(battleLine(feeding || trainerAlone() ? 'shy' : 'hit', name), 'wrong');
      await (window.AdventureMotion?.feedback('wrong', guard, { feed: feeding }) || pause(1400, guard));
      if (!guard()) return;
      if (finishBattleAnswer(fled ? null : asked)) return;
      if (fled) { battleCallout = battleLine('fled', name); battleScreen(); window.VoiceGuide?.say('battle', { text: battleCallout, guard: () => !modalRoot.firstChild }); return; }
      openBattlePopup();
      return;
    }
    if (battle.phase === 'reveal') {
      // 그림자 정답: HP 칸 없이 화면 가운데에 크게 하얗게 번쩍이며 정체를 보이고(이름 한 줄), 배틀 자리로 물러난 뒤 첫 문제 팝업.
      // 공개 소리는 그 포켓몬의 울음소리 하나(2026-11-14 사용자 「포켓몬 그림자 맞추면 포켓몬 울음소리로 변경」): 예전에는 번쩍 1.4초 뒤
      // 음성 안내가 「피카츄였어!」를 기계 목소리로 읽어 울음소리 끝에 겹쳤다. 화면의 한 줄 글은 그대로. 울음소리는 소리 설정을 따른다(끄면 조용히 글만).
      battleCallout = battleLine(battle.gold ? 'goldReveal' : 'reveal', name);
      battleScreen({ scene: false, revealing: true });
      // 울음소리 위에 다른 말이 얹히지 않게 기다리던 안내(그림자 오답 멘트 등)도 지운다. 문제 읽기는 답을 누를 때 이미 멈췄다.
      window.VoiceGuide?.cancel();
      // 그림자가 잠깐 부르르 떨다가(누굴까?) 번쩍이며 정체를 드러낸다.
      document.querySelector('.go-battle .gb-stage .gb-pokemon')?.classList?.add('gb-suspense');
      if (!await pause(REVEAL_SUSPENSE_MS, guard, true) || !guard()) return;
      document.querySelector('.go-battle .gb-stage .gb-pokemon')?.classList?.remove('gb-suspense');
      cry(battle.pokemon.id);
      await (window.AdventureMotion?.reveal(guard) || Promise.resolve(true));
      if (!guard() || !await pause(REVEAL_HOLD_MS, guard, true) || !guard()) return;
      // 울음소리가 끝나면 화면의 한 줄(「냄새꼬다!」)을 읽고, 다 읽을 때까지 기다린다(2026-12-03 세미 님). 이름표가 사라지기 전이라 글과 소리가 같이 간다.
      if (!await revealSpeech(battleCallout, guard)) return;
      if (playLimitReached()) { finishBattleAnswer(); return; }
      R.startQuestions(battle);
      // 같은 장면에서 상대가 배틀 자리로 옮겨 가고 HP 칸이 나타난다(CSS 전환).
      const section = document.querySelector('.go-battle');
      if (section?.dataset) section.dataset.phase = battle.phase;
      for (const node of document.querySelectorAll('.go-battle .gb-callout, .go-battle .gb-tag')) node.remove();
      if (!await pause(CAMERA_MS, guard) || !guard()) return;
      // 첫 팝업의 문제 읽기·음성 안내가 울음소리 끝을 덮지 않게 남은 만큼 기다린다. 보통은 이미 끝났고(울음소리는 길어야 2.3초, 여기까지 약 5초),
      // 모션 줄이기에서는 번쩍·카메라 시간이 없어 1.8초 만에 여기 온다(긴 울음소리가 문제 읽기에 묻혔다).
      const crying = window.Sfx?.cryLeft?.() || 0;
      if (crying && (!await pause(crying, guard, true) || !guard())) return;
      if (finishBattleAnswer()) return;
      // 대표 포켓몬과 함께면 첫 문제 전에 「어떻게 잡을까?」를 묻는다. 튜토리얼·트레이너뿐인 배틀은 묻지 않고 지금처럼 열매.
      if (asksCatchMethod()) { openMethodPopup(); return; }
      openBattlePopup();
      return;
    }
    const last = battle.phase === 'question' && battle.index === battle.total - 1;
    battleScreen({ scene: true, hpDelay: HP_IMPACT_MS });
    const reaction = battle.phase === 'capture' ? battleLine('captureReady')
      : feeding || trainerAlone() ? battleLine('befriend', battle.pokemon.name) : battleLine(last ? 'lastQuestion' : 'correct');
    const speech = battleSpeech(reaction, 'correct', { wait: true, guard });
    await Promise.all([window.AdventureMotion?.feedback('correct', guard, { feed: feeding }) || pause(1500, guard), speech]);
    if (!guard()) return;
    // 마지막 문제까지 맞히면 버튼 없이 바로 던진다.
    if (battle.phase === 'capture') { busy = false; finishingBattleAnswer = false; void throwBall(); return; }
    if (finishBattleAnswer()) return;
    openBattlePopup();
  }
  // 「어떻게 잡을까?」(2026-11-14 사용자 「포켓몬 그림자 맞춘 다음에 공격으로 잡을지 먹이로 잡을지 선택」): 공개가 끝나고 첫 문제 전에 한 번.
  // 공격하기는 지금 그대로, 먹이 주기는 정답마다 열매를 던지고 상대 칸이 「마음」 막대로 차오른다. 문제 수·HP·보상은 같다(고르는 재미만 다르다).
  // 튜토리얼 첫 배틀과 대표 포켓몬이 없는 배틀(사람이 포켓몬을 때리지 않는다)은 묻지 않는다.
  function asksCatchMethod() { return Boolean(battle && !battle.tutorial && !battle.method && battle.phase === 'question' && !trainerAlone()); }
  function openMethodPopup() {
    if (enterPlayRest()) return;
    if (deferBattleStep(openMethodPopup)) return;
    battleChoosing = true;
    battlePopup = true;
    battleScreen();
    // 소리로만 한마디(화면에 안내 글을 더 띄우지 않는다). 그사이 고르거나 화면이 바뀌거나 설정 창을 열면 말하지 않는다.
    const asked = battle, owner = S.user?.name;
    window.VoiceGuide?.say('catchMethod', { guard: () => screen === 'battle' && battle === asked && battleChoosing && S.user?.name === owner && !modalRoot.firstChild });
  }
  // 고르면 팝업이 닫히고(0.5초) 그 방법으로 첫 문제 팝업. 닫히는 동안 도망치자·화면 전환·계정 변경이 오면 guard 가 막는다.
  function chooseMethod(method) {
    if (enterPlayRest()) return;
    if (!battleChoosing || busy || screen !== 'battle' || battle?.phase !== 'question' || !['attack', 'feed'].includes(method)) return;
    battle.method = method;
    battleChoosing = false;
    busy = true;
    window.VoiceGuide?.cancel();
    const chosenBattle = battle, owner = S.user?.name, motionId = ++answerMotionId;
    const guard = () => battle === chosenBattle && screen === 'battle' && S.user?.name === owner && answerMotionId === motionId;
    void closeBattlePopup(guard).then(() => {
      if (!guard()) return;
      busy = false;
      openBattlePopup();
    });
  }
  function backToField() {
    if (field) { field.cooldown = 2; field.target = null; field.chase = null; field.drag = null; }
    void travelTo('field', 'return', '다음 포켓몬을 만나러 가자!');
  }
  // 「도망치자」: 잡지 않고 필드로. 진행 중이던 연출·팝업·읽기를 모두 끊고(answerMotionId 를 올려 늦은 타이머가 못 돌게),
  // 말풍선 한마디 뒤 도망(HP 0)과 같은 길로 필드에 돌아간다. 잡은 기록은 건드리지 않는다. battle.runningAway 로 두 번 눌러도 한 번.
  async function runAway() {
    const leaving = battle;
    if (screen !== 'battle' || !leaving || leaving.tutorial || leaving.runningAway || !['silhouette', 'reveal', 'question'].includes(leaving.phase)) return;
    if (playLimitReached() && finishingBattleAnswer) return;
    if (enterPlayRest()) return;
    leaving.runningAway = true;
    answerMotionId++;
    window.EncounterIntro?.clear();
    window.AdventureMotion?.cancel();
    window.Narration?.cancel();
    busy = true;
    battlePopup = false;
    battleChoosing = false;
    battleScreen({ scene: true });
    battleSpeech(battleLine('runAway'), 'info');
    const owner = S.user?.name;
    const stillHere = () => screen === 'battle' && battle === leaving && S.user?.name === owner;
    if (!await pause(RUN_AWAY_MS, stillHere) || !stillHere()) return;
    backToField();
  }
  let battleSpeechTimer;
  async function readBattleLine(message, guard) {
    while (!guard || guard()) {
      // 설정 창에서 끊긴 대사는 창을 닫은 뒤 처음부터 다시 읽는다.
      if (modalRoot.firstChild) {
        if (!await pause(100, guard || (() => true), true)) return false;
        continue;
      }
      const finished = await window.Narration.readAndWait({ id: 'battle-line-' + message, prompt: message, options: [] }, { repeat: true, enabled: soundOn() });
      if (guard && !guard()) return false;
      if (finished || !modalRoot.firstChild) return finished;
    }
    return false;
  }
  function battleSpeech(message,kind, options = {}) {
    let bubble = document.querySelector('#battle-speech');
    if (!bubble) { bubble = document.createElement('div'); bubble.id = 'battle-speech'; bubble.setAttribute('role','status'); document.body.appendChild(bubble); }
    // 팝업이 닫힌 장면(정답 공격·피격·던지기)의 멘트는 화면 위에서 1/4 지점, 팝업이 열려 있으면 팝업 위 띠(가리지 않게).
    bubble.className = 'gb-speech ' + kind + (battlePopup ? '' : ' gb-speech--scene');
    bubble.textContent = message;
    clearTimeout(battleSpeechTimer);
    if (options.wait && soundOn() && window.Narration?.readAndWait) {
      window.VoiceGuide?.cancel();
      return readBattleLine(message, options.guard).finally(() => {
        if (bubble.textContent === message) battleSpeechTimer = setTimeout(() => bubble.remove(), 250);
      });
    }
    battleSpeechTimer = setTimeout(() => bubble.remove(), 2200);
    window.VoiceGuide?.say('battle', { text: message, guard: () => !modalRoot.firstChild && (!options.guard || options.guard()) });
    return Promise.resolve(false);
  }
  // 가로세로가 바뀌면 쓰던 연습장의 크기만 바꾼다. 그 밖의 열린 팝업은 다시 그린다.
  let battleViewportWidth = window.innerWidth, battleViewportHeight = window.innerHeight, battleResizeTimer;
  window.addEventListener('resize', () => {
    if (!countingResize && (screen === 'placement' || (screen === 'battle' && battlePopup))) observeCounting();
    if (screen !== 'battle' || !battle) return;
    clearTimeout(battleResizeTimer);
    battleResizeTimer = setTimeout(() => {
      if (screen !== 'battle' || !battle) return;
      const widthChanged = window.innerWidth !== battleViewportWidth;
      const heightChanged = window.innerHeight !== battleViewportHeight;
      battleViewportWidth = window.innerWidth;
      battleViewportHeight = window.innerHeight;
      if (!battlePopup || busy) return;
      if (tracingPad && (widthChanged || heightChanged)) tracingPad.resize();
      else if (widthChanged) battleScreen({ stay: true });
    }, 180);
  });
  async function throwBall() {
    if (busy || battle?.phase !== 'capture') return;
    const captureBattle = battle;
    const captureOwner = S.user?.name;
    const captureId = ++answerMotionId;
    window.AdventureMotion?.cancel();
    busy = true;
    const guard = () => battle === captureBattle && screen === 'battle' && S.user?.name === captureOwner && answerMotionId === captureId;
    battleScreen({ scene: true });
    document.querySelector('#battle-speech')?.remove();
    await battleSpeech(battleLine('throw'), 'correct', { wait: true, guard });
    if (!guard()) return;
    battle.phase = 'throwing';
    battleScreen();
    sound('throw');
    // 카메라가 볼을 따라 상대 쪽으로 당겨진다: 회전하며 포물선 → 하얗게 빛나며 빨려 들어감(빛·고리) → 떨어져 쿵 →
    // 흔들림 3번(사이 정적) → 찰칵(톡) → 금빛 고리와 별이 촤라라. 2026-11-13 「2배 느리게」로 7초 → 9.6초.
    // 박자 길이는 css/battle-view.css 의 data-capture-beat 애니메이션과 맞춘다. 효과는 AdventureMotion.burst.
    const section = document.querySelector('.go-battle');
    const effect = kind => () => void window.AdventureMotion?.burst?.(kind, guard);
    const beat = (name, extra) => () => { if (!section?.dataset) return; section.dataset.captureBeat = name; extra?.(); };
    const beats = [
      // 날아가는 동안은 살짝만 당겨 큰 포켓몬(거북왕 등)도 다 보이게, 빨려 들어간 뒤 떨어질 때 볼로 크게 당긴다(2026-11-13 사용자: 잘려 보임).
      [0, 'throw', () => { battleCamera = 'attack'; section.dataset.camera = 'attack'; }],
      [1300, 'absorb', effect('absorb')], [2200, 'drop', () => { battleCamera = 'ball'; section.dataset.camera = 'ball'; }],
      // 흔들림에는 글자를 띄우지 않는다(흔들림·소리만).
      // 흔들림 사이 정적이 점점 길어진다(두근두근).
      [3500, 'shake-1'], [5000, 'shake-2'], [6600, 'shake-3'],
      [8200, 'click', effect('caught')]
    ].map(([at, name, extra]) => ({ at, run: beat(name, extra) }));
    // 볼이 땅에 닿는 순간(떨어짐 0.8초의 55%) 살짝 쿵.
    beats.push({ at: 2640, run: effect('land') });
    const done = window.AdventureMotion ? await AdventureMotion.sequence(beats,{duration:9600,guard,keepTime:true}) : await new Promise(resolve=>setTimeout(()=>resolve(true),9600));
    if (!guard()) return;
    if (!done) { busy=false;battle.phase='capture';battleCamera='wide';if(screen==='battle')battleScreen();return; }
    const capacity = R.companionCapacity(S.state.caught);
    const id = captureBattle.pokemon.id;
    const alreadyEarned = S.state.furniture?.captures?.includes(id);
    S.completeCapture(id, { learned: captureBattle.index === captureBattle.total, tutorial: captureBattle.tutorial });
    captureBattle.furnitureStars = !alreadyEarned && S.state.furniture?.captures?.includes(id);
    if (!guard()) return;
    if (S.state.playLimit?.mode === 'catches') window.DeviceSync?.flush();
    const unlockedCompanion = R.companionCapacity(S.state.caught) > capacity;
    lastCaughtId = captureBattle.pokemon.id;
    battle.phase = 'caught';
    captureResultPending = true;
    battleCallout = battleLine('caught');
    // 잡은 순간(2026-11-15 부모 승인): 배틀 곡을 멈추고 징글 Success3 한 번(합성 「잡았다」 효과음 대신). 잡았다 카드 동안은 음악 없이
    // 울음소리·카드 읽기만 들린다(js/audio.js trackFor 의 caught → null).
    musicForScreen();
    jingle('caught');
    setTimeout(() => { if (guard()) cry(captureBattle.pokemon.id); }, 900);
    // 울음소리가 끝난 뒤 카드 글을 읽어 준다(카드를 닫으면 setScreen 이 읽기를 멈춘다). 그때 설정 창이 떠 있으면 창을 닫은 뒤에 읽는다.
    const readCard = async () => {
      if (!guard()) return;
      const crying = Math.min(CAUGHT_CRY_WAIT_MS, window.Sfx?.cryLeft?.() || 0);
      if (crying) await pause(crying, guard, true);
      if (!guard() || deferBattleStep(readCard)) return;
      const part = selector => document.querySelector('.go-battle ' + selector)?.textContent.trim();
      const grade = part('.gb-result-grade');
      const message = `${grade ? grade + ', ' : ''}${captureBattle.pokemon.name}! ${part('.gb-result-title') || ''}`.trim();
      // 읽기 완료·실패 신호 또는 readAndWait의 12초 상한까지 이 카드를 유지한다.
      try {
        await window.Narration?.readAndWait({ id: 'caught-card-' + captureBattle.pokemon.id, prompt: message, options: [] }, { repeat: true, enabled: soundOn() });
      } catch { /* 읽기에 실패해도 결과를 마치고 쉰다. */ }
      if (!guard()) return;
      captureResultPending = false;
      enforcePlayLimit();
    };
    setTimeout(readCard, CAUGHT_READ_MS);
    busy = false;
    if (screen !== 'battle') return;
    // 볼에 붙어 있던 카메라에서 줌아웃하며 어두워진 장면 위에 잡은 포켓몬 카드가 뜬다.
    battleCamera = 'ball';
    battleScreen();
    enforcePlayLimit();
    void document.querySelector('.go-battle')?.offsetWidth;
    setCamera('wide');
    window.VoiceGuide?.say('caught', { text: battleCallout, guard: () => guard() && screen === 'battle' && battle.phase === 'caught' && !modalRoot.firstChild });
    if (unlockedCompanion) toast('50마리를 잡았어요! 이제 친구 세 마리와 같이 다닐 수 있어요!');
  }
  // 도감은 「트레이너 스티커 수첩」(2026-11-29 사용자 「인스타 릴스 도감처럼, 다만 우리 게임에 맞게」): 왼쪽 쪽은 세대 탭·「친구들만」(잡은 포켓몬만, 2026-11-29 사용자 「잡은 것만-> 친구들만」)·모은 수·6열 스티커 칸,
  // 오른쪽 쪽은 고른 포켓몬 큰 스티커와 이름 카드. 폰 세로는 한 쪽씩 넘겨 본다(dexPage).
  // 맨 위 친구 줄과 바깥·안 두 스크롤은 폰·아이패드·가로 모두 같다(2026-11-29 사용자 「폰이랑 똑같이 맞춰」). 수첩 옆 「도감·친구」 색인은 없다 — 친구는 맨 위 줄.
  // 이름 찾기: 말이 있으면 세대를 가리지 않고 잡은 친구 가운데 이름이 맞는 친구만 보여 준다(아이는 어느 세대인지 모르고 찾는다).
  // 아직 못 만난 포켓몬은 이름이 「???」라 찾기에도 걸리지 않는다 — 걸리면 그림자의 이름이 샌다.
  // 찾는 동안에는 고른 세대 표시·「친구들만」·모은 수를 감춘다(css .is-searching). 세대 탭을 누르면 찾기를 그만두고 그 세대로 간다.
  function dexSearching() { return Boolean(dexQuery.trim()); }
  function dexScrollKey() { return dexSearching() ? 'search' : dexGen; }
  function dexGridContent() {
    const caught = new Set(S.state.caught);
    const searching = dexSearching();
    const entries = searching
      ? POKEMON.filter(p => caught.has(p.id) && R.nameMatches(p.name, dexQuery))
      : POKEMON.filter(p => p.gen === dexGen && (dexFilter !== 'caught' || caught.has(p.id)));
    if (!entries.length) return searching ? `<p class="name-search-empty" role="status">${NAME_SEARCH_EMPTY}</p>` : `<div class="empty-state"><h3>아직 잡은 포켓몬이 없어!</h3>${button('모험하러 가기','regions')}</div>`;
    return entries.map((p, index) => {
      const found = caught.has(p.id);
      const badge = found && p.id === newBadgeId ? '<span class="dex-new">NEW</span>' : '';
      const selected = found && p.id === dexSelected;
      return `<button class="dex-entry${found ? '' : ' unknown'}${selected ? ' is-selected' : ''}" style="--i:${index}" data-grade="${R.grade(p)}" data-pokemon="${p.id}" aria-label="${found ? `${escape(p.name)} 자세히 보기` : `${p.id}번 아직 만나지 못한 포켓몬`}"${found ? ` aria-pressed="${selected}"` : ''}><span class="dex-number" aria-hidden="true">${String(p.id).padStart(3,'0')}</span><img class="${found ? '' : 'silhouette'}" src="${pokemonImage(p,true)}" alt="" loading="lazy" draggable="false"><strong aria-hidden="true">${found ? escape(p.name) : '???'}</strong>${badge}</button>`;
    }).join('');
  }
  // 이름을 치는 동안: 찾기 칸은 건드리지 않고 목록과 세대 탭 표시만 맞춘다.
  function renderDexList() {
    const dex = main.querySelector('.dex-screen');
    const grid = main.querySelector('.dex-grid');
    if (!dex || !grid) return;
    const searching = dexSearching();
    if (grid.clientHeight && grid.dataset.scrollGen !== 'search') dexScroll[grid.dataset.scrollGen] = grid.scrollTop;
    dexScroll.search = 0;
    // 등장 연출은 화면에 들어올 때 한 번만(글자를 칠 때마다 칸이 튀어 오르지 않게).
    dex.classList.remove('is-entering');
    dex.classList.toggle('is-searching', searching);
    main.querySelectorAll('.dex-tabs [data-gen]').forEach(tab => {
      const active = !searching && Number(tab.dataset.gen) === dexGen;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    grid.dataset.scrollGen = dexScrollKey();
    grid.innerHTML = dexGridContent();
    grid.scrollTop = dexScroll[dexScrollKey()] || 0;
  }
  function dexScreen({ animate = true, remote = false } = {}) {
    const oldGrid = main.querySelector?.('.dex-grid');
    if (oldGrid?.clientHeight) dexScroll[oldGrid.dataset.scrollGen] = oldGrid.scrollTop;
    // 도감에 새로 들어오면 지난번에 찾던 말은 지운다.
    if (!main.querySelector?.('.dex-screen')) dexQuery = '';
    dexRefreshLater = false;
    const searching = dexSearching();
    const normalGen = R.generation(POKEMON, S.state.caught, false);
    const legendGen = R.generation(POKEMON, S.state.caught, true);
    const caught = new Set(S.state.caught);
    if (!remote && lastCaughtId) { newBadgeId = lastCaughtId; dexSelected = lastCaughtId; }
    if (!caught.has(dexSelected)) dexSelected = partyIds()[0] ?? S.state.caught[0] ?? null;
    const genAll = POKEMON.filter(p => p.gen === dexGen);
    const genCaught = genAll.filter(p => caught.has(p.id)).length;
    const unlocked = Math.max(normalGen, legendGen);
    const tabs = [1,2,3,4].map(gen => {
      const locked = gen > unlocked;
      const active = !searching && dexGen === gen;
      return `<button data-gen="${gen}" class="${active ? 'active' : ''}" aria-pressed="${active}"${locked ? ` data-locked="true" aria-label="${gen}세대 잠김"` : ''}>${locked ? '<span class="ui-icon icon-lock" aria-hidden="true"></span>' : ''}${gen}세대</button>`;
    }).join('');
    const caughtOnly = dexFilter === 'caught';
    // 「친구들만」은 누를 때마다 켜고 끈다. 눌렀을 때 바뀔 값을 data-filter 에 둔다(아래 [data-filter] 처리).
    const caughtToggle = `<button class="dex-check" data-filter="${caughtOnly ? 'all' : 'caught'}" aria-pressed="${caughtOnly}"><span class="dex-check-box" aria-hidden="true">${caughtOnly ? '<span class="ui-icon icon-check"></span>' : ''}</span>친구들만</button>`;
    const entering = !main.querySelector?.('.dex-screen');
    // 맨 위 「같이 다닐 친구」 한 줄(세 칸), 아래로 밀면 수첩으로 휙 넘어가고 수첩 안 목록만 스크롤된다(css/dex.css scroll-snap,
    // 2026-11-29 사용자 「도감은 맨 위에 같이 다닐 친구 나오고 가로로 3마리」). 다시 그려도 보던 자리(친구 줄/수첩)를 지킨다.
    const oldScreen = main.querySelector?.('.dex-screen');
    const screenScroll = oldScreen ? oldScreen.scrollTop : 0;
    const friends = `<section class="dex-friends" aria-label="같이 다닐 친구"><h3>같이 다닐 친구</h3>${partyPanel()}</section>`;
    main.innerHTML = `<section class="dex-screen${animate ? ' is-entering' : ''}${searching ? ' is-searching' : ''}" data-page="${dexPage}">${friends}<h2 class="dex-book-title">포켓몬 도감</h2><div class="dex-book"><div class="dex-page dex-page--left"><div class="dex-tabs generation-tabs">${tabs}</div><div class="dex-tools">${nameSearchField(dexQuery)}${caughtToggle}<p class="dex-progress" aria-label="${dexGen}세대 ${genAll.length}마리 중 ${genCaught}마리"><img src="img/art/balls/ball-red-small.png" alt=""><b>${genCaught}</b> / ${genAll.length}</p></div><div class="dex-grid" data-scroll-gen="${dexScrollKey()}">${dexGridContent()}</div></div><div class="dex-spine" aria-hidden="true"></div><div class="dex-page dex-page--right" aria-live="polite">${dexRightContent()}</div></div></section>`;
    main.querySelector('.dex-grid').scrollTop = dexScroll[dexScrollKey()] || 0;
    if (screenScroll) main.querySelector('.dex-screen').scrollTop = screenScroll;
    watchDexPreview();
    if (entering) window.VoiceGuide?.say(partyGuideSlot == null ? 'dex' : 'partySlot');
  }
  function refreshCaughtDisplay(event) {
    const previous = caughtAtLastSave;
    const caught = S.state.caught;
    if (encounterTargetId !== null && caught.includes(encounterTargetId)) encounterTargetId = null;
    caughtAtLastSave = caught;
    // 도감 맨 위 「같이 다닐 친구」 줄도 다른 기기에서 바꾼 대로 맞춘다.
    const party = (S.state.companions || []).join();
    const partyChanged = party !== partyAtLastSave;
    partyAtLastSave = party;
    if (!event.detail?.remote || sessionLocked || !S.user) return;
    // 저장소는 포획 번호를 정렬한다. 다른 진행만 들어온 저장에서는 도감을 그대로 둔다.
    const caughtSame = caught.length === previous.length && caught.every((id, index) => id === previous[index]);
    if (caughtSame && !partyChanged) return;
    if (screen === 'title') {
      const count = main.querySelector('.title-trainer > span');
      const label = TitlePoster.caughtText(caught.length);
      if (count && count.textContent !== label) count.textContent = label;
      const start = main.querySelector('.menu-card--start');
      if (start) {
        const complete = caught.length === POKEMON.length;
        start.dataset.action = complete ? 'practice' : 'start';
        start.lastElementChild.textContent = complete ? '오늘의 연습' : '모험 시작';
      }
      return;
    }
    if (screen !== 'dex') return;
    const dex = main.querySelector('.dex-screen');
    if (!dex) return;

    // 이름을 치는 중이면 목록만 맞춘다. 화면을 통째로 다시 그리면 찾기 칸이 새로 만들어져 키보드가 닫힌다. 나머지는 칸에서 손을 뗀 뒤(아래 focusout).
    if (document.activeElement?.matches?.('[data-name-search]') && dex.contains(document.activeElement)) { dexRefreshLater = true; renderDexList(); return; }
    // 열린 창의 입력은 그대로 두고, 창을 닫을 때 돌아갈 버튼도 새 도감에서 찾는다.
    const modalOpen = Boolean(modalRoot.firstChild);
    const focused = modalOpen ? modalRoot.restoreFocus : document.activeElement;
    const focusKey = focused && dex.contains(focused)
      ? ['data-gen', 'data-filter', 'data-pokemon', 'data-party-slot', 'data-dex-page', 'data-cry', 'data-action'].find(key => focused.hasAttribute(key))
      : null;
    const detailScroll = dex.querySelector('.dex-page--right').scrollTop;
    dexScreen({ animate: false, remote: true });
    main.querySelector('.dex-page--right').scrollTop = detailScroll;
    if (!focusKey) return;
    const replacement = main.querySelector(`button[${focusKey}="${CSS.escape(focused.getAttribute(focusKey))}"]`);
    if (modalOpen) modalRoot.restoreFocus = replacement;
    else replacement?.focus({ preventScroll: true });
  }
  // 다른 기기·다른 창에서 받아 합친 기록(savechange detail.remote) 가운데 출석 도장·기분 스티커·설정·쓴 낱말 수를 열려 있는 화면에 맞춘다
  // (2026-12-12 세미 님 「포켓몬 수는 맞는데 출석은 안 맞는 것 같다」: 기록은 들어왔는데 처음 화면 출석 카드·도장판·설정 창·글자 쓰기 선물 칸이 그대로였다).
  // 포획 수·도감은 refreshCaughtDisplay, 마당·가구는 js/yard.js·js/furniture.js 가 맡는다. 바뀐 것만 그 자리에서 고친다:
  // 화면을 통째로 다시 그리면 등장 연출·안내 말·오늘 도장판이 다시 나오고 풀던 문제가 처음으로 돌아간다.
  let recordsAtLastSave = null;
  function shownRecords() {
    const { stamps, stampRewards = 0, moods = {}, settings, wordsWritten = 0 } = S.state;
    return { attendance: JSON.stringify([stamps, stampRewards, moods]), mood: todayMood(), settings: JSON.stringify(settings), wordsWritten };
  }
  function refreshRemoteRecords(event) {
    const previous = recordsAtLastSave;
    recordsAtLastSave = S.user ? shownRecords() : null;
    const current = recordsAtLastSave;
    if (!event.detail?.remote || sessionLocked || !previous || !current) return;
    if (current.attendance !== previous.attendance) {
      if (screen === 'title') refreshTitleStampCard();
      refreshStampBoard(previous.mood);
    }
    if (current.settings !== previous.settings) {
      // 소리를 다른 기기에서 켜고 껐으면 지금 화면 곡도 맞춘다(끄는 것은 updateHeader 의 syncAudio 가 먼저 한다).
      musicForScreen();
      if (modalRoot.querySelector?.('.modal--settings')) settingsModal();
    }
    if (current.wordsWritten !== previous.wordsWritten) wordbookSession?.refreshGift?.();
  }
  // 오른쪽 쪽 내용: 고른 포켓몬 상세(잡은 포켓몬이 없으면 안내 한 줄). 폰 세로에서는 아래 「목록으로」로 왼쪽 쪽에 돌아간다.
  function dexRightContent() {
    const back = '<button class="dex-page-back" data-dex-page="list"><span class="ui-icon icon-back" aria-hidden="true"></span>목록으로</button>';
    const pokemon = POKEMON.find(p => p.id === dexSelected);
    if (!pokemon) return `<p class="party-hint">포켓몬을 잡으면 여기에 크게 붙어요</p>${back}`;
    return dexDetail(pokemon) + back;
  }
  // 3D 앞모습이 없거나 못 불러오면 예전 그림으로 대신한다.
  function watchDexPreview() {
    const pokemon = POKEMON.find(p => p.id === dexSelected);
    main.querySelector('#dex-preview')?.addEventListener?.('error', event => { event.target.src = pokemonImage(pokemon); }, { once: true });
  }
  // 오른쪽 쪽만 다시 그린다(목록 스크롤을 건드리지 않게).
  function renderDexRight() {
    const page = main.querySelector('.dex-page--right');
    if (!page) return;
    const grid = main.querySelector('.dex-grid');
    const gridVisible = grid.clientHeight > 0;
    if (gridVisible) dexScroll[dexScrollKey()] = grid.scrollTop;
    main.querySelector('.dex-screen').dataset.page = dexPage;
    if (!gridVisible) grid.scrollTop = dexScroll[dexScrollKey()] || 0;
    main.querySelectorAll('.dex-entry.is-selected').forEach(entry => { entry.classList.remove('is-selected'); entry.setAttribute('aria-pressed', 'false'); });
    const selected = main.querySelector(`.dex-entry[data-pokemon="${dexSelected}"]`);
    if (selected) { selected.classList.add('is-selected'); selected.setAttribute('aria-pressed', 'true'); }
    page.innerHTML = dexRightContent();
    watchDexPreview();
  }
  function dexDetail(pokemon) {
    const id = pokemon.id;
    const detail = window.POKEMON_DETAILS?.[id];
    const statNames = {hp:'체력',attack:'공격',defense:'방어','special-attack':'특수공격','special-defense':'특수방어',speed:'스피드'};
    const statIcons = {hp:'heart',attack:'play',defense:'lock','special-attack':'star','special-defense':'check',speed:'arrow-right'};
    const icon = name => `<span class="ui-icon icon-${name}" aria-hidden="true"></span>`;
    const evolutions = (detail?.evolutions || []).filter(edge => edge.methodKo);
    const evolutionIds = [...new Set(evolutions.flatMap(edge => [edge.from,edge.to]))].filter(other => other !== id && POKEMON.some(p => p.id === other));
    const abilities = detail?.abilities.map(a => escape(a.name) + (a.hidden ? '(숨겨진 특성)' : '')).join(' · ');
    const stats = detail ? Object.entries(statNames).map(([key,label]) => `<div><dt>${icon(statIcons[key])}${label}</dt><dd><span class="stat-track"><span style="--stat:${Math.min(1, detail.baseStats[key]/255).toFixed(3)}"></span></span><b>${detail.baseStats[key]}</b></dd></div>`).join('') : '';
    const evolutionList = evolutionIds.length ? `<div class="evolution-list"><h3>진화</h3><div class="evolution-row">${evolutionIds.map(other => { const found = S.state.caught.includes(other), p = POKEMON.find(p => p.id === other); return `<div class="evolution-preview"><img class="${found ? '' : 'silhouette'}" src="${pokemonImage(p,true)}" alt=""><span>${found ? escape(p.name) : '???'}</span></div>`; }).join('')}</div></div>` : '';
    const profile = detail ? `<p class="dex-description">${escape(detail.flavorText)}</p><dl class="dex-facts"><div><dt>${icon('height')}키</dt><dd>${detail.heightMeters}m</dd></div><div><dt>${icon('weight')}몸무게</dt><dd>${detail.weightKg}kg</dd></div><div class="dex-fact-wide"><dt>${icon('star')}특성</dt><dd>${abilities}</dd></div></dl><dl class="dex-stats">${stats}</dl>${evolutionList}` : '';
    const grade = R.grade(pokemon);
    // 울음소리는 소리 설정을 따른다(audio.js Sfx.cry). 소리가 꺼져 있으면 눌러도 소리가 없으니 흐리게만.
    const cryButton = `<button class="corner-button dex-cry-button" type="button" data-cry="${id}" aria-label="울음소리 듣기"${soundOn() ? '' : ' disabled'}><span class="ui-icon icon-sound-on" aria-hidden="true"></span></button>`;
    return `<article class="dex-detail" data-grade="${grade}"><div class="dex-portrait"><img id="dex-preview" class="dex-art" src="${modelImagePath(id)}" alt="${escape(pokemon.name)}">${cryButton}</div><div class="dex-plate"><h3><span class="dex-detail-number">${String(id).padStart(3,'0')}</span>${escape(pokemon.name)}</h3><p class="dex-plate-grade">${R.GRADE_LABELS[grade]} 포켓몬</p>${detail ? `<p class="dex-genus">${escape(detail.genus)}</p>` : ''}<div class="types">${pokemon.types.map(t => `<span class="type-label">${TYPE_KO[t]}</span>`).join('')}</div></div><div class="dex-info">${profile}</div></article>`;
  }
  function highlightNewPokemon() {
    if (!lastCaughtId || !main.querySelector('.dex-entry[data-pokemon="'+lastCaughtId+'"]')) return;
    const id = lastCaughtId;
    lastCaughtId = null;
    void window.AdventureMotion?.register(id);
  }
  async function showPokemon(id) {
    const pokemon = POKEMON.find(p => p.id === id);
    if (!pokemon) return;
    // 아이폰은 칸을 눌러도 찾기 칸의 초점이 남아 키보드가 상세를 가린다. 고르면 키보드를 닫는다.
    if (document.activeElement?.matches?.('[data-name-search]')) document.activeElement.blur();
    if (!S.state.caught.includes(id)) {
      const entry=main.querySelector('[data-pokemon="'+id+'"]'),owner=S.user?.name;
      const guard=()=>screen==='dex'&&S.user?.name===owner&&entry?.isConnected&&!modalRoot.firstChild;
      if(await DexHint.shake(entry,guard)) showModal(`<h2 id="modal-title">${DexHint.say('unknown')}</h2>`,DexHint.render(pokemon,POKEMON,S.state.caught),'modal--pop');
      return;
    }
    if (newBadgeId === id) { newBadgeId = null; main.querySelector('.dex-new')?.remove(); }
    dexSelected = id; dexPage = 'right';
    renderDexRight();
  }
  function showModal(title, content, variant = '') {
    window.Narration?.cancel();
    const previousFocus = modalRoot.contains?.(document.activeElement) ? modalRoot.restoreFocus : document.activeElement;
    document.body.classList.add('modal-open');
    keys.clear();
    // 열린 창을 다시 그릴 때(설정 바꾸기 등)는 등장 움직임을 다시 하지 않는다.
    const replacing = Boolean(modalRoot.firstChild);
    modalRoot.afterDismiss = null;
    modalRoot.innerHTML = `<div class="modal-backdrop${replacing ? ' is-replacing' : ''}"><section class="modal${variant ? ' ' + variant : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-header">${title}<button class="close-button" data-action="close-modal" aria-label="닫기"><span class="ui-icon icon-close" aria-hidden="true"></span></button></div>${content}</section></div>`;
    checkpointPlayTime();
    updatePlayLimitStatus();
    const dialog = modalRoot.querySelector('.modal');
    dialog.querySelector('input:not([data-name-search]),button,select')?.focus({ preventScroll: true });
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); dialog.querySelector('[data-action=close-modal]')?.click(); }
      if (event.key !== 'Tab') return;
      const controls = Array.from(dialog.querySelectorAll('button:not(:disabled),input,select,a[href],[tabindex="0"]'));
      const boundary = event.shiftKey ? controls[0] : controls.at(-1);
      if (!controls.includes(document.activeElement) || document.activeElement === boundary) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
      }
    });
    // 창 바깥(어두운 곳)을 누르면 닫는다 — 닫기 버튼과 같은 길(2026-11-13 Aside QA: 아래로 내리면 X 가 안 보이고 바깥을 눌러도 안 닫혔다).
    modalRoot.querySelector('.modal-backdrop')?.addEventListener('click', event => {
      if (event.target === event.currentTarget && event.currentTarget.dataset.outside !== 'keep') modalRoot.querySelector('[data-action=close-modal]')?.click();
    });
    modalRoot.restoreFocus = previousFocus;
  }
  // 창 밖에 초점이 있어도 Esc 로 닫는다.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && modalRoot.firstChild) modalRoot.querySelector('[data-action=close-modal]')?.click();
  });
  // 배틀 중 뜬 창(배틀 안 설정 버튼은 2026-11-30 세미 님 지시로 뺐다): 창이 떠 있는 동안 배틀의 다음 단계(문제·「어떻게 잡을까?」 팝업,
  // 잡았다 카드 읽기)는 창을 닫을 때까지 미룬다. 창 뒤에서 팝업이 뜨고 문제를 읽어 아이가 못 듣고 지나가지 않게. 닫힌 뒤 같은 배틀·같은 계정일 때만 잇는다.
  // 창 뒤의 보기·버튼은 창 바깥 어두운 곳(modal-backdrop)이 덮고, 키보드 1~4 는 창이 있으면 무시한다(아래 keydown).
  const afterModal = [];
  function closeModal() {
    document.body.classList.remove('modal-open');modalRoot.innerHTML = ''; modalRoot.afterDismiss = null; modalRoot.restoreFocus?.focus({ preventScroll:true });
    checkpointPlayTime();
    updatePlayLimitStatus();
    if (screen === 'battle' || afterModal.length) setTimeout(resumeBattle, 0);
  }
  function deferBattleStep(step) {
    if (screen !== 'battle' || !modalRoot.firstChild) return false;
    const waiting = battle, owner = S.user?.name, motionId = answerMotionId;
    afterModal.push(() => { if (screen === 'battle' && battle === waiting && S.user?.name === owner && answerMotionId === motionId) step(); });
    return true;
  }
  // 창을 닫은 다음 차례(로그아웃·처음부터 다시 하기처럼 닫자마자 화면을 바꾸는 길이 먼저 끝나게): 미뤄 둔 단계를 잇고, 창을 열 때 끊긴 문제 읽기를
  // 다시 한다(소리가 켜져 있을 때만 — 창에서 켰으면 이때부터 읽는다. 방금 새로 띄운 팝업이 읽은 문제는 narration.js 가 같은 문제로 거른다).
  function resumeBattle() {
    if (modalRoot.firstChild) return;
    for (const step of afterModal.splice(0)) step();
    if (screen === 'battle' && battle && battlePopup && !battleChoosing && !busy && ['silhouette', 'question'].includes(battle.phase) && document.querySelector('.go-battle .gb-popup:not(.is-closing)')) readBattle();
  }
  // 로그인 창(1.24.0, lat.md/shared-login-2026-12-30.md): 이름은 키보드로, 숫자 4자리 비밀번호는 화면 숫자판(또는 실물 키보드 숫자)으로 누른다.
  // 한 창에서 「새로 만들기」·「수첩 열기」·「코드로 시작」을 모두 한다. 4자리가 차면 만들기·열기가 켜지고 Enter 는 「수첩 열기」다.
  // 비밀번호 칸 자체는 보이지 않게 남겨 두어 키보드·화면 읽기·비밀번호 자동 입력도 그대로 된다(휴대폰 키보드는 띄우지 않음).
  // notebook: 고르기 창에서 누른 이 기기의 수첩({ id, name }) / code: 코드로 찾은 서버 수첩({ name, code }) — 둘 다 비밀번호만 묻는다.
  // confirm: 부모 확인({ heading, run }). run 은 비밀번호를 확인하고 다음에 할 일(함수)을 돌려준다.
  const REMEMBER_KEY = 'poke-adventure:remember-parent-name:v1';
  // 「모험 시작」·메뉴 카드를 눌렀을 때: 이 기기에 수첩이 없으면 바로 로그인 창, 있으면 누구 수첩인지부터 고른다.
  function startAdventure() { if (S.state.caught.length === POKEMON.length) startDailyPractice(); else void travelTo('regions', 'travel'); }
  function openNotebooks(next = null) {
    if (!booted) return;
    if (S.hasAccount) notebookModal(next); else authModal({ next });
  }
  // 「누구 수첩을 열까요?」(1.13.0 여러 수첩): 수첩마다 이름 버튼 하나, 아래에 로그인 창을 여는 「+ 다른 수첩」(네 개가 차면 감춘다).
  // 이름 저장을 끈 기기는 이름을 보이지 않고 「수첩 열기」(이름을 직접 적는 창)로 연다. 읽지 못한 칸은 누를 수 없는 버튼으로만 알린다.
  function notebookModal(next = null) {
    const list = S.notebooks;
    const names = readLocal(REMEMBER_KEY) === 'false'
      ? '<button class="button" data-action="notebook-typed">수첩 열기</button>'
      : list.map((item, index) => item.name
        ? `<button class="button" data-action="notebook-open" data-notebook="${index}">${escape(item.name)}</button>`
        : '<button class="button" disabled>읽지 못한 수첩</button>').join('');
    const add = S.canAddNotebook ? '<button class="button secondary notebook-new" data-action="notebook-new">+ 다른 수첩</button>' : '';
    showModal('<h2 id="modal-title">누구 수첩을 열까요?</h2>', `<div class="notebook-list">${names}${add}</div>`, 'modal--form modal--notebooks');
    modalRoot.authNext = next;
    modalRoot.notebooks = list;
  }
  const uiIcon = name => `<span class="ui-icon icon-${name}" aria-hidden="true"></span>`;
  const STORE_NOTICE = '<p class="auth-notice">이름과 게임 기록을 서버에 보관해요. 실명은 쓰지 마세요.</p>';
  // 창 제목 왼쪽의 뒤로 버튼(그림만).
  function modalBack(onBack) {
    modalRoot.querySelector('.modal-header').insertAdjacentHTML('afterbegin', `<button type="button" class="close-button" data-modal-back aria-label="이전">${uiIcon('back')}</button>`);
    modalRoot.querySelector('[data-modal-back]').addEventListener('click', event => { event.stopPropagation(); onBack(); });
  }
  // 이미 있는 이름이면 만들기 버튼이 비어 있는 다음 이름으로 바뀐다. 긴 이름은 앞을 줄여도 번호와 「만들기」는 보인다.
  function makeLabel(nextName) {
    if (!nextName) return '새로 만들기';
    const [, stem, number] = /^(.*?)(\d+)$/su.exec(nextName);
    return `<span>${escape(stem)}</span><span>${number}${/[036]$/.test(number) ? '으로' : '로'} 만들기</span>`;
  }
  function authModal({ next = null, notebook = null, code = null, confirm = null, error = '' } = {}) {
    const typed = !confirm && !notebook && !code;
    const openLabel = confirm ? '확인' : uiIcon('play') + '수첩 열기';
    const padKeys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => `<button type="button" data-pin-key="${digit}">${digit}</button>`).join('')
      + `<button type="button" class="pin-erase" data-pin-key="erase" aria-label="한 글자 지우기">${uiIcon('eraser')}</button><button type="button" class="pin-zero" data-pin-key="0">0</button>`;
    const nameField = '<div class="form-field auth-name-row"><label for="auth-name">이름</label><input id="auth-name" name="name" required minlength="2" maxlength="16" autocomplete="username" enterkeyhint="done" placeholder="예: 별이탐험가"><label class="auth-remember"><input type="checkbox" name="rememberName" aria-label="이름 저장" checked>저장</label></div>';
    const heading = confirm ? confirm.heading : notebook ? escape(notebook.name) + '의 모험 수첩' : code ? escape(code.name) + ' 수첩' : '나의 모험 수첩';
    const errorLine = '<div class="form-error" id="auth-error" role="alert"></div>';
    const actions = typed
      ? `<div class="auth-actions"><button class="button secondary" type="button" data-auth-make disabled>${makeLabel()}</button><button class="button" type="submit" disabled>수첩 열기</button></div><button class="button full secondary" type="button" data-auth-code>코드로 시작</button>${STORE_NOTICE}`
      : `<button class="button full" type="submit" disabled>${openLabel}</button>${notebook ? STORE_NOTICE : ''}`;
    showModal(`<h2 id="modal-title">${heading}</h2>`, `<form id="auth-form" class="auth-form" novalidate>${typed ? nameField : ''}<div class="form-field pin-field"><label for="auth-pin">숫자 4자리 비밀번호</label><input id="auth-pin" class="pin-input" name="pin" type="password" inputmode="none" pattern="[0-9]{4}" maxlength="4" required autocomplete="${confirm ? 'off' : 'current-password'}"><span class="pin-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div>${errorLine}<div class="pin-pad" role="group" aria-label="비밀번호 숫자판">${padKeys}</div>${actions}</form>`, 'modal--form');
    if (!confirm) window.VoiceGuide?.say('auth');
    if (code) modalBack(() => codeStart(next, code.code));
    modalRoot.authNext = next;
    const form = modalRoot.querySelector('#auth-form');
    const errorText = modalRoot.querySelector('#auth-error');
    const pin = form.elements.pin;
    const rememberName = form.elements.rememberName;
    const submit = form.querySelector('[type=submit]');
    const makeButton = typed ? form.querySelector('[data-auth-make]') : null;
    const codeButton = typed ? form.querySelector('[data-auth-code]') : null;
    const nameInput = form.elements.name;
    errorText.textContent = error;
    if (rememberName) {
      rememberName.checked = readLocal(REMEMBER_KEY) !== 'false';
      nameInput.value = '';
    }
    let checking = false;
    // nextName: 적은 이름이 이미 있을 때 권하는 이름. nameLocked: 많이 틀려 이름으로는 열 수 없음. 이름을 고쳐 쓰면 둘 다 풀린다.
    let nextName = '', nameLocked = false, judgedName = '';
    const refresh = () => {
      pin.value = pin.value.replace(/\D/g, '').slice(0, 4);
      form.querySelectorAll('.pin-dots i').forEach((dot, index) => dot.classList.toggle('on', index < pin.value.length));
      if (typed && (nextName || nameLocked) && nameInput.value.trim() !== judgedName) {
        nextName = ''; nameLocked = false; errorText.textContent = '';
        makeButton.innerHTML = makeLabel();
        codeButton.classList.add('secondary');
      }
      const ready = !checking && pin.value.length === 4 && !(nameInput && nameInput.value.trim().length < 2);
      submit.disabled = !ready || nameLocked;
      if (typed) { makeButton.disabled = !ready; codeButton.disabled = checking; }
    };
    refresh();
    form.addEventListener('input', refresh);
    const pressPin = key => {
      pin.value = key === 'erase' ? pin.value.slice(0, -1) : (pin.value + key).slice(0, 4);
      refresh();
    };
    form.querySelector('.pin-pad').addEventListener('click', event => {
      const key = event.target.closest('[data-pin-key]')?.dataset.pinKey;
      if (key) pressPin(key);
    });
    // 엔터(2026-11-30 사용자 「엔터로도 로그인」): 4자리가 차 있으면 어디서 눌러도 열기(두 번 눌러도 submit 이 한 번만 처리),
    // 아니면 이름 칸에서는 키보드를 닫고 비밀번호 칸으로(inputmode="none" 이라 화면 키보드 없이 숫자판이 보인다).
    // 실물 키보드: 비밀번호 칸 밖(닫기·숫자판 버튼 등)에서도 숫자·백스페이스를 숫자판처럼 받는다. 이름 칸 글자는 그대로 둔다.
    modalRoot.querySelector('.modal').addEventListener('keydown', event => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (event.key === 'Enter') {
        if (target === submit || target?.closest?.('[data-action=close-modal], [data-modal-back], [data-auth-make], [data-auth-code]')) return;
        // 숫자판 버튼에 초점이 있어도 Enter 로 그 숫자를 또 넣지 않는다(마우스로 누른 뒤 Enter 를 치면 마지막 숫자가 한 번 더 들어가던 것).
        event.preventDefault();
        if (pin.value.length === 4) { form.requestSubmit(); return; }
        if (nameInput && target === nameInput) { nameInput.blur(); pin.focus({ preventScroll: true }); }
        return;
      }
      if ((nameInput && target === nameInput) || target === pin) return;
      if (/^[0-9]$/.test(event.key)) { event.preventDefault(); pressPin(event.key); }
      else if (event.key === 'Backspace') { event.preventDefault(); pressPin('erase'); }
    });
    // work 는 비밀번호를 확인하고 { go, cancel } 을 돌려준다. go: 다음 창 열기, cancel: 그사이 창이 닫혔을 때 서버에서 받은 것을 돌려놓기.
    async function check(pressed, work) {
      if (pressed.disabled) return;
      const label = pressed.innerHTML;
      checking = true;
      refresh();
      errorText.textContent = '';
      pressed.textContent = '확인하고 있어요…';
      const restore = () => { checking = false; pressed.innerHTML = label; };
      try {
        const step = await work(pin.value, nameInput?.value.trim());
        pin.value = '';
        if (!form.isConnected) { step.cancel?.(); return; }
        if (document.hidden) { step.cancel?.(); restore(); refresh(); return; }
        step.go();
      } catch (failure) {
        if (!form.isConnected) return;
        restore();
        errorText.textContent = failure.message;
        if (typed) {
          judgedName = nameInput.value.trim();
          nextName = failure.next || '';
          nameLocked = Boolean(failure.locked);
          makeButton.innerHTML = makeLabel(nextName);
          codeButton.classList.toggle('secondary', !nameLocked);
        } else pin.value = '';
        refresh();
      }
    }
    // 이름 저장은 이름 칸이 있는 창에서만 바꾼다(비밀번호만 묻는 창에는 체크가 없다).
    const chosen = opening => {
      const remember = rememberName ? rememberName.checked : null;
      return { go: () => chooseLimit(opening, next, remember), cancel: () => opening.discard?.() };
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      return check(submit, async (value, name) => {
        if (confirm) return { go: await confirm.run(value) };
        if (code) return openByCode(code, value, next);
        return chosen(notebook ? await openHere(notebook, value) : await openByName(name, value));
      });
    });
    makeButton?.addEventListener('click', () => check(makeButton, async (value, name) => chosen(await makeNotebook(nextName || name, value))));
    codeButton?.addEventListener('click', () => codeStart(next));
  }
  // ---------- 수첩 열기: 이 기기 → 서버 순서로 찾는다. 모두 { choice(놀이 한도), message, pin, server?, made? } 를 돌려준다. ----------
  const OPENED = '수첩을 불러왔어요!';
  async function openHere(notebook, pin) {
    return { choice: await S.authenticate('login', notebook.name, pin, true, notebook.id), message: OPENED, pin };
  }
  // 이 기기에 있는 이름이면 이 기기에서 연다. 그래서 인터넷이 없거나 서버에서 잠겼어도 쓰던 기기는 열린다.
  async function openByName(name, pin) {
    const sync = window.DeviceSync;
    if (!sync || S.hasNotebook(name)) return { choice: await S.authenticate('login', name, pin, true), message: OPENED, pin };
    return openFromServer(await sync.login(name, pin), pin);
  }
  async function openFromServer(server, pin) {
    const sync = window.DeviceSync;
    // 같은 수첩이 이 기기에 벌써 있으면(다른 이름으로 보일 수 있다) 하나 더 만들지 않고 그 수첩을 연다.
    const here = sync.notebookOf(server.account.code);
    if (here) { sync.drop(server); return openHere(here, pin); }
    let choice;
    try { choice = await S.authenticate('register', server.account.name, pin, true); }
    catch (error) { sync.drop(server); throw error; }
    const { playLimit, caught } = server.state;
    if (playLimit) choice.limit = { mode: playLimit.mode, amount: playLimit.amount };
    return { choice, message: caught.length ? `${caught.length}마리 수첩을 불러왔어요!` : OPENED, pin, server, discard: () => sync.drop(server) };
  }
  // 이름을 서버에 먼저 잡고 나서 놀이 한도로 간다. 서버에 닿지 않으면 이 기기에만 만든다(다음에 비밀번호로 열 때 서버에 올린다).
  async function makeNotebook(name, pin) {
    const choice = await S.authenticate('register', name, pin, true);
    const server = await window.DeviceSync?.reserve(name, pin);
    if (server?.taken) throw Object.assign(new Error('이미 있는 이름이에요.'), { next: server.next });
    return { choice, message: '새 수첩을 만들었어요!', pin, server, made: true, discard: () => { if (server) window.DeviceSync.drop(server, 'all'); } };
  }
  async function openByCode(code, pin, next) {
    const sync = window.DeviceSync;
    const enter = change => sync.join(code.code, pin, change).then(server => openFromServer(server, pin));
    try {
      const opening = await enter(false);
      return { go: () => chooseLimit(opening, next, null), cancel: () => opening.discard?.() };
    } catch (error) {
      if (!error.different) throw error;
    }
    const again = message => authModal({ next, code, error: message });
    return { go: () => confirmModal({
      title: '비밀번호를 바꿀까요?', notes: ['전에 쓰던 비밀번호와 달라요.', '모든 기기에서 새 비밀번호로 바뀌어요.'],
      confirmLabel: '바꾸기', cancelLabel: '다시 누르기', onCancel: () => again(''),
      onConfirm: () => enter(true).then(opening => chooseLimit(opening, next, null), error => again(error.message))
    }) };
  }
  // 코드 8글자를 넣는 창. run(찾은 수첩)이 다음 창을 연다. 「코드로 시작」과 「코드 합치기」가 함께 쓴다.
  function codeModal({ title, value = '', submitLabel, onBack, run }) {
    showModal(`<h2 id="modal-title">${title}</h2>`, `<form class="sync-form" id="code-form" novalidate><label class="form-field">수첩 코드 8글자<input name="code" class="sync-input" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" maxlength="11" placeholder="예: KX7P-M2QD"></label><p class="form-error" id="code-error" role="alert"></p><button class="button full sync-button" type="submit" disabled>${submitLabel}</button></form>`, 'modal--form');
    modalBack(onBack);
    const form = modalRoot.querySelector('#code-form');
    const input = form.elements.code, submit = form.querySelector('[type=submit]'), errorLine = modalRoot.querySelector('#code-error');
    const refresh = () => { submit.disabled = input.value.replace(/[\s-]/g, '').length !== 8; };
    input.value = value && codeText(value);
    refresh();
    input.addEventListener('input', () => { errorLine.textContent = ''; refresh(); });
    if (window.matchMedia?.('(pointer: fine)').matches) input.focus({ preventScroll: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true; input.disabled = true; submit.textContent = '확인하고 있어요…';
      try {
        const found = await window.DeviceSync.look(input.value);
        if (form.isConnected) run(found);
      } catch (error) {
        if (!form.isConnected) return;
        input.disabled = false; submit.innerHTML = submitLabel; errorLine.textContent = error.message;
        refresh();
      }
    });
  }
  const codeText = code => code.length === 8 ? code.slice(0, 4) + '-' + code.slice(4) : code;
  function codeStart(next, value = '') {
    codeModal({ title: '코드로 시작', value, submitLabel: uiIcon('play') + '다음', onBack: () => authModal({ next }), run: found => authModal({ next, code: found }) });
  }
  // 놀이 한도를 고르면 수첩이 열린다. 서버에서 받은 수첩이면 그 기록을 붙이고, 아직 서버에 없는 수첩이면 등록한 뒤
  // 「내 수첩 코드」를 수첩마다 한 번 보여 준다. 서버 답이 늦으면 기다리지 않고 시작한다(다음에 비밀번호로 열 때 등록한다).
  const ENROLL_WAIT_MS = 5000;
  function chooseLimit(opening, next, remember) {
    const { choice, message, pin, server, made, discard } = opening;
    const sync = window.DeviceSync;
    const opened = (text, keep = false) => {
      if (remember === true) removeLocal(REMEMBER_KEY);
      else if (remember === false) writeLocal(REMEMBER_KEY, 'false');
      sessionLocked = false;
      if (server) sync.attach(server);
      // 알림은 코드 창을 닫은 뒤에 띄운다(창 위에 뜨면 「모험 시작」을 덮는다).
      const start = () => { closeModal(); toast(text, keep); if (next) next(); else render(); };
      const enter = twin => {
        if (!S.user) return;
        closeModal();
        if (twin) twinModal(twin, () => firstCodeModal(start)); else firstCodeModal(start);
      };
      if (!sync?.needsAccount) { enter(); return; }
      modalRoot.afterDismiss = null;
      for (const control of modalRoot.querySelectorAll('button, input')) control.disabled = true;
      const waited = new Promise(resolve => setTimeout(resolve, ENROLL_WAIT_MS));
      let entered = false;
      const enrolled = sync.enroll(pin).then(result => {
        if (entered && result.twin) sync.drop(result.twin);
        return result.twin;
      }, () => undefined);
      void Promise.race([enrolled, waited]).then(twin => { entered = true; enter(twin); });
    };
    // 고르지 않고 닫았을 때(2026-12-12 세미 님 결정): 새 수첩은 「제한 없음」으로 만들고 그렇게 했다고 알린다. 있던 수첩을 여는 중이면 열지 않고 알리기만 한다.
    const dismissed = made ? () => {
      try { choice.start('none', 0); }
      catch (error) { discard?.(); toast(error.message); return; }
      opened('제한 없음으로 새 수첩을 만들었어요!', true);
      window.DeviceSync?.flush();
    } : () => { discard?.(); toast('아직 수첩을 열지 않았어요. 놀이 한도를 고르면 열려요.'); };
    playLimitModal(choice, () => opened(message), dismissed);
  }
  const codeCard = ({ name, code }) => `<div class="sync-id"><p class="sync-name">${escape(name)}</p><p class="sync-code" aria-label="수첩 코드 ${[...code].join(' ')}">${codeText(code)}</p></div>`;
  function firstCodeModal(start) {
    const account = window.DeviceSync?.account;
    if (!account || account.shown) { start(); return; }
    showModal('<h2 id="modal-title">내 수첩 코드</h2>', `<div class="sync-form">${codeCard(account)}<button type="button" class="button full secondary sync-button" data-action="code-copy">${uiIcon('pencil')}복사하기</button><button type="button" class="button full sync-button" data-code-start>${uiIcon('play')}모험 시작</button></div>`, 'modal--form');
    modalRoot.querySelector('.modal-header .close-button')?.remove();
    modalRoot.querySelector('.modal-backdrop').dataset.outside = 'keep';
    const go = modalRoot.querySelector('[data-code-start]');
    go.addEventListener('click', () => { window.DeviceSync.codeShown(); start(); });
    go.focus({ preventScroll: true });
  }
  async function copyCode() {
    const account = window.DeviceSync?.account;
    if (!account) return;
    try { await window.navigator.clipboard.writeText(codeText(account.code)); toast('코드를 복사했어요.'); }
    catch { toast('복사하지 못했어요. 코드를 적어 두세요.'); }
  }
  const joinNote = (code, caught) => `지금 수첩 ${S.state.caught.length}마리와 ${codeText(code)} 수첩 ${caught}마리가 한 수첩이 돼요.`;
  // 이 기기 수첩과 이름·비밀번호가 같은 수첩이 서버에 있을 때. 따로 두면 번호 붙은 이름으로 등록한다.
  function twinModal(twin, done) {
    const settle = together => window.DeviceSync.settleTwin(twin, together).catch(error => toast(error.message)).then(done);
    confirmModal({ title: '두 수첩을 합칠까요?', notes: [joinNote(twin.account.code, twin.state.caught.length)], confirmLabel: uiIcon('partner') + '합치기', cancelLabel: '따로 두기', onCancel: () => { closeModal(); void settle(false); }, onConfirm: () => void settle(true) });
    modalRoot.querySelector('.modal-backdrop').dataset.outside = 'keep';
  }
  const PLAY_LIMIT_OPTIONS = {
    none: { label: '제한 없음', defaultAmount: 0 },
    catches: { label: '잡기', unit: '마리', amountLabel: '잡을 마릿수', defaultAmount: 1 },
    time: { label: '시간', unit: '분', amountLabel: '놀이 시간(분)', defaultAmount: 10 }
  };
  // onDismiss: 수첩을 만들거나 여는 중에 뜬 창을 고르지 않고 닫았을 때 할 일. 고르기 전에는 수첩을 저장하지 않으므로(js/storage.js playChoice)
  // 말없이 닫히면 가입이 안 된 줄 모른다. 「내 수첩 만들기」 버튼 자리가 이 창의 바깥이라 그 자리를 한 번 더 누르면 닫히던 것도 막는다(X·Esc 는 그대로).
  function playLimitModal(choice, onStart = closeModal, onDismiss = null) {
    const options = Object.entries(PLAY_LIMIT_OPTIONS).map(([mode, option]) => {
      const isDefault = mode === choice.limit.mode;
      const amount = isDefault ? choice.limit.amount : option.defaultAmount;
      const input = option.unit ? `<label class="form-field play-limit-amount"><input name="amount" type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" aria-label="${option.amountLabel}" aria-describedby="play-limit-error" value="${amount}"><span aria-hidden="true">${option.unit}</span></label>` : '';
      return `<form id="play-limit-${mode}" class="play-limit-option" novalidate><button class="button${isDefault ? '' : ' secondary'}" type="submit" data-play-mode="${mode}">${option.label}</button>${input}</form>`;
    }).join('');
    showModal('<h2 id="modal-title" tabindex="-1">이번 놀이 한도</h2>', `<div class="play-limit-options">${options}</div><p class="form-error" id="play-limit-error" role="alert"></p>`, 'modal--play-limit');
    modalRoot.querySelector('#modal-title')?.focus({ preventScroll: true });
    if (onDismiss) {
      modalRoot.querySelector('.modal-backdrop').dataset.outside = 'keep';
      modalRoot.afterDismiss = onDismiss;
    }
    const errorLine = modalRoot.querySelector('#play-limit-error');
    for (const mode of Object.keys(PLAY_LIMIT_OPTIONS)) {
      const form = modalRoot.querySelector(`#play-limit-${mode}`);
      const input = mode === 'none' ? null : form.elements.amount;
      input?.addEventListener('input', () => { errorLine.textContent = ''; input.removeAttribute('aria-invalid'); });
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (!form.isConnected || document.hidden) return;
        const value = input?.value.normalize('NFKC').trim();
        const amount = input ? (/^\d+$/.test(value) ? Number(value) : NaN) : 0;
        if (!R.validPlayLimitAmount(mode, amount)) {
          errorLine.textContent = `1부터 ${R.PLAY_LIMIT_MAX[mode]}까지 숫자로 적어 주세요.`;
          input.setAttribute('aria-invalid', 'true');
          input.focus({ preventScroll: true });
          return;
        }
        try { choice.start(mode, amount); }
        catch (error) { errorLine.textContent = error.message; return; }
        onStart();
        window.DeviceSync?.flush();
      });
    }
  }
  // 부모님 설정 하나에 소리·학습 단계·계정·출처를 모은다. 설명은 줄마다 한 줄까지만.
  // 소리는 「소리」 한 줄(2026-11-15 사용자 「설정에서 소리 너무 옵셔널해 1개 설정으로 해줘」 — 효과음·배경 음악·문제 읽어 주기·음성 안내 넷을 하나로).
  // 평소(저장됨·저장 중·준비 중)에는 빈 글. 서버에 저장이 안 되는 상태일 때만 경고 한 줄.
  const QUIET_STATUS = ['이 기기에 저장했어요', '이 기기에 저장되어 있어요', '서버에 저장되어 있어요', '서버에 저장했어요', '저장하고 있어요…', '친구를 만날 준비 중'];
  function saveWarning() {
    if (QUIET_STATUS.includes(S.status)) return '';
    return `<p class="setting-warning" role="status"><span class="ui-icon icon-hint" aria-hidden="true"></span>${escape(S.status)}</p>`;
  }
  function settingsModal() {
    if (screen === 'rest') return;
    window.FeatureTour?.visited('settings');
    const settings = S.state.settings;
    // 아이콘이 먼저, 글자는 짧게. 글을 못 읽어도 켜짐·꺼짐과 과목을 그림으로 알아본다.
    const icon = name => name ? `<span class="ui-icon icon-${name}" aria-hidden="true"></span>` : '';
    const choice = (attributes, label, active, iconName = '') => `<button ${attributes} class="${active ? 'active' : ''}" aria-pressed="${active}">${icon(iconName)}${label}</button>`;
    const onOff = (attribute, enabled, onIcon, offIcon) => choice(`data-${attribute}="true"`, '켜기', enabled, onIcon) + choice(`data-${attribute}="false"`, '끄기', !enabled, offIcon);
    const areaIcons = { mixed: 'star', math: 'math', korean: 'korean', english: 'english', creative: 'creative' };
    const row = (heading, controls, note = '', extra = '') => `<div class="setting-row${extra ? ' setting-row--' + extra : ''}"><h3>${heading}</h3><div class="toggle-group">${controls}</div>${note ? `<p class="setting-note">${note}</p>` : ''}</div>`;
    // 접는 묶음(2026-11-30 세미 님 시안 A): 첫 화면엔 캐릭터·소리·나이·문제 종류·기록 지키기만, 세부 단계와 수첩·안내 버튼은 접어 둔다.
    // 고를 때마다 창을 다시 그리므로 열려 있던 묶음은 다시 그린 뒤에도 연다.
    const openGroups = new Set([...(modalRoot.querySelectorAll?.('.modal--settings details[data-group][open]') || [])].map(group => group.dataset.group));
    const group = (id, iconName, title, note, body) => `<details class="setting-more" data-group="${id}"${openGroups.has(id) ? ' open' : ''}><summary><span class="setting-more-title">${icon(iconName)}${title}</span><span class="setting-more-note">${note}</span></summary><div class="setting-more-body">${body}</div></details>`;
    const signedIn = S.user && !S.needsLogin;
    const previousScroll = modalRoot.querySelector?.('.modal')?.scrollTop || 0;
    // 캐릭터: 튜토리얼에서 고른 남자·여자를 작은 앞모습 그림 두 개로 바꾼다(필드 도트·전투 뒷모습이 함께 바뀜).
    const look = trainerLook();
    const lookChoice = ({ id, name }) => `<button data-trainer-look="${id}" class="setting-look${look === id ? ' active' : ''}" aria-pressed="${look === id}"><img src="img/art/trainer-front-${id}.webp" alt="" draggable="false">${name}</button>`;
    // 나이 칩은 네 과목을 한꺼번에, 「과목별로 다르게」의 − 나이 + 는 그 과목만 바꾼다(GameRules.AGE_LEVELS, 2026-12-02 세미 님).
    const age = R.ageOf(settings);
    const subjectAges = R.SUBJECTS.map(subject => ({ subject, age: R.subjectAge(settings, subject) }));
    const subjectSummary = age ? `모두 ${age}세` : subjectAges.map(item => `${areas[item.subject]} ${item.age}세`).join(' · ');
    // 「문제로 맞추기」(1.11.0 시작 진단을 다시): 과목마다 지금 나이에서 출발한다. 수첩을 연 부모만. 펼쳤을 때만 보이고,
    // 설정 창이 스크롤 없이 들어가도록 새 줄 대신 「과목별로 다르게」 제목 줄 오른쪽 빈자리에 둔다(css/app.css .setting-placement).
    const subjectRows = `<div class="subject-ages">${subjectAges.map(item => ageStepper(item.subject, item.age, 'data-subject-age')).join('')}</div>` +
      (signedIn ? `<div class="setting-placement"><button class="button secondary small" data-action="placement-open" aria-label="문제 풀고 과목 나이 다시 맞추기">${icon('star')}문제로 맞추기</button></div>` : '');
    // 기록 지키기: 수첩 코드(수첩을 연 부모만)·백업·복원. 서버에 저장이 안 되는 동안에만 경고 한 줄(saveWarning).
    // 수첩을 안 열었으면 「로그인」이 여기 맨 앞이다.
    const records = signedIn
      ? button(icon('partner') + '수첩 코드', 'sync-open', true, true)
      : button(icon('trainer') + '로그인', 'account', false, true);
    // 수첩·안내(접힘): 로그아웃·처음부터 다시 하기(로그인했을 때만, 확인 창 resetModal)·소개 다시 보기(처음 화면 버튼을 가리키므로 처음 화면에서만)·안내.
    // 같은 아이콘이던 두 쌍(처음부터 다시 하기·소개 다시 보기, 이용 안내·출처)은 아이콘을 나눈다.
    // 「수첩 지우기」는 「로그아웃」 바로 뒤: 폰 세로에서 둘이 한 줄에 들어가 줄 수가 늘지 않는다.
    const notebook = [
      signedIn ? button(icon('back') + '로그아웃', 'logout', true, true) + button(icon('close') + '수첩 지우기', 'notebook-remove-open', true, true) + button(icon('retry') + '처음부터 다시 하기', 'reset-open', true, true) : '',
      screen === 'title' ? button(icon('play') + '소개 다시 보기', 'feature-tour', true, true) : '',
      button(icon('hint') + '이용 안내', 'legal', true, true),
      button(icon('music-on') + '그림·소리 출처', 'credits', true, true),
      button(icon('pencil') + '부모님 제안·오류 제보', 'feedback', true, true)
    ].join('');
    const notebookNote = [signedIn ? '로그아웃 · 지우기 · 다시 하기' : '', '이용 안내 · 출처 · 제보'].filter(Boolean).join(' · ');
    const changeLimit = signedIn ? '<button class="button secondary small" data-action="play-limit-open">한도 바꾸기</button>' : '';
    showModal(`<div class="settings-heading"><h2 id="modal-title">설정</h2>${changeLimit}</div>`, [
      row('캐릭터', Tutorial.LOOKS.map(lookChoice).join('')),
      row('소리', onOff('sound', soundOn(), 'sound-on', 'sound-off')),
      row('나이', R.AGE_LEVELS.map(({ age: rowAge }) => choice(`data-age="${rowAge}"`, `${rowAge}세`, age === rowAge)).join(''), '고르면 모든 과목이 이 나이로 맞춰져요.', 'age'),
      row('문제 종류', Object.entries(areas).map(([id, name]) => choice(`data-area="${id}"`, name, settings.area === id, areaIcons[id])).join(''), '', 'tiles'),
      group('subjects', 'hint', '과목별로 다르게', subjectSummary, subjectRows),
      `<div class="setting-row setting-records"><h3>기록 지키기</h3>${signedIn ? saveWarning() : ''}<div class="record-actions">${records}${button(icon('gift') + '기록 백업', 'backup-export', true, true)}${button(icon('map') + '기록 복원', 'backup-import', true, true)}</div></div>`,
      group('notebook', 'pencil', '수첩·안내', notebookNote, `<div class="setting-row setting-footer">${notebook}</div>`)
    ].join(''), 'modal--settings');
    const dialog = modalRoot.querySelector?.('.modal');
    if (dialog && previousScroll) dialog.scrollTop = previousScroll;
  }
  function showCredits() {
    showModal('<h2 id="modal-title">그림·소리 출처</h2>', '<div class="asset-credits"><p>포켓몬 이름·타입·공식 그림·스프라이트·울음소리: <a href="https://pokeapi.co/" target="_blank" rel="noopener noreferrer">PokeAPI</a>.</p><p>숲·마을·사막 배틀 배경: Nidhoggn, <a href="https://opengameart.org/content/backgrounds-3" target="_blank" rel="noopener noreferrer">Backgrounds</a>, CC0.</p><p>바다 배틀 배경: CraftPix.net 2D Game Assets, <a href="https://opengameart.org/content/beach-2d-backgrounds" target="_blank" rel="noopener noreferrer">Beach 2D Backgrounds</a>, <a href="https://static.opengameart.org/OGA-BY-3.0.txt" target="_blank" rel="noopener noreferrer">OGA-BY 3.0</a>.</p><p>문제 그림: <a href="https://arasaac.org" target="_blank" rel="noopener noreferrer">ARASAAC 픽토그램</a> — 저작자 Sergio Palao, 소유 아라곤 자치정부(스페인), <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-SA 4.0</a>.</p><p>필드 도트 타일: <a href="https://pixel-boy.itch.io/ninja-adventure-asset-pack" target="_blank" rel="noopener noreferrer">Ninja Adventure</a>, pixel-boy, CC0.</p><p>필드 동행 픽셀 포켓몬: <a href="https://github.com/PMDCollab/SpriteCollab" target="_blank" rel="noopener noreferrer">PMDCollab SpriteCollab</a>. <a href="https://github.com/semi0x3b/PokeAdventure/blob/main/docs/field-sprites/CREDITS.md" target="_blank" rel="noopener noreferrer">포켓몬별 작가·출처·사용 조건</a>을 확인해 주세요.</p><p>타이틀 로고·지역 그림·출석 도장·기분 스티커·트레이너: 이 게임을 위해 만든 그림.</p><p>아이콘: <a href="https://kenney.nl/assets/game-icons" target="_blank" rel="noopener noreferrer">Kenney</a>, CC0.</p><p>배경 음악·징글: <a href="https://pixel-boy.itch.io/ninja-adventure-asset-pack" target="_blank" rel="noopener noreferrer">Ninja Adventure</a>(Pixel-boy·AAA), CC0.</p><p>글씨: <a href="https://hangeul.naver.com/font/nanum" target="_blank" rel="noopener noreferrer">나눔스퀘어라운드</a>(NAVER)에서 쓰는 글자만 남겨 이름을 바꾼 Adventure Round, <a href="css/fonts/OFL.txt" target="_blank" rel="noopener noreferrer">SIL OFL 1.1</a>. 따라 쓰기 글자는 나눔고딕·Andika 윤곽, OFL.</p><p>효과음은 브라우저에서 합성합니다.</p><p>기존 포켓몬 게임 음악·주제가는 넣지 않았습니다.</p></div>');
  }
  // 수첩 코드(부모 안내라 존댓말, js/device-sync.js): 다른 기기에서 여는 이름과 코드, 맞춘 시각. 아직 서버에 없는 수첩이면 「코드 만들기」만 보인다.
  function syncTime(time) { return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' }).format(time); }
  function syncStatusLine() {
    const status = window.DeviceSync.status;
    if (['offline', 'error', 'off', 'unlinked'].includes(status.state)) return escape(status.message);
    if (!window.DeviceSync.account) return '아직 이 기기에만 있어요.';
    return status.at ? `${syncTime(status.at)}에 맞췄어요` : '맞추고 있어요…';
  }
  function syncModal() {
    if (!S.user || screen === 'rest' || !window.DeviceSync) return;
    const account = window.DeviceSync.account;
    const statusLine = `<p class="sync-status" id="sync-status" role="status">${syncStatusLine()}</p>`;
    const body = account
      ? `${codeCard(account)}${statusLine}<div class="sync-actions sync-actions--sheet"><button type="button" class="button sync-button" data-action="code-copy">${uiIcon('pencil')}복사하기</button><button type="button" class="button secondary sync-button" data-action="pin-change">비밀번호 바꾸기</button><button type="button" class="button secondary sync-button" data-action="code-merge">코드 합치기</button></div>`
      : `${statusLine}<button type="button" class="button full sync-button" data-action="code-make">${uiIcon('star')}코드 만들기</button>`;
    showModal('<h2 id="modal-title">수첩 코드</h2>', `<div class="sync-form">${body}<p class="sync-privacy">이름과 게임 기록을 서버에 보관해요.</p></div>`, 'modal--form');
  }
  function makeCodeModal() {
    authModal({ confirm: { heading: '부모님 확인', run: async pin => {
      await S.confirmPin(pin);
      const { twin } = await window.DeviceSync.enroll(pin);
      window.DeviceSync.codeShown();
      return () => twin ? twinModal(twin, () => { window.DeviceSync.codeShown(); syncModal(); }) : syncModal();
    } } });
  }
  function changePinModal() {
    authModal({ confirm: { heading: '부모님 확인', run: async pin => {
      await S.confirmPin(pin);
      return () => authModal({ confirm: { heading: '새 비밀번호', run: async newPin => {
        await window.DeviceSync.changePin(newPin);
        return () => { syncModal(); toast('모든 기기에서 새 비밀번호로 바뀌어요.'); };
      } } });
    } } });
  }
  function mergeModal() {
    codeModal({ title: '코드 합치기', submitLabel: '다음', onBack: syncModal, run: found => {
      const again = message => { mergeModal(); modalRoot.querySelector('#code-form').elements.code.value = codeText(found.code); modalRoot.querySelector('#code-error').textContent = message; };
      if (found.code === window.DeviceSync.account?.code) { again('이 수첩의 코드예요.'); return; }
      confirmModal({
        title: '두 수첩을 합칠까요?', notes: [joinNote(found.code, found.caught)], confirmLabel: uiIcon('partner') + '합치기', onCancel: syncModal,
        onConfirm: () => window.DeviceSync.merge(found.code).then(() => { syncModal(); toast(`${S.state.caught.length}마리 수첩이 됐어요!`); }, error => again(error.message))
      });
    } });
  }
  // 확인 창(브라우저 기본 확인 창 대신 게임 창 — 같은 글씨·버튼, 부모 안내라 존댓말): 할 일 버튼 하나와 「그만두기」 하나.
  // 머리의 X 는 「그만두기」와 같은 일이라 뺀다(한 화면에 같은 일 버튼 둘 금지). Esc·창 바깥 누르기는 「그만두기」(data-action=close-modal)를 누른다.
  // 「그만두기」는 창을 다 닫지 않고 onCancel(보던 창으로 돌아가기)을 한다. 할 일을 누르면 두 버튼을 잠그고 onConfirm 을 한 번만 부른다.
  function confirmModal({ title, notes, warning = '', confirmLabel, cancelLabel = '그만두기', variant = '', onConfirm, onCancel }) {
    if (screen === 'rest') return;
    const paragraphs = notes.map(note => `<p class="reset-note">${escape(note)}</p>`).join('') + (warning ? `<p class="reset-warning">${escape(warning)}</p>` : '');
    showModal(`<h2 id="modal-title">${escape(title)}</h2>`, `<div class="confirm-body">${paragraphs}<div class="reset-actions"><button type="button" class="button" data-confirm-ok>${confirmLabel}</button><button type="button" class="button secondary" data-action="close-modal">${escape(cancelLabel)}</button></div></div>`, ['modal--form modal--confirm', variant].filter(Boolean).join(' '));
    modalRoot.querySelector('.modal-header .close-button')?.remove();
    const ok = modalRoot.querySelector('[data-confirm-ok]');
    const cancel = modalRoot.querySelector('.confirm-body [data-action=close-modal]');
    cancel.addEventListener('click', event => {
      event.stopPropagation();
      if (ok.disabled) return;
      onCancel();
    });
    ok.addEventListener('click', () => {
      if (ok.disabled) return;
      ok.disabled = true;
      cancel.disabled = true;
      onConfirm();
    });
    ok.focus({ preventScroll: true });
  }
  window.addEventListener('syncchange', () => {
    const line = modalRoot.querySelector?.('#sync-status');
    if (line) line.innerHTML = syncStatusLine();
  });
  // 처음부터 다시 하기 확인 창(부모 안내라 존댓말): 지워지는 것·남는 것·되돌릴 수 없음을 짧게 적고, 비밀번호 4자리(로그인 창 PIN 칸과 같은 꼴,
  // 숫자 키보드)를 다 넣어야 「지우고 처음부터」가 켜진다. 요청 중에는 닫기·그만두기·지우기를 모두 잠근다.
  // 성공하면 js/storage.js 가 'progressreset' 을 내고 startOver 가 기기 기록 정리·처음 화면·알림을 맡는다.
  function resetModal() {
    if (!S.user) return;
    const icon = name => `<span class="ui-icon icon-${name}" aria-hidden="true"></span>`;
    const submitLabel = text => icon('retry') + text;
    showModal('<h2 id="modal-title">처음부터 다시 할까요?</h2>', `<form id="reset-form" class="reset-form" novalidate><p class="reset-note">잡은 포켓몬 ${S.state.caught.length}마리, 출석 도장, 기분 스티커, 글자 쓰기 기록이 지워져요.</p><p class="reset-note">학습 단계와 소리 설정은 그대로 남아요.</p><p class="reset-warning">되돌릴 수 없어요.${window.DeviceSync?.account?.devices > 1 ? ' 이 코드를 쓰는 다른 기기의 기록도 지워져요.' : ''}</p><label class="form-field pin-field">숫자 4자리 비밀번호<input class="pin-input" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"><span class="pin-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span></label><div class="form-error" id="reset-error" role="alert"></div><div class="modal-actions reset-actions"><button class="button" type="submit" disabled>${submitLabel('지우고 처음부터')}</button><button type="button" class="button secondary" data-action="close-modal">그만두기</button></div></form>`, 'modal--form');
    const owner = S.user?.name;
    pinConfirmForm(modalRoot.querySelector('#reset-form'), submitLabel('지우고 처음부터'), submitLabel('지우고 있어요…'), async (value, form) => {
      const sync = window.DeviceSync;
      await S.reset(value, sync?.linked ? sync.resetServer : undefined);
      // 보통은 'progressreset' 이 이미 창을 닫고 처음 화면으로 갔다. 신호가 없었던 경우에도 같은 정리를 한다.
      if (form.isConnected && owner && owner === S.user?.name) startOver(owner);
    });
  }
  // 비밀번호 4자리를 다 넣어야 확인 버튼이 켜지는 창의 공통 동작(처음부터 다시 하기·수첩 지우기). 요청 중에는 닫기·그만두기·확인을 모두 잠근다.
  function pinConfirmForm(form, label, busyLabel, run) {
    // 머리의 X 는 「그만두기」와 같은 일이라 뺀다(Esc·창 바깥은 「그만두기」를 누른다).
    modalRoot.querySelector('.modal-header .close-button')?.remove();
    const pin = form.elements.pin;
    const submit = form.querySelector('[type=submit]');
    const errorLine = form.querySelector('.form-error');
    const refresh = () => {
      pin.value = pin.value.replace(/\D/g, '').slice(0, 4);
      form.querySelectorAll('.pin-dots i').forEach((dot, index) => dot.classList.toggle('on', index < pin.value.length));
      submit.disabled = pin.value.length !== 4;
    };
    form.addEventListener('input', refresh);
    // 키보드가 있는 기기(마우스)는 바로 칠 수 있게 비밀번호 칸에 둔다. 손가락 기기는 칸을 눌러 숫자 키보드를 연다.
    if (window.matchMedia?.('(pointer: fine)').matches) pin.focus({ preventScroll: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const value = pin.value;
      const controls = [...modalRoot.querySelectorAll('button'), pin];
      for (const control of controls) control.disabled = true;
      submit.innerHTML = busyLabel;
      errorLine.textContent = '';
      try { await run(value, form); }
      catch (error) {
        if (!form.isConnected) return;
        for (const control of controls) control.disabled = false;
        errorLine.textContent = error.message;
        submit.innerHTML = label;
        pin.value = '';
        refresh();
        pin.focus({ preventScroll: true });
      }
    });
  }
  // 수첩 지우기(1.13.0, 부모 안내라 존댓말): 지금 열린 수첩만 지운다. 비밀번호 4자리를 다시 넣고 한 번 더 확인해야 지워진다. 다른 수첩은 그대로다.
  // 서버에 있는 수첩이면(1.24.0) 「이 기기에서만 빼기」와 「서버에서도 지우기」 가운데 먼저 고른다.
  function removeNotebookModal() {
    if (!S.user) return;
    if (!window.DeviceSync?.account) { removePinModal(false); return; }
    showModal('<h2 id="modal-title">수첩을 지울까요?</h2>', `<div class="sync-form"><button type="button" class="button full sync-button" data-remove="here">${uiIcon('back')}이 기기에서만 빼기</button><button type="button" class="button full secondary sync-button" data-remove="server">${uiIcon('close')}서버에서도 지우기</button></div>`, 'modal--form');
    modalRoot.querySelector('[data-remove=here]').addEventListener('click', () => removePinModal(false));
    modalRoot.querySelector('[data-remove=server]').addEventListener('click', () => removePinModal(true));
  }
  function removePinModal(everywhere) {
    const name = S.user.name, sync = window.DeviceSync, account = sync?.account;
    const label = uiIcon('close');
    const place = everywhere ? '이 기기와 서버에서' : '이 기기에서';
    showModal('<h2 id="modal-title">수첩을 지울까요?</h2>', `<form id="remove-form" class="reset-form" novalidate><p class="reset-note">「${escape(name)}」 수첩의 잡은 포켓몬 ${S.state.caught.length}마리와 모든 기록이 ${place} 지워져요.</p>${everywhere || !account ? '<p class="reset-warning">되돌릴 수 없어요.</p>' : ''}<label class="form-field pin-field">숫자 4자리 비밀번호<input class="pin-input" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"><span class="pin-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span></label><div class="form-error" id="remove-error" role="alert"></div><div class="modal-actions reset-actions"><button class="button" type="submit" disabled>${label}다음</button><button type="button" class="button secondary" data-action="close-modal">그만두기</button></div></form>`, 'modal--form');
    pinConfirmForm(modalRoot.querySelector('#remove-form'), label + '다음', label + '확인하고 있어요…', async (value, form) => {
      const remove = await S.confirmRemove(value);
      // 이 기기에서만 뺄 때는 아직 못 올린 기록부터 올린다. 못 올렸으면 그 기록은 사라진다고 알린다.
      if (account && !everywhere) await sync.syncNow();
      if (!form.isConnected || S.user?.name !== name) return;
      const kept = account && sync.status.state === 'synced';
      const reopen = everywhere ? `이름으로도 ${codeText(account.code)} 코드로도 다시 열 수 없어요.` : account && !kept ? '아직 서버에 올리지 못한 기록은 사라져요.' : '';
      confirmModal({
        title: '정말 지울까요?',
        notes: [`「${name}」 수첩이 ${place} 지워져요.`, ...(kept && !everywhere ? [`${account.name} 이름이나 ${codeText(account.code)} 코드로 다시 열 수 있어요.`] : [])],
        warning: reopen,
        confirmLabel: label + (everywhere ? '모두 지우기' : '수첩 지우기'),
        onCancel: closeModal,
        onConfirm: () => void removeNotebook(remove, name, everywhere)
      });
    });
  }
  const UNLINK_WAIT_MS = 5000;
  async function removeNotebook(remove, name, everywhere = false) {
    // 이름별 기기 기록(안내를 본 기록·최근 낸 문제·도장판 본 날·글자 쓰기 하루 한도)의 칸 이름은 수첩이 열려 있을 때 모아 둔다.
    const keys = [partyGuideKey(), recentQuestionsKey(), recentPatternsKey(), reviewKey(), resultsKey(), stampBoardKey(name), 'pa.wordbook.day:' + encodeURIComponent(name)];
    // 서버에서 이 기기를 먼저 뺀다(묶음 열쇠가 있어야 뺄 수 있다). 오프라인이거나 5초 안에 답이 없어도 이 기기 기록은 지운다.
    // 그때 서버에 남는 이 기기 등록은 서버 기록이 지워질 때 함께 사라진다. 다른 기기와 서버 기록은 건드리지 않는다.
    if (window.DeviceSync?.linked) {
      // 답을 기다리는 동안(길면 5초) 눌린 확인 버튼에 진행을 적는다.
      const ok = modalRoot.querySelector?.('[data-confirm-ok]');
      if (ok) ok.textContent = '지우는 중…';
      if (everywhere) {
        // 서버에서 지우지 못했으면 이 기기 기록도 그대로 둔다.
        try { await window.DeviceSync.eraseServer(); }
        catch (error) { closeModal(); toast(error.message); return; }
      } else await Promise.race([window.DeviceSync.unlinkDevice().catch(() => {}), new Promise(resolve => setTimeout(resolve, UNLINK_WAIT_MS))]);
    }
    try { remove(); }
    catch (error) { closeModal(); toast(error.message); return; }
    for (const key of keys) removeLocal(key);
    window.FeatureTour?.forget?.(name);
    window.VoiceGuide?.forget?.(name);
    window.Wordbook?.forget?.(name);
    window.JumpRun?.forget?.(name);
    window.Routine?.forget?.(name);
    toast('수첩을 지웠어요.');
  }
  // 처음부터 다시 하기(js/storage.js 'progressreset' — 이 기기·다른 기기·관리자 스크립트로 이 계정을 초기화했다는 신호, 한 번):
  // 이 기기에 남은 그 계정의 처음 한 번 기록(기능 소개·같이 다닐 친구 안내·도장판 본 날·음성 안내 횟수·글자 쓰기 다 쓴 낱말)을
  // 지우고, 하던 배틀·필드·최근 문제를 버린 뒤 처음 화면으로. 필드 확대 배율(field-zoom)은 기기 화면 설정이라 남긴다.
  // 처음 화면은 한 번 그대로 보여 주고(titleHeldFor) 「시작」을 누르면 잡은 포켓몬 0마리라 지금 규칙대로 튜토리얼부터.
  function startOver(name) {
    for (const key of [partyGuideKey(), recentQuestionsKey(), recentPatternsKey(), reviewKey(), stampBoardKey(name)]) removeLocal(key);
    window.FeatureTour?.forget?.(name);
    window.VoiceGuide?.forget?.(name);
    window.Wordbook?.forget?.(name);
    window.JumpRun?.forget?.(name);
    window.Routine?.forget?.(name);
    battle = null; field = null; questions = []; nameOptions = [];
    lastCaughtId = null; newBadgeId = null; partyGuideSlot = null; levelGuideSlot = null;
    encounterTargetId = null;
    dexFilter = 'all'; dexGen = 1; dexQuery = ''; dexSelected = null; dexPage = 'list'; for (const key in dexScroll) delete dexScroll[key];
    returnScreen = 'title'; fieldHintShown = false;
    travelEpoch++;
    closeModal();
    titleHeldFor = name;
    // 처음 화면을 새로 들어온 것처럼(톡톡 등장·「모험 시작」 안내 말) 그린다.
    main.innerHTML = '';
    setScreen('title');
    toast('처음부터 다시 시작해요!');
  }
  window.addEventListener('progressreset', event => {
    const name = event.detail?.name;
    if (name && name === S.user?.name) startOver(name);
  });
  // 하루 기분 스티커(2026-11-26 사용자 「매일 감정 스티커판 … 출석체크 하는데 넣으면」): 출석 도장 창 아래에서 오늘 기분을 고르면
  // 오늘 도장과 달력 오늘 칸에 그 색 스티커가 붙는다. 오늘 것만 다시 고를 수 있고 지난 날은 그대로 남는다. 어떤 기분이든 보상은 같다(없다).
  const MOOD_LABELS = { joy: '기쁨', sad: '슬픔', calm: '편안함', angry: '화남' };
  let moodMonth = '';
  function todayMood() { return S.state.moods?.[todayKey()] || null; }
  function moodSticker(mood, className, alt = '') {
    if (!MOOD_LABELS[mood]) return '';
    return `<img class="${className}" src="img/art/moods/${mood}.webp" alt="${escape(alt)}" draggable="false">`;
  }
  function monthShift(month, step) {
    const [year, index] = month.split('-').map(Number);
    const moved = new Date(Date.UTC(year, index - 1 + step, 1));
    return moved.toISOString().slice(0, 7);
  }
  function moodBoard() {
    const today = todayKey();
    const picked = todayMood();
    const moods = S.state.moods || {};
    const thisMonth = today.slice(0, 7);
    // 지난 달은 첫 스티커를 붙인 달까지만 넘긴다.
    const firstMonth = Object.keys(moods).sort()[0]?.slice(0, 7) || thisMonth;
    const [year, month] = moodMonth.split('-').map(Number);
    const blanks = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const heads = ['일', '월', '화', '수', '목', '금', '토'].map(name => `<li class="mood-day-name" aria-hidden="true">${name}</li>`).join('');
    const empty = '<li class="mood-day blank" aria-hidden="true"></li>'.repeat(blanks);
    const cells = Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const key = `${moodMonth}-${String(day).padStart(2, '0')}`;
      const mood = moods[key];
      const classes = 'mood-day' + (key === today ? ' today' : '') + (key > today ? ' future' : '') + (mood ? ' has-mood' : '');
      const label = `${month}월 ${day}일${mood ? ' ' + MOOD_LABELS[mood] : ''}`;
      return `<li class="${classes}" aria-label="${label}"><span class="mood-date" aria-hidden="true">${day}</span>${moodSticker(mood, 'mood-day-sticker')}</li>`;
    }).join('');
    const picks = Object.entries(MOOD_LABELS).map(([mood, label]) =>
      `<button class="mood-pick mood-pick--${mood}${picked === mood ? ' on' : ''}" data-action="mood" data-mood="${mood}" aria-pressed="${picked === mood}">${moodSticker(mood, 'mood-pick-sticker')}<span>${label}</span></button>`).join('');
    const previous = moodMonth > firstMonth ? '' : ' disabled';
    const next = moodMonth < thisMonth ? '' : ' disabled';
    return `<h3 class="mood-ask" id="mood-title">${picked ? '오늘 기분 스티커' : '오늘 기분은 어때?'}</h3><div class="mood-picks">${picks}</div>`
      + `<div class="mood-month"><button class="mood-month-step" data-action="mood-month" data-step="-1" aria-label="지난 달"${previous}><span aria-hidden="true">◀</span></button><strong>${month}월</strong><button class="mood-month-step" data-action="mood-month" data-step="1" aria-label="다음 달"${next}><span aria-hidden="true">▶</span></button></div>`
      + `<ol class="mood-calendar">${heads}${empty}${cells}</ol>`;
  }
  function redrawMoodBoard() {
    const board = modalRoot.querySelector('.mood-board');
    if (board) board.innerHTML = moodBoard();
  }
  function pickMood(mood) {
    if (!S.user || !MOOD_LABELS[mood]) return;
    const today = todayKey();
    if (todayMood() !== mood) S.update({ moods: { ...(S.state.moods || {}), [today]: mood } });
    // 저장을 못 했으면(다른 창 초기화 등) 붙은 것처럼 보이지 않게 실제 기록으로 그린다.
    if (todayMood() !== mood) { redrawMoodBoard(); return; }
    moodMonth = today.slice(0, 7);
    redrawMoodBoard();
    const badge = modalRoot.querySelector('.stamp-badge.today');
    if (badge) {
      badge.querySelector('.stamp-mood')?.remove();
      badge.querySelector('img')?.insertAdjacentHTML('afterend', moodSticker(mood, 'stamp-mood sticking'));
    }
    modalRoot.querySelector('.mood-day.today')?.classList.add('sticking');
    refreshTitleStampCard();
    sound('stamp');
    window.VoiceGuide?.say('mood', { text: `${MOOD_LABELS[mood]} 스티커를 붙였어!` });
    // 그날 처음 저절로 뜬 도장판이면 스티커가 붙는 걸 보여 주고 닫는다(기분을 고르기 전에는 닫지 않았다).
    if (modalRoot.querySelector('.modal--stamps.stamp-auto') && !stampCycle().ready) closeStampBoardSoon();
  }
  // 큰 도장판: 7칸마다 서로 다른 배지, 8번째 칸은 늘 보이는 선물 상자. 7개가 차면 상자가 「열기」 버튼이 된다.
  // 큰 도장판: 칸마다 서로 다른 배지, 마지막 칸은 늘 보이는 선물 상자. 다 차면 상자를 한 번 누르면 바로 선물 연출로 간다.
  // 오늘 도장이 쾅 찍히는 연출(css stamp-slam 1.4초와 테두리 번짐)이 끝나는 시각.
  const STAMP_SLAM_MS = 1600;
  let stampSlamUntil = 0;
  // 도장 한 줄(도장 칸들 + 선물 상자). stamping: 오늘 도장이 쾅 찍히는 연출(그날 저절로 뜬 도장판만).
  function stampBadges(cycle, stamping) {
    const today = todayKey();
    const badges = Array.from({ length: STAMPS_PER_GIFT }, (_, index) => {
      const date = cycle.stamps[index];
      const isToday = date === today;
      const classes = 'stamp-badge' + (date ? ' collected' : '') + (isToday ? ' today' : '') + (isToday && stamping ? ' stamping' : '');
      const mood = isToday ? moodSticker(todayMood(), 'stamp-mood') : '';
      return `<li class="${classes}">${badgeImage(index + 1, Boolean(date), date ? `${index + 1}번째 도장` : `${index + 1}번째 칸`)}${mood}<span>${date ? escape(date.slice(5).replace('-', '/')) : index + 1}</span></li>`;
    }).join('');
    const gift = cycle.ready
      ? '<li class="stamp-badge gift ready"><button class="stamp-gift-open" data-action="stamp-gift-open" aria-label="출석 선물 열기"><img src="img/art/gift/gift-box.webp" alt=""><span>열기!</span></button></li>'
      : '<li class="stamp-badge gift"><img src="img/art/gift/gift-box-off.webp" alt="선물 상자(도장을 다 모으면 열려요)"><span>선물</span></li>';
    return badges + gift;
  }
  // 열려 있는 도장판을 다른 기기에서 받은 도장·기분·선물 수령에 맞춘다. 쾅 연출과 안내 말은 다시 하지 않고, 보던 달과 고르던 자리는 그대로 둔다.
  function refreshStampBoard(moodBefore) {
    const board = modalRoot.querySelector?.('.modal--stamps');
    if (!board) return;
    // 수첩을 열자마자 뜬 도장판에는 다른 기기 기록이 쾅 연출 도중에 도착한다. 연출이 끝난 뒤에 맞춘다.
    const slamLeft = stampSlamUntil - performance.now();
    if (slamLeft > 0) { setTimeout(() => refreshStampBoard(moodBefore), slamLeft); return; }
    const focusedMood = board.contains(document.activeElement) ? document.activeElement.dataset?.mood : null;
    board.querySelector('.stamp-badges').innerHTML = stampBadges(stampCycle(), false);
    redrawMoodBoard();
    if (focusedMood) board.querySelector(`.mood-pick[data-mood="${focusedMood}"]`)?.focus({ preventScroll: true });
    // 그날 저절로 뜬 도장판은 오늘 기분을 고르면 닫힌다(pickMood). 다른 기기에서 이미 골랐으면 그 스티커를 보여 주고 같은 규칙으로 닫는다.
    if (!moodBefore && todayMood() && board.classList.contains('stamp-auto') && !stampCycle().ready) closeStampBoardSoon();
  }
  function stampsModal(stampToday = false) {
    if (!S.user) { openNotebooks(() => stampsModal()); return; }
    // 그날 처음 저절로 뜬 오늘 도장판도 본 것으로 친다(2026-11-14 사용자 「메인에 알려주는 표시가 다 했던건데 또 나와」 — 아이는 도장판을 매일 본다).
    window.FeatureTour?.visited('stamps');
    const cycle = stampCycle();
    const cells = STAMPS_PER_GIFT + 1;
    // 기분 스티커와 한 창에 들어가게 도장은 한 줄(가로 화면과 같은 배치)로 놓는다.
    moodMonth = todayKey().slice(0, 7);
    showModal(`<h2 id="modal-title">출석 도장</h2>`, `<div class="stamp-board"><ol class="stamp-badges" style="--cells:${cells};--columns:${cells}">${stampBadges(cycle, stampToday)}</ol><section class="mood-board" aria-labelledby="mood-title">${moodBoard()}</section></div>`, 'modal--stamps' + (stampToday ? ' stamp-auto' : ''));
    const askMood = !todayMood() && !cycle.ready;
    window.VoiceGuide?.say(cycle.ready ? 'giftReady' : stampToday ? (askMood ? 'stampMood' : 'stamp') : (askMood ? 'moodAsk' : 'stamps'));
    // 오늘 도장이 쾅 찍히는 순간(css stamp-slam 중간)에 소리를 낸다.
    const slamming = stampToday && Boolean(modalRoot.querySelector?.('.stamp-badge.stamping'));
    stampSlamUntil = slamming ? performance.now() + STAMP_SLAM_MS : 0;
    if (slamming) setTimeout(() => sound('correct'), 770);
  }
  let tracingPad = null;
  // 배틀 따라 쓰기(2026-11-15 부모 승인 「안내 글자를 획 경로 그림으로 바꾸고 획마다 번호·방향과 먼저 보여 주기만, 채점은 지금대로」):
  // 획 자료가 있는 글자(배틀 문제 66개 모두)는 글자 쓰기와 같은 GuidedTracingPad — 획 경로 안내·지금 획 화살표(손가락을 따라옴)·다음 획 번호.
  // 획 자료가 없는 글자는 TracingPad(글꼴 안내). 「다 썼어요」는 두 연습장 모두 겹친 영역을 채점한다.
  function guidedTrace(text) { return Boolean(window.GuidedTracingPad && window.StrokeLetters?.supports(text)); }
  // demo: 획 순서 시범 한 번(사용자 진행은 채우지 않고, 연습장에 손대면 패드가 멈춘다). 설정 창이 떠 있으면 닫은 뒤에.
  // 모션 줄이기에서는 시범을 돌리지 않는다: 패드의 시범은 움직임뿐이라, 멈춰 있는 안내(지금 획 시작 화살표·다음 획 번호)만 보인다.
  function setupTracing(letter, demo = false) {
    tracingPad?.destroy();
    tracingPad = null;
    const canvas = document.querySelector('#trace-canvas');
    const guided = guidedTrace(letter);
    const factory = guided ? window.GuidedTracingPad : window.TracingPad;
    if (!canvas || !factory) return;
    // 끝까지 따라 쓰면 초록을 보여 주고 버튼을 기다리지 않고 공격한다.
    // 뒤늦은 알림은 자신이 만든 연습장이 현재 문제에 붙어 있을 때만 확인한다.
    const onProgress = progress => { if (progress?.complete && tracingPad === pad) checkTrace(TRACE_DONE_MARK_MS); };
    const pad = tracingPad = factory.create(canvas, { text: letter, onProgress });
    if (!demo || !guided || motionPreference?.matches) return;
    const play = () => { if (tracingPad === pad) pad.replay(); };
    if (!deferBattleStep(play)) play();
  }
  // 다 썼어요·끝까지 따라 씀: 연습장 채점(GuidedTracingPad.judge — 획을 따라 썼고 글자 밖 낙서가 적음)을 통과하면 정답, 아니면 오답(힌트를 보여 주고 다시 쓰게 한다).
  // 같은 글자 만들기(한글 syllable-build, lat.md/syllable-build-2026-12-13.md): 그림 낱말의 모든 글자를 첫 글자부터 자음판·모음판으로 눌러 만든다
  // (2026-12-19 세미 님 「아예 다 글자 쓰게」). 맞는 자모는 지금 글자 칸에 바로 조립돼 보이고, 글자를 다 만들면 다음 칸으로, 마지막 글자까지 만들면 바로 공격한다.
  // 틀린 자모는 칸에 넣지 않고 보기 오답과 같이 처리한다. 실수는 글자마다 따로 센다: 그 글자의 첫 실수는 힌트 줄, 둘째 실수에 HP(규칙은 GameRules.buildPress).
  // 진행은 문제 id 별로 여기 둔다 — 오답 뒤 창을 다시 그려도 만들던 낱말이 남는다. 배틀을 새로 시작하면 지운다.
  let building = null;
  function buildProgress(question) {
    if (building?.id !== question.id) building = { id: question.id, ...R.BUILD_START };
    return building;
  }
  // 낱말의 각 글자가 지금 글자보다 앞(다 만듦)·지금·뒤(남음) 가운데 어디인지.
  function buildState(progress, index) { return index < progress.at ? 'is-done' : index === progress.at ? 'is-now' : 'is-next'; }
  function buildWord(question) {
    const progress = buildProgress(question);
    return [...question.answer].map((letter, index) => `<span class="${buildState(progress, index)}">${escape(letter)}</span>`).join('');
  }
  function buildArtwork(question) {
    return `<div class="gb-build-word">${visualPicture(question.visual)}<p class="gb-build-text" style="--letter-length:${[...question.answer].length}">${buildWord(question)}</p></div>`;
  }
  function buildControls(question) {
    const { letters, keys } = question.build;
    const progress = buildProgress(question);
    const done = R.buildDone(letters, progress);
    const word = [...question.answer];
    const made = word.map((letter, index) => index < progress.at ? letter : index === progress.at ? R.buildLetter(progress.made) : '');
    const boxes = made.map((letter, index) => `<span class="gb-build-box ${buildState(progress, index)}">` +
      `<span class="gb-build-letter${index === progress.at && progress.made.length === 1 ? ' is-jamo' : ''}">${letter}</span></span>`).join('');
    const key = (jamo, kind) => {
      const locked = progress.locked.includes(jamo);
      return `<button class="gb-build-key is-${kind}${locked ? ' is-locked' : ''}" type="button" data-jamo="${jamo}"${done || busy || locked ? ' disabled' : ''}><span>${jamo}</span></button>`;
    };
    // 한 칸 지우기는 모음판 줄의 빈 오른쪽 끝 칸에 자모 버튼과 같은 크기로 둔다(글자판의 지움 자리).
    const undo = `<button class="gb-build-key is-undo" type="button" data-action="build-undo" aria-label="한 칸 지우기"${!progress.made.length || done || busy ? ' disabled' : ''}><i class="ui-icon icon-undo" aria-hidden="true"></i></button>`;
    return `<div class="gb-build"><div class="gb-build-boxes" style="--letters:${word.length}" role="status" aria-label="만든 글자 ${made.join('') || '없음'}">${boxes}</div>` +
      `<div class="gb-build-keys is-consonant">${keys.consonants.map(jamo => key(jamo, 'consonant')).join('')}</div>` +
      `<div class="gb-build-keys is-vowel">${keys.vowels.map(jamo => key(jamo, 'vowel')).join('')}${undo}</div></div>`;
  }
  function buildOpen() { return Boolean(!busy && battleQuestionOpen() && battle.phase === 'question' && currentQuestion()?.build); }
  // 낱말 강조·만드는 칸·자모판만 다시 그린다(창 전체를 다시 그리지 않아 누르는 즉시 보인다).
  function redrawBuild() {
    const popup = main.querySelector('.go-battle .gb-popup');
    const word = popup?.querySelector('.gb-build-text');
    const choices = popup?.querySelector('.gb-choices');
    if (word) word.innerHTML = buildWord(currentQuestion());
    if (choices) choices.innerHTML = buildControls(currentQuestion());
  }
  function pressJamo(jamo) {
    if (!buildOpen()) return;
    const question = currentQuestion();
    const { letters } = question.build;
    const before = buildProgress(question);
    const after = R.buildPress(letters, before, jamo);
    if (after === before) return;
    if (after.locked.length > before.locked.length) {
      // 오답 기록은 보기 이름으로 겹침을 막으므로 시도마다 다른 이름을 준다(따라 쓰기와 같다).
      building = after;
      judgeAnswer(`만들기-${battle.wrong.length + 1}`, question.answer, null);
      // 둘째 오답(창이 닫히고 HP)이면 다시 그리지 않으므로 여기서 잠근 모양을 보인다.
      main.querySelector(`.go-battle .gb-build-key[data-jamo="${jamo}"]`)?.classList.add('is-locked');
      return;
    }
    building = after;
    if (after.at > before.at) {
      // 다음 글자: 실수를 다시 세고, 앞 글자에서 뜬 힌트 줄을 치운다(이 글자에서 처음 틀릴 때 다시 뜬다).
      battle.wrong = [];
      battleHint = '';
      main.querySelector('.go-battle .gb-hint')?.remove();
    }
    redrawBuild();
    main.querySelector(`.go-battle .gb-build-key[data-jamo="${jamo}"]`)?.classList.add('is-pressed');
    if (R.buildDone(letters, after)) judgeAnswer(question.answer, question.answer, null);
  }
  function undoJamo() {
    if (!buildOpen()) return;
    const progress = buildProgress(currentQuestion());
    if (!progress.made.length) return;
    building = R.buildUndo(progress);
    redrawBuild();
  }
  function checkTrace(markMs = ANSWER_MARK_MS) {
    const pad = tracingPad;
    if (!pad || busy || !battleQuestionOpen() || battle.phase !== 'question' || !currentQuestion().trace) return;
    if (!pad.strokes) { battleSpeech('글자를 따라 먼저 써 보자!', 'info'); return; }
    const question = currentQuestion();
    const result = pad.score();
    if (result.pass) {
      pad.markCorrect?.();
      tracingPad = null;
      pad.destroy();
      for (const control of main.querySelectorAll('.gb-trace-buttons button')) control.disabled = true;
    }
    // 오답 기록은 보기 이름으로 겹침을 막으므로, 따라 쓰기 오답은 시도마다 다른 이름을 준다.
    judgeAnswer(result.pass ? question.answer : `따라쓰기-${battle.wrong.length + 1}`, question.answer, null, markMs);
  }
  // 글자 쓰기 선물(2026-11-13 사용자): 로그인한 계정은 통과할 때마다 wordsWritten 을 하나 올리고, WORDS_PER_GIFT 번마다 포켓몬 하나(wordGift 등급 비율).
  // 게스트는 세지 않는다. 선물은 연출 전에 기록해 중복 수령을 막고(출석 선물과 같은 방식), 연출은 글자 쓰기가 별 도장 뒤에 부른다.
  const WORDS_PER_GIFT = R.WORDS_PER_GIFT || 5;
  function wordGiftProgress() {
    if (!S.user) return null;
    return { filled: (S.state.wordsWritten || 0) % WORDS_PER_GIFT, total: WORDS_PER_GIFT };
  }
  // 같은 짧은 낱말을 되풀이해 포켓몬을 쓸어 가지 않게: 같은 낱말은 하루 한 번만 세고, 글자 쓰기 선물은 하루 3마리까지(한국 시간).
  // 오늘 센 낱말·받은 선물 수는 이 기기에 계정별로 기억한다. ponytail: 기기를 바꾸면 하루 제한이 새로 시작된다. 서버 하루 기록은 필요해지면.
  const WORD_GIFTS_PER_DAY = 3;
  function wordDay() {
    const key = 'pa.wordbook.day:' + encodeURIComponent(S.user.name);
    let saved = null;
    try { saved = JSON.parse(readLocal(key) || 'null'); } catch { saved = null; }
    const today = todayKey();
    const day = saved && saved.date === today && Array.isArray(saved.words) && Number.isInteger(saved.gifts) ? saved : { date: today, words: [], gifts: 0 };
    return { day, save: () => writeLocal(key, JSON.stringify(day)) };
  }
  // 반환: { counted: 이번 통과를 셌는지, capped: 오늘 선물을 다 받았는지, reveal: 선물이면 선물 장면을 여는 함수 }.
  function wordPassed(entry) {
    if (!S.user) return null;
    const previous = R.stars(S.state).earned;
    if (entry?.id && S.recordFurnitureWord(entry.id) && R.stars(S.state).earned > previous) toast('가구 별 +1');
    const { day, save } = wordDay();
    if (day.gifts >= WORD_GIFTS_PER_DAY) return { counted: false, capped: true, reveal: null };
    if (entry?.id && day.words.includes(entry.id)) return { counted: false, capped: false, reveal: null };
    if (entry?.id) day.words.push(entry.id);
    const written = (S.state.wordsWritten || 0) + 1;
    const claimed = S.state.wordRewards || 0;
    // 기기 기록을 합치면 낱말 수와 수령 수가 다른 속도로 늘어난다. 이번 낱말로 도장 칸을 채웠을 때만 준다.
    const due = written % WORDS_PER_GIFT === 0;
    const gift = due ? R.wordGift(POKEMON, S.state.caught) : null;
    const reward = gift && gift.id === entry?.pokemonId ? R.wordGift(POKEMON, S.state.caught, Math.random, gift) : gift;
    if (!reward) { S.update({ wordsWritten: written }); save(); return { counted: true, capped: false, reveal: null }; }
    day.gifts++;
    save();
    S.update({ wordsWritten: written, wordRewards: claimed + 1, caught: [...S.state.caught, reward.id] });
    lastCaughtId = reward.id;
    const owner = S.user.name;
    return { counted: true, capped: false, reveal: () => {
      if (screen !== 'wordbook' || S.user?.name !== owner || document.querySelector('.gift-scene')) return;
      giftScene(reward, '글자 쓰기 선물');
    } };
  }
  function wordbookScreen() {
    wordbookSession?.destroy();
    wordbookSession=Wordbook.mount(main,{
      // 통과·다시 쓰기: 말풍선 글을 소리로도(한글이 아닌 GOOD! 등은 음성 안내가 고른 칭찬으로).
      onFeedback:kind=>{sound(kind==='wrong'?'wrong':'correct');window.VoiceGuide?.say(kind==='wrong'?'traceRetry':'tracePass',{text:main.querySelector('.wordbook-bubble')?.textContent||''});},
      onRead:text=>window.Narration?.read({id:'wordbook-'+text,prompt:text,options:[]},{repeat:true,enabled:soundOn()}),
      canRead:()=>screen==='wordbook'&&!modalRoot.firstChild&&!document.hidden&&!document.querySelector('.gift-scene')&&!document.querySelector('.feature-tour'),
      onPass:wordPassed,
      giftProgress:wordGiftProgress,
      playLimitReached:() => { checkpointPlayTime(); return playLimitReached(); },
      onPlayLimit:() => { if (!document.querySelector('.gift-scene')) enterPlayRest(); },
      owner:S.user?.name||null
    });
    window.FeatureTour?.visited('wordbook');
    window.VoiceGuide?.say('wordbook');
  }
  // 마을 목록·화살표·친구 고르기·축하 카드에서 열린 마당으로 들어간다.
  function goYard(id, focusTitle = false, pokemonId = null, fromOpening = false) {
    if (!YardScene.themeOpen(id, S.state)) return;
    yardTheme = id;
    const onArrive = () => {
      if (pokemonId) yardSession?.highlight(pokemonId);
      else if (focusTitle) main.querySelector('#yard-title')?.focus({ preventScroll: true });
    };
    if (fromOpening) {
      setScreen('yard');
      if (screen === 'yard') {
        onArrive();
        yardSession?.inviteFriends();
      }
      return;
    }
    void travelTo('yard', 'travel', YardScene.themeName(id), '', onArrive);
  }
  // 마을 목록과 다른 마당 친구 고르기에서 같은 개방 규칙을 쓴다.
  function confirmYardOpen(id, options = {}) {
    const { pokemonId = null, pokemonName = '', onCancel = closeModal } = options;
    const name = YardScene.themeName(id);
    const snow = id === 'snow';
    const title = snow ? '눈의 마을은 잠겨 있어' : '열쇠로 열까?';
    const keys = snow ? null : YardScene.keyStatus(S.state, id);
    const canOpen = Boolean(keys && !keys.missing);
    const more = snow ? YardScene.nextUnlockIn(S.state) : keys.more;
    const hint = canOpen ? '' : `포켓몬 ${more}마리 더 만나면 열 수 있어요`;
    const friend = pokemonName ? `${PokemonText.josa(pokemonName, '이/가')} 기다리고 있어!` : '';
    const balance = !keys ? '' : keys.missing ? `${keys.missing}개 더 필요해요` : `열고 나면 ${keys.remaining}개`;
    const numbers = keys ? `<div class="yard-confirm-balance">
      <p>지금 <b>${keys.have}개</b></p><p>필요 <b>${keys.need}개</b></p>
      <p class="${keys.missing ? 'yard-confirm-short' : ''}">${escape(balance)}</p>
    </div>` : '';
    const confirmButton = canOpen ? '<button class="button" type="button" data-yard-confirm="open">열기!</button>' : '';
    const backLabel = canOpen ? (pokemonName ? '아니' : '다른 마을 볼래') : '알겠어!';
    const dismiss = `<button class="button${canOpen ? ' secondary' : ''}" type="button" data-yard-confirm="back" data-action="close-modal">${backLabel}</button>`;
    showModal(`<h2 id="modal-title" class="yard-confirm-title"><i class="yard-key-art" aria-hidden="true"></i>${title}</h2>`,
      `<div class="yard-confirm">
        <div class="yard-confirm-place"><img src="${YardScene.boardSheet(id)}" alt="">${snow ? '' : `<strong>${escape(name)}</strong>`}</div>
        <div class="yard-confirm-details">
          ${friend ? `<p class="yard-confirm-hint">${escape(friend)}</p>` : ''}
          ${numbers}
          ${hint ? `<p class="yard-confirm-hint">${hint}</p>` : ''}
        </div>
        <div class="yard-confirm-actions">${confirmButton}${dismiss}</div>
      </div>`, 'yard-confirm-modal');
    modalRoot.querySelector('.modal-header .close-button').remove();
    const back = modalRoot.querySelector('[data-yard-confirm="back"]');
    back.addEventListener('click', event => { event.stopPropagation(); onCancel(); });
    back.focus({ preventScroll: true });
    const amounts = keys ? `지금 ${keys.have}개. 필요 ${keys.need}개. ${balance}.` : '';
    readAloud(`yard-confirm-${id}-${keys?.have}-${more}`, `${name}. ${title} ${friend} ${amounts} ${hint}`);
    modalRoot.querySelector('[data-yard-confirm="open"]')?.addEventListener('click', event => {
      const button = event.currentTarget;
      if (button.disabled || !button.isConnected) return;
      button.disabled = true;
      const opened = S.openYard(id);
      // 다시 읽은 수첩이 초기화되면 저장소가 이미 확인 창을 닫고 처음 화면으로 보낸다.
      if (!button.isConnected) return;
      if (!opened) {
        if (YardScene.themeOpen(id, S.state)) { closeModal(); goYard(id, true, pokemonId); return; }
        if (!S.user) return;
        confirmYardOpen(id, options);
        if (!YardScene.keyStatus(S.state, id).missing) toast(S.status);
        return;
      }
      YardScene.playOpening(modalRoot, {
        id, spent: S.state.yardKeySpent[id], showModal,
        onReveal: text => {
          jingle('gift');
          readAloud('yard-opening-' + id, text);
        },
        onFinish: () => { closeModal(); goYard(id, true, pokemonId, true); }
      });
    });
  }

  // 마을 고르기(YardScene.mountList): 마을 타일을 골라 들어가거나 열쇠로 잠긴 마을을 연다.
  function yardsScreen() {
    yardSession?.destroy();
    yardSession = YardScene.mountList(main, {
      storage: S, sound,
      read: text => readAloud('yard-list-' + text, text),
      onPick: goYard,
      confirmOpen: confirmYardOpen
    });
  }
  // 열쇠 받은 카드의 보유 수.
  function yardKeyBadge(keys) {
    return `<p class="yard-confirm-keys${keys ? '' : ' is-empty'}"><i class="yard-key-art" aria-hidden="true"></i><span>지금 열쇠 <b>${keys}</b>개</span></p>`;
  }
  // 마을이 열렸다는 축하 카드(2026-11-19 「1번 축하카드 좋다」): 잡은 수가 눈의 마을(10마리)·열쇠(그 뒤 10마리마다)를 넘으면
  // 배틀·튜토리얼·친구 카드가 끝난 다음 화면에서 한 번 띄운다. 이번에 수첩을 연 뒤 늘어난 수만 본다(다시 열면 또 띄우지 않는다).
  // 다른 기기·다른 창에서 받아 합친 포켓몬(savechange detail.remote)은 그쪽에서 이미 축하했으므로 세지 않는다
  // (2026-12-03 「타기기연결햇더니 갑자기 열쇠안내뜨면서 마당어쩌고 함」: 묶자마자 합친 수로 「마당 열쇠 N개를 받았어!」가 떴다).
  let yardCaughtSeen = null;
  let yardGenerationSeen = null;
  let shopOpening = false;
  const yardUnlocks = [];
  function noteYardUnlocks(event) {
    if (!S.user || !window.YardScene) { yardCaughtSeen = yardGenerationSeen = null; yardUnlocks.length = 0; shopOpening = false; return; }
    const count = S.state.caught.length;
    const generation = R.yardGeneration(S.state);
    if (yardCaughtSeen !== null && !event?.detail?.remote) {
      const before = Math.max(yardCaughtSeen, event?.detail?.caughtBefore ?? 0);
      if (count > before) yardUnlocks.push(...YardScene.unlocksBetween(before, count));
      if (generation >= 2 && yardGenerationSeen === 1 && (event?.detail?.generationBefore ?? 1) === 1) shopOpening = true;
    }
    if (generation < 2) shopOpening = false;
    yardCaughtSeen = count;
    yardGenerationSeen = generation;
  }
  function yardUnlockCard() {
    if ((!yardUnlocks.length && !shopOpening) || !S.user || sessionLocked || screen === 'rest') return;
    if (['battle', 'tutorial', 'partyGuide', 'levelGuide', 'startLevel', 'placement', 'placementResult', 'furniture', 'jump', 'practice', 'dice', 'brush', 'routine', 'move'].includes(screen)) return;
    // 장면 전환·다른 창·선물 장면이 끝나면 다시 본다.
    if (modalRoot.firstChild || document.querySelector('.gift-scene') || window.SceneFX?.active) { setTimeout(yardUnlockCard, 700); return; }
    if (shopOpening) {
      shopOpening = false;
      YardScene.playOpening(modalRoot, {
        id: 'picnic', spent: 0, shop: true, showModal,
        onReveal: text => { jingle('gift'); readAloud('furniture-shop-opening', text); },
        onFinish: () => { closeModal(); yardUnlockCard(); }
      });
      return;
    }
    // 한꺼번에 여러 개가 열려도(선물 등) 카드는 하나로 모은다.
    const events = yardUnlocks.splice(0);
    const event = events.includes('snow') ? 'snow' : 'key';
    const snow = event === 'snow';
    const keyCount = events.filter(item => item === 'key').length;
    const title = snow ? '눈의 마을이 열렸어!' : keyCount > 1 ? `마당 열쇠 ${keyCount}개를 받았어!` : '마당 열쇠를 받았어!';
    const text = snow ? (keyCount ? '마당 열쇠도 받았어! 내 마당에 가 보자!' : '내 마당에서 눈의 마을에 가 보자!') : '내 마당에서 열고 싶은 마을을 골라 봐!';
    showModal(`<h2 id="modal-title">${title}</h2>`, `<div class="yard-unlock-card"><i class="yard-unlock-art${snow ? '' : ' yard-key-art'}" aria-hidden="true"${snow ? ` style="background-image:url('${YardScene.propSheet('snow')}')"` : ''}></i>${keyCount ? yardKeyBadge(YardScene.keysLeft(S.state)) : ''}<p>${text}</p><div class="yard-confirm-actions"><button class="button" type="button" data-yard-unlock="go">${snow ? '가 보기!' : '고르러 가기!'}</button><button class="button secondary" type="button" data-yard-unlock="later">나중에</button></div></div>`, 'modal--pop yard-unlock-modal');
    jingle('gift');
    readAloud('yard-unlock-' + event, title + ' ' + text);
    modalRoot.querySelector('[data-yard-unlock="go"]')?.addEventListener('click', () => {
      closeModal();
      if (snow) goYard('snow');
      else void travelTo('yards', 'travel', '마을 고르기');
    });
    modalRoot.querySelector('[data-yard-unlock="later"]')?.addEventListener('click', () => closeModal());
  }
  function yardScreen() {
    yardSession?.destroy();
    if (!YardScene.themeOpen(yardTheme, S.state)) yardTheme = 'meadow';
    yardSession = YardScene.mount(main, { storage: S, cry, sound, showModal, closeModal, theme: yardTheme, meals: yardMeals, onPick: goYard, confirmOpen: confirmYardOpen, notify: toast,
      read: text => readAloud('yard-' + text, text),
      onDecorate: () => { if (R.yardGeneration(S.state) >= 2) setScreen('furniture'); },
      jumpLocked: () => R.jumpRunLocked(S.state.playLimit), onJump: () => setScreen('jump') });
    window.FeatureTour?.visited('yard');
    window.VoiceGuide?.say('yard');
  }
  function furnitureScreen() {
    if (R.yardGeneration(S.state) < 2 || !YardScene.themeOpen(yardTheme, S.state)) { setScreen('yard'); return; }
    furnitureSession?.destroy();
    furnitureSession = FurnitureScene.mount(main, { storage: S, theme: yardTheme, notify: toast,
      sound: name => name === 'gift' ? jingle(name) : sound(name), leave: () => setScreen('yard') });
  }
  // 폴짝 달리기(js/jump-run.js): 마당의 「달리기」 버튼으로만 연다. 그 마당의 바닥·길·장애물 위를 잡은 친구가 달린다.
  // 「잡기」 한도만 건 놀이에서는 열지 않는다(R.jumpRunLocked — 달리기는 한도가 줄지 않아 끝없이 할 수 있다).
  // 시간 한도는 달리는 시간도 세고(checkpointPlayTime 은 화면을 가리지 않는다) 달리던 판을 마친 뒤 쉰다(enforcePlayLimit).
  function jumpScreen() {
    if (R.jumpRunLocked(S.state.playLimit) || !S.state.caught.length || !YardScene.themeOpen(yardTheme, S.state)) { setScreen('yard'); return; }
    jumpSession?.destroy();
    jumpSession = JumpRun.mount(main, { storage: S, owner: S.user.name, theme: yardTheme, yardIds: YardScene.yardIds(S.state, yardTheme), sound,
      read: text => window.Narration?.readAndWait({ id: 'jump-' + text, prompt: text, options: [] }, { repeat: true, enabled: soundOn() }) ?? false,
      onPickFriend: jumpFriendPicker });
  }
  // 「누구랑 달릴까?」: 같이 다닐 친구 고르기 창과 같은 모양·같은 이름 찾기. 이 마당 친구를 먼저, 나머지는 도감 순서로 보여 준다.
  function jumpFriendPicker(current) {
    const here = YardScene.yardIds(S.state, yardTheme);
    const caught = POKEMON.filter(p => S.state.caught.includes(p.id));
    const ordered = [...here.map(id => caught.find(p => p.id === id)).filter(Boolean), ...caught.filter(p => !here.includes(p.id))];
    const choices = ordered.map(p => `<button class="party-choice${p.id === current ? ' active' : ''}" data-jump-pick="${p.id}" aria-pressed="${p.id === current}"><img src="${pokemonImage(p, true)}" alt="" loading="lazy"><span>${escape(p.name)}</span></button>`).join('');
    showModal(`<h2 id="modal-title">누구랑 달릴까?</h2>${nameSearchField()}`, `<div class="party-picker">${choices}</div><p class="name-search-empty" role="status" hidden>${NAME_SEARCH_EMPTY}</p>`, 'modal--wide modal--pop');
  }
  // 주사위 굴리기(js/dice.js): 잡은 친구와 늘 고를 수 있는 여섯 마리 가운데 여섯 명까지 골라 차례대로 굴린다.
  function diceScreen() {
    diceSession = DiceRoll.mount(main, { pokemon: POKEMON, image: id => pokemonImage({ id }, true), escape, sound, cry,
      caught: () => S.state.caught, reduced: () => Boolean(motionPreference?.matches), read: text => readAloud('dice-' + text, text), onPick: diceFriendPicker, onPhase: updateHeader });
  }
  // 빈 칸은 포켓몬 고르기 → 이름 적기, 고른 칸은 이름 적기(포켓몬 바꾸기·빼기)가 열린다.
  function diceFriendPicker(slot, list, player) {
    diceSlot = slot; diceList = list;
    if (player) diceNameModal(); else dicePokemonPicker(null);
  }
  function dicePokemonPicker(current) {
    const choices = diceList.map(p => `<button class="party-choice${p.id === current ? ' active' : ''}" data-dice-pick="${p.id}" aria-pressed="${p.id === current}"><img src="${pokemonImage(p, true)}" alt="" loading="lazy"><span>${escape(p.name)}</span></button>`).join('');
    showModal(`<h2 id="modal-title">누가 굴릴까?</h2>${nameSearchField()}`, `<div class="party-picker">${choices}</div><p class="name-search-empty" role="status" hidden>${NAME_SEARCH_EMPTY}</p>`, 'modal--wide modal--pop');
  }
  function diceNameModal() {
    const player = diceSession?.player(diceSlot);
    if (!player) return;
    const pokemon = POKEMON.find(p => p.id === player.id);
    showModal('<h2 id="modal-title">이름이 뭐야?</h2>', `<form class="dice-name"><img src="${pokemonImage(pokemon, true)}" alt="${escape(pokemon.name)}"><label class="form-field"><input name="name" maxlength="${DiceRoll.NAME_MAX}" autocomplete="off" enterkeyhint="done" aria-label="이름" placeholder="이름 쓰기" value="${escape(player.name || pokemon.name)}"></label><button class="button">좋아!</button><div class="modal-actions">${button('포켓몬 바꾸기', 'dice-change', true)}${button('빼기', 'dice-remove', true)}</div></form>`, 'modal--pop');
    // 글자를 모두 골라 두어 바로 덮어쓰게 한다(창이 열릴 때 이미 이 칸에 들어가 있다). 사파리는 손가락으로 누른 click 뒤에 커서를 놓아 고른 것을 풀므로, 처음 누를 때만 잠깐 뒤에 다시 고른다. 그다음부터는 누른 자리에 커서를 둔다.
    const nameInput = modalRoot.querySelector('.dice-name input');
    let entering = true;
    nameInput.select();
    nameInput.addEventListener('focus', () => { entering = true; nameInput.select(); });
    nameInput.addEventListener('click', () => { if (entering) setTimeout(() => nameInput.select(), 50); entering = false; });
    modalRoot.querySelector('.dice-name').addEventListener('submit', event => {
      event.preventDefault();
      const value = event.target.elements.name.value;
      closeModal(); diceSession?.rename(diceSlot, value);
    });
  }
  // 포켓몬과 양치하기(js/brush.js): 카메라는 이 화면에서 「양치 시작!」을 눌렀을 때만 켜고, 화면을 떠나면 끈다(setScreen·lock 이 destroy).
  function brushScreen() {
    brushSession = BrushTime.mount(main, { pokemon: POKEMON, image: id => window.PokemonAssets.image(id), escape, sound, cry, notify: toast,
      reduced: () => Boolean(motionPreference?.matches),
      onDone: saved => {
        const { listed, sticker, slot } = Routine.brushed(S.user.name, saved);
        return { listed, note: sticker ? `${Routine.SLOTS[slot]} 할 일 끝! 스티커를 붙였어!` : listed ? '오늘 할 일에 하트를 채웠어!' : '' };
      },
      read: text => readAloud('brush-' + text, text) });
  }
  // 몸 놀이(js/move-play.js): 카메라는 「시작!」을 눌렀을 때만 켜고, 화면을 떠나면 끈다. 「잡기」 한도만 건 놀이에서는 폴짝 달리기처럼 열지 않는다.
  function moveScreen() {
    if (R.jumpRunLocked(S.state.playLimit)) { setScreen('title'); return; }
    moveSession = MovePlay.mount(main, { pokemon: POKEMON, image: id => window.PokemonAssets.image(id), escape, sound, notify: toast, onPhase: updateHeader,
      read: text => readAloud('move-' + text, text) });
  }
  // 오늘 할 일(js/routine.js): 요일마다 고른 아침·저녁 할 일에 하트를 채운다. 「이전」은 고르기 → 할 일 → 처음 화면.
  function routineScreen() {
    routineSession = Routine.mount(main, { owner: S.user.name, pokemon: POKEMON, image: id => window.PokemonAssets.image(id), thumb: id => pokemonImage({ id }, true), escape, sound, notify: toast, showModal,
      read: text => readAloud('routine-' + text, text), onPhase: updateHeader });
  }
  function startDailyPractice() {
    if (S.state.caught.length !== POKEMON.length || enterPlayRest()) return;
    const day = todayKey();
    const paid = S.state.furniture?.practice?.includes(day);
    const plan = R.learning(S.state.settings);
    const picked = paid ? [] : QuestionBank.pick({ area: S.state.settings.area, difficulty: plan.difficulty,
      levels: plan.levels, mathStep: plan.mathStep, count: 3, allowTrace: false, exclude: recentQuestions(), recentPatterns: recentPatterns(), canListen });
    dailyPractice = { day, questions: picked, index: 0, wrong: [], paid };
    if (picked.length) {
      rememberQuestions(picked.map(question => question.id));
      rememberPatterns(picked.map(QuestionBank.patternKey));
    }
    setScreen('practice');
  }
  function practiceScreen() {
    if (!dailyPractice) { setScreen('title'); return; }
    const question = dailyPractice.questions[dailyPractice.index];
    if (!question) {
      const message = dailyPractice.earned ? '가구 별 +2' : dailyPractice.paid ? '오늘 연습을 마쳤어요!' : '새 연습은 내일 만나요';
      main.innerHTML = `<section class="furniture-screen"><header class="furniture-heading"><h1>오늘의 연습</h1></header>
        <div class="furniture-content"><p class="furniture-empty" role="status">${message}</p></div></section>`;
      return;
    }
    const heading = questionHeading(question);
    const artwork = sumPictured(question) ? LearningArt.sumHtml(question)
      : question.counting ? countingPicture(question.counting, question) : question.visual ? visualPicture(question.visual) : '';
    const controls = answerButtons(question.options, false, !question.visual && !question.counting, question, dailyPractice.wrong);
    main.innerHTML = `<section class="go-battle daily-practice" data-phase="question"><div class="title-backdrop" aria-hidden="true"></div>
      <h1>오늘의 연습 <span>${dailyPractice.index + 1} / 3</span></h1>
      ${BattleView.questionPopup({ heading, story: storyOf(question), artwork, controls, questionId: question.id, soundEnabled: soundOn() }, '')}</section>`;
    observeCounting();
    readQuestion(question);
  }
  function answerPractice(index) {
    const exercise = dailyPractice;
    const question = exercise?.questions[exercise.index];
    const choice = question?.options[index];
    if (choice === undefined || exercise.busy || exercise.wrong.includes(choice)) return;
    const correct = choice === question.answer;
    if (!correct) exercise.wrong.push(choice);
    exercise.busy = true;
    sound(correct ? 'correct' : 'wrong');
    main.querySelector(`.daily-practice [data-answer="${index}"]`)?.classList.add(correct ? 'is-right' : 'is-chosen');
    setTimeout(() => {
      if (screen !== 'practice' || dailyPractice !== exercise) return;
      exercise.busy = false;
      if (correct) { exercise.index++; exercise.wrong = []; }
      if (exercise.index === 3) exercise.earned = S.completeDailyPractice(exercise.day);
      if (exercise.index === 3 || (correct && playLimitReached())) {
        if (enterPlayRest()) return;
      }
      practiceScreen();
    }, 500);
  }
  // 카드·장면 글 읽기(튜토리얼 카드·잡았다 카드·선물 글·그림자 글). 소리가 꺼져 있으면 읽지 않는다.
  function readAloud(id, text) { window.Narration?.read({ id, prompt: text, options: [] }, { repeat: true, enabled: soundOn() }); }
  function readTutorialCard(text) { window.Narration?.read({ id: 'tutorial-' + text, prompt: text, options: [] }, { repeat: true, enabled: soundOn() }); }
  // 튜토리얼 카드 3장(js/tutorial.js). 셋째 카드 「다음」에서 숲 배경으로 피카츄와 바로 배틀한다(필드 걷기 없이).
  function tutorialScreen() {
    // 첫 카드가 환영 인사라 가입 알림(「새 수첩을 만들었어요!」)은 거둔다. 세로 화면에서 「다음」 버튼을 가린다.
    // 한도를 고르지 않고 닫아 「제한 없음」으로 만든 알림만은 남긴다(1.12.3) — 부모가 고르지 않은 한도가 적용된 것을 알아야 한다.
    const signupToast = document.querySelector('#toast');
    if (signupToast?.dataset?.keep !== 'true') signupToast?.classList.remove('visible');
    Tutorial.mount(main, {
      read: readTutorialCard,
      onDone: trainerPickScreen
    });
  }
  // 캐릭터 고르기(js/tutorial.js mountPick): 셋째 카드 「다음」 → 남자·여자 앞모습 중 하나를 누르면 저장하고 숲에서 피카츄와 배틀.
  // 고른 캐릭터가 바로 첫 배틀의 뒷모습으로 나온다. 카드 읽기가 남아 있으면 끊어야 음성 안내가 건너뛰지 않는다.
  function trainerPickScreen() {
    window.Narration?.cancel();
    Tutorial.mountPick(main, {
      onPick: look => { setTrainerLook(look); region = 'forest'; encounter(false, POKEMON.find(p => p.id === Tutorial.STARTER)); }
    });
    window.VoiceGuide?.say('trainerPick', { guard: () => Boolean(document.querySelector('.tutorial-screen[data-guide="look"]')) });
  }
  // 고른 캐릭터(settings.trainerLook, 서버 선택 항목). 고르지 않은 옛 계정·손님은 남자.
  // 필드 도트(TRAINER_SHEETS)는 그릴 때마다 이 값을 보고, 전투 뒷모습(css/battle-view.css .gb-trainer)은 <html data-trainer-look> 으로 바뀐다.
  function trainerLook() { return S.state.settings.trainerLook === 'girl' ? 'girl' : 'boy'; }
  function applyTrainerLook() { document.documentElement.dataset.trainerLook = trainerLook(); }
  function setTrainerLook(look) {
    S.update({ settings: { trainerLook: look === 'girl' ? 'girl' : 'boy' } }, true);
    applyTrainerLook();
  }
  // 같이 다닐 친구 카드(js/tutorial.js mountParty) → 「좋아!」 → 도감에서 둘째(동행) 칸이 금빛으로 톡톡 반짝인다(대표 칸이 비어 있으면 대표 칸).
  // 카드를 띄운 순간 본 것으로 기억한다. 카드나 도감에서 다른 화면으로 나가도 다시 띄우지 않는다(가두지 않는다).
  function partyGuideScreen() {
    if (S.user) writeLocal(partyGuideKey(), '1');
    const pokemon = S.state.caught.slice(0, PARTY_GUIDE_AT).map(id => POKEMON.find(p => p.id === id)).filter(Boolean);
    Tutorial.mountParty(main, {
      pokemon,
      read: readTutorialCard,
      onDone: () => { partyGuideSlot = partyIds().length ? 1 : 0; void travelTo('dex', 'travel'); }
    });
  }
  // 과목별 단계 카드(올리기·내리기, js/tutorial.js levelCard). 배틀이 끝난 뒤 한 장만. 어느 버튼이든 그 과목 기록을 비운다(다시 10문제 뒤에 판단).
  function levelGuideScreen() {
    const own = POKEMON.find(p => p.id === S.state.companion);
    const leave = () => { partyGuideSlot = levelGuideSlot; void travelTo(levelGuideReturn, levelGuideReturn === 'field' ? 'return' : 'travel', levelGuideReturn === 'field' ? '다음 포켓몬을 만나러 가자!' : ''); };
    const suggestion = levelSuggestion();
    if (!suggestion) { leave(); return; }
    const name = areas[suggestion.subject];
    Tutorial.mountLevel(main, {
      pokemon: own ? { id: own.id, name: own.name } : null,
      card: Tutorial.levelCard(name, suggestion.step),
      read: readTutorialCard,
      onYes: () => {
        const patch = R.stepSubject(S.state.settings, suggestion.subject, suggestion.step);
        if (patch) S.update({ settings: patch }, true);
        clearResults(suggestion.subject);
        toast(suggestion.step > 0 ? `좋아! 다음 ${name} 문제부터 조금 어려워져!` : `좋아! ${name} 문제는 조금 쉬운 걸로 더 연습해 보자!`);
        leave();
      },
      onKeep: () => { clearResults(suggestion.subject); leave(); }
    });
  }
  // 시작 단계 고르기(js/tutorial.js mountStart). 고른 나이에서 출발해 시작 진단(1.11.0)을 하고, 결과를 저장한 뒤 가려던 곳(보통 지역 고르기)으로.
  function startLevelScreen() {
    window.Narration?.cancel();
    Tutorial.mountStart(main, {
      ages: R.AGE_LEVELS.map(row => row.age),
      onPick: age => startPlacement(Object.fromEntries(R.SUBJECTS.map(subject => [subject, subject === 'math' ? R.firstMathStep(age) : age])), 'start', startLevelReturn)
    });
    window.VoiceGuide?.say('startLevel', { guard: () => Boolean(document.querySelector('.tutorial-screen[data-guide="start"]')) });
  }

  // 시작 진단(1.11.0 세미 님, lat.md/placement-1.11.0-2026-12-04.md): 과목마다 계단식(GameRules.placementNext)으로 1~3문제,
  // 수학 → 한글 → 영어 → 창의력 차례. 진행은 저장하지 않는다(중간에 닫으면 시작 단계부터 다시). 결과는 기존 과목 나이 칸에만 저장한다.
  // from: 'start'(튜토리얼 뒤 시작 단계) · 'settings'(설정 「문제 풀고 다시 맞추기」). 진단 문제는 최근 문제·패턴·다시 풀기·자동 조절 기록에 넣지 않는다.
  // starts·history·result 는 과목 나이이고, 수학만 단계 번호다(1.19.0).
  let placement = null;
  const PLACEMENT_MARK_MS = 500;
  const placementSettings = values => ({ ...Object.fromEntries(R.SUBJECTS.map(subject => [R.AGE_KEYS[subject], values[subject]])), ...R.mathStepSettings(values.math) });
  function startPlacement(starts, from, returnTo) {
    if (enterPlayRest()) return;
    placement = { owner: S.user.name, from, returnTo, starts,
      subject: 0, history: Object.fromEntries(R.SUBJECTS.map(subject => [subject, []])), used: [], question: null, result: null, busy: false };
    nextPlacementQuestion();
    void travelTo(placement.result ? 'placementResult' : 'placement', 'travel');
  }
  function nextPlacementQuestion() {
    for (; placement.subject < R.SUBJECTS.length; placement.subject++) {
      const subject = R.SUBJECTS[placement.subject];
      const at = R.placementNext(subject, placement.starts[subject], placement.history[subject]);
      if (at === null) continue;
      const age = subject === 'math' ? R.MATH_STEPS[at - 1].age : at;
      const below = subject === 'math' ? null : R.placementBelow(subject, age);
      const question = QuestionBank.placement({ area: subject, plan: R.learning(R.ageSettings(age)), below: below === null ? null : R.learning(R.ageSettings(below)),
        mathStep: subject === 'math' ? at : null, used: placement.used, canListen });
      if (!question) continue;
      placement.question = { ...question, placementAge: age, placementAt: at };
      placement.used.push(QuestionBank.patternKey(question));
      return;
    }
    placement.question = null;
    placement.result = Object.fromEntries(R.SUBJECTS.map(subject => [subject, placement.history[subject].length ? R.placementResult(placement.history[subject]) : placement.starts[subject]]));
    placement.matchedMath = placement.result.math;
  }
  // 다른 계정으로 바뀌었거나 진단 상태가 없으면(새로 고침 등) 진단을 버리고 시작 단계(아직 나이가 없으면) 또는 처음 화면으로.
  function placementLost() {
    if (placement && placement.owner === S.user?.name) return false;
    placement = null;
    setScreen(startLevelDue() ? 'startLevel' : 'title');
    return true;
  }
  function placementScreen() {
    if (placementLost()) return;
    if (!placement.question) { setScreen('placementResult'); return; }
    const question = placement.question;
    const heading = questionHeading(question);
    const artwork = sumPictured(question) ? LearningArt.sumHtml(question)
      : question.counting ? countingPicture(question.counting, question) : question.visual ? visualPicture(question.visual) : '';
    const controls = answerButtons(question.options, false, !question.visual && !question.counting, question, []);
    const steps = R.SUBJECTS.map((subject, index) => `<li class="placement-step${index < placement.subject ? ' is-done' : index === placement.subject ? ' is-now' : ''}"${index === placement.subject ? ' aria-current="step"' : ''}>` +
      `<span class="ui-icon icon-${subject}" aria-hidden="true"></span><span>${areas[subject]}</span></li>`).join('');
    // 건너뛰기는 배틀 도망가기처럼 문제 창 왼쪽 아래 작은 글씨(1.11.3 세미 님 「건너뛰기는 기존대로」).
    // 창 왼쪽 아래 작은 글씨: 시작 진단은 「건너뛰기」와 「처음 화면」 둘, 설정에서 연 다시 진단은 「그만하기」 하나.
    const footer = placement.from === 'start'
      ? '<div class="gb-run-away gb-run-away--pair"><button type="button" data-action="placement-skip">건너뛰기</button><button type="button" data-action="tutorial-home">처음 화면</button></div>'
      : '<button class="gb-run-away" type="button" data-action="placement-skip">그만하기</button>';
    main.innerHTML = '<section class="go-battle gb-placement" data-phase="question"><div class="title-backdrop" aria-hidden="true"></div>' +
      `<ol class="placement-steps" aria-label="과목 진행">${steps}</ol>` +
      BattleView.questionPopup({ heading, story: storyOf(question), artwork, controls, questionId: question.id, soundEnabled: soundOn() }, footer) + '</section>';
    observeCounting();
    readQuestion(question);
    musicForScreen();
    updateHeader();
  }
  // 맞히면 정답 표시·효과음, 틀리면 고른 칸만 살짝 표시하고 소리·힌트 없이 다음 문제(진단은 가르치는 자리가 아니다).
  function placementAnswer(index) {
    if (screen !== 'placement' || !placement?.question || placement.busy) return;
    checkpointPlayTime();
    const question = placement.question, selected = question.options[index];
    if (selected === undefined) return;
    window.Narration?.cancel();
    const right = selected === question.answer;
    placement.history[question.area].push({ age: question.placementAt, right });
    placement.busy = true;
    if (right) sound('correct');
    main.querySelector(`.gb-answer[data-answer="${index}"]`)?.classList.add(right ? 'is-right' : 'is-chosen');
    const current = placement;
    setTimeout(() => {
      if (placement !== current || screen !== 'placement') return;
      if (enterPlayRest()) return;
      placement.busy = false;
      nextPlacementQuestion();
      if (placement.result) void travelTo('placementResult', 'travel');
      else placementScreen();
    }, PLACEMENT_MARK_MS);
  }
  // 결과: 과목마다 추천 나이(기본값), 부모가 − + 로 바꾼다. 다시 진단이면 바뀐 과목에 옛 나이를 함께 보이고 「바꾸지 않기」를 둔다.
  // 결과 화면에 보이는 나이. 수학은 단계로 들고 있어도 다른 과목처럼 나이만 보인다.
  const placementAgeOf = subject => subject === 'math' ? R.MATH_STEPS[placement.result.math - 1].age : placement.result[subject];
  function placementResultScreen(redraw = false) {
    if (placementLost()) return;
    if (!placement.result) { setScreen('placement'); return; }
    window.Narration?.cancel();
    const again = placement.from === 'settings';
    const rows = R.SUBJECTS.map(subject => ageStepper(subject, placementAgeOf(subject), 'data-placement-age')).join('');
    const pop = order => redraw ? '' : ` pop" style="--order:${order}`;
    main.innerHTML = `<section class="tutorial-screen${redraw ? '' : ' is-entering'}" data-guide="placement" data-from="${placement.from}">` +
      '<div class="title-backdrop" aria-hidden="true"></div><span class="title-cloud title-cloud--one" aria-hidden="true"></span><span class="title-cloud title-cloud--two" aria-hidden="true"></span>' +
      `<div class="tutorial-pick"><h2 class="tutorial-pick-title${pop(0)}">${again ? '이렇게 바꿔 볼까요?' : '이렇게 시작해 볼까요?'}</h2>` +
      `<div class="subject-ages placement-ages${pop(1)}">${rows}</div>` +
      `<div class="tutorial-actions${pop(2)}"><button class="button tutorial-next" data-action="placement-apply">${again ? '이대로 바꾸기' : '이대로 시작'}<span class="ui-icon icon-play" aria-hidden="true"></span></button>` +
      `${again ? '<button class="button secondary tutorial-next is-secondary" data-action="placement-keep">바꾸지 않기</button>' : ''}</div></div></section>`;
    if (!redraw) {
      main.querySelector('[data-action="placement-apply"]')?.focus({ preventScroll: true });
      window.VoiceGuide?.say('placementDone', { guard: () => Boolean(document.querySelector('.tutorial-screen[data-guide="placement"]')) });
    }
  }
  function stepPlacementAge(subject, step) {
    if (!placement?.result || !R.SUBJECTS.includes(subject)) return;
    const next = placementAgeOf(subject) + step;
    if (!R.AGE_LEVELS.some(row => row.age === next)) return;
    if (subject !== 'math') placement.result[subject] = next;
    // 수학은 단계로 들고 있다. + 를 눌렀다가 − 로 맞춘 나이에 돌아오면 풀어서 나온 단계로 돌아온다.
    else if (R.MATH_STEPS[placement.matchedMath - 1].age === next) placement.result.math = placement.matchedMath;
    else placement.result.math = R.mathStepByAge(next - step, step);
    placementResultScreen(true);
  }
  // apply: 결과를 과목 나이 칸에 저장하고 자동 조절 기록을 비운다(새 나이에서 10문제 뒤 다시 판단). 건너뛰기(시작)는 고른 나이를 네 과목에 그대로.
  function finishPlacement(kind) {
    if (enterPlayRest()) return;
    if (!placement) return;
    const done = placement;
    placement = null;
    if (kind === 'apply') {
      S.update({ settings: placementSettings(done.result) }, true);
      for (const subject of R.SUBJECTS) clearResults(subject);
    } else if (kind === 'skip' && done.from === 'start') {
      S.update({ settings: placementSettings(done.starts) }, true);
    }
    window.Narration?.cancel();
    void travelTo(done.returnTo, 'travel');
  }
  function render() {
    if (sessionLocked || !S.user) { lockedScreen(); return; }
    if (screen === 'rest') { playRestScreen(); return; }
    if (enterPlayRest()) return;
    // 가입·로그인 창이 닫힌 뒤(다음 화면 지정 없이) 다시 그릴 때도 피카츄를 잡기 전이면 튜토리얼로.
    if (tutorialFirst(screen)) { setScreen('tutorial'); return; }
    if (startLevelFirst(screen)) { setScreen(screen); return; }
    updateHeader();
    ({ title, regions, tutorial:tutorialScreen, partyGuide:partyGuideScreen, levelGuide:levelGuideScreen, startLevel:startLevelScreen, placement:placementScreen, placementResult:() => placementResultScreen(), field:fieldScreen, battle:battleScreen, dex:() => dexScreen(), wordbook:wordbookScreen, yards:yardsScreen, yard:yardScreen, furniture:furnitureScreen, jump:jumpScreen, practice:practiceScreen, dice:diceScreen, brush:brushScreen, move:moveScreen, routine:routineScreen }[screen] || title)();
    if(screen==='dex') highlightNewPokemon();
  }
  function goDex(caughtOnly = false) {
    if (!S.user) { openNotebooks(() => goDex(caughtOnly)); return; }
    // 「이전」은 들어온 화면으로(☰ 에서 지도·마당 등 어디서든 들어온다). 배틀에서는 필드로.
    if (screen !== 'dex') returnScreen = screen === 'battle' ? 'field' : RETURNABLE.includes(screen) ? screen : 'title';
    if (caughtOnly) { dexFilter = 'caught'; dexGen = battle?.pokemon.gen || 1; }
    void travelTo('dex','travel');
  }
  // 도감 → 지도(2026-11-14 사용자 「도감에서도 맵으로 가는 기능 추가해줘」): 도감 위쪽·상세 창의 「지도」 버튼.
  // 필드에서 들어왔으면 그 필드로(「뒤로」와 같은 길). 처음 화면 등에서 들어왔어도 이번에 고른 지역이 있으면(만들어 둔 필드) 그 지역 필드로,
  // 고른 지역이 없으면(새로 열었거나 다른 계정·처음부터 다시 한 뒤 — field 가 비워진다) 지역 고르기로. 「뒤로」는 그대로 returnScreen 을 따른다.
  function goMap() {
    if (modalRoot.firstChild) closeModal();
    if (!field) { void travelTo('regions', 'travel'); return; }
    if (returnScreen === 'field') { void travelTo('field', 'return'); return; }
    void travelTo('field', 'travel', line('depart', { place: R.REGIONS[region].name }));
  }
  // 도감 힌트 창의 「모험하러 가기」: 지역을 고르게 하지 않고 그 포켓몬이 사는 지역으로 바로 간다. 사는 지역이 둘이면 지금 있는 지역,
  // 아니면 첫째 지역. 찾는 포켓몬을 먼저 정해야 필드가 금색 볼을 둘지 안다(huntingGold).
  function huntPokemon(target) {
    const homes = DexHint.describe(target, POKEMON, S.state.caught).regions.map(home => home.id);
    if (!field || !homes.includes(region)) region = homes[0];
    encounterTargetId = S.state.caught.includes(target.id) ? null : target.id;
    createField();
    void travelTo('field', 'travel', line('depart', { place: R.REGIONS[region].name }));
  }
  // 왼쪽 위 몬스터볼: 한 단계 뒤로. 지역 선택에서는 처음 화면, 필드에서는 지역 선택으로 간다.
  // 마당 목록의 「이전」은 들어온 화면(지도·필드·도감 등, ☰·지도의 「내 마당」)으로, 처음 화면에서 왔으면 처음 화면으로.
  // 「이전」으로 되돌아갈 수 있는 화면(안내·배틀 화면은 다시 그리면 처음부터라 뺀다).
  const RETURNABLE = ['title', 'regions', 'field', 'dex', 'wordbook', 'yards', 'yard'];
  let yardsReturn = 'title', brushReturn = 'title';
  // 「이전」이 지금 실제로 가는 화면. 글자 쓰기 낱말 목록에서는 쓰기 화면으로 돌아가니 바깥 화면이 아니다(null).
  function backDestination() { const inner = { wordbook: '.wordbook[data-view="list"]', dice: '.dice-screen[data-phase="play"]', routine: '.routine-screen.is-editing', move: '.move-screen:not([data-phase="ready"])' }[screen];
    return inner && document.querySelector(inner) ? null : backTarget(); }
  function backTarget() { return { regions: 'title', tutorial: 'title', partyGuide: returnScreen, levelGuide: levelGuideReturn, startLevel: 'title', placementResult: 'title', field: 'regions', dex: returnScreen, wordbook: 'title', yards: yardsReturn, yard: 'yards', jump: 'yard', practice: 'title', dice: 'title', brush: brushReturn, routine: 'title', move: 'title' }[screen]; }
  function goBack() {
    if (enterPlayRest()) return;
    if (screen === 'furniture' && furnitureSession) { furnitureSession.back(); return; }
    if (screen === 'routine' && routineSession?.back()) return;
    if (screen === 'dice' && diceSession?.back()) return;
    if (screen === 'move' && moveSession?.back()) return;
    if (screen === 'wordbook' && wordbookSession?.back()) return;
    if (screen === 'tutorial') { leaveTutorial(); return; }
    if (screen === 'startLevel' || screen === 'placementResult') { leaveAfterTutorial(); return; }
    const previous = backTarget();
    if (!previous) return;
    void travelTo(previous, 'return');
  }
  function openWordbook() { void travelTo('wordbook', 'travel', '글자를 써 보자!'); }
  // 도달 직후에는 지금 보이는 문제를 풀거나 결과를 닫는 조작만 받는다. 글자 쓰기 같은 자체 클릭 처리보다 먼저 판정한다.
  function playClickAllowed(target) {
    checkpointPlayTime();
    if (sessionLocked || !S.user || !playLimitReached()) return true;
    enforcePlayLimit();
    if (!target.isConnected) return false;
    if (screen === 'rest') return Boolean(target.closest('.play-rest, #modal-root'));
    if (target.closest('[data-action="close-modal"]')) return true;
    if (document.querySelector('.gift-scene')) return Boolean(target.closest('[data-action="gift-close"]'));
    if (screen === 'placement') return Boolean(target.closest('[data-answer], [data-action="read-question"], [data-action="placement-skip"], [data-action="tutorial-home"]'));
    if (screen === 'wordbook') return Boolean(target.closest('[data-action="nav-back"], [data-wordbook-action="complete"], [data-wordbook-action="read"], [data-wordbook-action="undo"], [data-wordbook-action="clear"], [data-wordbook-action="replay"]'));
    if (screen === 'practice') return Boolean(target.closest('[data-answer], [data-action="read-question"], [data-action="nav-back"]'));
    if (['brush', 'move'].includes(screen)) return Boolean(target.closest('[data-action="nav-back"]'));
    return screen === 'battle' && Boolean(target.closest('[data-answer], [data-action="check-trace"], [data-action="undo-trace"], [data-action="clear-trace"], [data-jamo], [data-action="build-undo"], [data-action="read-question"], [data-action="run-away"]'));
  }
  // 이름 찾기 칸(도감·같이 다닐 친구 고르기 창). 한글은 조합 중에도 input 이 오므로 낱자를 누를 때마다 목록을 맞춘다.
  document.addEventListener('input', event => {
    if (!event.target.matches?.('[data-name-search]')) return;
    if (modalRoot.contains(event.target)) { filterPartyPicker(event.target.value); return; }
    dexQuery = event.target.value;
    renderDexList();
  });
  // 키보드의 「검색」(Enter)은 키보드만 닫는다(결과는 이미 보인다).
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.target.matches?.('[data-name-search]')) event.target.blur();
  });
  // 결과를 손가락으로 밀면 키보드를 닫는다(아이폰 앱의 찾기 화면과 같은 동작) — 키보드 위 좁은 칸에서 넘기지 않고 화면 전체로 결과를 본다.
  document.addEventListener('touchmove', event => {
    const field = document.activeElement;
    if (field?.matches?.('[data-name-search]') && event.target !== field) field.blur();
  }, { passive: true });
  // 치는 동안 미뤄 둔 다른 기기 기록(refreshCaughtDisplay)은 칸에서 손을 뗀 뒤에 그린다. 바로 그리면 방금 누른 버튼이 새로 만들어져 누른 것이 사라진다.
  document.addEventListener('focusout', event => {
    if (!dexRefreshLater || !event.target.matches?.('[data-name-search]')) return;
    setTimeout(() => {
      if (!dexRefreshLater || screen !== 'dex' || !main.querySelector('.dex-screen') || document.activeElement?.matches?.('[data-name-search]')) return;
      const detailScroll = main.querySelector('.dex-page--right').scrollTop;
      dexScreen({ animate: false, remote: true });
      main.querySelector('.dex-page--right').scrollTop = detailScroll;
    }, 300);
  });
  // 화면 키보드(아이폰·아이패드 Safari)는 화면 크기를 줄이지 않고 아래쪽을 덮는다. 덮인 높이를 --keyboard 에 넣어
  // 도감 수첩과 고르기 창이 그만큼 줄어 결과가 키보드 뒤로 들어가지 않게 한다(css/dex.css, MDN VisualViewport).
  const visibleArea = window.visualViewport;
  function measureKeyboard() {
    const covered = visibleArea.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - visibleArea.height - visibleArea.offsetTop));
    document.documentElement.style.setProperty('--keyboard', covered + 'px');
    document.documentElement.classList.toggle('keyboard-open', covered > 0);
  }
  visibleArea?.addEventListener?.('resize', measureKeyboard);
  visibleArea?.addEventListener?.('scroll', measureKeyboard);
  document.addEventListener('click', event => {
    if (playClickAllowed(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', async event => {
    if (sessionLocked || !S.user) {
      const allowed = ['menu','routine','dice','start','dex','wordbook','yard','account','notebook-open','notebook-typed','notebook-new','close-modal','legal','install-help'];
      if (!allowed.includes(event.target.closest('[data-action]')?.dataset.action)) return;
    }
    document.querySelector('#toast').classList.remove('visible');
    const cryElement = event.target.closest('[data-cry]');
    if (cryElement) {
      cry(Number(cryElement.dataset.cry));
      // 처음 화면 포켓몬: 누르면 한 번 통 점프(손가락으로는 hover 가 없어서).
      const hopper = cryElement.closest('.title-pokemon');
      if (hopper?.classList) { hopper.classList.remove('is-hopping'); void hopper.offsetWidth; hopper.classList.add('is-hopping'); setTimeout(() => hopper.classList.remove('is-hopping'), 1250); }
      return;
    }
    const slotElement = event.target.closest('[data-party-slot]');
    if (slotElement) { partyPicker(Number(slotElement.dataset.partySlot)); return; }
    const jumpPick = event.target.closest('[data-jump-pick]');
    if (jumpPick) { closeModal(); jumpSession?.setRunner(Number(jumpPick.dataset.jumpPick)); return; }
    const dicePick = event.target.closest('[data-dice-pick]');
    if (dicePick) { diceSession?.pick(diceSlot, Number(dicePick.dataset.dicePick)); diceNameModal(); return; }
    const pickElement = event.target.closest('[data-party-pick]');
    if (pickElement) {
      const id = Number(pickElement.dataset.partyPick);
      const slot = partySlot;
      partyGuideSlot = null;
      setPartner(slot, id); closeModal();
      // 필드 가방에서 바꿨으면 필드에 그대로 남아 동행만 바뀐다. 도감에서 바꿨으면 도감을 다시 그린다.
      if (screen === 'dex') { dexScreen({ animate: false }); popPartySlot(partyIds().indexOf(id), id); } else cry(id);
      toast(DexHint.say('partnerSet', POKEMON.find(p => p.id === id).name));
      return;
    }
    const actionElement = event.target.closest('[data-action]');
    const regionElement = event.target.closest('button.region-card[data-region]');
    const answerElement = event.target.closest('[data-answer]');
    const jamoElement = event.target.closest('[data-jamo]');
    const filterElement = event.target.closest('[data-filter]');
    const genElement = event.target.closest('[data-gen]');
    const pokemonElement = event.target.closest('[data-pokemon]');
    const areaElement = event.target.closest('[data-area]');
    const soundElement = event.target.closest('[data-sound]');
    const lookElement = event.target.closest('button[data-trainer-look]'); // <html> 에도 data-trainer-look 이 있어 버튼만
    if (regionElement) {
      region = regionElement.dataset.region;
      // 고른 카드가 살짝 커졌다 들어가고, 출발 인사를 하고 떠난다.
      regionElement.classList.add('is-picked');
      const departure = line('depart', { place: R.REGIONS[region].name });
      createField();
      // 출발 인사는 장면 전환 제목으로만 보인다. 도착하면 트레이너 말풍선이 따로 인사하니 아래 안내 글은 띄우지 않는다.
      await travelTo('field', 'travel', departure);
      return;
    }
    const methodElement = event.target.closest('button[data-method]');
    if (methodElement) { chooseMethod(methodElement.dataset.method); return; }
    if (jamoElement) { pressJamo(jamoElement.dataset.jamo); return; }
    if (answerElement) {
      const index = Number(answerElement.dataset.answer);
      if (screen === 'placement') placementAnswer(index);
      else if (screen === 'practice') answerPractice(index);
      else selectAnswer(index);
      return;
    }
    if (filterElement) { dexFilter = filterElement.dataset.filter; dexScreen(); return; }
    if (genElement) {
      // 잠긴 세대 칩은 눌러도 목록을 바꾸지 않고 살짝 흔들리기만 한다(설명 글 없이, 2026-11-13 Aside QA).
      if (genElement.dataset.locked) {
        genElement.classList.remove('is-shaking');
        void genElement.offsetWidth;
        genElement.classList.add('is-shaking');
        return;
      }
      dexGen = Number(genElement.dataset.gen); dexQuery = ''; dexScreen();
      const gen = POKEMON.filter(p => p.gen === dexGen);
      if (gen.every(p => S.state.caught.includes(p.id))) toast(DexHint.say('complete'));
      return;
    }
    if (pokemonElement) { showPokemon(Number(pokemonElement.dataset.pokemon)); return; }
    if (event.target.closest('[data-dex-page]')) { dexPage = 'list'; renderDexRight(); return; }
    if (soundElement) {
      // 「소리」 켜기·끄기: 넷을 같은 값으로 저장하고(soundSettings) 바로 맞춘다 — 끄면 음악·읽기·안내·효과음이 멈추고, 켜면 지금 화면 곡만 다시.
      S.update({ settings: soundSettings(soundElement.dataset.sound === 'true') }, true);
      syncAudio(); musicForScreen(); settingsModal();
      return;
    }
    if (lookElement) { setTrainerLook(lookElement.dataset.trainerLook); settingsModal(); return; }
    const ageElement = event.target.closest('button[data-age]');
    if (ageElement) {
      const patch = R.ageSettings(Number(ageElement.dataset.age), S.state.settings);
      if (patch) S.update({ settings: patch }, true);
      settingsModal(); return;
    }
    const placementAgeElement = event.target.closest('button[data-placement-age]');
    if (placementAgeElement) { stepPlacementAge(placementAgeElement.dataset.placementAge, Number(placementAgeElement.dataset.step)); return; }
    const subjectElement = event.target.closest('button[data-subject-age]');
    if (subjectElement) {
      const patch = R.stepAge(S.state.settings, subjectElement.dataset.subjectAge, Number(subjectElement.dataset.step));
      if (patch) S.update({ settings: patch }, true);
      settingsModal(); return;
    }
    if (areaElement) {
      S.update({ settings: { area: areaElement.dataset.area } }, true);
      settingsModal(); return;
    }
    if (!actionElement) return;
    const action = actionElement.dataset.action;
    if (actionElement.closest('.menu-grid')) closeModal();
    // 잠긴 처음 화면: 「모험 시작」과 메뉴 카드는 수첩 고르기·비밀번호를 거친 뒤 누른 곳으로 간다(수첩을 열기 전에는 어느 메뉴도 열리지 않는다).
    if (sessionLocked || !S.user) {
      const afterOpen = { start: startAdventure, dex: () => goDex(), wordbook: openWordbook, yard: () => { yardsReturn = 'title'; void travelTo('yards','travel','마당으로 가자!'); }, routine: openRoutine, dice: openDice }[action];
      if (afterOpen) { openNotebooks(afterOpen); return; }
    }
    switch(action) {
      case 'menu': menuModal(); break;
      case 'home': void travelTo('title', 'return'); break;
      case 'skip-tutorial': skipTutorial(); break;
      case 'tutorial-home': if (canSkipTutorial()) leaveTutorial(); else leaveAfterTutorial(); break;
      case 'start': startAdventure(); break;
      case 'nav-back': goBack(); break;
      case 'settings': settingsModal(); break;
      case 'play-limit-open': authModal({ confirm: { heading: '부모님 확인', run: async pin => { const choice = await S.confirmPlayLimit(pin); return () => playLimitModal(choice); } } }); break;
      case 'wordbook': openWordbook(); break;
      case 'practice': startDailyPractice(); break;
      case 'dice': openDice(); break;
      case 'dice-change': dicePokemonPicker(diceSession?.player(diceSlot)?.id); break;
      case 'dice-remove': closeModal(); diceSession?.pick(diceSlot, null); break;
      case 'routine': openRoutine(); break;
      case 'move': if (R.jumpRunLocked(S.state.playLimit)) { closeModal(); toast('몸 놀이는 쉬는 날이야. 포켓몬을 만나러 가자!'); } else void travelTo('move', 'travel', '몸으로 놀자!'); break;
      case 'brush': brushReturn = screen === 'routine' ? 'routine' : 'title'; void travelTo('brush', 'travel', '치카치카 양치하자!'); break;
      case 'yard': if (!['yards', 'yard'].includes(screen)) yardsReturn = RETURNABLE.includes(screen) ? screen : 'title'; void travelTo('yards','travel','마당으로 가자!'); break;
      case 'regions': void travelTo('regions','travel'); break;
      case 'dex': goDex(); break;
      case 'map': goMap(); break;
      case 'caught-dex': goDex(true); break;
      case 'party-clear': clearPartner(partySlot); closeModal(); if (screen === 'dex') dexScreen({ animate: false }); toast(DexHint.say('partnerClear')); break;
      case 'back-field': backToField(); break;
      case 'run-away': void runAway(); break;
      case 'questions': R.startQuestions(battle); battleScreen(); break;
      case 'throw': void throwBall(); break;
      case 'hint-go': {
        const target = POKEMON.find(pokemon => pokemon.id === Number(actionElement.dataset.targetPokemon));
        closeModal();
        if (target) huntPokemon(target);
        break;
      }
      case 'close-modal': {
        const afterDismiss = modalRoot.afterDismiss;
        closeModal();
        afterDismiss?.();
        break;
      }
      case 'account': openNotebooks(); break;
      case 'notebook-open': {
        const notebook = modalRoot.notebooks?.[Number(actionElement.dataset.notebook)];
        if (notebook?.name) authModal({ next: modalRoot.authNext, notebook });
        break;
      }
      case 'notebook-typed': case 'notebook-new': authModal({ next: modalRoot.authNext }); break;
      case 'stamps': stampsModal(); break;
      case 'stamp-gift-open': openStampGift(); break;
      case 'mood': pickMood(actionElement.dataset.mood); break;
      case 'mood-month': moodMonth = monthShift(moodMonth, Number(actionElement.dataset.step)); redrawMoodBoard(); break;
      case 'gift-close': closeStampGift(); break;
      case 'credits': showCredits(); break;
      case 'legal': showModal('<h2 id="modal-title">이용 안내</h2>', '<div class="parent-notes"><p>부모님과 함께 사용하는 비공식·비상업 개인 학습 게임입니다.</p><p>게임 기록·수첩 이름·비밀번호 확인값은 이 기기의 브라우저와 서버에 보관합니다. 비밀번호 네 자리는 그대로 보내거나 저장하지 않습니다. 이름에는 실명 대신 별명을 써 주세요.</p><p>다른 기기에서는 이름과 비밀번호, 또는 수첩 코드로 같은 수첩을 엽니다. 코드를 아는 사람은 수첩을 열 수 있으니 다른 사람에게 알려 주지 마세요.</p><p>포켓몬 그림·울음소리 등은 외부 자료원에서 불러오므로 해당 제공자와 호스팅 서비스에는 IP 주소 등 접속 정보가 전달될 수 있습니다.</p><p>부모 비밀번호는 어린이의 우발적 실행을 막는 앱 안 잠금입니다. 기기 자체의 잠금이나 사용 시간 제한을 대신하지 않습니다.</p><p>포켓몬 캐릭터·이름·이미지의 권리는 원 권리자에게 있으며 이 게임은 공식 제품이 아닙니다. 무료·API 사용은 별도의 이용 허가를 뜻하지 않습니다.</p><p><a href="privacy.html" target="_blank" rel="noopener noreferrer">개인정보·보관 안내</a> · <a href="terms.html" target="_blank" rel="noopener noreferrer">이용 조건</a></p></div>', 'modal--form'); break;
      case 'install-help': showModal('<h2 id="modal-title">홈 화면에 추가</h2>', '<div class="parent-notes"><p>아이폰·아이패드: Safari에서 이 주소를 연 뒤 공유 메뉴 → 홈 화면에 추가를 눌러 주세요.</p><p>안드로이드·PC: 브라우저 메뉴의 앱 설치 또는 홈 화면에 추가를 눌러 주세요.</p><p>처음에는 인터넷이 필요하며 한 번 받은 화면·그림은 기기에 보관합니다. 아직 받지 않은 그림·소리는 연결이 필요합니다.</p><p>설치한 앱에서도 부모 비밀번호로 수첩을 엽니다. 기기에 따라 Safari와 설치한 앱의 저장 공간이 다를 수 있습니다. 설치한 앱에 수첩이 없으면 같은 이름과 비밀번호, 또는 수첩 코드로 여세요.</p></div>', 'modal--form'); break;
      case 'feedback': showModal('<h2 id="modal-title">부모님 제안·오류 제보</h2>', '<div class="parent-notes"><p>부모님이 GitHub 계정으로 작성하는 공개 게시판입니다. 글과 첨부는 누구나 볼 수 있어요.</p><p>아이 이름·얼굴·연락처·비밀번호·백업 파일은 올리지 마세요. 게임 기록은 자동으로 보내지 않습니다.</p><p><a class="button secondary small" href="https://github.com/semi0x3b/PokeAdventure/issues/new/choose" target="_blank" rel="noopener noreferrer">기능 제안·오류 제보 열기</a></p><p>잠금 우회·정보 노출 같은 보안 문제는 공개하지 말고 <a href="https://github.com/semi0x3b/PokeAdventure/security/advisories/new" target="_blank" rel="noopener noreferrer">비공개로 신고해 주세요</a>.</p><p><a href="privacy.html" target="_blank" rel="noopener noreferrer">개인정보·보관 안내</a></p></div>', 'modal--form'); break;
      case 'sync-open': syncModal(); break;
      case 'code-copy': void copyCode(); break;
      case 'code-make': makeCodeModal(); break;
      case 'code-merge': mergeModal(); break;
      case 'pin-change': changePinModal(); break;
      case 'backup-export': {
        try { const raw=await S.exportBackup();const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='PokeAdventure-backup-'+todayKey()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('기록 백업을 저장했어요. 다른 사람에게 보내지 말아 주세요.'); } catch(error){toast(error.message);} break;
      }
      case 'backup-import': {
        const picker=document.createElement('input');picker.type='file';picker.accept='.json,application/json';
        picker.addEventListener('change',async()=>{const file=picker.files?.[0];if(!file)return;if(file.size>1024*1024){toast('백업 파일이 너무 커요.');return;}const text=await file.text();
          confirmModal({
            title: '백업 기록을 합칠까요?',
            notes: ['백업 파일의 기록을 지금 기록과 합쳐요.', '잡은 포켓몬·도장은 더해지고 설정은 나중에 바꾼 쪽을 따라요.'],
            confirmLabel: '<span class="ui-icon icon-map" aria-hidden="true"></span>기록 합치기',
            onCancel: settingsModal,
            onConfirm: async () => {
              try { await S.importBackup(text); closeModal(); field = null; battle = null; setScreen('title'); toast('백업 기록을 지금 기록과 합쳤어요.'); }
              catch (error) { settingsModal(); toast(error.message); }
            }
          });
        });picker.click();break;
      }
      case 'feature-tour': closeModal(); window.FeatureTour?.start(); break;
      // 지우면 화살표와 판정도 그만큼 되돌아간다(연습장 undo·clear).
      case 'undo-trace': tracingPad?.undo(); break;
      case 'clear-trace': tracingPad?.clear(); break;
      case 'check-trace': checkTrace(); break;
      case 'build-undo': undoJamo(); break;
      case 'placement-open':
        if (!S.user || S.needsLogin) break;
        closeModal();
        startPlacement(Object.fromEntries(R.SUBJECTS.map(subject => [subject, subject === 'math' ? R.mathPosition(S.state.settings) : R.subjectAge(S.state.settings, subject)])), 'settings', RETURNABLE.includes(screen) ? screen : 'title');
        break;
      case 'placement-skip': finishPlacement('skip'); break;
      case 'placement-apply': finishPlacement('apply'); break;
      case 'placement-keep': finishPlacement('keep'); break;
      case 'read-question':
        if (screen === 'practice') {
          const question = dailyPractice?.questions[dailyPractice.index];
          if (question) readQuestion(question, true);
          break;
        }
        if (screen === 'placement') {
          window.VoiceGuide?.cancel();
          if (placement?.question && !readQuestion(placement.question, true) && soundOn()) toast('이 브라우저에서는 문제 읽기를 사용할 수 없어요.');
          break;
        }
        if (screen !== 'battle' || busy || !battlePopup || battleChoosing || !['silhouette', 'question'].includes(battle?.phase)) break;
        window.VoiceGuide?.cancel();
        if (!readBattle(true) && soundOn()) toast('이 브라우저에서는 문제 읽기를 사용할 수 없어요.');
        break;
      case 'logout':
        if (screen === 'battle' && !['caught','fled'].includes(battle.phase)) { toast('친구와의 만남을 끝낸 뒤 로그아웃해 주세요.'); break; }
        try { await window.DeviceSync?.settle(LOGOUT_SYNC_MS); await S.logout(); titleHeldFor = null; closeModal(); field = null; battle = null; setScreen('title'); }
        catch(error) { toast(error.message); }
        break;
      case 'reset-open':
        // 로그아웃처럼 배틀 중(잡았다·도망 화면 전)에는 막는다.
        if (screen === 'battle' && !['caught','fled'].includes(battle.phase)) { toast('친구와의 만남을 끝낸 뒤 처음부터 다시 할 수 있어요.'); break; }
        resetModal();
        break;
      case 'notebook-remove-open':
        if (screen === 'battle' && !['caught','fled'].includes(battle.phase)) { toast('친구와의 만남을 끝낸 뒤 수첩을 지울 수 있어요.'); break; }
        removeNotebookModal();
        break;
    }
  });
  // 그림 파일이 없을 때 data-fallback 그림으로 한 번만 바꾼다(아직 도착하지 않은 새 출석 배지 등).
  document.addEventListener('error', event => {
    const image = event.target;
    const fallback = image?.dataset?.fallback;
    if (!fallback || image.dataset.fellBack) return;
    image.dataset.fellBack = 'true';
    if (image.dataset.fallbackClass) image.classList.add(image.dataset.fallbackClass);
    image.src = fallback;
  }, true);
  window.addEventListener('savechange', updateHeader);
  window.addEventListener('savechange', noteYardUnlocks);
  window.addEventListener('savechange', refreshCaughtDisplay);
  window.addEventListener('savechange', refreshRemoteRecords);
  window.addEventListener('savechange', () => { if (!S.user && !sessionLocked) void lockSession(); });
  // 로그인·로그아웃·다른 기기에서 바꾼 캐릭터도 바로 전투 뒷모습에 맞춘다.
  window.addEventListener('savechange', applyTrainerLook);
  applyTrainerLook();
  // 스페이스 = 지금 화면의 메인 버튼(2026-11-15 사용자 「스페이스를 누르면 메인버튼 클릭으로」). 메인 버튼이 하나로 정해진 곳만 누른다:
  // 처음 화면 「모험 시작」, 튜토리얼·같이 다닐 친구 카드 「다음·좋아!」, 난이도 카드 「어려운 문제로 바꾸기」, 잡았다·도망 화면 「계속」
  // (튜토리얼은 「모험 떠나기」), 배틀·글자 쓰기의 따라 쓰기 「다 썼어요」, 출석 도장판 「열기!」, 선물 장면 「신난다!」, 가입·로그인 창의 확인.
  // 고를 것이 여럿인 곳(보기·「어떻게 잡을까?」·지역·캐릭터·필드)은 누르지 않는다(보기는 숫자 1~4, 잡는 방법은 1·2).
  // 「처음부터 다시 하기」처럼 되돌릴 수 없는 버튼은 고르지 않는다. 이름 칸 같은 글자 칸에서는 빈칸을 그대로 쓴다.
  function primaryControl() {
    const ready = element => element && !element.disabled && element.getClientRects().length ? element : null;
    const gift = document.querySelector('.gift-scene');
    if (gift) return gift.classList.contains('revealed') ? ready(gift.querySelector('[data-action="gift-close"]')) : null;
    if (modalRoot.firstChild) return ready(modalRoot.querySelector('[data-action="stamp-gift-open"], #auth-form [type="submit"]'));
    if (screen === 'rest') return ready(main.querySelector('.play-rest-form [type="submit"]'));
    if (screen === 'title') return ready(main.querySelector('.title-menu [data-action="start"]'));
    if (['tutorial', 'partyGuide', 'levelGuide'].includes(screen)) return ready(main.querySelector('[data-tutorial-next], [data-level-yes]'));
    if (screen === 'wordbook') return ready(main.querySelector('[data-wordbook-action="complete"]'));
    if (screen === 'battle') return ready(main.querySelector('.gb-result-actions [data-action], .gb-dock [data-action], .gb-popup:not(.is-closing) [data-action="check-trace"]'));
    if (screen === 'placementResult') return ready(main.querySelector('[data-action="placement-apply"]'));
    return null;
  }
  window.addEventListener('keydown', event => {
    noteActivity();
    checkpointPlayTime();
    enforcePlayLimit();
    if (event.key === ' ' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey && !/INPUT|SELECT|TEXTAREA/.test(event.target.tagName) && !event.target.closest?.('.play-rest-logout')) {
      const control = primaryControl();
      // 초점이 다른 버튼에 있어도 그 버튼 대신 메인 버튼을 누른다(브라우저 기본 동작은 막는다).
      if (control) { event.preventDefault(); control.click(); return; }
    }
    document.querySelector('#toast').classList.remove('visible');
    if (modalRoot.firstChild || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
    if (['Enter',' '].includes(event.key) && event.target.matches('[data-cry]')) { event.preventDefault(); event.target.click(); return; }
    if(window.EncounterIntro?.active){if(!event.metaKey&&!event.ctrlKey&&!event.altKey)event.preventDefault();return;}
    // 「어떻게 잡을까?」 팝업: 1 공격하기·2 먹이 주기. 떠 있는 동안 3·4 는 아무것도 하지 않는다(뒤에 숨은 문제를 답하지 않게).
    if (screen === 'battle' && battleChoosing && /^[1-4]$/.test(event.key)) { event.preventDefault(); if(!event.repeat&&event.key<='2')chooseMethod(event.key==='1'?'attack':'feed'); return; }
    if (screen === 'battle' && /^[1-4]$/.test(event.key)) { event.preventDefault(); if(!event.repeat)selectAnswer(Number(event.key)-1); }
    if (screen === 'placement' && /^[1-4]$/.test(event.key)) { event.preventDefault(); if(!event.repeat)placementAnswer(Number(event.key)-1); }
    const key = event.key.toLowerCase();
    if (screen === 'field' && ['arrowleft','arrowright','arrowup','arrowdown','w','a','s','d'].includes(key)) { event.preventDefault(); keys.add(key); field.target = null; }
  });
  window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => { keys.clear(); checkpointPlayTime(true); });
  window.addEventListener('focus', () => { checkpointPlayTime(); enforcePlayLimit(); });
  // 비밀번호로 연 날에는 잠그지 않고, 날짜가 바뀐 뒤 마지막으로 쓴 시각(조작·화면 내림)에서 1시간이 지나면 부모 잠금을 건다(S.idle, js/storage.js).
  // 그 전이면 다른 앱에 다녀오거나 iOS 가 페이지를 다시 불러와도(S.init 이 이어서 연다) 바로 이어서 한다.
  function lockIfIdle() { if (S.user && !sessionLocked && S.idle()) void lockSession(); }
  function noteActivity(flush = false) { lockIfIdle(); if (!sessionLocked) S.touch(flush); }
  for (const name of ['pointerdown', 'pointermove', 'touchstart', 'wheel']) document.addEventListener(name, () => noteActivity(), { capture: true, passive: true });
  window.setInterval?.(lockIfIdle, 30 * 1000);
  // 화면을 내릴 때도 쓴 것으로 치고 바로 남긴다(내린 채 앱이 정리돼도 그 시각부터 센다).
  document.addEventListener('visibilitychange', () => {
    keys.clear();
    if (document.hidden) {
      checkpointPlayTime(true);
      noteActivity(true);
    } else {
      lockIfIdle();
      checkpointPlayTime();
      enforcePlayLimit();
    }
  }, true);
  window.addEventListener('pagehide', () => { playPageHidden = true; checkpointPlayTime(true); noteActivity(true); }, true);
  // 뒤로 가기로 메모리 화면이 복원될 때도 같은 기준.
  window.addEventListener('pageshow', () => { playPageHidden = false; lockIfIdle(); checkpointPlayTime(); enforcePlayLimit(); });
  // 캔버스 크기는 레이아웃 크기(clientWidth)로 잰다. 들어올 때 줌아웃(transform) 중에도 지도 배율이 바뀌지 않게 한다.
  function canvasContext(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
    if (canvas.width !== Math.round(width*dpr) || canvas.height !== Math.round(height*dpr)) {
      canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0);
    return { ctx, width, height };
  }
  // 필드 캔버스 색은 tokens.css 값을 읽어 쓴다(흰색 물결·먼지, 지도 밖 바탕).
  let fieldColors = null;
  function fieldColor(name) {
    if (!fieldColors) {
      const style = getComputedStyle(document.documentElement);
      fieldColors = {
        surface: style.getPropertyValue('--c-surface').trim() || '#ffffff',
        paper: style.getPropertyValue('--c-paper').trim() || '#fffdf5',
      };
    }
    return fieldColors[name];
  }
  // 볼·동행을 트레이너(한 장짜리 캔버스, z-index 2000) 뒤 또는 앞에 놓는다. 발이 아래(y가 큰) 쪽일수록 앞이다.
  function fieldDepth(y) {
    return String((y > field.player.y ? 2100 : 1000) + Math.round(y * 800));
  }
  function spriteImage(source) {
    if (!fieldSpriteImages.has(source)) {
      const record = { image: new Image(), failed: false };
      const alternatives = window.PokemonAssets.alternatives(source);
      let timer;
      const retry = () => {
        clearTimeout(timer);
        const next = alternatives.shift();
        if (next) {
          record.image.src = next;
          timer = setTimeout(retry, 9000);
        } else record.failed = true;
      };
      record.image.crossOrigin = 'anonymous';
      record.image.onerror = retry;
      record.image.onload = () => { clearTimeout(timer); record.failed = false; };
      record.image.src = source;
      timer = setTimeout(retry, 9000);
      fieldSpriteImages.set(source, record);
    }
    return fieldSpriteImages.get(source);
  }
  function imageReady(record) { return !record.failed && record.image.complete && record.image.naturalWidth > 0; }
  // 지도 그림판을 모두 불러오면 바닥·위층을 1배 크기 캔버스에 한 번 그려 둔다(매 프레임은 정수배로 키워 옮기기만 한다).
  // 불러오지 못한 그림판의 타일은 건너뛴다.
  let fieldLayers = null;
  function tileLayers(map) {
    if (fieldLayers?.region === map.region) return fieldLayers;
    const sheets = {};
    for (const [key, source] of Object.entries(map.sheets)) sheets[key] = spriteImage(source);
    if (Object.values(sheets).some(record => !record.failed && !imageReady(record))) return null;
    // 바닥 층은 지도 둘레 pad 칸(지도 밖 채움 beyond)까지 한 장에 그린다. 위층(나무 윗부분·지붕)은 지도 안만.
    const paint = (lists, pad) => {
      const side = (map.size + pad * 2) * map.tile;
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      for (const list of lists) for (const [sheet, sx, sy, dx, dy, width, height] of list) {
        if (imageReady(sheets[sheet])) ctx.drawImage(sheets[sheet].image, sx, sy, width, height, dx + pad * map.tile, dy + pad * map.tile, width, height);
      }
      return canvas;
    };
    fieldLayers = { region: map.region, ground: paint([map.beyond, map.ground], map.pad), over: paint([map.over], 0), pad: map.pad, sheets };
    return fieldLayers;
  }
  // 높은 풀이 바람에 한 도트씩 흔들린다(모션 줄이기에서는 멈춤).
  function grassSway(x, y, reduced) {
    return reduced ? 0 : Math.round(Math.sin(field.time * 2.4 + x * .9 + y * .5) * 1.1);
  }
  // ---------- 도트 트레이너 ----------
  // 그림판은 앞에서부터 쓸 수 있는 것을 쓴다. cell 은 한 칸 크기(도트), foot 은 칸 안에서 발이 닿는 줄, body 는 몸 높이.
  // byRow 가 참이면 행이 방향(아래·위·왼쪽·오른쪽)이고 열이 걷기 네 장, 거짓이면 그 반대.
  // {look} 은 고른 캐릭터(trainerLook: boy·girl). 캐릭터를 바꾸면 그림판을 새로 읽는다.
  const TRAINER_SHEETS = [
    { src: 'img/field-tiles/trainer-{look}.png', cell: [16, 32], foot: 29, body: 21, byRow: true }, // Codex 도트(이 게임 전용)
    { src: 'img/field-tiles/trainer-temp.png', cell: [16, 16], foot: 15, body: 15, byRow: false }, // 임시: Ninja Adventure Boy
  ];
  let trainerSheet = null;
  function currentTrainerSheet() {
    const look = trainerLook();
    if (!trainerSheet || trainerSheet.look !== look) {
      const sheet = { image: new Image(), index: 0, look };
      trainerSheet = sheet;
      sheet.image.onerror = () => {
        if (sheet.index < TRAINER_SHEETS.length - 1) sheet.image.src = TRAINER_SHEETS[++sheet.index].src.replace('{look}', look);
      };
      sheet.image.src = TRAINER_SHEETS[0].src.replace('{look}', look);
    }
    return { image: trainerSheet.image, sheet: TRAINER_SHEETS[trainerSheet.index] };
  }
  // 트레이너 몸 높이(px): 그림판이 정해지기 전에는 새 도트 기준.
  function trainerHeight(scale) { return (trainerSheet ? TRAINER_SHEETS[trainerSheet.index] : TRAINER_SHEETS[0]).body * scale; }
  // 트레이너: 발(땅에 닿는 점)이 (x, y)에 오도록 그림 칸을 scale 배로 그린다.
  function drawPlayer(ctx, x, y, scale, moving, time, direction = 'front', marker = ctx.canvas) {
    const pose = window.TrainerView?.frameFor(direction, moving, time, Boolean(motionPreference?.matches)) || { direction: 0, frame: 0, walking: false };
    if (marker?.dataset) { marker.dataset.trainerFrame = pose.walking ? String(pose.frame) : 'idle'; marker.dataset.trainerRow = String(pose.direction); }
    const { image, sheet } = currentTrainerSheet();
    if (!image.complete || !image.naturalWidth) return;
    const [width, height] = sheet.cell;
    const column = sheet.byRow ? pose.frame : pose.direction;
    const row = sheet.byRow ? pose.direction : pose.frame;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, column * width, row * height, width, height,
      Math.round(x - width * scale / 2), Math.round(y - sheet.foot * scale), width * scale, height * scale);
  }
  // ---------- 도트 몬스터볼 ----------
  // Codex 도트 볼(img/field-tiles/ball-red.png·ball-gold.png: 16×16 칸 4장, 굴러가는 모습)을 쓰고,
  // 없으면 지금 볼 그림을 12px 로 줄여 한 도트 테두리를 두른 한 장(14×14)으로 대신한다(그때는 90도씩 돌려 굴린다).
  const FIELD_BALL_ART = {
    red: { pixel: 'img/field-tiles/ball-red.png', painted: 'img/art/pokeball.png' },
    gold: { pixel: 'img/field-tiles/ball-gold.png', painted: 'img/art/gold-pokeball.png' },
  };
  const fieldBallSprites = {};
  function fieldBallSprite(gold) {
    const kind = gold ? 'gold' : 'red';
    if (fieldBallSprites[kind]) return fieldBallSprites[kind];
    const art = FIELD_BALL_ART[kind];
    const record = { src: art.pixel, width: 16, frames: 4 };
    fieldBallSprites[kind] = record;
    const pixel = new Image();
    pixel.onload = () => Object.assign(record, { width: pixel.naturalHeight, frames: Math.max(1, Math.round(pixel.naturalWidth / pixel.naturalHeight)) });
    pixel.onerror = () => {
      const painted = new Image();
      painted.onload = () => {
        // 그림판(1312×1199)에서 볼이 있는 곳(가로 220~1060, 세로 145~1044)만 잘라 12×12 로 줄인다.
        const canvas = document.createElement('canvas');
        canvas.width = 14;
        canvas.height = 14;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        const kx = painted.naturalWidth / 1312, ky = painted.naturalHeight / 1199;
        ctx.drawImage(painted, 220 * kx, 145 * ky, 840 * kx, 899 * ky, 1, 1, 12, 12);
        try {
          const pixels = ctx.getImageData(0, 0, 14, 14);
          const data = pixels.data;
          const solid = new Uint8Array(14 * 14);
          for (let index = 0; index < solid.length; index++) solid[index] = data[index * 4 + 3] >= 110 ? 1 : 0;
          for (let index = 0; index < solid.length; index++) {
            const x = index % 14, y = Math.floor(index / 14);
            const edge = !solid[index] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid[(y + dy) * 14 + x + dx] && x + dx >= 0 && x + dx < 14);
            // 반투명 도트를 없애고, 볼 바깥 한 도트는 타일셋 테두리 색(남색 숯빛)으로 칠한다.
            if (edge) data.set([20, 27, 27, 255], index * 4);
            else data[index * 4 + 3] = solid[index] ? 255 : 0;
          }
          ctx.putImageData(pixels, 0, 0);
          Object.assign(record, { src: canvas.toDataURL(), width: 14, frames: 1 });
        } catch { Object.assign(record, { src: art.painted, width: 14, frames: 1 }); }
      };
      painted.src = art.painted;
    };
    pixel.src = art.pixel;
    return record;
  }
  // 트레이너가 차지하는 사각형(지도 px): 그림 가운데 몸이 있는 가로 12도트 × 몸 높이.
  function trainerBox(point, sizes, size) {
    const x = point.x * size, y = point.y * size, half = sizes.tile * 6 / 16;
    return { left: x - half, right: x + half, top: y - sizes.trainer, bottom: y };
  }
  function shapeBox(shape, point, size) {
    const x = point.x * size, y = point.y * size;
    return { left: x + shape.left, right: x + shape.right, top: y + shape.top, bottom: y + shape.bottom };
  }
  function boxesOverlap(a, b, padding) {
    return a.left < b.right + padding && b.left < a.right + padding && a.top < b.bottom + padding && b.top < a.bottom + padding;
  }
  // 걷는 속도: 1초에 4.5칸쯤(2026-11-13 사용자: 조금 더 빠르게, 3.5칸에서).
  function trainerSpeed(view) { return FieldWorld.TILE * view.scale * 4.5; }
  // 방향키(WASD)가 먼저, 아니면 누른 곳·끄는 손가락·쫓는 볼 쪽으로 걷는다. 걸을 수 없는 곳으로 가려 하면 가장자리를 따라 미끄러진다.
  function moveTrainer(dt, view, margin) {
    const map = fieldMap();
    const size = view.size;
    // 배를 타고 있으면 물 칸만 다닌다(map.waterMap). 땅·부두를 누르면 그쪽 물가까지 가서 내린다(아래 raw 걸음).
    const ground = field.riding ? map.waterMap : map;
    let dx = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
    let dy = (keys.has('arrowdown') || keys.has('s') ? 1 : 0) - (keys.has('arrowup') || keys.has('w') ? 1 : 0);
    let remaining = Infinity;
    if (dx || dy) {
      field.target = null;
      field.chase = null;
      field.hint = 0;
    } else {
      const chased = field.chase == null ? null : field.balls[field.chase];
      if (chased) field.target = FieldWorld.nearestWalkable(chased.water && field.riding ? map.waterMap : map, chased, margin);
      if (field.target) {
        // 배를 탄 채 땅·부두를 눌렀으면 그 자리에 가장 가까운 물까지 배로 가고, 거기서 땅 쪽으로 한 걸음 디뎌 내린다(아래 raw 걸음).
        // 부두를 눌렀을 때 부두 끝을 돌아 반대쪽으로 가지 않게 한다.
        let goal = field.target;
        if (field.riding && !FieldWorld.isSailable(map, goal, margin)) {
          const shore = FieldWorld.nearestWalkable(map.waterMap, goal, margin);
          if (Math.hypot(shore.x - field.player.x, shore.y - field.player.y) * size > 3) goal = shore;
        }
        // 장애물 너머를 누르면 칸 길찾기로 돌아간다. 목적지가 다른 칸으로 옮겨질 때만 길을 다시 찾는다.
        const key = Math.floor(goal.x * map.size) + ',' + Math.floor(goal.y * map.size);
        if (field.pathKey !== key || !field.path?.length) {
          field.path = FieldWorld.findPath(ground, field.player, goal, margin) || [goal];
          field.pathKey = key;
        }
        field.path[field.path.length - 1] = goal;
        while (field.path.length > 1 && Math.hypot(field.path[0].x - field.player.x, field.path[0].y - field.player.y) * size < 3) field.path.shift();
        const next = field.path[0];
        dx = (next.x - field.player.x) * size;
        dy = (next.y - field.player.y) * size;
        remaining = Math.hypot(dx, dy);
        // 손가락을 누르고 있으면 목적지에 닿아도 목적지를 지우지 않는다(손가락이 다시 움직이면 바로 따라간다).
        if (remaining < 3 && field.path.length === 1) { if (field.drag == null) { field.target = null; field.chase = null; } dx = 0; dy = 0; }
      }
    }
    if (!field.target) { field.path = null; field.pathKey = ''; }
    const length = Math.hypot(dx, dy);
    if (!length) { field.moving = false; field.stuck = 0; return 0; }
    field.player.direction = CompanionView.directionOf(dx, dy, field.player.direction);
    const step = Math.min(remaining, trainerSpeed(view) * dt);
    const raw = { x: field.player.x + dx / length * step / size, y: field.player.y + dy / length * step / size };
    // 배를 타고 가다 가는 쪽 뱃머리(BOAT_HALF)가 땅·부두에 닿으면 뱃머리 앞으로 건너 내린다. 배는 지금 자리(물 위)에 남아 끝만
    // 물가에 닿는다 — 배 가운데가 물가까지 가서 내리면 큰 배(2026-11-14)가 땅·부두에 반쯤 올라앉아 보였다. 뱃머리 자리가 걸을 수 없으면
    // 전처럼 배 가운데가 땅에 들어설 때 내린다.
    if (field.riding) {
      const ux = dx / length, uy = dy / length;
      const reach = 1 / Math.hypot(ux / BOAT_HALF.x, uy / BOAT_HALF.y); // 가는 쪽 배 테두리까지(도트, 타원으로 어림 — 비스듬히 가도 끝에 맞게)
      const bow = { x: raw.x + ux * reach * mapDot(), y: raw.y + uy * reach * mapDot() };
      const landing = [bow, raw].find(spot => !FieldWorld.isSailable(map, spot, margin) && FieldWorld.isWalkable(map, spot, margin));
      if (landing) {
        leaveBoat(landing);
        field.moving = true;
        return step;
      }
    }
    const next = FieldWorld.nearestWalkable(ground, raw, margin);
    const moved = Math.hypot(next.x - field.player.x, next.y - field.player.y) * size;
    field.step = { x: (next.x - field.player.x) * size, y: (next.y - field.player.y) * size };
    field.player.x = next.x;
    field.player.y = next.y;
    field.moving = moved > step * .25;
    // 벽에 막혀 거의 못 가면 잠깐 뒤 목적지를 버린다(손가락을 누르고 있는 동안은 그대로 둔다).
    if (field.target && !field.moving && field.drag == null) {
      field.stuck += dt;
      if (field.stuck > .4) { field.target = null; field.chase = null; }
    } else field.stuck = 0;
    return moved;
  }
  // 걸어온 길: 맨 끝 점은 늘 지금 발 위치다. 앞 점과 3px 넘게 떨어지면 새 점을 찍고, 400점을 넘으면 오래된 점부터 버린다.
  function recordTrail(view) {
    const history = field.history;
    const now = { x: field.player.x, y: field.player.y };
    const anchor = history[history.length - 2];
    if (anchor && Math.hypot((now.x - anchor.x) * view.size, (now.y - anchor.y) * view.size) < 3) history[history.length - 1] = now;
    else history.push(now);
    if (history.length > 400) history.shift();
  }
  // 동행은 끈에 묶인 듯 따라온다(2026-11-13 사용자: 동행이 난리 — 비켜서기·앞길 막기 계산이 동행을 트레이너보다 두 배 움직이게 했다).
  // 앞 사람(첫째는 트레이너, 둘째는 첫째)과 발밑 상자가 떨어진 거리가 끈 길이보다 멀어질 때만 앞 사람 쪽으로 끌려오고, 가까우면 제자리에 선다.
  // 트레이너가 되돌아 걸어오면 동행은 선 채로 지나가게 둔다(그림은 발이 아래인 쪽이 앞). 끝 거리는 발밑 상자가 딱 닿는 자리라 쉬면 겹치지 않는다.
  // ponytail: 끈은 직선이라 모서리를 돌 때 질러간다. 걸을 수 없는 곳이면 한 축씩만 움직이고, 그래도 막혀 멀어지면 걸어온 길 위로 옮긴다.
  const FOLLOW_SLACK_TILES = .1; // 발밑 상자 사이 여유(칸). 2026-11-13 사용자: 간격이 너무 넓다
  // 부딪힘으로 보는 아래쪽 높이(칸): 트레이너는 1.2칸(아래로 걸을 때 뒤따르는 동행 얼굴이 머리 위로 보이게), 동행은 0.8칸(앞에 그려질 때 트레이너 다리를 덜 가리게).
  const TRAINER_FOOT_TILES = 1.2, COMPANION_FOOT_TILES = .8;
  function footing(box, sizes, tiles) { return { ...box, top: Math.max(box.top, box.bottom - sizes.tile * tiles) }; }
  function boxCenter(box) { return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, w: (box.right - box.left) / 2, h: (box.bottom - box.top) / 2 }; }
  // 대각선으로 끌려올 때 앞뒤·좌우 모습이 매 프레임 바뀌지 않게, 지금 축을 1.3배까지 유지한다.
  function steadyDirection(dx, dy, previous) {
    const horizontal = previous === 'left' || previous === 'right';
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (horizontal && ax && ay < ax * 1.3) return dx > 0 ? 'right' : 'left';
    if (!horizontal && ay && ax < ay * 1.3) return dy > 0 ? 'front' : 'back';
    return CompanionView.directionOf(dx, dy, previous);
  }
  // 세로 폰은 화면이 좁아 동행 셋이 옆으로 한 줄로 서면 끝 동행이 화면 밖으로 나간다(카메라는 늘 트레이너가 가운데, 390px 폭이면
  // 반쪽 195px 에 트레이너 반폭 18 + 동행 셋 57×3 + 여유가 안 들어간다). 줄이 반쪽(room px)에 들어가도록 발밑 상자의 가로를
  // 좁히는 비율(1이면 그대로)을 돌려준다. 끝 동행뿐 아니라 가운데 동행의 날개 끝(shape.draw)도 화면 안에 들어오는 가장 작은 비율을 고른다.
  // 먼저 동행을 작게 그려(fittedCompanionLine) 비율이 1이 되게 하므로, 좁히기는 그래도 안 들어갈 때만 쓴다(좁히면 옆 동행과 겹친다).
  const LINE_SQUEEZE_MIN = .4;
  const LINE_EDGE = 6; // 끝 동행과 화면 끝 사이(px)
  // 동행 선 높이(px): 보통은 COMPANION_BODY_DOTS × 지도 배율. 동행 셋이 그 크기로 화면 반쪽에 안 들어가면(세로 폰) 발밑 상자를
  // 좁히지 않고도 들어갈 때까지 1px 씩 낮춘다 — 셋이 같은 높이로 같이 작아져 서로 겹치지 않는다(2026-12-13 세미 님 「아이폰 세로에서만
  // 동행을 조금 작게」). 아이패드 가로처럼 들어가면 그대로. 어느 동행도 1.14.0 때 크기(shape.floor)보다 작아지지 않고(같은 날 「원래 크기
  // 밑으로는 안 줄이기(조금 겹칠 수 있음)」), 셋 다 그 크기가 됐는데도 안 들어가면 lineSqueeze 가 줄을 당긴다(옆 동행과 겹친다).
  // 결과는 동행·화면 폭이 바뀔 때만 다시 센다.
  let companionLineMemo = { key: '', line: 0 };
  function fittedCompanionLine(view, tile) {
    const full = COMPANION_BODY_DOTS * Math.max(1, Math.round(view.scale));
    if (!window.CompanionView || !S.state) return full;
    const ids = partyIds().slice(0, R.companionCapacity(S.state.caught)).filter(Boolean);
    const insets = safeInsets(view.width, view.height);
    const room = view.width / 2 - Math.max(insets.left, insets.right) - LINE_EDGE;
    const key = [ids.join(','), room, view.scale, window.devicePixelRatio || 1, Boolean(window.FIELD_SPRITES)].join(':');
    if (companionLineMemo.key === key) return companionLineMemo.line;
    const trainerHalf = tile * 6 / 16, slack = tile * FOLLOW_SLACK_TILES;
    let line = full;
    while (line > 1) {
      const shapes = ids.map(id => companionShape(id, view.scale, tile, line));
      if (lineSqueeze(shapes, trainerHalf, slack, room) >= 1) break;
      if (shapes.every(shape => shape.scale <= shape.floor)) break;
      line--;
    }
    companionLineMemo = { key, line };
    return line;
  }
  function lineSqueeze(shapes, trainerHalf, slack, room) {
    if (!(room > 0)) return 1;
    let squeeze = 1;
    let ahead = 0; // 앞 동행들의 몸통 폭 합(좁혀지는 길이)
    shapes.forEach((shape, index) => {
      const half = (shape.right - shape.left) / 2;
      const tip = Math.max(-shape.draw.left, shape.draw.right);
      const fixed = trainerHalf + slack * (index + 1) + tip;
      squeeze = Math.min(squeeze, (room - fixed) / (ahead + half));
      ahead += half * 2;
    });
    return Math.max(LINE_SQUEEZE_MIN, squeeze);
  }
  function updateCompanions(dt, view, sizes, margin, insets = NO_INSETS) {
    const ids = partyIds();
    const capacity = R.companionCapacity(S.state.caught);
    field.followers.length = capacity;
    const size = view.size;
    const map = fieldMap();
    const maxStep = trainerSpeed(view) * 1.6 * dt;
    const slack = sizes.tile * FOLLOW_SLACK_TILES;
    let leaderBox = footing(trainerBox(field.player, sizes, size), sizes, TRAINER_FOOT_TILES);
    const shapes = window.CompanionView ? ids.slice(0, capacity).filter(Boolean).map(id => companionShape(id, sizes.companion, sizes.tile, sizes.companionLine)) : [];
    const squeeze = lineSqueeze(shapes, boxCenter(leaderBox).w, slack, view.width / 2 - Math.max(insets.left, insets.right) - LINE_EDGE);
    const narrowed = box => {
      const trim = (box.right - box.left) * (1 - squeeze) / 2;
      return { ...box, left: box.left + trim, right: box.right - trim };
    };
    // 앞 사람 모두(트레이너·앞 동행): 이들과 발밑이 겹치면 옆으로 비켜선다.
    const blockers = [leaderBox];
    const step = Math.hypot(field.step?.x || 0, field.step?.y || 0);
    const heading = field.moving && step ? { x: field.step.x / step, y: field.step.y / step } : null;
    let trailDistance = 0;
    for (let slot = 0; slot < capacity; slot++) {
      const id = ids[slot];
      if (!id || !window.CompanionView) { field.followers[slot] = null; continue; }
      const shape = companionShape(id, sizes.companion, sizes.tile, sizes.companionLine);
      const footOf = point => narrowed(footing(shapeBox(shape, point, size), sizes, COMPANION_FOOT_TILES));
      const lead = boxCenter(leaderBox);
      const reachX = lead.w + boxCenter(footOf({ x: 0, y: 0 })).w + slack;
      const reachY = lead.h + boxCenter(footOf({ x: 0, y: 0 })).h + slack;
      trailDistance += Math.max(reachX, reachY);
      let state = field.followers[slot];
      // 처음·동행이 바뀜·너무 멀어짐(지역 이동 등)이면 걸어온 길 위 뒤쪽에 바로 세운다.
      const far = state && Math.hypot((state.x - field.player.x) * size, (state.y - field.player.y) * size) > sizes.tile * 8;
      if (state?.id !== id || far) {
        // 새 동행(방금 잡음·바꿈)은 앞 사람 바로 뒤(보는 쪽 반대)에 나타난다. 걸을 수 없는 곳이면 걸어온 길 위로
        // (2026-11-13 Aside QA: 잡은 뒤 돌아오면 새 동행이 강가 쪽에 따로 서 있었다).
        const leaderAt = slot === 0 ? field.player : field.followers[slot - 1];
        const facing = { front: [0, 1], back: [0, -1], left: [-1, 0], right: [1, 0] }[leaderAt?.direction || field.player.direction] || [0, 1];
        // 띄우는 거리는 발밑 상자가 딱 닿지 않는 끈 길이(가는 축의 reach)보다 조금 더(고정 칸 수로 두면 큰 동행·트레이너 발밑과 닿았다).
        const reach = (facing[0] ? reachX : reachY) * 1.08 / size;
        const behind = leaderAt ? { x: leaderAt.x - facing[0] * reach, y: leaderAt.y - facing[1] * reach } : null;
        // 들어온 첫 화면은 트레이너가 앞(아래)을 보고 있어 「뒤」가 머리 위가 된다 — 깔아 둔 걸어온 길(왼쪽·아래쪽·출구 안)에 줄 세운다.
        const spot = !field.freshEntry && behind && FieldWorld.isWalkable(map, behind, margin) ? behind
          : CompanionView.followPosition(field.history, trailDistance, size, size) || { x: field.player.x, y: field.player.y - sizes.tile / size };
        state = { id, x: spot.x, y: spot.y, direction: leaderAt?.direction || 'front', moving: false, walk: 0, side: 0 };
      }
      const own = boxCenter(footOf(state));
      const dx = own.x - lead.x, dy = own.y - lead.y;
      // 상자 거리(가로·세로 중 더 먼 쪽 비율)가 1을 넘으면 그만큼만 앞 사람 쪽으로 당긴다.
      const stretch = Math.max(Math.abs(dx) / reachX, Math.abs(dy) / reachY);
      // 배에서 막 내린 동행(배 칸 자리, 물 위)은 끈이 느슨해도 가장 가까운 땅(부두·물가)으로 곧장 건너온다(물 위라 걷기 판정은 건너뛴다).
      // 트레이너 쪽으로 당기면 트레이너 발밑에 막혀 물 위에 서 있었다(2026-11-14 시험). 땅에 닿으면 끈 따라오기로 돌아간다.
      if (state.aboard && FieldWorld.isWalkable(map, state, margin)) state.aboard = false;
      const land = state.aboard ? FieldWorld.nearestWalkable(map, state, margin) : null;
      let moveX = 0, moveY = 0;
      if (stretch > 1 || land) {
        moveX = land ? (land.x - state.x) * size : dx / stretch - dx;
        moveY = land ? (land.y - state.y) * size : dy / stretch - dy;
        const length = Math.hypot(moveX, moveY);
        if (length > maxStep) { moveX *= maxStep / length; moveY *= maxStep / length; }
        const walkable = (mx, my) => state.aboard || FieldWorld.isWalkable(map, { x: state.x + mx / size, y: state.y + my / size }, margin);
        if (!walkable(moveX, moveY)) {
          if (walkable(moveX, 0)) moveY = 0;
          else if (walkable(0, moveY)) moveX = 0;
          else if (stretch > 2) {
            // 막힌 곳에 걸려 끈이 두 배로 늘어나면 걸어온 길 위로 조금씩 옮긴다.
            const spot = CompanionView.followPosition(field.history, trailDistance, size, size);
            if (spot) { moveX = (spot.x - state.x) * size; moveY = (spot.y - state.y) * size; const jump = Math.hypot(moveX, moveY); if (jump > maxStep) { moveX *= maxStep / jump; moveY *= maxStep / jump; } }
          } else { moveX = 0; moveY = 0; }
        }
        state.x += moveX / size;
        state.y += moveY / size;
      }
      // 트레이너가 되돌아 걸어와 발밑이 겹치면, 트레이너가 가는 방향의 옆으로(이미 서 있던 쪽으로) 조금씩 비켜선다.
      // 한 번 고른 쪽은 겹침이 풀릴 때까지 유지해서 좌우로 왔다 갔다 하지 않는다.
      const touches = box => {
        const other = boxCenter(box), mine = boxCenter(footOf(state));
        return Math.abs(mine.x - other.x) < other.w + boxCenter(footOf({ x: 0, y: 0 })).w && Math.abs(mine.y - other.y) < other.h + boxCenter(footOf({ x: 0, y: 0 })).h;
      };
      // 트레이너가 걸어오는 쪽(발밑 상자를 가는 방향으로 0.9칸 앞으로 민 자리)에 있어도 미리 비켜선다 — 부딪힌 뒤에 비키면 잠깐 겹친다.
      const ahead = heading ? { left: blockers[0].left + heading.x * sizes.tile * .9, right: blockers[0].right + heading.x * sizes.tile * .9, top: blockers[0].top + heading.y * sizes.tile * .9, bottom: blockers[0].bottom + heading.y * sizes.tile * .9 } : null;
      const overlapped = blockers.find(touches) || (ahead && touches(ahead) ? blockers[0] : null);
      if (overlapped && dt > 0) {
        const other = boxCenter(overlapped), mine = boxCenter(footOf(state));
        const away = { x: mine.x - other.x, y: mine.y - other.y };
        const awayLength = Math.hypot(away.x, away.y) || 1;
        let push = { x: away.x / awayLength, y: away.y / awayLength };
        if (heading) {
          if (!state.side) state.side = (-heading.y * away.x + heading.x * away.y) >= 0 ? 1 : -1;
          push = { x: -heading.y * state.side * .85 + push.x * .15, y: heading.x * state.side * .85 + push.y * .15 };
        }
        const pushLength = Math.hypot(push.x, push.y) || 1;
        const pushStep = trainerSpeed(view) * 2.2 * dt; // 겹침은 빨리 풀되(시험: 걷는 중 겹침 0) 한 프레임 8px 안쪽이라 튀어 보이지 않는다
        let pushX = push.x / pushLength * pushStep, pushY = push.y / pushLength * pushStep;
        const free = (mx, my) => FieldWorld.isWalkable(map, { x: state.x + mx / size, y: state.y + my / size }, margin);
        // 걸을 수 있는 쪽으로만 비켜서되, 사방이 막힌 좁은 길이면 장식 위로라도 비켜선다(겹쳐 있는 것보다 낫다).
        if (!free(pushX, pushY)) { if (free(pushX, 0)) pushY = 0; else if (free(0, pushY)) pushX = 0; }
        state.x += pushX / size;
        state.y += pushY / size;
        moveX += pushX;
        moveY += pushY;
      } else state.side = 0;
      const movedPx = Math.hypot(moveX, moveY);
      // 걷는 모습은 조금 움직였을 때도 0.15초 이어서 보여 준다(걷기·서기 그림이 깜빡이지 않게).
      state.walk = movedPx > .3 ? .15 : Math.max(0, state.walk - dt);
      state.moving = state.walk > 0;
      // 움직이면 가는 쪽, 서 있으면 앞 사람 쪽을 본다.
      state.direction = movedPx > .3 ? steadyDirection(moveX, moveY, state.direction) : steadyDirection(-dx, -dy, state.direction);
      state.shape = shape;
      field.followers[slot] = state;
      leaderBox = footOf(state);
      blockers.push(leaderBox);
    }
    field.freshEntry = false;
  }
  // 볼: 보이는 화면 근처의 걸을 수 있는 곳에서 이따금 방향을 틀며 굴러간다. 많이 멀어지면 화면 안에 다시 나타난다.
  function updateBalls(dt, view, margin, insets, sizes) {
    const map = fieldMap();
    const radius = sizes.ball / 2;
    const centerX = field.camera.x + view.w / 2, centerY = field.camera.y + view.h / 2;
    // 볼은 지도 어디서든 제자리 근처를 굴러다닌다(화면으로 끌려오지 않는다). 화면 안에서는 위쪽 버튼·이름표 밑으로 들어가지 않고, 들어가 있으면 화면 가운데 쪽으로 나온다.
    const rects = hudRects(view);
    const underButtons = point => ballUnderHud(view, sizes, point, rects);
    // 볼은 트레이너 쪽으로 굴러오지 않는다(1.5칸 안에서는 다가가는 방향 금지). 만남은 아이가 걸어가 닿을 때만.
    const keepAway = sizes.tile * 1.5;
    const fromPlayer = point => Math.hypot((point.x - field.player.x) * view.size, (point.y - field.player.y) * view.size);
    const approaches = (from, to) => fromPlayer(to) < keepAway && fromPlayer(to) < fromPlayer(from);
    // 찾는 금색 볼은 보이는 동안 스스로 화면 밖이나 높은 풀 속으로 굴러 들어가지 않는다(트레이너가 걸어 멀어지면 화면 밖이 될 수 있다).
    const inSight = point => ballOnScreen(view, sizes, point, insets) && !FieldWorld.isTallGrass(map, point);
    const rollsAway = (ball, to) => field.hunting && ball === field.balls[0] && inSight(ball) && !inSight(to);
    for (const ball of field.balls) {
      ball.spawn = Math.min(1, ball.spawn + dt * 2.5);
      // 물 위 볼은 사방이 물인 칸 안에서 천천히 떠다닌다(구르지 않고 둥실).
      const ground = ball.water ? map.openWaterMap : map;
      if (!FieldWorld.isWalkable(ground, ball, margin)) Object.assign(ball, FieldWorld.nearestWalkable(ground, ball, margin));
      ball.turn -= dt;
      if (ball.turn <= 0) { ball.heading += (Math.random() - .5) * 2.4; ball.turn = 1.2 + Math.random() * 2.4; }
      if (underButtons(ball)) ball.heading = Math.atan2(centerY - ball.y, centerX - ball.x);
      const speed = (ball.gold ? 1.3 : 1) * sizes.tile * (ball.water ? .3 : .9);
      let next = null;
      for (let attempt = 0; attempt < 6 && !next; attempt++) {
        const candidate = { x: ball.x + Math.cos(ball.heading) * speed * dt / view.size, y: ball.y + Math.sin(ball.heading) * speed * dt / view.size };
        // 출구 아치 안으로는 굴러가지 않는다(볼을 쫓다가 다른 지역으로 넘어가지 않게).
        const allowed = FieldWorld.isWalkable(ground, candidate, margin) && !FieldWorld.isCovered(map, candidate) && !FieldWorld.exitAt(map, candidate) &&
          (!underButtons(candidate) || underButtons(ball)) && !approaches(ball, candidate) && !rollsAway(ball, candidate);
        if (allowed) next = candidate;
        else ball.heading = Math.random() * Math.PI * 2;
      }
      if (!next) continue;
      // 굴러간 거리만큼 돈다(반지름 기준). 왼쪽으로 가면 반대로 돈다.
      const rolled = ball.water ? 0 : Math.hypot(next.x - ball.x, next.y - ball.y) * view.size;
      ball.roll += rolled / radius * (Math.cos(ball.heading) < 0 ? -1 : 1);
      ball.x = next.x;
      ball.y = next.y;
    }
  }
  // 걸을 때 발밑에 작은 흙먼지(도트 한 칸짜리 네모). 만나는 칸에서는 그 칸다운 것으로: 맨 모래는 굵은 모래 먼지(더 자주),
  // 꽃밭·분수 둘레는 분홍 꽃잎(Ninja Adventure LeafPink 도트). 풀숲은 풀 흔들림, 물가는 옆 물 칸의 물결(drawGround).
  function updateDust(dt, view, moved, reduced) {
    for (const puff of field.dust) puff.age += dt;
    field.dust = field.dust.filter(puff => puff.age < (puff.kind === 'garden' ? .7 : .45));
    if (reduced || !moved || field.riding) return;
    field.dustTimer -= dt;
    if (field.dustTimer > 0) return;
    const kind = FieldWorld.encounterAt(fieldMap(), field.player);
    field.dustTimer = kind === 'sand' ? .07 : .12;
    const side = field.dust.length % 2 ? 1 : -1;
    field.dust.push({ x: field.player.x + side * 4 * view.scale / view.size, y: field.player.y, age: 0, kind });
  }
  function drawRing(ctx, x, y, radius, alpha, width) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = fieldColor('surface');
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * .5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  // 발밑 그림자(도트 그림 shadow.png, 12×7). 그림은 불투명한 남색이라 옅게 그린다.
  function drawShadow(ctx, x, y, scale) {
    const shadow = spriteImage('img/field-tiles/shadow.png');
    if (!imageReady(shadow)) return;
    ctx.save();
    ctx.globalAlpha = .32;
    ctx.drawImage(shadow.image, Math.round(x - 6 * scale), Math.round(y - 4 * scale), 12 * scale, 7 * scale);
    ctx.restore();
  }
  function tileOnScreen(view, cameraX, cameraY, x, y) {
    const cell = FieldWorld.TILE * view.scale;
    const left = x * cell - cameraX, top = y * cell - cameraY;
    return left > -cell && top > -cell && left < view.width && top < view.height ? [left, top, cell] : null;
  }
  // 배 그림(Codex 도트, img/field-tiles/boat-big.png 128×40, 2026-11-14)의 64×40 두 장(x 0·64, 한 도트 출렁임)을 번갈아 그린다.
  // 배 가운데(칸 x 32·y 20)가 spot. 불투명 범위는 가운데에서 가로 -30~+29·세로 -19~+17, 칸막이 두 줄(x 23·40)로 바닥이 세 칸
  // (가운데 x -16·0·+16, 폭 14~16), 바닥은 세로 -12~+9 이고 그 아래가 앞 테두리다. 잠만보처럼 큰 동행도 한 칸에 들어오게 옛 배
  // (boat.png 가로 48×32, 불투명 43×28)보다 크게 그렸다(사용자 「포켓몬들도 같이 타야해」 뒤 큰 포켓몬이 배 밖으로 삐져나와서).
  // 매여 있을 때도 탄 뒤에도 어느 쪽으로 가든 늘 이 가로 그림이다(2026-11-14 「타기전 배모양과 탄 후 배모양이 다른거」 — 뱃머리가 따로 없는
  // 둥근 배라 뒤집지도 않는다). 가운데 칸에 트레이너, 양쪽 칸에 동행이 앉는다(seatCompanions).
  const BOAT = { src: 'img/field-tiles/boat-big.png', frames: [[0, 0, 64, 40], [64, 0, 64, 40]] };
  // 배 가운데에서 앞뒤 끝 도트 줄까지(도트): 좌우로 갈 때 x, 위아래로 갈 때 y. 물길이 시작하는 꼬리(updateTracks)와
  // 땅·부두에 닿으면 내리는 뱃머리(moveTrainer)가 이 거리다.
  const BOAT_HALF = { x: 29, y: 17 };
  function drawBoat(ctx, spot, scale, reduced) {
    const sheet = spriteImage(BOAT.src);
    if (!imageReady(sheet)) return;
    const [sx, sy, width, height] = BOAT.frames[reduced ? 0 : Math.floor(field.time * 2.5) % BOAT.frames.length];
    field.boat.cell = [sx, sy, width, height]; // 시험이 매여 있을 때·탄 뒤 같은 칸인지 본다(snapshot)
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet.image, sx, sy, width, height, Math.round(spot.x - width * scale / 2), Math.round(spot.y - height * scale / 2), width * scale, height * scale);
  }
  // ---------- 발자국·물길(2026-11-14 사용자 「맵 걸어갈때 발자국 생기게해줘 물위는 배로 다니니 물 길로」) ----------
  // 트레이너가 STEP_DOTS 도트 걸을 때마다 왼발·오른발을 번갈아 바닥에 찍고, 배를 타고 가면 WAKE_DOTS 도트마다 배 꼬리 양쪽에 흰 물거품을
  // 하나씩 남긴다(양옆으로 퍼져 V자). 지도 도트 격자에 맞춘 네모(fillRect)만 그린다. 발자국은 FOOT_LIFE 초, 물거품은 WAKE_LIFE 초 뒤
  // 사라지고 개수 상한을 넘으면 오래된 것부터 버린다(걸으면 발자국 36개쯤·배는 물거품 43개쯤). 동행 발자국은 없다(트레이너만).
  // 지도 도트 한 칸(지도 기준 0~1). field-map.js 가 game.js 뒤에 읽혀 함수로 둔다.
  function mapDot() { return 1 / (FieldWorld.SIZE * FieldWorld.TILE); }
  const STEP_DOTS = 10, FOOT_LIFE = 5, FOOT_MAX = 40;
  const WAKE_DOTS = 6, WAKE_LIFE = 1.8, WAKE_MAX = 48, WAKE_SPREAD = 8; // 물거품이 옆으로 퍼지는 빠르기(도트/초)
  // 바닥별 발자국 색(지도 타일·장식에 이미 있는 바닥보다 어두운 도트 색)과 진하기. 모래는 또렷, 흙길은 중간, 풀은 눌린 풀처럼 옅게.
  // 바닥 무늬와 같은 색(사막 모래 무늬 #ef914f·흙길 무늬 #bd7959)은 무늬에 섞여 안 보여서 한 단계 더 어두운 색을 쓴다.
  // 돌바닥(stone)·다리·부두 널빤지(plank)는 단단해서 남기지 않는다(물 water 은 배라 물길).
  const FOOT_TONES = {
    lightSand: ['#ffad5d', .9], // 밝은 모래(바다 모래사장·사막 모래길 #ffcb8d) 위 — 사막 바탕 모래색
    darkSand: ['#bd7959', .85], // 사막 진한 모래(#ffad5d) 위 — 흙길·사막 집의 갈색
    dirt: ['#965746', .7],      // 흙길(#d3865f) 위 — 나무 밑동·그루터기 갈색
    grass: ['#74a334', .7],     // 풀밭(#adbc3a) 위 — 높은 풀 잎 그림자색(풀 무늬 #a8a129 는 풀밭과 거의 같아 안 보였다). 밝기는 비슷해 옅어 보인다
    tall: ['#74a334', .7],      // 높은 풀 위 — 같은 색
  };
  // 발자국 한 개(도트 네모들, 발 위치 기준): 앞꿈치 2×2 + 한 도트 띄고 뒤꿈치. 가는 쪽으로 앞꿈치가 온다. side: 왼발 -1·오른발 1.
  function footRects(direction, side) {
    if (direction === 'left' || direction === 'right') {
      const y = side < 0 ? -3 : 0, right = direction === 'right';
      return [[right ? 1 : -2, y, 2, 2], [right ? -1 : 1, y, 1, 2]];
    }
    const x = side < 0 ? -3 : 1, down = direction !== 'back';
    return [[x, down ? 0 : -2, 2, 2], [x, down ? -2 : 1, 2, 1]];
  }
  // moved: 이번 프레임에 걸은 거리(px). 멈춰 있으면 새로 찍지 않는다.
  function updateTracks(dt, view, moved) {
    const tracks = field.tracks || (field.tracks = { prints: [], wake: [], walked: 0, sailed: 0, side: 1 });
    for (const mark of tracks.prints) mark.age += dt;
    for (const foam of tracks.wake) foam.age += dt;
    tracks.prints = tracks.prints.filter(mark => mark.age < FOOT_LIFE);
    tracks.wake = tracks.wake.filter(foam => foam.age < WAKE_LIFE);
    if (!moved) return;
    const dots = moved / view.scale;
    const feet = { x: field.player.x / mapDot(), y: field.player.y / mapDot() }; // 발 위치(도트)
    if (field.riding) {
      tracks.sailed += dots;
      if (tracks.sailed < WAKE_DOTS) return;
      tracks.sailed = 0;
      const length = Math.hypot(field.step?.x || 0, field.step?.y || 0);
      if (!length) return;
      const hx = field.step.x / length, hy = field.step.y / length;
      // 배 꼬리: 가로로 긴 배(boat-big 불투명 60×36 도트)라 좌우로 갈 때는 29도트 뒤 둥근 끝(폭 ±3), 위아래로 갈 때는 17도트 뒤
      // 긴 옆(바닥·윗줄 폭 ±12) — 꼬리 맨 끝 도트 줄(BOAT_HALF)에서 시작한다.
      const back = Math.abs(hx) * BOAT_HALF.x + Math.abs(hy) * BOAT_HALF.y, half = Math.abs(hx) * 3 + Math.abs(hy) * 12;
      for (const side of [-1, 1]) {
        tracks.wake.push({ x: feet.x - hx * back - hy * side * half, y: feet.y - 1 - hy * back + hx * side * half, dx: -hy * side, dy: hx * side, age: 0 });
      }
      tracks.wake.splice(0, Math.max(0, tracks.wake.length - WAKE_MAX));
      return;
    }
    tracks.walked += dots;
    if (tracks.walked < STEP_DOTS) return;
    tracks.walked = 0;
    tracks.side = -tracks.side;
    const kind = FieldWorld.groundAt(fieldMap(), field.player);
    if (!FOOT_TONES[kind]) return;
    tracks.prints.push({ x: Math.round(feet.x), y: Math.round(feet.y), kind, rects: footRects(field.player.direction, tracks.side), age: 0 });
    if (tracks.prints.length > FOOT_MAX) tracks.prints.shift();
  }
  // 남은 진하기(0~1): 처음 40%는 그대로, 그 뒤 0까지 옅어진다. 모션 줄이기에서는 서서히 대신 세 단계(1 → ⅔ → ⅓)로 줄인다.
  function trackFade(age, life, reduced) {
    const left = 1 - age / life;
    return reduced ? Math.ceil(left * 3) / 3 : Math.min(1, left / .6);
  }
  // 바닥 위(drawGround 안, 흙먼지·그림자 아래)에 발자국 → 물거품 순서로 그린다. 도트 하나는 지도와 같은 view.scale px 이고
  // 자리는 지도 도트 격자(도트 × scale − 카메라)에 맞춘다. 물거품은 처음 절반은 2×1, 퍼진 뒤에는 1×1 도트(모션 줄이기에서는 퍼지지 않음).
  function drawTracks(ctx, view, cameraX, cameraY, reduced) {
    const tracks = field.tracks;
    if (!tracks) return;
    const scale = view.scale;
    ctx.save();
    for (const mark of tracks.prints) {
      const [color, strength] = FOOT_TONES[mark.kind];
      ctx.fillStyle = color;
      ctx.globalAlpha = strength * trackFade(mark.age, FOOT_LIFE, reduced);
      for (const [x, y, width, height] of mark.rects) ctx.fillRect((mark.x + x) * scale - cameraX, (mark.y + y) * scale - cameraY, width * scale, height * scale);
    }
    ctx.fillStyle = fieldColor('surface'); // 물빛 반짝임·물보라와 같은 흰 도트
    for (const foam of tracks.wake) {
      const spread = reduced ? 0 : foam.age * WAKE_SPREAD;
      const x = Math.round(foam.x + foam.dx * spread), y = Math.round(foam.y + foam.dy * spread);
      ctx.globalAlpha = .9 * trackFade(foam.age, WAKE_LIFE, reduced);
      ctx.fillRect(x * scale - cameraX, y * scale - cameraY, (foam.age < WAKE_LIFE / 2 ? 2 : 1) * scale, scale);
    }
    ctx.restore();
  }
  // 배에 탄 동행(2026-11-14 사용자 「포켓몬들도 같이타야해」): 배 칸 셋 가운데에 트레이너, 트레이너 뒤 칸(뱃머리 반대쪽)에 대표,
  // 앞 칸에 둘째가, 셋째는 가운데 뒤쪽 열에 앉는다. 앉은 모습은 트레이너처럼 발을 SIT_DOTS 내려 앞 테두리 안쪽에 두고,
  // 배 가운데에서 RIM_DOTS 아래부터는 가린다(seatClip — 발밑 5도트가 앞 테두리에 가려 앉은 것처럼).
  // 옆모습 꼬리(피카츄)·긴 몸(롱스톤)처럼 그림이 넓어 칸 가운데에 앉히면 배 끝(BOAT_HALF.x) 밖으로 나가면 그만큼 안쪽으로 당겨 앉힌다
  // (모든 장면을 합친 그림 테두리 shape.draw 기준. 2026-11-14 필드 동행 493마리 × 배율 2~5 × 방향 4 × 두 칸으로 셈: 당기지 않으면 2.5%가
  // 1~12도트 배 밖, 당기면 0 — 다섯에 하나꼴로 당기고 그중 82%는 3도트 이하).
  // 내리면 updateCompanions 의 끈 따라오기로 땅까지 건너온다(aboard).
  // 도트: 배 가운데(칸 x 32)에서 앞·뒤 칸 가운데(칸 x 16·48)까지 SEAT, 앉은 발 내림 SIT(앞 테두리 안쪽 줄 칸 y 30), 가림 줄 RIM
  const SEAT_DOTS = 16, SIT_DOTS = 10, RIM_DOTS = 5;
  function seatCompanions(sizes) {
    const ids = partyIds();
    const capacity = R.companionCapacity(S.state.caught);
    field.followers.length = capacity;
    const boat = field.boat;
    const behind = boat.direction === 'left' ? 1 : -1; // 뒤 칸이 있는 쪽(x 부호)
    const pxPerDot = sizes.tile / FieldWorld.TILE;
    for (let slot = 0; slot < capacity; slot++) {
      const id = ids[slot];
      if (!id || !window.CompanionView) { field.followers[slot] = null; continue; }
      const state = field.followers[slot]?.id === id ? field.followers[slot] : { id };
      const shape = companionShape(id, sizes.companion, sizes.tile, sizes.companionLine);
      const seatX = slot === 2 ? 0 : (slot === 0 ? behind : -behind) * SEAT_DOTS;
      const seatY = slot === 2 ? SIT_DOTS - SEAT_DOTS : SIT_DOTS;
      const seat = Math.min(BOAT_HALF.x - shape.draw.right / pxPerDot, Math.max(-BOAT_HALF.x - shape.draw.left / pxPerDot, seatX));
      Object.assign(state, {
        x: boat.x + seat * mapDot(), y: boat.y + seatY * mapDot(),
        direction: field.player.direction, moving: false, walk: 0, side: 0, shape,
      });
      field.followers[slot] = state;
    }
  }
  // 탄 동안 동행 그림: 트레이너(액터 캔버스, 2000) 바로 아래 층에 두고 트레이너와 같은 줄(배 가운데 + RIM_DOTS)부터 아래를 가린다. 내리면 풀어 준다.
  function seatClip(node, state, toScreen, view) {
    let clip = '';
    if (field.riding) {
      node.style.zIndex = '1990';
      const foot = toScreen(state);
      const bottom = node.dataset.spriteKind === 'fallback' ? foot.y : foot.y + state.shape.draw.bottom;
      clip = 'inset(0px 0px ' + Math.max(0, Math.round(bottom - toScreen(field.boat).y - RIM_DOTS * view.scale)) + 'px 0px)';
    }
    if (node.dataset.seatClip === clip) return;
    node.dataset.seatClip = clip;
    node.style.clipPath = clip;
  }
  // 꽃밭을 걸을 때 튀는 꽃잎: Ninja Adventure FX/Particle/LeafPink(12×7 도트 6장, 마당이 쓰는 img/yard 그림).
  const PETAL = { src: 'img/yard/leaf-pink.png', width: 12, height: 7, frames: 6 };
  // 땅에 그리는 것: 지도 바닥, 물결·높은 풀(움직이는 타일), 누른 곳 물결, 처음 안내 고리, 발자국·물길(drawTracks), 배, 흙먼지, 그림자.
  function drawGround(ctx, view, sizes, reduced, cameraX, cameraY, toScreen) {
    const map = fieldMap();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = fieldColor('paper');
    ctx.fillRect(0, 0, view.width, view.height);
    const layers = tileLayers(map);
    if (!layers) return false;
    // 지도 밖 채움까지 그린 바닥 층(둘레 pad 칸)을 지도 왼쪽 위가 (-cameraX, -cameraY) 에 오게 놓는다.
    const padPixels = layers.pad * FieldWorld.TILE * view.scale;
    ctx.drawImage(layers.ground, -cameraX - padPixels, -cameraY - padPixels, view.size + padPixels * 2, view.size + padPixels * 2);
    const ripple = spriteImage(map.ripple.src);
    if (imageReady(ripple)) {
      for (const [x, y] of map.ripples) {
        const spot = tileOnScreen(view, cameraX, cameraY, x, y);
        if (!spot) continue;
        const frame = reduced ? 0 : Math.floor(field.time * 3 + x * .7 + y * 1.3) % map.ripple.frames;
        ctx.drawImage(ripple.image, frame * FieldWorld.TILE, 0, FieldWorld.TILE, FieldWorld.TILE, spot[0], spot[1], spot[2], spot[2]);
      }
    }
    // 물빛: 몇몇 물 칸에서 흰 도트 두 개가 잠깐 반짝인다.
    if (!reduced) {
      ctx.save();
      ctx.fillStyle = fieldColor('surface');
      for (const [x, y, phase] of map.glints) {
        const spot = tileOnScreen(view, cameraX, cameraY, x, y);
        if (!spot) continue;
        const beat = (field.time + phase) % 3;
        if (beat > .6) continue;
        ctx.globalAlpha = Math.sin(beat / .6 * Math.PI);
        const dot = view.scale;
        ctx.fillRect(spot[0] + 6 * dot, spot[1] + 5 * dot, dot * 2, dot);
        ctx.fillRect(spot[0] + 10 * dot, spot[1] + 9 * dot, dot, dot);
      }
      // 물가를 걸으면 바로 옆 물 칸에 흰 물보라 도트가 퍼진다(물빛 반짝임과 같은 도트).
      if (field.moving && FieldWorld.encounterAt(map, field.player) === 'shore') {
        const px = Math.floor(field.player.x * map.size), py = Math.floor(field.player.y * map.size);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = px + dx, y = py + dy;
          if (x < 0 || y < 0 || x >= map.size || y >= map.size || !map.water[y * map.size + x]) continue;
          const spot = tileOnScreen(view, cameraX, cameraY, x, y);
          if (!spot) continue;
          const dot = view.scale, beat = (field.time * 2.5 + (dx + dy) * .3) % 1, spread = (2 + beat * 5) * dot;
          const cx = spot[0] + 8 * dot, cy = spot[1] + 8 * dot;
          ctx.globalAlpha = 1 - beat;
          ctx.fillRect(cx - spread - dot, cy, dot * 2, dot);
          ctx.fillRect(cx + spread - dot, cy - dot, dot * 2, dot);
          ctx.fillRect(cx - dot / 2, cy - spread * .7, dot, dot);
        }
      }
      ctx.restore();
    }
    const grassSheet = layers.sheets[map.grass.sheet];
    if (imageReady(grassSheet)) {
      const [sx, sy] = map.grass.rect;
      for (const [x, y] of map.tallTiles) {
        const spot = tileOnScreen(view, cameraX, cameraY, x, y);
        if (!spot) continue;
        ctx.drawImage(grassSheet.image, sx, sy, 16, 16, spot[0] + grassSway(x, y, reduced) * view.scale, spot[1], spot[2], spot[2]);
      }
    }
    // 누른 곳에 퍼지는 물결(0.6초). 걷는 동안에는 목적지에 작은 고리가 남는다.
    if (field.marker) {
      const spot = toScreen(field.marker);
      const progress = Math.min(1, field.marker.age / .6);
      if (!reduced && progress < 1) drawRing(ctx, spot.x, spot.y, sizes.tile * (.3 + progress * .6), 1 - progress, view.scale);
      else field.marker = null;
    }
    if (field.target && field.chase == null) { const spot = toScreen(field.target); drawRing(ctx, spot.x, spot.y, sizes.tile * .3, .85, view.scale); }
    // 처음 들어왔을 때만 2초 동안(첫 터치에 사라짐) 가장 가까운 볼 둘레에 「여기를 눌러」 고리를 띄운다(글 없이).
    // 화면 밖이거나 위쪽 버튼(「도감」 아래 「가방」 등) 밑이라 단추를 숨긴 볼(placeBalls 와 같은 규칙)에는 띄우지 않는다.
    if (field.hint > 0) {
      const insets = safeInsets(view.width, view.height), rects = hudRects(view);
      const visible = field.balls.filter(ball => ballOnScreen(view, sizes, ball, insets) && !ballUnderHud(view, sizes, ball, rects)).map(toScreen);
      const player = toScreen(field.player);
      const nearest = visible.sort((a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y))[0];
      if (nearest) {
        const phase = reduced ? .4 : field.time * 1.4 % 1;
        drawRing(ctx, nearest.x, nearest.y - 2, sizes.ball * (.8 + phase * .7), Math.min(1, field.hint) * (1 - phase), view.scale);
      }
    }
    drawTracks(ctx, view, cameraX, cameraY, reduced);
    // 배는 물길 위, 탄 동행(DOM 1990)·트레이너(액터 캔버스 2000) 아래라 바닥 캔버스에 그린다.
    if (field.boat) drawBoat(ctx, toScreen(field.boat), view.scale, reduced);
    ctx.save();
    const petal = spriteImage(PETAL.src);
    for (const puff of field.dust) {
      const spot = toScreen(puff);
      if (puff.kind === 'garden') {
        // 꽃잎: 위로 톡 튀었다 내려앉으며 돈다(6장).
        const progress = puff.age / .7;
        if (!imageReady(petal)) continue;
        ctx.globalAlpha = 1 - progress * progress;
        const frame = Math.floor(progress * PETAL.frames) % PETAL.frames;
        const lift = Math.sin(progress * Math.PI) * 6 * view.scale;
        ctx.drawImage(petal.image, frame * PETAL.width, 0, PETAL.width, PETAL.height, Math.round(spot.x - PETAL.width * view.scale / 2), Math.round(spot.y - lift - PETAL.height * view.scale), PETAL.width * view.scale, PETAL.height * view.scale);
        continue;
      }
      const progress = puff.age / .45;
      const sand = puff.kind === 'sand';
      const side = view.scale * (progress < .5 ? (sand ? 3 : 2) : sand ? 2 : 1);
      ctx.fillStyle = fieldColor(sand ? 'paper' : 'surface');
      ctx.globalAlpha = (sand ? .85 : .7) * (1 - progress);
      ctx.fillRect(Math.round(spot.x - side / 2), Math.round(spot.y - progress * (sand ? 5 : 3) * view.scale - side), side, side);
    }
    ctx.restore();
    const player = toScreen(field.player);
    if (!field.riding) drawShadow(ctx, player.x, player.y, view.scale);
    for (const state of field.followers) {
      if (!state || field.riding) continue;
      const spot = toScreen(state);
      drawShadow(ctx, spot.x, spot.y, view.scale);
    }
    return true;
  }
  // 트레이너·동행보다 위에 그리는 것: 나무 윗부분·지붕(위층)과, 누가 서 있는 칸의 높은 풀.
  // 가만히 서 있으면 풀 아래 절반이 발목을 덮고, 걷거나 굴러가는 중이면 풀숲이 흔들린다(grass-rustle.png 4장, Codex 도트).
  const GRASS_RUSTLE = 'img/field-tiles/grass-rustle.png';
  function drawOver(ctx, view, reduced, cameraX, cameraY) {
    const map = fieldMap();
    ctx.clearRect(0, 0, view.width, view.height);
    const layers = tileLayers(map);
    if (!layers) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layers.over, -cameraX, -cameraY, view.size, view.size);
    const grassSheet = layers.sheets[map.grass.sheet];
    if (!imageReady(grassSheet)) return;
    const rustle = spriteImage(GRASS_RUSTLE);
    const cells = new Map(); // 칸 → 흔들리는지
    const mark = (point, moving) => {
      if (!FieldWorld.isTallGrass(map, point)) return;
      const key = Math.floor(point.x * map.size) + ',' + Math.floor(point.y * map.size);
      cells.set(key, cells.get(key) || moving);
    };
    mark(field.player, field.moving);
    for (const state of field.followers) if (state) mark(state, state.moving);
    for (const ball of field.balls) mark(ball, true);
    const [sx, sy] = map.grass.rect;
    const rustleFrame = reduced ? 0 : Math.floor(field.time * 10) % 4;
    for (const [key, moving] of cells) {
      const [x, y] = key.split(',').map(Number);
      const spot = tileOnScreen(view, cameraX, cameraY, x, y);
      if (!spot) continue;
      if (moving && imageReady(rustle)) {
        ctx.drawImage(rustle.image, rustleFrame * 16, 0, 16, 16, spot[0], spot[1], spot[2], spot[2]);
        continue;
      }
      const half = spot[2] / 2;
      ctx.drawImage(grassSheet.image, sx, sy + 8, 16, 8, spot[0] + grassSway(x, y, reduced) * view.scale, spot[1] + half, spot[2], half);
    }
  }
  // 볼 단추: 굴러간 만큼 그림을 90도씩 돌리고(도트가 뭉개지지 않게), 통통 튀고, 새로 나타날 때 톡 커진다.
  function placeBalls(view, sizes, insets, reduced, toScreen) {
    for (let index = 0; index < field.balls.length; index++) {
      const ball = field.balls[index];
      const target = document.querySelector('[data-field-ball="' + index + '"]');
      if (!target) continue;
      const spot = toScreen(ball);
      const sprite = fieldBallSprite(ball.gold);
      const ballSize = sprite.width * view.scale;
      const centerY = spot.y - ballSize / 2;
      // 누르는 영역이 화면(safe-area) 밖에 걸치거나 위쪽 버튼 밑에 들어간 볼은 숨겨서(카메라가 움직일 때), 잘린 단추가 보이거나
      // 버튼 대신 눌리지 않게 한다. 숨은 볼은 화면 가운데 쪽으로 굴러 다시 나온다.
      target.hidden = !ballOnScreen(view, sizes, ball, insets) || ballUnderHud(view, sizes, ball, hudRects(view));
      if (target.hidden) continue;
      // 찾는 금색 볼은 장면 전환이 걷히고 나서(greeted) 알린다.
      if (ball.gold && !ball.seen && (field.greeted || !field.hunting)) {
        ball.seen = true;
        if (field.time - field.goldSaidAt > 8) { field.goldSaidAt = field.time; fieldSay('gold'); }
      }
      // 단추 크기(--touch)는 화면마다 같아서 한 번만 잰다. 매 프레임 재면 레이아웃을 다시 계산한다.
      if (!field.ballHalf) field.ballHalf = target.offsetWidth / 2 || 26;
      const half = field.ballHalf;
      if (target.dataset.ballSize !== String(ballSize)) {
        target.dataset.ballSize = String(ballSize);
        target.style.setProperty('--ball', ballSize + 'px');
      }
      target.style.transform = 'translate(' + Math.round(spot.x - half) + 'px,' + Math.round(centerY - half) + 'px)';
      target.style.zIndex = fieldDepth(ball.y);
      const body = target.querySelector('.field-ball-body');
      const hop = reduced ? 0 : ball.water ? Math.round((Math.sin(field.time * 2.2 + index) + 1) * .75) * view.scale : Math.round(Math.abs(Math.sin(ball.roll * .5)) * 1.5) * view.scale;
      const t = ball.spawn - 1;
      const pop = reduced ? 1 : 1 + 2.7 * t * t * t + 1.7 * t * t;
      body.style.transform = 'translateY(' + (-hop) + 'px) scale(' + pop + ')';
      // 굴러간 만큼 네 장을 넘긴다(한 장 = 4분의 1바퀴). 한 장짜리 대체 그림은 90도씩 돌린다.
      const art = body.querySelector('.field-ball-art');
      const quarter = reduced ? 0 : Math.floor(ball.roll / (Math.PI / 2));
      const frameIndex = ((quarter % sprite.frames) + sprite.frames) % sprite.frames;
      const image = 'url("' + sprite.src + '")';
      if (art.style.backgroundImage !== image) art.style.backgroundImage = image;
      art.style.backgroundSize = (sprite.frames * 100) + '% 100%';
      art.style.backgroundPosition = (sprite.frames > 1 ? frameIndex / (sprite.frames - 1) * 100 : 0) + '% 0';
      art.style.transform = sprite.frames > 1 ? '' : 'rotate(' + quarter * 90 + 'deg)';
      if (target.dataset.gold !== String(ball.gold)) {
        target.dataset.gold = String(ball.gold);
        target.setAttribute('aria-label', (ball.gold ? '금색' : '빨간') + ' 몬스터볼까지 걸어가기');
      }
    }
  }
  // 출구 아치 윗부분에 갈 지역 이름(테두리 글씨, 지도와 함께 움직임). 위쪽 버튼 줄·지역 이름표에 걸리면(가로 폰에서 위 출구 앞에 서면)
  // 아치 안쪽·바로 밑으로 그만큼 내려 쓰고, 그래도 걸리거나 화면 밖이면 숨긴다.
  function placeExitNames(view, toScreen) {
    const exits = fieldMap().exits;
    const rects = hudRects(view);
    const tile = view.size / FieldWorld.SIZE;
    for (const node of document.querySelectorAll('[data-field-exit]')) {
      const spot = toScreen(exits[Number(node.dataset.fieldExit)].label);
      if (spot.x < 0 || spot.x > view.width || spot.y + tile * 2.5 < 0 || spot.y > view.height) { node.hidden = true; continue; }
      node.hidden = false;
      // 글자 크기는 바뀌지 않아 처음 한 번만 잰다(가운데 기준 반폭·반높이).
      if (!node.half) node.half = { x: node.offsetWidth / 2, y: node.offsetHeight / 2 };
      const { x: halfX, y: halfY } = node.half;
      let y = Math.max(spot.y, halfY); // 아치 윗부분이 화면 위로 나가 있으면 화면 안으로 먼저 내린다
      for (const rect of rects) {
        if (spot.x - halfX < rect.right && spot.x + halfX > rect.left && y - halfY < rect.bottom && y + halfY > rect.top) y = rect.bottom + halfY;
      }
      const lowest = spot.y + tile * 2.5 + halfY; // 아치 아래 끝 바로 밑까지(아치는 이름 자리에서 2.5칸 아래까지, 가로 폰에서 위 출구 앞)
      node.hidden = y > lowest || spot.x - halfX < 0 || spot.x + halfX > view.width || y - halfY < 0 || y + halfY > view.height;
      node.style.transform = 'translate(' + spot.x + 'px,' + Math.round(y) + 'px)';
    }
  }
  // ---------- 미니맵(2026-11-13 사용자 「미니맵, 내 위치, 몬스터볼 위치」) ----------
  // 아래 오른쪽 구석에 지도 전체를 작게: 땅·물·막힌 곳·풀숲 색(tokens.css 값)은 지역·크기가 바뀔 때만 아래 캔버스에 한 번 그리고,
  // 위 캔버스에 지금 보이는 범위(얇은 사각형)·출구(바깥을 가리키는 세모)·볼(빨강·금색 점)·트레이너(흰 점+남색 테두리)만 매 프레임 그린다.
  // 누르는 동작은 없다(밑의 볼·지도를 누를 수 있게 통과). 트레이너가 미니맵 밑으로 걸어가면 옅어진다.
  let miniDrawn = '';
  let miniColors = null;
  function miniColor(name) {
    if (!miniColors) {
      const style = getComputedStyle(document.documentElement);
      const read = (token, fallback) => style.getPropertyValue(token).trim() || fallback;
      miniColors = {
        land: read('--c-paper', '#fffdf5'), water: read('--c-blue', '#4dabf7'), blocked: read('--c-ink-soft', '#7a6a8a'), grass: read('--c-green', '#51cf66'),
        frame: read('--c-ink', '#4b3a5a'), red: read('--c-primary', '#ff6b6b'), gold: read('--c-gold', '#ffd43b'), you: read('--c-surface', '#ffffff'),
      };
    }
    return miniColors[name];
  }
  // 미니맵 위 점 자리(미니맵 캔버스 안 px): 지도 좌표 0~1 × 한 변.
  function miniPoint(point, side) { return { x: point.x * side, y: point.y * side }; }
  function drawMinimap(view, sizes, player, camera) {
    const box = document.querySelector('.field-mini');
    const base = document.querySelector('.field-mini-map'), dots = document.querySelector('.field-mini-dots');
    if (!box || !base || !dots) return;
    const map = fieldMap();
    const { ctx, width: side } = canvasContext(dots);
    // 지형: 지역·크기가 바뀔 때만
    const key = map.region + ':' + side;
    if (miniDrawn !== key) {
      const { ctx: ground } = canvasContext(base);
      ground.imageSmoothingEnabled = false;
      const cell = side / map.size;
      for (let index = 0; index < map.size * map.size; index++) {
        const x = index % map.size, y = Math.floor(index / map.size);
        ground.fillStyle = miniColor(map.water[index] && map.blocked[index] ? 'water' : map.blocked[index] ? 'blocked' : map.tall[index] ? 'grass' : 'land');
        ground.fillRect(x * cell, y * cell, cell + .5, cell + .5);
      }
      miniDrawn = key;
    }
    ctx.clearRect(0, 0, side, side);
    // 지금 보이는 범위
    ctx.strokeStyle = miniColor('frame');
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = .75;
    // 화면이 지도 밖까지 보이면 지도 안에 든 부분만
    const left = Math.max(0, camera.x), top = Math.max(0, camera.y);
    const right = Math.min(1, camera.x + view.w), bottom = Math.min(1, camera.y + view.h);
    if (right > left && bottom > top) ctx.strokeRect(left * side, top * side, (right - left) * side, (bottom - top) * side);
    ctx.globalAlpha = 1;
    // 출구: 지도 바깥(위·아래)을 가리키는 작은 세모
    ctx.fillStyle = miniColor('frame');
    for (const exit of map.exits) {
      const spot = miniPoint(exit.label, side), size = Math.max(4, side / 22), way = exit.side === 'top' ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(spot.x, spot.y + way * size);
      ctx.lineTo(spot.x - size, spot.y - way * size * .2);
      ctx.lineTo(spot.x + size, spot.y - way * size * .2);
      ctx.closePath();
      ctx.fill();
    }
    // 배: 작은 남색 네모(타고 있으면 트레이너 점 밑). 폭은 배 그림 불투명 폭(60도트 = 3.75칸)만큼, 높이는 그 0.6(36도트).
    if (field.boat) {
      const spot = miniPoint(field.boat, side), boatWidth = Math.max(6, side * 60 / (FieldWorld.SIZE * FieldWorld.TILE));
      ctx.fillStyle = miniColor('frame');
      ctx.fillRect(spot.x - boatWidth / 2, spot.y - boatWidth * .3, boatWidth, boatWidth * .6);
    }
    const dot = (point, radius, fill) => {
      const spot = miniPoint(point, side);
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = miniColor('frame');
      ctx.stroke();
    };
    const unit = Math.max(2.5, side / 36);
    for (const ball of field.balls) dot(ball, unit, miniColor(ball.gold ? 'gold' : 'red'));
    dot(field.player, unit * 1.5, miniColor('you'));
    // 트레이너가 미니맵 밑에 들어가면 옅게(미니맵 상자는 크기가 바뀔 때만 잰다).
    if (!field.miniBox || field.miniBox.key !== view.width + 'x' + view.height) {
      const rect = box.getBoundingClientRect();
      field.miniBox = { key: view.width + 'x' + view.height, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    }
    const under = player.x + sizes.tile / 2 > field.miniBox.left && player.x - sizes.tile / 2 < field.miniBox.right && player.y > field.miniBox.top && player.y - sizes.trainer < field.miniBox.bottom;
    box.classList.toggle('is-faded', under);
  }
  // 트레이너가 닿은 볼. 아이가 볼을 눌러 쫓는 중이면 그 볼만(가는 길의 다른 볼은 지나친다), 아니면 가장 가까운 볼.
  // 풀숲 만나기(2026-11-13 사용자): 만나는 칸을 걸을 때만 가끔 포켓몬이 튀어나온다(원작 방식). 그 밖은 볼에 닿을 때만.
  // 만나는 칸은 지역마다 다르다(FieldWorld.encounterAt: 풀숲·도시 꽃밭과 분수 둘레·사막 맨 모래·바다 물가).
  // 칸 종류별 확률·쉬는 칸 수는 core.js grassStep(GRASS). 나오는 포켓몬은 빨간 볼과 같은 등급 비율(encounter(false)).
  let grassOff = false; // 시험에서만 GameField.setGrassEncounters(false)
  let exitsOff = false; // 시험에서만 GameField.setExits(false)
  function grassEncounter(map, sizes, moved) {
    const kind = field.riding ? 'boat' : FieldWorld.encounterAt(map, field.player);
    if (grassOff || !moved || !kind) return false;
    const next = R.grassStep(field.grass || {}, moved / sizes.tile, Math.random, kind);
    field.grass = next;
    return next.met;
  }
  function touchedBall(view, sizes) {
    const reach = sizes.ball / 2 + sizes.tile * .3;
    const distance = ball => Math.hypot((ball.x - field.player.x) * view.size, (ball.y - field.player.y) * view.size);
    const chased = field.chase == null ? null : field.balls[field.chase];
    const candidates = chased ? [chased] : field.balls;
    const touching = candidates.filter(ball => ball.spawn >= 1 && distance(ball) < reach);
    return touching.sort((a, b) => distance(a) - distance(b))[0] || null;
  }
  // 말풍선은 트레이너 머리 위에 붙어 다니다 2.4초 뒤 사라진다.
  // 만남 「!」: 트레이너 머리 위에 잠깐(field.alertUntil 까지). 말풍선은 그동안 숨긴다.
  function placeAlert(player, sizes) {
    const mark = document.querySelector('.field-alert');
    if (!mark) return;
    const showing = field.alertUntil && field.time <= field.alertUntil;
    mark.hidden = !showing;
    // 마당과 같은 도트 감정 말풍선(Ninja Adventure 「!」)을 머리 바로 위에, 도트 크기(칸 16px 기준 배율)에 맞춰(2026-11-13 사용자).
    // 도트 배율은 지도의 1.5배를 정수로 반올림(3배 지도에서 4.5배면 도트 굵기가 들쭉날쭉해진다).
    if (showing) { mark.style.setProperty('--alert-px', String(Math.round(sizes.tile / 16 * 1.5))); mark.style.transform = 'translate(' + Math.round(player.x) + 'px,' + Math.round(player.y - sizes.trainer - 2) + 'px)'; }
  }
  // 말풍선도 위쪽 버튼·표시 아래에서 읽히도록 자리를 잡는다.
  let topHudCache = { key: '', rects: [] };
  function topHudRects(view) {
    const key = view.width + 'x' + view.height + ':' + region + ':' + playLimitStatus?.hidden;
    if (topHudCache.key === key) return topHudCache.rects;
    if (!window.getComputedStyle) return [];
    const rects = [];
    for (const node of document.querySelectorAll(FIELD_TOP_HUD)) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const box = node.getBoundingClientRect();
      if (box.width && box.height) rects.push({ left: box.left, right: box.right, bottom: box.bottom });
    }
    if (document.querySelector('.field-place')) topHudCache = { key, rects };
    return rects;
  }
  function placeBubble(player, sizes, insets = NO_INSETS, view = null) {
    if (field.alertUntil && field.time <= field.alertUntil) { const say = document.querySelector('.field-say'); if (say) say.hidden = true; return; }
    const bubble = document.querySelector('.field-say');
    if (!bubble) return;
    if (!field.say || field.time > field.say.until) { bubble.hidden = true; return; }
    bubble.hidden = false;
    // 도트 말풍선 판은 지도와 같은 도트 배율로(css/field.css --px). 판이 반 픽셀에 걸리면 9칸 이음매가 비쳐 보여서
    // 글이나 배율이 바뀔 때 너비(짝수라 가운데 꼬리 자리도 정수)·높이를 정수 px 로 고정하고, 가운데 맞춤도 정수로 한다.
    const px = sizes.tile / 16;
    const fit = field.say.line + '@' + px;
    if (bubble.dataset.fit !== fit) {
      bubble.textContent = field.say.line;
      bubble.style.setProperty('--px', String(px));
      bubble.style.width = '';
      bubble.style.height = '';
      const natural = getComputedStyle(bubble);
      const width = Math.ceil(parseFloat(natural.width));
      bubble.style.width = width + width % 2 + 'px';
      bubble.style.height = Math.ceil(parseFloat(natural.height)) + 'px';
      // 꼬리 그림(css/field.css .field-say::after)이 붙어 있으면 그 높이(5도트 중 판과 겹치는 1줄을 뺀 4도트)만큼 더 띄운다.
      const tailed = getComputedStyle(bubble, '::after').backgroundImage !== 'none';
      bubble.dataset.tail = String(tailed ? 4 * px : 0);
      bubble.dataset.fit = fit;
    }
    const width = bubble.offsetWidth;
    const left = Math.round(player.x) - Math.round(width / 2);
    // 키 낮은 가로 폰(사파리 가로 343px)에서 확대 단계를 올리면 머리 위 자리가 모자라 말풍선 윗부분이 화면 위로 잘렸다 → 화면(노치 안쪽) 위 4px 에서 멈춘다
    // (그때는 꼬리가 머리에 조금 겹친다). 말풍선과 가로로 겹치는 위쪽 버튼·지역 이름이 있으면 그 아래 4px 에서 멈춘다 — 「도감」 아래 「가방」(2026-11-14)이
    // 키 낮은 세로 화면(아이폰 SE 사파리 375×548 등) 확대 +1·+2 에서 말풍선 글을 덮었다. 가로 폰에서는 말풍선이 위쪽 것들 사이에 있어 그대로다.
    const ceiling = (view ? topHudRects(view) : []).reduce((low, box) => box.left < left + width && box.right > left ? Math.max(low, Math.round(box.bottom) + 4) : low, Math.round(insets.top) + 4);
    const top = Math.max(ceiling, Math.round(player.y - sizes.trainer - 6) - Number(bubble.dataset.tail) - bubble.offsetHeight);
    bubble.style.transform = 'translate(' + left + 'px,' + top + 'px)';
  }
  const FIELD_IDLE_S = 10;
  function guideIdle() {
    if (!field.balls.length) { fieldSay('done'); return; }
    const player = field.player;
    const distance = ball => Math.hypot(ball.x - player.x, ball.y - player.y);
    const nearest = field.balls.filter(ball => ball.spawn >= 1).sort((a, b) => distance(a) - distance(b))[0];
    window.VoiceGuide?.say('fieldIdle', { dir: nearest ? VoiceGuide.direction(nearest.x - player.x, nearest.y - player.y) : '' });
  }
  function fieldFrame(dt) {
    const canvas = document.querySelector('#field-canvas');
    const actor = document.querySelector('#field-actor');
    const overlay = document.querySelector('#field-over');
    if (!canvas || !actor || !overlay) return;
    const { ctx, width, height } = canvasContext(canvas);
    const view = fieldView(width, height);
    const sizes = actorSizes(view);
    const insets = safeInsets(width, height);
    const margin = walkMargin(view, sizes, insets);
    const map = fieldMap();
    const reduced = Boolean(motionPreference?.matches);
    const paused = !!modalRoot.firstChild || !!window.SceneFX?.active;
    // 첫 걸음 전에는 실제 캔버스 크기로 처음 구도를 다시 잡는다(창 크기와 캔버스 크기가 다를 수 있다).
    if (!field.walked && field.framed !== width + 'x' + height) frameStart(view);
    // 화면 크기가 바뀌어 가장자리 여백이 달라지면 트레이너를 걸을 수 있는 곳 안으로 되돌린다.
    const ground = field.riding ? map.waterMap : map;
    if (!FieldWorld.isWalkable(ground, field.player, margin)) Object.assign(field.player, FieldWorld.nearestWalkable(ground, field.player, margin));
    let moved = 0;
    if (!paused) {
      field.time += dt;
      field.cooldown = Math.max(0, field.cooldown - dt);
      field.hint = Math.max(0, field.hint - dt);
      if (field.marker) field.marker.age += dt;
      // 찾는 금색 볼이 보이는 필드는 첫마디로 금색 볼을 알린다(placeBalls).
      if (!field.greeted) { field.greeted = true; if (!field.hunting) fieldSay(field.balls.length ? 'enter' : 'done'); }
      moved = moveTrainer(dt, view, margin);
      if (moved) { recordTrail(view); field.walked = true; }
      // 오래 가만히 있으면 음성 안내(걸어 보자·가까운 볼이 있는 쪽). 말한 뒤 30초 동안은 다시 하지 않는다.
      field.idle = moved ? 0 : (field.idle || 0) + dt;
      if (field.idle >= FIELD_IDLE_S) { field.idle = -20; guideIdle(); }
      updateBoat();
      updateBalls(dt, view, margin, insets, sizes);
      updateDust(dt, view, moved, reduced);
      updateTracks(dt, view, moved);
    }
    if (field.riding) seatCompanions(sizes);
    else updateCompanions(paused ? 0 : dt, view, sizes, margin, insets);
    // 카메라는 부드럽게 따라가고(모션 줄이기에서는 바로), 지도 밖은 보여 주지 않는다. 도트가 흐려지지 않게 정수 px 로 옮긴다.
    followCamera(view, paused ? 0 : reduced ? 1 : Math.min(1, dt * 5));
    const cameraX = Math.round(field.camera.x * view.size), cameraY = Math.round(field.camera.y * view.size);
    const toScreen = point => ({ x: Math.round(point.x * view.size - cameraX), y: Math.round(point.y * view.size - cameraY) });
    const ready = drawGround(ctx, view, sizes, reduced, cameraX, cameraY, toScreen);
    canvas.dataset.ready = String(ready);
    const world = document.querySelector('.field-ambient-world');
    if (world) {
      const side = view.size + 'px';
      if (world.style.width !== side) { world.style.width = side; world.style.height = side; }
      world.style.transform = 'translate3d(' + (-cameraX) + 'px,' + (-cameraY) + 'px,0)';
    }
    placeBalls(view, sizes, insets, reduced, toScreen);
    placeExitNames(view, toScreen);
    drawMinimap(view, sizes, toScreen(field.player), { x: cameraX / view.size, y: cameraY / view.size });
    for (let slot = 0; slot < R.companionCapacity(S.state.caught); slot++) {
      const node = document.querySelector(slot === 0 ? '#field-companion' : `#field-companion-${slot + 1}`);
      const state = field.followers[slot];
      if (!node) continue;
      if (!state || !window.POKEMON_DETAILS) { node.hidden = true; continue; }
      placeCompanion(node, state.id, toScreen(state), { direction: state.direction, moving: state.moving, scale: sizes.companion, extent: sizes.tile, line: sizes.companionLine });
      node.style.zIndex = fieldDepth(state.y);
      seatClip(node, state, toScreen, view);
    }
    canvas.dataset.direction = field.player.direction || 'front';
    const actorContext = canvasContext(actor).ctx;
    actorContext.clearRect(0, 0, width, height);
    const player = toScreen(field.player);
    // 배는 바닥 캔버스에 그린다(drawGround — 물길 위, 탄 동행 아래).
    if (field.riding) {
      // 배 위에 앉은 모습: 트레이너를 가운데 칸 앞 테두리까지 내려 그리고 가림 줄 아래(발밑)는 가린다(동행과 같은 SIT_DOTS·RIM_DOTS).
      actorContext.save();
      actorContext.beginPath();
      actorContext.rect(0, 0, width, player.y + RIM_DOTS * view.scale);
      actorContext.clip();
      drawPlayer(actorContext, player.x, player.y + SIT_DOTS * view.scale, view.scale, false, field.time, field.player.direction, canvas);
      actorContext.restore();
    } else drawPlayer(actorContext, player.x, player.y, view.scale, field.moving, field.time, field.player.direction, canvas);
    drawOver(canvasContext(overlay).ctx, view, reduced, cameraX, cameraY);
    placeBubble(player, sizes, insets, view);
    placeAlert(player, sizes);
    field.last = { view, sizes, margin, cameraX, cameraY };
    if (paused || field.cooldown) return;
    const exit = FieldWorld.exitAt(map, field.player);
    if (exit && !exitsOff) { leaveBy(exit); return; }
    const touched = touchedBall(view, sizes);
    if (!touched) {
      if (grassEncounter(map, sizes, moved)) {
        field.target = null; field.chase = null; field.drag = null; field.cooldown = 2;
        // 배 위에서 만나면 물 타입(열린 물 타입이 없으면 지역 전체)
        encounter(false, null, field.riding ? chooseEncounter(false, ['water']) : null);
      }
      return;
    }
    const gold = touched.gold;
    // 다시 나타나는 볼은 지도 어딘가 트레이너·다른 볼과 먼 곳에 둔다(찾아다니는 재미).
    // 다만 화면에 보이는 볼이 하나도 없으면 이 볼은 지금 화면 안에 둔다(폰은 볼이 둘뿐이라 빈 들판에서 헤매지 않게).
    // 찾는 중(field.hunting)에는 색을 그대로 둔다: 금색 하나, 나머지 빨간색.
    if (!field.hunting) touched.gold = Math.random() < goldChance();
    const othersVisible = field.balls.some(ball => ball !== touched && ballOnScreen(view, sizes, ball, insets));
    if (othersVisible || touched.water) placeBallOnMap(touched, view, margin, sizes);
    else placeBall(touched, view, margin, insets, sizes);
    field.target = null;
    field.chase = null;
    field.drag = null;
    field.cooldown = 2;
    encounter(gold);
  }
  // 동행: 외부 원본 픽셀 걷기 시트(4방향)를 발(foot, 화면 px)에 맞춰 정수배로 그린다. 시트가 없거나 깨지면 PokeAPI 3D 그림으로 대신한다.
  function placeCompanion(node, id, foot, pose) {
    const data = window.FIELD_SPRITES?.[id];
    const reduced = Boolean(motionPreference?.matches);
    // 걷기·서 있기 그림 묶음이 따로라, 걷기 시작할 때 걷기 묶음이 아직 안 왔으면 다른 묶음(서 있기)으로 그린다.
    // 둘 다 불러오는 중이면 직전 도트 그림을 그대로 두고, 3D 그림은 도트 그림이 정말 깨졌을 때만 쓴다(걷다가 3D 피카츄가 보이던 버그, 2026-11-13).
    const sheetReady = (frame, loaded) => frame && loaded && !loaded.failed && loaded.image.complete &&
      loaded.image.naturalWidth === frame.width * frame.columns && loaded.image.naturalHeight === frame.height * frame.rows;
    const candidates = [pose.moving, !pose.moving].map(moving => CompanionView.animationFor(data, pose.direction, moving, field.time, reduced)).filter(Boolean);
    const loadedOf = frame => spriteImage(frame.src);
    const frame = candidates.find(candidate => sheetReady(candidate, loadedOf(candidate))) || null;
    const ready = Boolean(frame);
    const stillLoading = !ready && candidates.some(candidate => !loadedOf(candidate).failed);
    node.hidden = false;
    node.dataset.direction = pose.direction;
    node.dataset.pokemonId = String(id);
    node.setAttribute('aria-label', POKEMON.find(pokemon => pokemon.id === id)?.name || '동행 포켓몬');
    if (stillLoading) {
      if (node.dataset.spriteKind !== 'pixel') { node.hidden = true; return; }
      const draw = companionShape(id, pose.scale, pose.extent, pose.line).draw;
      node.style.transform = 'translate(' + Math.round(foot.x + draw.left) + 'px,' + Math.round(foot.y + draw.top) + 'px)';
      return;
    }
    if (ready) {
      // 같은 포켓몬의 Walk/Idle·각 프레임에 같은 배율을 써서 크기가 출렁이지 않게 한다.
      // 칸 전체가 아니라 모든 프레임의 그림 경계를 합친 사각형(shape.draw)만큼만 보여 줘서, 빈 여백이 다른 그림·버튼 위에 걸치지 않게 한다.
      const shape = companionShape(id, pose.scale, pose.extent, pose.line);
      const scale = shape.scale;
      const draw = shape.draw;
      const pixelWidth = frame.width * scale;
      const pixelHeight = frame.height * scale;
      // 피카츄의 긴 꼬리는 발의 가로 중심과 몸통 중심을 다르게 만든다. 세로 접지는 원래 ground를 유지한다.
      const anchorX = id === 25 && frame.body ? frame.body[0] : frame.ground[0];
      node.style.width = (draw.right - draw.left) + 'px';
      node.style.height = (draw.bottom - draw.top) + 'px';
      node.style.backgroundImage = 'url("' + loadedOf(frame).image.src + '")';
      node.style.backgroundRepeat = 'no-repeat';
      node.style.backgroundSize = (pixelWidth * frame.columns) + 'px ' + (pixelHeight * frame.rows) + 'px';
      node.style.backgroundPosition = (-frame.column * pixelWidth - (anchorX * scale + draw.left)) + 'px ' + (-frame.row * pixelHeight - (frame.ground[1] * scale + draw.top)) + 'px';
      node.style.imageRendering = 'pixelated';
      node.style.transform = 'translate(' + Math.round(foot.x + draw.left) + 'px,' + Math.round(foot.y + draw.top) + 'px)';
      node.dataset.spriteKind = 'pixel';
      node.dataset.spriteSource = frame.src;
      node.dataset.spriteRow = String(frame.row);
      node.dataset.spriteFrame = String(frame.column);
      node.dataset.spriteMode = frame.mode;
      node.dataset.spriteView = pose.direction;
      return;
    }
    // 로딩 중·유실·손상된 픽셀 시트는 현재 PokeAPI 3D 그림으로 대체한다.
    const view = CompanionView.spriteFor({ id }, pose.direction);
    let source = view.url || pokemonImage({ id });
    if (source && spriteImage(source).failed) source = pokemonImage({ id });
    if (!source || spriteImage(source).failed) {
      node.hidden = true;
      return;
    }
    const box = pose.extent;
    const bob = pose.moving && !reduced ? Math.sin(field.time * 11) * 3 : 0;
    node.style.width = box + 'px';
    node.style.height = box + 'px';
    node.style.backgroundImage = 'url("' + spriteImage(source).image.src + '")';
    node.style.backgroundRepeat = 'no-repeat';
    node.style.backgroundSize = 'contain';
    node.style.backgroundPosition = 'center bottom';
    node.style.imageRendering = 'auto';
    node.style.transform = 'translate(' + (foot.x - box / 2) + 'px,' + (foot.y - box + bob) + 'px) scaleX(' + (view.mirror ? -1 : 1) + ')';
    node.dataset.spriteKind = 'fallback';
    node.dataset.spriteSource = source;
    node.dataset.spriteMode = 'fallback';
    node.dataset.spriteView = view.view;
    delete node.dataset.spriteRow;
    delete node.dataset.spriteFrame;
  }
  // 동행 그림의 배율과 발 기준 사각형(px). 걷기·쉬기 모든 프레임의 그림 경계를 합쳐 한 배율로 키운다(같은 포켓몬은 늘 같은 배율).
  // 필드 동행은 키와 상관없이 모두 같은 크기(2026-11-14 사용자 「여긴 크기 비례하지말고 다 같은 크기로해」, 키 비례는 배틀만):
  // 선 높이(장면별 그림 높이의 중앙값)가 지도 배율로 COMPANION_BODY_DOTS 도트가 되게, 트레이너(몸 21도트)보다 살짝 작게.
  // 폭은 재지 않는다 — 폭·높이 중 큰 쪽으로 재던 때는 날개를 편 폭(파이어 61도트, 높이 45)에 맞춰 줄여 날개 큰 포켓몬만 작았다
  // (2026-12-13 「파이어는 픽셀이 왜 이렇게 작아?」, docs/qa/pixel-pokemon-size). 가장 큰 장면 대신 중앙값을 쓰는 건 땅 파는 장면(디그다)
  // 한 장 때문에 몸이 작아지지 않게.
  // 배율은 기기 배율 단위(3배 폰은 1/3)로만 골라 도트 한 칸이 기기 픽셀 정수 개로 고르게 그려지고, 1배 아래로는 내려가지 않는다.
  // line(px)은 선 높이 목표. 비우면 COMPANION_BODY_DOTS × 지도 배율, 세로 폰에서 그보다 낮춰도(fittedCompanionLine) 1.14.0 때 배율(floor) 밑으로는 안 간다.
  // 픽셀 시트가 없으면 3D 대체 그림 크기 extent(px) 정사각.
  const COMPANION_BODY_DOTS = 19;
  // 걷기·쉬기 모든 장면 그림 경계의 중앙값(도트). index 2 는 폭, 3 은 높이.
  function medianBound(data, index) {
    const values = [];
    for (const motion of [data?.walk, data?.idle]) {
      for (const row of Array.isArray(motion?.frameGeometry) ? motion.frameGeometry : []) {
        for (const geometry of Array.isArray(row) ? row : []) if (Number.isFinite(geometry?.bounds?.[index])) values.push(geometry.bounds[index]);
      }
    }
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] || 0;
  }
  const companionShapes = new Map();
  function companionShape(id, scale, extent, line) {
    const steps = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const key = id + ':' + scale + ':' + extent + ':' + steps + ':' + (line || '');
    if (companionShapes.has(key)) return companionShapes.get(key);
    const data = window.FIELD_SPRITES?.[id];
    let widest = 0, tallest = 0;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const motion of [data?.walk, data?.idle]) {
      const rows = Array.isArray(motion?.frameGeometry) ? motion.frameGeometry : [];
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        for (const geometry of row) {
          const bounds = geometry?.bounds;
          if (!Array.isArray(bounds) || !bounds.every(Number.isFinite)) continue;
          const ground = Array.isArray(geometry.ground) ? geometry.ground : [motion.frameWidth / 2, motion.frameHeight * .8];
          const anchorX = id === 25 && Array.isArray(geometry.body) && Number.isFinite(geometry.body[0]) ? geometry.body[0] : ground[0];
          widest = Math.max(widest, bounds[2]);
          tallest = Math.max(tallest, bounds[3]);
          left = Math.min(left, bounds[0] - anchorX);
          right = Math.max(right, bounds[0] + bounds[2] - anchorX);
          top = Math.min(top, bounds[1] - ground[1]);
          bottom = Math.max(bottom, bounds[1] + bounds[3] - ground[1]);
        }
      }
    }
    let shape;
    if (widest && tallest) {
      const mapScale = Math.max(1, Math.round(scale));
      const full = COMPANION_BODY_DOTS * mapScale;
      const target = line && line < full ? line : full;
      // floor: 1.14.0 때 배율(그림 높이 대신 폭·높이 중 큰 쪽으로 재고 1배 아래로 안 내림). 좁은 화면에서 낮춰도 이 밑으로는 안 간다.
      const floor = Math.max(1, Math.round(full / Math.max(medianBound(data, 2), medianBound(data, 3)) * steps) / steps);
      const whole = Math.max(floor, Math.round(target / medianBound(data, 3) * steps) / steps);
      // 몸통 상자: 가로는 장면별 그림 폭의 중앙값을 발 가운데에 둔 폭, 세로는 모든 장면을 합친 범위. 끈 길이·발밑 겹침
      // (updateCompanions)은 이 상자로 잰다. 모든 장면을 합친 폭은 옆모습 꼬리까지 들어가(피카츄 40도트, 중앙값 23) 끈이 길어지고
      // 세로 폰에서 옆으로 걸으면 둘째 동행이 화면 밖으로 밀려났다(2026-11-13). 꼬리·귀가 옆 동행과 조금 겹쳐 그려지는 건 괜찮다.
      // 앞모습 폭만 쓰면 롱스톤(앞 24·옆 79도트)처럼 옆으로 긴 포켓몬이 앞 동행을 덮어 중앙값을 쓴다.
      const half = medianBound(data, 2) / 2;
      // left·right·top·bottom 은 몸통 상자, draw 는 그림을 자르지 않게 모든 장면을 합친 상자(placeCompanion 이 그 크기로 그린다).
      shape = { scale: whole, floor, left: -half * whole, right: half * whole, top: top * whole, bottom: bottom * whole,
        draw: { left: left * whole, right: right * whole, top: top * whole, bottom: bottom * whole } };
    } else {
      // 픽셀 시트 정보가 없으면 3D 대체 그림 크기(extent 정사각, 발이 아래 끝).
      const square = { left: -extent / 2, right: extent / 2, top: -extent, bottom: 0 };
      shape = { scale: 1, floor: 1, ...square, draw: square };
    }
    companionShapes.set(key, shape);
    return shape;
  }

  function frame(time) {
    const dt = Math.min((time - previousTime) / 1000, .05);
    previousTime = time;
    checkpointPlayTime();
    enforcePlayLimit();
    if (screen === 'field' && field && !document.hidden) fieldFrame(dt);
    requestAnimationFrame(frame);
  }
  // 점검용 읽기 전용 상태: 브라우저 시험이 화면 좌표로 겹침·걸을 수 있는 범위·지도 여백을 잰다.
  window.GameField = Object.freeze({
    // 시험용: 볼을 찾아가는 시험이 풀숲 만남에 끼어들리지 않게 끈다.
    setGrassEncounters(on) { grassOff = !on; },
    // 시험용: 지도 네 귀퉁이까지 걷는 시험이 출구로 다른 지역에 넘어가지 않게 끈다.
    setExits(on) { exitsOff = !on; },
    // 미니맵 지형 색(tokens 값) — 시험이 캔버스 픽셀을 이 색과 비교한다.
    miniColor,
    snapshot() {
      if (screen !== 'field' || !field?.last) return null;
      const { view, sizes, margin, cameraX, cameraY } = field.last;
      const map = fieldMap();
      const toScreen = point => ({ x: point.x * view.size - cameraX, y: point.y * view.size - cameraY });
      const screenBox = box => ({ left: box.left - cameraX, right: box.right - cameraX, top: box.top - cameraY, bottom: box.bottom - cameraY });
      return {
        region, size: view.size, scale: view.scale, width: view.width, height: view.height, camera: { x: cameraX, y: cameraY }, sizes,
        ready: document.querySelector('#field-canvas')?.dataset.ready === 'true', say: field.say && field.time <= field.say.until ? field.say.line : null,
        player: { ...toScreen(field.player), walkable: field.riding ? FieldWorld.isSailable(map, field.player, margin) : FieldWorld.isWalkable(map, field.player, margin), direction: field.player.direction, moving: field.moving },
        trainerBox: screenBox(trainerBox(field.player, sizes, view.size)), footTiles: { trainer: TRAINER_FOOT_TILES, companion: COMPANION_FOOT_TILES },
        companions: field.followers.filter(Boolean).map(state => ({ id: state.id, direction: state.direction, moving: state.moving, stepping: Boolean(state.side), scale: state.shape.scale, ...toScreen(state), box: screenBox(shapeBox(state.shape, state, view.size)), drawn: screenBox(shapeBox(state.shape.draw, state, view.size)) })),
        balls: field.balls.map(ball => ({ ...toScreen(ball), gold: ball.gold, water: Boolean(ball.water), spawn: ball.spawn, walkable: FieldWorld.isWalkable(ball.water ? map.openWaterMap : map, ball, margin), exit: Boolean(FieldWorld.exitAt(map, ball)) })),
        // 배: 화면 자리·방향, 타고 있는지, 트레이너에서 몸통까지(칸)·다시 탈 준비·배를 눌러 걸어가는 중인지
        riding: field.riding, boat: field.boat ? { ...toScreen(field.boat), direction: field.boat.direction, cell: field.boat.cell || null, gap: FieldWorld.boatGap(field.boat, field.player), ready: field.boatReady, call: Boolean(field.boatCall) } : null,
        // 발자국(바닥 종류·나이)과 물거품 개수
        tracks: { prints: (field.tracks?.prints || []).map(mark => ({ kind: mark.kind, age: mark.age })), wake: field.tracks?.wake.length || 0 },
        // 출구: 출구 칸 가운데(화면 px)·갈 지역·이름표, 트레이너가 지금 선 출구(전환 직전에만)
        exits: map.exits.map(exit => ({ side: exit.side, to: exit.to, cells: exit.cells.map(([x, y]) => toScreen({ x: (x + .5) / map.size, y: (y + .5) / map.size })), label: toScreen(exit.label) })),
        // 확대 단계와 미니맵(점 캔버스의 화면 자리·한 변 px, 옅어졌는지)
        zoom: fieldZoom,
        mini: (() => {
          const node = document.querySelector('.field-mini-dots');
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { left: box.left, top: box.top, size: box.width, faded: document.querySelector('.field-mini').classList.contains('is-faded') };
        })(),
      };
    },
  });
  title();
  musicForScreen();
  requestAnimationFrame(frame);
  // 오늘 비밀번호로 열었거나 1시간 안에 쓴 수첩이면 S.init 이 이어서 연다(다시 불러온 페이지).
  void S.init().then(()=>{booted=true;if(S.user&&sessionLocked&&screen==='title'){sessionLocked=false;render();musicForScreen();return;}updateHeader();if(screen==='title')title();});
})();
