import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataRepository } from "../src/core/dataset";
import type {
  PlatformBridge,
  ThemeId,
  UiStyle,
  WindowMode,
  ZhuyinLayout,
} from "../src/platform/bridge";
import { mountApp, type MountedApp } from "../src/ui/app";

const DATA_DIR = resolve(process.cwd(), "public/data");

let cachedDataset: unknown;
let cachedReadings: unknown;
let cachedMeta: unknown;

beforeAll(() => {
  cachedDataset = JSON.parse(readFileSync(`${DATA_DIR}/dataset.json`, "utf-8"));
  cachedReadings = JSON.parse(readFileSync(`${DATA_DIR}/readings.json`, "utf-8"));
  cachedMeta = JSON.parse(readFileSync(`${DATA_DIR}/meta.json`, "utf-8"));
});

function makeRepo(overrides?: { fail?: boolean }) {
  return new DataRepository({
    baseUrl: "/data",
    fetcher: async (path) => {
      if (overrides?.fail) throw new Error("network boom");
      if (path.endsWith("dataset.json")) return cachedDataset;
      if (path.endsWith("readings.json")) return cachedReadings;
      if (path.endsWith("meta.json")) return cachedMeta;
      throw new Error(`unexpected ${path}`);
    },
  });
}

function makeBridge(options?: {
  mode?: WindowMode;
  isTauri?: boolean;
  clipboard?: () => Promise<string | null>;
  writeClipboard?: (text: string) => Promise<void>;
}) {
  const mode = options?.mode ?? "standalone";
  const isTauri = options?.isTauri ?? mode !== "web";
  let theme: ThemeId | "system" = "paper";
  let uiStyle: UiStyle = "flat";
  let layout: ZhuyinLayout = "sequential";
  let autoClipboard = false;
  let globalShortcut = "Alt+Shift+B";
  let autostart = false;
  let favorites: string[] = [];
  let history: string[] = [];
  let focusCb: (() => void) | null = null;
  let setQueryCb: ((q: string) => void) | null = null;
  let prefsCb: ((prefs: Record<string, unknown>) => void) | null = null;
  const openStandalone = vi.fn(async (_q: string) => {});
  const hideTray = vi.fn(async () => {});
  const setPinned = vi.fn(async (_p: boolean) => {});
  const setTheme = vi.fn((t: ThemeId) => {
    theme = t;
  });
  const setUiStyle = vi.fn((s: UiStyle) => {
    uiStyle = s;
  });
  const setZhuyinLayout = vi.fn((l: ZhuyinLayout) => {
    layout = l;
  });
  const setAutoClipboard = vi.fn((v: boolean) => {
    autoClipboard = v;
  });
  const setGlobalShortcut = vi.fn(async (s: string) => {
    globalShortcut = s;
    return { ok: true };
  });
  const getAutostart = vi.fn(async () => autostart);
  const setAutostart = vi.fn(async (v: boolean) => {
    autostart = v;
    return v;
  });
  const setFavorites = vi.fn((list: string[]) => {
    favorites = list;
  });
  const setHistory = vi.fn((list: string[]) => {
    history = list;
  });
  const writeClipboard = options?.writeClipboard ?? vi.fn(async (_t: string) => {});

  const bridge: PlatformBridge = {
    mode,
    isTauri,
    capabilities: {
      canPin: mode === "tray",
      canPopout: mode === "tray",
      canHide: mode === "tray",
      canGlobalShortcut: isTauri,
      canAutostart: isTauri,
    },
    readClipboard: options?.clipboard ?? (async () => null),
    writeClipboard,
    setPinned,
    openStandalone,
    hideTray,
    onFocusRefresh: (cb) => {
      focusCb = cb;
      return () => {
        focusCb = null;
      };
    },
    onSetQuery: (cb) => {
      setQueryCb = cb;
      return () => {
        setQueryCb = null;
      };
    },
    onPreferencesChanged: (cb) => {
      prefsCb = (p) => cb(p);
      return () => {
        prefsCb = null;
      };
    },
    getTheme: () => theme,
    setTheme,
    getUiStyle: () => uiStyle,
    setUiStyle,
    getZhuyinLayout: () => layout,
    setZhuyinLayout,
    getAutoClipboard: () => autoClipboard,
    setAutoClipboard,
    getGlobalShortcut: () => globalShortcut,
    setGlobalShortcut,
    getAutostart,
    setAutostart,
    getFavorites: () => favorites,
    setFavorites,
    getHistory: () => history,
    setHistory,
  };

  return {
    bridge,
    openStandalone,
    hideTray,
    setPinned,
    setTheme,
    setUiStyle,
    setZhuyinLayout,
    setAutoClipboard,
    setGlobalShortcut,
    setAutostart,
    setFavorites,
    setHistory,
    writeClipboard,
    triggerFocus: () => focusCb?.(),
    triggerSetQuery: (q: string) => setQueryCb?.(q),
    triggerPrefsChanged: (p: Record<string, unknown>) => prefsCb?.(p),
  };
}

