"""판 그림 속 물건마다 그 자리를 덮을 같은 판의 바닥을 찾아 js/data/yard-boards.js 를 만든다.

화면 끝·버튼·달리기 길에 걸리는 물건은 반쪽으로 남기지 않고 이 바닥으로 덮는다(js/yard.js drawBoard).
판 그림이나 물건 자리를 바꾸면 다시 돌린다.

  python3 tools/board-covers.py
"""
import json
import sys
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
spec = spec_from_file_location("arrange", Path(__file__).with_name("arrange-boards.py"))
arrange = module_from_spec(spec)
spec.loader.exec_module(arrange)

STONES = [(46, 75, 57, 84), (53, 92, 64, 101), (59, 113, 70, 122), (44, 130, 55, 139), (53, 148, 64, 157), (68, 164, 79, 173), (73, 179, 84, 188), (82, 195, 93, 204), (99, 233, 110, 242)]
GROVE = [(16, 8, 48, 38), (64, 4, 96, 36), (112, 5, 144, 37), (16, 42, 48, 74), (18, 86, 34, 100), (112, 106, 144, 138), (82, 124, 98, 139),
         (121, 138, 137, 154), (18, 142, 34, 156), (100, 155, 116, 167), (16, 161, 48, 191), (112, 170, 144, 202), (50, 191, 82, 221),
         (112, 206, 144, 238), (16, 211, 48, 242), (57, 227, 71, 241), (83, 218, 99, 232)]
