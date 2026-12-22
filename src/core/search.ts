import type { UnifiedDataset } from "./dataset";
import type {
  CharacterEntry,
  CharacterLookup,
  CodeMatch,
  CodeSearchResult,
  QueryKind,
  Reading,
} from "./types";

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

export class SearchService {
  static readonly CODE_CHARS =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz,.'[];";

  readonly dataset: UnifiedDataset;
  readonly readings: Map<string, Reading[]>;

  constructor(dataset: UnifiedDataset, readings: Map<string, Reading[]>) {
    this.dataset = dataset;
    this.readings = readings;
  }

  classify(input: string): QueryKind {
    const text = input.trim();
    if (!text) return "empty";
    let hasCodeChar = false;
    for (const ch of text) {
      if (SearchService.CODE_CHARS.includes(ch)) {
        hasCodeChar = true;
        continue;
      }
      if (!ch.trim()) continue;
      return "characters";
    }
    return hasCodeChar ? "code" : "empty";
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
