import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DataRepository } from "../src/core/dataset";
import { createPlatformBridge } from "../src/platform/bridge";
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

function makeRepo() {
  return new DataRepository({
    baseUrl: "/data",
    fetcher: async (path) => {
      if (path.endsWith("dataset.json")) return cachedDataset;
      if (path.endsWith("readings.json")) return cachedReadings;
      if (path.endsWith("meta.json")) return cachedMeta;
      throw new Error(`unexpected ${path}`);
    },
  });
}

function installMockChrome(initialSession: Record<string, unknown> = {}) {
  const localData: Record<string, unknown> = {};
  const sessionData: Record<string, unknown> = { ...initialSession };
  const storageListeners = new Set<
    (changes: Record<string, { newValue?: unknown }>, area: string) => void
  >();
  const messageListeners = new Set<(msg: unknown) => void>();

  const makeArea = (store: Record<string, unknown>, areaName: string) => ({
    get: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in store) out[k] = store[k];
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, { newValue?: unknown }> = {};
      for (const [k, v] of Object.entries(items)) {
        store[k] = v;
        changes[k] = { newValue: v };
      }
      for (const fn of storageListeners) fn(changes, areaName);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete store[k];
    }),
  });

  const local = makeArea(localData, "local");
  const session = makeArea(sessionData, "session");

  const mockChrome = {
    runtime: {
      id: "test-extension-id",
      getURL: (path: string) => `chrome-extension://test-extension-id/${path}`,
      onMessage: {
        addListener: (cb: (msg: unknown) => void) => messageListeners.add(cb),
        removeListener: (cb: (msg: unknown) => void) => messageListeners.delete(cb),
      },
    },
    storage: {
      local,
      session,
      onChanged: {
        addListener: (
          cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
        ) => storageListeners.add(cb),
        removeListener: (
          cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
        ) => storageListeners.delete(cb),
      },
    },
  };

  (globalThis as unknown as { chrome?: unknown }).chrome = mockChrome;

  return {
    local,
    session,
    localData,
    sessionData,
    emitStorage(changes: Record<string, { newValue?: unknown }>, area: string) {
      for (const fn of storageListeners) fn(changes, area);
    },
    emitMessage(msg: unknown) {
      for (const fn of messageListeners) fn(msg);
    },
  };
}

let activeApp: MountedApp | null = null;

