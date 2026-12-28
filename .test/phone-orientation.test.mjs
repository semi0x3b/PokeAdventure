// 갤럭시(카카오톡 안 브라우저 등)는 화면 키보드가 뜨면 화면 높이가 줄어, 세로로 든 폰의 폭이 높이보다 커진다(360×355).
// 그때 가로 화면 배치로 바뀌지 않게 폭 499px 이하는 늘 세로 화면으로 본다(1.21.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('화면 방향 규칙: 가로는 폭 500px 부터, 세로는 폭 499px 이하도 함께 적는다', () => {
  let count = 0;
  for (const file of fs.readdirSync('css').filter(name => name.endsWith('.css'))) {
    for (const [, query] of fs.readFileSync('css/' + file, 'utf8').matchAll(/@media ([^{]*orientation[^{]*)\{/g)) {
      count++;
      const clauses = query.split(',').map(clause => clause.trim());
      for (const clause of clauses) {
        const wide = [...clause.matchAll(/min-width: (\d+)px/g)].some(match => Number(match[1]) >= 500);
        if (wide || !clause.includes('orientation')) continue;
        assert.match(clause, /portrait/, `${file}: 가로 규칙에 (min-width: 500px) 가 없다 — ${query}`);
        assert.ok(clauses.includes(clause.replace('(orientation: portrait)', '(max-width: 499px)')), `${file}: 세로 규칙에 (max-width: 499px) 짝이 없다 — ${query}`);
      }
    }
  }
  assert.ok(count > 100);
});
