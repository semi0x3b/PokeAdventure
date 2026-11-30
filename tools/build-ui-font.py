"""화면 글씨체 Adventure Round 만들기 (나눔스퀘어라운드 R·B·EB → css/fonts/*.woff2).

원본: 네이버 한글 글꼴 배포처 https://hangeul.naver.com/font/nanum 의 nanum-square-round.zip (TTF).
라이선스: SIL Open Font License 1.1, 예약 글꼴 이름(Reserved Font Name)에 NanumSquareRound 가 있어
글자를 덜어 낸 수정본은 그 이름을 쓸 수 없다 → 글꼴 안의 이름을 모두 Adventure Round 로 바꾼다(저작권 줄은 그대로).

글자: node tools/ui-font-chars.mjs (KS X 1001 한글 2,350자 + 게임 화면 글자 + 영숫자·기호).
원본에 없는 두 글자를 만든다: − (U+2212, 수학 빼기 — 하이픈의 둥근 끝을 살려 가운데를 + 너비로 늘림), é (e + ´ 조합).

실행: pip install fonttools brotli 후
  python3 tools/build-ui-font.py <NanumSquareRoundR.ttf 등이 있는 폴더>
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'css' / 'fonts'
FAMILY = 'Adventure Round'
WEIGHTS = [('NanumSquareRoundR.ttf', 400, 'Regular'), ('NanumSquareRoundB.ttf', 700, 'Bold'), ('NanumSquareRoundEB.ttf', 800, 'ExtraBold')]


def bounds(font, name):
    pen = BoundsPen(font.getGlyphSet())
    font.getGlyphSet()[name].draw(pen)
    return pen.bounds


def add_glyph(font, name, glyph, advance, lsb, codepoint):
    font['glyf'][name] = glyph
    font['hmtx'][name] = (advance, lsb)
    order = font.getGlyphOrder()
    if name not in order:
        font.setGlyphOrder(order + [name])
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap[codepoint] = name


def add_minus(font):
    """수학 빼기(−): 하이픈 윤곽의 오른쪽 절반을 + 의 오른쪽 끝까지 밀고, 세로는 + 가운데에 맞춘다."""
    cmap = font.getBestCmap()
    plus, hyphen = cmap[ord('+')], cmap[ord('-')]
    px0, py0, px1, py1 = bounds(font, plus)
    hx0, hy0, hx1, hy1 = bounds(font, hyphen)
    source = font['glyf'][hyphen]
    source.expand(font['glyf'])
    coords, ends, flags = source.getCoordinates(font['glyf'])
    middle = (hx0 + hx1) / 2
    dx_left, dx_right = px0 - hx0, px1 - hx1
    dy = (py0 + py1) / 2 - (hy0 + hy1) / 2
    glyph = Glyph()
    glyph.numberOfContours = len(ends)
    glyph.coordinates = coords.copy()
    for i, (x, y) in enumerate(glyph.coordinates):
        glyph.coordinates[i] = (round(x + (dx_right if x > middle else dx_left)), round(y + dy))
    glyph.endPtsOfContours = list(ends)
    glyph.flags = flags
    glyph.program = source.program if hasattr(source, 'program') else None
    if glyph.program is None:
        from fontTools.ttLib.tables import ttProgram
        glyph.program = ttProgram.Program()
        glyph.program.fromBytecode(b'')
    glyph.recalcBounds(font['glyf'])
    add_glyph(font, 'uni2212', glyph, font['hmtx'][plus][0], glyph.xMin, 0x2212)


def add_e_acute(font):
    """é: e 위에 ´ 를 e 가운데로 옮겨 얹는 조합 글리프. ´ 가 e 와 겹치면 e 위로 40 만큼 띄운다."""
    cmap = font.getBestCmap()
    e, acute = cmap[ord('e')], cmap[0xB4]
    ex0, _, ex1, ey1 = bounds(font, e)
    ax0, ay0, ax1, _ = bounds(font, acute)
    dx = round((ex0 + ex1) / 2 - (ax0 + ax1) / 2)
    dy = max(0, round(ey1 + 40 - ay0))
    glyph = Glyph()
    glyph.numberOfContours = -1
    glyph.components = []
    for base, x, y, flags in ((e, 0, 0, 0x4 | 0x200), (acute, dx, dy, 0x4)):  # 0x200: e 의 너비를 쓴다
        component = GlyphComponent()
        component.glyphName, component.x, component.y, component.flags = base, x, y, flags
        glyph.components.append(component)
    glyph.recalcBounds(font['glyf'])
    add_glyph(font, 'eacute', glyph, font['hmtx'][e][0], font['hmtx'][e][1], 0xE9)


def rename(font, style, weight):
    name = font['name']
    full = f'{FAMILY} {style}'
    postscript = f'AdventureRound-{style}'
    keep = {0, 8, 9, 11, 12, 13, 14}  # 저작권·제작자·라이선스 줄은 그대로(원래 이름이 든 상표 줄 7 은 뺀다)
    for record in list(name.names):
        if record.nameID not in keep:
            name.names.remove(record)
    for name_id, value in ((1, FAMILY), (2, 'Regular'), (3, f'{postscript};build-ui-font'), (4, full), (5, 'Version 1.0'), (6, postscript), (16, FAMILY), (17, style)):
        name.setName(value, name_id, 3, 1, 0x409)
    font['OS/2'].usWeightClass = weight
    if 'CFF ' in font:
        raise SystemExit('TTF 원본을 쓰세요(OTF 아님).')


def main(source_dir):
    chars = subprocess.run(['node', str(ROOT / 'tools' / 'ui-font-chars.mjs')], check=True, capture_output=True, text=True).stdout
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {'family': FAMILY, 'source': 'NanumSquareRound (NAVER, https://hangeul.naver.com/font/nanum)', 'license': 'OFL-1.1', 'files': {}}
    covered: set = set()
    first = True
    for file_name, weight, style in WEIGHTS:
        source = Path(source_dir) / file_name
        font = TTFont(source)
        add_minus(font)
        add_e_acute(font)
        rename(font, style, weight)
        options = subset.Options()
        options.flavor = 'woff2'
        options.name_IDs = ['*']
        options.name_languages = ['*']
        options.notdef_outline = True
        options.glyph_names = False
        subsetter = subset.Subsetter(options)
        subsetter.populate(text=chars)
        subsetter.subset(font)
        output = OUT / f'adventure-round-{weight}.woff2'
        font.flavor = 'woff2'
        font.save(output)
        have = {chr(code) for code in font.getBestCmap()}
        covered = have if first else covered & have
        first = False
        manifest['files'][output.name] = {'weight': weight, 'sourceFile': file_name, 'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'bytes': output.stat().st_size}
    manifest['characters'] = ''.join(sorted(covered))
    (OUT / 'adventure-round.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    missing = sorted(set(chars) - covered - {' '})
    print('woff2:', {k: v['bytes'] for k, v in manifest['files'].items()}, '빠진 글자:', ''.join(missing) or '없음')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
