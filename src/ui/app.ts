import type { DataRepository } from "../core/dataset";
import { normalizeClipboardText, SearchService } from "../core/search";
import type { MetaData } from "../core/types";
import type { PlatformBridge, ThemeId, ZhuyinLayout } from "../platform/bridge";
import { createIcon } from "./icons";
import {
  renderAboutDialog,
  renderCharacterCard,
  renderCodeResultTile,
  renderNoCodeMatch,
  renderNoZhuyinMatch,
  renderWelcome,
} from "./render";
import { createZhuyinKeyboard } from "./zhuyin_keyboard";

const EXAMPLES = ["嘸蝦米", "OVFF", "對", "虾", "あ", "𠀀"];
const CODE_PAGE_SIZE = 50;
const CLIPBOARD_LIMIT = 200;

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

const ZHUYIN_LAYOUTS: ReadonlyArray<{ id: ZhuyinLayout; label: string; hint: string }> = [
  { id: "sequential", label: "順序分區", hint: "ㄅㄆㄇㄈ" },
  { id: "daqian", label: "標準大千", hint: "ㄅㄉˇˋ" },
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

  let query = "";
  let resultLimit = CODE_PAGE_SIZE;
  let search: SearchService | null = null;
  let meta: MetaData | null = null;
  let loadError: string | null = null;
  let loading = true;
  let pinned = false;
  let hasClipboard = false;
  let refreshingClipboard = false;
  let keyboardOpen = false;
  let settingsOpen = false;
  let toastTimer: number | undefined;
  let currentTheme: ThemeId = resolveInitialTheme(platform.getTheme());
  let zhuyinLayout: ZhuyinLayout = platform.getZhuyinLayout();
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

  // Settings button + popover
  const settingsWrap = document.createElement("div");
  settingsWrap.className = "settings-wrap";

  const settingsBtn = document.createElement("button");
  settingsBtn.type = "button";
  settingsBtn.className = "icon-btn";
  settingsBtn.setAttribute("aria-label", "設定");
  settingsBtn.setAttribute("aria-expanded", "false");
  settingsBtn.setAttribute("aria-controls", "settings-popover");
  settingsBtn.title = "設定（主題與注音鍵盤）";
  settingsBtn.appendChild(createIcon("settings"));

  const settingsPopover = document.createElement("div");
  settingsPopover.id = "settings-popover";
  settingsPopover.className = "settings-popover";
  settingsPopover.dataset.testid = "settings-popover";
  settingsPopover.hidden = true;

  const themeGroupLabel = document.createElement("div");
  themeGroupLabel.className = "settings-heading";
  themeGroupLabel.id = "theme-group-label";
  themeGroupLabel.textContent = "外觀主題";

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

  const layoutGroupLabel = document.createElement("div");
  layoutGroupLabel.className = "settings-heading";
  layoutGroupLabel.id = "layout-group-label";
  layoutGroupLabel.textContent = "注音鍵盤排列";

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

  settingsPopover.append(themeGroupLabel, themeGrid, layoutGroupLabel, layoutGroup);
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
      aboutDialog.addEventListener("close", () => {
        lastOpener?.focus();
      });
      document.body.appendChild(aboutDialog);
    }
    aboutDialog.showModal();
  });

  actions.append(settingsWrap, aboutBtn);
  header.append(brand, actions);

  // Search section
  const searchSection = document.createElement("section");
  searchSection.className = "search-section";

  const label = document.createElement("label");
  label.htmlFor = "lookup-input";
  label.className = "sr-only";
  label.textContent = "輸入漢字、假名、注音或嘸蝦米字碼";

  const searchBox = document.createElement("div");
  searchBox.className = "search-box";

  const prefix = document.createElement("span");
  prefix.className = "search-prefix";
  prefix.appendChild(createIcon("search"));

  const input = document.createElement("input");
  input.id = "lookup-input";
  input.type = "search";
  input.className = "search-input";
  input.placeholder = "輸入漢字、注音或字碼";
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
      setQuery(example);
      input.focus();
    });
    examplesRow.appendChild(chip);
  }

  const zhuyinKeyboard = createZhuyinKeyboard({
    getLayout: () => zhuyinLayout,
    lookupCandidates: (z, limit) => (search ? search.lookupZhuyin(z, limit) : null),
    onPickChar: (ch) => {
      setQuery(`${query}${ch}`);
      input.focus();
    },
    onLookupAll: (z) => {
      setQuery(z);
      input.focus();
    },
  });

  searchSection.append(label, searchBox, examplesRow, zhuyinKeyboard.element);

  // Results
  const resultsArea = document.createElement("main");
  resultsArea.className = "results-area";
  resultsArea.setAttribute("aria-live", "polite");

  // Toast
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.setAttribute("aria-atomic", "true");

  shell.append(header, searchSection, resultsArea);
  root.append(shell, toast);

  const applyTheme = (id: ThemeId) => {
    currentTheme = id;
    document.documentElement.setAttribute("data-theme", id);
    for (const [btnId, btn] of themeButtons.entries()) {
      const checked = btnId === id;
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

  applyTheme(currentTheme);
  applyZhuyinLayout(zhuyinLayout);

  const showToast = (message: string) => {
    toast.textContent = message;
    toast.classList.add("is-visible");
    if (toastTimer !== undefined) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 2500);
  };

  const handleCopy = async (text: string, message: string) => {
    try {
      await platform.writeClipboard(text);
      showToast(message);
    } catch {
      showToast("無法寫入剪貼簿");
    }
  };

  const updateClipboardHighlight = (ready: boolean) => {
    hasClipboard = ready;
    pasteBtn.classList.toggle("is-ready", hasClipboard);
  };

  const refreshClipboardAvailability = async () => {
    if (refreshingClipboard || destroyed) return;
    refreshingClipboard = true;
    try {
      const raw = await platform.readClipboard();
      if (destroyed) return;
      updateClipboardHighlight(normalizeClipboardText(raw, CLIPBOARD_LIMIT) !== null);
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
      setQuery(normalized.text);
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

  const setQuery = (value: string) => {
    input.value = value;
    query = value;
    resultLimit = CODE_PAGE_SIZE;
    clearBtn.hidden = value.length === 0;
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
      resultsArea.appendChild(renderWelcome());
      return;
    }

    if (kind === "characters") {
      const lookups = search.lookupCharacters(query);
      if (lookups.length === 0) {
        resultsArea.appendChild(renderWelcome());
        return;
      }
      for (const lookup of lookups) {
        resultsArea.appendChild(renderCharacterCard(lookup, handleCopy));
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
          renderCodeResultTile({ entry, matchedCodes: [] }, handleCopy),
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
      resultsArea.appendChild(renderCodeResultTile(match, handleCopy));
    }
    if (result.hasMore) renderLoadMore();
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
    } catch (err) {
      if (destroyed) return;
      loadError = err instanceof Error ? err.message : String(err);
      loading = false;
      renderResults();
    }
  };

  // Event listeners
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsOpen);
  });

  zhuyinBtn.addEventListener("click", () => {
    setKeyboardOpen(!keyboardOpen);
  });

  input.addEventListener("input", () => {
    if (input.value !== query) resultLimit = CODE_PAGE_SIZE;
    query = input.value;
    clearBtn.hidden = query.length === 0;
    renderResults();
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
    // 防止中文／日文 IME 組字確認時誤清查詢或誤關 Popover／Tray 視窗
    if (e.isComposing || e.keyCode === 229) return;
    if (aboutDialog?.open) return;

    if (e.key === "Escape") {
      if (settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false, true);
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
      (e.key === "/" && document.activeElement !== input)
    ) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const unlistenFocus = platform.onFocusRefresh(() => {
    refreshClipboardAvailability();
    if (platform.mode === "tray" && !aboutDialog?.open && !settingsOpen) {
      input.focus();
      input.select();
    }
  });

  const unlistenSetQuery = platform.onSetQuery((incoming) => {
    setQuery(incoming);
    input.focus();
  });

  // Initial load
  loadData();
  refreshClipboardAvailability();
  queueMicrotask(() => {
    if (!destroyed) input.focus();
  });

  return {
    destroy() {
      destroyed = true;
      if (toastTimer !== undefined) window.clearTimeout(toastTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onDocumentClick);
      unlistenFocus();
      unlistenSetQuery();
      aboutDialog?.remove();
      aboutDialog = null;
      root.replaceChildren();
    },
  };
}
