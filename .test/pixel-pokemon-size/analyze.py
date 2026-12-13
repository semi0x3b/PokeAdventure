"""browser.py 결과(data.json)에서 전후 수치를 뽑는다. python3 analyze.py 결과폴더 [결과폴더…]"""
import json, sys
W = {'pad': (1024, 768), 'phone': (390, 844)}
def inter(a, b):
    w = min(a['right'], b['right']) - max(a['left'], b['left']); h = min(a['bottom'], b['bottom']) - max(a['top'], b['top'])
    return max(0, w) * max(0, h)
def area(a): return max(0, a['right'] - a['left']) * max(0, a['bottom'] - a['top'])
for label in sys.argv[1:]:
    d = json.load(open(label + '/data.json'))
    for dev, r in d.items():
        width, height = W[dev]
        print(f'== {label} {dev}')
        if 'walk' in r:
            rec, hud, marks = r['walk']['rec'], r['walk']['hud'], r['walk']['marks']
            out = hudhit = 0; worst_out = 0; jump = 0; overlap_max = 0; overlap_frames = 0
            prev = None
            for f in rec:
                boxes = [c['drawn'] for c in f['c']]
                o = max([max(0, -b['left'], b['right'] - width, -b['top'], b['bottom'] - height) for b in boxes] or [0])
                if o > 0.5: out += 1
                worst_out = max(worst_out, o)
                if any(inter(b, h) > 0 for b in boxes for h in hud): hudhit += 1
                bodies = [f['tb']] + [c['box'] for c in f['c']]
                ov = 0
                for i in range(len(bodies)):
                    for j in range(i + 1, len(bodies)):
                        a, b = bodies[i], bodies[j]
                        if inter(a, b) > 0: ov = max(ov, min(a['right'], b['right']) - max(a['left'], b['left']))
                overlap_max = max(overlap_max, ov)
                if prev and len(prev['c']) == len(f['c']):
                    for c0, c1 in zip(prev['c'], f['c']):
                        dx = (c1['x'] + f['cam']['x']) - (c0['x'] + prev['cam']['x']); dy = (c1['y'] + f['cam']['y']) - (c0['y'] + prev['cam']['y'])
                        dt = max(1, f['t'] - prev['t'])
                        jump = max(jump, (dx * dx + dy * dy) ** .5 / dt * 16.7)
                prev = f
            print(f'  walk frames {len(rec)}: 화면 밖 {out}프레임(최대 {worst_out:.0f}px) · HUD 겹침 {hudhit}프레임 · 몸통 상자 가로 겹침 최대 {overlap_max:.0f}px · 프레임당 이동 최대 {jump:.1f}px/16.7ms')
            # 동행끼리 그림 상자(모든 장면을 합친 상자) 겹침: 멈춘 뒤(마지막 프레임)·걷는 중 전체에서 작은 쪽 넓이의 25% 넘게 겹친 프레임
            def drawn_ratio(f):
                boxes = [c['drawn'] for c in f['c']]
                return max([inter(a, b) / max(1, min(area(a), area(b))) for i, a in enumerate(boxes) for b in boxes[i + 1:]] or [0])
            rest = [drawn_ratio(rec[m['at']]) for m in marks if m['phase'] == 'stopped']
            heavy = sum(drawn_ratio(f) > .25 for f in rec)
            print(f'  동행 그림 상자 겹침: 멈춘 뒤 6번 {[f"{r:.0%}" for r in rest]} · 25% 넘게 겹친 프레임 {heavy}/{len(rec)} · 배율 {[c["scale"] for c in r["field0"]["companions"]] if "field0" in r else "-"}')
            for m in marks:
                f = rec[m['at']]
                print('   ', m['key'], m['phase'], 'player', round(f['player']['x']), round(f['player']['y']), [(c['id'], round(c['drawn']['left']), round(c['drawn']['right']), round(c['drawn']['top']), round(c['drawn']['bottom'])) for c in f['c']])
        if 'yardmove' in r:
            samples, ui, layout = r['yardmove']['samples'], r['yardmove']['ui'], r['yardmove']['layout']
            buttons = [u for u in ui if 'corner-button' in u['cls'] and u['top'] > height / 2]
            top = 60
            n = restpairs = 0; restover = 0; outside = 0; under = 0; idle = total = 0; worst = 0; anyover = 0; clumps = 0; pairs = 0
            for s in samples:
                if not s: continue
                n += 1
                acts = [a for a in s if a.get('v')]
                for a in acts:
                    total += 1; idle += a['mode'] == 'idle'
                    v = a['v']
                    if v['left'] < -0.5 or v['right'] > width + .5 or v['top'] < top - .5: outside += 1
                    if a['mode'] == 'idle' and any(inter(v, b) > 0 for b in buttons): under += 1
                group = list(range(len(acts)))  # 25% 넘게 겹친 것끼리 한 덩어리로 묶는다
                def find(k):
                    while group[k] != k: k = group[k]
                    return k
                for i in range(len(acts)):
                    for j in range(i + 1, len(acts)):
                        a, b = acts[i], acts[j]
                        pairs += 1
                        ratio = inter(a['v'], b['v']) / max(1, min(area(a['v']), area(b['v'])))
                        if ratio > .25:
                            anyover += 1
                            group[find(i)] = find(j)
                        if a['mode'] == 'idle' and b['mode'] == 'idle':
                            restpairs += 1
                            if ratio > .25: restover += 1
                            worst = max(worst, ratio)
                sizes = {}
                for k in range(len(acts)): sizes[find(k)] = sizes.get(find(k), 0) + 1
                if max(sizes.values() or [0]) >= 3: clumps += 1
            print(f'  yard samples {n}: 서 있는 비율 {idle/max(1,total):.0%} · 쉬는 둘이 25% 넘게 겹침 {restover}/{restpairs} (최대 {worst:.0%}) · 걷는 중 포함 겹침 {anyover}/{pairs} · 셋 넘게 한 덩어리인 표본 {clumps}/{n} · 화면 밖·버튼 줄 위 {outside}/{total} · 쉬는 채 아래 버튼에 가림 {under}/{idle}')
