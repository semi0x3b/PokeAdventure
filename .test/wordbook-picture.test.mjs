import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function mountWordbook() {
  const browser = { setTimeout() {}, clearTimeout() {} };
  const document = { defaultView: browser, createElement: tag => new Element(tag) };
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tagName = tag;
      this.ownerDocument = document;
      this.children = [];
      this.dataset = {};
      this.style = { setProperty() {} };
      this.classList = { add() {}, remove() {} };
    }
    setAttribute() {}
    append(...children) { this.children.push(...children); }
    prepend(...children) { this.children.unshift(...children); }
    replaceChildren(...children) { this.children = children; }
    find(predicate) {
      if (predicate(this)) return this;
      for (const child of this.children) {
        const match = child.find(predicate);
        if (match) return match;
      }
      return null;
    }
    querySelectorAll(selector) {
      assert.equal(selector, 'img:not([loading])');
      const matching = this.tagName === 'img' && this.loading === undefined ? [this] : [];
      return matching.concat(this.children.flatMap(child => child.querySelectorAll(selector)));
    }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const window = {
    GameStorage: { state: { caught: [25, 201, 351, 479] } },
    WORDBOOK_WORDS: [{ id: 'apple', language: 'ko', word: '사과' }],
    LEARN_PICTURES: { 사과: 123 }
  };
  const math = Object.create(Math);
  math.random = () => 0;
  const sandbox = vm.createContext({ window, Math: math });
  for (const path of ['core.js', 'data/pokemon.js', 'pokemon-assets.js', 'wordbook.js']) {
    vm.runInContext(fs.readFileSync(new URL(`../js/${path}`, import.meta.url), 'utf8'), sandbox);
  }
  const container = new Element('main');
  window.Wordbook.mount(container);
  const tab = value => container.find(element => element.dataset.wordbookValue === value).click();
  const list = () => container.find(element => element.dataset.wordbookAction === 'list').click();
  const card = id => container.find(element => element.dataset.wordbookCard === `pk-${id}`);
  const sample = () => container.find(element => element.dataset.wordbookAction === 'read').children[0];
  return { tab, list, card, sample };
}

const pictureImage = picture => picture.find(element => element.tagName === 'img');

test('포켓몬 1~4세대 그림은 고른 번호의 공식 PNG를 쓰고 쓰기 화면부터 받는다', () => {
  const wordbook = mountWordbook();
  const apple = pictureImage(wordbook.sample());
  assert.equal(apple.src, 'img/learn/123.webp');
  assert.equal(apple.loading, undefined);

  wordbook.tab('pokemon');
  for (const id of [25, 201, 351, 479]) {
    wordbook.list();
    const card = wordbook.card(id);
    const artwork = `/official-artwork/${id}.png`;
    assert.ok(pictureImage(card).src.endsWith(artwork));
    assert.equal(pictureImage(card).loading, 'lazy');
    card.click();
    const image = pictureImage(wordbook.sample());
    assert.ok(image.src.endsWith(artwork));
    assert.equal(image.loading, 'eager');
    assert.equal(image.crossOrigin, 'anonymous');
  }
});

test('받는 중과 실패 뒤에는 대체 표시를 두고 성공한 그림만 보인다', () => {
  const wordbook = mountWordbook();
  wordbook.tab('pokemon');
  const picture = wordbook.sample();
  const image = pictureImage(picture);
  assert.ok(picture.find(element => element.className === 'wordbook-picture-fallback'));
  assert.equal(picture.dataset.loaded, undefined);
  image.dispatchEvent(new Event('error'));
  assert.equal(picture.dataset.loaded, undefined);
  image.dispatchEvent(new Event('load'));
  assert.equal(picture.dataset.loaded, 'true');
  image.dispatchEvent(new Event('error'));
  assert.equal(picture.dataset.loaded, undefined);

  wordbook.list();
  wordbook.card(479).click();
  image.dispatchEvent(new Event('load'));
  assert.equal(wordbook.sample().dataset.loaded, undefined, '앞에서 골랐던 그림은 새 낱말을 가리지 않는다');
});
