#!/usr/bin/env python3
"""裁切 App 內嵌字型子集並輸出為 WOFF2，同時產生 unicode-range CSS。

使用方式：
    python3 tools/build_fonts.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

try:
    from fontTools import subset
    from fontTools.ttLib import TTFont
except ImportError:  # pragma: no cover - 環境缺套件時給出清楚指示
    sys.exit("需要 fontTools 與 brotli：請先安裝 tools/requirements.txt")

ROOT = Path(__file__).resolve().parent.parent
RAW_FONTS = ROOT / "tools" / "raw" / "fonts"
OUT = ROOT / "public" / "fonts"
CSS_OUT = ROOT / "src" / "ui" / "fonts.css"

BASE_EXTRA_CHARS = (
    "".join(chr(c) for c in range(0x20, 0x7F))
    + "　、。，．：；！？「」『』（）【】〈〉《》…—·～＋－＝％＆＃＠｜＼／＄︿﹀ˉˊˇˋ˙"
)

FONT_SPECS = [
    {
        "family": "BoshiamySans",
        "style": "Regular",
        "ps_name": "BoshiamySans-Regular",
        "source": RAW_FONTS / "NotoSansCJKtc-Regular.otf",
        "output": OUT / "BoshiamySans.woff2",
        "label": "常用字（Noto Sans CJK TC 子集）",
    },
    {
        "family": "BoshiamyRare",
        "style": "Regular",
        "ps_name": "BoshiamyRare-Regular",
        "source": RAW_FONTS / "PlangothicP1-Regular.ttf",
        "output": OUT / "BoshiamyRare.woff2",
        "label": "罕用字（遍黑體 Plangothic P1 子集）",
    },
    {
        "family": "BoshiamySymbols",
        "style": "Regular",
        "ps_name": "BoshiamySymbols-Regular",
        "source": RAW_FONTS / "DejaVuSans.ttf",
        "output": OUT / "BoshiamySymbols.woff2",
        "label": "符號（DejaVu Sans 子集）",
    },
]

# 日文原始碼表含 6 個 Unicode 未定義之私用區（PUA）碼位，無標準字形。
EXPECTED_PUA = {
    "\uf6e9",
    "\uf6eb",
    "\uf6ec",
    "\uf6ed",
    "\uf6ee",
    "\uf6f1",
}


def collect_needed_chars() -> set[str]:
    """收集 App 可能顯示的所有字元：資料檔、原始碼、ASCII 與中文標點。"""
    chars: set[str] = set(BASE_EXTRA_CHARS)

    dataset_path = ROOT / "public" / "data" / "dataset.json"
    if dataset_path.exists():
        data = json.loads(dataset_path.read_text(encoding="utf-8"))
        chars.update(data["chars"])
        for note in data.get("notes", {}).values():
            for item in note:
                if isinstance(item, str):
                    chars.update(item)

    readings_path = ROOT / "public" / "data" / "readings.json"
    if readings_path.exists():
        readings = json.loads(readings_path.read_text(encoding="utf-8"))
        for entries in readings.values():
            for pinyin, zhuyin, tongyong in entries:
                chars.update(pinyin)
                chars.update(zhuyin)
                chars.update(tongyong)

    src_dir = ROOT / "src"
    if src_dir.exists():
        for ext in ("*.ts", "*.css", "*.html"):
            for path in sorted(src_dir.rglob(ext)):
                chars.update(path.read_text(encoding="utf-8"))
    index_html = ROOT / "index.html"
    if index_html.exists():
        chars.update(index_html.read_text(encoding="utf-8"))

    return chars


def load_cmap(path: Path) -> set[int]:
    with TTFont(str(path), lazy=True) as font:
        return set(font.getBestCmap())


def rename_font(font: TTFont, family: str, style: str, ps_name: str) -> None:
    """改名為本 App 自有名稱，保留原著作權與授權 metadata。"""
    name = font["name"]
    replaced = {1, 2, 3, 4, 6, 16, 17, 18, 21, 22}
    name.names = [rec for rec in name.names if rec.nameID not in replaced]
    full_name = family if style == "Regular" else f"{family} {style}"
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(f"{ps_name};subset", 3, 3, 1, 0x409)
    name.setName(full_name, 4, 3, 1, 0x409)
    name.setName(ps_name, 6, 3, 1, 0x409)


def compress_to_woff2(src: Path, dst: Path) -> None:
    """將既已子集化並改名的 OTF/TTF 轉存為 WOFF2，保留所有 name table。"""
    dst.parent.mkdir(parents=True, exist_ok=True)
    with TTFont(str(src)) as font:
        font.flavor = "woff2"
        font.save(str(dst))


def build_subset(spec: dict, chars: set[str]) -> None:
    src: Path = spec["source"]
    dst: Path = spec["output"]
    if not src.is_file():
        sys.exit(
            f"找不到原始字型 {src}；請先執行 bash tools/fetch_sources.sh 下載字型。"
        )

    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.desubroutinize = src.suffix.lower() == ".otf"
    options.flavor = "woff2"
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.drop_tables += ["DSIG"]

    font = subset.load_font(str(src), options)
    try:
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=sorted(ord(ch) for ch in chars))
        subsetter.subset(font)
        rename_font(font, spec["family"], spec["style"], spec["ps_name"])
        dst.parent.mkdir(parents=True, exist_ok=True)
        subset.save_font(font, str(dst), options)
    finally:
        font.close()


def format_unicode_ranges(codepoints: set[int]) -> str:
    """將碼位集合合併為精確的連續 CSS unicode-range 字串。"""
    sorted_cps = sorted(cp for cp in codepoints if cp > 0)
    if not sorted_cps:
        return ""
    ranges: list[tuple[int, int]] = []
    start = prev = sorted_cps[0]
    for cp in sorted_cps[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            ranges.append((start, prev))
            start = prev = cp
    ranges.append((start, prev))
    return ", ".join(
        f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in ranges
    )


def generate_fonts_css(font_dir: Path = OUT, css_out: Path = CSS_OUT) -> dict[str, int]:
    """依據 WOFF2 實際 cmap 產生 src/ui/fonts.css；罕用字與符號附 unicode-range 延遲載入。"""
    rare_path = font_dir / "BoshiamyRare.woff2"
    symbols_path = font_dir / "BoshiamySymbols.woff2"
    rare_ranges = format_unicode_ranges(load_cmap(rare_path))
    symbols_ranges = format_unicode_ranges(load_cmap(symbols_path))

    lines = [
        "/* 由 tools/convert_from_legacy.py 或 tools/build_fonts.py 自動產生，請勿手動編輯。 */",
        "@font-face {",
        '  font-family: "BoshiamySans";',
        '  src: url("/fonts/BoshiamySans.woff2") format("woff2");',
        "  font-weight: 400;",
        "  font-style: normal;",
        "  font-display: swap;",
        "}",
        "",
        "@font-face {",
        '  font-family: "BoshiamyRare";',
        '  src: url("/fonts/BoshiamyRare.woff2") format("woff2");',
        "  font-weight: 400;",
        "  font-style: normal;",
        "  font-display: swap;",
        f"  unicode-range: {rare_ranges};",
        "}",
        "",
        "@font-face {",
        '  font-family: "BoshiamySymbols";',
        '  src: url("/fonts/BoshiamySymbols.woff2") format("woff2");',
        "  font-weight: 400;",
        "  font-style: normal;",
        "  font-display: swap;",
        f"  unicode-range: {symbols_ranges};",
        "}",
        "",
    ]
    css_out.parent.mkdir(parents=True, exist_ok=True)
    css_out.write_text("\n".join(lines), encoding="utf-8")
    return {
        "rare_ranges": rare_ranges.count(",") + 1 if rare_ranges else 0,
        "symbols_ranges": symbols_ranges.count(",") + 1 if symbols_ranges else 0,
    }


def main() -> int:
    needed = collect_needed_chars()
    cmaps: list[set[int]] = []
    for spec in FONT_SPECS:
        src: Path = spec["source"]
        if not src.is_file():
            sys.exit(
                f"找不到原始字型 {src}；請先執行 bash tools/fetch_sources.sh 下載字型。"
            )
        cmaps.append(load_cmap(src))

    assignments: list[set[str]] = [set() for _ in FONT_SPECS]
    missing: list[str] = []
    for ch in sorted(needed):
        cp = ord(ch)
        for index, cmap in enumerate(cmaps):
            if cp in cmap:
                assignments[index].add(ch)
                break
        else:
            missing.append(ch)

    missing_pua = {ch for ch in missing if 0xE000 <= ord(ch) <= 0xF8FF}
    missing_other = [ch for ch in missing if ch not in missing_pua]

    for spec, chars in zip(FONT_SPECS, assignments):
        build_subset(spec, chars)
        size_mb = spec["output"].stat().st_size / (1024 * 1024)
        print(
            f"{spec['output'].relative_to(ROOT)}  {len(chars):>6} 字  "
            f"{size_mb:.2f} MB  {spec['label']}"
        )

    css_stats = generate_fonts_css()
    print(f"已產生 {CSS_OUT.relative_to(ROOT)} ({css_stats})")

    if missing_other:
        print(f"錯誤：有 {len(missing_other)} 個非 PUA 字元找不到字形：", file=sys.stderr)
        print("  " + "".join(missing_other[:200]), file=sys.stderr)
        return 1

    unexpected_pua = missing_pua - EXPECTED_PUA
    if unexpected_pua:
        print(
            "錯誤：出現未預期的 PUA 碼位："
            + " ".join(f"U+{ord(ch):04X}" for ch in sorted(unexpected_pua)),
            file=sys.stderr,
        )
        return 1

    print(
        f"完成：共需 {len(needed)} 字，內嵌 {sum(map(len, assignments))} 字，"
        f"略過 PUA {len(missing_pua)} 字。"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
