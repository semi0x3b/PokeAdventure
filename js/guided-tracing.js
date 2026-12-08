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

  // 순수 진행기. paths는 point[][] 또는 {points, glyphIndex}[]이며 좌표 단위는 tolerance와 같다.
  // begin/move/end는 한 번의 손짓, restore는 지우개·크기 변경 뒤의 진행 복원에 쓴다.
  function createTracker(paths, options = {}) {
    const strokes = paths.map(pathOf).filter(path => path.points.length);
    const tolerance = Math.max(.5, options.tolerance || 10);
    const maxStep = options.maxStep || tolerance * 3;
    let strokeIndex = 0, walked = 0, attached = false, previous = null;

    function state() {
      const complete = strokeIndex >= strokes.length;
      const path = strokes[Math.min(strokeIndex, strokes.length - 1)];
      return {
        strokeIndex, strokeCount: strokes.length, progress: complete ? 1 : path.length ? walked / path.length : 0,
        complete, marker: path ? at(path, complete ? path.length : walked) : { x: 0, y: 0, angle: 0 },
        glyphIndex: path?.glyphIndex || 0
      };
    }
    function begin(point) {
      previous = point;
      attached = strokeIndex < strokes.length && distance(point, state().marker) <= tolerance;
      return state();
    }
    function move(point) {
      if (strokeIndex >= strokes.length || !previous) return state();
      const from = previous;
      previous = point;
      if (!attached) {
        attached = distance(point, state().marker) <= tolerance;
        return state();
      }
      const step = distance(from, point);
      if (step > maxStep) { attached = false; return state(); }
      const path = strokes[strokeIndex];
      // 가까운 교차점이나 닫힌 획의 끝으로 뛰지 않도록 현재 위치 바로 다음만 찾는다.
      // 모서리에서 손이 안쪽으로 흔들려도 지나온 획에 다시 붙잡히지 않는다.
      const low = walked;
      const high = Math.min(path.length, walked + Math.min(maxStep, step * 1.5 + .01));
      let candidate = null;
      for (let i = 1; i < path.points.length; i++) {
        if (path.lengths[i] < low || path.lengths[i - 1] > high) continue;
        const a = path.points[i - 1], b = path.points[i];
        const segment = path.lengths[i] - path.lengths[i - 1];
        const t = clamp(((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (segment * segment), Math.max(0, (low - path.lengths[i - 1]) / segment), Math.min(1, (high - path.lengths[i - 1]) / segment));
        const projection = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const offset = distance(point, projection);
        const amount = path.lengths[i - 1] + segment * t;
        if (!candidate || offset < candidate.offset - .001 || (Math.abs(offset - candidate.offset) <= .001 && amount < candidate.amount)) candidate = { amount, offset };
      }
      if (!candidate || candidate.offset > tolerance) { attached = false; return state(); }
      if (candidate.amount <= walked + .001) return state();
      const marker = at(path, walked);
      const next = at(path, candidate.amount);
      // 역방향 또는 획과 직각으로 지나가는 교차 입력은 전진으로 세지 않는다.
      if ((point.x - from.x) * (next.x - marker.x) + (point.y - from.y) * (next.y - marker.y) <= 0) return state();
      // 모서리를 가로질러 쓰지 않도록 입력 선분의 중간도 경로에 붙어 있어야 한다.
      const middle = { x: (from.x + point.x) / 2, y: (from.y + point.y) / 2 };
      if (distance(middle, at(path, (walked + candidate.amount) / 2)) > tolerance * 1.4) { attached = false; return state(); }
      walked = candidate.amount;
      // 끝점을 정확히 찍기 어려운 다섯 살도 끝 부근까지 따라오면 다음 획으로 간다.
      // 짧은 점획과 폐곡선은 적게만 양보해, 점 하나나 원의 앞부분만으로 끝나지 않게 한다.
      const closed = distance(path.points[0], path.points.at(-1)) < Math.max(1, path.length * .01);
      const finishSlack = path.length < 20 ? path.length * .06 : Math.min(closed ? 8 : 16, path.length * (closed ? .08 : .12));
      if (path.length - walked <= Math.max(.01, finishSlack)) {
        strokeIndex++;
        walked = 0;
        attached = false;
      }
      return state();
    }
    return {
      get progress() { return state(); }, begin, move,
      end() { previous = null; attached = false; },
      reset() { strokeIndex = 0; walked = 0; previous = null; attached = false; },
      restore(saved) {
        strokeIndex = clamp(Math.floor(saved.strokeIndex || 0), 0, strokes.length);
        walked = strokeIndex < strokes.length ? strokes[strokeIndex].length * clamp(saved.progress || 0, 0, 1) : 0;
        previous = null;
        attached = false;
      }
    };
  }

  function layer(width, height) {
    const canvas = root.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext('2d') };
  }

  function alphaOf(ctx, width, height) {
    const pixels = ctx.getImageData(0, 0, width, height).data;
    return Uint8ClampedArray.from({ length: width * height }, (_, index) => pixels[index * 4 + 3]);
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
    let sampleStep = 10, markedCorrect = false;
    let ink, scoringInk, wide, guide, fontOutline, fill = null, strokeList = [], checkpoints = [], eraser = false;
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
      // 받침의 짧은 가로획과 원 사이가 붙지 않도록 한글은 가는 획을 쓴다.
      const latin = glyphs.every(glyph => glyph?.kind === 'latin');
      guideWidth = Math.max(latin ? 8 : 5, scale * (latin ? 8.5 : 5.2));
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
      // 기존 허용 폭에 본보기가 바깥으로 넓어진 만큼을 더한다.
      const maxStep = Math.max(12, scale * (latin ? 13 : 6)) * 3;
      tracker = createTracker(paths, {
        tolerance: clamp(guideWidth * 1.15, 24, 36) + EXTRA_RADIUS * scale,
        maxStep
      });
      sampleStep = Math.min(10, maxStep / 2);
      if (saved) tracker.restore(saved);
      fill = null;
      guide = layer(width, height);
      scoringInk = layer(width, height);
      ink = layer(width, height);
      wide = layer(width, height);
      // 수동 채점은 본보기 가까운 곳을 썼는지 본다. 칸이 큰 한 글자에서 지그재그로 훑는 선까지 글자 안에 들지 않도록 한다.
      guide.ctx.lineWidth = guideWidth + Math.max(10, scale * 4) + 2 * EXTRA_RADIUS * scale;
      guide.ctx.lineCap = guide.ctx.lineJoin = 'round';
      guide.ctx.strokeStyle = '#000';
      for (const path of paths) polyline(guide.ctx, path);
      for (const target of [ink.ctx, wide.ctx]) target.lineCap = target.lineJoin = 'round';
      ink.ctx.lineWidth = Math.max(5, scale * 10.8);
      ink.ctx.strokeStyle = colors.ink;
      // 화면의 펜을 굵게 해도 수동 채점에는 기존 폭으로 중심선을 잰다.
      scoringInk.ctx.lineCap = scoringInk.ctx.lineJoin = 'round';
      scoringInk.ctx.lineWidth = Math.max(4, scale * 4.5);
      scoringInk.ctx.strokeStyle = '#000';
      wide.ctx.lineWidth = Math.max(18, guideWidth * 1.5);
      wide.ctx.strokeStyle = '#000';
      for (const stroke of strokeList) {
        const points = stroke.points.map(fromGlyph);
        points.forEach((point, index) => drawSegment(points[Math.max(0, index - 1)], point, stroke.erase));
      }
      paint();
    }

    function drawSegment(from, to, erase) {
      for (const target of [ink.ctx, scoringInk.ctx, wide.ctx]) {
        const penWidth = target.lineWidth;
        if (erase) { target.globalCompositeOperation = 'destination-out'; target.lineWidth = Math.max(28, guideWidth * 2); }
        target.beginPath();
        target.moveTo(from.x, from.y);
        target.lineTo(to.x + .01, to.y + .01);
        target.stroke();
        target.globalCompositeOperation = 'source-over';
        target.lineWidth = penWidth;
      }
    }

    function arrow(ctx, marker) {
      ctx.save();
      ctx.translate(marker.x, marker.y);
      ctx.rotate(marker.angle);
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
      const correct = markedCorrect || (progress.complete && !eraser);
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
        arrow(ctx, marker);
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
    function down(event) {
      if (destroyed || drawing || markedCorrect || (tracker.progress.complete && !eraser) || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
      event.preventDefault();
      cancelReplay();
      drawing = true;
      pointerId = event.pointerId;
      last = point(event);
      strokeList.push({ erase: eraser, points: [] });
      remember(last);
      if (!eraser) tracker.begin(last);
      try { canvas.setPointerCapture?.(pointerId); } catch (_) { /* 포인터가 먼저 끝난 경우에도 받은 위치는 그린다. */ }
      drawSegment(last, last, eraser);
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
      const length = distance(last, next);
      if (length === 0) return;
      drawSegment(last, next, eraser);
      remember(next);
      if (!eraser) {
        const before = tracker.progress;
        // 중간 위치가 빠져도 실제로 그리는 직선을 따라 판정한다. 꺾이는 경로를 건너뛰면 중간 위치에서 판정이 끊긴다.
        const steps = Math.min(128, Math.ceil(length / sampleStep));
        let after = before;
        for (let i = 1; i <= steps && after.strokeIndex === before.strokeIndex; i++) {
          after = tracker.move({ x: last.x + (next.x - last.x) * i / steps, y: last.y + (next.y - last.y) * i / steps });
        }
        if (after.strokeIndex !== before.strokeIndex || after.progress !== before.progress) {
          // 입력점 사이를 지워도 찾을 수 있도록 실제 잉크 선분을 촘촘히 기억한다.
          const count = Math.min(512, Math.ceil(length / 2));
          const endProgress = after.strokeIndex === before.strokeIndex ? after.progress : 1;
          for (let i = 1; i <= count; i++) {
            checkpoints.push({
              before: { strokeIndex: before.strokeIndex, progress: before.progress + (endProgress - before.progress) * (i - 1) / count },
              point: toGlyph({ x: last.x + (next.x - last.x) * i / count, y: last.y + (next.y - last.y) * i / count })
            });
          }
        }
      }
      last = next;
    }
    function rewindErased() {
      const alpha = alphaOf(ink.ctx, width, height);
      const missing = checkpoints.findIndex(checkpoint => {
        const position = fromGlyph(checkpoint.point);
        const x = clamp(Math.round(position.x), 0, width - 1);
        const y = clamp(Math.round(position.y), 0, height - 1);
        return alpha[y * width + x] <= 40;
      });
      if (missing < 0) return;
      tracker.restore(checkpoints[missing].before);
      checkpoints.length = missing;
    }
    function up(event) {
      if (!drawing || (event && event.pointerId !== pointerId)) return;
      const before = tracker.progress;
      if (event?.type === 'pointerup') followEvent(event);
      if (eraser) rewindErased();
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
      get strokes() {
        const count = strokeList.filter(stroke => !stroke.erase).length;
        return count && (tracker.progress.complete || alphaOf(ink.ctx, width, height).some(value => value > 40)) ? count : 0;
      },
      get eraser() { return eraser; },
      setEraser(on) { up(); eraser = Boolean(on); },
      clear() { up(); cancelReplay(); strokeList = []; checkpoints = []; markedCorrect = false; tracker.reset(); layout(); notify(); },
      resize() { up(); cancelReplay(); layout(); },
      markCorrect() { markedCorrect = true; cancelReplay(); paint(); },
      score(gradeOptions) {
        // 진행기가 인정한 글자는 채점용 픽셀을 다시 읽지 않고 바로 다음 동작을 시작한다.
        if (paths.length && tracker.progress.complete && strokeList.some(stroke => !stroke.erase)) return { pass: true };
        return root.TracingPad.grade(alphaOf(guide.ctx, width, height), alphaOf(scoringInk.ctx, width, height), alphaOf(wide.ctx, width, height), gradeOptions);
      },
      guidePoints(step = 8) {
        const alpha = alphaOf(guide.ctx, width, height);
        const bounds = canvas.getBoundingClientRect();
        const points = [];
        for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
          if (alpha[y * width + x] > 200) points.push({ x: bounds.left + x * bounds.width / width, y: bounds.top + y * bounds.height / height });
        }
        return points;
      },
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

  root.GuidedTracingPad = Object.freeze({ create, createTracker });
})(typeof window === 'undefined' ? globalThis : window);
