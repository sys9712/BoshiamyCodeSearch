#!/usr/bin/env python3
"""合併嘸蝦米碼表與 Unihan 讀音，產生 Flutter App 使用的 JSON assets。

使用方式：
    python3 tools/build_data.py

輸入：tools/raw/（由 tools/fetch_sources.sh 下載）
輸出：public/data/dataset.json、public/data/readings.json、public/data/meta.json
"""

from __future__ import annotations

import collections
import json
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pinyin_conv  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "tools" / "raw"
OUT = ROOT / "public" / "data"

# 版本資訊（與 tools/fetch_sources.sh 一致）
SOURCES = {
    "rime_liur": "housechou/RIME-Liur2024@ca07d9f7dcad938a4c18d5257dbe92892d6d8a4d",
    "liu57a": "amigo821/my-cin-tables@947c8c345f585cd277df45af5a4085048471d709",
    "unihan": "Unicode 18.0.0",
    "opencc": "BYVoid/OpenCC@d2d21fda6606efb7b39bcc0225a8d2e567836651 (TSCharacters.txt, STCharacters.txt)",
}

TAG_STANDARD = 0
TAG_SHORT = 1
TAG_LIU_ONLY = 2  # 只出現在 liu57a 表、RIME 表中沒有的碼

# 依字義調整讀音順序（Unihan kMandarin 為「fǔ wǔ」，但「嘸蝦米」品牌讀作 ㄨˇ）。
PRIMARY_READING_OVERRIDES = {
    "嘸": "wǔ",
}


def is_cjk(ch: str) -> bool:
    o = ord(ch)
    return (
        0x3400 <= o <= 0x4DBF
        or 0x4E00 <= o <= 0x9FFF
        or 0xF900 <= o <= 0xFAFF
        or 0x20000 <= o <= 0x3FFFF
    )


# ---------------------------------------------------------------------------
# 原始碼表解析
# ---------------------------------------------------------------------------

def load_rime_dict(path: Path) -> dict[str, list[str]]:
    """解析 RIME *.dict.yaml；回傳 {字: [原始碼, ...]}（保留檔內順序）。"""
    result: dict[str, list[str]] = {}
    started = False
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.rstrip("\r")
        if not started:
            if line.strip() == "...":
                started = True
            continue
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 2:
            continue
        word, code = parts[0].strip(), parts[1].strip()
        if not word or not code or len(word) != 1:
            continue
        result.setdefault(word, []).append(code)
    if not started or not result:
        raise ValueError(f"failed to parse RIME dict: {path}")
    return result


def load_liu57a(path: Path) -> dict[str, list[str]]:
    """解析 liu57a_ersu 的 .cin（%chardef 區段）；回傳 {字: [碼, ...]}。"""
    result: dict[str, list[str]] = {}
    inside = False
    text = path.read_text(encoding="utf-8-sig")
    for line in text.splitlines():
        if "%chardef begin" in line:
            inside = True
            continue
        if "%chardef end" in line:
            break
        if not inside:
            continue
        parts = line.split()
        if len(parts) < 2:
            continue
        code, ch = parts[0], parts[1]
        if len(ch) != 1:
            continue
        result.setdefault(ch, []).append(code)
    if not result:
        raise ValueError(f"failed to parse cin: {path}")
    return result


def load_opencc_map(path: Path) -> dict[str, str]:
    """解析 OpenCC 對照表（TSCharacters 繁→簡／STCharacters 簡→繁），取第一候選。"""
    mapping: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        if "\t" not in line:
            continue
        key, values = line.split("\t", 1)
        candidates = [v for v in values.split() if v]
        if len(key) != 1 or not candidates:
            continue
        first = candidates[0]
        if len(first) == 1 and first != key:
            mapping[key] = first
    return mapping


# ---------------------------------------------------------------------------
# 合併
# ---------------------------------------------------------------------------

def normalize_code(raw: str) -> tuple[str, bool]:
    """回傳 (大寫代碼, 是否為 RIME 的 ~ 簡碼/替代拆碼)。"""
    short = raw.startswith("~")
    code = raw[1:] if short else raw
    return code.upper(), short


