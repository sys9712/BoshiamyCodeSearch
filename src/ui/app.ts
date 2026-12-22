import type { DataRepository } from "../core/dataset";
import { normalizeClipboardText, SearchService } from "../core/search";
import type { MetaData } from "../core/types";
import type { PlatformBridge, ThemePreference } from "../platform/bridge";
import { createIcon } from "./icons";
import {
  renderAboutDialog,
  renderCharacterCard,
  renderCodeResultTile,
  renderNoCodeMatch,
  renderWelcome,
} from "./render";

const EXAMPLES = ["嘸蝦米", "OVFF", "對", "虾", "あ", "𠀀"];
const CODE_PAGE_SIZE = 50;
const CLIPBOARD_LIMIT = 200;

export interface MountOptions {
  repository: DataRepository;
  platform: PlatformBridge;
}

export interface MountedApp {
  destroy(): void;
}

function resolveIsDark(pref: ThemePreference): boolean {
  if (pref === "dark") return true;
  if (pref === "light") return false;
  return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

export function mountApp(root: HTMLElement, options: MountOptions): MountedApp {
  const { repository, platform } = options;
  document.body.dataset.mode = platform.mode;

  let query = "";
  let codeLimit = CODE_PAGE_SIZE;
  let search: SearchService | null = null;
  let meta: MetaData | null = null;
  let loadError: string | null = null;
  let loading = true;
  let pinned = false;
  let hasClipboard = false;
  let refreshingClipboard = false;
  let toastTimer: number | undefined;
  let themePref: ThemePreference = platform.getTheme();
  let aboutDialog: HTMLDialogElement | null = null;
  let lastOpener: HTMLElement | null = null;
  let destroyed = false;

  const applyTheme = (pref: ThemePreference) => {
    themePref = pref;
    if (pref === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", pref);
    }
    const isDark = resolveIsDark(pref);
    themeBtn.replaceChildren(createIcon(isDark ? "sun" : "moon"));
    const label = isDark ? "切換為淺色主題" : "切換為深色主題";
    themeBtn.setAttribute("aria-label", label);
    themeBtn.title = label;
  };

  // Shell
  root.replaceChildren();
  const shell = document.createElement("div");
  shell.className = "app-shell";

  // Header
  const header = document.createElement("header");
  header.className = "app-header";

  const brand = document.createElement("div");
  brand.className = "brand";
  const brandMark = document.createElement("span");
  brandMark.className = "brand-mark";
  brandMark.setAttribute("aria-hidden", "true");
  brandMark.textContent = "嘸";
  const brandTitle = document.createElement("h1");
  brandTitle.className = "brand-title";
  brandTitle.textContent = "嘸蝦米查碼";
  brand.append(brandMark, brandTitle);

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

  const aboutBtn = document.createElement("button");
  aboutBtn.type = "button";
  aboutBtn.className = "icon-btn";
  aboutBtn.setAttribute("aria-label", "關於與資料來源");
  aboutBtn.title = "關於與資料來源";
  aboutBtn.appendChild(createIcon("info"));
  aboutBtn.addEventListener("click", () => {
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

  const themeBtn = document.createElement("button");
  themeBtn.type = "button";
  themeBtn.className = "icon-btn";
  themeBtn.addEventListener("click", () => {
    const next: ThemePreference = resolveIsDark(themePref) ? "light" : "dark";
    platform.setTheme(next);
    applyTheme(next);
  });

  actions.append(aboutBtn, themeBtn);
  header.append(brand, actions);

  // Search section
  const searchSection = document.createElement("section");
  searchSection.className = "search-section";

  const label = document.createElement("label");
  label.htmlFor = "lookup-input";
  label.className = "sr-only";
  label.textContent = "輸入漢字、假名或嘸蝦米字碼";

  const searchBox = document.createElement("div");
  searchBox.className = "search-box";

  const prefix = document.createElement("span");
  prefix.className = "search-prefix";
  prefix.appendChild(createIcon("search"));

  const input = document.createElement("input");
  input.id = "lookup-input";
  input.type = "search";
  input.className = "search-input";
  input.placeholder = "輸入漢字、假名或嘸蝦米字碼";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.autofocus = true;

  const suffix = document.createElement("div");
  suffix.className = "search-suffix";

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

  suffix.append(pasteBtn, clearBtn);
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

  searchSection.append(label, searchBox, examplesRow);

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

  applyTheme(themePref);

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
    codeLimit = CODE_PAGE_SIZE;
    clearBtn.hidden = value.length === 0;
    renderResults();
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

    const result = search.lookupCode(query, codeLimit);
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

    if (result.hasMore) {
      const wrap = document.createElement("div");
      wrap.className = "load-more-wrap";
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "btn";
      moreBtn.append(createIcon("chevronDown"), document.createTextNode("顯示更多"));
      moreBtn.addEventListener("click", () => {
        codeLimit += 100;
        renderResults();
      });
      wrap.appendChild(moreBtn);
      resultsArea.appendChild(wrap);
    }
  };

  const loadData = async () => {
    loading = true;
    loadError = null;
    search = null;
    codeLimit = CODE_PAGE_SIZE;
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
    } catch (err) {
      if (destroyed) return;
      loadError = err instanceof Error ? err.message : String(err);
      loading = false;
      renderResults();
    }
  };

  // Event listeners
  input.addEventListener("input", () => {
    if (input.value !== query) codeLimit = CODE_PAGE_SIZE;
    query = input.value;
    clearBtn.hidden = query.length === 0;
    renderResults();
  });

  pasteBtn.addEventListener("click", pasteFromClipboard);
  clearBtn.addEventListener("click", () => {
    setQuery("");
    input.focus();
  });

  const onKeyDown = (e: KeyboardEvent) => {
    // 防止中文／日文 IME 組字確認時誤清查詢或誤關 Tray 視窗
    if (e.isComposing || e.keyCode === 229) return;
    if (aboutDialog?.open) return;

    if (e.key === "Escape") {
      if (query.length > 0) {
        e.preventDefault();
        setQuery("");
        input.focus();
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
    if (platform.mode === "tray" && !aboutDialog?.open) {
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
      unlistenFocus();
      unlistenSetQuery();
      aboutDialog?.remove();
      aboutDialog = null;
      root.replaceChildren();
    },
  };
}
