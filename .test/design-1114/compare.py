# before/after 를 나란히 붙인 compare-<크기>-<화면>.jpg 를 만든다(왼쪽 전, 오른쪽 후).
import glob, os
from PIL import Image, ImageDraw
for after in sorted(glob.glob('after-*.jpg')):
    key = after[len('after-'):]
    before = 'before-' + key
    a = Image.open(after)
    b = Image.open(before) if os.path.exists(before) else Image.new('RGB', a.size, (230, 230, 230))
    gap = 16
    out = Image.new('RGB', (a.width + b.width + gap, max(a.height, b.height)), (255, 255, 255))
    out.paste(b, (0, 0)); out.paste(a, (b.width + gap, 0))
    out.save('compare-' + key, quality=80)
