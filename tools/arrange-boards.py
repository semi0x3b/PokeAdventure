"""연못·항구·기차 판 그림에서 서로 겹치거나 잘려 있던 물건을 빈 자리로 옮긴다. Pillow·numpy 사용.

새로 그리는 것은 없다. 물건은 모두 tileset-*.png 와 원본 판에 있던 조각이고, 옮기고 남은 자리는 같은 판의 바닥으로 덮는다.
원본은 아래 커밋의 판 그림이라 몇 번을 돌려도 같은 결과가 나온다.

  python3 tools/arrange-boards.py
"""
import io
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
YARD = ROOT / "img" / "yard"
SOURCE_COMMIT = "7fc3e89"


def source(name):
    data = subprocess.check_output(["git", "show", f"{SOURCE_COMMIT}:img/yard/board-{name}.png"], cwd=ROOT)
    return Image.open(io.BytesIO(data)).convert("RGBA")


def sheet(name):
    return Image.open(YARD / f"tileset-{name}.png").convert("RGBA")


def patch(board, box, avoid=(), step=1):
    """box 를 같은 판의 다른 바닥으로 덮는다. 둘레 2도트가 가장 닮은 자리를 찾아 통째로 옮겨 온다(옮긴 자리를 돌려준다).
    step 은 바닥 무늬의 주기. avoid 는 물건이 있어 가져오면 안 되는 상자들."""
    pixels = np.asarray(board.convert("RGB")).astype(int)
    height, width = pixels.shape[:2]
    left, top, right, bottom = box
    ring = 2
    x0, y0, x1, y1 = max(0, left - ring), max(0, top - ring), min(width, right + ring), min(height, bottom + ring)
    around = np.ones((y1 - y0, x1 - x0), bool)
    around[top - y0:bottom - y0, left - x0:right - x0] = False
    target = pixels[y0:y1, x0:x1]
    blocked = np.zeros((height, width), bool)
    for l, t, r, b in [box, *avoid]:
        blocked[max(0, t):b, max(0, l):r] = True
    best = None
    for dy in range(-y0, height - y1 + 1):
        for dx in range(-x0, width - x1 + 1):
            if dx % step or dy % step:
                continue
            if blocked[top + dy:bottom + dy, left + dx:right + dx].any():
                continue
            score = (np.abs(pixels[y0 + dy:y1 + dy, x0 + dx:x1 + dx] - target).sum(2) * around).sum() / around.sum()
            if best is None or score < best[0]:
                best = (score, dx, dy)
    score, dx, dy = best
    board.paste(board.crop((left + dx, top + dy, right + dx, bottom + dy)), (left, top))
    return round(float(score), 1), left + dx, top + dy


def pieces():
    nature, detail = sheet("nature"), sheet("floor-detail")
    cut = lambda image, x, y, size: image.crop((x, y, x + size, y + size))
    return {
        "green": cut(nature, 0, 0, 32), "pine": cut(nature, 32, 0, 32), "round": cut(nature, 256, 0, 32), "oak": cut(nature, 96, 128, 32),
        "bush": cut(nature, 16, 160, 16), "low-bush": cut(nature, 32, 160, 16), "leaf-bush": cut(nature, 0, 160, 16),
        "sunflower": cut(nature, 0, 176, 16), "red-flower": cut(nature, 48, 176, 16), "big-rock": cut(nature, 208, 128, 32), "shell": cut(detail, 176, 0, 16), "stone": cut(detail, 240, 0, 16),
    }


def pond():
    board, piece = source("pond"), pieces()
    plain = board.getpixel((2, 60))
    clear = lambda *box: board.paste(plain, box)
    put = lambda name, x, y: board.alpha_composite(piece[name], (x, y))
    # 위쪽 나무: 윗머리가 잘려 있었고 앞의 둘은 서로 겹쳐 있었다. 둘 중 뾰족한 나무는 아래쪽 빈 풀밭으로 옮겨 사이를 띄운다.
    clear(14, 4, 82, 42)
    clear(82, 4, 118, 36)
    put("green", 16, 6)
    put("round", 64, 4)
    clear(110, 18, 146, 56)
    put("pine", 112, 5)
    # 길머리에 밑동이 걸쳐 있던 나무를 위로
    clear(14, 52, 49, 74)
    clear(14, 74, 38, 86)
    clear(38, 72, 46, 78)
    board.paste(board.crop((38, 84, 46, 90)), (38, 78))
    put("oak", 16, 42)
    # 다리 위에 있던 해바라기: 다리 널은 세로로 같은 색이라 바로 윗줄로 잇는다.
    for x in range(78, 97):
        for y in range(82, 96):
            board.putpixel((x, y), board.getpixel((x, 81)))
    clear(78, 96, 88, 99)
    put("sunflower", 82, 124)
    # 반쪽이던 덤불
    clear(106, 153, 122, 166)
    put("low-bush", 100, 152)
    # 나무 위에 있던 빨간 꽃, 밑동이 잘린 나무
    clear(14, 212, 49, 242)
    put("round", 16, 210)
    clear(49, 188, 83, 242)
    put("red-flower", 56, 226)
    # 포개져 있던 나무 둘과 그 밑에 깔린 돌
    clear(112, 206, 146, 242)
    board.paste(board.crop((99, 206, 112, 222)), (99, 222))
    clear(99, 238, 136, 252)
    put("stone", 96, 230)
    put("oak", 112, 206)
    # 연못과 닿던 오른쪽 나무를 조금 아래로
    clear(112, 101, 146, 137)
    put("oak", 112, 106)
    put("round", 112, 170)
    put("pine", 50, 190)
    return board




