export type WindowMode = "tray" | "standalone" | "web";
export type ThemeId = "paper" | "sky" | "sage" | "ink" | "ocean" | "forest";
export type ZhuyinLayout = "sequential" | "daqian";

export interface PlatformBridge {
  readonly mode: WindowMode;
  readonly capabilities: {
    readonly canPin: boolean;
    readonly canPopout: boolean;
    readonly canHide: boolean;
  };
  readClipboard(): Promise<string | null>;
  writeClipboard(text: string): Promise<void>;
  setPinned(pinned: boolean): Promise<void>;
  openStandalone(query: string): Promise<void>;
  hideTray(): Promise<void>;
  onFocusRefresh(cb: () => void): () => void;
  onSetQuery(cb: (query: string) => void): () => void;
  getTheme(): ThemeId | "system";
  setTheme(pref: ThemeId): void;
  getZhuyinLayout(): ZhuyinLayout;
  setZhuyinLayout(layout: ZhuyinLayout): void;
}

const THEME_KEY = "bcsapp-theme";
const LEGACY_THEME_KEY = "boshiamy-theme";
const ZHUYIN_LAYOUT_KEY = "bcsapp-zhuyin-layout";
const VALID_THEMES = new Set<string>(["paper", "sky", "sage", "ink", "ocean", "forest"]);

function detectTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function detectMode(isTauri: boolean): WindowMode {
  if (!isTauri) return "web";
  const modeParam = new URLSearchParams(window.location.search).get("mode");
  return modeParam === "tray" ? "tray" : "standalone";
}

function readStoredTheme(): ThemeId | "system" {
  try {
    const raw = localStorage.getItem(THEME_KEY) ?? localStorage.getItem(LEGACY_THEME_KEY);
    if (raw === "light") return "paper";
    if (raw === "dark") return "ink";
    if (raw && VALID_THEMES.has(raw)) return raw as ThemeId;
  } catch {
    // storage may be unavailable in restricted contexts
  }
  return "system";
}

function writeStoredTheme(pref: ThemeId): void {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // ignore storage failures
  }
}

function readStoredZhuyinLayout(): ZhuyinLayout {
  try {
    const raw = localStorage.getItem(ZHUYIN_LAYOUT_KEY);
    if (raw === "daqian" || raw === "sequential") return raw;
  } catch {
    // ignore
  }
  return "sequential";
}

function writeStoredZhuyinLayout(layout: ZhuyinLayout): void {
  try {
    localStorage.setItem(ZHUYIN_LAYOUT_KEY, layout);
  } catch {
    // ignore
  }
}

export function createPlatformBridge(): PlatformBridge {
  const isTauri = detectTauri();
  const mode = detectMode(isTauri);

  return {
    mode,
    capabilities: {
      canPin: mode === "tray",
      canPopout: mode === "tray",
      canHide: mode === "tray",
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
    getTheme: readStoredTheme,
    setTheme: writeStoredTheme,
    getZhuyinLayout: readStoredZhuyinLayout,
    setZhuyinLayout: writeStoredZhuyinLayout,
  };
}
