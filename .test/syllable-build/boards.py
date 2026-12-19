"""browser.py 가 찍은 전(before)·후(after) 화면을 크기마다 한 장으로 나란히 붙인다.

  python3 boards.py 결과폴더   # 결과폴더/before, 결과폴더/after → 결과폴더/compare-<크기>.webp
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

root = Path(sys.argv[1])
STATES = [('1-start', '처음'), ('2-middle', '중간'), ('3-wrong', '틀림'), ('4-done', '끝')]
ROWS = [('before', 'banana', '전 · 바나나(바만)'), ('after', 'banana', '후 · 바나나(5세)'), ('before', 'spoon', '전 · 숟가락(숟만)'),
        ('after', 'spoon', '후 · 숟가락(7세)'), ('after', 'four', '후 · 오토바이(5세)')]
font = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 20)
for first in sorted((root / 'after').glob('*-banana-1-start.png')):
    size = first.name.split('-')[0]
    width, height = map(int, size.split('x'))
    scale = min(1, 460 / width)
    w, h = round(width * scale), round(height * scale)
    portrait = height > width
    # 세로 화면은 두 줄씩 옆으로 붙여 판이 너무 길어지지 않게 한다.
    per_line = 2 if portrait else 1
    lines = -(-len(ROWS) // per_line)
    board = Image.new('RGB', (per_line * (4 * (w + 8) + 24), lines * (h + 40)), 'white')
    draw = ImageDraw.Draw(board)
    for index, (side, word, label) in enumerate(ROWS):
        left, top = index % per_line * (4 * (w + 8) + 24), index // per_line * (h + 40)
        for column, (state, name) in enumerate(STATES):
            x = left + column * (w + 8)
            draw.text((x + 4, top + 6), f'{label} {name}', fill='black', font=font)
            with Image.open(root / side / f'{size}-{word}-{state}.png') as picture:
                board.paste(picture.convert('RGB').resize((w, h), Image.LANCZOS), (x, top + 34))
    board.save(root / f'compare-{size}.webp', quality=86)
    print(size, board.size)
