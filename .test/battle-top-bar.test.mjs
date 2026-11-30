// 배틀 위쪽 버튼 정리(2026-11-30): 장면 모서리의 도망·설정 버튼은 없고, 도망가기는 문제 창·「어떻게 잡을까?」 창 맨 위 줄에만 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const window = {};
const context = vm.createContext({ window, URL });
for (const file of ['js/pokemon-assets.js', 'js/core.js', 'js/battle-view.js']) vm.runInContext(source(file), context);
const view = window.BattleView;
const pokemon = { id: 25, name: '피카츄' };
const companion = { id: 1, name: '이상해씨' };
const render = (battle, props = {}) => view.render({ battle: { pokemon, hearts: 3, total: 2, index: 0, ...battle }, companion, heading: '1 더하기 1은?', controls: '<div class="gb-answers"></div>', ...props });
const popupOf = html => html.slice(html.indexOf('class="gb-popup'));

test('어느 장면에도 장면 모서리 버튼(설정·도망)이 없다', () => {
  for (const phase of ['silhouette', 'reveal', 'question', 'capture', 'throwing', 'caught', 'fled']) {
    const html = render({ phase }, { popup: false });
    assert.doesNotMatch(html, /gb-corner|gb-settings|data-action="settings"/, phase);
    assert.doesNotMatch(html, /data-action="run-away"/, phase + ' 창 없는 장면');
  }
});

test('도망가기는 문제 창 맨 위 줄 왼쪽, 다시 듣기 앞에 하나', () => {
  for (const phase of ['silhouette', 'question']) {
    const html = render({ phase }, { popup: true });
    const popup = popupOf(html);
    assert.equal((html.match(/data-action="run-away"/g) || []).length, 1, phase);
    assert.match(popup, /<div class="gb-ask-head"><button class="gb-run-away"[^>]*data-action="run-away">.*?도망가기<\/span><\/button><button class="gb-area gb-read-question"/, phase);
  }
  const trace = popupOf(render({ phase: 'question' }, { popup: true, trace: '가' }));
  assert.match(trace, /gb-card[^"]*is-trace.*data-action="run-away"/);
});

test('「어떻게 잡을까?」 창에도 같은 자리, 튜토리얼 첫 배틀에는 없다', () => {
  const choosing = render({ phase: 'question' }, { popup: true, choosing: true });
  assert.match(choosing, /gb-method-card"><div class="gb-ask"><div class="gb-ask-head"><button class="gb-run-away"/);
  assert.equal((choosing.match(/data-action="run-away"/g) || []).length, 1);
  const tutorial = render({ phase: 'silhouette', tutorial: true }, { popup: true });
  assert.doesNotMatch(tutorial, /run-away/);
  assert.match(tutorial, /<div class="gb-ask-head"><button class="gb-area gb-read-question"/);
});