def lift(board, box, floor):
    """box 안에서 바닥색(floor)이 아닌 도트만 떼어 낸다."""
    piece = board.crop(box)
    for x in range(piece.width):
        for y in range(piece.height):
            if piece.getpixel((x, y)) in floor:
                piece.putpixel((x, y), (0, 0, 0, 0))
    return piece


def harbor():
    board, piece = source("harbor"), pieces()
    sand, sea, ink = board.getpixel((10, 130)), board.getpixel((5, 5)), board.getpixel((50, 96))
    put = lambda name, x, y: board.alpha_composite(piece[name], (x, y))
    # 잔교 가장자리에 걸쳐 있던 바위를 바다로. 널은 세로로 같은 색이고 96째 줄에 검은 이음매가 있다.
    planks = {board.getpixel((x, 106)) for x in range(32, 66)} | {sea}
    rock = lift(board, (28, 86, 44, 102), planks)
    board.paste(sea, (27, 85, 32, 104))
    for x in range(32, 46):
        for y in range(85, 104):
            board.putpixel((x, y), ink if y == 96 else board.getpixel((x, 106)))
    board.alpha_composite(rock, (88, 94))
    # 물가 거품에 붙어 있던 바위를 바다 쪽으로. 거품은 똑같이 생긴 왼쪽 굽이(32도트 왼쪽, 16도트 위)에서 잇는다.
    board.paste(sea, (117, 122, 143, 134))
    board.paste(board.crop((84, 118, 108, 136)), (116, 134))
    board.alpha_composite(rock, (126, 124))
    # 큰 바위·야자수에 걸쳐 있던 조개 셋과 바위에 반쯤 깔린 조약돌. 바위와 야자수는 온전한 그림으로 다시 놓는다.
    pebble = {board.getpixel((x, y)) for x in range(52, 60) for y in range(181, 190)}
    palm = lift(board, (25, 145, 73, 179), {sand} | pebble)
    for box in [(16, 190, 46, 243), (46, 192, 56, 209), (94, 194, 160, 240)]:
        board.paste(sand, box)
    put("big-rock", 16, 199)
    board.alpha_composite(palm, (96, 204))
    for x, y in [(16, 180), (94, 150), (74, 238)]:
        put("shell", x, y)
    # 반쪽만 남은 모래 무늬, 야자수를 덮는 칸에 갈리는 조약돌, 남는 폭을 채울 때 한 줄로 늘어서는 왼쪽 무늬는 모래로 지운다.
    specks = {board.getpixel((x, y)) for x in range(125, 132) for y in range(160, 165)} | pebble
    for left, top, right, bottom in [(48, 128, 64, 135), (64, 144, 80, 151), (112, 160, 117, 167), (112, 192, 129, 196), (132, 203, 139, 207),
                                     (65, 162, 79, 176), (1, 194, 15, 208), (0, 224, 18, 231), (0, 240, 33, 248)]:
        for x in range(left, right):
            for y in range(top, bottom):
                if board.getpixel((x, y)) in specks:
                    board.putpixel((x, y), sand)
    return board


def train():
    board, piece = source("train"), pieces()
    put = lambda name, x, y: board.alpha_composite(piece[name], (x, y))
    # 벽돌 바닥은 16도트마다 같다. 물건이 없는 칸(왼쪽 100~164줄, 오른쪽 126~156줄)을 옮겨 덮는다.
    def bricks(left, top, right, bottom):
        from_top = 100 if right <= 46 else 126
        for x in range(left, right):
            for y in range(top, bottom):
                board.putpixel((x, y), board.getpixel((x, from_top + 4 + (y - from_top - 4) % 16)))
    house = sheet("house").crop((128, 0, 192, 48))
    # 우체통: 검은 테두리 안쪽만(줄마다 [왼쪽, 오른쪽) 칸)
    mailbox = [(6, 10), (4, 12), (1, 15), *[(1, 15)] * 7, (2, 14), *[(2, 14)] * 5, *[(6, 10)] * 7, *[(4, 12)] * 5]
    mailbox = [(80 + x, 158 + row, board.getpixel((80 + x, 158 + row))) for row, (start, end) in enumerate(mailbox) for x in range(start, end)]
    bricks(14, 56, 46, 96)
    bricks(14, 168, 46, 208)
    # 선로 가장자리에 걸쳐 있던 나무 둘을 두 도트 왼쪽으로
    put("oak", 14, 60)
    put("round", 14, 173)
    for top, bottom in [(56, 96), (168, 208)]:
        board.paste(board.crop((46, 120, 48, 120 + bottom - top)), (46, top))
    # 지붕 위에 서 있던 우체통을 집 옆으로, 집 모서리에 걸쳐 있던 꽃과 덤불을 집 아래 한 줄로
    bricks(81, 156, 146, 240)
    board.paste(board.crop((80, 128, 81, 157)), (80, 158))
    board.alpha_composite(house, (80, 167))
    for x, y, color in mailbox:
        board.putpixel((x + 43, y - 25), color)
    put("sunflower", 84, 222)
    put("bush", 106, 221)
    put("low-bush", 126, 222)
    return board


if __name__ == "__main__":
    for make in (pond, harbor, train):
        make().convert("RGB").save(YARD / f"board-{make.__name__}.png", optimize=True)
