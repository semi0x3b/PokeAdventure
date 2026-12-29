// 주사위 판과 주사위를 캔버스에 비스듬히 내려다본 모양으로 그린다(js/dice.js 가 쓴다). 길 계산은 js/dice-sim.js.
(function (global) {
  'use strict';
  const S = global.DiceSim;
  const TILT = 60 * Math.PI / 180, SIN = Math.sin(TILT), COS = Math.cos(TILT), FAR = 13; // 바닥에서 60도 위에서 본다
  const BACK_WALL = .72, FRONT_WALL = .42, THICK = .26; // 옆벽은 앞으로 올수록 낮아 주사위를 가리지 않는다
  const SHADOW = '#2b2036', FLOOR_DARK = '#f3ecd8', WALL_TOP = '#cdbcff';
  // 면마다 [바깥쪽, 그 면의 오른쪽, 그 면의 위쪽]
  const FACES = { 1: [[0, 0, 1], [1, 0, 0], [0, 1, 0]], 6: [[0, 0, -1], [1, 0, 0], [0, -1, 0]], 2: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], 5: [[0, 1, 0], [1, 0, 0], [0, 0, -1]], 3: [[1, 0, 0], [0, 0, -1], [0, 1, 0]], 4: [[-1, 0, 0], [0, 0, 1], [0, 1, 0]] };
  const PIPS = { 2: [[1, 1], [-1, -1]], 3: [[1, 1], [0, 0], [-1, -1]], 4: [[1, 1], [1, -1], [-1, 1], [-1, -1]], 5: [[1, 1], [1, -1], [0, 0], [-1, 1], [-1, -1]], 6: [[1, 1], [1, 0], [1, -1], [-1, 1], [-1, 0], [-1, -1]] };
  const circle = count => Array.from({ length: count }, (_, i) => [Math.cos(i * 2 * Math.PI / count), Math.sin(i * 2 * Math.PI / count)]);
  const RING = circle(16), FINE_RING = circle(40);
  // 면의 모서리 둥근 네모
  const ROUNDED = [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].flatMap(([x, y, from]) => Array.from({ length: 6 }, (_, i) => { const angle = (from + i * 18) * Math.PI / 180; return [x * .3 + .13 * Math.cos(angle), y * .3 + .13 * Math.sin(angle)]; }));
  const LIGHT = [-.45, -.25, 1].map(value => value / Math.hypot(-.45, -.25, 1));
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  // 1보다 작으면 어둡게, 크면 하얗게
  function shade(hex, amount) {
    const number = parseInt(hex.slice(1), 16);
    return `rgb(${[number >> 16, number >> 8 & 255, number & 255].map(value => Math.round(amount < 1 ? value * amount : value + (255 - value) * (amount - 1)))})`;
  }
  // 점들을 감싸는 바깥 줄
  function outline(points) {
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => {
      const out = [];
      for (const point of list) {
        while (out.length > 1) {
          const a = out[out.length - 2], b = out[out.length - 1];
          if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
          out.pop();
        }
        out.push(point);
      }
      out.pop();
      return out;
    };
    return [...half(sorted), ...half(sorted.reverse())];
  }

  // paint: { ink, floor, wall, wallDark } 색
  function create(canvas, paint) {
    const ctx = canvas.getContext('2d');
    let room = { w: 5, d: 4, front: .3, lid: BACK_WALL + .25 }, view = { x: 0, y: 0, scale: 1 }, width = 0, height = 0;

    const distance = () => FAR * Math.max(room.w, room.d) / 5;
    function project(x, y, z) { const depth = distance() + y * COS - z * SIN; return [x / depth, -(y * SIN + z * COS) / depth, 1 / depth]; }
    // 화면 자리 [왼쪽, 위, 한 칸의 크기(px)]
    function at(x, y, z) { const [left, top, size] = project(x, y, z); return [view.x + left * view.scale, view.y + top * view.scale, size * view.scale]; }
    function edges() {
      const x = room.w / 2 + THICK, y = room.d / 2 + THICK;
      const points = [[-x, -y, 0], [x, -y, 0], [-x, -y, FRONT_WALL], [x, -y, FRONT_WALL], [-x, y, BACK_WALL], [x, y, BACK_WALL]].map(point => project(...point));
      const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
      return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    }
    // box: 판이 들어갈 네모(px). 주사위 수에 맞는 넓이로, 네모의 가로세로 비율에 딱 맞는 판을 찾는다.
    function resize(size, box, count) {
      width = size.width; height = size.height;
      const ratio = Math.min(2, global.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const area = (3.5 + .42 * count) ** 2 * 1.12;
      let low = .3, high = 4;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2; room.w = Math.sqrt(area * middle); room.d = area / room.w;
        const seen = edges();
        if (seen.width / seen.height < box.width / box.height) low = middle; else high = middle;
      }
      const seen = edges(), scale = Math.min(box.width / seen.width, box.height / seen.height);
      view = { scale, x: box.left + box.width / 2 - scale * (seen.left + seen.width / 2), y: box.top + box.height / 2 - scale * (seen.top + seen.height / 2) };
      return { ...room };
    }

    function trace(points) { ctx.beginPath(); points.forEach((point, i) => { if (i) ctx.lineTo(point[0], point[1]); else ctx.moveTo(point[0], point[1]); }); ctx.closePath(); }
    function panel(points, fill, line = 3) {
      trace(points.map(point => at(...point)));
      ctx.fillStyle = fill; ctx.fill();
      if (!line) return;
      ctx.lineJoin = 'round'; ctx.lineWidth = line; ctx.strokeStyle = paint.ink; ctx.stroke();
    }
    function faded(alpha, draw) { ctx.save(); ctx.globalAlpha = alpha; draw(); ctx.restore(); }

    function drawTray() {
      const x = room.w / 2, y = room.d / 2, X = x + THICK, Y = y + THICK;
      faded(.16, () => { for (const grow of [.12, .28]) panel([[-X - grow, -Y - .15 - grow, 0], [X + grow + .1, -Y - .15 - grow, 0], [X + grow + .1, Y, 0], [-X - grow, Y, 0]], SHADOW, 0); });
      panel([[-X, -Y, 0], [X, -Y, 0], [X, -Y, FRONT_WALL], [-X, -Y, FRONT_WALL]], paint.wallDark);
      // 바닥의 옅은 칸무늬가 기울기를 보여 준다.
      panel([[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]], paint.floor, 0);
      const columns = Math.round(room.w / .9), rows = Math.round(room.d / .9), w = room.w / columns, d = room.d / rows;
      for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
        if ((i + j) % 2 === 0) continue;
        const left = -x + i * w, front = -y + j * d;
        panel([[left, front, 0], [left + w, front, 0], [left + w, front + d, 0], [left, front + d, 0]], FLOOR_DARK, 0);
      }
      faded(.13, () => panel([[-x, y, 0], [x, y, 0], [x, y - .32, 0], [-x + .32, y - .32, 0], [-x + .32, -y, 0], [-x, -y, 0]], SHADOW, 0));
      panel([[-x, y, 0], [x, y, 0], [x, y, BACK_WALL], [-x, y, BACK_WALL]], paint.wall);
      panel([[-x, -y, 0], [-x, y, 0], [-x, y, BACK_WALL], [-x, -y, FRONT_WALL]], paint.wallDark);
      panel([[x, -y, 0], [x, y, 0], [x, y, BACK_WALL], [x, -y, FRONT_WALL]], paint.wall);
      panel([[-x, y, BACK_WALL], [x, y, BACK_WALL], [X, Y, BACK_WALL], [-X, Y, BACK_WALL]], WALL_TOP);
      panel([[-x, -y, FRONT_WALL], [-x, y, BACK_WALL], [-X, Y, BACK_WALL], [-X, -Y, FRONT_WALL]], WALL_TOP);
      panel([[x, -y, FRONT_WALL], [x, y, BACK_WALL], [X, Y, BACK_WALL], [X, -Y, FRONT_WALL]], WALL_TOP);
    }
    // 앞벽 윗면은 주사위보다 앞이라 나중에 그린다.
    function drawFrontWall() {
      const x = room.w / 2, y = room.d / 2, X = x + THICK, Y = y + THICK;
      panel([[-x, -y, FRONT_WALL], [x, -y, FRONT_WALL], [X, -Y, FRONT_WALL], [-X, -Y, FRONT_WALL]], WALL_TOP);
    }
    // 높이 뜰수록 그림자가 멀어지고 옅어진다.
    function drawShadow(die) {
      const lift = Math.max(0, die.p[2] - S.HALF), size = .56 / (1 + lift * .3), x = die.p[0] + .16 + lift * .28, y = die.p[1] - .1 + lift * .12;
      const edge = S.CORNERS.flatMap(corner => { const turned = S.rotate(die.q, corner), far = die.big * size * 1.75; return RING.map(point => [x + turned[0] * far + point[0] * size * .34, y + turned[1] * far + point[1] * size * .34]); });
      faded(.34 / (1 + lift * .5), () => { trace(outline(edge).map(point => at(clamp(point[0], -room.w / 2, room.w / 2), clamp(point[1], -room.d / 2, room.d / 2), 0))); ctx.fillStyle = SHADOW; ctx.fill(); });
    }
    // look: { color, pip, picture } 눈 1 은 하얀 동그라미 안의 포켓몬 그림이다.
    function drawDie(die, look) {
      const put = point => { const turned = S.rotate(die.q, point); return at(die.p[0] + turned[0] * die.big, die.p[1] + turned[1] * die.big, die.p[2] + turned[2] * die.big); };
      const size = at(...die.p)[2] * die.big, body = outline(S.CORNERS.map(put));
      const round = (color, line) => { trace(body); ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = line; ctx.stroke(); ctx.fill(); };
      round(paint.ink, size * S.ROUND * 2 + Math.max(4, size * .07));
      round(shade(look.color, .82), size * S.ROUND * 2);
      const eye = [-die.p[0], -COS * distance() - die.p[1], SIN * distance() - die.p[2]];
      for (const [value, [normal, right, up]] of Object.entries(FACES)) {
        const facing = S.rotate(die.q, normal);
        if (S.dot(facing, eye) <= S.HALF * die.big) continue;
        const light = clamp(S.dot(facing, LIGHT) * .46 + .66, .66, 1.12);
        const on = (x, y) => put([0, 1, 2].map(i => normal[i] * S.HALF + right[i] * x + up[i] * y));
        const spot = (x, y, radius, fill) => { trace((radius > .2 ? FINE_RING : RING).map(point => on(x + point[0] * radius, y + point[1] * radius))); ctx.fillStyle = fill; ctx.fill(); };
        trace(ROUNDED.map(point => on(...point))); ctx.fillStyle = shade(look.color, light); ctx.fill();
        if (value !== '1') { for (const [x, y] of PIPS[value]) spot(x * .235, y * .235, .092, look.pip === '#ffffff' ? shade(look.pip, Math.min(1, light + .1)) : look.pip); continue; }
        spot(0, 0, .35, '#ffffff');
        if (!look.picture?.complete || !look.picture.naturalWidth) continue;
        const middle = on(0, 0), side = on(.31, 0), top = on(0, .31);
        ctx.save();
        ctx.transform(side[0] - middle[0], side[1] - middle[1], middle[0] - top[0], middle[1] - top[1], middle[0], middle[1]);
        ctx.drawImage(look.picture, -1, -1, 2, 2);
        ctx.restore();
      }
    }
    // 부딪힌 자리: 벽은 짧은 줄, 바닥은 하얀 먼지
    function drawHit(hit, ms) {
      const k = (ms - hit.ms) / 260;
      if (k < 0 || k > 1 || hit.hard < 3) return;
      const [x, y, px] = hit.wall ? at(hit.p[0] - hit.n[0] * .5, hit.p[1] - hit.n[1] * .5, hit.p[2]) : at(hit.p[0], hit.p[1], .02), size = clamp(hit.hard / 12, .25, 1);
      faded((1 - k) * .9, () => {
        ctx.strokeStyle = ctx.fillStyle = '#ffffff'; ctx.lineCap = 'round'; ctx.lineWidth = px * .07;
        for (let i = 0; i < 6; i++) {
          const angle = i * Math.PI / 3 + (hit.wall ? .3 : 0), cos = Math.cos(angle), sin = Math.sin(angle);
          ctx.beginPath();
          if (hit.wall) { const near = px * size * (.12 + .4 * k), far = px * size * (.3 + .55 * k); ctx.moveTo(x + cos * near, y + sin * near); ctx.lineTo(x + cos * far, y + sin * far); ctx.stroke(); }
          else { ctx.arc(x + cos * px * (.5 + .4 * k), y + sin * px * (.4 + .3 * k), px * .13 * size * (1 - k * .5), 0, 7); ctx.fill(); }
        }
      });
    }
    function star(x, y, radius, turn, fill) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const angle = turn + i * Math.PI / 5, far = i % 2 ? radius * .45 : radius; ctx.lineTo(x + Math.cos(angle) * far, y + Math.sin(angle) * far); }
      ctx.closePath(); ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, radius * .16); ctx.strokeStyle = paint.ink; ctx.fillStyle = fill; ctx.stroke(); ctx.fill();
    }
    // 멈춘 주사위에서 별이 퍼진다. k 는 0~1
    function drawStars(x, y, k, burst) {
      if (k <= 0 || k >= 1) return;
      const [left, top, px] = at(x, y, S.HALF), far = px * (.65 + (burst ? 1.05 : .5) * (1 - (1 - k) ** 3)), many = burst ? 7 : 5;
      if (burst) faded(1 - k, () => { ctx.beginPath(); ctx.ellipse(left, top + px * .3, far, far * .8, 0, 0, 7); ctx.lineWidth = px * .1 * (1 - k); ctx.strokeStyle = '#ffffff'; ctx.stroke(); });
      for (let i = 0; i < many; i++) { const angle = i / many * 2 * Math.PI + x; star(left + Math.cos(angle) * far, top + Math.sin(angle) * far * .86 - px * .2 * Math.sin(k * Math.PI), px * .24 * (1 - k * .8), angle + k * 3, i % 2 ? '#ffffff' : '#ffd43b'); }
    }
    // dice: [{ p, q, big }], hits: 부딪힌 자리와 지금 시각, stars: [{ x, y, k }]
    function draw({ dice, look, hits = [], ms = 0, stars = [] }) {
      ctx.clearRect(0, 0, width, height);
      drawTray();
      dice.forEach(drawShadow);
      for (const hit of hits) drawHit(hit, ms);
      // 뒤에 있는 것부터. 높이 뜬 것은 나중에.
      for (const die of dice.slice().sort((a, b) => b.p[1] - a.p[1] - (b.p[2] - a.p[2]) * .5)) drawDie(die, look);
      drawFrontWall();
      for (const { x, y, k, burst } of stars) drawStars(x, y, k, burst);
    }
    // 멈춘 주사위를 크게 보일 때 서로·벽에 겹치지 않는 자리와 크기
    function spread(dice) {
      for (let big = 1.4; big > 1; big -= .05) {
        const spots = dice.map(die => [die.x, die.y]), apart = big * 1.08, sideways = room.w / 2 - big * .5 - .18, deep = room.d / 2 - big * .5;
        for (let turn = 0; turn < 200; turn++) {
          let moved = false;
          spots.forEach((spot, i) => {
            spot[0] = clamp(spot[0], -sideways, sideways); spot[1] = clamp(spot[1], -deep + .1, deep - .85);
            for (const other of spots.slice(0, i)) {
              const dx = spot[0] - other[0], dy = spot[1] - other[1], overX = apart - Math.abs(dx), overY = apart / SIN - Math.abs(dy);
              if (overX <= .005 || overY <= .005) continue;
              const axis = overX < overY ? 0 : 1, shift = (axis ? overY : overX) / 2 * ((axis ? dy : dx) < 0 ? -1 : 1);
              spot[axis] += shift; other[axis] -= shift; moved = true;
            }
          });
          if (!moved) return { big, spots };
        }
      }
      return { big: 1, spots: dice.map(die => [die.x, die.y]) };
    }
    return { resize, at, draw, spread };
  }
  // 나온 눈이 화면 정면을 보는 자세
  const facing = value => S.multiply(S.around([1, 0, 0], Math.PI / 2 - TILT), S.UP[value]);
  global.DiceView = Object.freeze({ create, facing });
})(window);
