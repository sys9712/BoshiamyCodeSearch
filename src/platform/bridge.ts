import { splitCharacters } from "../core/search";

export type WindowMode = "tray" | "standalone" | "web";
export type ThemeId = "paper" | "sky" | "sage" | "ink" | "ocean" | "forest";
export type ZhuyinLayout = "sequential" | "daqian";

export interface StoredPreferences {
  theme?: ThemeId;
  zhuyinLayout?: ZhuyinLayout;
  autoClipboard?: boolean;
  globalShortcut?: string;
  favorites?: string[];
  history?: string[];
}

export interface PlatformBridge {
  readonly mode: WindowMode;
  readonly isTauri: boolean;
  readonly capabilities: {
    readonly canPin: boolean;
    readonly canPopout: boolean;
    readonly canHide: boolean;
    readonly canGlobalShortcut: boolean;
    readonly canAutostart: boolean;
  };
  readClipboard(): Promise<string | null>;
  writeClipboard(text: string): Promise<void>;
  setPinned(pinned: boolean): Promise<void>;
  openStandalone(query: string): Promise<void>;
  hideTray(): Promise<void>;
  onFocusRefresh(cb: () => void): () => void;
  onSetQuery(cb: (query: string) => void): () => void;
  onPreferencesChanged(cb: (prefs: StoredPreferences) => void): () => void;
  getTheme(): ThemeId | "system";
  setTheme(pref: ThemeId): void;
  getZhuyinLayout(): ZhuyinLayout;
  setZhuyinLayout(layout: ZhuyinLayout): void;
  getAutoClipboard(): boolean;
  setAutoClipboard(enabled: boolean): void;
  getGlobalShortcut(): string;
  setGlobalShortcut(shortcut: string): Promise<{ ok: boolean; error?: string }>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<boolean>;
  getFavorites(): string[];
  setFavorites(favorites: string[]): void;
  getHistory(): string[];
  setHistory(history: string[]): void;
}

const KEYS = {
  theme: "bcsapp-theme",
  legacyTheme: "boshiamy-theme",
  zhuyinLayout: "bcsapp-zhuyin-layout",
  autoClipboard: "bcsapp-auto-clipboard",
  globalShortcut: "bcsapp-global-shortcut",
  favorites: "bcsapp-favorites",
  history: "bcsapp-history",
} as const;

export const DEFAULT_GLOBAL_SHORTCUT = "Alt+Shift+B";
const VALID_THEMES = new Set<string>(["paper", "sky", "sage", "ink", "ocean", "forest"]);

function detectTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function detectMode(isTauri: boolean): WindowMode {
  if (!isTauri) return "web";
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  return modeParam === "tray" ? "tray" : "standalone";
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore restricted storage
  }
}

function parseStringArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
    }
  } catch {
    // ignore corrupt JSON
  }
  return [];
}

function readStoredTheme(): ThemeId | "system" {
  const raw = safeGet(KEYS.theme) ?? safeGet(KEYS.legacyTheme);
  if (raw === "light") return "paper";
  if (raw === "dark") return "ink";
  if (raw && VALID_THEMES.has(raw)) return raw as ThemeId;
  return "system";
}

function readStoredZhuyinLayout(): ZhuyinLayout {
  const raw = safeGet(KEYS.zhuyinLayout);
  return raw === "daqian" ? "daqian" : "sequential";
}

/** 匯出收藏字本為 JSON 字串。 */
export function exportFavoritesJson(favorites: readonly string[]): string {
  return JSON.stringify({ app: "BCSapp", version: 1, favorites }, null, 2);
}

/** 解析並消毒匯入之收藏 JSON（支援陣列或 { favorites: [] } 格式）。 */
export function parseFavoritesJson(raw: string): string[] {
  const parsed = JSON.parse(raw) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && "favorites" in parsed && Array.isArray((parsed as { favorites: unknown }).favorites)
      ? (parsed as { favorites: unknown[] }).favorites
      : null;
  if (!list) throw new Error("格式不正確，請提供 JSON 字元陣列或匯出檔。");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    for (const ch of splitCharacters(item)) {
      if (!seen.has(ch)) {
        seen.add(ch);
        out.push(ch);
      }
    }
  }
  return out;
}

