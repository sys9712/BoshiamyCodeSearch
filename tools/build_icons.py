#!/usr/bin/env python3
"""由專案內 BoshiamySans.woff2 產生高辨識簡潔外框「嘸」字 App 與 Tray 圖示。

使用方式：
    python3 tools/build_icons.py
    python3 tools/build_icons.py --preview /path/to/icon_preview.png
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT_WOFF2 = ROOT / "public" / "fonts" / "BoshiamySans.woff2"
ICONS_DIR = ROOT / "src-tauri" / "icons"
PUBLIC_ICON = ROOT / "public" / "icon.png"

BG_AMBER = (180, 83, 9, 255)      # #B45309
BORDER_CREAM = (254, 243, 199, 255)  # #FEF3C7
FG_WHITE = (255, 255, 255, 255)


def draw_icon(
    font_path: Path,
    canvas_size: int,
    rect: tuple[int, int, int, int],
    radius: int,
    border_width: int,
    font_size: int,
    stroke_width: int,
) -> Image.Image:
    img = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle(
        rect,
        radius=radius,
        fill=BG_AMBER,
        outline=BORDER_CREAM,
        width=border_width,
    )
    font = ImageFont.truetype(str(font_path), font_size)
    bbox = draw.textbbox((0, 0), "嘸", font=font, stroke_width=stroke_width)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (canvas_size - tw) / 2 - bbox[0]
    ty = (canvas_size - th) / 2 - bbox[1] - canvas_size * 0.008
    draw.text(
        (tx, ty),
        "嘸",
        font=font,
        fill=FG_WHITE,
        stroke_width=stroke_width,
        stroke_fill=FG_WHITE,
    )
    return img


def build_preview(tray_icon: Image.Image, out_path: Path) -> None:
    sizes = (16, 22, 24, 32, 64)
    w, h = 420, 190
    sheet = Image.new("RGBA", (w, h), (120, 120, 120, 255))
    draw = ImageDraw.Draw(sheet)
    panels = [
        (0, (30, 30, 30, 255), "Dark panel #1E1E1E"),
        (95, (243, 244, 246, 255), "Light panel #F3F4F6"),
    ]
    for y0, bg, label in panels:
        draw.rectangle([0, y0, w, y0 + 95], fill=bg)
        x = 24
        for s in sizes:
            resized = tray_icon.resize((s, s), Image.Resampling.LANCZOS)
            y = y0 + (95 - s) // 2 + 6
            sheet.alpha_composite(resized, (x, y))
            x += s + 34
        fg = (230, 230, 230, 255) if bg[0] < 100 else (30, 30, 30, 255)
        draw.text((24, y0 + 8), f"{label}  (16 / 22 / 24 / 32 / 64 px)", fill=fg)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)


def main() -> int:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        otf_path = Path(tmp) / "BoshiamySans.otf"
        with TTFont(str(FONT_WOFF2)) as font:
            font.flavor = None
            font.save(str(otf_path))

        app_icon = draw_icon(
            otf_path,
            canvas_size=1024,
            rect=(48, 48, 976, 976),
            radius=210,
            border_width=28,
            font_size=640,
            stroke_width=10,
        )
        app_icon.save(ICONS_DIR / "source.png")

        tray_hi = draw_icon(
            otf_path,
            canvas_size=256,
            rect=(8, 8, 248, 248),
            radius=44,
            border_width=10,
            font_size=178,
            stroke_width=3,
        )
        tray_64 = tray_hi.resize((64, 64), Image.Resampling.LANCZOS)
        tray_64.save(ICONS_DIR / "tray.png")
        tray_64.save(PUBLIC_ICON)

        ext_icons_dir = ROOT / "extension" / "icons"
        ext_icons_dir.mkdir(parents=True, exist_ok=True)
        for size in (16, 32, 48):
            tray_hi.resize((size, size), Image.Resampling.LANCZOS).save(
                ext_icons_dir / f"icon-{size}.png"
            )
        app_icon.resize((128, 128), Image.Resampling.LANCZOS).save(
            ext_icons_dir / "icon-128.png"
        )

        if len(sys.argv) >= 3 and sys.argv[1] == "--preview":
            build_preview(tray_64, Path(sys.argv[2]))
            print(f"preview saved: {sys.argv[2]}")

    print(
        "generated source.png (1024), tray.png (64), public/icon.png (64), "
        "extension/icons/icon-{16,32,48,128}.png"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
