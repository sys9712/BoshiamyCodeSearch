import type { UnifiedDataset } from "./dataset";
import {
  type CharacterEntry,
  type CharacterLookup,
  CodeFlag,
  type CodeEntry,
  type CodeMatch,
  type CodeSearchResult,
  type HomophoneSearchResult,
  type PinyinSearchResult,
  type QueryKind,
  type Reading,
  type ShortCodeEntry,
  type ZhuyinSearchResult,
} from "./types";
import {
  formatZhuyinCanonical,
  isZhuyinQuery,
  parseZhuyinSyllable,
  stripZhuyinTone,
  zhuyinToneRank,
} from "./zhuyin";

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function toGraphemes(input: string): string[] {
  if (segmenter) {
    return Array.from(segmenter.segment(input), (item) => item.segment);
  }
  return Array.from(input);
}

/** 將輸入文字切成使用者感知字元（grapheme cluster），略過空白。 */
export function splitCharacters(input: string): string[] {
  return toGraphemes(input).filter((ch) => ch.trim().length > 0);
}

/** 正規化剪貼簿文字；空白或無文字回傳 null，超過上限則依 grapheme 截斷。 */
export function normalizeClipboardText(
  raw: string | null | undefined,
  limit = 200,
): { text: string; truncated: boolean } | null {
  if (raw == null) return null;
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return null;
  const graphemes = toGraphemes(collapsed);
  if (graphemes.length > limit) {
    return { text: graphemes.slice(0, limit).join(""), truncated: true };
  }
  return { text: collapsed, truncated: false };
}

/** 挑出最簡輸入碼：長度最短優先，同長度以標準碼 → 簡碼 → 補充碼優先。 */
export function getFastestCode(codes: readonly CodeEntry[]): string | null {
  if (codes.length === 0) return null;
  const rank = (flag: CodeFlag) =>
    flag === CodeFlag.Standard ? 0 : flag === CodeFlag.Short ? 1 : 2;
  let best = codes[0];
  for (let i = 1; i < codes.length; i++) {
    const cur = codes[i];
    if (
      cur.code.length < best.code.length ||
      (cur.code.length === best.code.length && rank(cur.flag) < rank(best.flag))
    ) {
      best = cur;
    }
  }
  return best.code;
}

const TONE_MAP: Record<string, [plain: string, tone: number]> = {
  ā: ["a", 1], á: ["a", 2], ǎ: ["a", 3], à: ["a", 4],
  ē: ["e", 1], é: ["e", 2], ě: ["e", 3], è: ["e", 4],
  ī: ["i", 1], í: ["i", 2], ǐ: ["i", 3], ì: ["i", 4],
  ō: ["o", 1], ó: ["o", 2], ǒ: ["o", 3], ò: ["o", 4],
  ū: ["u", 1], ú: ["u", 2], ǔ: ["u", 3], ù: ["u", 4],
  "\u01d6": ["v", 1], ǘ: ["v", 2], ǚ: ["v", 3], ǜ: ["v", 4], ü: ["v", 0],
  ḿ: ["m", 2], ń: ["n", 2], ň: ["n", 3], ǹ: ["n", 4],
};