STEPS = [(61, 30, 84, 44), (65, 44, 82, 54), (60, 54, 83, 68), (64, 68, 82, 79), (60, 79, 85, 93), (65, 93, 80, 104), (60, 105, 85, 119), (64, 119, 79, 130), (60, 130, 83, 145), (64, 145, 80, 156), (60, 156, 85, 171), (64, 171, 80, 182), (60, 182, 84, 197), (64, 197, 80, 208), (62, 208, 84, 219)]
POOLS = [(12, 99, 38, 120), (96, 145, 130, 169), (106, 186, 117, 195)]
WOOD_PATH = [(73, 117, 88, 131), (50, 159, 66, 172), (73, 198, 85, 211)]
# 위쪽 하늘·나무줄·울타리·과자 벽(이 줄까지)은 바닥으로 쓰지 않는다.
CROWN = {"sea": 84, "space": 31, "sweets": 36, "gem": 20, "desert": 31, "flower": 32, "forest": 24, "dino": 30, "autumn": 20, "car": 40}
# 커서 한 조각으로는 못 덮는 물건. 작은 조각으로 나눠 덮는다.
BIG = {
    "pond": [(64, 37, 123, 106)],
    "harbor": [(25, 145, 73, 179), (96, 204, 144, 238), (18, 203, 47, 230)],
    "train": [(82, 34, 140, 125), (80, 167, 144, 215)],
    "treehouse": [(29, 39, 91, 101)],
    "coral": [(47, 86, 101, 134)],
    "hotSpring": [(50, 48, 110, 102)],
    "observatory": [(54, 48, 110, 100)],
}
# 아래 PIER·COOKIE 로 손수 덮는 물건. 다른 물건의 바닥을 여기서 가져오지 않게만 한다.
HAND = {"harbor": [(32, 61, 64, 128), (58, 50, 126, 86)], "sweets": [(80, 171, 98, 187)]}
# 큰 물건을 덮을 때 바닥으로 쓰지 않는 곳: 기차 선로, 숲 양옆 나무와 길, 물가와 모래밭 조약돌, 구름 섬 바깥과 징검돌.
KEEP_OUT = {
    "train": [(46, 0, 81, 256)],
    "treehouse": [(0, 0, 26, 219), (116, 0, 145, 219), (40, 101, 98, 219)],
    "harbor": [(64, 112, 160, 166), (50, 178, 62, 256), (82, 208, 96, 224), (0, 188, 32, 208), (66, 160, 80, 176)],
    "observatory": [(0, 0, 160, 104), (0, 104, 84, 256), (101, 104, 160, 256), (0, 138, 160, 256)],
}
THINGS = {
    "sea": [*POOLS, (113, 94, 124, 104), (18, 157, 29, 167)],
    "space": [(12, 44, 47, 71), (97, 44, 113, 57), (122, 72, 138, 85), (23, 97, 41, 110), (94, 108, 129, 134), (41, 138, 56, 150),
              (10, 163, 40, 186), (96, 156, 113, 169), (128, 174, 141, 187), (32, 195, 42, 204), (130, 40, 142, 51), (95, 82, 113, 93),
              (40, 75, 53, 82), (6, 119, 23, 131), (131, 137, 143, 151), (99, 187, 113, 195), (3, 202, 16, 211), (124, 208, 133, 215), (4, 40, 12, 47)],
    "sweets": [(56, 42, 73, 56), (78, 60, 95, 74), (48, 85, 65, 99), (71, 108, 88, 122), (63, 134, 81, 148), (45, 154, 63, 169),
               (60, 194, 77, 208), (41, 40, 50, 50), (58, 71, 67, 77), (104, 64, 112, 77), (27, 100, 41, 112), (52, 129, 61, 136), (98, 130, 108, 143),
               (31, 160, 43, 174), (41, 196, 52, 208), (84, 210, 94, 218)],
    "gem": [(84, 57, 96, 69), (50, 98, 65, 109), (75, 141, 88, 151), (71, 179, 82, 189), (53, 205, 62, 215)],
    "desert": [(20, 47, 36, 57), (3, 102, 24, 116), (111, 123, 128, 134), (127, 69, 142, 77), (14, 152, 26, 160), (121, 168, 135, 177), (36, 181, 104, 217)],
    "flower": [*STEPS, (34, 46, 45, 54), (96, 50, 107, 60), (37, 88, 48, 99), (96, 97, 108, 105), (34, 135, 45, 143), (99, 142, 111, 152), (36, 177, 48, 188), (100, 194, 112, 203)],
    "forest": [(69, 29, 84, 41), (48, 66, 62, 79), *WOOD_PATH],
    "dino": [(73, 28, 87, 41), (60, 45, 75, 61), (69, 66, 86, 83), (55, 85, 72, 103), (67, 106, 85, 124), (57, 131, 75, 149), (67, 157, 85, 175),
             (54, 184, 72, 202), (69, 207, 88, 219), (39, 42, 51, 51), (109, 58, 121, 68), (30, 92, 40, 101), (99, 123, 117, 133), (25, 150, 39, 162),
             (101, 194, 112, 205), (34, 195, 43, 202)],
    "autumn": [(20, 28, 32, 38), (104, 54, 117, 66), (108, 161, 122, 171), (16, 179, 27, 189)],
    "car": [(3, 106, 24, 114)],
    "pond": [*GROVE, *STONES],
    "harbor": [(88, 94, 104, 110), (126, 124, 142, 140), (34, 130, 49, 144), (80, 171, 95, 185),
               (94, 152, 109, 166), (121, 168, 137, 182), (16, 182, 31, 196), (62, 215, 78, 231), (74, 240, 89, 254)],
    "train": [(50, 27, 80, 118), (124, 133, 138, 162), (14, 60, 46, 92), (14, 174, 46, 205),
              (21, 210, 37, 224), (84, 222, 100, 237), (106, 221, 122, 237), (126, 222, 142, 238)],
    "picnic": [(30, 50, 57, 72), (30, 90, 55, 116), (89, 48, 119, 73), *STEPS, (34, 135, 45, 143), (99, 142, 111, 152), (36, 177, 48, 188), (100, 194, 112, 203)],
    "treehouse": [(96, 84, 120, 108), *WOOD_PATH],
    "coral": [(107, 89, 134, 113), (12, 134, 35, 156), *POOLS],
    "hotSpring": [(115, 74, 141, 98), *GROVE],
    "lantern": [(26, 37, 49, 66), (92, 91, 115, 120), (22, 147, 45, 176)],
    "observatory": [(102, 110, 129, 136)],
}


def overlaps(a, b):
    return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


