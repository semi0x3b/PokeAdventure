import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

function opening({ id = 'cloud', spent = 3, reduced = false, onReveal = () => {} } = {}) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { defaultView: window, hidden: false });
  const timers = new Map();
  let now = 0, timerId = 0;
  Object.assign(window, {
    matchMedia: () => ({ matches: reduced }),
    setTimeout(callback, delay) { timers.set(++timerId, { callback, at: now + delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); }
  });
  const context = createContext({ window, AbortController });
  for (const file of ['core', 'pokemon-text', 'yard']) {
    runInContext(readFileSync(new URL('../js/' + file + '.js', import.meta.url), 'utf8'), context);
  }
  const events = [];
  const skip = { focus() {} };
  const close = { remove() {} };
  const dialog = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector(selector) { return selector.includes('close-button') ? close : skip; },
    classList: { add(value) { events.push(value); } }
  });
  let markup;
  window.YardScene.playOpening({ ownerDocument: document, querySelector: () => dialog }, {
    id, spent,
    showModal(title, content) { markup = title + content; },
    onReveal(title) { events.push(title); return onReveal(); },
    onFinish() { events.push('도착'); }
  });
  function advance(duration) {
    const target = now + duration;
    for (const [key, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > target) break;
      timers.delete(key);
      now = timer.at;
      timer.callback();
    }
    now = target;
  }
  return { advance, markup, events, dialog, document, window };
}

test('실제 사용한 열쇠 개수로 그 마을의 개방 장면을 한 번 연다', () => {
  for (const [id, spent, name] of [['forest', 1, '숲 마을이'], ['train', 2, '기차 마을이'], ['cloud', 3, '구름 마을이']]) {
    const env = opening({ id, spent });
    assert.equal(env.markup.match(/class="yard-opening-key /g).length, spent);
    assert.ok(env.markup.includes(`img/yard/board-${id}.png`));
    assert.deepEqual(env.events, []);
    env.advance(1200);
    assert.ok(env.events.includes(`${name} 열렸어요!`));
    env.advance(799);
    assert.ok(!env.events.includes('도착'));
    env.advance(1001);
    assert.equal(env.events.filter(event => event === '도착').length, 1);
  }
});

test('화면을 두 번 눌러도 도착은 한 번, 예약한 읽기는 시작하지 않는다', () => {
  const env = opening();
  env.dialog.dispatchEvent(new Event('click'));
  env.dialog.dispatchEvent(new Event('click'));
  env.advance(3000);
  assert.deepEqual(env.events, ['도착']);
});

test('화면을 내리면 바로 도착하고 교체된 창은 뒤늦게 이동시키지 않는다', () => {
  const hidden = opening();
  hidden.document.hidden = true;
  hidden.document.dispatchEvent(new Event('visibilitychange'));
  hidden.window.dispatchEvent(new Event('pagehide'));
  hidden.advance(3000);
  assert.deepEqual(hidden.events, ['도착']);

  const replaced = opening();
  replaced.dialog.isConnected = false;
  replaced.advance(3000);
  assert.deepEqual(replaced.events, []);
});

test('동작 줄이기는 바로 결과를 표시하고 끝나지 않는 음성을 기다리지 않는다', () => {
  const env = opening({ reduced: true, onReveal: () => new Promise(() => {}) });
  assert.doesNotMatch(env.markup, /class="yard-opening-key /);
  env.advance(1);
  assert.ok(env.events.includes('구름 마을이 열렸어요!'));
  env.advance(1999);
  assert.equal(env.events.at(-1), '도착');
});
