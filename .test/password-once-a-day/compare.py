"""browser.py shots 로 찍은 두 버전을 크기마다 한 장으로 나란히 붙인다(왼쪽 전, 오른쪽 후).

사용: python3 .test/password-once-a-day/compare.py <찍은 폴더> <저장 폴더> [전 이름표] [후 이름표]
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SIZES = ('390x664', '390x844', '844x390', '667x331', '768x1024', '768x964', '1024x768', '1024x708', '1180x820')
SCREENS = (('1-same-day', '같은 날 5시간 뒤 다시 엶'), ('2-next-day', '다음 날 처음 화면'), ('3-notebooks', '수첩 고르기'),
           ('4-password', '비밀번호'), ('5-limit', '이번 놀이 한도'), ('6-rest', '한도 끝나고 3시간 뒤 다시 엶'))
FONT = '/System/Library/Fonts/AppleSDGothicNeo.ttc'
GAP, HEAD = 16, 56


def main(shots, out, before='1.18.0', after='1.18.1'):
    out.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype(FONT, 24)
    for size in SIZES:
        width, height = map(int, size.split('x'))
        columns = 3 if height > width else 2
        rows = -(-len(SCREENS) // columns)
        cell_width, cell_height = width * 2 + GAP * 3, height + HEAD + GAP
        sheet = Image.new('RGB', (cell_width * columns, cell_height * rows), '#ffffff')
        draw = ImageDraw.Draw(sheet)
        for index, (name, title) in enumerate(SCREENS):
            left, top = index % columns * cell_width + GAP, index // columns * cell_height
            for offset, label, text in ((0, before, f'{before} · {title}'), (width + GAP, after, after)):
                draw.text((left + offset, top + 14), text, font=font, fill='#222222')
                with Image.open(shots / f'{name}-{size}-{label}.png') as shot:
                    sheet.paste(shot.convert('RGB').resize((width, height), Image.LANCZOS), (left + offset, top + HEAD))
        path = out / f'compare-{size}.webp'
        sheet.save(path, quality=82, method=6)
        print(path.name, sheet.size)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]), *sys.argv[3:])