def covers(name):
    """작은 물건은 [왼, 위, 오른, 아래, 바닥 x, y], 큰 물건은 [왼, 위, 오른, 아래, [조각 [바닥 x, y, 너비, 높이, 놓을 x, y] …]]."""
    board = Image.open(arrange.YARD / f"board-{name}.png").convert("RGBA")
    things, big, hand = THINGS[name], BIG.get(name, []), HAND.get(name, [])
    solid = [*things, *big, *hand, (0, 0, board.width, CROWN.get(name, 0))]
    boxes = [*things, *big, *hand[:1]]  # 잔교와 배는 이어져 있어 서로는 재지 않는다
    for index, box in enumerate(boxes):
        for other in boxes[index + 1:]:
            assert not overlaps(box, other), (name, box, other)
    step = 16 if name == "train" else 1
    rows, worst = [], []
    path = []
    if name == "pond":
        red, green, blue = np.moveaxis(np.asarray(board.convert("RGB")).astype(int), 2, 0)
        path = [(x, y, x + 1, y + 1) for y, x in np.argwhere((red > green + 12) & (red > 110) & (blue < 130))]
    for box in things:
        # 길에 놓인 돌은 길로, 나무·꽃은 길이 섞이지 않은 풀밭으로 덮는다
        score, x, y = arrange.patch(board.copy(), box, [*solid, *(() if box in STONES else path)], step)
        rows.append([*box, x, y])
        worst.append(score)
    for left, top, right, bottom in big:
        canvas, pieces = board.copy(), []
        for y in range(top, bottom, 16):
            for x in range(left, right, 16):
                width, height = min(16, right - x), min(16, bottom - y)
                _, sx, sy = arrange.patch(canvas, (x, y, x + width, y + height), [*solid, *KEEP_OUT.get(name, [])], step)
                pieces.append([sx, sy, width, height, x, y])
        rows.append([left, top, right, bottom, pieces])
    return rows, worst


# 잔교와 배: 하나로 이어진 물건이라 상자 둘을 함께 덮는다. 물가는 똑같이 생긴 다음 굽이(32도트 오른쪽, 16도트 아래)에서 잇는다.
PIER = {"boxes": [[32, 61, 64, 128], [58, 50, 126, 86]], "pieces": [[32, 0, 94, 28, 32, 50], [32, 0, 94, 18, 32, 78], [64, 112, 36, 32, 32, 96]]}
# 자리가 모자라면 잔교만 덮고 배는 물에 띄운다(alone). 배 왼쪽에 붙은 널판은 배 테두리에 맞춰 한 줄씩 물로 덮는다.
def float_boat():
    board = Image.open(arrange.YARD / "board-harbor.png").convert("RGB")
    strips = []
    for y in range(64, 81):
        edge = 68 if y == 64 else next(x for x in range(64, 80) if sum(board.getpixel((x, y))) < 120)
        strips.append([68, 90, edge - 64, 1, 64, y])
    return [[32, 11, 32, 17, 32, 61], [32, 0, 32, 18, 32, 78], [64, 112, 36, 32, 32, 96], *[strip for strip in strips if strip[2]]]
# 길 굽이에 놓인 쿠키: 같은 길의 민 초콜릿 여덟 줄을 두 번 쓴다.
COOKIE = [80, 171, 98, 187, [[80, 122, 18, 8, 80, 171], [80, 122, 18, 8, 80, 179]]]


# 폴짝 달리기에서 통째로 빼는 길: 길 띠·결과 칸에 잘려 토막으로 남는 흙길. 길 색 도트와 길에 놓인 돌이 든 8도트 칸을 풀밭으로 덮는다.
TRAILS = {"pond": (0, 70, 123, 256), "treehouse": (26, 85, 119, 219)}
# 선착장·사다리 오른쪽으로 이어지는 흙길은 연못·나무집 상자 안에 있지만 길과 함께 뺀다. 길을 뺄 때만 쓰는 나머지 상자들.
TRAIL_KEEP = {"pond": [(64, 37, 123, 80), (64, 80, 112, 92), (64, 92, 123, 106)], "treehouse": [(29, 39, 91, 85), (29, 85, 77, 101)]}


