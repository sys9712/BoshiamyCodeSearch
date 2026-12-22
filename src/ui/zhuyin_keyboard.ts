import type { ZhuyinSearchResult } from "../core/types";
import {
  backspaceZhuyin,
  composeZhuyin,
  DAQIAN_ROWS,
  isZhuyinMedial,
  isZhuyinTone,
  parseZhuyinSyllable,
  SEQUENTIAL_GROUPS,
} from "../core/zhuyin";
import type { ZhuyinLayout } from "../platform/bridge";
import { createIcon } from "./icons";

const CANDIDATE_PREVIEW_LIMIT = 32;

export interface ZhuyinKeyboardOptions {
  getLayout: () => ZhuyinLayout;
  lookupCandidates: (zhuyin: string, limit: number) => ZhuyinSearchResult | null;
  onPickChar: (char: string) => void;
  onLookupAll: (zhuyin: string) => void;
}

export interface ZhuyinKeyboardHandle {
  readonly element: HTMLElement;
  setOpen(open: boolean): void;
  refresh(): void;
  clear(): void;
}

function makeKeyButton(
  symbol: string,
  extraClass: string | undefined,
  active: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = extraClass ? `zk-key ${extraClass}` : "zk-key";
  btn.textContent = symbol;
  btn.dataset.symbol = symbol;
  btn.setAttribute("aria-pressed", String(active));
  if (active) btn.classList.add("is-active");
  btn.addEventListener("click", onClick);
  return btn;
}