let activeApp: MountedApp | null = null;

afterEach(() => {
  activeApp?.destroy();
  activeApp = null;
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-style");
  document.body.innerHTML = "";
});

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

async function setup(options?: {
  mode?: WindowMode;
  clipboard?: () => Promise<string | null>;
  writeClipboard?: (text: string) => Promise<void>;
  failRepo?: boolean;
}) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const mock = makeBridge(options);
  activeApp = mountApp(root, {
    repository: makeRepo({ fail: options?.failRepo }),
    platform: mock.bridge,
  });
  await flush();
  const input = root.querySelector<HTMLInputElement>("#lookup-input")!;
  const pasteBtn = root.querySelector<HTMLButtonElement>(
    '[data-testid="paste-clipboard-button"]',
  )!;
  const enter = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const chips = () =>
    Array.from(root.querySelectorAll<HTMLButtonElement>(".code-chip"));
  const chip = (code: string) => chips().filter((el) => el.dataset.code === code);
  const noteLabel = (ch: string) =>
    root.querySelector(`[data-testid="note-label-${ch}"]`);
  const noteCounterpart = (ch: string) =>
    root.querySelector(`[data-testid="note-counterpart-${ch}"]`);
  const noteTarget = (ch: string) =>
    root.querySelector(`[data-testid="note-target-${ch}"]`);
  return { root, input, pasteBtn, enter, chips, chip, noteLabel, noteCounterpart, noteTarget, mock };
}

