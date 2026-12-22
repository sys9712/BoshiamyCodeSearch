interface ChromeTabLike {
  id?: number;
  windowId?: number;
}

interface ChromeContextMenuInfo {
  menuItemId: string | number;
  selectionText?: string;
}

interface ChromeStorageArea {
  set(items: Record<string, unknown>): Promise<void>;
}

interface ChromeBackgroundApi {
  runtime: {
    onInstalled: { addListener(cb: () => void): void };
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<unknown>;
  };
  contextMenus: {
    removeAll(cb?: () => void): void;
    create(props: {
      id: string;
      title: string;
      contexts: string[];
    }): void;
    onClicked: {
      addListener(
        cb: (info: ChromeContextMenuInfo, tab?: ChromeTabLike) => void,
      ): void;
    };
  };
  sidePanel?: {
    open(options: { windowId: number }): Promise<void>;
  };
  storage?: {
    session?: ChromeStorageArea;
    local?: ChromeStorageArea;
  };
  windows?: {
    create(options: {
      url: string;
      type: "popup" | "normal";
      width?: number;
      height?: number;
    }): Promise<unknown>;
  };
}

declare const chrome: ChromeBackgroundApi;

const MENU_ID = "bcsapp-lookup";
const MAX_SELECTION_LEN = 200;

function trimSelection(raw: string | undefined): string {
  if (!raw) return "";
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const chars = Array.from(collapsed);
  return chars.length > MAX_SELECTION_LEN
    ? chars.slice(0, MAX_SELECTION_LEN).join("")
    : collapsed;
}

function registerContextMenu(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "用查蝦米查詢「%s」",
      contexts: ["selection"],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenu();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const text = trimSelection(info.selectionText);
  if (!text) return;

  // Call sidePanel.open synchronously before any await to preserve the user gesture.
  const canOpenSidePanel =
    typeof chrome.sidePanel?.open === "function" &&
    typeof tab?.windowId === "number";

  if (canOpenSidePanel) {
    chrome.sidePanel!.open({ windowId: tab!.windowId! }).catch(() => {
      chrome.windows?.create({
        url: chrome.runtime.getURL(
          `index.html?mode=standalone&q=${encodeURIComponent(text)}`,
        ),
        type: "popup",
        width: 580,
        height: 640,
      });
    });

    const payload = { pendingQuery: text, pendingQueryAt: Date.now() };
    const sessionArea = chrome.storage?.session;
    if (sessionArea) {
      sessionArea.set(payload).catch(() => {
        chrome.storage?.local?.set(payload).catch(() => {});
      });
    } else {
      chrome.storage?.local?.set(payload).catch(() => {});
    }

    chrome.runtime
      .sendMessage({ type: "bcsapp:set-query", query: text })
      .catch(() => {});
    return;
  }

  chrome.windows?.create({
    url: chrome.runtime.getURL(
      `index.html?mode=standalone&q=${encodeURIComponent(text)}`,
    ),
    type: "popup",
    width: 580,
    height: 640,
  });
});