def merge_mode(
    rime: dict[str, list[str]],
    liu: dict[str, list[str]],
    *,
    add_liu_only: str = "none",  # none | cjk | all
) -> dict[str, list[list]]:
    """把 RIME 碼表與 liu57a 合併成 {字: [[CODE, flag], ...]}。"""
    merged: dict[str, dict[str, int]] = {}
    order: list[str] = []

    def ensure(ch: str):
        if ch not in merged:
            merged[ch] = {}
            order.append(ch)

    for ch, raw_codes in rime.items():
        ensure(ch)
        for raw in raw_codes:
            code, short = normalize_code(raw)
            if not code:
                continue
            flag = TAG_SHORT if short else TAG_STANDARD
            prev = merged[ch].get(code)
            if prev is None:
                merged[ch][code] = flag
            elif short and prev == TAG_STANDARD:
                # 同一碼同時被標為標準與簡碼時，保留標準
                pass

    for ch, codes in liu.items():
        if ch not in merged:
            allowed = add_liu_only == "all" or (add_liu_only == "cjk" and is_cjk(ch))
            if not allowed:
                continue
            ensure(ch)
        for raw in codes:
            code, _short = normalize_code(raw)
            if not code:
                continue
            if code not in merged[ch]:
                merged[ch][code] = TAG_LIU_ONLY

    # 排序：先標準碼（短到長、字母序），再簡碼/替代，最後 liu57a 獨有碼
    def sort_key(item: tuple[str, int]):
        code, flag = item
        rank = {TAG_STANDARD: 0, TAG_SHORT: 1, TAG_LIU_ONLY: 2}[flag]
        return (rank, len(code), code)

    out: dict[str, list[list]] = {}
    for ch in order:
        items = sorted(merged[ch].items(), key=sort_key)
        out[ch] = [[code, flag] for code, flag in items]
    return out


# ---------------------------------------------------------------------------
# Unihan 讀音
# ---------------------------------------------------------------------------

READING_FIELDS = ("kMandarin", "kHanyuPinyin", "kXHC1983", "kTGHZ2013")


def load_unihan_readings(path: Path) -> dict[str, dict[str, str]]:
    data: dict[str, dict[str, str]] = {}
    with path.open(encoding="utf-8") as f:
        for line in f:
            if not line.startswith("U+"):
                continue
            parts = line.rstrip("\n").split("\t")
            if len(parts) != 3:
                continue
            cp, field, value = parts
            if field not in READING_FIELDS:
                continue
            data.setdefault(cp, {})[field] = value
    return data


def _split_plain(value: str) -> list[str]:
    """kMandarin：以空白分隔的多個讀音。"""
    return [x for x in value.split() if x]


def _split_numeric(value: str) -> list[str]:
    """kHanyuPinyin / kXHC1983 / kTGHZ2013：
    格式為 'loc:reading,reading loc:reading'。
    """
    out: list[str] = []
    for token in value.split():
        if ":" in token:
            _loc, readings = token.split(":", 1)
            out.extend(r for r in readings.split(",") if r)
        else:
            out.extend(r for r in token.split(",") if r)
    return out


def _clean_pinyin(reading: str) -> str:
    reading = reading.strip().strip(",;")
    # 去掉可能的括號註記，例如 (又音)
    if "(" in reading:
        reading = reading.split("(", 1)[0]
    return unicodedata.normalize("NFC", reading)


def select_readings(entry: dict[str, str]) -> list[str]:
    """依規則挑選讀音字串（未轉換）。"""
    primary = [_clean_pinyin(r) for r in _split_plain(entry.get("kMandarin", ""))]
    primary = [r for r in primary if r]

    modern: list[str] = []
    for field in ("kXHC1983", "kTGHZ2013"):
        if field in entry:
            modern.extend(_clean_pinyin(r) for r in _split_numeric(entry[field]))
    modern = [r for r in modern if r]

    extras = modern
    if not extras:
        extras = [_clean_pinyin(r) for r in _split_numeric(entry.get("kHanyuPinyin", ""))]
        extras = [r for r in extras if r]

    ordered: list[str] = []
    seen: set[str] = set()
    for r in primary + extras:
        if r not in seen:
            seen.add(r)
            ordered.append(r)
    return ordered[:8]


def convert_readings(entries: dict[str, dict[str, str]], charset: set[str]):
    readings: dict[str, list[list[str]]] = {}
    skipped: collections.Counter[str] = collections.Counter()
    for ch in charset:
        entry = entries.get(f"U+{ord(ch):04X}")
        if not entry:
            continue
        converted: list[list[str]] = []
        seen: set[str] = set()
        for raw in select_readings(entry):
            r = pinyin_conv.convert(raw)
            if r is None:
                skipped[raw] += 1
                continue
            if r.pinyin in seen:
                continue
            seen.add(r.pinyin)
            converted.append([r.pinyin, r.zhuyin, r.tongyong])
        override = PRIMARY_READING_OVERRIDES.get(ch)
        if override:
            converted.sort(key=lambda item: item[0] != override)
        if converted:
            readings[ch] = converted
    return readings, skipped


# ---------------------------------------------------------------------------
# 主程式
# ---------------------------------------------------------------------------

