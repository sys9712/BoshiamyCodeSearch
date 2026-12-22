import { BOSH_ROOTS } from "../core/roots";
import type { ShortCodeEntry } from "../core/types";

export interface RootsViewOptions {
  getShortCodes: (length: 1 | 2, firstKey?: string) => ShortCodeEntry[];
  onLookup: (query: string) => void;
}

export function createRootsView(options: RootsViewOptions): {
  element: HTMLElement;
  refresh(): void;
} {
  let subMode: "roots" | "short" = "roots";
  let filter = "";
  let selectedKey = ""; // "" = show 1-key table, "A".."Z" = show 2-key codes starting with key

  const container = document.createElement("section");
  container.className = "roots-view";
  container.setAttribute("aria-label", "字根與簡碼速查");

  const subTabs = document.createElement("div");
  subTabs.className = "sub-tabs";
  const rootsBtn = document.createElement("button");
  rootsBtn.type = "button";
  rootsBtn.className = "sub-tab";
  rootsBtn.textContent = "26 鍵字根口訣";
  const shortBtn = document.createElement("button");
  shortBtn.type = "button";
  shortBtn.className = "sub-tab";
  shortBtn.textContent = "一碼／兩碼簡碼表";
  subTabs.append(rootsBtn, shortBtn);

  const controls = document.createElement("div");
  controls.className = "roots-controls";

  const content = document.createElement("div");
  content.className = "roots-content";

  container.append(subTabs, controls, content);

  const render = () => {
    rootsBtn.classList.toggle("is-active", subMode === "roots");
    rootsBtn.setAttribute("aria-pressed", String(subMode === "roots"));
    shortBtn.classList.toggle("is-active", subMode === "short");
    shortBtn.setAttribute("aria-pressed", String(subMode === "short"));

    controls.replaceChildren();
    content.replaceChildren();

    if (subMode === "roots") {
      const input = document.createElement("input");
      input.type = "search";
      input.className = "roots-filter";
      input.placeholder = "篩選鍵位（A–Z）或口訣、例字…";
      input.value = filter;
      input.setAttribute("aria-label", "篩選字根口訣");
      input.addEventListener("input", () => {
        filter = input.value;
        renderRootsGrid();
      });
      controls.appendChild(input);
      renderRootsGrid();
      return;
    }

    const alphaBar = document.createElement("div");
    alphaBar.className = "alpha-bar";
    const oneKeyBtn = document.createElement("button");
    oneKeyBtn.type = "button";
    oneKeyBtn.className = selectedKey === "" ? "alpha-btn is-active" : "alpha-btn";
    oneKeyBtn.textContent = "一碼";
    oneKeyBtn.addEventListener("click", () => {
      selectedKey = "";
      render();
    });
    alphaBar.appendChild(oneKeyBtn);

    for (const root of BOSH_ROOTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = selectedKey === root.key ? "alpha-btn is-active" : "alpha-btn";
      btn.textContent = root.key;
      btn.addEventListener("click", () => {
        selectedKey = root.key;
        render();
      });
      alphaBar.appendChild(btn);
    }
    controls.appendChild(alphaBar);

    const grid = document.createElement("div");
    grid.className = "short-grid";
    const entries = selectedKey
      ? options.getShortCodes(2, selectedKey)
      : options.getShortCodes(1);

    if (entries.length === 0) {
      const p = document.createElement("p");
      p.className = "muted-note";
      p.textContent = "查碼資料尚未載入或無符合簡碼。";
      content.appendChild(p);
      return;
    }

    for (const item of entries) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "short-cell";
      card.setAttribute("aria-label", `查詢「${item.entry.char}」字碼 ${item.code}`);
      const code = document.createElement("span");
      code.className = "short-code";
      code.textContent = item.code;
      const ch = document.createElement("span");
      ch.className = "short-char";
      ch.textContent = item.entry.char;
      card.append(code, ch);
      card.addEventListener("click", () => options.onLookup(item.entry.char));
      grid.appendChild(card);
    }
    content.appendChild(grid);
  };

  const renderRootsGrid = () => {
    content.replaceChildren();
    const q = filter.trim().toUpperCase();
    const items = q
      ? BOSH_ROOTS.filter(
          (r) =>
            r.key.includes(q) ||
            r.oneKeyChar.includes(q) ||
            r.mnemonic.includes(q) ||
            r.shape.includes(q) ||
            r.sound.includes(q) ||
            r.meaning.includes(q) ||
            r.examples.includes(q),
        )
      : BOSH_ROOTS;

    if (items.length === 0) {
      const p = document.createElement("p");
      p.className = "muted-note";
      p.textContent = "找不到符合的字根。";
      content.appendChild(p);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "roots-grid";
    for (const r of items) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "root-card";
      card.setAttribute("aria-label", `查詢 ${r.key} 鍵相關字`);

      const head = document.createElement("div");
      head.className = "root-head";
      const keyBadge = document.createElement("span");
      keyBadge.className = "root-key";
      keyBadge.textContent = r.key;
      const oneChar = document.createElement("span");
      oneChar.className = "root-onechar";
      oneChar.textContent = r.oneKeyChar;
      head.append(keyBadge, oneChar);

      const tags = document.createElement("div");
      tags.className = "root-tags";
      for (const [label, val] of [
        ["形", r.shape],
        ["音", r.sound],
        ["義", r.meaning],
      ]) {
        const line = document.createElement("span");
        line.className = "root-tag";
        line.textContent = `${label}：${val}`;
        tags.appendChild(line);
      }

      const ex = document.createElement("div");
      ex.className = "root-examples";
      ex.textContent = r.examples;

      card.append(head, tags, ex);
      card.addEventListener("click", () => options.onLookup(r.key));
      grid.appendChild(card);
    }
    content.appendChild(grid);
  };

  rootsBtn.addEventListener("click", () => {
    subMode = "roots";
    render();
  });
  shortBtn.addEventListener("click", () => {
    subMode = "short";
    render();
  });

  return {
    element: container,
    refresh: render,
  };
}