describe("BCSapp（查蝦米）UI", () => {
  it("啟動後顯示查蝦米標題、說明且沒有模式列", async () => {
    const { root, input } = await setup();
    expect(root.querySelector("h1")?.textContent).toBe("查蝦米");
    expect(root.querySelector("img.brand-icon")?.getAttribute("src")).toBe("./icon.png");
    expect(root.textContent).toContain("怎麼查？");
    expect(root.textContent).toContain("自動辨識");
    expect(root.textContent).not.toContain("打繁出簡");
    expect(input.placeholder).toBe("輸入漢字、注音、'拼音或字碼");
  });

  it("輸入「嘸」顯示字碼、讀音與繁簡標註", async () => {
    const { root, enter, chip, chips, noteLabel, noteTarget } = await setup();
    enter("嘸");
    for (const c of ["OEK", "OGL", "OGLV", "OVFF"]) {
      expect(chip(c)).toHaveLength(1);
    }
    const badgeTexts = chips().flatMap((el) =>
      Array.from(el.querySelectorAll(".code-badge")).map((b) => b.textContent),
    );
    expect(badgeTexts).toEqual(["最簡", "簡碼"]);
    expect(noteLabel("嘸")?.textContent).toBe("簡");
    expect(noteTarget("嘸")?.textContent).toBe("呒");
    expect(root.textContent).toContain("ㄨˇ");
    expect(Array.from(root.querySelectorAll(".reading-k")).filter((n) => n.textContent === "漢語")).toHaveLength(3);
    expect(Array.from(root.querySelectorAll(".reading-k")).filter((n) => n.textContent === "通用")).toHaveLength(3);
  });

  it("點擊字碼徽章會複製並顯示 Toast 提示", async () => {
    const writeClipboard = vi.fn(async () => {});
    const { root, enter, chip } = await setup({ writeClipboard });
    enter("嘸");
    chip("OVFF")[0].click();
    await flush();
    expect(writeClipboard).toHaveBeenCalledWith("OVFF");
    expect(root.querySelector(".toast")?.textContent).toBe("已複製字碼「OVFF」");
    expect(root.querySelector(".toast")?.classList.contains("is-visible")).toBe(true);
  });

  it("輸入字碼 ovff 反查繁簡結果並顯示字元標註", async () => {
    const { root, enter, chip, noteLabel, noteTarget } = await setup();
    enter("ovff");
    expect(root.textContent).toContain("找到 2 個符合「OVFF」的字");
    expect(chip("OVFF")).toHaveLength(2);
    expect(noteLabel("嘸")?.textContent).toBe("簡");
    expect(noteTarget("嘸")?.textContent).toBe("呒");
    expect(noteLabel("呒")?.textContent).toBe("繁");
    expect(noteTarget("呒")?.textContent).toBe("嘸");
  });

  it("輸入多字「嘸蝦米」逐字顯示卡片", async () => {
    const { enter, chip, noteTarget } = await setup();
    enter("嘸蝦米");
    expect(chip("OEK")).toHaveLength(1);
    expect(chip("CFA")).toHaveLength(1);
    expect(chip("COX")).toHaveLength(1);
    expect(chip("MN")).toHaveLength(1);
    expect(noteTarget("嘸")?.textContent).toBe("呒");
    expect(noteTarget("蝦")?.textContent).toBe("虾");
  });

  it("直接輸入簡體字「虾」免切換模式並標註繁體", async () => {
    const { enter, chip, noteLabel, noteTarget } = await setup();
    enter("虾");
    expect(chip("CFA")).toHaveLength(1);
    expect(chip("COFU")).toHaveLength(1);
    expect(chip("COX")).toHaveLength(1);
    expect(noteLabel("虾")?.textContent).toBe("繁");
    expect(noteTarget("虾")?.textContent).toBe("蝦");
  });

  it("繁體與簡體字分別標註對應字", async () => {
    const { enter, chip, noteLabel, noteTarget } = await setup();
    enter("對");
    expect(noteLabel("對")?.textContent).toBe("簡");
    expect(noteTarget("對")?.textContent).toBe("对");
    expect(chip("A")).toHaveLength(1);

    enter("对");
    expect(noteLabel("对")?.textContent).toBe("繁");
    expect(noteTarget("对")?.textContent).toBe("對");
    expect(noteLabel("對")).toBeNull();
  });

  it("反查 CFA 結果也會顯示繁簡標註", async () => {
    const { enter, noteTarget } = await setup();
    enter("CFA");
    expect(noteTarget("蝦")?.textContent).toBe("虾");
    expect(noteTarget("虾")?.textContent).toBe("蝦");
  });

  it("平假名與片假名顯示互相對照分色標註且無查無讀音提示", async () => {
    const { root, enter, chip, noteLabel, noteCounterpart, noteTarget } = await setup();
    enter("あア");
    expect(chip("A,")).toHaveLength(1);
    expect(chip("A.")).toHaveLength(1);
    expect(noteLabel("あ")?.textContent).toBe("平");
    expect(noteCounterpart("あ")?.textContent).toBe("片假名");
    expect(noteTarget("あ")?.textContent).toBe("ア");
    expect(noteLabel("あ")?.className).toContain("is-source");
    expect(noteCounterpart("あ")?.className).toContain("is-counterpart");
    expect(root.textContent).not.toContain("查無讀音資料");
  });

  it("查無此字顯示提示", async () => {
    const { root, enter } = await setup();
    enter("😀");
    expect(root.textContent).toContain("查無此字");
  });

  it("點擊範例 chip 帶入擴充字查詢", async () => {
    const { root, chip } = await setup();
    const rareBtn = Array.from(root.querySelectorAll<HTMLButtonElement>(".example-chip")).find(
      (b) => b.textContent === "𠀀",
    )!;
    rareBtn.click();
    expect(chip("EL;")).toHaveLength(1);
    expect(root.textContent).toContain("擴充字");
  });

  it("簡碼與補充顯示徽章、標準碼不顯示", async () => {
    const { enter, chip, chips } = await setup();
    enter("鍉");
    expect(chip("ADEZ")).toHaveLength(1);
    const badgeTexts = chips().flatMap((el) =>
      Array.from(el.querySelectorAll(".code-badge")).map((b) => b.textContent),
    );
    expect(badgeTexts).not.toContain("標準");
    expect(badgeTexts).toContain("簡碼");
    expect(badgeTexts).toContain("補充");
  });

  it("關於對話框顯示查蝦米（BCSapp）、資料來源與授權提醒，關閉後還原焦點", async () => {
    const { root } = await setup();
    const aboutBtn = root.querySelector<HTMLButtonElement>('[aria-label="關於與資料來源"]')!;
    aboutBtn.focus();
    aboutBtn.click();
    const dialog = document.querySelector<HTMLDialogElement>("dialog.about-dialog")!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("關於查蝦米（BCSapp）");
    expect(dialog.textContent).toContain("授權提醒");
    expect(dialog.textContent).toContain("行易有限公司");
    expect(dialog.textContent).toContain("Unihan");
    expect(dialog.textContent).toContain("Plangothic");

    dialog.querySelector<HTMLButtonElement>(".dialog-footer .btn")!.click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(aboutBtn);
  });

  it("設定 Popover 可切換 6 種主題與兩種注音排列，按 Escape 關閉並還原焦點", async () => {
    const { root, mock } = await setup();
    const settingsBtn = root.querySelector<HTMLButtonElement>('[aria-label="設定"]')!;
    const popover = root.querySelector<HTMLElement>('[data-testid="settings-popover"]')!;
    expect(popover.hidden).toBe(true);

    settingsBtn.focus();
    settingsBtn.click();
    expect(popover.hidden).toBe(false);

    const themeBtns = Array.from(popover.querySelectorAll<HTMLButtonElement>("[data-theme-id]"));
    expect(themeBtns).toHaveLength(6);
    for (const id of ["paper", "sky", "sage", "ink", "ocean", "forest"] as const) {
      const btn = popover.querySelector<HTMLButtonElement>(`[data-theme-id="${id}"]`)!;
      btn.click();
      expect(document.documentElement.getAttribute("data-theme")).toBe(id);
      expect(btn.getAttribute("aria-checked")).toBe("true");
      expect(mock.setTheme).toHaveBeenCalledWith(id);
    }

    const styleBtns = Array.from(popover.querySelectorAll<HTMLButtonElement>("[data-style-id]"));
    expect(styleBtns).toHaveLength(3);
    for (const style of ["flat", "neumorphic", "glass"] as const) {
      const btn = popover.querySelector<HTMLButtonElement>(`[data-style-id="${style}"]`)!;
      btn.click();
      expect(document.documentElement.getAttribute("data-style")).toBe(style);
      expect(btn.getAttribute("aria-checked")).toBe("true");
      expect(mock.setUiStyle).toHaveBeenCalledWith(style);
    }

    const daqianBtn = popover.querySelector<HTMLButtonElement>('[data-layout-id="daqian"]')!;
    daqianBtn.click();
    expect(mock.setZhuyinLayout).toHaveBeenCalledWith("daqian");
    expect(daqianBtn.getAttribute("aria-checked")).toBe("true");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(popover.hidden).toBe(true);
    expect(document.activeElement).toBe(settingsBtn);
  });

  it("可收放注音鍵盤支援雙排列切換、拼字選字查碼與主搜尋欄注音查詢", async () => {
    const { root, input, enter, chip } = await setup();
    const toggleBtn = root.querySelector<HTMLButtonElement>('[data-testid="zhuyin-toggle-button"]')!;
    const panel = root.querySelector<HTMLElement>("#zhuyin-keyboard")!;
    expect(panel.hidden).toBe(true);

    toggleBtn.click();
    expect(panel.hidden).toBe(false);
    expect(panel.dataset.layout).toBe("sequential");

    // 點按 ㄒ ㄧ ㄚ 出現候選字「蝦」並帶入查出 CFA
    const clickKey = (sym: string) =>
      panel.querySelector<HTMLButtonElement>(`.zk-key[data-symbol="${sym}"]`)!.click();
    clickKey("ㄒ");
    clickKey("ㄧ");
    clickKey("ㄚ");
    expect(panel.querySelector(".zk-preview")?.textContent).toBe("ㄒㄧㄚ");

    const xiaCand = Array.from(panel.querySelectorAll<HTMLButtonElement>(".zk-cand")).find(
      (b) => b.textContent === "蝦",
    )!;
    expect(xiaCand).toBeDefined();
    xiaCand.click();
    expect(input.value).toBe("蝦");
    expect(chip("CFA")).toHaveLength(1);
    expect(chip("COX")).toHaveLength(1);
    expect(chip("COFU")).toHaveLength(1);

    // 切換至標準大千排列
    root.querySelector<HTMLButtonElement>('[aria-label="設定"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-layout-id="daqian"]')!.click();
    expect(panel.dataset.layout).toBe("daqian");
    expect(panel.querySelectorAll(".zk-cols-11")).toHaveLength(1);

    // 主搜尋欄直接輸入注音查同音字
    enter("ㄨˇ");
    expect(root.textContent).toContain("找到");
    expect(root.textContent).toContain("注音「ㄨˇ」");
    expect(root.textContent).toContain("嘸");
  });

  it("剪貼簿整合：突顯、回前景更新、截斷 200 字與錯誤提示", async () => {
    let text: string | null = "對";
    let fail = false;
    const { root, input, pasteBtn, noteTarget, mock } = await setup({
      clipboard: async () => {
        if (fail) throw new Error("denied");
        return text;
      },
    });
    expect(pasteBtn.classList.contains("is-ready")).toBe(true);
    pasteBtn.click();
    await flush();
    expect(noteTarget("對")?.textContent).toBe("对");

    text = "字".repeat(250);
    mock.triggerFocus();
    await flush();
    pasteBtn.click();
    await flush();
    expect(input.value).toBe("字".repeat(200));
    expect(root.querySelector(".toast")?.textContent).toBe(
      "已貼上剪貼簿文字（只取前 200 個字）",
    );

    text = " \n\t ";
    mock.triggerFocus();
    await flush();
    expect(pasteBtn.classList.contains("is-ready")).toBe(false);

    fail = true;
    pasteBtn.click();
    await flush();
    expect(root.querySelector(".toast")?.textContent).toBe("無法讀取剪貼簿");
  });

  it("資料載入失敗時顯示常駐 role=alert 與重試鈕", async () => {
    const { root } = await setup({ failRepo: true });
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("資料載入失敗");
    expect(alert?.textContent).toContain("重試");
  });

  it("IME 組字中按 Escape 不清空查詢也不隱藏 Tray 視窗", async () => {
    const { input, enter, mock } = await setup({ mode: "tray" });
    enter("嘸");
    const composingEsc = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composingEsc, "isComposing", { value: true });
    document.dispatchEvent(composingEsc);
    expect(input.value).toBe("嘸");
    expect(mock.hideTray).not.toHaveBeenCalled();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(input.value).toBe("");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(mock.hideTray).toHaveBeenCalledTimes(1);
  });

  it("Tray 模式顯示釘選與彈出獨立視窗按鈕，Standalone 模式隱藏", async () => {
    const tray = await setup({ mode: "tray" });
    const pinBtn = tray.root.querySelector<HTMLButtonElement>('[aria-label="釘選視窗"]')!;
    const popoutBtn = tray.root.querySelector<HTMLButtonElement>('[aria-label="在獨立視窗開啟"]')!;
    pinBtn.click();
    await flush();
    expect(tray.mock.setPinned).toHaveBeenCalledWith(true);

    tray.enter("OVFF");
    popoutBtn.click();
    expect(tray.mock.openStandalone).toHaveBeenCalledWith("OVFF");

    activeApp?.destroy();
    activeApp = null;

    const standalone = await setup({ mode: "standalone" });
    expect(standalone.root.querySelector('[aria-label="釘選視窗"]')).toBeNull();
    standalone.mock.triggerSetQuery("蝦");
    expect(standalone.input.value).toBe("蝦");
    expect(standalone.chip("CFA")).toHaveLength(1);
  });

  it("跨視窗偏好同步會即時更新主題、注音排列與收藏", async () => {
    const { root, mock } = await setup({ mode: "standalone" });
    mock.triggerPrefsChanged({ theme: "ocean", zhuyinLayout: "daqian", favorites: ["嘸"] });
    expect(document.documentElement.getAttribute("data-theme")).toBe("ocean");
    root.querySelector<HTMLButtonElement>('[data-testid="zhuyin-toggle-button"]')!.click();
    expect(root.querySelector("#zhuyin-keyboard")?.getAttribute("data-layout")).toBe("daqian");
    expect(root.textContent).toContain("常忘字收藏（1）");
    expect(root.textContent).toContain("嘸");
  });

  it("點擊大字複製、點擊對照字與注音徽章跳轉查詢", async () => {
    const writeClipboard = vi.fn(async () => {});
    const { root, input, enter, chip, noteTarget } = await setup({ writeClipboard });
    enter("嘸");

    root.querySelector<HTMLButtonElement>("button.glyph-box")!.click();
    await flush();
    expect(writeClipboard).toHaveBeenCalledWith("嘸");
    expect(root.querySelector(".toast")?.textContent).toBe("已複製「嘸」");

    (noteTarget("嘸") as HTMLButtonElement).click();
    expect(input.value).toBe("呒");
    expect(chip("OVFF")).toHaveLength(1);

    root.querySelector<HTMLButtonElement>("button.zhuyin-pill")!.click();
    expect(input.value).toBe("ㄇˊ");
    expect(root.textContent).toContain("找到");
  });

  it("收藏星號、首頁紀錄架與清除紀錄、抽考收藏跳轉", async () => {
    const { root, input, enter } = await setup();
    enter("嘸");
    root.querySelector<HTMLButtonElement>('[data-testid="fav-嘸"]')!.click();
    expect(root.querySelector('[data-testid="fav-嘸"]')?.getAttribute("aria-pressed")).toBe("true");

    // 清除搜尋回到首頁，顯示收藏與折疊說明
    root.querySelector<HTMLButtonElement>('[aria-label="清除"]')!.click();
    expect(root.textContent).toContain("常忘字收藏（1）");
    expect(root.querySelector("details.guide-disclosure")?.hasAttribute("open")).toBe(false);

    // 透過範例帶入紀錄並清除
    root.querySelector<HTMLButtonElement>(".example-chip")!.click();
    root.querySelector<HTMLButtonElement>('[aria-label="清除"]')!.click();
    expect(root.textContent).toContain("最近查詢");
    Array.from(root.querySelectorAll<HTMLButtonElement>(".mini-link-btn"))
      .find((b) => b.textContent === "清空")!
      .click();
    expect(root.textContent).not.toContain("最近查詢");

    // 點「抽考收藏」切至抽考且題庫為常忘字收藏
    Array.from(root.querySelectorAll<HTMLButtonElement>(".mini-link-btn"))
      .find((b) => b.textContent === "抽考收藏")!
      .click();
    const quizTab = root.querySelector<HTMLButtonElement>('[data-tab="quiz"]')!;
    expect(quizTab.getAttribute("aria-selected")).toBe("true");
    const favSourceBtn = Array.from(root.querySelectorAll<HTMLButtonElement>(".sub-tab")).find(
      (b) => b.textContent === "常忘字收藏",
    )!;
    expect(favSourceBtn.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".quiz-glyph")?.textContent).toBe("嘸");
    expect(input.value).toBe("");
  });

  it("自動剪貼簿秒查預設關閉，開啟後 ≤ 12 字自動查詢且超過忽略", async () => {
    let clip = "蝦";
    const { root, input, mock } = await setup({
      mode: "tray",
      clipboard: async () => clip,
    });
    expect(input.value).toBe("");

    // 開啟自動秒查
    root.querySelector<HTMLButtonElement>('[aria-label="設定"]')!.click();
    const toggle = root.querySelector<HTMLInputElement>('[data-testid="auto-clipboard-toggle"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    expect(mock.setAutoClipboard).toHaveBeenCalledWith(true);

    mock.triggerFocus();
    await flush();
    expect(input.value).toBe("蝦");

    clip = "這是一段超過十二個字元的長文字測試內容";
    mock.triggerFocus();
    await flush();
    expect(input.value).toBe("蝦");
  });

  it("字根與抽考分頁支援篩選、一碼／兩碼表、漸進提示與答題判定", async () => {
    const { root, mock } = await setup({ mode: "tray" });
    mock.setFavorites(["嘸"]);
    mock.triggerPrefsChanged({ favorites: ["嘸"] });

    // 字根分頁
    root.querySelector<HTMLButtonElement>('[data-tab="roots"]')!.click();
    expect(root.querySelectorAll(".root-card")).toHaveLength(26);
    const filter = root.querySelector<HTMLInputElement>(".roots-filter")!;
    filter.value = "W";
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    expect(root.querySelectorAll(".root-card")).toHaveLength(1);

    Array.from(root.querySelectorAll<HTMLButtonElement>(".sub-tab"))
      .find((b) => b.textContent === "一碼／兩碼簡碼表")!
      .click();
    expect(root.querySelectorAll(".short-cell")).toHaveLength(26);

    // 抽考分頁：先切到常忘字收藏（「嘸」）
    root.querySelector<HTMLButtonElement>('[data-tab="quiz"]')!.click();
    Array.from(root.querySelectorAll<HTMLButtonElement>(".sub-tab"))
      .find((b) => b.textContent === "常忘字收藏")!
      .click();
    expect(root.querySelector(".quiz-glyph")?.textContent).toBe("嘸");

    const hintBtn = Array.from(root.querySelectorAll<HTMLButtonElement>(".quiz-actions .btn")).find(
      (b) => b.textContent === "提示首碼",
    )!;
    hintBtn.click();
    expect(root.querySelector(".quiz-hint")?.textContent).toContain("O··");

    const qInput = root.querySelector<HTMLInputElement>(".quiz-input")!;
    qInput.value = "ogl";
    root.querySelector<HTMLFormElement>(".quiz-form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    expect(root.querySelector(".quiz-feedback")?.textContent).toContain("答對了");
    expect(root.querySelector(".quiz-feedback")?.textContent).toContain("簡碼");

    // Tray 重新顯示自動切回查碼分頁
    mock.triggerFocus();
    expect(root.querySelector('[data-tab="lookup"]')?.getAttribute("aria-selected")).toBe("true");
  });
});
