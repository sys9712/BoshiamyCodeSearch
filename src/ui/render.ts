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
): HTMLElement {
  const col = el("div", "glyph-col");
  const box = el("div", compact ? "glyph-box is-compact" : "glyph-box", char);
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
        "span",
        compact ? "note-target is-compact" : "note-target",
        note.target,
      );
      target.dataset.testid = `note-target-${char}`;
      noteRow.appendChild(target);
    }
    col.appendChild(noteRow);
  }
  return col;
}

export function renderCodeChip(
  entry: CodeEntry,
  options: { dense?: boolean; highlighted?: boolean; onCopy: CopyHandler },
): HTMLButtonElement {
  const btn = el("button", "code-chip");
  btn.type = "button";
  if (options.dense) btn.classList.add("is-dense");
  if (options.highlighted) btn.classList.add("is-highlighted");
  if (entry.flag !== CodeFlag.Standard) btn.classList.add("is-secondary");
  btn.title = "點擊複製字碼";
  btn.setAttribute("aria-label", `複製字碼 ${entry.code}`);
  btn.dataset.code = entry.code;

  const text = el("span", "code-text", entry.code);
  btn.appendChild(text);

  if (entry.flag !== CodeFlag.Standard) {
    const badgeClass =
      entry.flag === CodeFlag.Short ? "code-badge is-short" : "code-badge is-supp";
    btn.appendChild(el("span", badgeClass, CODE_FLAG_LABELS[entry.flag]));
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
  },
): HTMLElement {
  const row = el("div", options.dense ? "reading-row is-dense" : "reading-row");
  if (options.total > 1) {
    row.appendChild(el("span", "reading-index", String(options.index + 1)));
  }
  row.append(
    el("span", "zhuyin-pill", reading.zhuyin),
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

export function renderCharacterCard(
  lookup: CharacterLookup,
  onCopy: CopyHandler,
): HTMLElement {
  const card = el("article", "card");
  if (!lookup.entry) {
    const layout = el("div", "char-layout is-dense");
    const box = el("div", "glyph-box is-missing", lookup.text);
    const details = el("div", "char-details");
    const title = el("h3", "tip-title", "查無此字");
    const desc = el("p", "muted-note", `「${lookup.text}」不在收錄的字集中。`);
    details.append(title, desc);
    layout.append(box, details);
    card.appendChild(layout);
    return card;
  }

  const entry = lookup.entry;
  const layout = el("div", "char-layout");
  layout.appendChild(renderGlyphBox(entry.char, entry.glyphNote, false));

  const details = el("div", "char-details");
  details.appendChild(el("h3", "section-label", "嘸蝦米字碼"));
  if (entry.codes.length === 0) {
    details.appendChild(el("p", "muted-note", "查無字碼"));
  } else {
    const chipList = el("div", "chip-list");
    for (const code of entry.codes) {
      chipList.appendChild(renderCodeChip(code, { onCopy }));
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
          onCopy,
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
  onCopy: CopyHandler,
): HTMLElement {
  const card = el("article", "card is-dense");
  const layout = el("div", "char-layout is-dense");
  layout.appendChild(renderGlyphBox(match.entry.char, match.entry.glyphNote, true));

  const details = el("div", "char-details");
  const matchedSet = new Set(match.matchedCodes.map((c) => c.code));
  const chipList = el("div", "chip-list is-dense");
  for (const code of match.entry.codes) {
    chipList.appendChild(
      renderCodeChip(code, {
        dense: true,
        highlighted: matchedSet.has(code.code),
        onCopy,
      }),
    );
  }
  details.appendChild(chipList);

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
          onCopy,
        }),
      );
    });
    details.appendChild(readingList);
  }

  layout.appendChild(details);
  card.appendChild(layout);
  return card;
}

