import { splitCharacters } from "../core/search";

export type WindowMode = "tray" | "standalone" | "web";
export type ThemeId = "paper" | "sky" | "sage" | "ink" | "ocean" | "forest";
export type UiStyle = "flat" | "neumorphic" | "glass";
export type ZhuyinLayout = "sequential" | "daqian";

export interface StoredPreferences {
  theme?: ThemeId;
  uiStyle?: UiStyle;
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
  getUiStyle(): UiStyle;
  setUiStyle(style: UiStyle): void;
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
  uiStyle: "bcsapp-ui-style",
  zhuyinLayout: "bcsapp-zhuyin-layout",
  autoClipboard: "bcsapp-auto-clipboard",
  globalShortcut: "bcsapp-global-shortcut",
  favorites: "bcsapp-favorites",
  history: "bcsapp-history",
} as const;

export const DEFAULT_GLOBAL_SHORTCUT = "Alt+Shift+B";
const VALID_THEMES = new Set<string>(["paper", "sky", "sage", "ink", "ocean", "forest"]);
const VALID_UI_STYLES = new Set<string>(["flat", "neumorphic", "glass"]);

type ExtensionEnv = "extension-popup" | "extension-sidepanel" | "extension-tab";

interface ChromeStorageAreaLike {
  get(
    keys: string | string[],
  ): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface ChromeStorageChange {
  newValue?: unknown;
  oldValue?: unknown;
}

interface ChromeApiLike {
  runtime?: {
    id?: string;
    getURL(path: string): string;
    onMessage?: {
      addListener(
        cb: (message: unknown) => void,
      ): void;
      removeListener(
        cb: (message: unknown) => void,
      ): void;
    };
  };
  storage?: {
    local?: ChromeStorageAreaLike;
    session?: ChromeStorageAreaLike;
    onChanged?: {
      addListener(
        cb: (
          changes: Record<string, ChromeStorageChange>,
          areaName: string,
        ) => void,
      ): void;
      removeListener(
        cb: (
          changes: Record<string, ChromeStorageChange>,
          areaName: string,
        ) => void,
      ): void;
    };
  };
}

function getChromeApi(): ChromeApiLike | null {
  if (typeof globalThis === "undefined") return null;
  const candidate = (globalThis as { chrome?: ChromeApiLike }).chrome;
  return candidate?.runtime?.id ? candidate : null;
}

function detectTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function detectAndroidTauri(isTauri: boolean): boolean {
  return isTauri && typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

function detectExtensionEnv(chromeApi: ChromeApiLike | null): ExtensionEnv | null {
  if (!chromeApi) return null;
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  if (modeParam === "popup") return "extension-popup";
  if (modeParam === "sidepanel") return "extension-sidepanel";
  return "extension-tab";
}

function detectMode(isTauri: boolean, isAndroid: boolean, extEnv: ExtensionEnv | null): WindowMode {
  if (isAndroid) return "standalone";
  if (extEnv === "extension-popup" || extEnv === "extension-sidepanel") return "tray";
  if (extEnv === "extension-tab") return "standalone";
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

function parseThemeValue(raw: unknown): ThemeId | null {
  if (raw === "light") return "paper";
  if (raw === "dark") return "ink";
  if (typeof raw === "string" && VALID_THEMES.has(raw)) return raw as ThemeId;
  return null;
}

function parseUiStyleValue(raw: unknown): UiStyle | null {
  if (typeof raw === "string" && VALID_UI_STYLES.has(raw)) return raw as UiStyle;
  return null;
}

function parseLayoutValue(raw: unknown): ZhuyinLayout | null {
  if (raw === "daqian" || raw === "sequential") return raw;
  return null;
}

function buildPrefDiffFromRaw(key: string, raw: unknown): StoredPreferences | null {
  if (key === KEYS.theme) {
    const t = parseThemeValue(raw);
    if (t) {
      safeSet(KEYS.theme, t);
      return { theme: t };
    }
  } else if (key === KEYS.uiStyle) {
    const style = parseUiStyleValue(raw);
    if (style) {
      safeSet(KEYS.uiStyle, style);
      return { uiStyle: style };
    }
  } else if (key === KEYS.zhuyinLayout) {
    const layout = parseLayoutValue(raw);
    if (layout) {
      safeSet(KEYS.zhuyinLayout, layout);
      return { zhuyinLayout: layout };
    }
  } else if (key === KEYS.autoClipboard) {
    const enabled = raw === "1" || raw === true;
    safeSet(KEYS.autoClipboard, enabled ? "1" : "0");
    return { autoClipboard: enabled };
  } else if (key === KEYS.globalShortcut && typeof raw === "string") {
    safeSet(KEYS.globalShortcut, raw);
    return { globalShortcut: raw };
  } else if (key === KEYS.favorites) {
    const str = typeof raw === "string" ? raw : Array.isArray(raw) ? JSON.stringify(raw) : null;
    if (str !== null) {
      const list = parseStringArray(str);
      safeSet(KEYS.favorites, JSON.stringify(list));
      return { favorites: list };
    }
  } else if (key === KEYS.history) {
    const str = typeof raw === "string" ? raw : Array.isArray(raw) ? JSON.stringify(raw) : null;
    if (str !== null) {
      const list = parseStringArray(str);
      safeSet(KEYS.history, JSON.stringify(list));
      return { history: list };
    }
  }
  return null;
}

function readStoredTheme(): ThemeId | "system" {
  const raw = safeGet(KEYS.theme) ?? safeGet(KEYS.legacyTheme);
  if (raw === "light") return "paper";
  if (raw === "dark") return "ink";
  if (raw && VALID_THEMES.has(raw)) return raw as ThemeId;
  return "system";
}

function readStoredUiStyle(): UiStyle {
  const raw = safeGet(KEYS.uiStyle);
  return raw && VALID_UI_STYLES.has(raw) ? (raw as UiStyle) : "flat";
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
  const isAndroid = detectAndroidTauri(isTauri);
  const chromeApi = isTauri ? null : getChromeApi();
  const extEnv = detectExtensionEnv(chromeApi);
  const mode = detectMode(isTauri, isAndroid, extEnv);
  if (typeof document !== "undefined") {
    if (isAndroid) document.body.dataset.env = "android";
    else if (extEnv) document.body.dataset.env = extEnv;
    else delete document.body.dataset.env;
  }

  const broadcast = (payload: StoredPreferences) => {
    if (!isTauri || isAndroid) return;
    import("@tauri-apps/api/core").then(({ invoke }) => {
      invoke("sync_preferences", { payload }).catch(() => {});
    });
  };

  const mirrorToChrome = (key: string, value: string) => {
    chromeApi?.storage?.local?.set({ [key]: value }).catch(() => {});
  };

  return {
    mode,
    isTauri,
    capabilities: {
      canPin: isTauri && !isAndroid && mode === "tray",
      canPopout: isAndroid
        ? false
        : extEnv
          ? extEnv === "extension-popup" || extEnv === "extension-sidepanel"
          : mode === "tray",
      canHide: isAndroid ? false : extEnv ? extEnv === "extension-popup" : mode === "tray",
      canGlobalShortcut: isTauri && !isAndroid,
      canAutostart: isTauri && !isAndroid,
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
      if (chromeApi?.runtime) {
        const suffix = query ? `&q=${encodeURIComponent(query)}` : "";
        const url = chromeApi.runtime.getURL(`index.html?mode=standalone${suffix}`);
        window.open(url, "_blank", "noopener");
        if (extEnv === "extension-popup") window.close();
        return;
      }
      if (!isTauri) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_standalone", { query: query || null });
    },
    async hideTray(): Promise<void> {
      if (extEnv === "extension-popup") {
        window.close();
        return;
      }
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
      let disposed = false;
      let lastDelivered = "";
      let lastAt = 0;
      const deliver = (q: string) => {
        const trimmed = q.trim();
        if (disposed || !trimmed) return;
        const now = Date.now();
        if (trimmed === lastDelivered && now - lastAt < 400) return;
        lastDelivered = trimmed;
        lastAt = now;
        cb(trimmed);
      };

      const urlQuery = new URLSearchParams(window.location.search).get("q");
      if (urlQuery) {
        queueMicrotask(() => deliver(urlQuery));
      }

      if (chromeApi) {
        const pendingArea = chromeApi.storage?.session ?? chromeApi.storage?.local;
        const pendingAreaName = chromeApi.storage?.session ? "session" : "local";

        pendingArea?.get("pendingQuery").then((items) => {
          const val = items?.pendingQuery;
          if (typeof val === "string" && val.trim()) {
            deliver(val);
            pendingArea.remove(["pendingQuery", "pendingQueryAt"]).catch(() => {});
          }
        }).catch(() => {});

        const onStorageChanged = (
          changes: Record<string, ChromeStorageChange>,
          areaName: string,
        ) => {
          if (areaName !== pendingAreaName) return;
          const next = changes.pendingQuery?.newValue;
          if (typeof next === "string" && next.trim()) {
            deliver(next);
            pendingArea?.remove(["pendingQuery", "pendingQueryAt"]).catch(() => {});
          }
        };
        const onMessage = (message: unknown) => {
          if (
            message &&
            typeof message === "object" &&
            (message as { type?: unknown }).type === "bcsapp:set-query" &&
            typeof (message as { query?: unknown }).query === "string"
          ) {
            deliver((message as { query: string }).query);
          }
        };
        chromeApi.storage?.onChanged?.addListener(onStorageChanged);
        chromeApi.runtime?.onMessage?.addListener(onMessage);
        return () => {
          disposed = true;
          chromeApi.storage?.onChanged?.removeListener(onStorageChanged);
          chromeApi.runtime?.onMessage?.removeListener(onMessage);
        };
      }

      if (!isTauri) {
        return () => {
          disposed = true;
        };
      }
      let unlisten: (() => void) | undefined;
      import("@tauri-apps/api/event").then(({ listen }) => {
        if (disposed) return;
        listen<string>("boshiamy://set-query", (event) => {
          if (typeof event.payload === "string") deliver(event.payload);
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
        const diff = buildPrefDiffFromRaw(e.key, e.newValue);
        if (diff) cb(diff);
      };
      window.addEventListener("storage", onStorage);

      let unlisten: (() => void) | undefined;
      let chromeListener:
        | ((changes: Record<string, ChromeStorageChange>, areaName: string) => void)
        | undefined;
      let disposed = false;

      if (chromeApi?.storage?.local) {
        const prefKeys = [
          KEYS.theme,
          KEYS.zhuyinLayout,
          KEYS.autoClipboard,
          KEYS.globalShortcut,
          KEYS.favorites,
          KEYS.history,
        ];
        chromeApi.storage.local
          .get(prefKeys)
          .then((items) => {
            if (disposed || !items) return;
            const merged: StoredPreferences = {};
            let changed = false;
            for (const key of prefKeys) {
              if (!(key in items)) continue;
              const prev = safeGet(key);
              const raw = items[key];
              const nextStr = typeof raw === "string" ? raw : JSON.stringify(raw);
              if (nextStr !== prev) {
                const diff = buildPrefDiffFromRaw(key, raw);
                if (diff) {
                  Object.assign(merged, diff);
                  changed = true;
                }
              }
            }
            if (changed) cb(merged);
          })
          .catch(() => {});

        chromeListener = (changes, areaName) => {
          if (disposed || areaName !== "local") return;
          const merged: StoredPreferences = {};
          let changed = false;
          for (const [key, change] of Object.entries(changes)) {
            if (change.newValue === undefined) continue;
            const diff = buildPrefDiffFromRaw(key, change.newValue);
            if (diff) {
              Object.assign(merged, diff);
              changed = true;
            }
          }
          if (changed) cb(merged);
        };
        chromeApi.storage.onChanged?.addListener(chromeListener);
      } else if (isTauri) {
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
        if (chromeListener) chromeApi?.storage?.onChanged?.removeListener(chromeListener);
        unlisten?.();
      };
    },
    getTheme: readStoredTheme,
    setTheme(pref: ThemeId): void {
      safeSet(KEYS.theme, pref);
      mirrorToChrome(KEYS.theme, pref);
      broadcast({ theme: pref });
    },
    getUiStyle: readStoredUiStyle,
    setUiStyle(style: UiStyle): void {
      safeSet(KEYS.uiStyle, style);
      mirrorToChrome(KEYS.uiStyle, style);
      broadcast({ uiStyle: style });
    },
    getZhuyinLayout: readStoredZhuyinLayout,
    setZhuyinLayout(layout: ZhuyinLayout): void {
      safeSet(KEYS.zhuyinLayout, layout);
      mirrorToChrome(KEYS.zhuyinLayout, layout);
      broadcast({ zhuyinLayout: layout });
    },
    getAutoClipboard(): boolean {
      return safeGet(KEYS.autoClipboard) === "1";
    },
    setAutoClipboard(enabled: boolean): void {
      const val = enabled ? "1" : "0";
      safeSet(KEYS.autoClipboard, val);
      mirrorToChrome(KEYS.autoClipboard, val);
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
      const serialized = JSON.stringify(favorites);
      safeSet(KEYS.favorites, serialized);
      mirrorToChrome(KEYS.favorites, serialized);
      broadcast({ favorites });
    },
    getHistory(): string[] {
      return parseStringArray(safeGet(KEYS.history));
    },
    setHistory(history: string[]): void {
      const serialized = JSON.stringify(history);
      safeSet(KEYS.history, serialized);
      mirrorToChrome(KEYS.history, serialized);
      broadcast({ history });
    },
  };
}
