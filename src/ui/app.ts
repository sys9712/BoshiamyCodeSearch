import type { DataRepository } from "../core/dataset";
import { getFastestCode, normalizeClipboardText, SearchService } from "../core/search";
import type { MetaData } from "../core/types";
import {
  exportFavoritesJson,
  parseFavoritesJson,
  type PlatformBridge,
  type StoredPreferences,
  type ThemeId,
  type UiStyle,
  type ZhuyinLayout,
} from "../platform/bridge";
import { createIcon } from "./icons";
import { createQuizView } from "./quiz_view";
import {
  renderAboutDialog,
  renderCharacterCard,
  renderCodeResultTile,
  renderHomeShelf,
  renderNoCodeMatch,
  renderNoGenericMatch,
  renderNoZhuyinMatch,
  renderWelcome,
  type RenderCallbacks,
} from "./render";
import { createRootsView } from "./roots_view";
import { createZhuyinKeyboard } from "./zhuyin_keyboard";

const EXAMPLES = ["嘸蝦米", "OVFF", "O?F", "'蝦", "對", "あ", "𠀀"];
const CODE_PAGE_SIZE = 50;
const CLIPBOARD_LIMIT = 200;
const AUTO_CLIPBOARD_MAX = 12;
const HISTORY_LIMIT = 12;

type AppTab = "lookup" | "roots" | "quiz";

interface ThemeMeta {
  id: ThemeId;
  name: string;
  mode: "淺" | "暗";
  swatchBg: string;
  swatchAccent: string;
}

export const THEMES: readonly ThemeMeta[] = [
  { id: "paper", name: "暖紙", mode: "淺", swatchBg: "#faf8f5", swatchAccent: "#b45309" },
  { id: "sky", name: "晴藍", mode: "淺", swatchBg: "#f3f7fc", swatchAccent: "#1d4ed8" },
  { id: "sage", name: "竹青", mode: "淺", swatchBg: "#f3f7f4", swatchAccent: "#0f766e" },
  { id: "ink", name: "墨硯", mode: "暗", swatchBg: "#141210", swatchAccent: "#f59e0b" },
  { id: "ocean", name: "夜海", mode: "暗", swatchBg: "#0f172a", swatchAccent: "#38bdf8" },
  { id: "forest", name: "松夜", mode: "暗", swatchBg: "#0f1814", swatchAccent: "#34d399" },
];

export const UI_STYLES: ReadonlyArray<{ id: UiStyle; label: string }> = [
  { id: "flat", label: "標準" },
  { id: "neumorphic", label: "柔光" },
  { id: "glass", label: "玻璃" },
];

const ZHUYIN_LAYOUTS: ReadonlyArray<{ id: ZhuyinLayout; label: string; hint: string }> = [
  { id: "sequential", label: "順序分區", hint: "ㄅㄆㄇㄈ" },
  { id: "daqian", label: "標準大千", hint: "ㄅㄉˇˋ" },
];

const SHORTCUT_OPTIONS = [
  { value: "", label: "停用" },
  { value: "Alt+Shift+B", label: "Alt+Shift+B" },
  { value: "Ctrl+Alt+B", label: "Ctrl+Alt+B" },
  { value: "Ctrl+Shift+Space", label: "Ctrl+Shift+Space" },
];

export interface MountOptions {
  repository: DataRepository;
  platform: PlatformBridge;
}

export interface MountedApp {
  destroy(): void;
}

function resolveInitialTheme(pref: ThemeId | "system"): ThemeId {
  if (pref !== "system") return pref;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "ink" : "paper";
}

