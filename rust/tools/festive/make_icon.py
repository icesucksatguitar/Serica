"""Draws the festive app icon (the Serica mark wearing a Santa hat) from
src-tauri/icons/icon.png: python tools/festive/make_icon.py
Writes src-tauri/icons/festive.png (512) and festive.ico (16-256)."""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2] / 'src-tauri' / 'icons'
S = 4  # supersampling


def bez(p0, p1, p2, p3, n=24):
    out = []
    for i in range(n + 1):
        t = i / n
        a = (1 - t) ** 3
        b = 3 * (1 - t) ** 2 * t
        c = 3 * (1 - t) * t * t
        d = t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def hat(size=600):
    """The hat upright in a size×size layer, band centred at (size/2, size*0.78)."""
    W = size * S
    layer = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    cx, cy = W / 2, W * 0.78
    u = W / 600
    P = lambda x, y: (cx + x * u, cy + y * u)
    # The cone: up from the band, leaning right, its tip flopping down.
    outline = (
        bez(P(-120, 0), P(-110, -120), P(-60, -250), P(40, -275))
        + bez(P(40, -275), P(130, -295), P(205, -230), P(215, -130))
        + bez(P(215, -130), P(190, -170), P(150, -200), P(95, -185))
        + bez(P(95, -185), P(110, -120), P(118, -60), P(120, 0))
    )
    red = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(red).polygon(outline, fill=(255, 255, 255, 255))
    # Shading: light from the top right, darker toward the left and the fold.
    grad = Image.new('RGBA', (W, W))
    gd = ImageDraw.Draw(grad)
    for x in range(0, W, 2):
        t = x / W
        r = int(175 + 70 * t)
        gd.line([(x, 0), (x, W)], width=2, fill=(r, int(28 + 22 * t), int(36 + 16 * t), 255))
    red_mask = red.split()[3]
    layer.paste(grad, (0, 0), red_mask)
    # The flop's underside, a little darker.
    fold = bez(P(215, -130), P(190, -170), P(150, -200), P(95, -185)) + bez(P(95, -185), P(140, -170), P(185, -150), P(215, -130))
    shade = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(shade).polygon(fold, fill=(70, 0, 10, 110))
    layer.alpha_composite(shade.filter(ImageFilter.GaussianBlur(6 * S)))
    d = ImageDraw.Draw(layer)
    fur = (246, 243, 238, 255)
    # The band: a soft rounded strip of fur.
    d.rounded_rectangle([P(-150, -38), P(150, 38)], radius=38 * u, fill=fur)
    # The pompom at the tip.
    px, py = P(222, -112)
    r = 46 * u
    d.ellipse([px - r, py - r, px + r, py + r], fill=fur)
    # Fur shading: a faint shadow along the lower edges.
    sh = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.rounded_rectangle([P(-150, 6), P(150, 38)], radius=30 * u, fill=(150, 140, 135, 90))
    sd.ellipse([px - r * 0.9, py, px + r * 0.9, py + r], fill=(150, 140, 135, 80))
    sh = sh.filter(ImageFilter.GaussianBlur(5 * S))
    mask = Image.new('L', (W, W), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([P(-150, -38), P(150, 38)], radius=38 * u, fill=255)
    md.ellipse([px - r, py - r, px + r, py + r], fill=255)
    layer.paste(Image.alpha_composite(layer, sh), (0, 0), mask)
    return layer


def festive(base: Image.Image) -> Image.Image:
    """The tile, smaller and to the lower right, with a big hat on its top
    left corner hanging out over the edge. Composed on a larger canvas, then
    fitted, so no part of the hat is cut off."""
    n = base.size[0]
    h = hat(600)
    h = h.rotate(24, resample=Image.BICUBIC, center=(h.size[0] / 2, h.size[1] * 0.78), expand=False)
    h = h.crop(h.getbbox())
    pad = n
    work = Image.new('RGBA', (n + pad * 2, n + pad * 2), (0, 0, 0, 0))
    work.alpha_composite(base, (pad, pad))
    # Hat half the tile wide, its band across the tile's top left corner.
    scale = (n * 0.5) / h.size[0]
    h = h.resize((int(h.size[0] * scale), int(h.size[1] * scale)), Image.LANCZOS)
    ox, oy = pad - int(h.size[0] * 0.12), pad - int(h.size[1] * 0.56)
    sm = Image.new('RGBA', h.size, (0, 0, 0, 0))
    sm.putalpha(h.split()[3].point(lambda a: int(a * 0.45)))
    shadow = Image.new('RGBA', work.size, (0, 0, 0, 0))
    shadow.alpha_composite(sm, (ox + n // 90, oy + n // 45))
    work.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(n / 90)))
    work.alpha_composite(h, (ox, oy))
    # Fit everything drawn into a square, with a small margin.
    l, t, r, btm = work.getbbox()
    side = max(r - l, btm - t)
    sq = work.crop((r - side, btm - side, r, btm))
    m = n // 40
    out = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    out.alpha_composite(sq.resize((n - 2 * m, n - 2 * m), Image.LANCZOS), (m, m))
    return out


if __name__ == '__main__':
    base = Image.open(ROOT / 'icon.png').convert('RGBA')
    out = festive(base)
    out.save(ROOT / 'festive.png')
    out.save(ROOT / 'festive.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print('wrote', ROOT / 'festive.png')
