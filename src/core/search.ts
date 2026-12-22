import type { UnifiedDataset } from "./dataset";
import type {
  CharacterEntry,
  CharacterLookup,
  CodeMatch,
  CodeSearchResult,
  QueryKind,
  Reading,
  ZhuyinSearchResult,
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

interface ZhuyinCandidate {
  datasetIndex: number;
  toneRank: number;
  isPrimary: number;
}

export class SearchService {
  static readonly CODE_CHARS =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz,.'[];";

  readonly dataset: UnifiedDataset;
  readonly readings: Map<string, Reading[]>;

  private zhuyinExact?: Map<string, number[]>;
  private zhuyinBase?: Map<string, number[]>;

  constructor(dataset: UnifiedDataset, readings: Map<string, Reading[]>) {
    this.dataset = dataset;
    this.readings = readings;
  }

  classify(input: string): QueryKind {
    const text = input.trim();
    if (!text) return "empty";
    let hasCodeChar = false;
    let allCodeChars = true;
    for (const ch of text) {
      if (SearchService.CODE_CHARS.includes(ch)) {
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

  /** 以注音反查字（含嘸蝦米字碼）：有聲調時精確比對，無聲調時依 1→2→3→4→輕聲排序。 */
  lookupZhuyin(input: string, limit = 50): ZhuyinSearchResult {
    const parts = parseZhuyinSyllable(input);
    const { canonical, base, explicitTone, display } = formatZhuyinCanonical(parts);
    if (!base || limit <= 0) {
      return { query: canonical, displayQuery: display, matches: [], totalCharacters: 0, hasMore: false };
    }
    this.ensureZhuyinIndex();
    const indices = explicitTone
      ? (this.zhuyinExact!.get(canonical) ?? [])
      : (this.zhuyinBase!.get(base) ?? []);

    const matches: CharacterEntry[] = indices.slice(0, limit).map((idx) => {
      const entry = this.dataset.entryAt(idx);
      return { ...entry, readings: this.readings.get(entry.char) ?? [] };
    });

    return {
      query: canonical,
      displayQuery: display,
      matches,
      totalCharacters: indices.length,
      hasMore: indices.length > matches.length,
    };
  }

  private ensureZhuyinIndex(): void {
    if (this.zhuyinExact && this.zhuyinBase) return;
    const exactRaw = new Map<string, ZhuyinCandidate[]>();
    const baseRaw = new Map<string, ZhuyinCandidate[]>();

    for (const [char, list] of this.readings.entries()) {
      const datasetIndex = this.dataset.indexOf(char);
      if (datasetIndex === undefined) continue;
      list.forEach((reading, i) => {
        const canonical = reading.zhuyin;
        const base = stripZhuyinTone(canonical);
        const cand: ZhuyinCandidate = {
          datasetIndex,
          toneRank: zhuyinToneRank(canonical),
          isPrimary: i === 0 ? 0 : 1,
        };
        const exList = exactRaw.get(canonical);
        if (exList) exList.push(cand);
        else exactRaw.set(canonical, [cand]);

        const bsList = baseRaw.get(base);
        if (bsList) bsList.push(cand);
        else baseRaw.set(base, [cand]);
      });
    }

    const dedupeSorted = (list: ZhuyinCandidate[], sortByTone: boolean): number[] => {
      list.sort((a, b) => {
        if (sortByTone && a.toneRank !== b.toneRank) return a.toneRank - b.toneRank;
        if (a.isPrimary !== b.isPrimary) return a.isPrimary - b.isPrimary;
        return a.datasetIndex - b.datasetIndex;
      });
      const out: number[] = [];
      const seen = new Set<number>();
      for (const item of list) {
        if (!seen.has(item.datasetIndex)) {
          seen.add(item.datasetIndex);
          out.push(item.datasetIndex);
        }
      }
      return out;
    };

    this.zhuyinExact = new Map();
    for (const [k, v] of exactRaw.entries()) {
      this.zhuyinExact.set(k, dedupeSorted(v, false));
    }
    this.zhuyinBase = new Map();
    for (const [k, v] of baseRaw.entries()) {
      this.zhuyinBase.set(k, dedupeSorted(v, true));
    }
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
