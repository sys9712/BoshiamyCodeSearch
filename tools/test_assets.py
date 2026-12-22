#!/usr/bin/env python3
"""驗證 public/data/ 與 public/fonts/ 的完整性、排序、標註、字型改名與覆蓋率。"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
FONT_DIR = ROOT / "public" / "fonts"
EXPECTED_PUA = {0xF6E9, 0xF6EB, 0xF6EC, 0xF6ED, 0xF6EE, 0xF6F1}
FORBIDDEN_NAMES = ("noto", "plangothic", "遍黑", "dejavu", "bitstream", "vera")


class AssetsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.dataset = json.loads((DATA_DIR / "dataset.json").read_text(encoding="utf-8"))
        cls.readings = json.loads((DATA_DIR / "readings.json").read_text(encoding="utf-8"))
        cls.meta = json.loads((DATA_DIR / "meta.json").read_text(encoding="utf-8"))
        cls.index = {ch: i for i, ch in enumerate(cls.dataset["chars"])}

    def test_dataset_count_and_no_ct(self) -> None:
        self.assertEqual(len(self.dataset["chars"]), 76363)
        self.assertEqual(len(self.dataset["chars"]), len(self.dataset["codes"]))
        self.assertEqual(len(self.dataset.get("common", "")), 5401)
        self.assertFalse((DATA_DIR / "modes").exists())
        self.assertFalse((DATA_DIR / "ct.json").exists())

    def test_spot_chars_codes_flags_and_sort(self) -> None:
        wu_codes = self.dataset["codes"][self.index["嘸"]]
        self.assertIn(["OEK", 0], wu_codes)
        self.assertIn(["OVFF", 0], wu_codes)
        self.assertIn(["OGLV", 0], wu_codes)
        self.assertIn(["OGL", 1], wu_codes)
        # 排序規則：flag rank -> length -> lex
        ranks = [(flag, len(code), code) for code, flag in wu_codes]
        self.assertEqual(ranks, sorted(ranks))

        heng_codes = [c for c, _ in self.dataset["codes"][self.index["衡"]]]
        self.assertEqual(len(heng_codes), len(set(heng_codes)))
        for expected in ("MIUI", "MIUT", "UT"):
            self.assertIn(expected, heng_codes)

        di_codes = self.dataset["codes"][self.index["鍉"]]
        flags = {f for _, f in di_codes}
        self.assertEqual(flags, {0, 1, 2})

    def test_glyph_notes_alignment(self) -> None:
        notes = self.dataset["notes"]
        self.assertEqual(notes["嘸"], ["簡", "呒"])
        self.assertEqual(notes["對"], ["簡", "对"])
        self.assertEqual(notes["对"], ["繁", "對"])
        self.assertEqual(notes["虾"], ["繁", "蝦"])
        self.assertEqual(notes["あ"], ["平", "ア", "片假名", 1])
        self.assertEqual(notes["ア"], ["片假名", "あ", "平", 1])
        self.assertEqual(notes["ヵ"], ["片假名", None, None, 1])
        self.assertEqual(notes["ヶ"], ["片假名", None, None, 1])
        self.assertEqual(notes["𠀀"], ["擴充字"])
        self.assertEqual(notes["㐀"], ["擴充字"])
        self.assertNotIn("人", notes)
        self.assertNotIn("水", notes)
        self.assertNotIn("✈", notes)

    def test_readings_and_meta(self) -> None:
        self.assertGreater(len(self.readings), 40000)
        self.assertEqual(self.readings["嘸"][0], ["wǔ", "ㄨˇ", "wǔ"])
        self.assertEqual(self.meta["sources"]["unihan"], "Unicode 18.0.0")
        self.assertIn("tc", self.meta["modes"])
        self.assertIn("ct", self.meta["modes"])

    def test_woff2_fonts_renamed_and_licensed(self) -> None:
        expected_fonts = {
            "BoshiamySans.woff2": "BoshiamySans",
            "BoshiamyRare.woff2": "BoshiamyRare",
            "BoshiamySymbols.woff2": "BoshiamySymbols",
        }
        total_bytes = 0
        for filename, family in expected_fonts.items():
            path = FONT_DIR / filename
            self.assertTrue(path.is_file(), filename)
            total_bytes += path.stat().st_size
            with TTFont(str(path)) as font:
                self.assertEqual(font.flavor, "woff2")
                name_table = font["name"]
                for name_id in (1, 4, 6):
                    rec = name_table.getName(name_id, 3, 1, 0x409)
                    self.assertIsNotNone(rec, f"{filename} missing nameID {name_id}")
                    val = rec.toUnicode()
                    self.assertTrue(val.startswith(family), f"{filename} nameID {name_id}: {val}")
                    for bad in FORBIDDEN_NAMES:
                        self.assertNotIn(bad, val.lower(), f"{filename} forbidden name: {val}")
        # WOFF2 should be significantly smaller than original ~21.4 MB
        self.assertLess(total_bytes, 16 * 1024 * 1024)

        for lic in (
            "LICENSE-NotoSansCJK.txt",
            "LICENSE-Plangothic.txt",
            "LICENSE-DejaVu.txt",
        ):
            self.assertTrue((FONT_DIR / lic).is_file(), lic)
            self.assertGreater((FONT_DIR / lic).stat().st_size, 1000)

    def test_font_coverage_and_css(self) -> None:
        covered: set[int] = set()
        for filename in ("BoshiamySans.woff2", "BoshiamyRare.woff2", "BoshiamySymbols.woff2"):
            with TTFont(str(FONT_DIR / filename), lazy=True) as font:
                covered.update(font.getBestCmap())

        needed: set[str] = set(self.dataset["chars"])
        for note in self.dataset["notes"].values():
            for item in note:
                if isinstance(item, str):
                    needed.update(item)
        for entries in self.readings.values():
            for pinyin, zhuyin, tongyong in entries:
                needed.update(pinyin)
                needed.update(zhuyin)
                needed.update(tongyong)
        src_dir = ROOT / "src"
        if src_dir.exists():
            for ext in ("*.ts", "*.css", "*.html"):
                for p in src_dir.rglob(ext):
                    needed.update(p.read_text(encoding="utf-8"))
        index_html = ROOT / "index.html"
        if index_html.exists():
            needed.update(index_html.read_text(encoding="utf-8"))

        missing = {ord(ch) for ch in needed if ord(ch) >= 0x20 and ord(ch) not in covered}
        # 允許控制字元/零寬空白以外缺字恰好是 6 個日文 PUA
        missing = {cp for cp in missing if cp not in {0x7F, 0x00A0, 0xFEFF, 0x200B}}
        self.assertEqual(missing, EXPECTED_PUA, f"missing: {[hex(c) for c in sorted(missing)]}")

        css_path = ROOT / "src" / "ui" / "fonts.css"
        self.assertTrue(css_path.is_file())
        css_text = css_path.read_text(encoding="utf-8")
        self.assertIn("BoshiamyRare.woff2", css_text)
        self.assertIn("unicode-range:", css_text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