export function mountApp(root: HTMLElement, options: MountOptions): MountedApp {
  const { repository, platform } = options;
  document.body.dataset.mode = platform.mode;

  let activeTab: AppTab = "lookup";
  let query = "";
  let resultLimit = CODE_PAGE_SIZE;
  let search: SearchService | null = null;
  let meta: MetaData | null = null;
  let loadError: string | null = null;
  let loading = true;
  let pinned = false;
  let hasClipboard = false;
  let lastAutoClipboard = "";
  let refreshingClipboard = false;
  let keyboardOpen = false;
  let settingsOpen = false;
  let toastTimer: number | undefined;
  let historyTimer: number | undefined;

  let currentTheme: ThemeId = resolveInitialTheme(platform.getTheme());
  let currentUiStyle: UiStyle = platform.getUiStyle();
  let zhuyinLayout: ZhuyinLayout = platform.getZhuyinLayout();
  let autoClipboard: boolean = platform.getAutoClipboard();
  let globalShortcut: string = platform.getGlobalShortcut();
  let favorites: string[] = platform.getFavorites();
  let history: string[] = platform.getHistory();

  let aboutDialog: HTMLDialogElement | null = null;
  let lastOpener: HTMLElement | null = null;
  let destroyed = false;

  // Shell
  root.replaceChildren();
  const shell = document.createElement("div");
  shell.className = "app-shell";

  // Header
  const header = document.createElement("header");
  header.className = "app-header";

  const brand = document.createElement("div");
  brand.className = "brand";
  const brandImg = document.createElement("img");
  brandImg.className = "brand-icon";
  brandImg.src = "./icon.png";
  brandImg.alt = "";
  brandImg.setAttribute("aria-hidden", "true");
  const brandTitle = document.createElement("h1");
  brandTitle.className = "brand-title";
  brandTitle.textContent = "查蝦米";
  brand.append(brandImg, brandTitle);

  // Main tabs
  const navTabs = document.createElement("nav");
  navTabs.className = "nav-tabs";
  navTabs.setAttribute("role", "tablist");
  navTabs.setAttribute("aria-label", "功能分頁");
  const tabBtns = new Map<AppTab, HTMLButtonElement>();
  for (const [id, label] of [
    ["lookup", "查碼"],
    ["roots", "字根"],
    ["quiz", "抽考"],
  ] as const) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nav-tab";
    btn.setAttribute("role", "tab");
    btn.dataset.tab = id;
    btn.textContent = label;
    btn.addEventListener("click", () => switchTab(id));
    tabBtns.set(id, btn);
    navTabs.appendChild(btn);
  }

  const actions = document.createElement("div");
  actions.className = "header-actions";

  let pinBtn: HTMLButtonElement | null = null;
  if (platform.capabilities.canPin) {
    pinBtn = document.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "icon-btn";
    pinBtn.setAttribute("aria-pressed", "false");
    pinBtn.setAttribute("aria-label", "釘選視窗");
    pinBtn.title = "釘選視窗（失去焦點不自動隱藏）";
    pinBtn.appendChild(createIcon("pin"));
    pinBtn.addEventListener("click", async () => {
      pinned = !pinned;
      pinBtn!.setAttribute("aria-pressed", String(pinned));
      await platform.setPinned(pinned);
      showToast(pinned ? "已釘選視窗" : "已取消釘選");
    });
    actions.appendChild(pinBtn);
  }

  if (platform.capabilities.canPopout) {
    const popoutBtn = document.createElement("button");
    popoutBtn.type = "button";
    popoutBtn.className = "icon-btn";
    popoutBtn.setAttribute("aria-label", "在獨立視窗開啟");
    popoutBtn.title = "在獨立視窗開啟";
    popoutBtn.appendChild(createIcon("popout"));
    popoutBtn.addEventListener("click", () => {
      platform.openStandalone(query);
    });
    actions.appendChild(popoutBtn);
  }

  // Settings popover
  const settingsWrap = document.createElement("div");
  settingsWrap.className = "settings-wrap";

  const settingsBtn = document.createElement("button");
  settingsBtn.type = "button";
  settingsBtn.className = "icon-btn";
  settingsBtn.setAttribute("aria-label", "設定");
  settingsBtn.setAttribute("aria-expanded", "false");
  settingsBtn.setAttribute("aria-controls", "settings-popover");
  settingsBtn.title = "設定";
  settingsBtn.appendChild(createIcon("settings"));

  const settingsPopover = document.createElement("div");
  settingsPopover.id = "settings-popover";
  settingsPopover.className = "settings-popover";
  settingsPopover.dataset.testid = "settings-popover";
  settingsPopover.hidden = true;

  const mkHeading = (text: string, id?: string) => {
    const h = document.createElement("div");
    h.className = "settings-heading";
    if (id) h.id = id;
    h.textContent = text;
    return h;
  };

  // Theme selector
  const themeGrid = document.createElement("div");
  themeGrid.className = "theme-grid";
  themeGrid.setAttribute("role", "radiogroup");
  themeGrid.setAttribute("aria-labelledby", "theme-group-label");
  const themeButtons = new Map<ThemeId, HTMLButtonElement>();
  for (const t of THEMES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "theme-option";
    btn.setAttribute("role", "radio");
    btn.dataset.themeId = t.id;
    const swatch = document.createElement("span");
    swatch.className = "theme-swatch";
    swatch.setAttribute("aria-hidden", "true");
    swatch.style.background = `linear-gradient(135deg, ${t.swatchBg} 50%, ${t.swatchAccent} 50%)`;
    const metaWrap = document.createElement("span");
    metaWrap.className = "theme-meta";
    const nameEl = document.createElement("span");
    nameEl.className = "theme-name";
    nameEl.textContent = t.name;
    const modeEl = document.createElement("span");
    modeEl.className = "theme-mode-tag";
    modeEl.textContent = t.mode;
    metaWrap.append(nameEl, modeEl);
    const check = createIcon("check");
    check.classList.add("theme-check");
    btn.append(swatch, metaWrap, check);
    btn.addEventListener("click", () => {
      applyTheme(t.id);
      platform.setTheme(t.id);
    });
    themeButtons.set(t.id, btn);
    themeGrid.appendChild(btn);
  }

  // UI style selector (flat / neumorphic / glass)
  const styleGroup = document.createElement("div");
  styleGroup.className = "style-options";
  styleGroup.setAttribute("role", "radiogroup");
  styleGroup.setAttribute("aria-labelledby", "style-group-label");
  const styleButtons = new Map<UiStyle, HTMLButtonElement>();
  for (const s of UI_STYLES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "style-option";
    btn.setAttribute("role", "radio");
    btn.dataset.styleId = s.id;
    btn.textContent = s.label;
    btn.addEventListener("click", () => {
      applyUiStyle(s.id);
      platform.setUiStyle(s.id);
    });
    styleButtons.set(s.id, btn);
    styleGroup.appendChild(btn);
  }

  // Zhuyin layout selector
  const layoutGroup = document.createElement("div");
  layoutGroup.className = "layout-options";
  layoutGroup.setAttribute("role", "radiogroup");
  layoutGroup.setAttribute("aria-labelledby", "layout-group-label");
  const layoutButtons = new Map<ZhuyinLayout, HTMLButtonElement>();
  for (const item of ZHUYIN_LAYOUTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "layout-option";
    btn.setAttribute("role", "radio");
    btn.dataset.layoutId = item.id;
    const titleSpan = document.createElement("span");
    titleSpan.className = "layout-name";
    titleSpan.textContent = item.label;
    const hintSpan = document.createElement("span");
    hintSpan.className = "layout-hint";
    hintSpan.textContent = item.hint;
    btn.append(titleSpan, hintSpan);
    btn.addEventListener("click", () => {
      applyZhuyinLayout(item.id);
      platform.setZhuyinLayout(item.id);
    });
    layoutButtons.set(item.id, btn);
    layoutGroup.appendChild(btn);
  }

  // Auto-clipboard toggle
  const autoClipRow = document.createElement("label");
  autoClipRow.className = "setting-toggle";
  const autoClipText = document.createElement("span");
  autoClipText.textContent = "剪貼簿自動秒查（≤ 12 字）";
  const autoClipInput = document.createElement("input");
  autoClipInput.type = "checkbox";
  autoClipInput.checked = autoClipboard;
  autoClipInput.dataset.testid = "auto-clipboard-toggle";
  autoClipInput.addEventListener("change", () => {
    autoClipboard = autoClipInput.checked;
    platform.setAutoClipboard(autoClipboard);
  });
  autoClipRow.append(autoClipText, autoClipInput);

  settingsPopover.append(
    mkHeading("外觀主題", "theme-group-label"),
    themeGrid,
    mkHeading("介面質感", "style-group-label"),
    styleGroup,
    mkHeading("注音鍵盤排列", "layout-group-label"),
    layoutGroup,
    mkHeading("便利功能"),
    autoClipRow,
  );

  // Desktop-only global shortcut + autostart
  const shortcutSelect = document.createElement("select");
  shortcutSelect.className = "setting-select";
  shortcutSelect.setAttribute("aria-label", "全域喚出快捷鍵");
  for (const opt of SHORTCUT_OPTIONS) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    shortcutSelect.appendChild(o);
  }
  const shortcutHint = document.createElement("p");
  shortcutHint.className = "setting-note";
  shortcutHint.hidden = true;

  if (platform.capabilities.canGlobalShortcut) {
    const scRow = document.createElement("div");
    scRow.className = "setting-field";
    const scLabel = document.createElement("span");
    scLabel.className = "setting-label";
    scLabel.textContent = "全域喚出快捷鍵";
    scRow.append(scLabel, shortcutSelect);
    shortcutSelect.value = globalShortcut;
    shortcutSelect.addEventListener("change", async () => {
      globalShortcut = shortcutSelect.value;
      const res = await platform.setGlobalShortcut(globalShortcut);
      if (res.ok) {
        shortcutHint.hidden = true;
        showToast(globalShortcut ? `已設定快捷鍵 ${globalShortcut}` : "已停用全域快捷鍵");
      } else {
        shortcutHint.hidden = false;
        shortcutHint.textContent = "此桌面環境無法直接抓取快捷鍵，請於系統設定綁定 bcsapp --tray";
      }
    });
    settingsPopover.append(scRow, shortcutHint);

    const waylandBtn = document.createElement("button");
    waylandBtn.type = "button";
    waylandBtn.className = "btn mini-btn";
    waylandBtn.textContent = "複製 Wayland 啟動指令";
    waylandBtn.addEventListener("click", () => handleCopy("bcsapp --tray", "已複製「bcsapp --tray」"));
    settingsPopover.appendChild(waylandBtn);
  }

  const autostartInput = document.createElement("input");
  autostartInput.type = "checkbox";
  if (platform.capabilities.canAutostart) {
    const asRow = document.createElement("label");
    asRow.className = "setting-toggle";
    const asText = document.createElement("span");
    asText.textContent = "開機自動常駐系統列";
    autostartInput.addEventListener("change", async () => {
      try {
        const enabled = await platform.setAutostart(autostartInput.checked);
        autostartInput.checked = enabled;
        showToast(enabled ? "已開啟開機自動啟動" : "已關閉開機自動啟動");
      } catch {
        autostartInput.checked = !autostartInput.checked;
        showToast("無法變更開機啟動設定");
      }
    });
    asRow.append(asText, autostartInput);
    settingsPopover.appendChild(asRow);
  }

  // Favorites backup (Export / Import JSON)
  const backupRow = document.createElement("div");
  backupRow.className = "backup-row";
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "btn mini-btn";
  exportBtn.append(createIcon("download"), document.createTextNode("匯出收藏"));
  exportBtn.addEventListener("click", () => {
    const json = exportFavoritesJson(favorites);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bcsapp-favorites.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已匯出 ${favorites.length} 筆收藏`);
  });

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "application/json,.json";
  fileInput.hidden = true;
  fileInput.dataset.testid = "import-favorites-input";
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const imported = parseFavoritesJson(await file.text());
      const merged = Array.from(new Set([...favorites, ...imported]));
      updateFavorites(merged);
      showToast(`已匯入 ${imported.length} 筆收藏（共 ${merged.length} 筆）`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "匯入失敗");
    }
  });

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "btn mini-btn";
  importBtn.append(createIcon("upload"), document.createTextNode("匯入收藏"));
  importBtn.addEventListener("click", () => fileInput.click());

  backupRow.append(exportBtn, importBtn, fileInput);
  settingsPopover.append(mkHeading("常忘字收藏備份"), backupRow);
  settingsWrap.append(settingsBtn, settingsPopover);

  const aboutBtn = document.createElement("button");
  aboutBtn.type = "button";
  aboutBtn.className = "icon-btn";
  aboutBtn.setAttribute("aria-label", "關於與資料來源");
  aboutBtn.title = "關於與資料來源";
  aboutBtn.appendChild(createIcon("info"));
  aboutBtn.addEventListener("click", () => {
    setSettingsOpen(false);
    lastOpener = aboutBtn;
    if (!aboutDialog) {
      aboutDialog = renderAboutDialog(meta);
      aboutDialog.addEventListener("close", () => lastOpener?.focus());
      document.body.appendChild(aboutDialog);
    }
    aboutDialog.showModal();
  });

  actions.append(settingsWrap, aboutBtn);
  header.append(brand, navTabs, actions);

  // Lookup view
  const lookupPane = document.createElement("div");
  lookupPane.className = "tab-pane";
  lookupPane.setAttribute("role", "tabpanel");

  const searchSection = document.createElement("section");
  searchSection.className = "search-section";

  const label = document.createElement("label");
  label.htmlFor = "lookup-input";
  label.className = "sr-only";
  label.textContent = "輸入漢字、注音、拼音或字碼";

  const searchBox = document.createElement("div");
  searchBox.className = "search-box";

  const prefix = document.createElement("span");
  prefix.className = "search-prefix";
  prefix.appendChild(createIcon("search"));

  const input = document.createElement("input");
  input.id = "lookup-input";
  input.type = "search";
  input.className = "search-input";
  input.placeholder = "輸入漢字、注音、'拼音或字碼";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.autofocus = true;

  const suffix = document.createElement("div");
  suffix.className = "search-suffix";

  const zhuyinBtn = document.createElement("button");
  zhuyinBtn.type = "button";
  zhuyinBtn.className = "icon-btn zhuyin-toggle";
  zhuyinBtn.dataset.testid = "zhuyin-toggle-button";
  zhuyinBtn.setAttribute("aria-label", "注音鍵盤");
  zhuyinBtn.setAttribute("aria-expanded", "false");
  zhuyinBtn.setAttribute("aria-controls", "zhuyin-keyboard");
  zhuyinBtn.title = "展開／收合注音鍵盤";
  zhuyinBtn.textContent = "ㄅ";

  const pasteBtn = document.createElement("button");
  pasteBtn.type = "button";
  pasteBtn.className = "icon-btn";
  pasteBtn.dataset.testid = "paste-clipboard-button";
  pasteBtn.setAttribute("aria-label", "貼上剪貼簿文字");
  pasteBtn.title = "貼上剪貼簿文字";
  pasteBtn.appendChild(createIcon("paste"));

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "icon-btn";
  clearBtn.setAttribute("aria-label", "清除");
  clearBtn.title = "清除";
  clearBtn.hidden = true;
  clearBtn.appendChild(createIcon("clear"));

  suffix.append(zhuyinBtn, pasteBtn, clearBtn);
  searchBox.append(prefix, input, suffix);

  const examplesRow = document.createElement("div");
  examplesRow.className = "examples-row";
  const examplesLabel = document.createElement("span");
  examplesLabel.className = "examples-label";
  examplesLabel.textContent = "試試：";
  examplesRow.appendChild(examplesLabel);
  for (const example of EXAMPLES) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "example-chip";
    chip.textContent = example;
    chip.addEventListener("click", () => {
      setQuery(example, true);
      input.focus();
    });
    examplesRow.appendChild(chip);
  }

  const zhuyinKeyboard = createZhuyinKeyboard({
    getLayout: () => zhuyinLayout,
    lookupCandidates: (z, limit) => (search ? search.lookupZhuyin(z, limit) : null),
    onPickChar: (ch) => {
      setQuery(`${query}${ch}`, true);
      input.focus();
    },
    onLookupAll: (z) => {
      setQuery(z, true);
      input.focus();
    },
  });

  searchSection.append(label, searchBox, examplesRow, zhuyinKeyboard.element);

  const resultsArea = document.createElement("main");
  resultsArea.className = "results-area";
  resultsArea.setAttribute("aria-live", "polite");

  lookupPane.append(searchSection, resultsArea);

  // Roots & Quiz views
  const rootsView = createRootsView({
    getShortCodes: (len, key) => (search ? search.getShortCodeTable(len, key) : []),
    onLookup: (q) => {
      switchTab("lookup");
      setQuery(q, true);
      input.focus();
    },
  });
  rootsView.element.hidden = true;

  const quizView = createQuizView({
    getPool: (src) => {
      if (!search) return [];
      if (src === "favorites") {
        return favorites
          .map((ch) => search!.lookupCharacter(ch))
          .filter((e): e is NonNullable<typeof e> => e !== null);
      }
      return search.getCommonQuizChars(src === "short2");
    },
    isFavorite: (ch) => favorites.includes(ch),
    onToggleFavorite: (ch) => toggleFavorite(ch),
    onLookup: (ch) => {
      switchTab("lookup");
      setQuery(ch, true);
      input.focus();
    },
  });
  quizView.element.hidden = true;

  // Toast
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.setAttribute("aria-atomic", "true");

  shell.append(header, lookupPane, rootsView.element, quizView.element);
  root.append(shell, toast);

  // State mutators
  const applyTheme = (id: ThemeId) => {
    currentTheme = id;
    document.documentElement.setAttribute("data-theme", id);
    for (const [btnId, btn] of themeButtons.entries()) {
      const checked = btnId === id;
      btn.setAttribute("aria-checked", String(checked));
      btn.classList.toggle("is-selected", checked);
    }
  };

  const applyUiStyle = (style: UiStyle) => {
    currentUiStyle = style;
    document.documentElement.setAttribute("data-style", style);
    for (const [btnId, btn] of styleButtons.entries()) {
      const checked = btnId === style;
      btn.setAttribute("aria-checked", String(checked));
      btn.classList.toggle("is-selected", checked);
    }
  };

  const applyZhuyinLayout = (layout: ZhuyinLayout) => {
    zhuyinLayout = layout;
    for (const [btnId, btn] of layoutButtons.entries()) {
      const checked = btnId === layout;
      btn.setAttribute("aria-checked", String(checked));
      btn.classList.toggle("is-selected", checked);
    }
    zhuyinKeyboard.refresh();
  };

  const switchTab = (tab: AppTab) => {
    activeTab = tab;
    for (const [id, btn] of tabBtns.entries()) {
      const active = id === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    lookupPane.hidden = tab !== "lookup";
    rootsView.element.hidden = tab !== "roots";
    quizView.element.hidden = tab !== "quiz";
    if (tab === "roots") rootsView.refresh();
    if (tab === "quiz") quizView.refresh();
    if (tab === "lookup") renderResults();
  };

  const setSettingsOpen = (open: boolean, restoreFocus = false) => {
    settingsOpen = open;
    settingsPopover.hidden = !open;
    settingsBtn.setAttribute("aria-expanded", String(open));
    settingsBtn.setAttribute("aria-pressed", String(open));
    if (!open && restoreFocus) settingsBtn.focus();
  };

  const setKeyboardOpen = (open: boolean) => {
    keyboardOpen = open;
    zhuyinBtn.setAttribute("aria-expanded", String(open));
    zhuyinBtn.setAttribute("aria-pressed", String(open));
    zhuyinKeyboard.setOpen(open);
  };

  const showToast = (message: string) => {
    toast.textContent = message;
    toast.classList.add("is-visible");
    if (toastTimer !== undefined) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2500);
  };

  const handleCopy = async (text: string, message: string) => {
    try {
      await platform.writeClipboard(text);
      showToast(message);
    } catch {
      showToast("無法寫入剪貼簿");
    }
  };

  const updateFavorites = (next: string[]) => {
    favorites = next;
    platform.setFavorites(favorites);
    if (activeTab === "lookup") renderResults();
    if (activeTab === "quiz") quizView.refresh();
  };

  const toggleFavorite = (ch: string) => {
    const exists = favorites.includes(ch);
    const next = exists ? favorites.filter((x) => x !== ch) : [ch, ...favorites];
    updateFavorites(next);
    showToast(exists ? `已移除「${ch}」收藏` : `已收藏「${ch}」`);
  };

  const recordHistory = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || cleaned.length > 24) return;
    const next = [cleaned, ...history.filter((x) => x !== cleaned)].slice(0, HISTORY_LIMIT);
    history = next;
    platform.setHistory(next);
  };

  const scheduleHistory = (raw: string) => {
    if (historyTimer !== undefined) window.clearTimeout(historyTimer);
    const cleaned = raw.trim();
    if (!cleaned) return;
    historyTimer = window.setTimeout(() => recordHistory(cleaned), 900);
  };

  const renderCallbacks: RenderCallbacks = {
    onCopy: handleCopy,
    onLookup: (q) => {
      switchTab("lookup");
      setQuery(q, true);
      input.focus();
    },
    isFavorite: (ch) => favorites.includes(ch),
    onToggleFavorite: toggleFavorite,
  };

  const updateClipboardHighlight = (ready: boolean) => {
    hasClipboard = ready;
    pasteBtn.classList.toggle("is-ready", hasClipboard);
  };

  const refreshClipboardAvailability = async (allowAutoLookup = false) => {
    if (refreshingClipboard || destroyed) return;
    refreshingClipboard = true;
    try {
      const raw = await platform.readClipboard();
      if (destroyed) return;
      const normalized = normalizeClipboardText(raw, CLIPBOARD_LIMIT);
      updateClipboardHighlight(normalized !== null);
      if (allowAutoLookup && autoClipboard && normalized) {
        const len = Array.from(normalized.text).length;
        if (len >= 1 && len <= AUTO_CLIPBOARD_MAX && normalized.text !== lastAutoClipboard) {
          lastAutoClipboard = normalized.text;
          switchTab("lookup");
          setQuery(normalized.text, true);
        }
      }
    } catch {
      if (destroyed) return;
      updateClipboardHighlight(false);
    } finally {
      refreshingClipboard = false;
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const raw = await platform.readClipboard();
      if (destroyed) return;
      const normalized = normalizeClipboardText(raw, CLIPBOARD_LIMIT);
      if (!normalized) {
        updateClipboardHighlight(false);
        showToast("剪貼簿沒有可用的文字");
        return;
      }
      updateClipboardHighlight(true);
      setQuery(normalized.text, true);
      input.focus();
      if (normalized.truncated) {
        showToast(`已貼上剪貼簿文字（只取前 ${CLIPBOARD_LIMIT} 個字）`);
      }
    } catch {
      if (destroyed) return;
      updateClipboardHighlight(false);
      showToast("無法讀取剪貼簿");
    }
  };

  const setQuery = (value: string, saveHistory = false) => {
    input.value = value;
    query = value;
    resultLimit = CODE_PAGE_SIZE;
    clearBtn.hidden = value.length === 0;
    if (saveHistory && value.trim()) recordHistory(value);
    renderResults();
  };

  const renderLoadMore = () => {
    const wrap = document.createElement("div");
    wrap.className = "load-more-wrap";
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn";
    moreBtn.append(createIcon("chevronDown"), document.createTextNode("顯示更多"));
    moreBtn.addEventListener("click", () => {
      resultLimit += 100;
      renderResults();
    });
    wrap.appendChild(moreBtn);
    resultsArea.appendChild(wrap);
  };

  const renderEmptyLookup = () => {
    if (favorites.length === 0 && history.length === 0) {
      resultsArea.appendChild(renderWelcome());
      return;
    }
    const favItems = favorites.map((ch) => {
      const entry = search?.lookupCharacter(ch);
      return {
        char: ch,
        fastestCode: entry ? getFastestCode(entry.codes) : null,
      };
    });
    resultsArea.appendChild(
      renderHomeShelf({
        favorites: favItems,
        history,
        onLookup: (q) => {
          setQuery(q, true);
          input.focus();
        },
        onRemoveHistory: (q) => {
          history = history.filter((x) => x !== q);
          platform.setHistory(history);
          renderResults();
        },
        onClearHistory: () => {
          history = [];
          platform.setHistory([]);
          renderResults();
        },
        onStartFavQuiz: () => {
          quizView.setSource("favorites");
          switchTab("quiz");
        },
      }),
    );
  };

  const renderResults = () => {
    resultsArea.replaceChildren();

    if (loading) {
      const card = document.createElement("div");
      card.className = "card state-card";
      const p = document.createElement("p");
      p.className = "muted-note";
      p.textContent = "載入查碼資料中…";
      card.appendChild(p);
      resultsArea.appendChild(card);
      return;
    }

    if (loadError) {
      const card = document.createElement("div");
      card.className = "error-card";
      card.setAttribute("role", "alert");
      const title = document.createElement("h3");
      title.className = "tip-title";
      title.textContent = "資料載入失敗";
      const msg = document.createElement("p");
      msg.textContent = loadError;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn";
      retry.textContent = "重試";
      retry.addEventListener("click", () => {
        repository.reset();
        loadData();
      });
      card.append(createIcon("alert"), title, msg, retry);
      resultsArea.appendChild(card);
      return;
    }

    if (!search) return;

    const kind = search.classify(query);
    if (kind === "empty") {
      renderEmptyLookup();
      return;
    }

    if (kind === "characters") {
      const lookups = search.lookupCharacters(query);
      if (lookups.length === 0) {
        renderEmptyLookup();
        return;
      }
      for (const lookup of lookups) {
        resultsArea.appendChild(renderCharacterCard(lookup, renderCallbacks));
      }
      return;
    }

    if (kind === "zhuyin") {
      const result = search.lookupZhuyin(query, resultLimit);
      if (result.matches.length === 0) {
        resultsArea.appendChild(renderNoZhuyinMatch(result.displayQuery || query));
        return;
      }
      const summary = document.createElement("p");
      summary.className = "results-summary";
      summary.textContent = result.hasMore
        ? `找到 ${result.totalCharacters} 個注音「${result.displayQuery}」的字（顯示前 ${result.matches.length} 個）`
        : `找到 ${result.totalCharacters} 個注音「${result.displayQuery}」的字`;
      resultsArea.appendChild(summary);
      for (const entry of result.matches) {
        resultsArea.appendChild(
          renderCodeResultTile({ entry, matchedCodes: [] }, renderCallbacks),
        );
      }
      if (result.hasMore) renderLoadMore();
      return;
    }

    if (kind === "homophone") {
      const result = search.lookupHomophones(query, resultLimit);
      if (result.matches.length === 0) {
        resultsArea.appendChild(
          renderNoGenericMatch(
            `查無「${result.sourceChar || query}」的同音字`,
            "請在單引號後方輸入有讀音資料的漢字，例如 '蝦。",
          ),
        );
        return;
      }
      const summary = document.createElement("p");
      summary.className = "results-summary";
      const zy = result.zhuyins.join("、");
      summary.textContent = result.hasMore
        ? `「${result.sourceChar}」（${zy}）的同音字，共 ${result.totalCharacters} 字（顯示前 ${result.matches.length} 字）`
        : `「${result.sourceChar}」（${zy}）的同音字，共 ${result.totalCharacters} 字`;
      resultsArea.appendChild(summary);
      for (const entry of result.matches) {
        resultsArea.appendChild(
          renderCodeResultTile({ entry, matchedCodes: [] }, renderCallbacks),
        );
      }
      if (result.hasMore) renderLoadMore();
      return;
    }

    if (kind === "pinyin") {
      const result = search.lookupPinyin(query, resultLimit);
      if (result.matches.length === 0) {
        resultsArea.appendChild(
          renderNoGenericMatch(
            `查無拼音「${result.query}」的字`,
            "支援漢語與通用拼音＋可選聲調數字 1–5，例如 'xia、'wu3、'jhih1。",
          ),
        );
        return;
      }
      const summary = document.createElement("p");
      summary.className = "results-summary";
      summary.textContent = result.hasMore
        ? `找到 ${result.totalCharacters} 個拼音「${result.query}」的字（顯示前 ${result.matches.length} 個）`
        : `找到 ${result.totalCharacters} 個拼音「${result.query}」的字`;
      resultsArea.appendChild(summary);
      for (const entry of result.matches) {
        resultsArea.appendChild(
          renderCodeResultTile({ entry, matchedCodes: [] }, renderCallbacks),
        );
      }
      if (result.hasMore) renderLoadMore();
      return;
    }

    const result = search.lookupCode(query, resultLimit);
    if (result.matches.length === 0) {
      resultsArea.appendChild(renderNoCodeMatch(result.query));
      return;
    }

    const summary = document.createElement("p");
    summary.className = "results-summary";
    summary.textContent = result.hasMore
      ? `找到 ${result.totalCharacters} 個符合「${result.query}」的字（顯示前 ${result.matches.length} 個）`
      : `找到 ${result.totalCharacters} 個符合「${result.query}」的字`;
    resultsArea.appendChild(summary);

    for (const match of result.matches) {
      resultsArea.appendChild(renderCodeResultTile(match, renderCallbacks));
    }
    if (result.hasMore) renderLoadMore();
  };

  const applySyncedPreferences = (prefs: StoredPreferences) => {
    if (prefs.theme && prefs.theme !== currentTheme) applyTheme(prefs.theme);
    if (prefs.uiStyle && prefs.uiStyle !== currentUiStyle) applyUiStyle(prefs.uiStyle);
    if (prefs.zhuyinLayout && prefs.zhuyinLayout !== zhuyinLayout) {
      applyZhuyinLayout(prefs.zhuyinLayout);
    }
    if (typeof prefs.autoClipboard === "boolean") {
      autoClipboard = prefs.autoClipboard;
      autoClipInput.checked = autoClipboard;
    }
    if (typeof prefs.globalShortcut === "string") {
      globalShortcut = prefs.globalShortcut;
      shortcutSelect.value = globalShortcut;
    }
    if (Array.isArray(prefs.favorites)) {
      favorites = prefs.favorites;
      if (activeTab === "lookup") renderResults();
      if (activeTab === "quiz") quizView.refresh();
    }
    if (Array.isArray(prefs.history)) {
      history = prefs.history;
      if (activeTab === "lookup" && query.trim() === "") renderResults();
    }
  };

  const loadData = async () => {
    loading = true;
    loadError = null;
    search = null;
    resultLimit = CODE_PAGE_SIZE;
    renderResults();
    try {
      const [dataset, readings, loadedMeta] = await Promise.all([
        repository.loadDataset(),
        repository.loadReadings(),
        repository.loadMeta().catch(() => null),
      ]);
      if (destroyed) return;
      search = new SearchService(dataset, readings);
      meta = loadedMeta;
      if (aboutDialog) {
        aboutDialog.remove();
        aboutDialog = null;
      }
      loading = false;
      renderResults();
      zhuyinKeyboard.refresh();
      if (activeTab === "roots") rootsView.refresh();
      if (activeTab === "quiz") quizView.refresh();
    } catch (err) {
      if (destroyed) return;
      loadError = err instanceof Error ? err.message : String(err);
      loading = false;
      renderResults();
    }
  };

  // Init state
  applyTheme(currentTheme);
  applyUiStyle(currentUiStyle);
  applyZhuyinLayout(zhuyinLayout);
  switchTab("lookup");

  if (platform.capabilities.canGlobalShortcut && globalShortcut) {
    platform.setGlobalShortcut(globalShortcut).then((res) => {
      if (!res.ok && !destroyed) {
        shortcutHint.hidden = false;
        shortcutHint.textContent = "目前桌面環境無法抓取全域快捷鍵，可綁定 bcsapp --tray";
      }
    });
  }
  if (platform.capabilities.canAutostart) {
    platform.getAutostart().then((enabled) => {
      if (!destroyed) autostartInput.checked = enabled;
    });
  }

  // Event listeners
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsOpen);
  });

  zhuyinBtn.addEventListener("click", () => setKeyboardOpen(!keyboardOpen));

  input.addEventListener("input", () => {
    if (input.value !== query) resultLimit = CODE_PAGE_SIZE;
    query = input.value;
    clearBtn.hidden = query.length === 0;
    renderResults();
    scheduleHistory(query);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.isComposing || e.keyCode === 229) return;
    if (query.trim()) recordHistory(query);
  });

  pasteBtn.addEventListener("click", pasteFromClipboard);
  clearBtn.addEventListener("click", () => {
    setQuery("");
    input.focus();
  });

  const onDocumentClick = (e: MouseEvent) => {
    if (settingsOpen && !settingsWrap.contains(e.target as Node)) {
      setSettingsOpen(false);
    }
  };
  document.addEventListener("click", onDocumentClick);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (aboutDialog?.open) return;

    if (e.key === "Escape") {
      if (settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false, true);
        return;
      }
      if (activeTab !== "lookup") {
        e.preventDefault();
        switchTab("lookup");
        input.focus();
        return;
      }
      if (query.length > 0) {
        e.preventDefault();
        setQuery("");
        input.focus();
      } else if (keyboardOpen) {
        e.preventDefault();
        setKeyboardOpen(false);
      } else if (platform.capabilities.canHide) {
        e.preventDefault();
        platform.hideTray();
      }
      return;
    }

    if (
      (e.key === "k" && (e.metaKey || e.ctrlKey)) ||
      (e.key === "/" && activeTab === "lookup" && document.activeElement !== input)
    ) {
      e.preventDefault();
      switchTab("lookup");
      input.focus();
      input.select();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const unlistenFocus = platform.onFocusRefresh(() => {
    // 同步可能由另一視窗寫入的最新偏好
    const latestTheme = platform.getTheme();
    if (latestTheme !== "system" && latestTheme !== currentTheme) applyTheme(latestTheme);
    const latestStyle = platform.getUiStyle();
    if (latestStyle !== currentUiStyle) applyUiStyle(latestStyle);
    const latestLayout = platform.getZhuyinLayout();
    if (latestLayout !== zhuyinLayout) applyZhuyinLayout(latestLayout);

    if (platform.mode === "tray") {
      switchTab("lookup");
      refreshClipboardAvailability(true);
      if (!aboutDialog?.open && !settingsOpen) {
        input.focus();
        input.select();
      }
    } else {
      refreshClipboardAvailability(false);
    }
  });

  const unlistenSetQuery = platform.onSetQuery((incoming) => {
    switchTab("lookup");
    setQuery(incoming, true);
    input.focus();
  });

  const unlistenPrefs = platform.onPreferencesChanged(applySyncedPreferences);

  loadData();
  refreshClipboardAvailability(platform.mode === "tray");
  queueMicrotask(() => {
    if (!destroyed) input.focus();
  });

  return {
    destroy() {
      destroyed = true;
      if (toastTimer !== undefined) window.clearTimeout(toastTimer);
      if (historyTimer !== undefined) window.clearTimeout(historyTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onDocumentClick);
      unlistenFocus();
      unlistenSetQuery();
      unlistenPrefs();
      aboutDialog?.remove();
      aboutDialog = null;
      root.replaceChildren();
    },
  };
}
