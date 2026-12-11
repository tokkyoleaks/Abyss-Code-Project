"""Genera los recursos gráficos de AbyssCode a partir de los 4 logos originales.

Uso: python scripts/make-assets.py "<carpeta con AbyssLogo1..4.png>"

Crea:
  src/assets/logos/logo{n}.png   logo completo para fondo oscuro (negro -> blanco)
  src/assets/logos/mark{n}.png   solo el símbolo, para la barra lateral
  resources/icons/icon{n}.png    icono de ventana (símbolo sobre baldosa negra)
  build/icon.ico                 icono del .exe e instalador (logo 1)
  build/installerSidebar.bmp     imagen lateral del instalador (164x314)
  build/uninstallerSidebar.bmp   imagen lateral del desinstalador
  build/installerHeader.bmp      cabecera del instalador (150x57)
"""

import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (5, 4, 9)
PURPLE = (123, 63, 242)


def load(path: str) -> Image.Image:
    return Image.open(path).convert("RGBA")


def on_dark(im: Image.Image) -> Image.Image:
    """Recolour the logo for a black background.

    The originals are black shapes with a thin white sticker outline. On dark
    the black fill becomes white, the thin outline is dropped, and thick white
    areas (the overlap band of logo 4) stay white. Purple stays purple.
    """
    a = np.array(im).astype(np.float32)
    rgb = a[..., :3] / 255.0
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    luma = rgb @ np.array([0.299, 0.587, 0.114])
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    visible = a[..., 3] > 0
    neutral = (sat < 0.28) & visible
    light = neutral & (luma > 0.6)

    # Opening (erode then dilate) keeps only white regions much thicker than the
    # outline, which also drops the small blobs where outlines meet.
    k = max(3, (im.width // 50) | 1)
    mask = Image.fromarray((light * 255).astype(np.uint8), "L")
    thick_img = mask.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))
    thick = np.array(thick_img) > 127
    # Seams along a thick white area stay solid instead of fading into a dark line.
    near_thick = np.array(thick_img.filter(ImageFilter.MaxFilter(9))) > 127
    outline = light & ~near_thick

    # Elsewhere neutral pixels fade out as they get lighter, so the
    # black->outline edge stays smooth.
    fade = np.clip((0.85 - luma) / 0.5, 0, 1)
    a[neutral, 0:3] = 255
    a[..., 3] = np.where(neutral & ~near_thick, a[..., 3] * fade, a[..., 3])
    a[outline, 3] = 0
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def trim(im: Image.Image, pad: int = 0) -> Image.Image:
    alpha = np.array(im)[..., 3]
    ys, xs = np.where(alpha > 12)
    box = (max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad + 1, im.width), min(ys.max() + pad + 1, im.height))
    return im.crop(box)


def split_mark(im: Image.Image) -> Image.Image:
    """Return only the symbol: the rows above the widest empty band (the gap before the wordmark)."""
    im = trim(im)
    alpha = np.array(im)[..., 3]
    filled = (alpha > 12).sum(axis=1) > 0
    best_start, best_len, run_start = 0, 0, None
    for y, f in enumerate(filled):
        if not f and run_start is None:
            run_start = y
        elif f and run_start is not None:
            if y - run_start > best_len:
                best_start, best_len = run_start, y - run_start
            run_start = None
    if best_len == 0:
        return im
    return trim(im.crop((0, 0, im.width, best_start)))


def fit(im: Image.Image, size: int) -> Image.Image:
    im = im.copy()
    im.thumbnail((size, size), Image.LANCZOS)
    return im