function pinyinToKey(raw: string): { base: string; tone: number } {
  let base = "";
  let tone = 5;
  for (const ch of raw.toLowerCase()) {
    const mapped = TONE_MAP[ch];
    if (mapped) {
      base += mapped[0];
      if (mapped[1] > 0) tone = mapped[1];
    } else {
      base += ch;
    }
  }
  return { base, tone };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

function stripLeadingQuote(text: string): string {
  return text.replace(/^['’＇]+/, "");
}

interface RankedCandidate {
  datasetIndex: number;
  toneRank: number;
  isPrimary: number;
  commonTier: number;
  fastBucket: number;
  orderKey: number;
}

export class SearchService {
  static readonly CODE_CHARS =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz,.'[];";
  static readonly CODE_WILDCARD_CHARS = `${SearchService.CODE_CHARS}*?`;

  readonly dataset: UnifiedDataset;
  readonly readings: Map<string, Reading[]>;

  private zhuyinExact?: Map<string, number[]>;
  private zhuyinBase?: Map<string, number[]>;
  private pinyinExact?: Map<string, number[]>;
  private pinyinBase?: Map<string, number[]>;

  constructor(dataset: UnifiedDataset, readings: Map<string, Reading[]>) {
    this.dataset = dataset;
    this.readings = readings;
  }

  classify(input: string): QueryKind {
    const text = input.trim();
    if (!text) return "empty";

    // 以 '（或全形 ’／＇）開頭：保留原本 23 個標點字碼（' / '' / ''' / 'V）
    if (/^['’＇]/.test(text) && !/^'+V?$/i.test(text)) {
      const rest = stripLeadingQuote(text).trim();
      if (rest) {
        if (/^[a-züv]+[1-5]?$/i.test(rest)) return "pinyin";
        return "homophone";
      }
    }

    let hasCodeChar = false;
    let allCodeChars = true;
    for (const ch of text) {
      if (SearchService.CODE_WILDCARD_CHARS.includes(ch)) {
        hasCodeChar = true;
        continue;
      }
      if (!ch.trim()) continue;
      allCodeChars = false;
      break;
    }
    if (allCodeChars && hasCodeChar) return "code";
    if (isZhuyinQuery(text)) return "zhuyin";
    return "characters";
  }

  lookupCharacters(input: string): CharacterLookup[] {
    return splitCharacters(input).map((text) => ({
      text,
      entry: this.attachReadings(this.entryForChar(text)),
    }));
  }

  lookupCharacter(char: string): CharacterEntry | null {
    return this.attachReadings(this.entryForChar(char));
  }

  lookupCode(input: string, limit = 50): CodeSearchResult {
    const cleaned = input.replace(/\s+/g, "").toUpperCase();
    if (!cleaned || limit <= 0) {
      return { query: cleaned, matches: [], totalCharacters: 0, hasMore: false };
    }

    if (cleaned.includes("*") || cleaned.includes("?")) {
      return this.lookupCodeWildcard(cleaned, limit);
    }

    const ordered: number[] = [];
    const seen = new Set<number>();
    const add = (idx: number) => {
      if (!seen.has(idx)) {
        seen.add(idx);
        ordered.push(idx);
      }
    };

    for (const idx of this.dataset.candidatesForCode(cleaned)) {
      add(idx);
    }
    for (const code of this.dataset.codesWithPrefix(cleaned)) {
      if (code === cleaned) continue;
      for (const idx of this.dataset.candidatesForCode(code)) {
        add(idx);
      }
    }

    const matches: CodeMatch[] = ordered.slice(0, limit).map((idx) => {
      const base = this.dataset.entryAt(idx);
      const matchedCodes = base.codes.filter(
        (c) => c.code === cleaned || c.code.startsWith(cleaned),
      );
      return {
        entry: { ...base, readings: this.readings.get(base.char) ?? [] },
        matchedCodes,
      };
    });

    return {
      query: cleaned,
      matches,
      totalCharacters: ordered.length,
      hasMore: ordered.length > matches.length,
    };
  }

  private lookupCodeWildcard(pattern: string, limit: number): CodeSearchResult {
    const regexStr =
      "^" +
      Array.from(pattern)
        .map((ch) => (ch === "*" ? ".*" : ch === "?" ? "." : escapeRegExp(ch)))
        .join("") +
      "$";
    const re = new RegExp(regexStr);
    const matchedCodeList = this.dataset.sortedCodes
      .filter((code) => re.test(code))
      .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
    const matchedCodeSet = new Set(matchedCodeList);

    const ordered: number[] = [];
    const seen = new Set<number>();
    for (const code of matchedCodeList) {
      for (const idx of this.dataset.candidatesForCode(code)) {
        if (!seen.has(idx)) {
          seen.add(idx);
          ordered.push(idx);
        }
      }
    }

    const matches: CodeMatch[] = ordered.slice(0, limit).map((idx) => {
      const base = this.dataset.entryAt(idx);
      const matchedCodes = base.codes.filter((c) => matchedCodeSet.has(c.code));
      return {
        entry: { ...base, readings: this.readings.get(base.char) ?? [] },
        matchedCodes,
      };
    });

    return {
      query: pattern,
      matches,
      totalCharacters: ordered.length,
      hasMore: ordered.length > matches.length,
    };
  }

  /** 以注音反查字（常用繁中 Big5-L1 筆畫順優先）。 */
  lookupZhuyin(input: string, limit = 50): ZhuyinSearchResult {
    const parts = parseZhuyinSyllable(input);
    const { canonical, base, explicitTone, display } = formatZhuyinCanonical(parts);
    if (!base || limit <= 0) {
      return {
        query: canonical,
        displayQuery: display,
        matches: [],
        totalCharacters: 0,
        hasMore: false,
      };
    }
    this.ensureReadingIndices();
    const indices = explicitTone
      ? (this.zhuyinExact!.get(canonical) ?? [])
      : (this.zhuyinBase!.get(base) ?? []);

    return {
      query: canonical,
      displayQuery: display,
      matches: indices.slice(0, limit).map((idx) => this.entryWithReadings(idx)),
      totalCharacters: indices.length,
      hasMore: indices.length > limit,
    };
  }

  /** 以漢語／通用拼音反查字（例如 'xia、'wu3、'jhih1、'lv3）。 */
  lookupPinyin(input: string, limit = 50): PinyinSearchResult {
    const raw = stripLeadingQuote(input.trim()).toLowerCase().replace(/ü/g, "v");
    const m = raw.match(/^([a-zv]+)([1-5])?$/);
    if (!m || limit <= 0) {
      return { query: raw, matches: [], totalCharacters: 0, hasMore: false };
    }
    const base = m[1];
    const tone = m[2] ? Number(m[2]) : null;
    this.ensureReadingIndices();
    const indices =
      tone !== null
        ? (this.pinyinExact!.get(`${base}${tone}`) ?? [])
        : (this.pinyinBase!.get(base) ?? []);

    return {
      query: raw,
      matches: indices.slice(0, limit).map((idx) => this.entryWithReadings(idx)),
      totalCharacters: indices.length,
      hasMore: indices.length > limit,
    };
  }

  /** 以字查同音字（例如 '蝦 找出所有與 蝦 任一讀音相同的字）。 */
  lookupHomophones(input: string, limit = 50): HomophoneSearchResult {
    const cleaned = stripLeadingQuote(input.trim());
    const sourceChar = splitCharacters(cleaned)[0] ?? "";
    if (!sourceChar || limit <= 0) {
      return {
        query: input.trim(),
        sourceChar,
        zhuyins: [],
        matches: [],
        totalCharacters: 0,
        hasMore: false,
      };
    }
    const sourceReadings = this.readings.get(sourceChar) ?? [];
    const zhuyins = Array.from(new Set(sourceReadings.map((r) => r.zhuyin)));
    if (zhuyins.length === 0) {
      return {
        query: input.trim(),
        sourceChar,
        zhuyins: [],
        matches: [],
        totalCharacters: 0,
        hasMore: false,
      };
    }

    this.ensureReadingIndices();
    const ordered: number[] = [];
    const seen = new Set<number>();
    for (const z of zhuyins) {
      for (const idx of this.zhuyinExact!.get(z) ?? []) {
        if (!seen.has(idx)) {
          seen.add(idx);
          ordered.push(idx);
        }
      }
    }

    return {
      query: input.trim(),
      sourceChar,
      zhuyins,
      matches: ordered.slice(0, limit).map((idx) => this.entryWithReadings(idx)),
      totalCharacters: ordered.length,
      hasMore: ordered.length > limit,
    };
  }

  /** 彙整一碼字或指定首碼之兩碼常用字（供「字根」分頁速查表使用）。 */
  getShortCodeTable(length: 1 | 2, firstKey?: string): ShortCodeEntry[] {
    const out: ShortCodeEntry[] = [];
    const prefix = firstKey?.toUpperCase();
    for (const code of this.dataset.sortedCodes) {
      if (code.length !== length) continue;
      if (length === 1 && !/^[A-Z]$/.test(code)) continue;
      if (length === 2) {
        if (!/^[A-Z]{2}$/.test(code)) continue;
        if (prefix && !code.startsWith(prefix)) continue;
      }
      const candidates = [...this.dataset.candidatesForCode(code)];
      candidates.sort((a, b) => {
        const ra = this.dataset.commonRank.get(this.dataset.chars[a]) ?? 100000 + a;
        const rb = this.dataset.commonRank.get(this.dataset.chars[b]) ?? 100000 + b;
        return ra - rb;
      });
      const chosen = candidates[0];
      if (chosen !== undefined) {
        out.push({ code, entry: this.entryWithReadings(chosen) });
      }
    }
    return out;
  }

  /** 取得隨機抽考用的常用字池（優先 Big5-L1，可選只挑 1–2 碼字）。 */
  getCommonQuizChars(shortOnly: boolean): CharacterEntry[] {
    const pool = this.dataset.commonChars.length > 0
      ? this.dataset.commonChars
      : this.dataset.chars.slice(0, 3000);
    const out: CharacterEntry[] = [];
    for (const ch of pool) {
      const idx = this.dataset.indexOf(ch);
      if (idx === undefined) continue;
      if (shortOnly && this.dataset.shortestCodeLength(idx) > 2) continue;
      out.push(this.entryWithReadings(idx));
    }
    return out;
  }

  private ensureReadingIndices(): void {
    if (this.zhuyinExact && this.zhuyinBase && this.pinyinExact && this.pinyinBase) {
      return;
    }
    const zExact = new Map<string, RankedCandidate[]>();
    const zBase = new Map<string, RankedCandidate[]>();
    const pExact = new Map<string, RankedCandidate[]>();
    const pBase = new Map<string, RankedCandidate[]>();

    const push = (map: Map<string, RankedCandidate[]>, key: string, cand: RankedCandidate) => {
      const list = map.get(key);
      if (list) list.push(cand);
      else map.set(key, [cand]);
    };

    for (const [char, list] of this.readings.entries()) {
      const datasetIndex = this.dataset.indexOf(char);
      if (datasetIndex === undefined) continue;
      const rank = this.dataset.commonRank.get(char);
      const commonTier = rank !== undefined ? 0 : 1;
      const orderKey = rank !== undefined ? rank : datasetIndex;
      const fastBucket = this.dataset.shortestCodeLength(datasetIndex) <= 2 ? 0 : 1;

      list.forEach((reading, i) => {
        const isPrimary = i === 0 ? 0 : 1;
        const zCand: RankedCandidate = {
          datasetIndex,
          toneRank: zhuyinToneRank(reading.zhuyin),
          isPrimary,
          commonTier,
          fastBucket,
          orderKey,
        };
        push(zExact, reading.zhuyin, zCand);
        push(zBase, stripZhuyinTone(reading.zhuyin), zCand);

        // 同時建立漢語拼音與通用拼音索引（如 xia / sia, zhih / jhih），並以注音聲調為準
        const toneRank = zhuyinToneRank(reading.zhuyin);
        const authTone = toneRank + 1;
        const seenPy = new Set<string>();
        for (const rawPy of [reading.pinyin, reading.tongyong]) {
          const { base } = pinyinToKey(rawPy);
          if (!base) continue;
          const kExact = `${base}${authTone}`;
          if (seenPy.has(kExact)) continue;
          seenPy.add(kExact);
          const pCand: RankedCandidate = {
            datasetIndex,
            toneRank,
            isPrimary,
            commonTier,
            fastBucket,
            orderKey,
          };
          push(pExact, kExact, pCand);
          push(pBase, base, pCand);
        }
      });
    }

    const finalize = (raw: Map<string, RankedCandidate[]>, byTone: boolean) => {
      const out = new Map<string, number[]>();
      for (const [key, list] of raw.entries()) {
        list.sort((a, b) => {
          if (a.commonTier !== b.commonTier) return a.commonTier - b.commonTier;
          if (byTone && a.toneRank !== b.toneRank) return a.toneRank - b.toneRank;
          if (a.isPrimary !== b.isPrimary) return a.isPrimary - b.isPrimary;
          if (a.fastBucket !== b.fastBucket) return a.fastBucket - b.fastBucket;
          return a.orderKey - b.orderKey;
        });
        const indices: number[] = [];
        const seen = new Set<number>();
        for (const item of list) {
          if (!seen.has(item.datasetIndex)) {
            seen.add(item.datasetIndex);
            indices.push(item.datasetIndex);
          }
        }
        out.set(key, indices);
      }
      return out;
    };

    this.zhuyinExact = finalize(zExact, false);
    this.zhuyinBase = finalize(zBase, true);
    this.pinyinExact = finalize(pExact, false);
    this.pinyinBase = finalize(pBase, true);
  }

  private entryWithReadings(idx: number): CharacterEntry {
    const entry = this.dataset.entryAt(idx);
    return { ...entry, readings: this.readings.get(entry.char) ?? [] };
  }

  private entryForChar(char: string): CharacterEntry | null {
    const normalized = char.trim();
    if (!normalized) return null;
    return this.dataset.entryOf(normalized);
  }

  private attachReadings(entry: CharacterEntry | null): CharacterEntry | null {
    if (!entry) return null;
    return { ...entry, readings: this.readings.get(entry.char) ?? [] };
  }
}
