export const ZHUYIN_INITIALS = "ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ";
export const ZHUYIN_MEDIALS = "ㄧㄨㄩ";
export const ZHUYIN_FINALS = "ㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ";
export const ZHUYIN_TONES = "ˊˇˋ˙ˉ";

const ALL_ZHUYIN_SYMBOLS = ZHUYIN_INITIALS + ZHUYIN_MEDIALS + ZHUYIN_FINALS;
const ALL_ZHUYIN_WITH_TONES = ALL_ZHUYIN_SYMBOLS + ZHUYIN_TONES;

export const SEQUENTIAL_GROUPS = {
  initials: [
    ["ㄅ", "ㄆ", "ㄇ", "ㄈ", "ㄉ", "ㄊ", "ㄋ", "ㄌ", "ㄍ", "ㄎ", "ㄏ"],
    ["ㄐ", "ㄑ", "ㄒ", "ㄓ", "ㄔ", "ㄕ", "ㄖ", "ㄗ", "ㄘ", "ㄙ"],
  ],
  medials: ["ㄧ", "ㄨ", "ㄩ"],
  finals: [
    ["ㄚ", "ㄛ", "ㄜ", "ㄝ", "ㄞ", "ㄟ", "ㄠ"],
    ["ㄡ", "ㄢ", "ㄣ", "ㄤ", "ㄥ", "ㄦ"],
  ],
} as const;

export const DAQIAN_ROWS = [
  ["ㄅ", "ㄉ", "ˇ", "ˋ", "ㄓ", "ˊ", "˙", "ㄚ", "ㄞ", "ㄢ", "ㄦ"],
  ["ㄆ", "ㄊ", "ㄍ", "ㄐ", "ㄔ", "ㄗ", "ㄧ", "ㄛ", "ㄟ", "ㄣ"],
  ["ㄇ", "ㄋ", "ㄎ", "ㄑ", "ㄕ", "ㄘ", "ㄨ", "ㄜ", "ㄠ", "ㄤ"],
  ["ㄈ", "ㄌ", "ㄏ", "ㄒ", "ㄖ", "ㄙ", "ㄩ", "ㄝ", "ㄡ", "ㄥ"],
] as const;

export interface ZhuyinParts {
  initial: string;
  medial: string;
  final: string;
  tone: string;
}

export function isZhuyinTone(ch: string): boolean {
  return ch.length === 1 && ZHUYIN_TONES.includes(ch);
}

export function isZhuyinMedial(ch: string): boolean {
  return ch.length === 1 && ZHUYIN_MEDIALS.includes(ch);
}

/** 判斷輸入是否僅由注音符號與聲調構成（至少包含 1 個非聲調注音符號）。 */
export function isZhuyinQuery(input: string): boolean {
  const text = input.trim();
  if (!text) return false;
  let hasSymbol = false;
  for (const ch of text) {
    if (!ch.trim()) continue;
    if (ALL_ZHUYIN_SYMBOLS.includes(ch)) {
      hasSymbol = true;
      continue;
    }
    if (ZHUYIN_TONES.includes(ch)) continue;
    return false;
  }
  return hasSymbol;
}

/** 拆解單一注音音節為聲母／介音／韻母／聲調四槽位（支援輕聲在前或後）。 */
export function parseZhuyinSyllable(raw: string): ZhuyinParts {
  let initial = "";
  let medial = "";
  let final = "";
  let tone = "";
  for (const ch of raw.trim()) {
    if (ZHUYIN_INITIALS.includes(ch)) initial = ch;
    else if (ZHUYIN_MEDIALS.includes(ch)) medial = ch;
    else if (ZHUYIN_FINALS.includes(ch)) final = ch;
    else if (ZHUYIN_TONES.includes(ch)) tone = ch;
  }
  return { initial, medial, final, tone };
}

/** 正規化為與 readings.json 一致的格式（輕聲在前，顯式一聲 `ˉ` 以旗標回傳）。 */
export function formatZhuyinCanonical(parts: ZhuyinParts): {
  canonical: string;
  base: string;
  explicitTone: boolean;
  display: string;
} {
  const base = parts.initial + parts.medial + parts.final;
  if (!base) {
    return { canonical: "", base: "", explicitTone: false, display: parts.tone };
  }
  if (parts.tone === "˙") {
    return { canonical: `˙${base}`, base, explicitTone: true, display: `˙${base}` };
  }
  if (parts.tone === "ˉ") {
    return { canonical: base, base, explicitTone: true, display: `${base}ˉ` };
  }
  if (parts.tone) {
    return {
      canonical: `${base}${parts.tone}`,
      base,
      explicitTone: true,
      display: `${base}${parts.tone}`,
    };
  }
  return { canonical: base, base, explicitTone: false, display: base };
}

export function normalizeZhuyin(raw: string): string {
  return formatZhuyinCanonical(parseZhuyinSyllable(raw)).canonical;
}

/** 智慧槽位組字：同槽位重複點選直接替換，聲調再點同一顆可取消。 */
export function composeZhuyin(current: string, key: string): string {
  if (!ALL_ZHUYIN_WITH_TONES.includes(key)) return current;
  const parts = parseZhuyinSyllable(current);
  if (ZHUYIN_INITIALS.includes(key)) {
    parts.initial = key;
  } else if (ZHUYIN_MEDIALS.includes(key)) {
    parts.medial = key;
  } else if (ZHUYIN_FINALS.includes(key)) {
    parts.final = key;
  } else if (ZHUYIN_TONES.includes(key)) {
    parts.tone = parts.tone === key ? "" : key;
  }
  return formatZhuyinCanonical(parts).display;
}

export function backspaceZhuyin(current: string): string {
  const parts = parseZhuyinSyllable(current);
  if (parts.tone) parts.tone = "";
  else if (parts.final) parts.final = "";
  else if (parts.medial) parts.medial = "";
  else if (parts.initial) parts.initial = "";
  return formatZhuyinCanonical(parts).display;
}

/** 取得音節聲調排序權重：一聲 → 二聲 → 三聲 → 四聲 → 輕聲。 */
export function zhuyinToneRank(canonical: string): number {
  if (canonical.startsWith("˙")) return 4;
  if (canonical.endsWith("ˊ")) return 1;
  if (canonical.endsWith("ˇ")) return 2;
  if (canonical.endsWith("ˋ")) return 3;
  return 0;
}

export function stripZhuyinTone(canonical: string): string {
  return canonical.replace(/[ˊˇˋ˙ˉ]/g, "");
}
