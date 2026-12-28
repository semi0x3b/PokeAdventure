(function (root) {
  'use strict';
  let lastKey = null;
  let generation = 0;
  let activeAudio = null;
  let activeUtterance = null;
  let completion = null;
  function completeReading(success) {
    const done = completion;
    completion = null;
    done?.(success);
  }
  let voices = [];
  const LETTERS = ['에이', '비', '씨', '디', '이', '에프', '지', '에이치', '아이', '제이', '케이', '엘', '엠', '엔', '오', '피', '큐', '아르', '에스', '티', '유', '브이', '더블유', '엑스', '와이', '제트'];

  function hasSpeech() {
    return !!root.speechSynthesis && typeof root.speechSynthesis.speak === 'function' && typeof root.SpeechSynthesisUtterance === 'function';
  }
  function refreshVoices() {
    try { voices = hasSpeech() && root.speechSynthesis.getVoices ? root.speechSynthesis.getVoices() : []; }
    catch { voices = []; }
  }
  // 맥·아이폰·아이패드에는 옛 기계음(Eloquence: Eddy·Flo·Reed 등)도 ko-KR·en-* 로 들어 있고 이름순으로 유나보다 앞이다. 다른 목소리가 없을 때만 쓴다(1.21.3).
  const ROBOT_VOICES = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i;
  const robotic = voice => /eloquence/i.test(voice.voiceURI || '') || ROBOT_VOICES.test(voice.name || '');
  // 부모가 기기에 받아 둔 좋은 목소리(프리미엄 → 고품질)를 브라우저가 알려 주면 먼저 쓴다. 나머지 차례는 기기가 준 그대로.
  function quality(voice) {
    const label = `${voice.name || ''} ${voice.voiceURI || ''}`;
    return robotic(voice) ? -1 : /premium|프리미엄/i.test(label) ? 2 : /enhanced|향상|고품질/i.test(label) ? 1 : 0;
  }
  function best(list) {
    const top = Math.max(...list.map(quality));
    return list.filter(voice => quality(voice) === top);
  }
  function koreanVoice() {
    refreshVoices();
    const korean = best(voices.filter(voice => /^ko(?:-|$)/i.test(voice.lang || '')));
    return korean.find(voice => voice.localService && /^ko-KR$/i.test(voice.lang)) ||
      korean.find(voice => voice.localService) || korean.find(voice => /^ko-KR$/i.test(voice.lang)) || korean[0] || null;
  }
  // 영어 음성(en-*): 영어 영역의 낱말·문장만 이 목소리로 읽는다(js/narration.js speak). 없으면 null — 영어 듣기 문제는 내지 않는다(game.js canListen).
  // 맥·아이폰 목록에는 장난 목소리(Albert·Bad News·Bubbles 등, 이름순으로 앞에 옴)도 en-US 로 섞여 있어 빼고, 기본 목소리를 먼저 고른다
  // (2026-11-30 Aside 맥 크롬에서 첫 en-US 가 Albert 였다).
  const NOVELTY_VOICES = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Good News|Hysterical|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Ralph|Kathy|Princess)\b/i;
  // 앞에 있을수록 먼저(미국 영어 기본 목소리 → 다른 영어권 기본 목소리).
  const PREFERRED_ENGLISH = ['Samantha', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Zira', 'Karen', 'Daniel', 'Moira', 'Tessa'];
  function englishVoice() {
    refreshVoices();
    const english = voices.filter(voice => /^en(?:-|$)/i.test(voice.lang || '') && !NOVELTY_VOICES.test(voice.name || '') && !robotic(voice));
    const preferred = PREFERRED_ENGLISH.map(name => best(english.filter(voice => String(voice.name || '').startsWith(name)))[0]).find(Boolean);
    return preferred || english.find(voice => voice.localService && /^en-US$/i.test(voice.lang)) ||
      english.find(voice => /^en-US$/i.test(voice.lang)) || english.find(voice => voice.localService) || english[0] || null;
  }
  const letterName = letter => LETTERS[letter.toUpperCase().charCodeAt(0) - 65];
  // 영어 영역 글을 [한국어, 영어] 조각으로 나눈다. 글자 하나(‘A’·‘C, D’)는 지금처럼 한국어 이름(에이·씨)으로 읽고,
  // 두 글자 넘는 낱말·문장(‘apple’·‘I like apples.’)만 영어 음성으로 읽는다.
  // 따옴표(’)는 낱말 안(Let’s)에서만 영어로 친다. 닫는 따옴표(‘cat’)까지 영어 음성에 넘기지 않는다(1.8.0).
  const ENGLISH_RUN = /[A-Za-z](?:[A-Za-z]|['’](?=[A-Za-z]))*(?:[ ,-]+[A-Za-z](?:[A-Za-z]|['’](?=[A-Za-z]))*)*[.!?]?/g;
  function languageParts(text) {
    const parts = [];
    const push = (value, english) => {
      if (!value.trim()) return;
      const last = parts[parts.length - 1];
      if (last && last.english === english) last.text += value;
      else parts.push({ text: value, english });
    };
    let index = 0;
    for (const match of text.matchAll(ENGLISH_RUN)) {
      push(text.slice(index, match.index), false);
      const words = match[0].match(/[A-Za-z'’]+/g);
      if (words.every(word => word.length === 1)) push(match[0].replace(/[A-Za-z]/g, letterName), false);
      else push(match[0], true);
      index = match.index + match[0].length;
    }
    push(text.slice(index), false);
    // 문장 부호만 남은 한국어 조각(‘’ 등)은 읽을 것이 없다.
    return parts.filter(part => part.english || /[\p{L}\p{N}]/u.test(part.text));
  }
  function clean(text, area) {
    let value = String(text == null ? '' : text)
      .replace(/♀/g, ' 암컷').replace(/♂/g, ' 수컷')
      .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\p{Regional_Indicator}]/gu, ' ')
      .replace(/[\uFE0F\u200D\u20E3]/gu, ' ')
      // 빈칸 표시(‘3 + □ = 5’·‘A, □, C’·‘나비가 □ 날아요’)는 기호 이름 대신 「빈칸」으로 읽는다.
      .replace(/□/g, ' 빈칸 ')
      // 순서 보기(‘3 → 2 → 1’)는 화살표 이름 대신 쉼표로 끊어 읽는다.
      .replace(/\s*→\s*/g, ', ');
    if (area === 'math') {
      // 길이 단위(자로 재기, 2026-12-13): 「cm」은 「센티미터」로 읽는다.
      value = value.replace(/cm/g, '센티미터');
      value = value.replace(/[=＝]\s*[?？](?=\s*$)/g, ' 은 얼마일까요?')
        .replace(/[?？](?=\s*[+＋−–=＝-])/g, '빈칸')
        .replace(/[+＋]/g, ' 더하기 ').replace(/[−–-]/g, ' 빼기 ').replace(/×/g, ' 곱하기 ').replace(/[=＝]/g, ' 은 ');
    }
    // 영어 음성이 없으면 글자 하나를 한국어 이름으로(있으면 languageParts 가 나눠 읽는다).
    if (area === 'english' && !englishVoice()) value = value.replace(/\b[A-Za-z]\b/g, letterName);
    // 짧은 명령형이 ‘팔로 자’처럼 뭉개지는 것을 줄인다. 화면의 보기 글은 그대로 둔다.
    return value.replace(/발로\s+차(?=[.!?]|$)/gu, '발로 찬다').replace(/\s+/g, ' ').trim();
  }
  // 보기 번호는 한자어 수 한글로 읽는다(2026-11-15 사용자 「보기 읽을때 번호를 한번이라고 하는게 일번이라고 해야함」 — 엔진이 「1번」을 「한 번」으로 읽었다).
  // 화면의 번호(.gb-answer-no)는 그대로 숫자 1~4.
  const OPTION_NUMBERS = ['일', '이', '삼', '사'];
  function textFor(question) {
    // 읽는 문장(question.spoken, js/data/questions.js add): 화면 글의 기호를 말로 바꾼 문장. 없으면(안내·대사 읽기) 화면 글을 다듬어 읽는다.
    const prompt = clean(question.spoken ?? question.prompt, question.area);
    // silentOptions(js/data/questions.js add): 보기를 소리로 들으면 답이 드러나는 문제(자음·모음·알파벳·글자·그림 고르기 등)는 질문만 읽는다.
    const choices = Array.isArray(question.options) && !question.silentOptions ? question.options.slice(0, 4) : [];
    const parts = prompt ? [prompt] : [];
    // 듣기 문제(question.listen): 질문 뒤에 들을 말을 읽는다. 영어는 영어 음성, 한글(1.10.0)은 한국어 음성으로.
    // 그 음성이 없으면 듣기 문제를 내지 않고(game.js canListen), 고른 뒤에 못 들려주게 됐으면 화면에 글자로 보이므로 읽지 않는다.
    // 들을 말을 가린 문제(화면 글에 ○, js/data/questions.js HIDDEN)는 읽는 문장에 그 말이 이미 들어 있어 한 번 더 읽지 않는다.
    const heardInPrompt = String(question.prompt).includes('○');
    if (question.listen && !heardInPrompt && (question.area === 'english' ? englishVoice() : koreanVoice())) parts.push(String(question.listen));
    if (choices.length) parts.push('보기를 들어 보세요.');
    choices.forEach((choice, index) => parts.push(`${OPTION_NUMBERS[index]}번. ${clean(choice, question.area) || '그림 보기'}.`));
    // 그림 이모지와 따라쓰기용 큰 글자는 본문과 중복해서 읽지 않는다.
    return parts.join(' ');
  }
  function stopAudio() {
    const audio = activeAudio;
    activeAudio = null;
    if (!audio) return;
    audio.onerror = null;
    audio.onended = null;
    try { audio.pause(); } catch { /* 이미 끝난 음원 */ }
    try { audio.removeAttribute('src'); audio.load(); } catch { /* 재생 자원 해제 불가 */ }
  }
  function stop() {
    completeReading(false);
    generation++;
    stopAudio();
    activeUtterance = null;
    waiting = false;
    try { if (root.speechSynthesis && root.speechSynthesis.cancel) root.speechSynthesis.cancel(); } catch { /* 지원하지 않는 기기 */ }
  }
  function cancel() { stop(); lastKey = null; }
  const SPEAK_DELAY_MS = 80, SPEAK_RETRY_MS = 1500;
  // 늦춰 읽기를 기다리는 동안(엔진에 넘기기 전)도 「읽는 중」으로 친다(음성 안내가 끼어들지 않게).
  let waiting = false;
  // 영어 영역은 영어 음성이 있을 때 한국어·영어 조각을 차례로 읽는다(조각마다 목소리를 바꿔 한 번씩 speak).
  function speak(text, token, area) {
    const english = area === 'english' && englishVoice();
    return speakParts(english ? languageParts(text) : [{ text, english: false }], 0, token);
  }
  function speakParts(parts, index, token) {
    const part = parts[index];
    if (!hasSpeech() || !part || !part.text || token !== generation) return false;
    try {
      const utterance = new root.SpeechSynthesisUtterance(part.text);
      utterance.lang = part.english ? 'en-US' : 'ko-KR';
      // 영어는 조금 더 천천히(아이가 따라 듣게).
      utterance.rate = part.english ? 0.8 : 0.9;
      utterance.pitch = 1;
      utterance.volume = 1;
      const voice = part.english ? englishVoice() : koreanVoice();
      if (voice) utterance.voice = voice;
      activeUtterance = utterance;
      const finish = success => {
        if (token !== generation || activeUtterance !== utterance) return;
        activeUtterance = null;
        if (success && index + 1 < parts.length && speakParts(parts, index + 1, token)) return;
        completeReading(success);
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      // 크롬(특히 안드로이드)은 cancel() 바로 뒤에 speak() 하면 새 읽기를 버리는 일이 있어 잠깐(80ms) 뒤에 읽고,
      // 1.5초 안에 읽기가 시작되지 않으면(엔진이 멈춘 상태) 한 번 끊고 다시 읽는다(2026-11-13 사용자: 문제를 갑자기 안 읽어 준다).
      let started = false;
      utterance.onstart = function () { started = true; };
      waiting = true;
      const say = () => {
        waiting = false;
        if (token !== generation || activeUtterance !== utterance) return;
        try {
          if (root.speechSynthesis.paused && root.speechSynthesis.resume) root.speechSynthesis.resume();
          root.speechSynthesis.speak(utterance);
        } catch { /* 엔진 오류 — 다음 읽기에서 다시 */ }
      };
      // 타이머가 없는 곳(단위 시험 환경)에서는 바로 읽는다.
      if (typeof root.setTimeout !== 'function') { say(); return true; }
      root.setTimeout(say, SPEAK_DELAY_MS);
      root.setTimeout(() => {
        // 시작 신호가 없어도 엔진이 말하는 중이면 그대로 둔다(onstart 를 안 보내는 엔진도 있다).
        if (started || root.speechSynthesis.speaking || token !== generation || activeUtterance !== utterance) return;
        try { root.speechSynthesis.cancel(); } catch { /* 지원하지 않는 기기 */ }
        waiting = true;
        root.setTimeout(say, SPEAK_DELAY_MS);
      }, SPEAK_RETRY_MS);
      return true;
    } catch { activeUtterance = null; return false; }
  }
  function read(question, options) {
    const { repeat = false, enabled = true, onComplete = null } = options || {};
    if (!enabled) { cancel(); return false; }
    if (!question || typeof question !== 'object') return false;
    const key = question.id == null ? JSON.stringify([question.prompt, question.options, question.audio]) : String(question.id);
    if (!repeat && key === lastKey) return false;
    const hasAudio = typeof question.audio === 'string' && question.audio.trim() && typeof root.Audio === 'function';
    if (!hasAudio && !hasSpeech()) return false;
    const text = textFor(question);
    stop();
    completion = onComplete;
    const token = generation;
    lastKey = key;

    if (hasAudio) {
      let usedFallback = false;
      function fallback() {
        if (usedFallback || token !== generation) return;
        usedFallback = true;
        stopAudio();
        if (!speak(text, token, question.area)) { lastKey = null; completeReading(false); }
      }
      try {
        const audio = new root.Audio(question.audio);
        activeAudio = audio;
        audio.preload = 'auto';
        audio.onerror = fallback;
        audio.onended = function () { if (token === generation && activeAudio === audio) { activeAudio = null; completeReading(true); } };
        const playing = audio.play();
        if (playing && playing.catch) playing.catch(fallback);
        return true;
      } catch { fallback(); return hasSpeech(); }
    }
    const started = speak(text, token, question.area);
    if (!started) { lastKey = null; completeReading(false); }
    return started;
  }

  function readAndWait(question, options = {}) {
    return new Promise(resolve => {
      let done = false, token;
      const finish = success => {
        if (done) return;
        done = true;
        root.clearTimeout(timer);
        resolve(success);
      };
      // onend를 보내지 않는 엔진에서도 배틀이 멈추지 않게 한다.
      const timer = root.setTimeout(() => {
        if (token === generation) cancel();
        finish(false);
      }, 12000);
      const started = read(question, { ...options, onComplete: finish });
      token = generation;
      if (!started) finish(false);
    });
  }

  refreshVoices();
  // iPhone·iPad 는 첫 음성을 사람이 누른 그 순간 안에서 시작해야 소리가 열린다. 첫 누름 때 소리 없는 짧은 읽기로 미리 열어 두면
  // 뒤의 문제 읽기(늦춰 읽기·연출 뒤 읽기)도 소리가 난다(2026-11-13 사용자: 문제를 갑자기 안 읽어 준다).
  function unlockSpeech() {
    for (const type of ['pointerdown', 'touchend', 'keydown']) root.removeEventListener?.(type, unlockSpeech, true);
    if (!hasSpeech()) return;
    try {
      const silent = new root.SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      root.speechSynthesis.speak(silent);
    } catch { /* 지원하지 않는 기기 */ }
  }
  for (const type of ['pointerdown', 'touchend', 'keydown']) root.addEventListener?.(type, unlockSpeech, { capture: true, once: true });
  if (root.speechSynthesis && root.speechSynthesis.addEventListener) root.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
  // voice·clean·speaking: 음성 안내(js/voice-guide.js)가 같은 목소리·같은 글 다듬기를 쓰고, 문제를 읽는 동안에는 끼어들지 않게 한다.
  root.Narration = Object.freeze({
    read, readAndWait, cancel, voice: koreanVoice, englishVoice, clean, languageParts, textFor,
    get speaking() { return Boolean(activeAudio || (activeUtterance && hasSpeech() && (waiting || root.speechSynthesis.speaking || root.speechSynthesis.pending))); },
    get supported() { return hasSpeech() || typeof root.Audio === 'function'; }
  });
})(window);
