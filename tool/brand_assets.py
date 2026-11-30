"""Builds Orbit brand assets: the in-app planet mark and the launcher icons.

Run from the project root:  python tool/brand_assets.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICON_SRC = ROOT / "docs/brand/icon_cut.png"
MARK_SRC = ROOT / "docs/brand/saturn_cut.png"
MARK_OUT = ROOT / "assets/brand/orbit_mark.png"
RES = ROOT / "android/app/src/main/res"

PLATE = (242, 245, 250, 255)
EDGE = (222, 229, 239, 255)
ADAPTIVE_BG = "#EFF3F9"


def cropped(path: Path, pad: float = 0.03) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    box = im.split()[3].getbbox()
    if box:
        im = im.crop(box)
    w, h = im.size
    p = int(max(w, h) * pad)
    canvas = Image.new("RGBA", (w + 2 * p, h + 2 * p), (0, 0, 0, 0))
    canvas.paste(im, (p, p), im)
    return canvas


def fit(src: Image.Image, width: int) -> Image.Image:
    r = width / src.width
    return src.resize((width, int(src.height * r)), Image.LANCZOS)


def legacy_icon(src: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    inset = size * 0.015
    draw.ellipse(
        [inset, inset, size - inset, size - inset],
        fill=PLATE,
        outline=EDGE,
        width=max(1, int(size * 0.008)),
    )
    fg = fit(src, int(size * 0.74))
    canvas.alpha_composite(fg, ((size - fg.width) // 2, (size - fg.height) // 2))
    return canvas


def adaptive_foreground(src: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    fg = fit(src, int(size * 0.60))
    canvas.alpha_composite(fg, ((size - fg.width) // 2, (size - fg.height) // 2))
    return canvas


def main() -> None:
    mark = cropped(MARK_SRC, 0.05)
    mark = fit(mark, 512)
    MARK_OUT.parent.mkdir(parents=True, exist_ok=True)
    mark.save(MARK_OUT, optimize=True)

    icon = cropped(ICON_SRC, 0.0)
    density = {
        "mdpi": 48,
        "hdpi": 72,
        "xhdpi": 96,
        "xxhdpi": 144,
        "xxxhdpi": 192,
    }
    for name, size in density.items():
        out = RES / f"mipmap-{name}" / "ic_launcher.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        legacy_icon(icon, size).save(out, optimize=True)
        print("icon", out, size)

    fg_out = RES / "drawable" / "ic_launcher_foreground.png"
    adaptive_foreground(icon, 432).save(fg_out, optimize=True)
    print("foreground", fg_out, 432)

    colors = RES / "values" / "colors.xml"
    colors.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{ADAPTIVE_BG}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )
    adaptive = RES / "mipmap-anydpi-v26" / "ic_launcher.xml"
    adaptive.parent.mkdir(parents=True, exist_ok=True)
    adaptive.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background"/>\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground"/>\n'
        "</adaptive-icon>\n",
        encoding="utf-8",
    )
    print("adaptive", adaptive)


if __name__ == "__main__":
    main()