def tile(mark: Image.Image, size: int = 1024) -> Image.Image:
    """Symbol centred on a rounded black tile with a soft purple glow."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    radius = int(size * 0.22)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)

    base = Image.new("RGBA", (size, size), BG + (255,))
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    r = int(size * 0.42)
    cx, cy = size // 2, int(size * 0.58)
    gd.ellipse((cx - r, cy - r, cx + r, cy + r), fill=PURPLE + (90,))
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.16))
    base = Image.alpha_composite(base, glow)

    border = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle(
        (2, 2, size - 3, size - 3), radius=radius, outline=(255, 255, 255, 34), width=max(2, size // 256)
    )
    base = Image.alpha_composite(base, border)

    m = fit(mark, int(size * 0.62))
    base.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    canvas.paste(base, (0, 0), mask)
    return canvas


def installer_sidebar(logo: Image.Image, mark: Image.Image) -> Image.Image:
    w, h = 164, 314
    scale = 3  # draw large then downsample for smooth edges
    W, H = w * scale, h * scale
    base = Image.new("RGBA", (W, H), BG + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    r = int(W * 0.55)
    gd.ellipse((W // 2 - r, int(H * 0.38) - r, W // 2 + r, int(H * 0.38) + r), fill=PURPLE + (70,))
    glow = glow.filter(ImageFilter.GaussianBlur(W * 0.18))
    base = Image.alpha_composite(base, glow)
    m = fit(mark, int(W * 0.56))
    base.alpha_composite(m, ((W - m.width) // 2, int(H * 0.30) - m.height // 2))
    wordmark = fit(logo_wordmark(logo), int(W * 0.78))
    base.alpha_composite(wordmark, ((W - wordmark.width) // 2, int(H * 0.56)))
    line = Image.new("RGBA", (int(W * 0.5), max(2, scale)), PURPLE + (200,))
    base.alpha_composite(line, ((W - line.width) // 2, int(H * 0.56) + wordmark.height + 9 * scale))
    return base.resize((w, h), Image.LANCZOS).convert("RGB")


def installer_header(mark: Image.Image) -> Image.Image:
    w, h = 150, 57
    scale = 3
    W, H = w * scale, h * scale
    base = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    m = fit(mark_on_light(mark), int(H * 0.70))
    base.alpha_composite(m, (W - m.width - 10 * scale, (H - m.height) // 2))
    return base.resize((w, h), Image.LANCZOS).convert("RGB")


def mark_on_light(mark: Image.Image) -> Image.Image:
    """Inverse of on_dark for the white installer header: neutral parts become near-black."""
    a = np.array(mark).astype(np.float32)
    rgb = a[..., :3] / 255.0
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    neutral = (sat < 0.28) & (a[..., 3] > 0)
    a[neutral, 0:3] = 12
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def logo_wordmark(logo: Image.Image) -> Image.Image:
    """The 'AbyssCode' text: rows below the widest empty band."""
    im = trim(logo)
    alpha = np.array(im)[..., 3]
    filled = (alpha > 12).sum(axis=1) > 0
    best_end, best_len, run_start = 0, 0, None
    for y, f in enumerate(filled):
        if not f and run_start is None:
            run_start = y
        elif f and run_start is not None:
            if y - run_start > best_len:
                best_end, best_len = y, y - run_start
            run_start = None
    return trim(im.crop((0, best_end, im.width, im.height)))


def main() -> None:
    src = sys.argv[1]
    logos_dir = os.path.join(ROOT, "src", "assets", "logos")
    icons_dir = os.path.join(ROOT, "resources", "icons")
    build_dir = os.path.join(ROOT, "build")
    for d in (logos_dir, icons_dir, build_dir):
        os.makedirs(d, exist_ok=True)

    marks: dict[int, Image.Image] = {}
    logos: dict[int, Image.Image] = {}
    for n in range(1, 5):
        original = load(os.path.join(src, f"AbyssLogo{n}.png"))
        light = on_dark(original)
        logo = trim(light, pad=6)
        mark = split_mark(light)
        logos[n], marks[n] = logo, mark

        fit(logo, 1000).save(os.path.join(logos_dir, f"logo{n}.png"), optimize=True)
        fit(mark, 512).save(os.path.join(logos_dir, f"mark{n}.png"), optimize=True)
        tile(mark, 512).save(os.path.join(icons_dir, f"icon{n}.png"), optimize=True)
        print(f"logo {n}: logo {logo.size} mark {mark.size}")

    icon = tile(marks[1], 1024)
    icon.save(os.path.join(build_dir, "icon.png"))
    icon.save(
        os.path.join(build_dir, "icon.ico"),
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    side = installer_sidebar(logos[1], marks[1])
    side.save(os.path.join(build_dir, "installerSidebar.bmp"))
    side.save(os.path.join(build_dir, "uninstallerSidebar.bmp"))
    installer_header(marks[1]).save(os.path.join(build_dir, "installerHeader.bmp"))
    print("ok")


if __name__ == "__main__":
    main()