export function createPlatformBridge(): PlatformBridge {
  const isTauri = detectTauri();
  const mode = detectMode(isTauri);

  const broadcast = (payload: StoredPreferences) => {
    if (!isTauri) return;
    import("@tauri-apps/api/core").then(({ invoke }) => {
      invoke("sync_preferences", { payload }).catch(() => {});
    });
  };

  return {
    mode,
    isTauri,
    capabilities: {
      canPin: mode === "tray",
      canPopout: mode === "tray",
      canHide: mode === "tray",
      canGlobalShortcut: isTauri,
      canAutostart: isTauri,
    },
    async readClipboard(): Promise<string | null> {
      if (isTauri) {
        const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
        return (await readText()) ?? null;
      }
      if (!navigator.clipboard?.readText) return null;
      return (await navigator.clipboard.readText()) ?? null;
    },
    async writeClipboard(text: string): Promise<void> {
      if (isTauri) {
        const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
        await writeText(text);
        return;
      }
      if (!navigator.clipboard?.writeText) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
    },
    async setPinned(pinned: boolean): Promise<void> {
      if (!isTauri) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_tray_pinned", { pinned });
    },
    async openStandalone(query: string): Promise<void> {
      if (!isTauri) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_standalone", { query: query || null });
    },
    async hideTray(): Promise<void> {
      if (!isTauri) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("hide_tray_window");
    },
    onFocusRefresh(cb: () => void): () => void {
      const onFocus = () => cb();
      const onVisibility = () => {
        if (document.visibilityState === "visible") cb();
      };
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisibility);

      let unlisten: (() => void) | undefined;
      let disposed = false;
      if (isTauri) {
        import("@tauri-apps/api/event").then(({ listen }) => {
          if (disposed) return;
          listen("boshiamy://shown", () => cb()).then((fn) => {
            if (disposed) fn();
            else unlisten = fn;
          });
        });
      }
      return () => {
        disposed = true;
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisibility);
        unlisten?.();
      };
    },
    onSetQuery(cb: (query: string) => void): () => void {
      if (!isTauri) return () => {};
      let unlisten: (() => void) | undefined;
      let disposed = false;
      import("@tauri-apps/api/event").then(({ listen }) => {
        if (disposed) return;
        listen<string>("boshiamy://set-query", (event) => {
          if (typeof event.payload === "string") cb(event.payload);
        }).then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        });
      });
      return () => {
        disposed = true;
        unlisten?.();
      };
    },
    onPreferencesChanged(cb: (prefs: StoredPreferences) => void): () => void {
      const onStorage = (e: StorageEvent) => {
        if (!e.key) return;
        if (e.key === KEYS.theme) {
          const t = readStoredTheme();
          if (t !== "system") cb({ theme: t });
        } else if (e.key === KEYS.zhuyinLayout) {
          cb({ zhuyinLayout: readStoredZhuyinLayout() });
        } else if (e.key === KEYS.autoClipboard) {
          cb({ autoClipboard: safeGet(KEYS.autoClipboard) === "1" });
        } else if (e.key === KEYS.globalShortcut) {
          cb({ globalShortcut: safeGet(KEYS.globalShortcut) ?? DEFAULT_GLOBAL_SHORTCUT });
        } else if (e.key === KEYS.favorites) {
          cb({ favorites: parseStringArray(e.newValue) });
        } else if (e.key === KEYS.history) {
          cb({ history: parseStringArray(e.newValue) });
        }
      };
      window.addEventListener("storage", onStorage);

      let unlisten: (() => void) | undefined;
      let disposed = false;
      if (isTauri) {
        import("@tauri-apps/api/event").then(({ listen }) => {
          if (disposed) return;
          listen<StoredPreferences>("boshiamy://prefs-changed", (event) => {
            if (event.payload && typeof event.payload === "object") {
              cb(event.payload);
            }
          }).then((fn) => {
            if (disposed) fn();
            else unlisten = fn;
          });
        });
      }
      return () => {
        disposed = true;
        window.removeEventListener("storage", onStorage);
        unlisten?.();
      };
    },
    getTheme: readStoredTheme,
    setTheme(pref: ThemeId): void {
      safeSet(KEYS.theme, pref);
      broadcast({ theme: pref });
    },
    getZhuyinLayout: readStoredZhuyinLayout,
    setZhuyinLayout(layout: ZhuyinLayout): void {
      safeSet(KEYS.zhuyinLayout, layout);
      broadcast({ zhuyinLayout: layout });
    },
    getAutoClipboard(): boolean {
      return safeGet(KEYS.autoClipboard) === "1";
    },
    setAutoClipboard(enabled: boolean): void {
      safeSet(KEYS.autoClipboard, enabled ? "1" : "0");
      broadcast({ autoClipboard: enabled });
    },
    getGlobalShortcut(): string {
      const val = safeGet(KEYS.globalShortcut);
      return val === null ? DEFAULT_GLOBAL_SHORTCUT : val;
    },
    async setGlobalShortcut(shortcut: string): Promise<{ ok: boolean; error?: string }> {
      safeSet(KEYS.globalShortcut, shortcut);
      broadcast({ globalShortcut: shortcut });
      if (!isTauri) return { ok: true };
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("set_global_shortcut", { shortcut: shortcut || null });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async getAutostart(): Promise<boolean> {
      if (!isTauri) return false;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        return Boolean(await invoke<boolean>("get_autostart"));
      } catch {
        return false;
      }
    },
    async setAutostart(enabled: boolean): Promise<boolean> {
      if (!isTauri) return false;
      const { invoke } = await import("@tauri-apps/api/core");
      return Boolean(await invoke<boolean>("set_autostart", { enabled }));
    },
    getFavorites(): string[] {
      return parseStringArray(safeGet(KEYS.favorites));
    },
    setFavorites(favorites: string[]): void {
      safeSet(KEYS.favorites, JSON.stringify(favorites));
      broadcast({ favorites });
    },
    getHistory(): string[] {
      return parseStringArray(safeGet(KEYS.history));
    },
    setHistory(history: string[]): void {
      safeSet(KEYS.history, JSON.stringify(history));
      broadcast({ history });
    },
  };
}