export function renderWelcome(): HTMLElement {
  const card = el("section", "card");
  const head = el("h2", "welcome-head");
  head.append(createIcon("compass"), document.createTextNode("怎麼查？"));
  card.appendChild(head);

  const tips: Array<{ icon: IconName; title: string; desc: string }> = [
    {
      icon: "textFields",
      title: "以字查碼",
      desc: "輸入「嘸蝦米」→ 逐字顯示 OEK、CFA、MN 等嘸蝦米字碼，並附上讀音。",
    },
    {
      icon: "keyboard",
      title: "以碼查字",
      desc: "輸入「OVFF」→ 找出所有符合的字；邊打邊顯示前綴符合的結果。",
    },
    {
      icon: "voice",
      title: "以注音查字與三種讀音",
      desc: "點擊搜尋欄旁的「ㄅ」展開注音鍵盤，或直接輸入注音查同音字；每個字皆附注音、漢語拼音、通用拼音。",
    },
    {
      icon: "sparkle",
      title: "自動辨識與標註",
      desc: "免切換模式，同時查詢繁中、簡中、日文與擴充字。大字框下方會標示「簡 对」「繁 對」「擴充字」或假名對照，對照字以放大字級與底色凸顯。",
    },
  ];

  const list = el("div", "tip-list");
  for (const tip of tips) {
    const row = el("div", "tip-row");
    const iconBox = el("div", "tip-icon");
    iconBox.appendChild(createIcon(tip.icon));
    const textCol = el("div");
    textCol.append(el("h3", "tip-title", tip.title), el("p", "tip-desc", tip.desc));
    row.append(iconBox, textCol);
    list.appendChild(row);
  }
  card.appendChild(list);
  return card;
}

export function renderNoCodeMatch(query: string): HTMLElement {
  const card = el("section", "card state-card");
  card.appendChild(createIcon("searchOff"));
  card.appendChild(el("h3", "tip-title", `查無符合「${query}」的字碼`));
  card.appendChild(
    el(
      "p",
      "muted-note",
      "請確認輸入的嘸蝦米字碼是否正確。擴充字（罕用字）的字碼通常以 ; 結尾，日文假名的字碼常含逗號或句點。",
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

function makeSection(title: string, items: string[]): HTMLElement {
  const sec = el("section", "dialog-section");
  sec.appendChild(el("h3", undefined, title));
  const ul = el("ul", "dialog-list");
  for (const item of items) {
    ul.appendChild(el("li", undefined, item));
  }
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
      "查蝦米（BCSapp / BoshiamyCodeSearch App）：以字查碼、以碼查字、以注音查字，附注音、漢語拼音、通用拼音三種讀音。所有資料與 WOFF2 字型皆打包於本機，可完全離線使用。",
    ),
  );

  body.appendChild(
    makeSection("功能", [
      "以字查碼：輸入單字或整段文字，逐字顯示字碼、讀音與字元標註。",
      "以碼查字：輸入嘸蝦米碼（如 OVFF），完全相同者優先，其餘為前綴符合的字；同時查詢繁中、簡中、日文與擴充字。",
      "以注音查字：點選「ㄅ」展開可收放螢幕注音鍵盤（支援順序分區／標準大千切換），或直接輸入注音查詢同音字與字碼。",
      "六種外觀主題：暖紙、晴藍、竹青（淺色）與墨硯、夜海、松夜（暗色），可於右上角「設定」隨時切換。",
      "字元標註：繁體字標示「簡」與對應簡體，簡體字標示「繁」與對應繁體，擴充字標示「擴充字」，日文假名標示平假名↔片假名對照；對照字會放大並加上底色。",
      "點擊字碼徽章或讀音列的複製圖示即可複製。「簡碼」為 RIME ~ 簡碼／替代拆碼；「補充」為僅見於 liu57a 表者；未加標籤者為標準碼。",
    ]),
  );

  body.appendChild(
    makeSection("資料來源", [
      "嘸蝦米碼表（主）：housechou/RIME-Liur2024（liur_Trad、liur_TradToSimp、liur_Japan、liur_TradExt）。",
      "嘸蝦米碼表（輔）：amigo821/my-cin-tables 的 boshiamy261012.cin（liu57a_ersu，© 行易有限公司，Free for non-commercial use）。",
      "讀音：Unicode Unihan 18.0.0 的 kMandarin、kXHC1983、kTGHZ2013、kHanyuPinyin。",
      "繁簡對照：OpenCC TSCharacters.txt（繁→簡）與 STCharacters.txt（簡→繁），皆取第一候選（Apache-2.0）。",
      "字型：Noto Sans CJK TC（SIL OFL 1.1）、遍黑體 Plangothic P1（SIL OFL 1.1）、DejaVu Sans（Bitstream Vera／DejaVu）；已裁切並轉為 WOFF2，改名為 BoshiamySans／BoshiamyRare／BoshiamySymbols，授權檔附於 fonts/。",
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

  const metaNote = el(
    "p",
    "dialog-meta",
    meta ? `參考網站：boshiamy.then.tw · 資料產生時間：${meta.generatedAt}` : "參考網站：boshiamy.then.tw",
  );
  body.appendChild(metaNote);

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
