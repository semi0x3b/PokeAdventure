"""찍어 둔 화면을 크기마다 한 장으로 묶는다.
사용: python3 .test/math-steps/compare.py <1.18.2 화면 폴더> <1.19.0 화면 폴더> <저장 폴더>"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SIZES = ['390x664', '390x844', '844x390', '667x331', '768x1024', '768x964', '1024x768', '1024x708', '1180x820']
STATES = [('closed', '모두 5세 · 접음'), ('open', '모두 5세 · 과목별 펼침'), ('notebook-open', '수첩·안내 펼침'), ('mixed', '과목마다 다름 · 접음'), ('mixed-open', '과목마다 다름 · 펼침'), ('result', '다시 맞추기 결과(수학만 다 맞힘)'), ('first-result', '처음 실력 확인 결과(6세 골라 다 틀림)')]
QUESTIONS = [('join', '모으기'), ('join-many-hint', '모으기 5와 5 · 틀린 뒤'), ('split-pick', '가르기 고르기'), ('split-pick-many-hint', '가르기 고르기 9 · 틀린 뒤'), ('ten-pair-hint', '10 짝 · 틀린 뒤'), ('blank-thirty', '30까지 빈칸 셈'), ('sum-thirty-hint', '30까지 덧셈 · 틀린 뒤')]
FONT = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 20)


def sheet(cells, columns, path):
    """cells: (글, 이미지). 두 배로 찍지 않은 화면이라 크기를 줄이지 않는다."""
    gap, head = 16, 32
    width, height = cells[0][1].size
    rows = -(-len(cells) // columns)
    canvas = Image.new('RGB', (gap + columns * (width + gap), rows * (height + head + gap)), 'white')
    draw = ImageDraw.Draw(canvas)
    for index, (label, image) in enumerate(cells):
        x, y = gap + index % columns * (width + gap), index // columns * (height + head + gap)
        draw.text((x, y + 4), label, fill='#333', font=FONT)
        canvas.paste(image, (x, y + head))
    canvas.save(path, quality=80, method=6)


def main():
    before, after, out = map(Path, sys.argv[1:4])
    out.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        portrait = int(size.split('x')[0]) < int(size.split('x')[1])
        opened = lambda folder, name: Image.open(folder / f'{size}-{name}.png').convert('RGB')
        pairs = [cell for name, label in STATES for cell in ((f'1.18.2 · {label}', opened(before, name)), (f'1.19.0 · {label}', opened(after, name)))]
        sheet(pairs, 4 if portrait else 2, out / f'settings-{size}.webp')
        if (after / f'{size}-join.png').exists():
            sheet([(label, opened(after, name)) for name, label in QUESTIONS], 4 if portrait else 3, out / f'questions-{size}.webp')


if __name__ == '__main__':
    main()
