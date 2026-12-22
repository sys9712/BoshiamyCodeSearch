export const enum CodeFlag {
  Standard = 0,
  Short = 1,
  Supplemental = 2,
}

export const CODE_FLAG_LABELS: Record<CodeFlag, string> = {
  [CodeFlag.Standard]: "標準",
  [CodeFlag.Short]: "簡碼",
  [CodeFlag.Supplemental]: "補充",
};

export type RawCodeEntry = [code: string, flag: CodeFlag];
export type RawReading = [pinyin: string, zhuyin: string, tongyong: string];
/** [label, target?, counterpartLabel?, isKanaFlag?] */
export type RawGlyphNote =
  | [label: string]
  | [label: string, target: string | null]
  | [label: string, target: string | null, counterpartLabel: string | null, isKana: 0 | 1];

export interface RawDataset {
  chars: string[];
  codes: RawCodeEntry[][];
  notes: Record<string, RawGlyphNote>;
  /** Big5 Level-1 常用字（筆畫由少到多），供注音／拼音／同音字排序使用。 */
  common?: string;
}

export interface CodeEntry {
  code: string;
  flag: CodeFlag;
}

export interface GlyphNote {
  label: string;
  target?: string;
  counterpartLabel?: string;
  isKana: boolean;
}

export interface Reading {
  pinyin: string;
  zhuyin: string;
  tongyong: string;
}

export interface CharacterEntry {
  char: string;
  codes: CodeEntry[];
  glyphNote?: GlyphNote;
  readings: Reading[];
}

export interface CharacterLookup {
  text: string;
  entry: CharacterEntry | null;
}

export type QueryKind =
  | "empty"
  | "characters"
  | "code"
  | "zhuyin"
  | "pinyin"
  | "homophone";

export interface CodeMatch {
  entry: CharacterEntry;
  matchedCodes: CodeEntry[];
}

export interface CodeSearchResult {
  query: string;
  matches: CodeMatch[];
  totalCharacters: number;
  hasMore: boolean;
}

export interface ZhuyinSearchResult {
  query: string;
  displayQuery: string;
  matches: CharacterEntry[];
  totalCharacters: number;
  hasMore: boolean;
}

export interface PinyinSearchResult {
  query: string;
  matches: CharacterEntry[];
  totalCharacters: number;
  hasMore: boolean;
}

export interface HomophoneSearchResult {
  query: string;
  sourceChar: string;
  zhuyins: string[];
  matches: CharacterEntry[];
  totalCharacters: number;
  hasMore: boolean;
}

export interface ShortCodeEntry {
  code: string;
  entry: CharacterEntry;
}

export interface ModeMetaStats {
  chars: number;
  codes: number;
  standard: number;
  short: number;
  liuOnly: number;
  bytes: number;
}

export interface MetaData {
  generatedAt: string;
  sources: Record<string, string>;
  modes: Record<string, ModeMetaStats>;
  readings: {
    chars: number;
    polyphones: number;
    bytes: number;
  };
  relations?: {
    t2s: number;
    s2t: number;
    hiragana: number;
    katakana: number;
    bytes: number;
  };
  totalBytes: number;
}

export const INPUT_MODES = [
  { id: "tc", label: "繁體中文" },
  { id: "sc", label: "簡體中文" },
  { id: "ct", label: "打繁出簡" },
  { id: "jp", label: "日文" },
  { id: "ext", label: "擴充字（罕用字）" },
] as const;

export function parseGlyphNote(raw: RawGlyphNote | undefined): GlyphNote | undefined {
  if (!raw) return undefined;
  return {
    label: raw[0],
    target: raw[1] ?? undefined,
    counterpartLabel: raw[2] ?? undefined,
    isKana: raw[3] === 1,
  };
}
