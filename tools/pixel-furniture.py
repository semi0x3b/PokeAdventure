"""가구 32px 원화와 새 마을 160×256 판을 만든다. Pillow 사용."""
from pathlib import Path
import sys
from importlib.util import module_from_spec, spec_from_file_location
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
spec = spec_from_file_location("arrange", Path(__file__).with_name("arrange-boards.py"))
arrange = module_from_spec(spec)
spec.loader.exec_module(arrange)

YARD = Path(__file__).resolve().parents[1] / "img" / "yard"
INK = "#52394d"
WOOD = "#9e573d"
GOLD_WOOD = "#e6a768"
HIGHLIGHT = "#ffd297"
CORAL = "#dc5062"
PINK = "#ff9e83"


def sprite():
    im = Image.new("RGBA", (32, 32))
    return im, ImageDraw.Draw(im)


def shadow(d, w=25):
    x = (32 - w) // 2
    d.ellipse((x, 23, 31 - x, 28), fill=(58, 40, 58, 74))


def table(picnic=False):
    im, d = sprite()
    shadow(d)
    for x in (6, 23):
        d.rectangle((x, 16, x + 3, 26), fill=WOOD, outline=INK)
    d.polygon([(3, 16), (7, 8), (25, 8), (29, 16), (29, 19), (3, 19)], fill=WOOD, outline=INK)
    d.polygon([(4, 15), (8, 9), (24, 9), (28, 15)], fill=GOLD_WOOD)
    d.line((5, 15, 26, 15), fill=HIGHLIGHT)
    if picnic:
        d.rectangle((12, 9, 20, 15), fill="#fff0cf")
        for x, y in ((13, 9), (17, 9), (15, 11), (19, 11), (13, 13), (17, 13)):
            d.rectangle((x, y, x + 1, y + 1), fill=CORAL)
        for x in (3, 24):
            d.rectangle((x, 21, x + 5, 24), fill=GOLD_WOOD, outline=INK)
    else:
        d.point((8, 12), fill=WOOD)
        d.line((20, 11, 24, 11), fill=WOOD)
    return im


def tent():
    im, d = sprite()
    shadow(d, 29)
    d.polygon([(2, 23), (10, 7), (20, 4), (30, 21), (29, 24), (12, 27)], fill="#ba6142", outline=INK)
    d.polygon([(11, 8), (20, 5), (29, 21), (13, 25)], fill="#efac62")
    d.polygon([(3, 23), (10, 9), (12, 25)], fill="#ffdb92")
    d.polygon([(6, 23), (9, 15), (10, 23)], fill="#704058")
    d.line(((11, 8), (13, 24), (28, 21)), fill="#d77951")
    d.point((2, 25), fill=HIGHLIGHT)
    d.point((29, 23), fill=HIGHLIGHT)
    return im


def chair(viewing=False):
    im, d = sprite()
    shadow(d)
    seat = "#a4a6e6" if viewing else "#ebb475"
    shade = "#666599" if viewing else WOOD
    d.line(((10, 20), (6, 26)), fill=INK, width=2)
    d.line(((20, 21), (25, 25)), fill=INK, width=2)
    d.polygon([(6, 16), (8, 6), (17, 6), (20, 16), (27, 17), (24, 22), (9, 23)], fill=shade, outline=INK)
    d.polygon([(8, 15), (9, 7), (16, 7), (18, 15)], fill=seat)
    d.polygon([(9, 17), (19, 16), (25, 18), (22, 20), (11, 21)], fill=seat)
    d.line((11, 11, 16, 11), fill=shade)
    d.line((11, 14, 17, 14), fill=shade)
    d.line((5, 15, 10, 15), fill=INK, width=2)
    d.line((20, 14, 27, 14), fill=INK, width=2)
    return im


def coral(lamp=False):
    im, d = sprite()
    shadow(d, 23)
    for path in [[(16, 24), (16, 12), (14, 6)], [(15, 16), (8, 14), (6, 8)],
                 [(16, 19), (22, 13), (25, 6)], [(21, 14), (28, 13)],
                 [(17, 18), (10, 21), (6, 19)]]:
        d.line(path, fill=INK, width=4)
        d.line(path, fill=CORAL, width=2)
        x, y = path[-1]
        d.rectangle((x - 1, y - 1, x + 1, y), fill=PINK)
        if lamp:
            d.rectangle((x - 1, y - 2, x + 1, y - 1), fill="#fff0aa")
    d.polygon([(10, 25), (14, 22), (21, 23), (24, 26), (11, 27)], fill="#a876a4", outline=INK)
    if lamp:
        d.line((14, 25, 20, 25), fill="#ffec9e")
    return im