def write_json(path: Path, data) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def _note_for(
    ch: str,
    *,
    tc_set: set[str],
    sc_set: set[str],
    ext_set: set[str],
    t2s: dict[str, str],
    s2t: dict[str, str],
    h2k: dict[str, str],
    k2h: dict[str, str],
) -> list | None:
    """計算大字框下方的字元標註（與原 Dart DataRepository._noteFor 完全一致）。"""
    hiragana = h2k.get(ch)
    if hiragana is not None:
        return ["平", hiragana, "片假名", 1]
    katakana = k2h.get(ch)
    if katakana is not None:
        return ["片假名", katakana, "平", 1]
    if len(ch) == 1 and 0x30A1 <= ord(ch) <= 0x30F6:
        return ["片假名", None, None, 1]
    if ch in ext_set:
        return ["擴充字"]

    simplified = t2s.get(ch)
    if simplified is not None and ch in tc_set:
        return ["簡", simplified]
    traditional = s2t.get(ch)
    if traditional is not None and ch in sc_set:
        return ["繁", traditional]
    if simplified is not None:
        return ["簡", simplified]
    if traditional is not None:
        return ["繁", traditional]
    return None


def merge_unified_dataset(
    modes: dict[str, dict[str, list[list]]],
    relations: dict,
) -> dict:
    """依序合併 tc → sc → jp → ext 為單一精簡 dataset 物件（供 build_data 與 convert_from_legacy 共用）。"""
    tc = modes["tc"]
    sc = modes["sc"]
    jp = modes["jp"]
    ext = modes["ext"]
    tc_set = set(tc)
    sc_set = set(sc)
    ext_set = set(ext)

    kana = relations.get("kana") or {}
    h2k = kana.get("hiraganaToKatakana") or {}
    k2h = kana.get("katakanaToHiragana") or {}
    t2s = relations.get("t2s") or {}
    s2t = relations.get("s2t") or {}

    order: list[str] = []
    merged: dict[str, dict[str, int]] = {}
    for table in (tc, sc, jp, ext):
        for ch, entries in table.items():
            code_map = merged.get(ch)
            if code_map is None:
                code_map = {}
                merged[ch] = code_map
                order.append(ch)
            for code, flag in entries:
                if code not in code_map:
                    code_map[code] = flag

    rank = {TAG_STANDARD: 0, TAG_SHORT: 1, TAG_LIU_ONLY: 2}
    codes: list[list[list]] = []
    notes: dict[str, list] = {}
    for ch in order:
        items = sorted(
            merged[ch].items(),
            key=lambda item: (rank.get(item[1], 0), len(item[0]), item[0]),
        )
        codes.append([[code, flag] for code, flag in items])
        note = _note_for(
            ch,
            tc_set=tc_set,
            sc_set=sc_set,
            ext_set=ext_set,
            t2s=t2s,
            s2t=s2t,
            h2k=h2k,
            k2h=k2h,
        )
        if note is not None:
            notes[ch] = note

    common_pairs: list[tuple[int, str]] = []
    for ch in order:
        try:
            encoded = ch.encode("cp950")
        except UnicodeEncodeError:
            continue
        if len(encoded) == 2:
            val = (encoded[0] << 8) | encoded[1]
            if 0xA440 <= val <= 0xC67E:
                common_pairs.append((val, ch))
    common_pairs.sort()
    common = "".join(ch for _val, ch in common_pairs)

    return {"chars": order, "codes": codes, "notes": notes, "common": common}


