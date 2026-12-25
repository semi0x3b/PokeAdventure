// 학습 문제의 그림 문자를 그림으로 바꾼다. 원본 데이터와 DOM은 수정하지 않는다.
// 문제 그림은 한 그림체(ARASAAC 픽토그램, img/learn/<번호>.webp)로 통일한다. 낱말 → 번호 표는 js/data/learn-pictures.js 의
// window.LEARN_PICTURES(이 파일보다 먼저 읽는다). 표에 없는 낱말만 예전 8×8 그림판 칸으로 대신한다.
(function (global) {
  'use strict';

  const pictures = [
    ['🍎', '사과'], ['🍌', '바나나'], ['🍇', '포도'], ['🍉', '수박'],
    ['🍓', '딸기'], ['🐶', '강아지'], ['🐱', '고양이'], ['🐰', '토끼'],
    ['🐘', '코끼리'], ['🦒', '기린'], ['🐸', '개구리'], ['🦋', '나비'],
    ['🐝', '벌'], ['🐢', '거북이'], ['🚗', '자동차'], ['✈', '비행기'],
    ['🚲', '자전거'], ['🚂', '기차'], ['🌳', '나무'], ['🌻', '해바라기'],
    ['☂', '우산'], ['👟', '신발'], ['🎈', '풍선'], ['📚', '책'],
    ['🍊', '오렌지'], ['🍋', '레몬'], ['🍑', '복숭아'], ['🐷', '돼지'],
    ['🐮', '소'], ['🐴', '말'], ['🐑', '양'], ['🐻', '곰'],
    ['🦁', '사자'], ['🐯', '호랑이'], ['🐟', '물고기'], ['🐦', '새'],
    ['🦆', '오리'], ['🐜', '개미'], ['☀', '해'], ['🌙', '달'],
    ['⭐', '별'], ['🌸', '꽃'], ['🚌', '버스'], ['⛵', '돛단배'],
    ['📖', '책'], ['✏', '연필'], ['🎩', '모자'], ['🛏', '침대'],
    ['🪑', '의자'], ['⚽', '공'], ['🥛', '우유'], ['🥚', '달걀'],
    ['🍞', '빵'], ['🧀', '치즈'], ['🍰', '케이크'], ['🍕', '피자'],
    ['🧦', '양말']
  ];
  const cells = new Map(pictures.map(([symbol, name], index) => [symbol, { name, index }]));
  const escapedCharacters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const decoration = /[\uFE0E\uFE0F\u200D\u20E3\u{1F3FB}-\u{1F3FF}]/u;
  const unsupportedEmoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

  // 평면 도형 그림(Codex, img/art/shapes/<모양>-<색>.png). 수학 도형 문제의 ‘빨간 세모’ 같은 이름을 그림으로 바꾼다.
  const SHAPE_FILES = { '동그라미': 'circle', '세모': 'triangle', '네모': 'square', '긴 네모': 'rectangle', '별': 'star', '하트': 'heart', '마름모': 'diamond', '오각형': 'pentagon' };
  const COLOR_FILES = { '빨간': 'red', '파란': 'blue', '노란': 'yellow', '초록': 'green' };
  const own = (table, key) => Object.prototype.hasOwnProperty.call(table, key);
  function shapePicture(word) {
    const text = String(word == null ? '' : word).trim();
    const space = text.indexOf(' ');
    const color = text.slice(0, space), shape = text.slice(space + 1);
    return space > 0 && own(COLOR_FILES, color) && own(SHAPE_FILES, shape) ? `img/art/shapes/${SHAPE_FILES[shape]}-${COLOR_FILES[color]}.png` : null;
  }
  // 크기 규칙(‘작은 공, 큰 공’): 낱말 앞 ‘작은 ’·‘큰 ’은 같은 그림을 작게·크게 보인다는 뜻이라 뒤 낱말의 그림을 쓴다.
  const SIZE_PREFIX = /^(작은|큰) /;
  // 낱말 → 그림 주소. 그림이 없으면 null. 문제 그림과 보기 그림이 모두 이 함수 하나로 찾는다.
  function picture(word) {
    const table = global.LEARN_PICTURES;
    const key = String(word == null ? '' : word).trim();
    const tableId = name => table && name && own(table, name) ? table[name] : null;
    const id = tableId(key) || tableId(key.replace(SIZE_PREFIX, ''));
    return Number.isInteger(id) && id > 0 ? `img/learn/${id}.webp` : shapePicture(key) || moneyPicture(key);
  }
  // 돈 세기(‘100원’): 동전 10·50·100·500원과 1000원 지폐(docs/art/quiz-position-money-spec.md, 그림이 들어와야 문제가 켜진다).
  const MONEY_FILES = { '10원': 'coin-10', '50원': 'coin-50', '100원': 'coin-100', '500원': 'coin-500', '1000원': 'bill-1000' };
  const isWide = word => word === '1000원';
  function moneyPicture(word) { return own(MONEY_FILES, word) ? `img/art/money/${MONEY_FILES[word]}.webp` : null; }
  // 사고력 그림(‘fig:’ 뒤 JSON). 그림 파일 없이 SVG 로 그린다. 그림 모양(k):
  //  shape {s,c,r,z} 도형 하나 · scene {items:[{s,c,x,y,z,r}]} 도형 여럿(0~100 좌표) · dots {n,c} 점 n개 · arrow {r,c} 화살표
  //  (규칙 줄은 이 그림들을 ‘, ’ 로 늘어놓고 끝에 ‘?’) · cells {cells:[[x,y,색]], w,h, u?, grid?, fold?, blank?} 칸 모양(반쪽·조각 판) · blocks {h:[[높이…]…]} 쌓기나무(뒤 줄부터) · pair {a:칸,b:칸,u} 떨어진 두 조각.
  const FIG_COLORS = { red: '#e5534b', blue: '#3b82d6', yellow: '#f2c230', green: '#3aa757', purple: '#9b5de5', orange: '#f08a24', gray: '#b9bcc4' };
  const figColor = name => FIG_COLORS[name] || FIG_COLORS.gray;
  const round2 = value => Number(value.toFixed(2));
  // 단위 도형(가운데 0,0, 반지름 1 안). 다각형 꼭짓점 목록, 동그라미·하트는 null(따로 그린다).
  function unitPolygon(shape) {
    const regular = (count, start = -Math.PI / 2) => Array.from({ length: count }, (_, index) => {
      const angle = start + index * 2 * Math.PI / count;
      return [Math.cos(angle), Math.sin(angle)];
    });
    if (shape === 'tri') return regular(3).map(([x, y]) => [x, y + 0.2]);
    if (shape === 'square') return [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]];
    if (shape === 'rect') return [[-1, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]];
    if (shape === 'pent') return regular(5);
    if (shape === 'hex') return regular(6, 0);
    if (shape === 'right') return [[-0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]];
    if (shape === 'star') return Array.from({ length: 10 }, (_, index) => {
      const angle = -Math.PI / 2 + index * Math.PI / 5, radius = index % 2 ? 0.42 : 1;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    });
    return null;
  }
  function shapeSvg({ s, c, x = 50, y = 50, z = 1, r = 0 }, size = 34) {
    const scale = size * z;
    const fill = figColor(c);
    const transform = `translate(${round2(x)} ${round2(y)}) rotate(${r})`;
    if (s === 'circle') return `<circle cx="${round2(x)}" cy="${round2(y)}" r="${round2(scale * 0.85)}" fill="${fill}" stroke="#222" stroke-width="3"/>`;
    if (s === 'heart') {
      const k = scale / 40;
      return `<path transform="${transform} scale(${round2(k)})" d="M0 32 C-46 2 -34 -34 0 -14 C34 -34 46 2 0 32 Z" fill="${fill}" stroke="#222" stroke-width="${round2(3 / k)}"/>`;
    }
    const points = unitPolygon(s);
    if (!points) return '';
    return `<polygon transform="${transform}" points="${points.map(([px, py]) => `${round2(px * scale)},${round2(py * scale)}`).join(' ')}" fill="${fill}" stroke="#222" stroke-width="3" stroke-linejoin="round"/>`;
  }
  // 칸 모양: 칸 하나 크기는 u(한 변 칸 수, 보기끼리 같은 크기로 맞출 때) 또는 w·h 로 정한다. grid 면 빈 칸에 옅은 선,
  // fold 면 가운데 빨간 점선(접는 선), blank 칸은 점선 빈칸(조각이 들어갈 자리).
  function cellsSvg({ cells = [], w, h, u, grid = false, fold = false, blank = [] }) {
    const size = u ? 88 / u : Math.min(88 / w, 88 / h);
    const left = (100 - size * w) / 2, top = (100 - size * h) / 2;
    const square = (col, row, style) => `<rect x="${round2(left + col * size)}" y="${round2(top + row * size)}" width="${round2(size)}" height="${round2(size)}" ${style}/>`;
    const lines = [];
    if (grid) for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) lines.push(square(col, row, 'fill="none" stroke="#d6d8de" stroke-width="1"'));
    const holes = blank.map(([col, row]) => square(col, row, 'fill="#fff" stroke="#888" stroke-width="2" stroke-dasharray="4 3"'));
    const filled = cells.map(([col, row, color]) => square(col, row, `fill="${figColor(color)}" stroke="#222" stroke-width="2.5"`));
    const line = fold ? `<line x1="50" y1="${round2(top - 4)}" x2="50" y2="${round2(top + size * h + 4)}" stroke="#e5534b" stroke-width="2.5" stroke-dasharray="5 4"/>` : '';
    return lines.join('') + holes.join('') + filled.join('') + line;
  }
  // 쌓기나무: h[줄][칸] 높이, 0번 줄이 가장 뒤. 앞면 정사각형에 윗면·옆면을 비스듬히 붙여 뒤 줄부터 그린다.
  function blocksSvg({ h }) {
    const rows = h.length, cols = Math.max(...h.map(row => row.length));
    const tallest = Math.max(1, ...h.flat());
    const unit = Math.min(70 / (cols + rows * 0.5), 70 / (tallest + rows * 0.5));
    const depth = unit * 0.5;
    const width = cols * unit + rows * depth, height = tallest * unit + rows * depth;
    const left = (100 - width) / 2, bottom = (100 + height) / 2;
    const parts = [];
    for (let row = 0; row < rows; row++) {
      const shift = (rows - 1 - row) * depth; // 뒤 줄일수록 오른쪽 위로
      for (let col = 0; col < cols; col++) {
        for (let level = 0; level < (h[row][col] || 0); level++) {
          const x = left + col * unit + shift, y = bottom - (level + 1) * unit - shift;
          const top = `${round2(x)},${round2(y)} ${round2(x + depth)},${round2(y - depth)} ${round2(x + unit + depth)},${round2(y - depth)} ${round2(x + unit)},${round2(y)}`;
          const side = `${round2(x + unit)},${round2(y)} ${round2(x + unit + depth)},${round2(y - depth)} ${round2(x + unit + depth)},${round2(y + unit - depth)} ${round2(x + unit)},${round2(y + unit)}`;
          parts.push(`<polygon points="${top}" fill="#f6d58e" stroke="#222" stroke-width="2" stroke-linejoin="round"/><polygon points="${side}" fill="#d9a441" stroke="#222" stroke-width="2" stroke-linejoin="round"/><rect x="${round2(x)}" y="${round2(y)}" width="${round2(unit)}" height="${round2(unit)}" fill="#efb954" stroke="#222" stroke-width="2"/>`);
        }
      }
    }
    return parts.join('');
  }
  // 점 n개(3개씩 줄)와 화살표(r 도 돌림). 규칙 줄의 한 칸으로 쓴다.
  function dotsSvg({ n, c = 'red' }) {
    const perLine = Math.min(n, 3), lines = Math.ceil(n / 3), gap = 30;
    return Array.from({ length: n }, (_, index) => {
      const col = index % 3, line = Math.floor(index / 3);
      const lineCount = line === lines - 1 ? n - line * 3 : perLine;
      const cx = 50 + (col - (lineCount - 1) / 2) * gap, cy = 50 + (line - (lines - 1) / 2) * gap;
      return `<circle cx="${round2(cx)}" cy="${round2(cy)}" r="12.5" fill="${figColor(c)}" stroke="#222" stroke-width="2.5"/>`;
    }).join('');
  }
  const arrowSvg = ({ r = 0, c = 'blue' }) => `<path transform="translate(50 50) rotate(${r}) scale(2)" d="M0 -18 L14 0 L5 0 L5 18 L-5 18 L-5 0 L-14 0 Z" fill="${figColor(c)}" stroke="#222" stroke-width="1.5" stroke-linejoin="round"/>`;
  // 두 조각 a + b 를 한 줄에(가운데 한 칸은 +). u 는 보기끼리 칸 크기를 맞추는 가로 칸 수(a 폭 + 1 + b 폭 가운데 가장 큰 것).
  function pairSvg({ a, b, u }) {
    const span = Math.max(u || 0, a.w + 1 + b.w, a.h, b.h);
    const size = 92 / span;
    const left = (100 - size * (a.w + 1 + b.w)) / 2;
    const piece = (cells, start, height) => cells.map(([col, row, color]) => `<rect x="${round2(start + col * size)}" y="${round2(50 - size * height / 2 + row * size)}" width="${round2(size)}" height="${round2(size)}" fill="${figColor(color)}" stroke="#222" stroke-width="2"/>`).join('');
    const plusX = left + size * (a.w + 0.5);
    return piece(a.cells, left, a.h) + `<text x="${round2(plusX)}" y="${round2(50 + size * 0.35)}" font-size="${round2(size)}" font-weight="700" text-anchor="middle" fill="#222">+</text>` + piece(b.cells, left + size * (a.w + 1), b.h);
  }
  // 길이·들이(수학 측정, 2026-12-13). 가로로 긴 그림(자·블록)은 viewBox 100×50, 막대는 100×30 이라 보기 칸 가로를 다 쓴다.
  // bar {n 길이 칸, s 시작 칸, u 전체 칸, c 색}: 옅은 칸 줄 위에 막대, 시작선(점선). 한 문제의 보기는 같은 u 라 칸 크기가 같다.
  function barSvg({ n, s = 0, u = 10, c = 'blue' }) {
    const unit = 92 / u, left = 4;
    const track = Array.from({ length: u }, (_, index) => `<rect x="${round2(left + index * unit)}" y="6" width="${round2(unit)}" height="18" fill="none" stroke="#d6d8de" stroke-width="1"/>`).join('');
    return track + `<line x1="${left}" y1="1" x2="${left}" y2="29" stroke="#888" stroke-width="1.5" stroke-dasharray="3 2"/>` +
      `<rect x="${round2(left + s * unit)}" y="8" width="${round2(n * unit)}" height="14" rx="2" fill="${figColor(c)}" stroke="#222" stroke-width="2"/>`;
  }
  // ruler {s 시작 cm, n 길이 cm}: 0~10cm 자(1mm 가는 눈금, 5mm 중간, 1cm 긴 눈금과 수) 바로 위에 막대, 막대 양 끝에서 자까지 점선.
  function rulerSvg({ s, n }) {
    const unit = 8.6, zero = 7;
    const at = cm => round2(zero + cm * unit);
    let marks = '', labels = '';
    for (let mm = 0; mm <= 100; mm++) {
      const length = mm % 10 ? (mm % 5 ? 3 : 5) : 8;
      marks += `<line x1="${at(mm / 10)}" y1="24" x2="${at(mm / 10)}" y2="${24 + length}" stroke="#222" stroke-width="${mm % 10 ? 0.4 : 0.9}"/>`;
    }
    for (let cm = 0; cm <= 10; cm++) labels += `<text x="${at(cm)}" y="42">${cm}</text>`;
    const guide = cm => `<line x1="${at(cm)}" y1="18" x2="${at(cm)}" y2="24" stroke="#e5534b" stroke-width="1" stroke-dasharray="2 1.5"/>`;
    return `<rect x="${at(s)}" y="5" width="${round2(n * unit)}" height="13" rx="2" fill="${figColor('blue')}" stroke="#222" stroke-width="1.5"/>${guide(s)}${guide(s + n)}` +
      `<rect x="2" y="22" width="96" height="24" rx="2" fill="#fff4c9" stroke="#222" stroke-width="1.5"/>${marks}` +
      `<g font-family="sans-serif" font-size="7" font-weight="700" text-anchor="middle" fill="#222">${labels}</g>`;
  }
  // units {n 연필 길이, u 블록 수}: 위에 연필(끝이 n 칸째 블록 끝), 아래에 같은 크기 블록 u 개를 같은 시작선에서.
  function unitsSvg({ n, u = 10 }) {
    const unit = 92 / u, left = 4, end = left + n * unit, tip = Math.min(unit * 0.8, 7);
    const blocks = Array.from({ length: u }, (_, index) => `<rect x="${round2(left + index * unit)}" y="28" width="${round2(unit)}" height="${round2(Math.min(unit, 16))}" fill="#f2c230" stroke="#222" stroke-width="1.3"/>`).join('');
    return `<polygon points="${left},8 ${round2(end - tip)},8 ${round2(end)},15 ${round2(end - tip)},22 ${left},22" fill="${figColor('green')}" stroke="#222" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<line x1="${round2(end - tip)}" y1="8" x2="${round2(end - tip)}" y2="22" stroke="#222" stroke-width="1"/>` +
      `<line x1="${left}" y1="3" x2="${left}" y2="47" stroke="#888" stroke-width="1" stroke-dasharray="3 2"/>${blocks}`;
  }
  // cup {w 컵 너비, f 물 높이(0~1)}: 같은 높이의 곧은 컵(들이 = 너비 × 물 높이). 바닥선을 맞춰 보기끼리 높이를 견줄 수 있다.
  function cupSvg({ w, f }) {
    const bottom = 92, height = 78, left = 50 - w / 2, water = round2(height * f);
    return `<rect x="${round2(left)}" y="${round2(bottom - water)}" width="${round2(w)}" height="${water}" fill="#7cc4f2"/>` +
      `<path d="M${round2(left)} ${bottom - height} V${bottom} H${round2(left + w)} V${bottom - height}" fill="none" stroke="#222" stroke-width="3" stroke-linejoin="round"/>`;
  }
  const FIG_VIEW = { bar: '0 0 100 30', ruler: '0 0 100 50', units: '0 0 100 50' };
  // 가로로 긴 문제 그림(자·블록): 그림 칸 가로를 넓게 쓴다(css/battle-view.css .gb-visual .learning-wide).
  const isWideFigure = value => /^fig:\{"k":"(ruler|units)"/.test(String(value));
  function figureSvg(spec) {
    if (spec.k === 'bar') return barSvg(spec);
    if (spec.k === 'ruler') return rulerSvg(spec);
    if (spec.k === 'units') return unitsSvg(spec);
    if (spec.k === 'cup') return cupSvg(spec);
    if (spec.k === 'shape') return shapeSvg({ ...spec, x: 50, y: 52 });
    if (spec.k === 'scene') return spec.items.map(item => shapeSvg(item, 12)).join('');
    if (spec.k === 'cells') return cellsSvg(spec);
    if (spec.k === 'blocks') return blocksSvg(spec);
    if (spec.k === 'dots') return dotsSvg(spec);
    if (spec.k === 'arrow') return arrowSvg(spec);
    if (spec.k === 'pair') return pairSvg(spec);
    return '';
  }
  function figurePicture(key) {
    let spec;
    try { spec = JSON.parse(key); } catch { return null; }
    if (!spec || typeof spec !== 'object') return null;
    const body = figureSvg(spec);
    if (!body) return null;
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FIG_VIEW[spec.k] || '0 0 100 100'}">${body}</svg>`)}`;
  }
  // 시계(‘3:30’ = 3시 30분): 바늘 두 개짜리 둥근 시계를 SVG 로 그린다(그림 파일 없음). 짧은 바늘은 분만큼 다음 수 쪽으로 간다.
  // 시곗바늘: 끝에 화살촉을 단다. 시침은 파랑·짧게, 분침은 빨강·길게, 굵기는 같게.
  function clockHand(turn, length, width, color) {
    const angle = turn * 2 * Math.PI, sin = Math.sin(angle), cos = Math.cos(angle);
    const head = 7, half = width * .5 + 2.5;
    const point = (along, side) => `${(50 + sin * along + cos * side).toFixed(2)},${(50 - cos * along + sin * side).toFixed(2)}`;
    const [x, y] = point(length - head + 1, 0).split(',');
    return `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>` +
      `<polygon points="${point(length, 0)} ${point(length - head, half)} ${point(length - head, -half)}" fill="${color}"/>`;
  }
  function clockPicture(key) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(key);
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const numbers = Array.from({ length: 12 }, (_, index) => {
      const angle = (index + 1) / 12 * 2 * Math.PI;
      return `<text x="${(50 + Math.sin(angle) * 37.5).toFixed(2)}" y="${(50 - Math.cos(angle) * 37.5 + 3.6).toFixed(2)}">${index + 1}</text>`;
    }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#fff" stroke="#222" stroke-width="4"/>` +
      `<g font-family="sans-serif" font-size="10" font-weight="700" text-anchor="middle" fill="#222">${numbers}</g>` +
      clockHand(((hour % 12) + minute / 60) / 12, 22, 4.5, '#2f6fd6') + clockHand(minute / 60, 33, 4.5, '#e0453a') + '<circle cx="50" cy="50" r="4" fill="#222"/></svg>';
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  // 몇 시 몇 분 시계(‘clockm:3:25’, 7세부터 5분 단위, 2026-12-13): 테 안쪽에 분 눈금(5분 굵게·1분 가늘게)을 두고 숫자는 조금 안쪽(36→33),
  // 시침은 짧게, 분침은 길게, 굵기는 같게(2026-12-25 「긴바늘 작은바늘 크기 차이 있게」). 분 눈금 시계는 숫자가 안쪽이라 둘 다 조금 짧다. 보기 시계(option)는 칸이 작아 1분 눈금을 빼고 숫자를 크고 굵게 한다.
  // 몇 시·30분 시계(‘clock:’)는 위 clockPicture 를 쓴다.
  function minuteClockPicture(key, option = false) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(key);
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const at = (turn, radius) => [(50 + Math.sin(turn * 2 * Math.PI) * radius).toFixed(2), (50 - Math.cos(turn * 2 * Math.PI) * radius).toFixed(2)];
    let ticks = '';
    for (let step = 0; step < 60; step++) {
      const five = step % 5 === 0;
      if (option && !five) continue;
      const [x1, y1] = at(step / 60, 43.5), [x2, y2] = at(step / 60, five ? 39.5 : 41.5);
      ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#222" stroke-width="${five ? 1.8 : 0.8}"/>`;
    }
    const size = option ? 11 : 9, radius = option ? 34 : 34.5;
    const numbers = Array.from({ length: 12 }, (_, index) => {
      const [x, y] = at((index + 1) / 12, radius);
      return `<text x="${x}" y="${(Number(y) + size * 0.36).toFixed(2)}">${index + 1}</text>`;
    }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#fff" stroke="#222" stroke-width="4"/>${ticks}` +
      `<g font-family="sans-serif" font-size="${size}" font-weight="${option ? 900 : 700}" text-anchor="middle" fill="#222">${numbers}</g>` +
      clockHand(((hour % 12) + minute / 60) / 12, 20, 4.5, '#2f6fd6') + clockHand(minute / 60, 30, 4.5, '#e0453a') + '<circle cx="50" cy="50" r="4" fill="#222"/></svg>';
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  // ‘작은 ’으로 시작하고 그림이 있는 낱말. 그림을 작게 그린다(큰 것은 보통 크기).
  const isSmall = word => /^작은 /.test(String(word == null ? '' : word).trim()) && Boolean(picture(word));
  // 그림만 보이는 값(수학 같다·다르다): ‘pokemon:25’(PokeAPI 3D 앞모습)·‘learn:사과’(ARASAAC)·‘shape:빨간 세모’(도형).
  // 같은 그림 여러 장은 ‘#1’·‘#2’ 로만 구별한다(같은 파일·같은 크기). 그림 값이 아니거나 그림이 없으면 null.
  // ‘clock:3:30’·‘clockm:3:25’(몇 시 몇 분, 분 눈금) 은 코드로 그린 시계, ‘position:table-on-cat’ 은 위치 문제 그림(img/art/position).
  // ‘fig:{…}’ 는 사고력 문제 그림(도형·규칙 줄·칸 모양·반쪽·쌓기나무·조각), figurePicture 가 SVG 로 그린다.
  const PICTURE_TOKEN = /^(pokemon|learn|shape|clockm|clock|position|fig):([^#]+)(?:#\d+)?$/;
  // option: 보기 칸에 그리는 그림(몇 시 몇 분 시계만 보기용 얼굴이 따로 있다).
  function tokenPicture(value, { option = false } = {}) {
    const match = PICTURE_TOKEN.exec(String(value == null ? '' : value));
    if (!match) return null;
    const [, kind, key] = match;
    if (kind === 'pokemon') return /^\d+$/.test(key) && Number(key) >= 1 && Number(key) <= 493 ? global.PokemonAssets.image(Number(key)) : null;
    if (kind === 'clock') return clockPicture(key);
    if (kind === 'clockm') return minuteClockPicture(key, option);
    if (kind === 'fig') return figurePicture(key);
    if (kind === 'position') return /^[a-z]+-[a-z]+-[a-z]+$/.test(key) ? `img/art/position/${key}.webp` : null;
    if (kind === 'shape') return shapePicture(key);
    // ‘learn:🍎’ 처럼 이모지로 적은 그림 값은 그림판 표(이모지 → 낱말)로 낱말을 찾는다(영어 듣기 문제의 그림 보기).
    const cell = cells.get(key.replace(/[\uFE0E\uFE0F]/g, ''));
    return picture(cell ? cell.name : key);
  }
  // 보기 네 개의 그림. 하나라도 없으면 null(그림과 글자만인 보기가 섞이면 어색하므로 모두 글자로 둔다).
  // shapesOnly: 문제에 이미 그림이 있으면 낱말 그림은 붙이지 않고(답이 드러남) 도형 보기만 그림으로 고르게 한다.
  // 색 없는 모양 이름만인 보기(‘동그라미, 네모, 별, 하트’)는 모두 같은 색 도형 그림으로 맞춘다(별만 낱말 그림이면 섞인다).
  // 그림 값 보기(‘pokemon:25’ 등)는 그림 자체가 보기라 언제나 그림.
  function optionPictures(options, { shapesOnly = false } = {}) {
    if (!Array.isArray(options) || !options.length) return null;
    if (options.every(option => tokenPicture(option))) return options.map(option => tokenPicture(option, { option: true }));
    if (!shapesOnly && options.every(option => own(SHAPE_FILES, option))) return options.map(option => shapePicture(`파란 ${option}`));
    const sources = options.map(shapesOnly ? shapePicture : picture);
    return sources.every(Boolean) ? sources : null;
  }
  // 도형 그림 한 칸. 그림이 안 불러와져도 이름(답)이 글자로 보이지 않게 alt 는 ‘모양’으로만 둔다.
  const shapeImage = source => `<img class="learning-picture learning-shape" src="${source}" alt="모양" draggable="false">`;
  const escapeText = text => String(text).replace(/[&<>"']/g, character => escapedCharacters[character]);
  // 그림 줄의 한 칸: 도형은 이름을 숨기고, 낱말 그림은 낱말을 alt 로. ‘작은 ’ 낱말은 작게.
  function itemImage(item) {
    // 그림 값(‘fig:…’ 사고력 그림 등)은 이름 없이 그림만.
    const token = tokenPicture(item);
    if (token) return `<img class="learning-picture" src="${token}" alt="그림" draggable="false">`;
    const shape = shapePicture(item);
    if (shape) return shapeImage(shape);
    return `<img class="learning-picture${isSmall(item) ? ' learning-small' : ''}${isWide(item) ? ' learning-wide' : ''}" src="${picture(item)}" alt="${escapeText(item)}" draggable="false">`;
  }
  // ‘빨간 세모’ 하나, 또는 쉼표로 늘어놓은 그림 줄(‘빨간 세모, 파란 네모, ?’·‘사과, 바나나, ?’·‘작은 공, 큰 공, ?’, ?는 빈칸).
  // 낱말 하나(‘수박’ 등 받침 문제)는 글자로 보여 주는 문제라 그림으로 바꾸지 않는다.
  function sequenceHtml(value) {
    const items = String(value).split(', ');
    if (items.length === 1) return shapePicture(items[0]) ? shapeImage(shapePicture(items[0])) : null;
    if (!items.every(item => item === '?' || picture(item) || tokenPicture(item)) || !items.some(item => item !== '?')) return null;
    const cells = items.map(item => item === '?' ? '<span class="learning-blank" aria-label="빈칸">?</span>' : itemImage(item));
    // 지폐처럼 가로로 긴 그림은 두 칸을 차지한다.
    const width = items.reduce((sum, item) => sum + (isWide(item) ? 2 : 1), 0);
    return `<span class="learning-sequence" style="--cells:${width}">${cells.join('')}</span>`;
  }

  // 세로셈(‘vertical:38+47’·‘vertical:52-27’, 초2 도전+): 두 자리 수 둘을 자리 맞춰 세로로, 맨 아래 줄은 ?(답).
  // 그림 파일이 아니라 글자로 그려 화면 글씨체(Adventure Round)를 그대로 쓴다. 칸 모양은 css/battle-view.css .learning-vertical.
  function verticalHtml(value) {
    const match = /^vertical:(\d{2})([+-])(\d{2})$/.exec(String(value));
    if (!match) return null;
    const [, top, sign, bottom] = match;
    const cell = text => `<b>${text}</b>`;
    const label = `세로셈 ${top} ${sign === '+' ? '더하기' : '빼기'} ${bottom}`;
    return `<span class="learning-vertical" role="img" aria-label="${label}">` +
      cell('') + cell(top[0]) + cell(top[1]) +
      cell(sign === '+' ? '+' : '−') + cell(bottom[0]) + cell(bottom[1]) +
      '<b class="is-answer">?</b></span>';
  }
  function html(value) {
    if (value === null || value === undefined) return '';
    const vertical = verticalHtml(value);
    if (vertical) return vertical;
    // 그림 값 하나(같다·다르다 문제 그림). 이름이 답의 실마리가 되지 않게 alt 는 ‘그림’만.
    const token = tokenPicture(value);
    if (token) return `<img class="learning-picture${isWideFigure(value) ? ' learning-wide' : ''}" src="${token}" alt="그림" draggable="false">`;
    const sequence = sequenceHtml(value);
    if (sequence) return sequence;
    let output = '';
    for (const character of String(value)) {
      // 같은 그림의 텍스트/이모지 표시 선택자는 셀 판별에 영향을 주지 않는다.
      if (decoration.test(character)) continue;
      const cell = cells.get(character);
      const source = cell ? picture(cell.name) : null;
      if (source) {
        output += `<img class="learning-picture" src="${source}" alt="${cell.name}" draggable="false">`;
      } else if (cell) {
        const x = Number((cell.index % 8 / 7 * 100).toFixed(6));
        const y = Number((Math.floor(cell.index / 8) / 7 * 100).toFixed(6));
        output += `<span class="learning-picture" role="img" aria-label="${cell.name}" style="background-position:${x}% ${y}%"></span>`;
      } else if (unsupportedEmoji.test(character)) {
        // 새 문제가 추가되어 아직 그림이 없더라도 기기별 이모지를 다시 노출하지 않는다.
        output += '<span class="learning-picture-unavailable" role="img" aria-label="그림">그림</span>';
      } else {
        // 숫자·알파벳·일반 문자는 보존하되 HTML에 넣기 전에 반드시 이스케이프한다.
        output += escapedCharacters[character] || character;
      }
    }
    return output;
  }

  // 셈 그림(낱개·10개 묶음)에 그릴 것. 문제마다 한 가지(문제 id 로 고정)라 한 문제 안에서는 모두 같다. 문장에는 그림 이름이 없다.
  // ‘몇 개’로 묻는 문제는 물건(몬스터볼·낱말 그림)만 — 포켓몬은 ‘마리’라 문장과 어긋난다. 그 밖(덧셈·뺄셈 등)은 도트 포켓몬도.
  // 도트 포켓몬: 필드 동행 걷기 그림(js/data/field-sprites.js)의 앞모습 첫 칸을 잘라 쓴다(새 그림 없음, 2026-11-13 사용자).
  const COUNT_POKEMON = [25, 1, 4, 7, 133, 39, 52, 54, 175, 152, 155, 158, 255, 258, 387, 393, 183, 216];
  // 몬스터볼은 CSS 기본 낱개 그림(battle-view.css .gb-count i)이라 따로 바꾸지 않는다(null).
  const COUNT_THINGS = ['몬스터볼', '사과', '딸기', '공', '귤'];
  // CSS 변수 속 url() 은 그 변수를 쓰는 스타일시트(css/) 기준으로 풀려 그림을 못 찾는다. 화면에서는 문서 기준 전체 주소로 바꾼다.
  const fullUrl = source => `url('${global.document?.baseURI ? new URL(source, global.document.baseURI).href : source}')`;
  function spriteArt(id) {
    const walk = global.FIELD_SPRITES?.[id]?.walk;
    const row = walk?.directionRows?.down;
    const bounds = walk?.frameGeometry?.[row]?.[0]?.bounds;
    const source = global.PokemonAssets.sprite(walk);
    if (!source || !Array.isArray(bounds)) return null;
    // 몸(bounds)을 감싸는 정사각형. 칸 밖(옆 칸 그림)이 비치지 않게 칸 안으로 당긴다.
    const [x, y, width, height] = bounds;
    const side = Math.min(walk.frameWidth, walk.frameHeight, Math.max(width, height) + 2);
    const inside = (start, limit) => Math.max(0, Math.min(limit - side, Math.round(start)));
    const left = inside(x + width / 2 - side / 2, walk.frameWidth);
    const top = row * walk.frameHeight + inside(y + height / 2 - side / 2, walk.frameHeight);
    // 값은 낱개 크기(--ball) 한 칸을 1로 본 비율. 크기는 그린 뒤 game.js fitCounting 이 정한다.
    return { className: 'is-sprite', style: `--count-art:${fullUrl(source)};--count-sheet-w:${walk.sheetWidth / side};--count-sheet-h:${walk.sheetHeight / side};--count-x:${left / side};--count-y:${top / side}` };
  }
  function wordArt(word) {
    const source = picture(word);
    return source ? { className: 'is-learn', style: `--count-art:${fullUrl(source)}` } : null;
  }
  const questionNumber = question => Number(String(question?.id || '').replace(/\D/g, '')) || 0;
  function countingArt(question) {
    const prompt = String(question?.prompt || '');
    const pool = [...(/몇 개/.test(prompt) ? [] : COUNT_POKEMON), ...COUNT_THINGS];
    const choice = pool[questionNumber(question) % pool.length];
    if (choice === '몬스터볼') return null;
    return typeof choice === 'number' ? spriteArt(choice) : wordArt(choice);
  }

  // 가르기는 두 무더기와 빈칸으로 표시한다. 큰 수의 10개는 그림 하나 + ‘10’ 상자로 줄여
  // 100까지도 그림 백 개를 빽빽하게 그리지 않는다. 구할 무더기의 합계 숫자는 노출하지 않는다.
  function splittingHtml({ left, right }, question) {
    const bundled = left + right > 20;
    const balls = count => '<i></i>'.repeat(count);
    const block = count => {
      const tens = Math.floor(count / 10), ones = count % 10;
      const ten = bundled ? '<span class="learning-ten"><i></i><b>10</b></span>' : `<span class="gb-ten">${balls(10)}</span>`;
      const packs = tens ? `<span class="gb-count-packs" style="--columns:${Math.min(3, tens)}">${ten.repeat(tens)}</span>` : '';
      const singles = ones ? `<span class="gb-count-ones" style="--columns:${Math.min(5, ones)}">${balls(ones)}</span>` : '';
      return `<span class="gb-count-block">${packs}${singles}</span>`;
    };
    const art = countingArt(question);
    return `<div class="gb-count gb-count--large${art ? ' ' + art.className : ''}"${art ? ` style="${art.style}"` : ''} aria-hidden="true"><span class="gb-count-part">${block(left)}</span><span class="gb-count-part is-unknown"><b class="gb-count-mark">?</b>${block(right)}</span></div>`;
  }

  // 6세 이하 덧셈·뺄셈 그림 힌트(questions.js sumPicture → question.sum, lat.md/math-picture-hints-2026-12-13.md).
  // 무더기마다 남은 친구 → 떠난 친구(<s>: 흐리게 + X, css/battle-view.css) 순서로 그리고 무더기 사이에 + 를 둔다.
  // 한 문제 안에서는 같은 도트 포켓몬(문제 id 로 고정, 물건은 쓰지 않는다). 10마리는 다섯씩 두 줄 한 묶음 상자, 나머지는 한 줄 다섯까지 낱개.
  // 빈칸(□)이 가리키는 쪽은 가르기처럼 점선 테두리 위에 ? 를 단다. 크기(--ball)는 그린 뒤 game.js fitCounting 이 칸에 맞춘다.
  function sumHtml(question) {
    const groups = (question?.sum || []).filter(group => group.count > 0);
    if (!groups.length) return '';
    if (question.story) return sumBox(question, slotsHtml(groups), ' gb-slots');
    const pile = (count, cell) => {
      if (!count) return '';
      const tens = Math.floor(count / 10), ones = count % 10;
      const packs = tens ? `<span class="gb-count-packs" style="--columns:${Math.min(3, tens)}">${`<span class="gb-ten">${cell.repeat(10)}</span>`.repeat(tens)}</span>` : '';
      const singles = ones ? `<span class="gb-count-ones" style="--columns:${Math.min(5, ones)}">${cell.repeat(ones)}</span>` : '';
      return `<span class="gb-count-block">${packs}${singles}</span>`;
    };
    const row = html => `<span class="gb-count-group">${html}</span>`;
    const asked = html => `<span class="gb-count-part is-unknown"><b class="gb-count-mark">?</b>${row(html)}</span>`;
    const groupHtml = ({ count, gone, ask }) => {
      const kept = pile(count - gone.reduce((total, value) => total + value, 0), '<i></i>');
      const away = gone.map(value => pile(value, '<s><i></i></s>')).join('');
      if (ask === 'all') return asked(kept + away);
      return row(kept + (ask === 'gone' ? asked(away) : away));
    };
    return sumBox(question, groups.map(groupHtml).join('<b>+</b>'));
  }
  function sumBox(question, inner, extraClass = '') {
    // 걷기 그림을 못 찾으면 CSS 기본 낱개(몬스터볼)로 그린다.
    const art = spriteArt(COUNT_POKEMON[questionNumber(question) % COUNT_POKEMON.length]);
    return `<div class="gb-count gb-count--large gb-sum${extraClass}${art ? ' ' + art.className : ''}"${art ? ` style="${art.style}"` : ''} aria-hidden="true">${inner}</div>`;
  }
  // 이야기가 있는 빈칸 셈(question.story, lat.md/blank-slots-2026-12-21.md): 전체 수만큼 자리를 다섯씩 두 줄, 10자리 한 묶음으로 그린다.
  // 있는 친구 <i>, 더 와야 하는 빈자리 <u>, 떠난 친구 <s>. 빈자리 모양은 css/battle-view.css 의 .gb-slots u > i 한 규칙이다.
  // 21부터는 꽉 찬 묶음을 반 크기로 왼쪽에 쌓고 세어야 할 마지막 묶음만 크게 둔다.
  function slotsHtml(groups) {
    const asked = groups.find(group => group.ask);
    const total = groups.reduce((sum, group) => sum + group.count, 0);
    const empty = asked.ask === 'all' ? asked.count : 0;
    const gone = asked.ask === 'gone' ? asked.gone.reduce((sum, value) => sum + value, 0) : 0;
    const cells = [
      ...Array(total - empty - gone).fill('<i></i>'),
      ...Array(empty).fill('<u><i></i></u>'),
      ...Array(gone).fill('<s><i></i></s>')
    ];
    const packs = [];
    for (let start = 0; start < total; start += 10) packs.push(`<span class="gb-ten">${cells.slice(start, start + 10).join('')}</span>`);
    if (total <= 20) return `<span class="gb-count-packs">${packs.join('')}</span>`;
    return `<span class="gb-count-group"><span class="gb-full-tens">${packs.slice(0, -1).join('')}</span>${packs.at(-1)}</span>`;
  }

  global.LearningArt = Object.freeze({ html, picture, optionPictures, shapePicture, isSmall, countingArt, tokenPicture, splittingHtml, figurePicture, sumHtml, countPokemon: Object.freeze([...COUNT_POKEMON]) });
})(typeof window === 'undefined' ? globalThis : window);
