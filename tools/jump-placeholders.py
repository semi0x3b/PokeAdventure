#!/usr/bin/env python3
"""폴짝 달리기(js/jump-run.js)의 자리 표시 그림을 만든다.

마을별 새 그림(docs/art/jump-art-spec.md)이 오기 전까지 쓰는 그림이다. 새 그림은 같은 이름·같은 크기로 덮어쓰면 되고
코드는 고치지 않는다(.test/jump-art.test.mjs 가 이름·크기를 검사한다).

  img/jump/lane-<마을>.png       32×48  길 띠 한 조각(가로로 이어 붙임, 불투명)
  img/jump/obstacles-<마을>.png  96×32  32px 칸 3개: 낮은 것, 낮은 것, 높은 것(칸 아래 가운데에 붙임, 투명 배경)
  img/jump/flag.png              32×32  도착 깃발
  img/jump/button.png            32×32  마당의 달리기 버튼 그림

길과 장애물은 img/yard 의 Ninja Adventure(CC0) 타일을 잘라 다시 놓은 것이고, 깃발은 이 도구가 도트를 직접 찍는다.
쓰기: python3 tools/jump-placeholders.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'img' / 'jump'
TILE = 16
CELL = 32

# js/yard.js THEMES 와 같은 순서·같은 id.
THEMES = ['meadow', 'snow', 'forest', 'sea', 'doll', 'robot', 'car', 'dino', 'sweets', 'cherry', 'space', 'gem', 'desert',
          'autumn', 'flower', 'pond', 'harbor', 'train', 'cloud', 'picnic', 'treehouse', 'coral', 'hotSpring', 'lantern', 'observatory']

# TilesetFloor 의 9칸 묶음 왼쪽 위 칸(열, 줄). 가운데 열의 위·가운데·아래 칸을 길 띠로 쓴다.
LANES = {
    'dirt': (0, 7), 'ice': (0, 21), 'white': (0, 14), 'sand': (0, 0), 'pink': (11, 0),
    'forest': (11, 7), 'stone': (11, 14), 'orange': (11, 21),
}
LANE_OF = {
    'snow': 'ice', 'cloud': 'white', 'sea': 'sand', 'desert': 'sand', 'coral': 'sand', 'harbor': 'sand',
    'doll': 'pink', 'sweets': 'pink', 'forest': 'forest', 'dino': 'forest', 'treehouse': 'forest',
    'robot': 'stone', 'car': 'stone', 'space': 'stone', 'gem': 'stone', 'train': 'stone', 'lantern': 'stone',
    'observatory': 'stone', 'hotSpring': 'stone', 'autumn': 'orange',
}

# TilesetNature 의 16px 조각(x, y).
NATURE = {
    'clover': (32, 176), 'bush1': (0, 160), 'bush2': (16, 160), 'bush3': (32, 160),
    'snowBall': (80, 192), 'tealRock': (112, 192), 'snowTeal': (144, 192), 'snowPile': (160, 192),
    'frost1': (128, 208), 'snowBall2': (160, 208), 'greyBall': (176, 208),
    'crystalTeal': (16, 224), 'crystalPink': (32, 224), 'gemOrange': (0, 240), 'gemTeal': (16, 240), 'gemPink': (32, 240),
    'ore1': (64, 224), 'ore2': (80, 224), 'ore3': (96, 224), 'leafOrange': (192, 192), 'sprout': (208, 192),
}
# 낮은 것 둘, 높은 것(아래 조각 위에 위 조각을 얹은 더미).
GREEN = ('bush1', 'bush3', ('bush2', 'bush1'))
OBSTACLES = {
    'snow': ('snowPile', 'snowTeal', ('snowBall2', 'snowBall')),
    'cloud': ('snowPile', 'frost1', ('snowBall2', 'snowBall')),
    'forest': ('bush3', 'sprout', ('bush2', 'bush1')),
    'dino': ('bush3', 'sprout', ('ore3', 'bush1')),
    'sea': ('greyBall', 'snowTeal', ('tealRock', 'greyBall')),
    'coral': ('greyBall', 'snowTeal', ('tealRock', 'greyBall')),
    'harbor': ('greyBall', 'ore3', ('tealRock', 'greyBall')),
    'doll': ('gemPink', 'gemOrange', ('crystalPink', 'gemPink')),
    'sweets': ('gemPink', 'gemOrange', ('crystalPink', 'gemOrange')),
    'robot': ('greyBall', 'ore3', ('ore1', 'ore3')),
    'car': ('greyBall', 'ore3', ('ore1', 'greyBall')),
    'train': ('greyBall', 'ore3', ('ore1', 'ore3')),
    'hotSpring': ('greyBall', 'ore3', ('ore1', 'greyBall')),
    'space': ('gemTeal', 'greyBall', ('ore2', 'crystalTeal')),
    'gem': ('gemTeal', 'gemPink', ('ore2', 'crystalTeal')),
    'lantern': ('greyBall', 'gemOrange', ('ore2', 'gemOrange')),
    'observatory': ('gemTeal', 'greyBall', ('ore2', 'crystalTeal')),
    'desert': ('leafOrange', 'sprout', ('ore2', 'leafOrange')),
    'autumn': ('leafOrange', 'bush3', ('bush2', 'leafOrange')),
}


def trimmed(sheet, name):
    x, y = NATURE[name]
    piece = sheet.crop((x, y, x + TILE, y + TILE))
    return piece.crop(piece.getbbox())


def place(cell, piece, lift=0):
    """조각을 칸 아래 가운데에 붙인다. lift 만큼 위로 올린다."""
    left = (CELL - piece.width) // 2
    top = CELL - piece.height - lift
    cell.alpha_composite(piece, (left, top))


def obstacle_sheet(nature, theme):
    low_a, low_b, (bottom, top) = OBSTACLES.get(theme, GREEN)
    sheet = Image.new('RGBA', (CELL * 3, CELL))
    for index, name in enumerate((low_a, low_b)):
        cell = Image.new('RGBA', (CELL, CELL))
        place(cell, trimmed(nature, name))
        sheet.paste(cell, (index * CELL, 0))
    cell = Image.new('RGBA', (CELL, CELL))
    base = trimmed(nature, bottom)
    place(cell, base)
    place(cell, trimmed(nature, top), lift=base.height - 6)
    sheet.paste(cell, (2 * CELL, 0))
    return sheet


def lane_strip(floor, theme):
    column, row = LANES[LANE_OF.get(theme, 'dirt')]
    strip = Image.new('RGBA', (TILE * 2, TILE * 3))
    for part in range(3):
        piece = floor.crop(((column + 1) * TILE, (row + part) * TILE, (column + 2) * TILE, (row + part + 1) * TILE))
        for repeat in range(2):
            strip.paste(piece, (repeat * TILE, part * TILE))
    return strip


def flag():
    """나무 막대에 체크무늬 깃발(이 도구가 직접 찍은 도트)."""
    image = Image.new('RGBA', (CELL, CELL))
    ink, pole, white, dark = (43, 34, 52, 255), (150, 98, 60, 255), (250, 250, 246, 255), (60, 52, 70, 255)
    for y in range(4, 31):
        for x in (8, 9, 10):
            image.putpixel((x, y), ink if x != 9 or y in (4, 30) else pole)
    for y in range(5, 19):
        for x in range(11, 27):
            edge = y in (5, 18) or x == 26
            check = ((x - 11) // 4 + (y - 6) // 4) % 2 == 0
            image.putpixel((x, y), ink if edge else white if check else dark)
    for x in range(5, 14):
        image.putpixel((x, 31), ink)
    return image


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    floor = Image.open(ROOT / 'img' / 'yard' / 'tileset-floor.png').convert('RGBA')
    nature = Image.open(ROOT / 'img' / 'yard' / 'tileset-nature.png').convert('RGBA')
    for theme in THEMES:
        lane_strip(floor, theme).save(OUT / f'lane-{theme}.png', optimize=True)
        obstacle_sheet(nature, theme).save(OUT / f'obstacles-{theme}.png', optimize=True)
    flag().save(OUT / 'flag.png', optimize=True)
    flag().save(OUT / 'button.png', optimize=True)
    print(f'{len(THEMES)} 마을 × 2 + 깃발·버튼 → {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