def build() -> dict:
    print("loading raw sources ...")
    rime_trad = load_rime_dict(RAW / "liur_Trad.dict.yaml")
    rime_simp = load_rime_dict(RAW / "liur_TradToSimp.dict.yaml")
    rime_jp = load_rime_dict(RAW / "liur_Japan.dict.yaml")
    rime_ext = load_rime_dict(RAW / "liur_TradExt.dict.yaml")
    liu = load_liu57a(RAW / "boshiamy261012.cin")
    t2s = load_opencc_map(RAW / "TSCharacters.txt")
    s2t = load_opencc_map(RAW / "STCharacters.txt")
    unihan = load_unihan_readings(RAW / "Unihan_Readings.txt")

    print("merging code tables ...")
    modes: dict[str, dict[str, list[list]]] = {}
    modes["tc"] = merge_mode(rime_trad, liu, add_liu_only="cjk")
    modes["sc"] = merge_mode(rime_simp, liu, add_liu_only="none")
    modes["jp"] = merge_mode(rime_jp, liu, add_liu_only="none")
    modes["ext"] = merge_mode(rime_ext, liu, add_liu_only="none")
    modes["ct"] = dict(modes["tc"])

    charset: set[str] = set()
    for name in ("tc", "sc", "ct", "jp", "ext"):
        charset.update(modes[name])

    print("converting readings ...")
    readings, skipped = convert_readings(unihan, charset)

    # 統計各模式（供 meta.json「關於」頁使用）
    stats: dict[str, dict] = {}
    for name in ("tc", "sc", "ct", "jp", "ext"):
        data = modes[name]
        codes = list(data.values())
        flat = [flag for entries in codes for _code, flag in entries]
        stats[name] = {
            "chars": len(data),
            "codes": len(flat),
            "standard": flat.count(TAG_STANDARD),
            "short": flat.count(TAG_SHORT),
            "liuOnly": flat.count(TAG_LIU_ONLY),
            "bytes": 0,
        }
        print(f"  {name}: {stats[name]}")

    jp_chars = set(modes["jp"])
    hiragana_to_katakana = {
        ch: chr(ord(ch) + 0x60)
        for ch in sorted(jp_chars)
        if 0x3041 <= ord(ch) <= 0x3096 and chr(ord(ch) + 0x60) in jp_chars
    }
    katakana_to_hiragana = {
        ch: chr(ord(ch) - 0x60)
        for ch in sorted(jp_chars)
        if 0x30A1 <= ord(ch) <= 0x30F6 and chr(ord(ch) - 0x60) in jp_chars
    }
    relations = {
        "t2s": dict(sorted(t2s.items())),
        "s2t": dict(sorted(s2t.items())),
        "kana": {
            "hiraganaToKatakana": hiragana_to_katakana,
            "katakanaToHiragana": katakana_to_hiragana,
        },
    }

    OUT.mkdir(parents=True, exist_ok=True)
    dataset = merge_unified_dataset(modes, relations)
    ds_size = write_json(OUT / "dataset.json", dataset)
    size = write_json(OUT / "readings.json", readings)
    polyphones = sum(1 for v in readings.values() if len(v) > 1)

    meta = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": SOURCES,
        "modes": stats,
        "readings": {
            "chars": len(readings),
            "polyphones": polyphones,
            "bytes": size,
        },
        "relations": {
            "t2s": len(t2s),
            "s2t": len(s2t),
            "hiragana": len(hiragana_to_katakana),
            "katakana": len(katakana_to_hiragana),
            "bytes": 0,
        },
        "datasetBytes": ds_size,
        "totalBytes": ds_size + size,
    }
    write_json(OUT / "meta.json", meta)
    print(f"dataset: {len(dataset['chars'])} chars, {ds_size} bytes")
    print(f"readings: {len(readings)} chars ({polyphones} polyphonic), {size} bytes; skipped raw readings: {sum(skipped.values())}")
    return {"modes": modes, "readings": readings, "meta": meta}


def spot_checks(modes, readings) -> None:
    tc = modes["tc"]

    def codes(ch: str) -> list[str]:
        return [code for code, _flag in tc[ch]]

    for code in ("OEK", "OGL", "OGLV", "OVFF"):
        assert code in codes("嘸"), ("嘸", code, codes("嘸"))
    for code in ("CFA", "COFU", "COX"):
        assert code in codes("蝦"), ("蝦", code, codes("蝦"))
    assert codes("建")[0] == "EWN", codes("建")
    assert "MN" in codes("米"), codes("米")

    assert ["wǔ", "ㄨˇ", "wǔ"] in readings["嘸"], readings["嘸"]
    assert readings["嘸"][0][0] == "wǔ", readings["嘸"]
    assert ["xué", "ㄒㄩㄝˊ", "syué"] in readings["學"], readings["學"]
    assert ["shuǐ", "ㄕㄨㄟˇ", "shuěi"] in readings["水"], readings["水"]
    assert ["liù", "ㄌㄧㄡˋ", "liòu"] in readings["六"], readings["六"]
    chang = [r[0] for r in readings["長"]]
    assert "zhǎng" in chang and "cháng" in chang, readings["長"]
    assert ["zhī", "ㄓ", "jhih"] in readings["知"], readings["知"]
    # 反查：多個字共用同一碼
    rev = collections.defaultdict(list)
    for ch, entries in tc.items():
        for code, _flag in entries:
            rev[code].append(ch)
    assert "嘸" in rev["OVFF"], rev["OVFF"]
    assert "蝦" in rev["CFA"] and "米" in rev["MN"]
    assert len(rev["OGL"]) >= 2, rev["OGL"]
    print(f"spot checks passed (OGL -> {''.join(rev['OGL'])}; 嘸 -> {codes('嘸')})")


def main() -> int:
    missing = [
        name
        for name in ("Unihan_Readings.txt", "TSCharacters.txt", "STCharacters.txt")
        if not (RAW / name).exists()
    ]
    if missing:
        print(
            "raw data missing (" + ", ".join(missing) + "); run: bash tools/fetch_sources.sh",
            file=sys.stderr,
        )
        return 1
    built = build()
    spot_checks(built["modes"], built["readings"])
    print("done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
