import { getFastestCode } from "../core/search";
import {
  CODE_FLAG_LABELS,
  CodeFlag,
  type CharacterLookup,
  type CodeEntry,
  type CodeMatch,
  type GlyphNote,
  INPUT_MODES,
  type MetaData,
  type Reading,
} from "../core/types";
import { createIcon, type IconName } from "./icons";

export type CopyHandler = (text: string, message: string) => void;

export interface RenderCallbacks {
  onCopy: CopyHandler;
  onLookup: (query: string) => void;
  isFavorite: (char: string) => boolean;
  onToggleFavorite: (char: string) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderGlyphBox(
  char: string,
  note?: GlyphNote,
  compact = false,
  options?: { onCopy?: CopyHandler; onLookup?: (query: string) => void },
): HTMLElement {
  const col = el("div", "glyph-col");
  const box = el("button", compact ? "glyph-box is-compact" : "glyph-box", char);
  box.type = "button";
  box.title = `點擊複製「${char}」`;
  box.setAttribute("aria-label", `複製字「${char}」`);
  if (options?.onCopy) {
    box.addEventListener("click", () => options.onCopy!(char, `已複製「${char}」`));
  }
  col.appendChild(box);

  if (note) {
    const noteRow = el("div", "glyph-note");
    if (note.counterpartLabel) {
      const src = el("span", "note-tag is-source", note.label);
      src.dataset.testid = `note-label-${char}`;
      const dst = el("span", "note-tag is-counterpart", note.counterpartLabel);
      dst.dataset.testid = `note-counterpart-${char}`;
      noteRow.append(src, dst);
    } else {
      const lbl = el("span", "note-label", note.label);
      lbl.dataset.testid = `note-label-${char}`;
      noteRow.appendChild(lbl);
    }
    if (note.target) {
      const target = el(
        "button",
        compact ? "note-target is-compact" : "note-target",
        note.target,
      );
      target.type = "button";
      target.dataset.testid = `note-target-${char}`;
      target.title = `點擊查詢「${note.target}」`;
      target.setAttribute("aria-label", `查詢對照字「${note.target}」`);
      if (options?.onLookup) {
        target.addEventListener("click", () => options.onLookup!(note.target!));
      }
      noteRow.appendChild(target);
    }
    col.appendChild(noteRow);
  }
  return col;
}

export function renderCodeChip(
  entry: CodeEntry,
  options: {
    dense?: boolean;
    highlighted?: boolean;
    fastest?: boolean;
    onCopy: CopyHandler;
  },
): HTMLButtonElement {
  const btn = el("button", "code-chip");
  btn.type = "button";
  if (options.dense) btn.classList.add("is-dense");
  if (options.highlighted) btn.classList.add("is-highlighted");
  if (options.fastest) btn.classList.add("is-fastest");
  if (entry.flag !== CodeFlag.Standard) btn.classList.add("is-secondary");
  btn.title = options.fastest ? "最簡輸入碼（點擊複製）" : "點擊複製字碼";
  btn.setAttribute("aria-label", `複製字碼 ${entry.code}`);
  btn.dataset.code = entry.code;

  btn.appendChild(el("span", "code-text", entry.code));

  if (entry.flag !== CodeFlag.Standard) {
    const badgeClass =
      entry.flag === CodeFlag.Short ? "code-badge is-short" : "code-badge is-supp";
    btn.appendChild(el("span", badgeClass, CODE_FLAG_LABELS[entry.flag]));
  }
  if (options.fastest) {
    btn.appendChild(el("span", "code-badge is-fastest", "最簡"));
  }

  btn.addEventListener("click", () => {
    options.onCopy(entry.code, `已複製字碼「${entry.code}」`);
  });
  return btn;
}

function renderReadingKv(label: string, value: string): HTMLElement {
  const wrap = el("span", "reading-kv");
  wrap.append(el("span", "reading-k", label), el("span", "reading-v", value));
  return wrap;
}

export function renderReadingTile(
  reading: Reading,
  options: {
    index: number;
    total: number;
    dense?: boolean;
    showCopy?: boolean;
    onCopy: CopyHandler;
    onLookup?: (query: string) => void;
  },
): HTMLElement {
  const row = el("div", options.dense ? "reading-row is-dense" : "reading-row");
  if (options.total > 1) {
    row.appendChild(el("span", "reading-index", String(options.index + 1)));
  }

  const zhuyinBtn = el("button", "zhuyin-pill", reading.zhuyin);
  zhuyinBtn.type = "button";
  zhuyinBtn.title = `點擊查詢「${reading.zhuyin}」同音字`;
  zhuyinBtn.setAttribute("aria-label", `查詢注音 ${reading.zhuyin} 同音字`);
  if (options.onLookup) {
    zhuyinBtn.addEventListener("click", () => options.onLookup!(reading.zhuyin));
  }

  row.append(
    zhuyinBtn,
    renderReadingKv("漢語", reading.pinyin),
    renderReadingKv("通用", reading.tongyong),
  );
  if (options.showCopy !== false) {
    const copyBtn = el("button", "copy-mini");
    copyBtn.type = "button";
    const full = `${reading.zhuyin} ${reading.pinyin} ${reading.tongyong}`;
    copyBtn.title = "複製讀音";
    copyBtn.setAttribute("aria-label", `複製讀音 ${full}`);
    copyBtn.appendChild(createIcon("copy"));
    copyBtn.addEventListener("click", () => {
      options.onCopy(full, `已複製讀音「${full}」`);
    });
    row.appendChild(copyBtn);
  }
  return row;
}

function renderFavoriteButton(char: string, cb: RenderCallbacks): HTMLButtonElement {
  const active = cb.isFavorite(char);
  const btn = el("button", active ? "icon-btn fav-btn is-active" : "icon-btn fav-btn");
  btn.type = "button";
  btn.dataset.testid = `fav-${char}`;
  btn.setAttribute("aria-pressed", String(active));
  const label = active ? `移除「${char}」常忘字收藏` : `加入「${char}」常忘字收藏`;
  btn.setAttribute("aria-label", label);
  btn.title = label;
  btn.appendChild(createIcon(active ? "starFilled" : "star"));
  btn.addEventListener("click", () => cb.onToggleFavorite(char));
  return btn;
}

export function renderCharacterCard(
  lookup: CharacterLookup,
  cb: RenderCallbacks,
): HTMLElement {
  const card = el("article", "card");
  if (!lookup.entry) {
    const layout = el("div", "char-layout is-dense");
    const box = el("div", "glyph-box is-missing", lookup.text);
    const details = el("div", "char-details");
    details.append(
      el("h3", "tip-title", "查無此字"),
      el("p", "muted-note", `「${lookup.text}」不在收錄的字集中。`),
    );
    layout.append(box, details);
    card.appendChild(layout);
    return card;
  }

  const entry = lookup.entry;
  const fastest = entry.codes.length > 1 ? getFastestCode(entry.codes) : null;
  const layout = el("div", "char-layout");
  layout.appendChild(
    renderGlyphBox(entry.char, entry.glyphNote, false, {
      onCopy: cb.onCopy,
      onLookup: cb.onLookup,
    }),
  );

  const details = el("div", "char-details");
  const headerRow = el("div", "card-head-row");
  headerRow.append(
    el("h3", "section-label", "嘸蝦米字碼"),
    renderFavoriteButton(entry.char, cb),
  );
  details.appendChild(headerRow);

  if (entry.codes.length === 0) {
    details.appendChild(el("p", "muted-note", "查無字碼"));
  } else {
    const chipList = el("div", "chip-list");
    for (const code of entry.codes) {
      chipList.appendChild(
        renderCodeChip(code, {
          fastest: fastest !== null && code.code === fastest,
          onCopy: cb.onCopy,
        }),
      );
    }
    details.appendChild(chipList);
  }

  details.appendChild(el("hr", "divider"));
  details.appendChild(el("h3", "section-label", "讀音（注音／漢語／通用）"));
  if (entry.readings.length === 0) {
    if (!entry.glyphNote?.isKana) {
      details.appendChild(
        el("p", "muted-note", "查無讀音資料（可能是擴充字、符號或假名）"),
      );
    }
  } else {
    const readingList = el("div", "reading-list");
    entry.readings.forEach((reading, index) => {
      readingList.appendChild(
        renderReadingTile(reading, {
          index,
          total: entry.readings.length,
          onCopy: cb.onCopy,
          onLookup: cb.onLookup,
        }),
      );
    });
    details.appendChild(readingList);
  }

  layout.appendChild(details);
  card.appendChild(layout);
  return card;
}

export function renderCodeResultTile(
  match: CodeMatch,
  cb: RenderCallbacks,
): HTMLElement {
  const card = el("article", "card is-dense");
  const layout = el("div", "char-layout is-dense");
  layout.appendChild(
    renderGlyphBox(match.entry.char, match.entry.glyphNote, true, {
      onCopy: cb.onCopy,
      onLookup: cb.onLookup,
    }),
  );

  const details = el("div", "char-details");
  const topRow = el("div", "tile-top-row");
  const matchedSet = new Set(match.matchedCodes.map((c) => c.code));
  const fastest = match.entry.codes.length > 1 ? getFastestCode(match.entry.codes) : null;
  const chipList = el("div", "chip-list is-dense");
  for (const code of match.entry.codes) {
    chipList.appendChild(
      renderCodeChip(code, {
        dense: true,
        highlighted: matchedSet.has(code.code),
        fastest: fastest !== null && code.code === fastest,
        onCopy: cb.onCopy,
      }),
    );
  }
  topRow.append(chipList, renderFavoriteButton(match.entry.char, cb));
  details.appendChild(topRow);

  if (match.entry.readings.length === 0) {
    if (!match.entry.glyphNote?.isKana) {
      details.appendChild(el("p", "muted-note", "查無讀音資料"));
    }
  } else {
    const readingList = el("div", "reading-list");
    readingList.style.marginTop = "6px";
    match.entry.readings.forEach((reading, index) => {
      readingList.appendChild(
        renderReadingTile(reading, {
          index,
          total: match.entry.readings.length,
          dense: true,
          showCopy: false,
          onCopy: cb.onCopy,
          onLookup: cb.onLookup,
        }),
      );
    });
    details.appendChild(readingList);
  }

  layout.appendChild(details);
  card.appendChild(layout);
  return card;
}

export function renderWelcomeContent(): HTMLElement {
  const wrap = el("div", "tip-list");
  const tips: Array<{ icon: IconName; title: string; desc: string }> = [
    {
      icon: "textFields",
      title: "以字查碼・點字複製",
      desc: "輸入「嘸蝦米」逐字顯示字碼與最簡打法；點大字可複製該字，點對照字或注音徽章可直接跳轉查詢。",
    },
    {
      icon: "keyboard",
      title: "以碼反查・萬用字元",
      desc: "輸入「OVFF」找精確與前綴符合字；忘記中間碼可打「O?F」或「O*F」。",
    },
    {
      icon: "voice",
      title: "注音・同音・拼音查字",
      desc: "點「ㄅ」展開注音鍵盤，或輸入注音（ㄨˇ）、同音字（'蝦）、拼音（'xia、'wu3）查同音字。",
    },
    {
      icon: "sparkle",
      title: "自動辨識・字根與抽考",
      desc: "免切換繁簡／日文／擴充字；按星號收藏常忘字，並可用上方「字根」「抽考」分頁複習。",
    },
  ];
  for (const tip of tips) {
    const row = el("div", "tip-row");
    const iconBox = el("div", "tip-icon");
    iconBox.appendChild(createIcon(tip.icon));
    const textCol = el("div");
    textCol.append(el("h3", "tip-title", tip.title), el("p", "tip-desc", tip.desc));
    row.append(iconBox, textCol);
    wrap.appendChild(row);
  }
  return wrap;
}

export function renderWelcome(): HTMLElement {
  const card = el("section", "card");
  const head = el("h2", "welcome-head");
  head.append(createIcon("compass"), document.createTextNode("怎麼查？"));
  card.append(head, renderWelcomeContent());
  return card;
}

export function renderHomeShelf(options: {
  favorites: Array<{ char: string; fastestCode: string | null }>;
  history: string[];
  onLookup: (q: string) => void;
  onRemoveHistory: (q: string) => void;
  onClearHistory: () => void;
  onStartFavQuiz: () => void;
}): HTMLElement {
  const wrap = el("div", "home-shelf");

  if (options.favorites.length > 0) {
    const favCard = el("section", "card is-dense");
    const head = el("div", "shelf-head");
    head.appendChild(
      el("h2", "section-label", `常忘字收藏（${options.favorites.length}）`),
    );
    const quizBtn = el("button", "mini-link-btn", "抽考收藏");
    quizBtn.type = "button";
    quizBtn.addEventListener("click", options.onStartFavQuiz);
    head.appendChild(quizBtn);

    const grid = el("div", "fav-grid");
    for (const item of options.favorites) {
      const btn = el("button", "fav-tile");
      btn.type = "button";
      btn.setAttribute("aria-label", `查詢收藏字「${item.char}」`);
      btn.appendChild(el("span", "fav-char", item.char));
      if (item.fastestCode) {
        btn.appendChild(el("span", "fav-code", item.fastestCode));
      }
      btn.addEventListener("click", () => options.onLookup(item.char));
      grid.appendChild(btn);
    }
    favCard.append(head, grid);
    wrap.appendChild(favCard);
  }

  if (options.history.length > 0) {
    const histCard = el("section", "card is-dense");
    const head = el("div", "shelf-head");
    head.appendChild(el("h2", "section-label", "最近查詢"));
    const clearBtn = el("button", "mini-link-btn", "清空");
    clearBtn.type = "button";
    clearBtn.addEventListener("click", options.onClearHistory);
    head.appendChild(clearBtn);

    const list = el("div", "hist-list");
    for (const q of options.history) {
      const pill = el("span", "hist-pill");
      const openBtn = el("button", "hist-open", q);
      openBtn.type = "button";
      openBtn.addEventListener("click", () => options.onLookup(q));
      const delBtn = el("button", "hist-del");
      delBtn.type = "button";
      delBtn.setAttribute("aria-label", `移除歷史「${q}」`);
      delBtn.appendChild(createIcon("clear"));
      delBtn.addEventListener("click", () => options.onRemoveHistory(q));
      pill.append(openBtn, delBtn);
      list.appendChild(pill);
    }
    histCard.append(head, list);
    wrap.appendChild(histCard);
  }

  const details = el("details", "guide-disclosure");
  const summary = el("summary", "guide-summary", "怎麼查？（支援萬用字元、同音字、拼音與字根抽考）");
  const body = el("div", "guide-body");
  body.appendChild(renderWelcomeContent());
  details.append(summary, body);
  wrap.appendChild(details);
  return wrap;
}

export function renderNoCodeMatch(query: string): HTMLElement {
  const card = el("section", "card state-card");
  card.appendChild(createIcon("searchOff"));
  card.appendChild(el("h3", "tip-title", `查無符合「${query}」的字碼`));
  card.appendChild(
    el(
      "p",
      "muted-note",
      "可搭配萬用字元 ?（單一碼）或 *（任意碼）搜尋，例如 O?F 或 O*F。",
    ),
  );
  return card;
}

export function renderNoZhuyinMatch(displayQuery: string): HTMLElement {
  const card = el("section", "card state-card");
  card.appendChild(createIcon("searchOff"));
  card.appendChild(el("h3", "tip-title", `查無注音「${displayQuery}」的字`));
  card.appendChild(
    el(
      "p",
      "muted-note",
      "請確認聲母、介音、韻母與聲調組合是否正確，或清除聲調改查全部同音字。",
    ),
  );
  return card;
}

export function renderNoGenericMatch(title: string, hint: string): HTMLElement {
  const card = el("section", "card state-card");
  card.append(createIcon("searchOff"), el("h3", "tip-title", title), el("p", "muted-note", hint));
  return card;
}

function makeSection(title: string, items: string[]): HTMLElement {
  const sec = el("section", "dialog-section");
  sec.appendChild(el("h3", undefined, title));
  const ul = el("ul", "dialog-list");
  for (const item of items) ul.appendChild(el("li", undefined, item));
  sec.appendChild(ul);
  return sec;
}

function fmtInt(n: number): string {
  return n.toLocaleString("en-US");
}

export function renderAboutDialog(meta: MetaData | null): HTMLDialogElement {
  const dialog = el("dialog", "about-dialog");
  dialog.setAttribute("aria-labelledby", "about-dialog-title");

  const inner = el("div", "dialog-inner");
  const header = el("header", "dialog-header");
  const title = el("h2", "dialog-title", "關於查蝦米（BCSapp）");
  title.id = "about-dialog-title";
  const closeIconBtn = el("button", "icon-btn");
  closeIconBtn.type = "button";
  closeIconBtn.setAttribute("aria-label", "關閉對話框");
  closeIconBtn.appendChild(createIcon("clear"));
  closeIconBtn.addEventListener("click", () => dialog.close());
  header.append(title, closeIconBtn);

  const body = el("div", "dialog-body");
  body.appendChild(
    el(
      "p",
      undefined,
      "查蝦米（BCSapp / BoshiamyCodeSearch App）：整合以字查碼、以碼／萬用字元反查、注音／同音／拼音查字、常忘字收藏與抽考、以及 26 鍵字根與一二碼速查表，全離線執行。",
    ),
  );

  body.appendChild(
    makeSection("功能", [
      "以字查碼：點擊大字複製該字、點擊對照字跳轉查詢、點擊注音徽章查同音字；多碼字自動標示「最簡」。",
      "以碼反查：支援精確＋前綴查詢與萬用字元（O?F、O*F）。",
      "以音查字：點擊「ㄅ」展開雙排列注音鍵盤，或輸入注音（ㄨˇ）、同音字（'蝦）、拼音（'xia、'wu3）；常用字優先排序。",
      "學習輔助：星號收藏常忘字（支援 JSON 匯出／匯入）、最近查詢 12 筆、26 鍵字根與一二碼簡碼表、抽考模式。",
      "跨視窗同步：六種外觀主題（暖紙／晴藍／竹青／墨硯／夜海／松夜）、注音排列、收藏與歷史即時同步。",
    ]),
  );

  body.appendChild(
    makeSection("資料來源", [
      "嘸蝦米碼表（主）：housechou/RIME-Liur2024（liur_Trad、liur_TradToSimp、liur_Japan、liur_TradExt）。",
      "嘸蝦米碼表（輔）：amigo821/my-cin-tables 的 boshiamy261012.cin（liu57a_ersu，© 行易有限公司，Free for non-commercial use）。",
      "讀音：Unicode Unihan 18.0.0；常用字排序依 Big5 Level-1（5,401 字筆畫順）。",
      "繁簡對照：OpenCC TSCharacters.txt / STCharacters.txt（Apache-2.0）。",
      "字型：Noto Sans CJK TC、遍黑體 Plangothic P1、DejaVu Sans（已裁切改名轉 WOFF2，授權檔附於 fonts/）。",
    ]),
  );

  if (meta) {
    const statsSec = el("section", "dialog-section");
    statsSec.appendChild(el("h3", undefined, "收錄資料"));
    const table = el("table", "stats-table");
    const tbody = el("tbody");
    for (const mode of INPUT_MODES) {
      const stats = meta.modes[mode.id];
      if (!stats) continue;
      const tr = el("tr");
      tr.append(
        el("td", undefined, mode.label),
        el("td", undefined, `${fmtInt(stats.chars)} 字 ／ ${fmtInt(stats.codes)} 碼`),
      );
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    statsSec.appendChild(table);
    statsSec.appendChild(
      el(
        "p",
        "muted-note",
        `讀音 ${fmtInt(meta.readings.chars)} 字，其中破音字 ${fmtInt(meta.readings.polyphones)} 字。`,
      ),
    );
    body.appendChild(statsSec);
  }

  const alertBox = el("div", "license-alert");
  const alertTitle = el("h3", "license-alert-title");
  alertTitle.append(createIcon("alert"), document.createTextNode("授權提醒"));
  alertBox.append(
    alertTitle,
    el(
      "p",
      undefined,
      "嘸蝦米碼表著作權屬行易有限公司。liu57a 表僅限非商業使用；RIME-Liur2024 為社群整理、無明確授權聲明。本程式僅供非商業與個人學習使用。",
    ),
  );
  body.appendChild(alertBox);

  body.appendChild(
    el(
      "p",
      "dialog-meta",
      meta ? `參考網站：boshiamy.then.tw · 資料產生時間：${meta.generatedAt}` : "參考網站：boshiamy.then.tw",
    ),
  );

  const footer = el("footer", "dialog-footer");
  const closeBtn = el("button", "btn", "關閉");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", () => dialog.close());
  footer.appendChild(closeBtn);

  inner.append(header, body, footer);
  dialog.appendChild(inner);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  return dialog;
}
