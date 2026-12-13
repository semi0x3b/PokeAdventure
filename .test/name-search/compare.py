"""browser.py 가 찍은 그림(before-*·after-*)을 기기·화면마다 한 장으로 나란히 붙인다.

쓰는 법: python3 .test/name-search/compare.py <그림 폴더> docs/qa/name-search
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SHOTS, OUT = Path(sys.argv[1]), Path(sys.argv[2])
FONT = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 30, index=6)
GAP, TOP = 16, 56
SIZES = (('pad', '1024x768', 880), ('phone', '390x844', 520), ('pad-portrait', '768x1024', 640), ('phone-landscape', '844x390', 880))


def sheet(width, name, panels):
    images = []
    for label, file in panels:
        image = Image.open(SHOTS / file).convert('RGB')
        images.append((label, image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)))
    canvas = Image.new('RGB', (len(images) * width + (len(images) + 1) * GAP, images[0][1].height + TOP + GAP), '#ffffff')
    draw = ImageDraw.Draw(canvas)
    for index, (label, image) in enumerate(images):
        left = GAP + index * (width + GAP)
        draw.text((left, 12), label, fill='#2b2036', font=FONT)
        canvas.paste(image, (left, TOP))
    canvas.save(OUT / name, quality=84, optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
for kind, size, width in SIZES:
    for screen, title in (('dex', '도감'), ('picker', '친구 고르기')):
        sheet(width, f'{screen}-{size}.jpg', [
            (f'지금({title})', f'before-{kind}-{screen}-1-before-search.png'),
            ('바꾼 뒤 · 찾기 전', f'after-{kind}-{screen}-1-before-search.png'),
            ('찾는 중 「피」', f'after-{kind}-{screen}-2-searching.png'),
            ('맞는 친구 없음', f'after-{kind}-{screen}-3-no-result.png')])
    sheet(width, f'keyboard-{size}.jpg', [
        ('도감 · 키보드 자리 흉내', f'after-{kind}-dex-4-keyboard.png'),
        ('친구 고르기 · 키보드 자리 흉내', f'after-{kind}-picker-4-keyboard.png')])
