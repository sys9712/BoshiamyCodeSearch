#!/usr/bin/env python3
"""直接由既有 t03/my_app/assets 轉換產生 public/data 與 public/fonts（WOFF2）。

重用 build_data.py 的合併邏輯與 build_fonts.py 的 WOFF2/CSS 產生函式。
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_data  # noqa: E402
import build_fonts  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
LEGACY_ASSETS = Path("/home/antigravity/sys9712/t03/my_app/assets")
DATA_OUT = ROOT / "public" / "data"
FONT_OUT = ROOT / "public" / "fonts"


def _load_mode_table(path: Path) -> dict[str, list[list]]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    chars = raw["chars"]
    codes = raw["codes"]
    assert len(chars) == len(codes), f"chars/codes length mismatch in {path}"
    return dict(zip(chars, codes))


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--data-only"]
    data_only = "--data-only" in sys.argv[1:]
    legacy_dir = Path(args[0]) if args else LEGACY_ASSETS
    if not legacy_dir.is_dir():
        sys.exit(f"找不到來源 assets 目錄：{legacy_dir}")

    print(f"converting data from {legacy_dir} ...")
    modes = {
        name: _load_mode_table(legacy_dir / "data" / "modes" / f"{name}.json")
        for name in ("tc", "sc", "jp", "ext")
    }
    relations = json.loads(
        (legacy_dir / "data" / "relations.json").read_text(encoding="utf-8")
    )
    dataset = build_data.merge_unified_dataset(modes, relations)
    ds_bytes = build_data.write_json(DATA_OUT / "dataset.json", dataset)
    print(
        f"  public/data/dataset.json: {len(dataset['chars'])} chars, "
        f"{len(dataset['notes'])} notes, {len(dataset.get('common', ''))} common, "
        f"{ds_bytes / (1024 * 1024):.2f} MB"
    )

    for filename in ("readings.json", "meta.json"):
        src = legacy_dir / "data" / filename
        dst = DATA_OUT / filename
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        print(f"  public/data/{filename}: {dst.stat().st_size / (1024 * 1024):.2f} MB")

    if data_only:
        print("done (data only).")
        return 0

    print("converting fonts to WOFF2 ...")
    font_pairs = [
        ("BoshiamySans.otf", "BoshiamySans.woff2"),
        ("BoshiamyRare.ttf", "BoshiamyRare.woff2"),
        ("BoshiamySymbols.ttf", "BoshiamySymbols.woff2"),
    ]
    total_src = 0
    total_dst = 0
    for src_name, dst_name in font_pairs:
        src = legacy_dir / "fonts" / src_name
        dst = FONT_OUT / dst_name
        build_fonts.compress_to_woff2(src, dst)
        s_mb = src.stat().st_size / (1024 * 1024)
        d_mb = dst.stat().st_size / (1024 * 1024)
        total_src += src.stat().st_size
        total_dst += dst.stat().st_size
        print(f"  {src_name} ({s_mb:.2f} MB) -> {dst_name} ({d_mb:.2f} MB)")
    print(
        f"  total fonts: {total_src / (1024 * 1024):.2f} MB -> "
        f"{total_dst / (1024 * 1024):.2f} MB"
    )

    for lic in (
        "LICENSE-NotoSansCJK.txt",
        "LICENSE-Plangothic.txt",
        "LICENSE-DejaVu.txt",
    ):
        shutil.copy2(legacy_dir / "fonts" / lic, FONT_OUT / lic)

    css_stats = build_fonts.generate_fonts_css(FONT_OUT, build_fonts.CSS_OUT)
    print(f"  generated src/ui/fonts.css: {css_stats}")
    print("done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