def telescope():
    im, d = sprite()
    shadow(d)
    d.line(((16, 16), (8, 26)), fill=INK, width=3)
    d.line(((16, 16), (24, 26)), fill=INK, width=3)
    d.line(((16, 17), (17, 28)), fill="#895471", width=2)
    d.polygon([(4, 18), (5, 13), (21, 5), (25, 6), (27, 11), (10, 21), (6, 21)], fill="#705dbc", outline=INK)
    d.line((7, 14, 22, 7), fill="#af9be3", width=2)
    d.polygon([(20, 5), (25, 3), (29, 6), (30, 10), (25, 13), (22, 11)], fill="#59aecc", outline=INK)
    d.line((24, 5, 27, 5, 28, 7), fill="#d0fbeb")
    d.rectangle((14, 17, 17, 19), fill="#ffd481", outline=INK)
    return im


def treehouse():
    im, d = sprite()
    d.rectangle((14, 14, 19, 30), fill=WOOD, outline=INK)
    d.polygon([(1, 13), (4, 6), (9, 2), (21, 1), (28, 4), (31, 9), (30, 15),
               (22, 20), (9, 20), (4, 17)], fill="#3d8050", outline="#345848")
    d.polygon([(5, 11), (8, 6), (17, 3), (25, 4), (27, 8), (23, 12), (11, 14)], fill="#76ab57")
    d.rectangle((9, 12, 24, 21), fill=GOLD_WOOD, outline=INK)
    d.polygon([(7, 13), (16, 6), (25, 11), (26, 14), (8, 14)], fill="#b75b60", outline=INK)
    d.rectangle((13, 15, 17, 20), fill=WOOD, outline=INK)
    d.rectangle((19, 15, 21, 17), fill="#ffefb1")
    d.rectangle((9, 22, 25, 23), fill=WOOD, outline=INK)
    for y in range(24, 32, 2):
        d.line((21, y, 24, y), fill="#e6bb79")
    d.line((21, 22, 21, 31), fill=INK)
    d.line((24, 22, 24, 31), fill=INK)
    return im


def spring():
    im, d = sprite()
    d.ellipse((1, 13, 30, 29), fill="#ae97a4", outline=INK)
    d.ellipse((4, 15, 27, 25), fill="#68b9b2", outline="#466b85")
    d.line((7, 19, 15, 19), fill="#a2e6ce")
    d.line((14, 23, 23, 23), fill="#a2e6ce")
    for x, y in ((9, 7), (16, 5), (22, 8)):
        d.line(((x, y + 8), (x - 1, y + 4), (x + 1, y + 1), (x, y - 2)), fill="#e6f3df", width=2)
    return im


def paste(im, piece, x, y, times=1):
    if times != 1:
        piece = piece.resize((piece.width * times, piece.height * times), Image.Resampling.NEAREST)
    im.alpha_composite(piece, (x, y))


def open_grass():
    """온천 자리: 연못 판에서 연못·다리·길만 풀로 덮는다. 길에서 먼 풀 무늬는 그대로 둔다."""
    board = arrange.pond().convert("RGB")
    plain = board.getpixel((2, 60))
    keep = [(16, 4, 98, 36), (50, 188, 82, 242), (112, 4, 144, 37), (16, 42, 48, 74), (16, 85, 34, 101), (112, 106, 144, 154), (16, 142, 48, 192),
            (82, 124, 98, 140), (98, 150, 122, 168), (112, 168, 144, 240), (16, 210, 76, 242), (82, 217, 98, 233)]
    inside = lambda x, y: any(l <= x < r and t <= y < b for l, t, r, b in keep)
    pixels = {(x, y): board.getpixel((x, y)) for x in range(board.width) for y in range(board.height)}
    tuft = next(color for color in pixels.values() if color != plain)
    soil = [(x, y) for (x, y), c in pixels.items() if c not in (plain, tuft) and not inside(x, y)]
    for x, y in soil:
        for dx in range(-9, 10):
            for dy in range(-9, 10):
                if (x + dx, y + dy) in pixels and not inside(x + dx, y + dy):
                    board.putpixel((x + dx, y + dy), plain)
    return board.convert("RGBA")