def trail(name):
    board = Image.open(arrange.YARD / f"board-{name}.png").convert("RGBA")
    left, top, right, bottom = TRAILS[name]
    pixels = np.asarray(board.convert("RGB")).astype(int)
    red, green, blue = pixels[..., 0], pixels[..., 1], pixels[..., 2]
    dirt = (red > green + 12) & (red > 110) & (blue < 130)
    things = [box for box in THINGS[name] if not (name == "treehouse" and box not in WOOD_PATH)]
    keep = [box for box in [*THINGS[name], *TRAIL_KEEP[name]] if box not in STONES and box not in WOOD_PATH]
    for l, t, r, b in keep:
        dirt[t:b, l:r] = False
    dirt[:top] = dirt[bottom:] = False
    dirt[:, :left] = dirt[:, right:] = False
    stones = [box for box in things if box not in keep and dirt[max(0, box[1] - 1):box[3] + 1, max(0, box[0] - 1):box[2] + 1].any()]
    for l, t, r, b in stones:
        dirt[t:b, l:r] = True
    grown = dirt.copy()
    for _ in range(2):
        grown[1:] |= grown[:-1]; grown[:-1] |= grown[1:]; grown[:, 1:] |= grown[:, :-1]; grown[:, :-1] |= grown[:, 1:]
    tiles = [(x, y, min(x + 8, board.width), min(y + 8, board.height)) for y in range(0, board.height, 8) for x in range(0, board.width, 8)
             if grown[y:y + 8, x:x + 8].any()]
    pieces, canvas = [], board.copy()
    for tile in tiles:
        boxes = [tile]
        for l, t, r, b in keep:  # 옆 나무·꽃 위는 덮지 않는다
            boxes = [cut for box in boxes for cut in without(box, (l, t, r, b))]
        for box in boxes:
            _, x, y = arrange.patch(canvas, box, [*keep, *tiles, *STONES, *KEEP_OUT.get(name, [])] if name == "pond" else [*keep, *tiles, (0, 0, 26, 219), (116, 0, 145, 219), (0, 0, 145, 24)])
            pieces.append([x, y, box[2] - box[0], box[3] - box[1], box[0], box[1]])
    return {"pieces": pieces, "stones": stones}, canvas


def without(box, hole):
    if not overlaps(box, hole):
        return [box]
    (l, t, r, b), (hl, ht, hr, hb) = box, hole
    parts = [(l, t, r, min(b, ht)), (l, max(t, hb), r, b), (l, max(t, ht), min(r, hl), min(b, hb)), (max(l, hr), max(t, ht), r, min(b, hb))]
    return [part for part in parts if part[0] < part[2] and part[1] < part[3]]


def main():
    lines = []
    for path in sorted(arrange.YARD.glob("board-*.png")):
        name = path.stem.removeprefix("board-")
        size = list(Image.open(path).size)
        rows, worst = covers(name) if name in THINGS else ([], [])
        rows += {"harbor": [{**PIER, "alone": float_boat()}], "sweets": [COOKIE]}.get(name, [])
        entry = {"size": size, "things": rows}
        if name in TRAILS:
            entry["trail"] = trail(name)[0]
        lines.append(f"  {name}: {json.dumps(entry, separators=(',', ':'))}")
        print(name, len(rows), "둘레 어긋남(9 넘는 것)", [score for score in worst if score > 9])
    target = arrange.ROOT / "js" / "data" / "yard-boards.js"
    target.write_text("// tools/board-covers.py 가 만든 파일. 손으로 고치지 않는다.\n"
                      "// 마을 판 그림의 크기(도트)와 그림 속 물건: [왼, 위, 오른, 아래, 덮을 바닥 x, y] 또는 [왼, 위, 오른, 아래, [[바닥 x, y, 너비, 높이, 놓을 x, y] …]].\n"
                      "// boxes 가 여럿이면 함께 덮고, alone 은 마지막 상자만 남기고 덮는 조각이다. trail 은 폴짝 달리기에서 길에 놓인 돌(stones)과 함께 빼는 흙길이다.\n"
                      "(typeof window !== 'undefined' ? window : globalThis).YARD_BOARDS = {\n" + ",\n".join(lines) + "\n};\n")


if __name__ == "__main__":
    main()
