"""찍어 둔 화면을 크기마다 한 장으로 묶는다(왼쪽 바꾸기 전, 오른쪽 바꾼 뒤).
사용: python3 .test/blank-slots/compare.py <전 폴더> <후 폴더> <저장 폴더>"""
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'math-steps'))
from compare import SIZES, sheet

STATES = [('add5', '2 + □ = 5'), ('add15', '8 + □ = 15'), ('add15-hint', '8 + □ = 15 틀린 뒤'), ('sub15', '15 − □ = 8'),
          ('sub15-hint', '15 − □ = 8 틀린 뒤'), ('add26', '22 + □ = 26'), ('add26-hint', '22 + □ = 26 틀린 뒤'), ('sub29-hint', '29 − □ = 20 틀린 뒤')]


def main():
    before, after, out = map(Path, sys.argv[1:4])
    out.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        width, height = map(int, size.split('x'))
        # 표 글씨체에 「−」가 없어 「–」로 바꿔 적는다.
        cells = [(f'{when} · {label}'.replace('−', '–'), Image.open(folder / f'{size}-{name}.png').convert('RGB'))
                 for name, label in STATES for when, folder in (('전', before), ('후', after))]
        sheet(cells, 4 if width < height else 2, out / f'{size}.webp')


if __name__ == '__main__':
    main()
