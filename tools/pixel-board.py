# 마을 바닥 판 그림(GPT 세로 1024x1536, 128x192 도트)을 실제 도트로 되돌린다(pixel-props.py 와 같은 격자 찾기·블록 최빈색, 배경 지우기 없음).
# 화면이 그림보다 크면 가장자리(l t r b, 도트) 안쪽을 반복해 늘리므로, 반복 주기(px py)도 찾아 출력한다 → js/yard.js LOOKS 의 board 값.
# 쓰기: python3 tools/pixel-board.py <원본.png> <img/yard/board-<마을>.png> <l> <t> <r> <b>
import importlib.util
import os
import sys
from PIL import Image

spec = importlib.util.spec_from_file_location('pixel_props', os.path.join(os.path.dirname(__file__), 'pixel-props.py'))
pixel_props = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pixel_props)

def mismatch(px, a, b, span, horizontal):
    # 줄(또는 칸) a 와 b 의 색 차이 합: 주기 p 로 이어 붙일 때 이음매가 얼마나 보일지.
    total = 0
    for k in span:
        c1 = px[a, k] if horizontal else px[k, a]
        c2 = px[b, k] if horizontal else px[k, b]
        total += sum(abs(c1[i] - c2[i]) for i in range(3))
    return total

def period(px, start, end, span, horizontal):
    # 안쪽 구간 [start, end) 의 앞·뒤 끝에서 p 만큼 떨어진 줄이 가장 닮은 p(8~48).
    best = None
    for p in range(8, min(49, end - start)):
        score = mismatch(px, start, start + p, span, horizontal) + mismatch(px, end - 1, end - 1 - p, span, horizontal)
        if best is None or score < best[0]:
            best = (score, p)
    return best[1]

def main(src, dest, l, t, r, b):
    l, t, r, b = map(int, (l, t, r, b))
    board = pixel_props.cell_sprite(Image.open(src).convert('RGB'), sizes=(7, 8, 9), keep_bg=True)
    board.save(dest, optimize=True)
    px = board.load()
    w, h = board.size
    period_x = period(px, l, w - r, range(h), True)
    period_y = period(px, t, h - b, range(w), False)
    print(dest, board.size, f'board: {{ border: [{l}, {t}, {r}, {b}], period: [{period_x}, {period_y}] }}')

if __name__ == '__main__':
    main(*sys.argv[1:7])
