// 획 중심선 모양 검사(수리 도구와 시험이 같이 쓴다). 좌표는 글꼴 100단위, 점은 [x, y].
// 글꼴 골격에서 중심선을 뽑을 때 갈림목(ㅊ·ㅈ 의 삐침이 갈라지는 곳, k 의 줄기)에서 옆 가지로 들어갔다가
// 되돌아 나온 자국이 남는다. 화살표가 그 자리에서 뒤로 갔다가 다시 오므로 아이가 따라 쓸 수 없다.
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function lengthsOf(points) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  return lengths;
}

// 지나온 자리(NEAR 단위 안)로 되돌아온 첫 구간 { from, to } 를 찾는다. 없으면 null.
// 둥근 획(ㅇ·o)처럼 한 바퀴 돌아 처음 자리로 오는 것은 왕복이 아니므로 획 길이의 60%를 넘는 구간은 뺀다.
const NEAR = 1.5;
export function retrace(points) {
  const lengths = lengthsOf(points), total = lengths.at(-1);
  for (let from = 0; from < points.length; from++) {
    for (let to = points.length - 1; to > from + 1; to--) {
      const detour = lengths[to] - lengths[from];
      if (distance(points[from], points[to]) < NEAR && detour > NEAR * 2 && detour < total * .6) return { from, to };
    }
  }
  return null;
}

// 되돌아온 구간을 모두 잘라 낸 획.
export function withoutRetrace(points) {
  let result = points;
  for (let found = retrace(result); found; found = retrace(result)) {
    result = [...result.slice(0, found.from + 1), ...result.slice(found.to + 1)];
  }
  return result;
}

// 획 끝·시작의 꼬리: 가로획 끝이 만나는 세로획을 따라 꺾여 들어간 자국(「모」 가로획 양끝, ㅓ 가로획 끝).
// 끝에서 HOOK 단위 안에서 앞쪽 방향과 40도 넘게 꺾이는 곳부터 끝까지다(js/guided-tracing.js hookless 와 같은 기준).
// ㄹ 받침의 ㄱ 처럼 진짜 짧은 꺾임은 자모 틀(template, {x, y} 점)의 끝 방향과 같으므로 꼬리로 보지 않는다.
const HOOK = 8;
const HOOK_TURN = 40;
const angleBetween = (first, second) => {
  const difference = Math.abs(first - second) % 360;
  return Math.min(difference, 360 - difference);
};
const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;

// 꼬리를 뺀 구간 { from, to }(점 번호). 꼬리가 없으면 { from: 0, to: 마지막 }.
export function hooks(points, template) {
  const lengths = lengthsOf(points), total = lengths.at(-1), last = points.length - 1;
  const shape = template.map(point => [point.x, point.y]), shapeLengths = lengthsOf(shape), shapeTotal = shapeLengths.at(-1);
  const behind = (index, reach) => { let j = index; while (j > 0 && lengths[index] - lengths[j] < reach) j--; return j; };
  const ahead = (index, reach) => { let j = index; while (j < last && lengths[j] - lengths[index] < reach) j++; return j; };
  // 틀 획의 끝(시작) 15% 구간이 향하는 쪽.
  const shapeEnd = heading(shape[shapeLengths.findIndex(length => length >= shapeTotal * .85)], shape.at(-1));
  const shapeStart = heading(shape[0], shape[shapeLengths.findIndex(length => length >= shapeTotal * .15)]);
  let from = 0, to = last;
  for (let k = 1; k < last; k++) {
    if (total - lengths[k] > HOOK || lengths[k] < HOOK * 2) continue;
    if (angleBetween(heading(points[behind(k, HOOK)], points[k]), heading(points[k], points[last])) <= HOOK_TURN) continue;
    if (angleBetween(heading(points[k], points[last]), shapeEnd) > HOOK_TURN) to = k;
    break;
  }
  for (let k = last - 1; k > 0; k--) {
    if (lengths[k] > HOOK || total - lengths[k] < HOOK * 2) continue;
    if (angleBetween(heading(points[0], points[k]), heading(points[k], points[ahead(k, HOOK)])) <= HOOK_TURN) continue;
    if (angleBetween(heading(points[0], points[k]), shapeStart) > HOOK_TURN) from = k;
    break;
  }
  return { from, to };
}
