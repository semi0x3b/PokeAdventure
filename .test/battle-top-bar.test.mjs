// 배틀 위쪽 버튼 정리(2026-11-30): 장면 모서리의 도망·설정 버튼은 없다. 도망가기는 문제 창·「어떻게 잡을까?」 창 왼쪽 아래 글씨 하나(2026-12-03).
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

test('도망가기는 문제 창 맨 아래(보기 다음) 글씨 하나, 그림·아이콘 없음', () => {
  for (const phase of ['silhouette', 'question']) {
    const html = render({ phase }, { popup: true });
    const popup = popupOf(html);
    assert.equal((html.match(/data-action="run-away"/g) || []).length, 1, phase);
    assert.match(popup, /<div class="gb-choices">.*<\/div><button class="gb-run-away" type="button" data-action="run-away">도망가기<\/button><\/div><\/div>/, phase);
    assert.match(popup, /<div class="gb-ask-head"><button class="gb-area gb-read-question"/, phase);
  }
  const trace = popupOf(render({ phase: 'question' }, { popup: true, trace: '가' }));
  assert.match(trace, /gb-card[^"]*is-trace.*data-action="run-away"/);
});

test('「어떻게 잡을까?」 창에도 같은 자리, 튜토리얼 첫 배틀은 그 자리에 「처음 화면」', () => {
  const choosing = render({ phase: 'question' }, { popup: true, choosing: true });
  assert.match(choosing, /<div class="gb-methods">.*<\/div><\/div><button class="gb-run-away" type="button" data-action="run-away">도망가기<\/button><\/div><\/div>/);
  assert.equal((choosing.match(/data-action="run-away"/g) || []).length, 1);
  const tutorial = render({ phase: 'silhouette', tutorial: true }, { popup: true });
  assert.doesNotMatch(tutorial, /data-action="run-away"/);
  assert.match(popupOf(tutorial), /<div class="gb-choices">.*<\/div><button class="gb-run-away" type="button" data-action="tutorial-home">처음 화면<\/button><\/div><\/div>/);
  assert.equal((tutorial.match(/data-action="tutorial-home"/g) || []).length, 1);
  assert.doesNotMatch(render({ phase: 'question' }, { popup: true }), /tutorial-home/, '일반 배틀에는 없다');
  assert.match(tutorial, /<div class="gb-ask-head"><button class="gb-area gb-read-question"/);
});

test('도망가기 모양: 테두리·바탕·그림자 없는 작은 글씨', () => {
  const css = source('css/battle-view.css');
  const rule = css.slice(css.indexOf('.gb-run-away {'), css.indexOf('}', css.indexOf('.gb-run-away {')));
  assert.match(rule, /border: 0; background: none; box-shadow: none;/);
  assert.match(rule, /font-size: var\(--fs-s\)/);
});

test('배틀과 진단에서 질문·예시·힌트만 같은 칸에 놓고 듣기와 보기를 따로 둔다', () => {
  const heading = '잘 듣고,<br>맨 앞에서 들리는 영어 글자를 골라 보자. ‘apple’';
  const popup = view.questionPopup({ heading, artwork: '<span>사과 그림</span>', hint: '처음 나는 소리를 찾아보자!',
    controls: '<button>보기</button>', questionId: 'english-103', soundEnabled: false });
  assert.match(popup, /gb-question-card.*gb-ask-head.*data-action="read-question"[^>]+disabled.*<div class="gb-prompt">/);
  assert.match(popup, /gb-question is-long" data-question-id="english-103">잘 듣고,<br>맨 앞에서 들리는 영어 글자를 골라 보자\. ‘apple’<\/h1>/);
  assert.match(popup, /<div class="gb-art"><span>사과 그림<\/span><\/div><p class="gb-hint"[^>]*>.*처음 나는 소리를 찾아보자!<\/span><\/p><\/div><\/div><div class="gb-choices"><button>보기<\/button>/);
});

for (const pointsByAnswer of [[0, 60, 120, 180, 240, 300], [0, 50, 100, 150, 200, 250, 300], [0, 43, 86, 129, 171, 214, 257, 300]]) {
  const total = pointsByAnswer.length - 1;
  test(`${total}문제 배틀에서 마지막 답까지 HP와 마음 막대가 같은 정답 수를 반영한다`, () => {
    for (const [index, heart] of pointsByAnswer.entries()) {
      const phase = index === total ? 'capture' : 'question';
      for (const [method, points, label] of [['attack', Math.max(1, 300 - heart), 'HP'], ['feed', heart, '마음']]) {
        const html = render({ phase, total, index, method });
        const meter = method === 'attack' ? 'enemy' : 'heart';
        const scale = Number((points / 300).toFixed(4));
        assert.match(html, new RegExp(`gb-hp--${meter}[^>]*aria-valuenow="${points}" aria-valuemax="300">` +
          `<span class="gb-hp-fill" style="--hp-scale:${scale}"></span></div><strong class="gb-hp-number">${label} ${points}/300</strong>`));
      }
    }
  });
}
