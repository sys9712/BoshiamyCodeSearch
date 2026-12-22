import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { DataRepository, type UnifiedDataset } from "../src/core/dataset";
import { normalizeClipboardText, SearchService } from "../src/core/search";
import { CodeFlag, type MetaData } from "../src/core/types";

const DATA_DIR = resolve(process.cwd(), "public/data");

function createFsRepository(): DataRepository {
  return new DataRepository({
    baseUrl: DATA_DIR,
    fetcher: async (path) => JSON.parse(readFileSync(path, "utf-8")),
  });
}

describe("SearchService & UnifiedDataset", () => {
  const repository = createFsRepository();
  let dataset: UnifiedDataset;
  let search: SearchService;
  let meta: MetaData;

  beforeAll(async () => {
    const [ds, readings, m] = await Promise.all([
      repository.loadDataset(),
      repository.loadReadings(),
      repository.loadMeta(),
    ]);
    dataset = ds;
    meta = m;
    search = new SearchService(dataset, readings);
  });

  describe("classify", () => {
    it("classifies empty and whitespace queries as empty", () => {
      expect(search.classify("")).toBe("empty");
      expect(search.classify("   ")).toBe("empty");
    });

    it("classifies code characters only as code", () => {
      expect(search.classify("OVFF")).toBe("code");
      expect(search.classify("ovff")).toBe("code");
      expect(search.classify("a,b.'[];")).toBe("code");
      expect(search.classify("  oek  ")).toBe("code");
    });

    it("classifies Chinese, rare chars, numbers, and punctuation as characters", () => {
      expect(search.classify("嘸")).toBe("characters");
      expect(search.classify("嘸蝦米")).toBe("characters");
      expect(search.classify("𠀀")).toBe("characters");
      expect(search.classify("123")).toBe("characters");
      expect(search.classify("、")).toBe("characters");
    });
  });

  describe("normalizeClipboardText", () => {
    it("returns null for null/empty/whitespace", () => {
      expect(normalizeClipboardText(null)).toBeNull();
      expect(normalizeClipboardText(undefined)).toBeNull();
      expect(normalizeClipboardText(" \n\t ")).toBeNull();
    });

    it("collapses whitespace and truncates by grapheme cluster", () => {
      expect(normalizeClipboardText(" 嘸  \n 蝦 米 ")).toEqual({
        text: "嘸 蝦 米",
        truncated: false,
      });
      const longRare = "𠀀".repeat(250);
      const res = normalizeClipboardText(longRare, 200);
      expect(res?.truncated).toBe(true);
      expect(res?.text).toBe("𠀀".repeat(200));
    });
  });

  describe("以字查碼（統一字集）", () => {
    it("嘸蝦米 → 逐字查詢並附讀音", () => {
      const results = search.lookupCharacters("嘸蝦米");
      expect(results.map((r) => r.text).join("")).toBe("嘸蝦米");
      expect(results.every((r) => r.entry !== null)).toBe(true);

      const wu = results[0].entry!;
      expect(wu.char).toBe("嘸");
      expect(wu.codes.map((c) => c.code)).toEqual(
        expect.arrayContaining(["OEK", "OGL", "OGLV", "OVFF"]),
      );
      expect(wu.codes.find((c) => c.code === "OGL")?.flag).toBe(CodeFlag.Short);
      expect(wu.codes.find((c) => c.code === "OVFF")?.flag).toBe(
        CodeFlag.Standard,
      );
      expect(wu.readings[0]).toEqual({
        pinyin: "wǔ",
        zhuyin: "ㄨˇ",
        tongyong: "wǔ",
      });
      expect(wu.readings.map((r) => r.pinyin)).toContain("fǔ");

      const xia = results[1].entry!;
      expect(xia.codes.map((c) => c.code)).toEqual(
        expect.arrayContaining(["CFA", "COFU", "COX"]),
      );
      expect(xia.readings[0].zhuyin).toBe("ㄒㄧㄚ");

      const mi = results[2].entry!;
      expect(mi.codes.map((c) => c.code)).toContain("MN");
      expect(mi.readings[0].pinyin).toBe("mǐ");
    });

    it("破音字列出多個讀音（長、和）", () => {
      const chang = search.lookupCharacter("長")!;
      expect(chang.readings.map((r) => r.pinyin)).toEqual(
        expect.arrayContaining(["zhǎng", "cháng"]),
      );
      const zhang = chang.readings.find((r) => r.pinyin === "zhǎng")!;
      expect(zhang.zhuyin).toBe("ㄓㄤˇ");
      expect(zhang.tongyong).toBe("jhǎng");

      const he = search.lookupCharacter("和")!;
      expect(he.readings.length).toBeGreaterThan(1);
      expect(he.readings.map((r) => r.pinyin)).toEqual(
        expect.arrayContaining(["hé", "hè"]),
      );
    });

    it("通用拼音與注音轉換範例（學、水、六、知）", () => {
      expect(search.lookupCharacter("學")!.readings[0]).toEqual({
        pinyin: "xué",
        zhuyin: "ㄒㄩㄝˊ",
        tongyong: "syué",
      });
      expect(search.lookupCharacter("水")!.readings[0]).toEqual({
        pinyin: "shuǐ",
        zhuyin: "ㄕㄨㄟˇ",
        tongyong: "shuěi",
      });
      expect(search.lookupCharacter("六")!.readings[0]).toEqual({
        pinyin: "liù",
        zhuyin: "ㄌㄧㄡˋ",
        tongyong: "liòu",
      });
      expect(search.lookupCharacter("知")!.readings[0]).toEqual({
        pinyin: "zhī",
        zhuyin: "ㄓ",
        tongyong: "jhih",
      });
    });

    it("查無此字仍保留輸入順序", () => {
      const results = search.lookupCharacters("嘸😀蝦");
      expect(results.map((r) => r.text)).toEqual(["嘸", "😀", "蝦"]);
      expect(results[1].entry).toBeNull();
    });

    it("擴充區字元以 grapheme 切分", () => {
      const results = search.lookupCharacters("𠀀");
      expect(results.length).toBe(1);
      expect(results[0].text).toBe("𠀀");
    });

    it("繁簡標註與無標註的共用字", () => {
      const expectNote = (char: string, label: string, target: string) => {
        const value = search.lookupCharacter(char)!.glyphNote;
        expect(value, char).toBeDefined();
        expect(value!.label, char).toBe(label);
        expect(value!.target, char).toBe(target);
        expect(value!.isKana, char).toBe(false);
      };

      expectNote("對", "簡", "对");
      expectNote("对", "繁", "對");
      expectNote("蝦", "簡", "虾");
      expectNote("虾", "繁", "蝦");
      expectNote("國", "簡", "国");
      expectNote("国", "繁", "國");
      expectNote("發", "簡", "发");
      expectNote("发", "繁", "發");
      expectNote("體", "簡", "体");
      expectNote("台", "繁", "臺");
      expectNote("干", "繁", "幹");
      expectNote("藴", "簡", "蕴");
      expect(search.lookupCharacter("人")!.glyphNote).toBeUndefined();
      expect(search.lookupCharacter("水")!.glyphNote).toBeUndefined();
    });

    it("日文假名與擴充字標註", () => {
      const note = (char: string) => search.lookupCharacter(char)!.glyphNote;

      expect(note("あ")).toEqual({
        label: "平",
        counterpartLabel: "片假名",
        target: "ア",
        isKana: true,
      });
      expect(note("ア")).toEqual({
        label: "片假名",
        counterpartLabel: "平",
        target: "あ",
        isKana: true,
      });
      expect(note("ん")).toEqual({
        label: "平",
        counterpartLabel: "片假名",
        target: "ン",
        isKana: true,
      });
      for (const ch of ["ヵ", "ヶ"]) {
        expect(note(ch)).toEqual({
          label: "片假名",
          counterpartLabel: undefined,
          target: undefined,
          isKana: true,
        });
      }
      for (const ch of ["𠀀", "㐀", "㗎"]) {
        expect(note(ch)).toEqual({
          label: "擴充字",
          counterpartLabel: undefined,
          target: undefined,
          isKana: false,
        });
      }
      expect(note("✈")).toBeUndefined();
    });
  });

  describe("以碼查字（統一字集）", () => {
    it("完全相同者優先，且涵蓋繁簡兩邊", () => {
      const result = search.lookupCode("ovff");
      expect(result.query).toBe("OVFF");
      expect(result.matches[0].entry.char).toBe("嘸");
      expect(result.matches[0].matchedCodes.map((c) => c.code)).toContain("OVFF");
      expect(result.matches.map((m) => m.entry.char)).toEqual(
        expect.arrayContaining(["嘸", "呒"]),
      );
      expect(result.totalCharacters).toBe(2);
      expect(result.hasMore).toBe(false);
      expect(result.matches.find((m) => m.entry.char === "嘸")?.entry.glyphNote).toMatchObject({
        label: "簡",
        target: "呒",
      });
    });

    it("一碼多字（OGL）與讀音", () => {
      const result = search.lookupCode("OGL");
      const chars = result.matches.map((m) => m.entry.char);
      expect(chars).toContain("嘸");
      expect(chars.length).toBeGreaterThanOrEqual(2);
      const wu = result.matches.find((m) => m.entry.char === "嘸")!;
      expect(wu.entry.readings.map((r) => r.zhuyin)).toContain("ㄨˇ");
      expect(chars.indexOf("嘸")).toBeLessThan(chars.length - 1);
    });

    it("前綴查詢 OV 會包含 嘸，且可限制筆數", () => {
      const all = search.lookupCode("OV", 500);
      expect(all.matches.map((m) => m.entry.char)).toContain("嘸");
      expect(
        all.matches.every((m) => m.entry.codes.some((c) => c.code.startsWith("OV"))),
      ).toBe(true);

      const limited = search.lookupCode("OV", 3);
      expect(limited.matches.length).toBe(3);
      expect(limited.hasMore).toBe(true);
      expect(limited.totalCharacters).toBe(all.totalCharacters);
      expect(limited.totalCharacters).toBeGreaterThan(3);
    });

    it("跨模式查碼：CFA、A、A,、FFE;、EL;", () => {
      const cfa = search.lookupCode("CFA");
      expect(cfa.matches.map((m) => m.entry.char)).toEqual(
        expect.arrayContaining(["蝦", "虾"]),
      );
      expect(cfa.matches.find((m) => m.entry.char === "蝦")?.entry.glyphNote).toMatchObject({
        label: "簡",
        target: "虾",
      });
      expect(cfa.matches.find((m) => m.entry.char === "虾")?.entry.glyphNote).toMatchObject({
        label: "繁",
        target: "蝦",
      });

      const a = search.lookupCode("A");
      expect(a.matches.slice(0, 2).map((m) => m.entry.char)).toEqual(["對", "对"]);
      expect(a.hasMore).toBe(true);

      const aComma = search.lookupCode("A,");
      const kana = aComma.matches.find((m) => m.entry.char === "あ")!;
      expect(kana.entry.glyphNote).toEqual({
        label: "平",
        counterpartLabel: "片假名",
        target: "ア",
        isKana: true,
      });

      const ext = search.lookupCode("FFE;");
      expect(ext.matches.find((m) => m.entry.char === "㐀")?.entry.glyphNote?.label).toBe("擴充字");
      expect(ext.totalCharacters).toBeGreaterThan(1);

      const extB = search.lookupCode("EL;");
      expect(extB.matches.find((m) => m.entry.char === "𠀀")?.entry.glyphNote?.label).toBe("擴充字");
    });

    it("查無此碼", () => {
      const result = search.lookupCode("ZZZZZZ");
      expect(result.matches).toEqual([]);
      expect(result.totalCharacters).toBe(0);
      expect(result.hasMore).toBe(false);
    });

    it("空白會被忽略、小寫轉大寫", () => {
      const result = search.lookupCode(" o e k ");
      expect(result.query).toBe("OEK");
      expect(result.matches.map((m) => m.entry.char)).toContain("嘸");
    });
  });

  describe("資料完整性", () => {
    it("統一字集涵蓋四份模式聯集（76,363 字）", () => {
      expect(dataset.length).toBe(76363);
      expect(dataset.indexOf("嘸")).toBeDefined();
      expect(dataset.indexOf("虾")).toBeDefined();
      expect(dataset.indexOf("あ")).toBeDefined();
      expect(dataset.indexOf("𠀀")).toBeDefined();
      expect(dataset.entryOf("嘸")?.codes.find((c) => c.code === "OGL")?.flag).toBe(
        CodeFlag.Short,
      );
      const hengCodes = dataset.entryOf("衡")!.codes.map((c) => c.code);
      expect(hengCodes).toEqual(expect.arrayContaining(["MIUI", "MIUT", "UT"]));
      expect(new Set(hengCodes).size).toBe(hengCodes.length);
    });

    it("meta.json 包含模式統計、對照統計與來源", () => {
      expect(Object.keys(meta.modes)).toEqual(
        expect.arrayContaining(["tc", "sc", "ct", "jp", "ext"]),
      );
      expect(meta.sources.unihan).toBe("Unicode 18.0.0");
      expect(meta.sources.opencc).toContain("STCharacters.txt");
      expect(meta.relations?.t2s).toBe(3221);
      expect(meta.relations?.s2t).toBe(3881);
    });

    it("讀音涵蓋所有常見字", async () => {
      const data = await repository.loadReadings();
      expect(data.size).toBeGreaterThan(40000);
      expect(data.get("嘸")?.length).toBeGreaterThan(0);
      expect(data.get("學")?.length).toBeGreaterThan(0);
    });
  });

  describe("進階查詢、常用字排序、簡碼表、抽考與匯出匯入", () => {
    it("Big5-L1 常用字排序優先", () => {
      expect(dataset.commonChars.length).toBe(5401);
      expect(search.lookupZhuyin("ㄨˇ", 10).matches[0].char).toBe("五");
      expect(search.lookupZhuyin("ㄒㄧㄚ", 5).matches.map((m) => m.char)).toContain("蝦");
      expect(search.lookupZhuyin("˙ㄉㄜ", 5).matches[0].char).toBe("的");
    });

    it("萬用字元反查並保留原有標點字碼", () => {
      expect(search.classify("'")).toBe("code");
      expect(search.classify("''")).toBe("code");
      expect(search.classify("'V")).toBe("code");
      expect(search.classify("O?F")).toBe("code");
      expect(search.classify("O*F")).toBe("code");
      expect(search.lookupCode("?VFF", 50).matches.map((m) => m.entry.char)).toContain("嘸");
      expect(search.lookupCode("O*F", 100).matches.map((m) => m.entry.char)).toContain("嘸");
    });

    it("同音字與漢語／通用拼音查詢", () => {
      expect(search.classify("'蝦")).toBe("homophone");
      const homo = search.lookupHomophones("'蝦", 30);
      expect(homo.sourceChar).toBe("蝦");
      expect(homo.matches.map((m) => m.char)).toContain("蝦");
      expect(homo.matches.map((m) => m.char)).toContain("瞎");

      expect(search.classify("'xia")).toBe("pinyin");
      expect(search.classify("'wu3")).toBe("pinyin");
      expect(search.classify("'jhih1")).toBe("pinyin");
      expect(search.classify("'lv3")).toBe("pinyin");

      expect(search.lookupPinyin("'xia", 10).matches.map((m) => m.char)).toContain("蝦");
      expect(search.lookupPinyin("'wu3", 10).matches.map((m) => m.char)).toContain("五");
      expect(search.lookupPinyin("'jhih1", 10).matches.map((m) => m.char)).toContain("知");
      expect(search.lookupPinyin("'lv3", 10).matches.map((m) => m.char)).toContain("旅");
    });

    it("一碼／兩碼簡碼表與最簡碼挑選", async () => {
      const { getFastestCode } = await import("../src/core/search");
      expect(getFastestCode(search.lookupCharacter("嘸")!.codes)).toBe("OEK");
      const oneKey = search.getShortCodeTable(1);
      expect(oneKey).toHaveLength(26);
      expect(oneKey.find((x) => x.code === "W")?.entry.char).toBe("五");
      const twoKeyA = search.getShortCodeTable(2, "A");
      expect(twoKeyA.length).toBeGreaterThan(0);
      expect(twoKeyA.every((x) => x.code.length === 2 && x.code.startsWith("A"))).toBe(true);
    });

    it("抽考邏輯支援標準碼與簡碼、漸進提示與統計", async () => {
      const { checkQuizAnswer, createQuizStats, getQuizHint, recordQuizResult } = await import(
        "../src/core/quiz"
      );
      const wu = search.lookupCharacter("嘸")!;
      expect(checkQuizAnswer(wu, "ovff")).toMatchObject({ correct: true, isShort: false });
      expect(checkQuizAnswer(wu, "ogl")).toMatchObject({ correct: true, isShort: true });
      expect(checkQuizAnswer(wu, "nope")).toMatchObject({ correct: false, fastestCode: "OEK" });
      expect(getQuizHint(wu, 1)).toBe("O··");
      expect(getQuizHint(wu, 2)).toContain("OVFF");

      let stats = createQuizStats();
      stats = recordQuizResult(stats, "嘸", true);
      stats = recordQuizResult(stats, "蝦", false);
      expect(stats).toEqual({ answered: 2, correct: 1, streak: 0, missed: ["蝦"] });
    });

    it("收藏 JSON 匯出與匯入消毒去重", async () => {
      const { exportFavoritesJson, parseFavoritesJson } = await import("../src/platform/bridge");
      const json = exportFavoritesJson(["嘸", "蝦"]);
      expect(parseFavoritesJson(json)).toEqual(["嘸", "蝦"]);
      expect(parseFavoritesJson('["嘸蝦", "蝦", 123, ""]')).toEqual(["嘸", "蝦"]);
      expect(() => parseFavoritesJson('{"bad": true}')).toThrow();
    });
  });
});
