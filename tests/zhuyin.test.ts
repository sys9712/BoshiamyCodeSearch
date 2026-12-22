import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { DataRepository } from "../src/core/dataset";
import { SearchService } from "../src/core/search";
import {
  backspaceZhuyin,
  composeZhuyin,
  DAQIAN_ROWS,
  isZhuyinQuery,
  normalizeZhuyin,
  SEQUENTIAL_GROUPS,
} from "../src/core/zhuyin";

const DATA_DIR = resolve(process.cwd(), "public/data");

describe("Zhuyin core & lookup", () => {
  let search: SearchService;

  beforeAll(async () => {
    const repo = new DataRepository({
      baseUrl: DATA_DIR,
      fetcher: async (path) => JSON.parse(readFileSync(path, "utf-8")),
    });
    const [ds, readings] = await Promise.all([
      repo.loadDataset(),
      repo.loadReadings(),
    ]);
    search = new SearchService(ds, readings);
  });

  it("validates dual layout key counts", () => {
    const seqCount =
      SEQUENTIAL_GROUPS.initials.flat().length +
      SEQUENTIAL_GROUPS.medials.length +
      SEQUENTIAL_GROUPS.finals.flat().length;
    expect(seqCount).toBe(37);
    expect(DAQIAN_ROWS.flat().length).toBe(41); // 37 symbols + 4 tone marks
  });

  it("detects Zhuyin queries accurately", () => {
    expect(isZhuyinQuery("ㄒㄧㄚ")).toBe(true);
    expect(isZhuyinQuery("ㄨˇ")).toBe(true);
    expect(isZhuyinQuery("ㄉㄜ˙")).toBe(true);
    expect(isZhuyinQuery("˙ㄉㄜ")).toBe(true);
    expect(isZhuyinQuery("ˊˇˋ")).toBe(false);
    expect(isZhuyinQuery("OVFF")).toBe(false);
    expect(isZhuyinQuery("蝦")).toBe(false);
    expect(search.classify("ㄨˇ")).toBe("zhuyin");
    expect(search.classify("ㄒㄧㄚ")).toBe("zhuyin");
    expect(search.classify("ovff")).toBe("code");
    expect(search.classify("嘸蝦米")).toBe("characters");
  });

  it("normalizes neutral tone before syllable like readings.json", () => {
    expect(normalizeZhuyin("ㄉㄜ˙")).toBe("˙ㄉㄜ");
    expect(normalizeZhuyin("˙ㄉㄜ")).toBe("˙ㄉㄜ");
    expect(normalizeZhuyin("ㄒㄧㄚˉ")).toBe("ㄒㄧㄚ");
    expect(normalizeZhuyin("ㄨˇ")).toBe("ㄨˇ");
  });

  it("composes via smart slot replacement and backspaces cleanly", () => {
    let s = "";
    s = composeZhuyin(s, "ㄒ");
    s = composeZhuyin(s, "ㄧ");
    s = composeZhuyin(s, "ㄚ");
    expect(s).toBe("ㄒㄧㄚ");
    // 同槽位替換聲母
    s = composeZhuyin(s, "ㄐ");
    expect(s).toBe("ㄐㄧㄚ");
    // 加上聲調與取消聲調
    s = composeZhuyin(s, "ˊ");
    expect(s).toBe("ㄐㄧㄚˊ");
    s = composeZhuyin(s, "ˊ");
    expect(s).toBe("ㄐㄧㄚ");
    // 輕聲放前
    expect(composeZhuyin("ㄉㄜ", "˙")).toBe("˙ㄉㄜ");
    // 簡拼
    expect(composeZhuyin(composeZhuyin("", "ㄇ"), "ˊ")).toBe("ㄇˊ");
    // 退格順序 tone -> final -> medial -> initial
    expect(backspaceZhuyin("ㄐㄧㄚˋ")).toBe("ㄐㄧㄚ");
    expect(backspaceZhuyin("ㄐㄧㄚ")).toBe("ㄐㄧ");
    expect(backspaceZhuyin("ㄐㄧ")).toBe("ㄐ");
    expect(backspaceZhuyin("ㄐ")).toBe("");
    expect(backspaceZhuyin("˙ㄉㄜ")).toBe("ㄉㄜ");
  });

  it("looks up homophones with exact tone, neutral tone, and toneless ordering", () => {
    const wu = search.lookupZhuyin("ㄨˇ", 100);
    expect(wu.matches.map((m) => m.char)).toContain("嘸");

    const xiaFirst = search.lookupZhuyin("ㄒㄧㄚˉ", 100);
    expect(xiaFirst.matches.map((m) => m.char)).toContain("蝦");
    expect(
      xiaFirst.matches.every((m) => m.readings.some((r) => r.zhuyin === "ㄒㄧㄚ")),
    ).toBe(true);

    const xiaAny = search.lookupZhuyin("ㄒㄧㄚ", 100);
    expect(xiaAny.matches.map((m) => m.char)).toContain("蝦");
    expect(xiaAny.totalCharacters).toBeGreaterThanOrEqual(xiaFirst.totalCharacters);

    const deNeutral = search.lookupZhuyin("ㄉㄜ˙", 50);
    expect(deNeutral.query).toBe("˙ㄉㄜ");
    expect(deNeutral.matches.map((m) => m.char)).toContain("的");

    // 確認回傳字皆存在於 dataset 且含有嘸蝦米字碼
    expect(xiaFirst.matches.every((m) => m.codes.length > 0)).toBe(true);
    // 常用繁中字應排於擴充字前
    const xiaIdx = xiaFirst.matches.findIndex((m) => m.char === "蝦");
    const extIdx = xiaFirst.matches.findIndex((m) => m.glyphNote?.label === "擴充字");
    if (extIdx !== -1) {
      expect(xiaIdx).toBeLessThan(extIdx);
    }
  });
});
