import {
  type CharacterEntry,
  type CodeEntry,
  type GlyphNote,
  type MetaData,
  parseGlyphNote,
  type RawDataset,
  type RawReading,
  type Reading,
} from "./types";

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class UnifiedDataset {
  readonly chars: string[];
  readonly codes: CodeEntry[][];
  readonly glyphNotes: Map<string, GlyphNote>;
  readonly commonChars: string[];
  readonly commonRank = new Map<string, number>();

  private readonly indexByChar = new Map<string, number>();
  private readonly reverseIndex = new Map<string, number[]>();
  readonly sortedCodes: string[];

  constructor(raw: RawDataset) {
    if (raw.chars.length !== raw.codes.length) {
      throw new Error("chars/codes length mismatch");
    }
    this.chars = raw.chars;
    this.codes = raw.codes.map((entries) =>
      entries.map(([code, flag]) => ({ code, flag })),
    );
    this.glyphNotes = new Map();
    for (const [char, noteRaw] of Object.entries(raw.notes)) {
      const parsed = parseGlyphNote(noteRaw);
      if (parsed) this.glyphNotes.set(char, parsed);
    }

    this.commonChars = raw.common ? Array.from(raw.common) : [];
    for (let i = 0; i < this.commonChars.length; i++) {
      this.commonRank.set(this.commonChars[i], i);
    }

    for (let i = 0; i < this.chars.length; i++) {
      this.indexByChar.set(this.chars[i], i);
      for (const entry of this.codes[i]) {
        const list = this.reverseIndex.get(entry.code);
        if (list) {
          list.push(i);
        } else {
          this.reverseIndex.set(entry.code, [i]);
        }
      }
    }
    this.sortedCodes = Array.from(this.reverseIndex.keys()).sort(compareAscii);
  }

  get length(): number {
    return this.chars.length;
  }

  indexOf(char: string): number | undefined {
    return this.indexByChar.get(char);
  }

  candidatesForCode(code: string): readonly number[] {
    return this.reverseIndex.get(code) ?? [];
  }

  shortestCodeLength(index: number): number {
    const entries = this.codes[index];
    if (!entries || entries.length === 0) return 99;
    let min = entries[0].code.length;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].code.length < min) min = entries[i].code.length;
    }
    return min;
  }

  codesWithPrefix(prefix: string): string[] {
    if (!prefix) return [];
    let lo = 0;
    let hi = this.sortedCodes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compareAscii(this.sortedCodes[mid], prefix) < 0) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const out: string[] = [];
    for (let i = lo; i < this.sortedCodes.length; i++) {
      const code = this.sortedCodes[i];
      if (!code.startsWith(prefix)) break;
      out.push(code);
    }
    return out;
  }

  entryAt(index: number): CharacterEntry {
    const char = this.chars[index];
    return {
      char,
      codes: this.codes[index],
      glyphNote: this.glyphNotes.get(char),
      readings: [],
    };
  }

  entryOf(char: string): CharacterEntry | null {
    const index = this.indexOf(char);
    return index === undefined ? null : this.entryAt(index);
  }
}

export type JsonFetcher = (path: string) => Promise<unknown>;

async function defaultJsonFetcher(path: string): Promise<unknown> {
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`無法載入 ${path}（HTTP ${res.status}）`);
  }
  return res.json();
}

export class DataRepository {
  private readonly fetcher: JsonFetcher;
  private readonly baseUrl: string;
  private datasetPromise?: Promise<UnifiedDataset>;
  private readingsPromise?: Promise<Map<string, Reading[]>>;
  private metaPromise?: Promise<MetaData>;

  constructor(options?: { fetcher?: JsonFetcher; baseUrl?: string }) {
    this.fetcher = options?.fetcher ?? defaultJsonFetcher;
    this.baseUrl = (options?.baseUrl ?? "./data").replace(/\/$/, "");
  }

  loadDataset(): Promise<UnifiedDataset> {
    if (!this.datasetPromise) {
      this.datasetPromise = this.fetcher(`${this.baseUrl}/dataset.json`).then(
        (raw) => new UnifiedDataset(raw as RawDataset),
      );
    }
    return this.datasetPromise;
  }

  loadReadings(): Promise<Map<string, Reading[]>> {
    if (!this.readingsPromise) {
      this.readingsPromise = this.fetcher(`${this.baseUrl}/readings.json`).then(
        (raw) => {
          const map = new Map<string, Reading[]>();
          const obj = raw as Record<string, RawReading[]>;
          for (const [char, entries] of Object.entries(obj)) {
            map.set(
              char,
              entries.map(([pinyin, zhuyin, tongyong]) => ({
                pinyin,
                zhuyin,
                tongyong,
              })),
            );
          }
          return map;
        },
      );
    }
    return this.readingsPromise;
  }

  loadMeta(): Promise<MetaData> {
    if (!this.metaPromise) {
      this.metaPromise = this.fetcher(
        `${this.baseUrl}/meta.json`,
      ) as Promise<MetaData>;
    }
    return this.metaPromise;
  }

  reset(): void {
    this.datasetPromise = undefined;
    this.readingsPromise = undefined;
    this.metaPromise = undefined;
  }
}