export function createZhuyinKeyboard(
  options: ZhuyinKeyboardOptions,
): ZhuyinKeyboardHandle {
  let buffer = "";
  let isOpen = false;

  const panel = document.createElement("section");
  panel.id = "zhuyin-keyboard";
  panel.className = "zk-panel";
  panel.setAttribute("aria-label", "注音鍵盤");
  panel.hidden = true;

  // Top compose + action bar
  const bar = document.createElement("div");
  bar.className = "zk-bar";

  const preview = document.createElement("div");
  preview.className = "zk-preview";
  preview.setAttribute("aria-live", "polite");

  const barActions = document.createElement("div");
  barActions.className = "zk-bar-actions";

  const backspaceBtn = document.createElement("button");
  backspaceBtn.type = "button";
  backspaceBtn.className = "zk-action";
  backspaceBtn.setAttribute("aria-label", "退格");
  backspaceBtn.title = "退格";
  backspaceBtn.appendChild(createIcon("backspace"));
  backspaceBtn.addEventListener("click", () => {
    buffer = backspaceZhuyin(buffer);
    render();
  });

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "zk-action";
  clearBtn.textContent = "清除";
  clearBtn.addEventListener("click", () => {
    buffer = "";
    render();
  });

  barActions.append(backspaceBtn, clearBtn);
  bar.append(preview, barActions);

  // Candidates row
  const candidatesRow = document.createElement("div");
  candidatesRow.className = "zk-candidates";
  candidatesRow.dataset.testid = "zhuyin-candidates";

  // Keys container
  const keysWrap = document.createElement("div");
  keysWrap.className = "zk-keys";

  panel.append(bar, candidatesRow, keysWrap);

  const pressKey = (symbol: string) => {
    buffer = composeZhuyin(buffer, symbol);
    render();
  };

  const renderCandidates = () => {
    candidatesRow.replaceChildren();
    if (!buffer) {
      preview.textContent = "點擊注音拼字";
      preview.classList.add("is-placeholder");
      return;
    }
    preview.textContent = buffer;
    preview.classList.remove("is-placeholder");

    const res = options.lookupCandidates(buffer, CANDIDATE_PREVIEW_LIMIT);
    if (!res || res.matches.length === 0) {
      const empty = document.createElement("span");
      empty.className = "zk-empty";
      empty.textContent = "查無同音字";
      candidatesRow.appendChild(empty);
      return;
    }

    for (const entry of res.matches) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "zk-cand";
      btn.textContent = entry.char;
      btn.setAttribute("aria-label", `選取「${entry.char}」`);
      btn.addEventListener("click", () => {
        buffer = "";
        options.onPickChar(entry.char);
        render();
      });
      candidatesRow.appendChild(btn);
    }

    if (res.totalCharacters > 0) {
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = "zk-all-btn";
      allBtn.textContent = res.hasMore
        ? `查全部 ${res.totalCharacters} 字`
        : `列出全部`;
      allBtn.addEventListener("click", () => {
        options.onLookupAll(buffer);
      });
      candidatesRow.appendChild(allBtn);
    }
  };

  const renderToneRow = (activeTone: string) => {
    const row = document.createElement("div");
    row.className = "zk-tone-row";
    const tones: Array<{ label: string; symbol: string }> = [
      { label: "一聲", symbol: "ˉ" },
      { label: "ˊ", symbol: "ˊ" },
      { label: "ˇ", symbol: "ˇ" },
      { label: "ˋ", symbol: "ˋ" },
      { label: "˙", symbol: "˙" },
    ];
    for (const t of tones) {
      const btn = makeKeyButton(t.label, "is-tone", activeTone === t.symbol, () =>
        pressKey(t.symbol),
      );
      btn.dataset.symbol = t.symbol;
      row.appendChild(btn);
    }
    return row;
  };

  const renderKeys = () => {
    keysWrap.replaceChildren();
    const parts = parseZhuyinSyllable(buffer);
    const activeSet = new Set(
      [parts.initial, parts.medial, parts.final, parts.tone].filter(Boolean),
    );
    const layout = options.getLayout();
    panel.dataset.layout = layout;

    if (layout === "daqian") {
      for (const rowSymbols of DAQIAN_ROWS) {
        const row = document.createElement("div");
        row.className = `zk-row zk-cols-${rowSymbols.length}`;
        for (const sym of rowSymbols) {
          const cls = isZhuyinTone(sym)
            ? "is-tone"
            : isZhuyinMedial(sym)
              ? "is-medial"
              : undefined;
          row.appendChild(
            makeKeyButton(sym, cls, activeSet.has(sym), () => pressKey(sym)),
          );
        }
        keysWrap.appendChild(row);
      }
      const footer = document.createElement("div");
      footer.className = "zk-daqian-footer";
      const firstTone = makeKeyButton(
        "一聲",
        "is-tone",
        parts.tone === "ˉ",
        () => pressKey("ˉ"),
      );
      firstTone.dataset.symbol = "ˉ";
      const hint = document.createElement("span");
      hint.className = "zk-layout-label";
      hint.textContent = "大千排列";
      footer.append(firstTone, hint);
      keysWrap.appendChild(footer);
      return;
    }

    // Sequential layout (順序分區)
    for (const rowSymbols of SEQUENTIAL_GROUPS.initials) {
      const row = document.createElement("div");
      row.className = `zk-row zk-cols-${rowSymbols.length}`;
      for (const sym of rowSymbols) {
        row.appendChild(
          makeKeyButton(sym, undefined, activeSet.has(sym), () => pressKey(sym)),
        );
      }
      keysWrap.appendChild(row);
    }

    const medialAndFinals1 = document.createElement("div");
    medialAndFinals1.className = "zk-row zk-cols-10";
    for (const sym of SEQUENTIAL_GROUPS.medials) {
      medialAndFinals1.appendChild(
        makeKeyButton(sym, "is-medial", activeSet.has(sym), () => pressKey(sym)),
      );
    }
    for (const sym of SEQUENTIAL_GROUPS.finals[0]) {
      medialAndFinals1.appendChild(
        makeKeyButton(sym, undefined, activeSet.has(sym), () => pressKey(sym)),
      );
    }
    keysWrap.appendChild(medialAndFinals1);

    const finals2 = document.createElement("div");
    finals2.className = "zk-row zk-cols-6";
    for (const sym of SEQUENTIAL_GROUPS.finals[1]) {
      finals2.appendChild(
        makeKeyButton(sym, undefined, activeSet.has(sym), () => pressKey(sym)),
      );
    }
    keysWrap.appendChild(finals2);
    keysWrap.appendChild(renderToneRow(parts.tone));
  };

  const render = () => {
    renderCandidates();
    renderKeys();
  };

  return {
    element: panel,
    setOpen(open: boolean) {
      isOpen = open;
      panel.hidden = !open;
      if (open) render();
    },
    refresh() {
      if (isOpen) render();
    },
    clear() {
      buffer = "";
      if (isOpen) render();
    },
  };
}