def scene(name, board, tint, clear, landmark):
    """있는 마을 판을 바닥으로 쓰고 물건을 올린다.
    전에는 판 가운데(길·징검돌 위)의 16도트를 오려 화면 아래를 채워, 반쪽 돌과 줄무늬가 되풀이됐다(2026-12-19)."""
    for box, avoid in clear:
        arrange.patch(board, box, avoid)
    board = Image.blend(board, Image.new("RGBA", board.size, tint), 0.24)
    for art, (x, y), scale in landmark:
        paste(board, art, x, y, scale)
    board.convert("RGB").save(YARD / f"board-{name}.png", optimize=True)


def village(name):
    return Image.open(YARD / f"board-{name}.png").convert("RGBA")


def prop(sheet, index):
    image = Image.open(YARD / f"props-{sheet}.png").convert("RGBA")
    return image.crop((32 * index, 0, 32 * (index + 1), 32))


def main():
    art = {"table": table(), "picnicTable": table(True), "tent": tent(),
           "bathChair": chair(), "coralLamp": coral(True),
           "viewingChair": chair(True), "telescope": telescope()}
    for name, item in art.items():
        item.save(YARD / f"furniture-{name}.png", optimize=True)
    beds = [(0, 0, 25, 219), (120, 0, 145, 219), (58, 0, 88, 219)]  # 양옆 꽃밭과 가운데 징검돌
    blooms = [(33, 44, 46, 56), (96, 49, 108, 62), (36, 86, 50, 100), (94, 94, 110, 106),
              (34, 135, 45, 143), (99, 142, 111, 152), (36, 177, 48, 188), (100, 194, 112, 203)]
    scene("picnic", village("flower"), "#87b768",
          [(box, [*beds, *blooms]) for box in [(28, 44, 58, 78), (88, 44, 120, 78), (28, 84, 58, 118), (88, 92, 112, 108)]],
          [(art["picnicTable"], (27, 42), 1), (prop("flower", 4), (27, 84), 1), (art["tent"], (88, 44), 1)])
    # 나무집 위쪽 길은 풀과 나무로 덮어, 길이 집 앞에서 끝나게 한다.
    road, woods = (40, 24, 96, 219), [(0, 0, 145, 19), (0, 0, 25, 219), (116, 0, 145, 219)]
    scene("treehouse", village("forest"), "#73a45d",
          [*[((left, 22, left + 14, 47), [road, *woods, (54, 0, 96, 70)]) for left in (54, 68, 82)], ((54, 0, 86, 22), [(54, 0, 94, 60)]), ((94, 80, 122, 108), [road])],
          [(treehouse(), (27, 37), 2), (prop("forest", 0), (92, 76), 1)])
    scene("coral", village("sea"), "#efd295", [((110, 92, 124, 108), []), ((12, 154, 34, 176), [])],
          [(coral(), (40, 76), 2), (coral(), (104, 84), 1), (prop("sea", 0), (8, 124), 1)])
    scene("hotSpring", open_grass(), "#b7a794", [], [(spring(), (48, 42), 2), (art["bathChair"], (112, 68), 1)])
    lanterns = [(22, 34), (88, 88), (18, 144)]
    road = [(54, 0, 112, 80), (24, 70, 80, 126), (58, 100, 112, 180), (34, 168, 80, 219)]
    scene("lantern", village("cherry"), "#495b72", [((x + 2, y + 2, x + 30, y + 31), road) for x, y in lanterns],
          [(prop("cherry", 4), at, 1) for at in lanterns])
    steps = [(70, 48, 90, 60), (69, 58, 89, 70), (66, 69, 87, 81), (63, 80, 83, 92), (59, 91, 79, 103)]
    scene("observatory", village("cloud"), "#7889af", [(box, [(56, 40, 92, 224)]) for box in steps],
          [(art["telescope"], (48, 42), 2), (prop("space", 2), (100, 104), 1)])


if __name__ == "__main__":
    main()
