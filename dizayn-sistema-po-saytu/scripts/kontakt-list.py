#!/usr/bin/env python3
"""Склеивает несколько снимков в один контактный лист (JPEG до 1 МБ).

Зачем: каждая картинка, которую Claude открывает, стоит лимита. Один лист = одна
картинка, а на нём 4–9 снимков с подписями. Держим не больше 5 картинок за сообщение.

  python3 kontakt-list.py <out.jpg> <img> [<img> …] [--cols 3] [--width 1800]
  (на Windows вместо python3 бывает python или py)

Пары «оригинал | компонент» для сверки: --cols 2 и файлы парами по порядку.
Кусок оригинала вырезается прямо тут, без сетки:
  desktop-1.png@170,540,680,200   (x,y,ширина,высота в пикселях файла)
Ширину куска брать равной data-w компонента: срезы сайта сняты в 1×, компоненты в 2×,
при равной ширине в CSS-пикселях пара выходит в одном масштабе и размер текста сравним.
Нужен Pillow: python3 -m pip install --user pillow
"""
import argparse, io, os, sys
# Windows: вывод в UTF-8, иначе русский текст роняет скрипт при перехвате вывода.
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit('Нет пакета Pillow. Поставьте: python3 -m pip install --user pillow '
             '(на Windows: python -m pip install --user pillow)')

LIMIT = 950_000

def font(size):
    windir = os.environ.get('WINDIR', 'C:\\Windows')
    for p in ('/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf',
              os.path.join(windir, 'Fonts', 'arial.ttf'),
              '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('images', nargs='+')
    ap.add_argument('--cols', type=int, default=3)
    ap.add_argument('--width', type=int, default=1800)
    a = ap.parse_args()

    cols = max(1, min(a.cols, len(a.images)))
    gap, label_h = 12, 30
    cell_w = (a.width - gap * (cols + 1)) // cols
    f = font(18)
    cells = []
    for path in a.images:
        box = None
        if '@' in path:
            path, spec = path.rsplit('@', 1)
            x, y, w, h = (int(v) for v in spec.split(','))
            box = (x, y, x + w, y + h)
        im = Image.open(path).convert('RGB')
        if box:
            im = im.crop(box)
        h = round(im.height * cell_w / im.width)
        cells.append((os.path.basename(path), im.resize((cell_w, h), Image.LANCZOS)))

    rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
    row_h = [max(c[1].height for c in r) + label_h for r in rows]
    sheet = Image.new('RGB', (a.width, sum(row_h) + gap * (len(rows) + 1)), (128, 128, 128))
    d = ImageDraw.Draw(sheet)
    y = gap
    for r, rh in zip(rows, row_h):
        x = gap
        for name, im in r:
            d.text((x, y + 4), name, fill=(255, 255, 255), font=f)
            sheet.paste(im, (x, y + label_h))
            x += cell_w + gap
        y += rh + gap

    # Высокий лист читается плохо и весит много: ужимаем до 2400 px по большей стороне.
    if max(sheet.size) > 2400:
        k = 2400 / max(sheet.size)
        sheet = sheet.resize((round(sheet.width * k), round(sheet.height * k)), Image.LANCZOS)
    for q in (85, 75, 65, 55, 45):
        buf = io.BytesIO()
        sheet.save(buf, 'JPEG', quality=q)
        if buf.tell() <= LIMIT:
            break
    else:
        sheet = sheet.resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS)
        buf = io.BytesIO(); sheet.save(buf, 'JPEG', quality=60)
    with open(a.out, 'wb') as fh:
        fh.write(buf.getvalue())
    print(f'{a.out}: {sheet.width}×{sheet.height}, {buf.tell() // 1024} КБ, снимков {len(cells)}')

if __name__ == '__main__':
    main()
