import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
function load(){
 const players=[],calls=[],handlers=new Map();
 class Audio {constructor(){this.paused=true;this.currentTime=0;players.push(this);}setAttribute(){}pause(){this.paused=true;}play(){this.paused=false;calls.push(this.src);return this.src==='blob:broken'?Promise.reject(Error('decode')):Promise.resolve();}}
 let resolve;
 const assets={playableCry(id,primary=true){return primary?new Promise(done=>{resolve=done;}):Promise.resolve('https://play.pokemonshowdown.com/audio/cries/pikachu.mp3');}};
 const window={PokemonAssets:assets,addEventListener(name,fn){handlers.set(name,fn);}};
 vm.runInNewContext(fs.readFileSync(new URL('../js/audio.js',import.meta.url),'utf8'),{window,Audio,document:{hidden:false,addEventListener(){}},navigator:{},setTimeout,clearTimeout,fetch:async()=>{throw Error('not used');}});
 return {sfx:window.Sfx,players,calls,finish:source=>resolve(source)};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('울음 디코딩 실패는 MP3로 한 번 복구한다',async()=>{const a=load();a.sfx.setOn(true);a.sfx.cry(25);a.finish('blob:broken');await tick();await tick();assert.deepEqual(a.calls,['blob:broken','https://play.pokemonshowdown.com/audio/cries/pikachu.mp3']);});
test('늦게 받은 울음은 소리를 끈 뒤 되살아나지 않는다',async()=>{const a=load();a.sfx.setOn(true);a.sfx.cry(25);a.sfx.setOn(false);a.finish('blob:ready');await tick();assert.equal(a.calls.length,0);});

const TITLE = '1-adventure-begin.mp3';
const FOREST = '5-peaceful.mp3';

function musicHarness() {
  const handlers = new Map();
  const requests = [], decodes = [], starts = [];
  const userActivation = { isActive: false };
  const context = new class extends EventTarget {
    state = 'suspended';
    currentTime = 0;
    destination = {};
    rejectNextLoop = false;

    resume() { return Promise.resolve(); }
    setRunning() {
      this.state = 'running';
      this.dispatchEvent(new Event('statechange'));
    }
    createGain() {
      return { gain: {
        setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {},
      }, connect() {}, disconnect() {} };
    }
    createBuffer() { return {}; }
    createBufferSource() {
      const audio = this;
      return {
        connect() {}, disconnect() {}, stop() {},
        start() {
          if (!this.loop) return;
          if (audio.rejectNextLoop) {
            audio.rejectNextLoop = false;
            throw new Error('재생 시작 실패');
          }
          starts.push(this.buffer);
        },
      };
    }
    decodeAudioData(file, resolve, reject) { decodes.push({ file, resolve, reject }); }
  }();
  const window = {
    AudioContext: function () { return context; },
    addEventListener(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
  };
  function fetch(url) {
    const file = url.split('/').at(-1);
    return new Promise(resolve => requests.push({
      file, respond: (ok = true) => resolve({ ok, status: ok ? 200 : 503, arrayBuffer: async () => file }),
    }));
  }
  vm.runInNewContext(fs.readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8'), {
    window, fetch, navigator: { userActivation },
    document: { visibilityState: 'visible', addEventListener() {} }, setInterval: () => 1,
  });
  return {
    context, requests, decodes, starts, sfx: window.Sfx,
    input(type, { active = true, trusted = true } = {}) {
      userActivation.isActive = active;
      for (const handler of handlers.get(type)) handler({ type, isTrusted: trusted });
    },
  };
}

for (const failure of ['요청', '디코드']) {
  test(`첫 음악 ${failure} 실패는 다음 같은 화면 입력에서 한 번 다시 받는다`, async () => {
    const { context, requests, decodes, starts, sfx, input } = musicHarness();
    sfx.setOn(true);
    sfx.music('title');
    input('touchend');
    context.setRunning();
    assert.deepEqual(requests.map(request => request.file), [TITLE]);
    requests[0].respond(failure !== '요청');
    await tick();
    if (failure === '디코드') {
      decodes[0].reject(new Error('디코드 실패'));
      await tick();
    }
    assert.equal(sfx.playing.music, null);
    assert.equal(requests.length, 1);

    input('touchend');
    input('click');
    assert.deepEqual(requests.map(request => request.file), [TITLE, TITLE]);
    requests[1].respond();
    await tick();
    input('keydown');
    assert.equal(requests.length, 2);
    decodes.at(-1).resolve(TITLE);
    await tick();
    input('touchend');
    assert.equal(requests.length, 2);
    assert.deepEqual(starts, [TITLE]);
    assert.equal(sfx.playing.music, TITLE);
  });
}

test('허용된 입력과 오디오 시작이 모두 된 뒤 현재 화면 곡을 받는다', async () => {
  const { context, requests, decodes, sfx, input } = musicHarness();
  sfx.setOn(true);
  sfx.music('title');
  input('pointerdown', { active: false });
  input('click', { trusted: false });
  assert.equal(sfx.isUnlocked(), false);
  input('touchend');
  assert.equal(requests.length, 0);
  sfx.music('forest');
  input('touchend');
  context.setRunning();
  assert.deepEqual(requests.map(request => request.file), [FOREST]);
  requests[0].respond();
  await tick();
  decodes[0].resolve(FOREST);
  await tick();
  assert.equal(sfx.playing.music, FOREST);
});

test('재생 시작이 거절되면 다음 입력에 이미 디코드한 음악을 사용한다', async () => {
  const { context, requests, decodes, starts, sfx, input } = musicHarness();
  input('touchend');
  context.setRunning();
  sfx.setOn(true);
  sfx.music('title');
  requests[0].respond();
  await tick();
  context.rejectNextLoop = true;
  decodes[0].resolve(TITLE);
  await tick();
  assert.equal(sfx.playing.music, null);

  input('touchend');
  assert.equal(requests.length, 1);
  assert.deepEqual(starts, [TITLE]);
  assert.equal(sfx.playing.music, TITLE);
});

test('떠난 화면의 실패와 소리 끄기 뒤 늦게 받은 곡은 재생에 영향을 주지 않는다', async () => {
  const { context, requests, decodes, starts, sfx, input } = musicHarness();
  input('keydown');
  context.setRunning();
  sfx.setOn(true);
  sfx.music('title');
  requests[0].respond();
  await tick();
  decodes[0].resolve(TITLE);
  await tick();

  sfx.music('forest');
  sfx.music('title');
  requests[1].respond(false);
  await tick();
  assert.equal(sfx.playing.music, TITLE);

  sfx.music('forest');
  requests[2].respond();
  await tick();
  sfx.setOn(false);
  decodes[1].resolve(FOREST);
  await tick();
  input('touchend');
  assert.equal(requests.length, 3);
  assert.equal(sfx.playing.music, null);
  assert.deepEqual(starts, [TITLE]);
});