afterEach(() => {
  activeApp?.destroy();
  activeApp = null;
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
  delete document.body.dataset.env;
  delete document.body.dataset.mode;
  document.documentElement.removeAttribute("data-theme");
  localStorage.clear();
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
});

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe("Chrome MV3 extension integration", () => {
  it("manifest.json follows MV3 minimal permission and CSP guidelines", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), "extension/manifest.json"), "utf-8"),
    );
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(["storage", "contextMenus", "sidePanel"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.content_security_policy.extension_pages).toBe(
      "script-src 'self'; object-src 'self'",
    );
    expect(manifest.commands._execute_action.suggested_key.default).toBe("Alt+Shift+B");
    expect(manifest.side_panel.default_path).toBe("index.html?mode=sidepanel");
    expect(manifest.action.default_popup).toBe("index.html?mode=popup");
    for (const s of ["16", "32", "48", "128"]) {
      expect(manifest.icons[s]).toBe(`icons/icon-${s}.png`);
    }
  });

  it("popup mode configures capabilities, mirrors prefs to chrome.storage, and pops out to standalone tab", async () => {
    const mock = installMockChrome();
    window.history.replaceState({}, "", "/index.html?mode=popup");
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const closeSpy = vi.spyOn(window, "close").mockImplementation(() => {});

    const platform = createPlatformBridge();
    expect(platform.mode).toBe("tray");
    expect(document.body.dataset.env).toBe("extension-popup");
    expect(platform.capabilities).toEqual({
      canPin: false,
      canPopout: true,
      canHide: true,
      canGlobalShortcut: false,
      canAutostart: false,
    });

    const root = document.createElement("div");
    document.body.appendChild(root);
    activeApp = mountApp(root, { repository: makeRepo(), platform });
    await flush();

    // Switching theme mirrors to chrome.storage.local
    root.querySelector<HTMLButtonElement>('[aria-label="設定"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-theme-id="ocean"]')!.click();
    expect(mock.localData["bcsapp-theme"]).toBe("ocean");

    // External storage change updates theme & favorites live
    mock.emitStorage(
      {
        "bcsapp-theme": { newValue: "forest" },
        "bcsapp-favorites": { newValue: JSON.stringify(["嘸"]) },
      },
      "local",
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("forest");
    expect(root.textContent).toContain("常忘字收藏（1）");

    // Popout opens standalone tab with query & closes popup
    const input = root.querySelector<HTMLInputElement>("#lookup-input")!;
    input.value = "蝦";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[aria-label="在獨立視窗開啟"]')!.click();
    expect(openSpy).toHaveBeenCalledWith(
      `chrome-extension://test-extension-id/index.html?mode=standalone&q=${encodeURIComponent("蝦")}`,
      "_blank",
      "noopener",
    );
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("sidepanel receives pendingQuery from chrome.storage.session and live runtime messages", async () => {
    const mock = installMockChrome({ pendingQuery: "嘸" });
    window.history.replaceState({}, "", "/index.html?mode=sidepanel");

    const platform = createPlatformBridge();
    expect(document.body.dataset.env).toBe("extension-sidepanel");
    expect(platform.capabilities.canHide).toBe(false);

    const root = document.createElement("div");
    document.body.appendChild(root);
    activeApp = mountApp(root, { repository: makeRepo(), platform });
    await flush();

    const input = root.querySelector<HTMLInputElement>("#lookup-input")!;
    expect(input.value).toBe("嘸");
    expect(mock.session.remove).toHaveBeenCalledWith(["pendingQuery", "pendingQueryAt"]);

    // Live runtime message updates query immediately
    mock.emitMessage({ type: "bcsapp:set-query", query: "對" });
    expect(input.value).toBe("對");
  });

  it("CRX3 packer signs valid header, deterministic Extension ID, and detects tampering", async () => {
    const crypto = await import("node:crypto");
    const { buildCrx3Buffer, crxIdToExtensionId, verifyCrx3 } = await import(
      // @ts-expect-error ESM tool script without .d.ts
      "../tools/pack_crx.mjs"
    );
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const fakeZip = Buffer.from("PK\x03\x04bcsapp-test-payload");
    const { crxBuffer, extensionId, crxId } = buildCrx3Buffer(fakeZip, privateKey);

    expect(crxBuffer.subarray(0, 4).toString("ascii")).toBe("Cr24");
    expect(crxBuffer.readUInt32LE(4)).toBe(3);
    expect(extensionId).toMatch(/^[a-p]{32}$/);

    const spkiDer = publicKey.export({ type: "spki", format: "der" });
    const expectedIdBuf = crypto.createHash("sha256").update(spkiDer).digest().subarray(0, 16);
    expect(crxId).toBe(expectedIdBuf.toString("hex"));
    expect(extensionId).toBe(crxIdToExtensionId(expectedIdBuf));

    const check = verifyCrx3(crxBuffer);
    expect(check.valid).toBe(true);
    expect(check.extensionId).toBe(extensionId);
    expect(check.zipBytes.equals(fakeZip)).toBe(true);

    // Flipping a single byte inside embedded ZIP must fail RSA-SHA256 verification
    const tampered = Buffer.from(crxBuffer);
    tampered[tampered.length - 1] ^= 0xff;
    expect(verifyCrx3(tampered).valid).toBe(false);
  });

  it("Android Tauri WebView forces standalone mode and disables desktop-only capabilities", () => {
    const origUA = navigator.userAgent;
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
      configurable: true,
    });
    window.history.replaceState({}, "", "/index.html?mode=tray");

    try {
      const bridge = createPlatformBridge();
      expect(bridge.mode).toBe("standalone");
      expect(document.body.dataset.env).toBe("android");
      expect(bridge.capabilities).toEqual({
        canPin: false,
        canPopout: false,
        canHide: false,
        canGlobalShortcut: false,
        canAutostart: false,
      });
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      Object.defineProperty(navigator, "userAgent", {
        value: origUA,
        configurable: true,
      });
    }
  });
});
