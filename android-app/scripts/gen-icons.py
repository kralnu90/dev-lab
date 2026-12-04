"""Make the Android launcher icons and splash screens from the lab's icons/icon-512.png.
Run from android-app:  npm run icons   (needs Python 3 with Pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw

APP = Path(__file__).resolve().parent.parent
RES = APP / 'android/app/src/main/res'
SRC = Image.open(APP.parent / 'icons/icon-512.png').convert('RGBA')
BG = (0x12, 0x13, 0x1a, 255)
NEAREST = Image.Resampling.NEAREST
LANCZOS = Image.Resampling.LANCZOS

DENSITY = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, s in DENSITY.items():
    d = RES / f'mipmap-{name}'
    legacy = round(48 * s)
    SRC.resize((legacy, legacy), LANCZOS).save(d / 'ic_launcher.png')
    # Round icon: the square icon clipped to a circle.
    r = SRC.resize((legacy, legacy), LANCZOS)
    mask = Image.new('L', (legacy * 4, legacy * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, legacy * 4 - 1, legacy * 4 - 1), fill=255)
    out = Image.new('RGBA', (legacy, legacy), (0, 0, 0, 0))
    out.paste(r, (0, 0), mask.resize((legacy, legacy), LANCZOS))
    out.save(d / 'ic_launcher_round.png')
    # Adaptive foreground: 108dp canvas, artwork inside the 66dp safe zone.
    fg = round(108 * s)
    inner = round(66 * s)
    canvas = Image.new('RGBA', (fg, fg), (0, 0, 0, 0))
    canvas.paste(SRC.resize((inner, inner), LANCZOS), ((fg - inner) // 2,) * 2)
    canvas.save(d / 'ic_launcher_foreground.png')

# Splash screens: dark background with the icon in the middle.
for p in RES.glob('drawable*/splash.png'):
    w, h = Image.open(p).size
    img = Image.new('RGBA', (w, h), BG)
    size = min(w, h) // 3
    img.paste(SRC.resize((size, size), LANCZOS), ((w - size) // 2, (h - size) // 2), SRC.resize((size, size), LANCZOS))
    img.convert('RGB').save(p)

(RES / 'values/ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#12131A</color>\n</resources>\n')
print('icons and splash screens written')
