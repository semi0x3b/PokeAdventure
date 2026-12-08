"""가구 32px 원화와 새 마을 160×256 판을 만든다. Pillow 사용."""
from pathlib import Path
from random import Random
from PIL import Image, ImageDraw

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


def tile_board(tile):
    result = Image.new("RGBA", (160, 256))
    for x in range(0, 160, 16):
        for y in range(0, 256, 16):
            result.paste(tile, (x, y))
    return result


def paste(im, piece, x, y, times=1):
    if times != 1:
        piece = piece.resize((piece.width * times, piece.height * times), Image.Resampling.NEAREST)
    im.alpha_composite(piece, (x, y))


def scene(name, source, colors, landmark):
    board = Image.open(YARD / f"board-{source}.png").convert("RGBA")
    center = board.width // 2
    if name in ("picnic", "treehouse", "lantern", "observatory"):
        floor = board.crop((center - 8, 110, center + 8, 126))
    else:
        floor = board.crop((center - 8, 163, center + 8, 179))
    floor = Image.blend(floor, Image.new("RGBA", floor.size, colors[0]), 0.47)
    result = tile_board(floor)
    draw = ImageDraw.Draw(result)
    rand = Random(name)
    for _ in range(140):
        x, y = rand.randrange(160), rand.randrange(75, 256)
        draw.line((x, y, x + rand.randrange(1, 4), y), fill=rand.choice(colors[1:]))
    top = board.crop((0, 0, board.width, 72))
    top = Image.blend(top, Image.new("RGBA", top.size, colors[0]), 0.24)
    paste(result, top, (160 - top.width) // 2, 0)
    if name == "picnic":
        tiles = Image.open(YARD / "tileset-house.png").convert("RGBA")
        fence = tiles.crop((176, 80, 192, 96))
        for x in range(0, 160, 16):
            paste(result, fence, x, 62)
    for art, (x, y), scale in landmark:
        paste(result, art, x, y, scale)
    result.convert("RGB").save(YARD / f"board-{name}.png", optimize=True)


def prop(sheet, index):
    image = Image.open(YARD / f"props-{sheet}.png").convert("RGBA")
    return image.crop((32 * index, 0, 32 * (index + 1), 32))


def main():
    art = {"table": table(), "picnicTable": table(True), "tent": tent(),
           "bathChair": chair(), "coralLamp": coral(True),
           "viewingChair": chair(True), "telescope": telescope()}
    for name, item in art.items():
        item.save(YARD / f"furniture-{name}.png", optimize=True)
    scene("picnic", "flower", ("#87b768", "#73a158", "#9bc376"), [
        (art["picnicTable"], (63, 39), 1), (prop("flower", 4), (20, 62), 1), (art["tent"], (112, 63), 1)])
    scene("treehouse", "forest", ("#73a45d", "#65964f", "#82ad64"), [
        (treehouse(), (48, 37), 2), (prop("forest", 0), (110, 70), 1)])
    scene("coral", "sea", ("#efd295", "#ddbb85", "#f5dea5"), [
        (coral(), (45, 44), 2), (coral(), (103, 67), 1), (prop("sea", 0), (16, 83), 1)])
    scene("hotSpring", "pond", ("#b7a794", "#a99a87", "#d6c3a1"), [
        (spring(), (48, 37), 2), (art["bathChair"], (111, 68), 1)])
    scene("lantern", "cherry", ("#495b72", "#546280", "#68728b"), [
        (prop("cherry", 4), (24, 65), 1), (prop("cherry", 4), (110, 65), 1),
        (prop("cherry", 4), (63, 38), 1)])
    scene("observatory", "cloud", ("#7889af", "#687a9e", "#a1a9ca"), [
        (art["telescope"], (48, 37), 2), (prop("space", 2), (110, 58), 1)])


if __name__ == "__main__":
    main()
