#!/usr/bin/env python3
"""漢語拼音（含調號）→ 注音／通用拼音轉換。

只依賴標準函式庫，供 tools/build_data.py 與測試使用。

- parse_pinyin("zhǎng") -> ("zhang", 3)
- pinyin_to_zhuyin("zhǎng") -> "ㄓㄤˇ"
- pinyin_to_tongyong("zhǎng") -> "jhǎng"
- convert("zhǎng") -> Reading(pinyin="zhǎng", zhuyin="ㄓㄤˇ", tongyong="jhǎng")
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass

# ---------------------------------------------------------------------------
# 音節解析
# ---------------------------------------------------------------------------

_TONE_MARKS = {
    "\u0304": 1,  # combining macron
    "\u0301": 2,  # combining acute
    "\u030c": 3,  # combining caron
    "\u0300": 4,  # combining grave
}
_COMBINING_DIAERESIS = "\u0308"
_COMBINING_CIRCUMFLEX = "\u0302"

_ACCENT_MAP = {}
for _vowel, _marks in {
    "a": "āáǎà",
    "e": "ēéěè",
    "i": "īíǐì",
    "o": "ōóǒò",
    "u": "ūúǔù",
    "ü": "ǖǘǚǜ",
}.items():
    for _tone, _ch in enumerate(_marks, start=1):
        _ACCENT_MAP[_ch] = (_vowel, _tone)

# 少見的成音節輔音（呣、嗯…）
_SYLLABIC_CONSONANTS = {"m", "n", "ng", "hm", "hng"}


class PinyinError(ValueError):
    pass


def parse_pinyin(reading: str) -> tuple[str, int]:
    """把含調號的拼音拆成 (不帶調號的音節, 調號 1-5)。

    1 = 陰平、2 = 陽平、3 = 上聲、4 = 去聲、5 = 輕聲。
    不帶調號視為輕聲。
    """
    text = unicodedata.normalize("NFC", reading.strip())
    if not text:
        raise PinyinError("empty reading")

    # 先處理常見的預組字元
    chars: list[str] = []
    tone: int | None = None
    i = 0
    while i < len(text):
        ch = text[i]
        if ch in _ACCENT_MAP:
            vowel, t = _ACCENT_MAP[ch]
            chars.append(vowel)
            tone = t
            i += 1
            continue
        if ch == "ê":
            # ê 的各種聲調（ế ề 等）以 NFD 處理
            chars.append("ê")
            i += 1
            continue
        if ord(ch) < 128 and ch.isalpha():
            chars.append(ch.lower())
            i += 1
            continue
        # 其他字元：拆成 NFD 再逐個處理
        decomposed = unicodedata.normalize("NFD", ch)
        consumed = False
        for part in decomposed:
            if part in _TONE_MARKS:
                tone = _TONE_MARKS[part]
            elif part == _COMBINING_DIAERESIS:
                # 把前一個 u 換成 ü
                if chars and chars[-1] == "u":
                    chars[-1] = "ü"
                else:
                    chars.append(part)
            elif part == _COMBINING_CIRCUMFLEX:
                if chars and chars[-1] == "e":
                    chars[-1] = "ê"
                else:
                    chars.append(part)
            elif part in ("\u0304", "\u0301", "\u030c", "\u0300"):
                tone = _TONE_MARKS[part]
            elif unicodedata.combining(part):
                # 其他組合字元忽略
                continue
            else:
                chars.append(part.lower())
        i += 1
    base = "".join(chars)
    # 常見別寫：v / u: 代表 ü
    base = base.replace("u:", "ü").replace("v", "ü")
    if not base:
        raise PinyinError(f"cannot parse reading: {reading!r}")
    return base, tone if tone is not None else 5


# ---------------------------------------------------------------------------
# 拼音音節 → 注音
# ---------------------------------------------------------------------------

_INITIALS_PINYIN = (
    "zh", "ch", "sh",
    "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "h",
    "j", "q", "x", "r", "z", "c", "s",
)

# 無聲母（零聲母）音節
_ZERO_INITIAL = {
    "a": "ㄚ", "o": "ㄛ", "e": "ㄜ", "ê": "ㄝ",
    "ai": "ㄞ", "ei": "ㄟ", "ao": "ㄠ", "ou": "ㄡ",
    "an": "ㄢ", "en": "ㄣ", "ang": "ㄤ", "eng": "ㄥ", "er": "ㄦ",
    "yi": "ㄧ", "ya": "ㄧㄚ", "yo": "ㄧㄛ", "ye": "ㄧㄝ", "yai": "ㄧㄞ",
    "yao": "ㄧㄠ", "you": "ㄧㄡ", "yan": "ㄧㄢ", "yin": "ㄧㄣ",
    "yang": "ㄧㄤ", "ying": "ㄧㄥ", "yong": "ㄩㄥ",
    "yu": "ㄩ", "yue": "ㄩㄝ", "yuan": "ㄩㄢ", "yun": "ㄩㄣ",
    "wu": "ㄨ", "wa": "ㄨㄚ", "wo": "ㄨㄛ", "wai": "ㄨㄞ", "wei": "ㄨㄟ",
    "wan": "ㄨㄢ", "wen": "ㄨㄣ", "wang": "ㄨㄤ", "weng": "ㄨㄥ", "wong": "ㄨㄥ",
    "m": "ㄇ", "n": "ㄋ",
}

# 韻母（接在聲母後）
_FINALS = {
    "a": "ㄚ", "o": "ㄛ", "e": "ㄜ", "ê": "ㄝ",
    "ai": "ㄞ", "ei": "ㄟ", "ao": "ㄠ", "ou": "ㄡ",
    "an": "ㄢ", "en": "ㄣ", "ang": "ㄤ", "eng": "ㄥ", "er": "ㄦ",
    "i": "ㄧ", "ia": "ㄧㄚ", "io": "ㄧㄛ", "ie": "ㄧㄝ", "iai": "ㄧㄞ",
    "iao": "ㄧㄠ", "iu": "ㄧㄡ", "ian": "ㄧㄢ", "in": "ㄧㄣ",
    "iang": "ㄧㄤ", "ing": "ㄧㄥ", "iong": "ㄩㄥ",
    "u": "ㄨ", "ua": "ㄨㄚ", "uo": "ㄨㄛ", "uai": "ㄨㄞ", "ui": "ㄨㄟ",
    "uan": "ㄨㄢ", "un": "ㄨㄣ", "uang": "ㄨㄤ", "ong": "ㄨㄥ", "ueng": "ㄨㄥ",
    "ü": "ㄩ", "üe": "ㄩㄝ", "üan": "ㄩㄢ", "ün": "ㄩㄣ",
}

_INITIAL_ZHUYIN = {
    "b": "ㄅ", "p": "ㄆ", "m": "ㄇ", "f": "ㄈ",
    "d": "ㄉ", "t": "ㄊ", "n": "ㄋ", "l": "ㄌ",
    "g": "ㄍ", "k": "ㄎ", "h": "ㄏ",
    "j": "ㄐ", "q": "ㄑ", "x": "ㄒ",
    "zh": "ㄓ", "ch": "ㄔ", "sh": "ㄕ", "r": "ㄖ",
    "z": "ㄗ", "c": "ㄘ", "s": "ㄙ",
}

# 整體認讀音節（ㄓㄔㄕㄖㄗㄘㄙ 不接韻母）
_APICAL = {"zhi", "chi", "shi", "ri", "zi", "ci", "si"}

_ZHUYIN_TONES = {1: "", 2: "ˊ", 3: "ˇ", 4: "ˋ", 5: "˙"}


def _zhuyin_base(base: str) -> str | None:
    if base in _SYLLABIC_CONSONANTS:
        return _ZERO_INITIAL.get(base)
    if base in _ZERO_INITIAL:
        return _ZERO_INITIAL[base]
    if base in _APICAL:
        for ini in _INITIALS_PINYIN:
            if base.startswith(ini) and base[len(ini):] == "i":
                return _INITIAL_ZHUYIN[ini]
    for ini in _INITIALS_PINYIN:
        if not base.startswith(ini):
            continue
        rest = base[len(ini):]
        if not rest:
            continue
        if ini in ("j", "q", "x"):
            # ju/jue/juan/jun 的 u 其實是 ü；jiong 的 iong 是 ㄩㄥ
            if rest in ("u", "ue", "uan", "un"):
                rest = "ü" + rest[1:]
            elif rest == "iong":
                rest = "iong"
        if rest in _FINALS:
            return _INITIAL_ZHUYIN[ini] + _FINALS[rest]
    return None


def to_zhuyin(base: str, tone: int) -> str | None:
    zy = _zhuyin_base(base)
    if zy is None:
        return None
    mark = _ZHUYIN_TONES.get(tone, "")
    if tone == 5:
        return mark + zy
    return zy + mark


# ---------------------------------------------------------------------------
# 注音 → 通用拼音
# ---------------------------------------------------------------------------

_ZY_INITIALS = "ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ"
_ZY_INITIAL_TY = {
    "ㄅ": "b", "ㄆ": "p", "ㄇ": "m", "ㄈ": "f",
    "ㄉ": "d", "ㄊ": "t", "ㄋ": "n", "ㄌ": "l",
    "ㄍ": "g", "ㄎ": "k", "ㄏ": "h",
    "ㄐ": "j", "ㄑ": "c", "ㄒ": "s",
    "ㄓ": "jh", "ㄔ": "ch", "ㄕ": "sh", "ㄖ": "r",
    "ㄗ": "z", "ㄘ": "c", "ㄙ": "s",
}

# 韻母在「有聲母」時的通用拼音寫法
_FINAL_TY = {
    "ㄚ": "a", "ㄛ": "o", "ㄜ": "e", "ㄝ": "e",
    "ㄞ": "ai", "ㄟ": "ei", "ㄠ": "ao", "ㄡ": "ou",
    "ㄢ": "an", "ㄣ": "en", "ㄤ": "ang", "ㄥ": "eng", "ㄦ": "er",
    "ㄧ": "i", "ㄧㄚ": "ia", "ㄧㄛ": "io", "ㄧㄝ": "ie", "ㄧㄞ": "iai",
    "ㄧㄠ": "iao", "ㄧㄡ": "iou", "ㄧㄢ": "ian", "ㄧㄣ": "in",
    "ㄧㄤ": "iang", "ㄧㄥ": "ing",
    "ㄨ": "u", "ㄨㄚ": "ua", "ㄨㄛ": "uo", "ㄨㄞ": "uai", "ㄨㄟ": "uei",
    "ㄨㄢ": "uan", "ㄨㄣ": "un", "ㄨㄤ": "uang", "ㄨㄥ": "ong",
    "ㄩ": "yu", "ㄩㄝ": "yue", "ㄩㄢ": "yuan", "ㄩㄣ": "yun", "ㄩㄥ": "yong",
}

# 無聲母（零聲母）音節的通用拼音寫法
_ZERO_TY = {
    "ㄚ": "a", "ㄛ": "o", "ㄜ": "e", "ㄝ": "e",
    "ㄞ": "ai", "ㄟ": "ei", "ㄠ": "ao", "ㄡ": "ou",
    "ㄢ": "an", "ㄣ": "en", "ㄤ": "ang", "ㄥ": "eng", "ㄦ": "er",
    "ㄧ": "yi", "ㄧㄚ": "ya", "ㄧㄛ": "yo", "ㄧㄝ": "ye", "ㄧㄞ": "yai",
    "ㄧㄠ": "yao", "ㄧㄡ": "you", "ㄧㄢ": "yan", "ㄧㄣ": "yin",
    "ㄧㄤ": "yang", "ㄧㄥ": "ying",
    "ㄨ": "wu", "ㄨㄚ": "wa", "ㄨㄛ": "wo", "ㄨㄞ": "wai", "ㄨㄟ": "wei",
    "ㄨㄢ": "wan", "ㄨㄣ": "wun", "ㄨㄤ": "wang", "ㄨㄥ": "wong",
    "ㄩ": "yu", "ㄩㄝ": "yue", "ㄩㄢ": "yuan", "ㄩㄣ": "yun", "ㄩㄥ": "yong",
    # 空韻（整體認讀音節）
    "ㄓ": "jhih", "ㄔ": "chih", "ㄕ": "shih", "ㄖ": "rih",
    "ㄗ": "zih", "ㄘ": "cih", "ㄙ": "sih",
    "ㄇ": "m", "ㄋ": "n",
}

_TY_ACCENTS = {
    "a": "āáǎà", "e": "ēéěè", "i": "īíǐì",
    "o": "ōóǒò", "u": "ūúǔù", "ü": "ǖǘǚǜ",
}


def _apply_tone_marks(base: str, tone: int) -> str:
    if tone in (1, 5):
        return base
    # 聲調符號優先放在 a、o、e，其次倒數第一個 i/u/ü
    pos = -1
    for preferred in ("a", "o", "e"):
        idx = base.find(preferred)
        if idx != -1:
            pos = idx
            break
    if pos == -1:
        for idx in range(len(base) - 1, -1, -1):
            if base[idx] in ("i", "u", "ü"):
                pos = idx
                break
    if pos == -1:
        return base
    ch = base[pos]
    marked = _TY_ACCENTS[ch][tone - 1]
    return base[:pos] + marked + base[pos + 1:]


def zhuyin_to_tongyong(zhuyin: str) -> str | None:
    if not zhuyin:
        return None
    tone = 1
    s = zhuyin
    if s[0] == "˙":
        tone = 5
        s = s[1:]
    elif s[-1] in "ˊˇˋ":
        tone = {"ˊ": 2, "ˇ": 3, "ˋ": 4}[s[-1]]
        s = s[:-1]
    elif s[-1] == "ˉ":
        s = s[:-1]

    if s in _ZERO_TY:
        base = _ZERO_TY[s]
    elif s[0] in _ZY_INITIALS:
        initial = s[0]
        final = s[1:]
        if not final:
            # ㄓㄔㄕㄖㄗㄘㄙ 單獨成音節（空韻）
            base = _ZERO_TY.get(initial)
            if base is None:
                return None
        else:
            final_ty = _FINAL_TY.get(final)
            if final_ty is None:
                return None
            base = _ZY_INITIAL_TY[initial] + final_ty
    else:
        return None
    return _apply_tone_marks(base, tone)


# ---------------------------------------------------------------------------
# 對外介面
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Reading:
    pinyin: str
    zhuyin: str
    tongyong: str


def convert(pinyin: str) -> Reading | None:
    """轉換一個拼音讀音；無法轉換（極少見的成音節輔音）時回傳 None。"""
    expanded = _expand_syllabic(pinyin)
    if expanded is None:
        return None
    base, tone = parse_pinyin(expanded)
    zy = to_zhuyin(base, tone)
    if zy is None:
        return None
    ty = zhuyin_to_tongyong(zy)
    if ty is None:
        return None
    return Reading(pinyin=unicodedata.normalize("NFC", pinyin.strip()), zhuyin=zy, tongyong=ty)


def _expand_syllabic(reading: str) -> str | None:
    """把 Unihan 少見的寫法（ḿ、m̀、ńg、hng…）正規化或標記為不支援。"""
    text = unicodedata.normalize("NFC", reading.strip())
    base, tone = parse_pinyin(text)
    if base in ("hm", "hng", "ng"):
        # 嗯、哼等嘆詞：Unihan 以成音節鼻音標記，注音無標準對應，略過
        return None
    if base == "m":
        marks = {1: "m̄", 2: "ḿ", 3: "m̌", 4: "m̀", 5: "m"}
        return marks[tone]
    if base == "n":
        marks = {1: "n̄", 2: "ń", 3: "ň", 4: "ǹ", 5: "n"}
        return marks[tone]
    return text


if __name__ == "__main__":
    import sys

    for arg in sys.argv[1:]:
        print(arg, "->", convert(arg))
