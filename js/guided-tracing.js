// 안내와 채점이 같은 획 경로를 쓰는 글씨 연습장.
(function (root) {
  'use strict';

  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function pathOf(path) {
    const points = (Array.isArray(path) ? path : path.points).filter((point, index, all) => !index || distance(all[index - 1], point) > .0001);
    const lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
    return { points, lengths, length: lengths.at(-1) || 0, glyphIndex: path.glyphIndex || 0 };
  }

  function at(path, amount) {
    const points = path.points;
    if (points.length < 2) return { ...points[0], angle: 0 };
    const length = clamp(amount, 0, path.length);
    let i = 1;
    while (i < points.length - 1 && path.lengths[i] <= length) i++;
    const a = points[i - 1], b = points[i];
    const t = (length - path.lengths[i - 1]) / (path.lengths[i] - path.lengths[i - 1]);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  // 판정 기준 숫자(2026-12-12 「넓은 범위 허용하랬지 중간부터 화살표가 멈추게 하라고는 안 했어」「아무데나 써지네」).
  // 바꾸면 .test/tracing-judge.test.mjs 의 따라 쓴 사례·낙서 사례가 지켜 준다.
  // 커버리지: 획마다 화살표가 손가락을 따라 직접 지나가야 하는 최소 비율. 나머지는 벗어났다 돌아올 때 건너뛸 수 있다.
  const TRACE_COVERAGE = .65;
  // 따라붙을 때 손가락이 가는 쪽과 획 방향 사이 각의 코사인 하한(60도). 획을 가로지르는 낙서는 따라붙지 못한다.
  const CATCH_UP_COS = .5;
  // 벗어남: 글자 밖(허용 폭 바깥)에 그은 선 길이 ÷ 글자 획 길이의 한도.
  const OFF_LIMIT = .5;
  // 순서·방향을 바꿔 쓴 글자(「다 썼어요」)는 화살표 없이 채점하므로 허용 폭을 이만큼 좁힌다. 글자 위를 지그재그로 훑는 낙서가 획을 따라간 것으로 잡히지 않는다.
  const REORDER_TOLERANCE = .75;

  // 경로의 low~high 구간에서 point 와 가장 가까운 자리. 거리가 같으면 앞쪽 자리를 고른다.
  function nearest(path, point, low, high) {
    let best = null;
    for (let i = 1; i < path.points.length; i++) {
      if (path.lengths[i] < low || path.lengths[i - 1] > high) continue;
      const a = path.points[i - 1], b = path.points[i];
      const segment = path.lengths[i] - path.lengths[i - 1];
      const t = clamp(((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (segment * segment), Math.max(0, (low - path.lengths[i - 1]) / segment), Math.min(1, (high - path.lengths[i - 1]) / segment));
      const offset = distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      const amount = path.lengths[i - 1] + segment * t;
      if (!best || offset < best.offset - .001 || (Math.abs(offset - best.offset) <= .001 && amount < best.amount)) best = { amount, offset };
    }
    return best;
  }

  // 순수 진행기. paths는 point[][] 또는 {points, glyphIndex}[]이며 좌표 단위는 tolerance와 같다.
  // begin/move/end는 한 번의 손짓, restore는 되돌리기·크기 변경 뒤의 진행 복원에 쓴다.
  function createTracker(paths, options = {}) {
    const strokes = paths.map(pathOf).filter(path => path.points.length);
    const tolerance = Math.max(.5, options.tolerance || 10);
    const maxStep = options.maxStep || tolerance * 3;
    const skipLimit = 1 - (options.coverage ?? TRACE_COVERAGE);
    // skipped: 지금 획에서 따라붙으며 건너뛴 길이.
    let strokeIndex = 0, walked = 0, skipped = 0, attached = false, previous = null;

    function state() {
      const complete = strokeIndex >= strokes.length;
      const path = strokes[Math.min(strokeIndex, strokes.length - 1)];
      return {
        strokeIndex, strokeCount: strokes.length, progress: complete ? 1 : path.length ? walked / path.length : 0,
        complete, marker: path ? at(path, complete ? path.length : walked) : { x: 0, y: 0, angle: 0 },
        glyphIndex: path?.glyphIndex || 0, skipped: complete || !path?.length ? 0 : skipped / path.length
      };
    }
    function begin(point) {
      previous = point;
      attached = strokeIndex < strokes.length && distance(point, state().marker) <= tolerance;
      return state();
    }
    // 끝점을 정확히 찍기 어려운 다섯 살도 끝 부근까지 따라오면 다음 획으로 간다.
    // 짧은 점획과 폐곡선은 적게만 양보해, 점 하나나 원의 앞부분만으로 끝나지 않게 한다.
    function finishNearEnd(path) {
      const closed = distance(path.points[0], path.points.at(-1)) < Math.max(1, path.length * .01);
      const finishSlack = path.length < 20 ? path.length * .06 : Math.min(closed ? 8 : 16, path.length * (closed ? .08 : .12));
      if (path.length - walked > Math.max(.01, finishSlack)) return;
      strokeIndex++;
      walked = 0;
      skipped = 0;
      attached = false;
    }
    function along(path, amount, from, point) {
      const angle = at(path, amount).angle;
      return ((point.x - from.x) * Math.cos(angle) + (point.y - from.y) * Math.sin(angle)) / distance(from, point) >= CATCH_UP_COS;
    }
    // 손가락이 획을 벗어났다가 앞쪽 경로로 돌아오면 화살표가 그 자리로 따라붙는다. 멈춘 화살표 자리까지 되돌아갈 필요가 없다.
    // 건너뛴 길이는 획마다 skipLimit 까지만 받아, 점을 찍거나 끝만 그어서는 획이 끝나지 않는다.
    // 획을 거의 다 쓰고 손을 뗀 채 다음 획을 쓰기 시작하면 남은 부분을 건너뛰고 다음 획으로 넘어간다.
    function catchUp(from, point) {
      const step = distance(from, point);
      if (!step || step > maxStep) return;
      const path = strokes[strokeIndex];
      const budget = Math.max(0, path.length * skipLimit - skipped);
      const here = nearest(path, point, walked, walked + budget);
      if (here && here.offset <= tolerance && here.amount > walked + .001 && along(path, here.amount, from, point)) {
        skipped += here.amount - walked;
        walked = here.amount;
        attached = true;
        finishNearEnd(path);
        return;
      }
      const next = strokes[strokeIndex + 1];
      if (!next || path.length - walked > budget) return;
      const there = nearest(next, point, 0, next.length * skipLimit);
      if (!there || there.offset > tolerance || !along(next, there.amount, from, point)) return;
      strokeIndex++;
      walked = skipped = there.amount;
      attached = true;
      finishNearEnd(next);
    }
    // 화살표가 먼저 가 있는 동안 그 뒤쪽 획을 따라 쓴 길이는 건너뛴 길이에서 돌려준다.
    // 나란한 앞 획(ㅊ 꼭지)을 조금 낮게 써서 화살표가 다음 가로획 가운데로 먼저 갔더라도, 그 가로획을 처음부터 쓰면 건너뛴 것으로 치지 않는다.
    function retraced(from, point) {
      const step = distance(from, point);
      if (!skipped || !step || step > maxStep) return;
      const path = strokes[strokeIndex];
      const behind = nearest(path, point, 0, walked);
      if (behind && behind.offset <= tolerance && along(path, behind.amount, from, point)) skipped = Math.max(0, skipped - step);
    }
    // 지금 획을 손가락이 이어서 따라가는 보통의 전진. 나아갔으면 true.
    function follow(from, point) {
      const step = distance(from, point);
      if (step > maxStep) { attached = false; return false; }
      const path = strokes[strokeIndex];
      // 가까운 교차점이나 닫힌 획의 끝으로 뛰지 않도록 현재 위치 바로 다음만 찾는다.
      // 모서리에서 손이 안쪽으로 흔들려도 지나온 획에 다시 붙잡히지 않는다.
      const candidate = nearest(path, point, walked, Math.min(path.length, walked + Math.min(maxStep, step * 1.5 + .01)));
      if (!candidate || candidate.offset > tolerance) { attached = false; return false; }
      if (candidate.amount <= walked + .001) return false;
      const marker = at(path, walked);
      const next = at(path, candidate.amount);
      // 역방향 또는 획과 직각으로 지나가는 교차 입력은 전진으로 세지 않는다.
      if ((point.x - from.x) * (next.x - marker.x) + (point.y - from.y) * (next.y - marker.y) <= 0) return false;
      // 모서리를 가로질러 쓰지 않도록 입력 선분의 중간도 경로에 붙어 있어야 한다.
      const middle = { x: (from.x + point.x) / 2, y: (from.y + point.y) / 2 };
      if (distance(middle, at(path, (walked + candidate.amount) / 2)) > tolerance * 1.4) { attached = false; return false; }
      walked = candidate.amount;
      finishNearEnd(path);
      return true;
    }
    function move(point) {
      if (strokeIndex >= strokes.length || !previous) return state();
      const from = previous;
      previous = point;
      if (!attached && distance(point, state().marker) <= tolerance) { attached = true; return state(); }
      const stroke = strokeIndex, amount = walked;
      // 이어서 따라가지 못한 이동은 앞쪽 경로나 다음 획에 따라붙을 수 있는지 본다.
      if (!(attached && follow(from, point))) catchUp(from, point);
      if (stroke === strokeIndex && amount === walked) retraced(from, point);
      return state();
    }
    return {
      get progress() { return state(); }, begin, move,
      end() { previous = null; attached = false; },
      reset() { strokeIndex = 0; walked = 0; skipped = 0; previous = null; attached = false; },
      restore(saved) {
        strokeIndex = clamp(Math.floor(saved.strokeIndex || 0), 0, strokes.length);
        const length = strokeIndex < strokes.length ? strokes[strokeIndex].length : 0;
        walked = length * clamp(saved.progress || 0, 0, 1);
        skipped = length * clamp(saved.skipped || 0, 0, 1);
        previous = null;
        attached = false;
      }
    };
  }

  // 관측한 두 손가락 자리 사이를 촘촘히 나눠 진행기에 넣는다. 중간 위치가 빠져도 실제로 그리는 직선을 따라 판정한다.
  // 획이 넘어가면 멈춘다. 꺾이는 경로를 건너뛰면 중간 위치에서 판정이 끊긴다.
  function feed(tracker, from, to, sampleStep) {
    const before = tracker.progress;
    const steps = Math.min(128, Math.ceil(distance(from, to) / sampleStep));
    let after = before;
    for (let i = 1; i <= steps && after.strokeIndex === before.strokeIndex; i++) {
      after = tracker.move({ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps });
    }
    return after;
  }

  // 순수 채점. paths 는 글자 획 경로, ink 는 쓴 선(손짓마다 점 배열), 좌표 단위는 options.tolerance 와 같다.
  // followed: 화살표 순서대로 끝까지 썼거나(options.complete), 순서·방향을 바꿨어도 쓴 선이 획 하나하나를 따라갔다. 벗어남이 한도 안일 때만 본다.
  // off: 벗어남. 어느 획에서도 허용 폭보다 먼 곳에 그은 길이 ÷ 글자 획 길이.
  function judge(paths, ink, options = {}) {
    const strokes = paths.map(pathOf).filter(path => path.points.length);
    const tolerance = Math.max(.5, options.tolerance || 10);
    const sampleStep = options.sampleStep || tolerance / 3;
    const pieces = ink.flatMap(stroke => stroke.slice(1).flatMap((to, index) => {
      const from = stroke[index], count = Math.max(1, Math.ceil(distance(from, to) / sampleStep));
      return Array.from({ length: count }, (_, i) => ({
        x: from.x + (to.x - from.x) * (i + .5) / count, y: from.y + (to.y - from.y) * (i + .5) / count, length: distance(from, to) / count
      }));
    }));
    // 획을 감싼 상자에서 허용 폭보다 먼 조각은 그 획과 거리를 재지 않는다(칸 전체 낙서는 조각이 수천 개다).
    const boxes = strokes.map(path => {
      const xs = path.points.map(point => point.x), ys = path.points.map(point => point.y);
      return { left: Math.min(...xs) - tolerance, right: Math.max(...xs) + tolerance, top: Math.min(...ys) - tolerance, bottom: Math.max(...ys) + tolerance };
    });
    const onLetter = piece => strokes.some((path, index) => {
      const box = boxes[index];
      if (piece.x < box.left || piece.x > box.right || piece.y < box.top || piece.y > box.bottom) return false;
      return (nearest(path, piece, 0, path.length)?.offset ?? distance(piece, path.points[0])) <= tolerance;
    });
    const outside = pieces.reduce((sum, piece) => sum + (onLetter(piece) ? 0 : piece.length), 0);
    const total = strokes.reduce((sum, path) => sum + path.length, 0);
    const off = total ? outside / total : 0;
    const follows = points => {
      const tracker = createTracker([points], { ...options, tolerance: tolerance * REORDER_TOLERANCE });
      return ink.some(stroke => {
        if (!stroke.length) return false;
        tracker.begin(stroke[0]);
        for (let i = 1; i < stroke.length && !tracker.progress.complete; i++) feed(tracker, stroke[i - 1], stroke[i], sampleStep);
        tracker.end();
        return tracker.progress.complete;
      });
    };
    // 벗어남이 한도를 넘은 낙서는 획을 따라갔는지 따져 보지 않는다(칸을 가득 칠한 낙서를 획마다 맞춰 보느라 멈칫하지 않게).
    const within = off <= (options.offLimit ?? OFF_LIMIT);
    const followed = within && ink.some(stroke => stroke.length) && strokes.length > 0 && (Boolean(options.complete) || strokes.every(path => follows(path.points) || follows(path.points.slice().reverse())));
    return { followed, off, pass: followed };
  }

  // 글자 배율에서 판정 폭을 정한다. 연습장과 시험이 같은 숫자를 쓴다.
  function tolerances(scale, latin) {
    // 받침의 짧은 가로획과 원 사이가 붙지 않도록 한글은 가는 획을 쓴다.
    const guideWidth = Math.max(latin ? 8 : 5, scale * (latin ? 8.5 : 5.2));
    const maxStep = Math.max(12, scale * (latin ? 13 : 6)) * 3;
    // 다섯 살의 손떨림을 24~36px 받고, 본보기가 바깥으로 넓어진 만큼을 더한다.
    return { guideWidth, maxStep, tolerance: clamp(guideWidth * 1.15, 24, 36) + EXTRA_RADIUS * scale, sampleStep: Math.min(10, maxStep / 2) };
  }

  function layer(width, height) {
    const canvas = root.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext('2d') };
  }

  function polyline(ctx, path, amount = path.length) {
    if (!path.points.length || amount < 0) return;
    ctx.beginPath();
    ctx.moveTo(path.points[0].x, path.points[0].y);
    for (let i = 1; i < path.points.length; i++) {
      if (path.lengths[i] > amount) break;
      ctx.lineTo(path.points[i].x, path.points[i].y);
    }
    const end = at(path, amount);
    ctx.lineTo(end.x + .001, end.y + .001);
    ctx.stroke();
  }

  // 진행 칠하기 지도(2026-11-30 「그려진 모양 좀 이상하네」): 굵기를 정한 둥근 선을 획 중심선 위에 그으면
  // 꼭짓점(V 아래)이 둥글게 뭉개지고, 중심선 끝의 꺾임(V 오른쪽 위)이 갈고리로 보이고, 글꼴 굵기와 달라 회색이 삐져나왔다.
  // 대신 글자 윤곽 안 칸마다 가장 가까운 중심선 자리(몇 번째 획·획 시작에서 얼마)를 한 번 구해 두고,
  // 지나온 자리에 속한 칸만 칠한다. 그러면 칠해진 모양이 회색 글자 모양과 꼭 같다.
  // 글꼴 골격 끝의 짧은 꺾임(V 오른쪽 위 갈고리, ㅓ 가로획 끝이 세로획을 따라 내려간 꼬리)을 칠하기 지도에서만 뺀다.
  // 끝에서 hook 길이 안에서 앞쪽 방향과 40도 넘게 꺾이는 곳부터 끝까지가 꼬리다. 진행기(판정) 경로는 그대로 둔다.
  function hookless(path, hook) {
    const points = path.points, lengths = path.lengths, total = path.length;
    const turn = (a, b, c) => {
      const first = Math.atan2(b.y - a.y, b.x - a.x), second = Math.atan2(c.y - b.y, c.x - b.x);
      const difference = Math.abs(first - second) % (Math.PI * 2);
      return Math.min(difference, Math.PI * 2 - difference) > Math.PI * 40 / 180;
    };
    const behind = (index, reach) => { let j = index; while (j > 0 && lengths[index] - lengths[j] < reach) j--; return j; };
    const ahead = (index, reach) => { let j = index; while (j < points.length - 1 && lengths[j] - lengths[index] < reach) j++; return j; };
    let to = points.length - 1, from = 0;
    // 끝 쪽: 끝에서 가장 먼 꺾임부터 자른다. 짧은 획(꼬리 길이의 두 배도 안 되는 획)은 자르지 않는다.
    for (let k = 1; k < points.length - 1; k++) {
      if (total - lengths[k] > hook || lengths[k] < hook * 2) continue;
      if (turn(points[behind(k, hook)], points[k], points.at(-1))) { to = k; break; }
    }
    for (let k = points.length - 2; k > 0; k--) {
      if (lengths[k] > hook || total - lengths[k] < hook * 2) continue;
      if (turn(points[0], points[k], points[ahead(k, hook)])) { from = k; break; }
    }
    return { from, to };
  }

  // 본보기와 초록 정답은 같은 굵기의 글꼴 윤곽을 쓴다. 보이는 선이 넓어진 만큼만 판정 폭도 더한다.
  const BOLD_UNITS = 3.8;
  const EXTRA_RADIUS = (BOLD_UNITS - 1.6) / 2;
  function glyphShape(target, outline, bold, color) {
    target.fillStyle = target.strokeStyle = color;
    target.fill(outline);
    target.lineWidth = bold;
    target.lineJoin = 'round';
    target.stroke(outline);
  }

  function fillMap(paths, outline, width, height, scaleUnit, bold) {
    const probe = layer(width, height);
    glyphShape(probe.ctx, outline, bold, '#000');
    const rgba = probe.ctx.getImageData(0, 0, width, height).data;
    const segments = [];
    paths.forEach((path, owner) => {
      const { from, to } = hookless(path, scaleUnit * 8);
      for (let i = from + 1; i <= to; i++) segments.push({ owner, a: path.points[i - 1], b: path.points[i], start: path.lengths[i - 1], length: path.lengths[i] - path.lengths[i - 1], first: i === from + 1, last: i === to });
    });
    // 칸마다 모든 선분을 보지 않도록 격자에 나눠 담고 주변 3×3 칸만 본다. 글자 안 칸은 거의 다 중심선에서 글꼴 8단위 안이고,
    // 그보다 멀면(뾰족한 꼭짓점 끝 등, 드묾) 전부 본다.
    const cell = Math.max(8, scaleUnit * 8);
    const columns = Math.ceil(width / cell) + 1, buckets = new Map();
    for (const segment of segments) {
      const [x0, x1] = [segment.a.x, segment.b.x].sort((p, q) => p - q), [y0, y1] = [segment.a.y, segment.b.y].sort((p, q) => p - q);
      for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
        const key = cy * columns + cx;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(segment);
      }
    }
    // 획마다 가장 가까운 거리. 두 획이 만나는 곳(ㅊ 가로획 가운데서 내려오는 ㅅ 등)은 먼저 쓰는 획이 거의 같은 거리면 먼저 쓰는 획에 준다.
    // 그래야 방금 다 쓴 획 가운데가 다음 획 몫으로 비어 보이지 않는다. 차이는 글꼴 1단위 안이라 다른 획을 눈에 띄게 먹지 않는다.
    // 획 끝을 지나간 칸(ㅓ 가로획 끝 너머의 세로획 몸통)은 2단위 멀게 쳐서, 끝이 다른 획 몸통을 화살촉처럼 뚫고 나가지 않게 한다.
    const tie = scaleUnit, beyondEnd = scaleUnit * 2;
    const offsets = new Float64Array(paths.length), amounts0 = new Float64Array(paths.length);
    let best = Infinity;
    const nearest = (x, y, list) => {
      for (const segment of list) {
        const { a, b, length, owner } = segment;
        const raw = length ? ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (length * length) : 0;
        const t = clamp(raw, 0, 1);
        const beyond = (segment.first && raw < 0) || (segment.last && raw > 1);
        const offset = Math.hypot(x - a.x - (b.x - a.x) * t, y - a.y - (b.y - a.y) * t) + (beyond ? beyondEnd : 0);
        if (offset < offsets[owner]) { offsets[owner] = offset; amounts0[owner] = segment.start + length * t; if (offset < best) best = offset; }
      }
    };
    const pixels = [], owners = [], amounts = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (!rgba[(y * width + x) * 4 + 3]) continue;
      const cx = Math.floor((x + .5) / cell), cy = Math.floor((y + .5) / cell);
      offsets.fill(Infinity);
      best = Infinity;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) nearest(x + .5, y + .5, buckets.get((cy + dy) * columns + cx + dx) || []);
      if (best > cell) nearest(x + .5, y + .5, segments);
      let owner = 0;
      while (offsets[owner] > best + tie) owner++;
      pixels.push(y * width + x);
      owners.push(owner);
      amounts.push(amounts0[owner]);
    }
    return { pixels, owners: Int16Array.from(owners), amounts: Float32Array.from(amounts), image: layer(width, height), mask: null, key: null };
  }

  function create(canvas, options = {}) {
    const text = String(options.text || '');
    const glyphs = [...text].map(character => root.StrokeLetters.glyph(character));
    const style = root.getComputedStyle?.(canvas);
    const color = (name, fallback) => style?.getPropertyValue(name).trim() || fallback;
    const colors = {
      guide: color('--trace-guide', '#d6dee6'), ink: color('--trace-ink', '#2f5da8'),
      blue: color('--c-blue', '#3d87db'), green: color('--c-green-press', '#43845a'),
      pink: color('--c-primary', '#ef7392'), line: color('--c-ink-soft', '#8e99aa')
    };
    const ratio = Math.min(root.devicePixelRatio || 1, 2);
    const originalTouchAction = canvas.style.touchAction;
    let width = 1, height = 1, scale = 1, bold = 1, origin = { x: 0, y: 0 }, guideWidth = 12, area, paths = [], tracker;
    let limits = tolerances(1, false), markedCorrect = false, verdict = null;
    // strokeList: 손짓마다 { points(글자 좌표), before(그 손짓 전 진행) }. 되돌리기는 마지막 손짓을 빼고 before 로 돌아간다.
    let ink, fontOutline, fill = null, strokeList = [];
    let drawing = false, pointerId = null, last = null, destroyed = false;
    let frame = null, replayStarted = null, replayState = null;

    function notify() { options.onProgress?.(tracker.progress); }
    function resolveArea() {
      let top = 0, right = 0, bottom = 0, left = 0;
      if (canvas.parentNode && root.getComputedStyle) {
        const probe = root.document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;padding:var(--trace-inset-top,0px) var(--trace-inset-right,0px) var(--trace-inset-bottom,0px) var(--trace-inset-left,0px)';
        canvas.parentNode.append(probe);
        const resolved = root.getComputedStyle(probe);
        [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map(side => Math.max(0, parseFloat(resolved['padding' + side]) || 0));
        probe.remove();
      }
      return width - left - right >= width * .4 && height - top - bottom >= height * .4
        ? { left, top, width: width - left - right, height: height - top - bottom }
        : { left: 0, top: 0, width, height };
    }

    function layout() {
      if (destroyed) return;
      const saved = tracker?.progress;
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, canvas.clientWidth || Math.round(bounds.width));
      height = Math.max(1, canvas.clientHeight || Math.round(bounds.height));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      area = resolveArea();
      // 글꼴 칸 자체의 여백을 남기고 세로·가로에서 더 큰 글자를 보여 준다.
      const gap = 12;
      const total = Math.max(1, glyphs.reduce((sum, glyph) => sum + (glyph?.advance || 100), 0) + Math.max(0, glyphs.length - 1) * gap);
      scale = Math.min(area.height * .86 / 100, area.width * .98 / total);
      bold = BOLD_UNITS * scale;
      limits = tolerances(scale, glyphs.every(glyph => glyph?.kind === 'latin'));
      guideWidth = limits.guideWidth;
      let x = area.left + (area.width - total * scale) / 2;
      const y = area.top + (area.height - 100 * scale) / 2;
      origin = { x, y };
      paths = [];
      // 실제 글꼴의 윤곽을 그대로 그리고, 그 윤곽에서 추출한 중심선을 입력·화살표에 쓴다.
      // 화면의 회색 글자와 화살표를 서로 다른 글꼴/좌표로 그리지 않는다.
      fontOutline = glyphs.every(glyph => glyph?.outline) && root.Path2D ? new root.Path2D() : null;
      glyphs.forEach((glyph, glyphIndex) => {
        if (fontOutline) fontOutline.addPath(new root.Path2D(glyph.outline), { a: scale, b: 0, c: 0, d: scale, e: x, f: y });
        (glyph?.strokes || []).forEach((points, number) => {
          const path = pathOf({ points: points.map(point => ({ x: x + point.x * scale, y: y + point.y * scale })), glyphIndex });
          path.number = number + 1;
          paths.push(path);
        });
        x += ((glyph?.advance || 100) + gap) * scale;
      });
      tracker = createTracker(paths, limits);
      if (saved) tracker.restore(saved);
      verdict = null;
      fill = null;
      ink = layer(width, height);
      ink.ctx.lineCap = ink.ctx.lineJoin = 'round';
      ink.ctx.lineWidth = Math.max(5, scale * 10.8);
      ink.ctx.strokeStyle = colors.ink;
      for (const stroke of strokeList) {
        const points = stroke.points.map(fromGlyph);
        points.forEach((point, index) => drawSegment(points[Math.max(0, index - 1)], point));
      }
      paint();
    }

    function drawSegment(from, to) {
      ink.ctx.beginPath();
      ink.ctx.moveTo(from.x, from.y);
      ink.ctx.lineTo(to.x + .01, to.y + .01);
      ink.ctx.stroke();
    }

    // 화살표 방향은 바로 앞 마디가 아니라 조금 앞까지 보고 정한다. 중심선 끝의 짧은 꺾임(ㄷ 첫 가로획 시작) 때문에 가로획 화살표가 비스듬히 서지 않게.
    function heading(path, walked) {
      const reach = Math.min(path.length, scale * 8);
      const from = clamp(walked, 0, path.length - reach);
      const a = at(path, from), b = at(path, from + reach);
      return Math.atan2(b.y - a.y, b.x - a.x);
    }

    function arrow(ctx, marker, angle) {
      ctx.save();
      ctx.translate(marker.x, marker.y);
      ctx.rotate(angle);
      // 꺾쇠 대신 몸통이 있는 통화살표. 회전해도 체크 표시처럼 보이지 않는다.
      const size = 9;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-size, -3);
      ctx.lineTo(0, -3);
      ctx.lineTo(0, -size * .8);
      ctx.lineTo(size, 0);
      ctx.lineTo(0, size * .8);
      ctx.lineTo(0, 3);
      ctx.lineTo(-size, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    function paint() {
      if (destroyed) return;
      const ctx = canvas.getContext('2d');
      const progress = replayState || tracker.progress;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = ctx.lineJoin = 'round';
      // 화살표를 끝까지 따라왔어도 글자 밖 낙서가 많으면 초록이 되지 않는다.
      const correct = markedCorrect || (!replayState && progress.complete && result().pass);
      const guideColor = correct ? colors.green : colors.guide;
      if (glyphs.some(glyph => glyph?.kind === 'latin')) {
        const top = area.top + (area.height - 100 * scale) / 2;
        ctx.strokeStyle = colors.line;
        ctx.globalAlpha = .35;
        ctx.lineWidth = 1;
        for (const offset of [0, 38, 80]) {
          ctx.setLineDash(offset === 38 ? [5, 5] : []);
          ctx.beginPath();
          ctx.moveTo(area.left + area.width * .04, top + offset * scale);
          ctx.lineTo(area.left + area.width * .96, top + offset * scale);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);
      }
      ctx.lineWidth = guideWidth + 2 * EXTRA_RADIUS * scale;
      ctx.strokeStyle = guideColor;
      if (fontOutline) glyphShape(ctx, fontOutline, bold, guideColor);
      else for (const path of paths) polyline(ctx, path);
      if (correct) return;
      if (replayState) {
        if (fontOutline) {
          fill ||= fillMap(paths, fontOutline, width, height, scale, bold);
          paintFill(progress);
          ctx.drawImage(fill.mask.canvas, 0, 0, width, height);
        } else {
          ctx.lineWidth = guideWidth;
          ctx.strokeStyle = colors.blue;
          paths.slice(0, progress.strokeIndex + 1).forEach((path, index) => {
            polyline(ctx, path, index < progress.strokeIndex ? path.length : path.length * progress.progress);
          });
        }
      } else {
        // 진행기의 화살표나 판정이 멈춰도 펜은 실제 입력 위치에 이어서 그린다.
        ctx.drawImage(ink.canvas, 0, 0, width, height);
      }
      ctx.strokeStyle = colors.line;
      ctx.globalAlpha = .48;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      for (const path of paths) polyline(ctx, path);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // 작은 칸의 짧은 받침 획을 화살표가 통째로 가리지 않게 한다.
      const radius = clamp(scale * 9, 9, 18);
      const currentGlyph = paths[Math.min(progress.strokeIndex, paths.length - 1)]?.glyphIndex;
      const usedBadges = [];
      paths.forEach((path, index) => {
        if (index <= progress.strokeIndex || path.glyphIndex !== currentGlyph) return;
        const marker = at(path, 0);
        const badge = { x: marker.x, y: marker.y };
        const small = Math.max(7, radius * .62);
        while (usedBadges.some(other => distance(other, badge) < small * 2.1)) badge.x += small * 2.15;
        usedBadges.push(badge);
        ctx.globalAlpha = .55;
        ctx.fillStyle = colors.line;
        ctx.beginPath();
        ctx.arc(badge.x, badge.y, small, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${Math.round(small * 1.25)}px ${style?.fontFamily || 'sans-serif'}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(path.number), badge.x, badge.y + .5);
      });
      if (!progress.complete && paths.length) {
        const marker = progress.marker;
        ctx.beginPath();
        ctx.arc(marker.x, marker.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = colors.pink;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        const path = paths[progress.strokeIndex];
        arrow(ctx, marker, heading(path, path.length * progress.progress));
      }
    }

    // 진행이 바뀔 때만 칠할 칸을 다시 고른다. 칸은 CSS 픽셀 크기라 화면 해상도 층(mask)에 늘려 그리고, 바깥 가장자리는 굵게 한 글자 모양으로 자른다.
    // (윤곽을 둥근 선으로 넓힌 모양은 clip 으로 못 자르므로 모양 위에 source-in 으로 얹는다.)
    function paintFill(progress) {
      const key = progress.complete ? 'done' : progress.strokeIndex + ':' + progress.progress;
      if (fill.key === key) return;
      fill.key = key;
      const walked = progress.complete ? Infinity : (paths[progress.strokeIndex]?.length || 0) * progress.progress;
      const target = fill.image.ctx;
      const image = fill.data ||= target.createImageData(width, height);
      image.data.fill(0);
      for (let k = 0; k < fill.pixels.length; k++) {
        const owner = fill.owners[k];
        if (progress.complete || owner < progress.strokeIndex || (owner === progress.strokeIndex && progress.progress > 0 && fill.amounts[k] <= walked)) image.data[fill.pixels[k] * 4 + 3] = 255;
      }
      target.globalCompositeOperation = 'source-over';
      target.putImageData(image, 0, 0);
      target.globalCompositeOperation = 'source-in';
      target.fillStyle = colors.blue;
      target.fillRect(0, 0, width, height);
      target.globalCompositeOperation = 'source-over';
      fill.mask ||= layer(Math.round(width * ratio), Math.round(height * ratio));
      const mask = fill.mask.ctx;
      mask.setTransform(1, 0, 0, 1, 0, 0);
      mask.clearRect(0, 0, fill.mask.canvas.width, fill.mask.canvas.height);
      mask.setTransform(ratio, 0, 0, ratio, 0, 0);
      // 굵은 글자 모양(채우기+선 긋기 두 번)을 먼저 그리고 진행 그림을 source-in 한 번으로 얹는다.
      // destination-in 으로 모양을 나중에 그으면 두 번째(선) 그리기가 안쪽을 지워 테두리만 남는다.
      glyphShape(mask, fontOutline, bold, '#000');
      mask.globalCompositeOperation = 'source-in';
      mask.drawImage(fill.image.canvas, 0, 0, width, height);
      mask.globalCompositeOperation = 'source-over';
    }

    function cancelReplay() {
      if (frame !== null) root.cancelAnimationFrame?.(frame);
      frame = null;
      replayStarted = null;
      replayState = null;
    }

    function replay() {
      if (destroyed || !paths.length) return;
      cancelReplay();
      const durations = paths.map(path => Math.max(450, path.length / Math.max(.07, scale * .075)));
      const total = durations.reduce((sum, value) => sum + value + 180, 0);
      const tick = time => {
        if (destroyed) return;
        if (replayStarted === null) replayStarted = time;
        let elapsed = time - replayStarted;
        if (elapsed >= total) { cancelReplay(); paint(); return; }
        let index = 0;
        while (index < paths.length - 1 && elapsed >= durations[index] + 180) elapsed -= durations[index++] + 180;
        const progress = Math.min(1, elapsed / durations[index]);
        replayState = { strokeIndex: index, progress, complete: false, marker: at(paths[index], paths[index].length * progress) };
        paint();
        frame = root.requestAnimationFrame(tick);
      };
      frame = root.requestAnimationFrame(tick);
    }

    function point(event, bounds = canvas.getBoundingClientRect()) {
      return { x: (event.clientX - bounds.left) * width / bounds.width, y: (event.clientY - bounds.top) * height / bounds.height };
    }
    // 안내와 같은 원점·배율로 저장해 화면을 돌려도 잉크가 획에 붙어 있게 한다.
    function toGlyph(position) { return { x: (position.x - origin.x) / scale, y: (position.y - origin.y) / scale }; }
    function fromGlyph(position) { return { x: origin.x + position.x * scale, y: origin.y + position.y * scale }; }
    function remember(position) { strokeList.at(-1).points.push(toGlyph(position)); }
    // 채점은 쓴 선이 바뀔 때만 다시 한다. 화살표를 끝까지 따라온 뒤에는 입력을 받지 않으므로 한 번만 계산한다.
    function result() {
      return verdict ||= judge(paths, strokeList.map(stroke => stroke.points.map(fromGlyph)), { ...limits, complete: paths.length > 0 && tracker.progress.complete });
    }
    function down(event) {
      if (destroyed || drawing || markedCorrect || tracker.progress.complete || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
      event.preventDefault();
      cancelReplay();
      drawing = true;
      pointerId = event.pointerId;
      last = point(event);
      const { strokeIndex, progress, skipped } = tracker.progress;
      strokeList.push({ points: [], before: { strokeIndex, progress, skipped } });
      verdict = null;
      remember(last);
      tracker.begin(last);
      try { canvas.setPointerCapture?.(pointerId); } catch (_) { /* 포인터가 먼저 끝난 경우에도 받은 위치는 그린다. */ }
      drawSegment(last, last);
      paint();
    }
    function followEvent(event) {
      const bounds = canvas.getBoundingClientRect();
      const samples = event.getCoalescedEvents?.() || [];
      for (const sample of samples) follow(point(sample, bounds));
      follow(point(event, bounds));
    }

    function move(event) {
      if (!drawing || event.pointerId !== pointerId) return;
      const before = tracker.progress;
      followEvent(event);
      paint();
      notifyChange(before);
    }
    function notifyChange(before) {
      const after = tracker.progress;
      if (after.strokeIndex !== before.strokeIndex || after.progress !== before.progress) notify();
    }
    function follow(next) {
      if (distance(last, next) === 0) return;
      drawSegment(last, next);
      remember(next);
      verdict = null;
      feed(tracker, last, next, limits.sampleStep);
      last = next;
    }
    function up(event) {
      if (!drawing || (event && event.pointerId !== pointerId)) return;
      const before = tracker.progress;
      if (event?.type === 'pointerup') followEvent(event);
      tracker.end();
      drawing = false;
      try { canvas.releasePointerCapture?.(pointerId); } catch (_) { /* 브라우저가 먼저 캡처를 해제한 경우 */ }
      pointerId = null;
      last = null;
      paint();
      if (!destroyed) notifyChange(before);
    }
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.style.touchAction = 'none';
    layout();

    return {
      get progress() { return tracker.progress; },
      // 쓴 손짓 수. 되돌리기·전체 지우기로 다 지우면 0.
      get strokes() { return strokeList.length; },
      // 전체 지우기: 쓴 선과 판정 상태를 처음으로.
      clear() { up(); cancelReplay(); strokeList = []; markedCorrect = false; tracker.reset(); layout(); notify(); },
      // 되돌리기: 마지막 손짓 하나를 지우고 화살표도 그 손짓 전 자리로 돌린다.
      undo() {
        up();
        cancelReplay();
        const stroke = strokeList.pop();
        if (!stroke) return;
        markedCorrect = false;
        tracker.restore(stroke.before);
        layout();
        notify();
      },
      resize() { up(); cancelReplay(); layout(); },
      markCorrect() { markedCorrect = true; cancelReplay(); paint(); },
      // { followed, off, pass }. 기준은 위쪽 TRACE_COVERAGE·OFF_LIMIT.
      score() { return result(); },
      replay,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        up();
        cancelReplay();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
        canvas.removeEventListener('lostpointercapture', up);
        canvas.style.touchAction = originalTouchAction;
      }
    };
  }

  root.GuidedTracingPad = Object.freeze({ create, createTracker, judge, tolerances, TRACE_COVERAGE, OFF_LIMIT });
})(typeof window === 'undefined' ? globalThis : window);
