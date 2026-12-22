import {
  checkQuizAnswer,
  createQuizStats,
  getQuizHint,
  pickNextQuizEntry,
  type QuizCheckResult,
  type QuizSource,
  recordQuizResult,
} from "../core/quiz";
import type { CharacterEntry } from "../core/types";
import { createIcon } from "./icons";

export interface QuizViewOptions {
  getPool: (source: QuizSource) => CharacterEntry[];
  isFavorite: (ch: string) => boolean;
  onToggleFavorite: (ch: string) => void;
  onLookup: (ch: string) => void;
}

export function createQuizView(options: QuizViewOptions): {
  element: HTMLElement;
  refresh(): void;
  setSource(next: QuizSource): void;
} {
  let source: QuizSource = "short2";
  let stats = createQuizStats();
  let current: CharacterEntry | null = null;
  let hintLevel: 0 | 1 | 2 = 0;
  let lastResult: QuizCheckResult | null = null;

  const container = document.createElement("section");
  container.className = "quiz-view";
  container.setAttribute("aria-label", "常忘字抽考");

  const nextQuestion = () => {
    const pool = options.getPool(source);
    current = pickNextQuizEntry(pool, current?.char);
    hintLevel = 0;
    lastResult = null;
    render();
  };

  const render = () => {
    container.replaceChildren();

    // Source selector
    const topBar = document.createElement("div");
    topBar.className = "quiz-topbar";

    const sourceTabs = document.createElement("div");
    sourceTabs.className = "sub-tabs";
    const sources: Array<{ id: QuizSource; label: string }> = [
      { id: "favorites", label: "常忘字收藏" },
      { id: "short2", label: "一二碼簡碼" },
      { id: "common", label: "常用字隨機" },
    ];
    for (const s of sources) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = source === s.id ? "sub-tab is-active" : "sub-tab";
      btn.setAttribute("aria-pressed", String(source === s.id));
      btn.textContent = s.label;
      btn.addEventListener("click", () => {
        source = s.id;
        nextQuestion();
      });
      sourceTabs.appendChild(btn);
    }

    const statLine = document.createElement("div");
    statLine.className = "quiz-stats";
    const acc = stats.answered > 0 ? Math.round((stats.correct / stats.answered) * 100) : 0;
    statLine.textContent = `連對 ${stats.streak} · 正確率 ${acc}%（${stats.correct}/${stats.answered}）`;

    topBar.append(sourceTabs, statLine);
    container.appendChild(topBar);

    const pool = options.getPool(source);
    if (pool.length === 0) {
      const empty = document.createElement("div");
      empty.className = "card state-card";
      const title = document.createElement("h3");
      title.className = "tip-title";
      title.textContent = source === "favorites" ? "尚未收藏任何常忘字" : "查碼資料尚未載入";
      const desc = document.createElement("p");
      desc.className = "muted-note";
      desc.textContent =
        source === "favorites"
          ? "先在「查碼」分頁點擊字卡右上角星號加入收藏，或直接切換練習常用字。"
          : "請稍候再試。";
      empty.append(title, desc);
      if (source === "favorites") {
        const switchBtn = document.createElement("button");
        switchBtn.type = "button";
        switchBtn.className = "btn";
        switchBtn.textContent = "改練一二碼簡碼";
        switchBtn.addEventListener("click", () => {
          source = "short2";
          nextQuestion();
        });
        empty.appendChild(switchBtn);
      }
      container.appendChild(empty);
      return;
    }

    if (!current || !pool.some((e) => e.char === current!.char)) {
      current = pickNextQuizEntry(pool);
      hintLevel = 0;
      lastResult = null;
    }
    const entry = current!;

    const card = document.createElement("div");
    card.className = "card quiz-card";

    const glyph = document.createElement("div");
    glyph.className = "glyph-box quiz-glyph";
    glyph.textContent = entry.char;

    const readings = document.createElement("div");
    readings.className = "quiz-readings";
    if (entry.readings.length > 0) {
      readings.textContent = entry.readings
        .slice(0, 3)
        .map((r) => r.zhuyin)
        .join(" / ");
    }

    const form = document.createElement("form");
    form.className = "quiz-form";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "quiz-input";
    input.placeholder = "輸入嘸蝦米字碼…";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", "輸入嘸蝦米字碼");

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.className = "btn is-primary";
    submitBtn.textContent = lastResult ? "下一題" : "送出";

    form.append(input, submitBtn);

    const submit = () => {
      if (lastResult) {
        nextQuestion();
        return;
      }
      const value = input.value.trim();
      if (!value) return;
      const result = checkQuizAnswer(entry, value);
      lastResult = result;
      stats = recordQuizResult(stats, entry.char, result.correct);
      render();
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (e.isComposing || e.keyCode === 229) return;
      if (!e.repeat) submit();
    });

    const actions = document.createElement("div");
    actions.className = "quiz-actions";

    const hintBtn = document.createElement("button");
    hintBtn.type = "button";
    hintBtn.className = "btn";
    hintBtn.textContent = hintLevel === 0 ? "提示首碼" : "顯示答案";
    hintBtn.disabled = hintLevel >= 2;
    hintBtn.addEventListener("click", () => {
      hintLevel = hintLevel === 0 ? 1 : 2;
      render();
    });

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "btn";
    skipBtn.textContent = "下一題";
    skipBtn.addEventListener("click", nextQuestion);

    const fav = options.isFavorite(entry.char);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = "btn";
    favBtn.setAttribute("aria-pressed", String(fav));
    favBtn.append(
      createIcon(fav ? "starFilled" : "star"),
      document.createTextNode(fav ? "已收藏" : "加入收藏"),
    );
    favBtn.addEventListener("click", () => {
      options.onToggleFavorite(entry.char);
      render();
    });

    actions.append(hintBtn, skipBtn, favBtn);
    card.append(glyph, readings, form);

    if (hintLevel > 0 && !lastResult) {
      const hintBox = document.createElement("p");
      hintBox.className = "quiz-hint";
      hintBox.textContent = `提示：${getQuizHint(entry, hintLevel as 1 | 2)}`;
      card.appendChild(hintBox);
    }

    if (lastResult) {
      const fb = document.createElement("div");
      fb.className = lastResult.correct ? "quiz-feedback is-ok" : "quiz-feedback is-bad";
      fb.setAttribute("role", "status");
      const summary = lastResult.correct
        ? `答對了！命中${lastResult.isShort ? "簡碼" : "字碼"}「${lastResult.matchedCode}」（全部：${lastResult.allCodes.join("、")}）`
        : `答錯了（輸入 ${lastResult.input}），最簡碼為「${lastResult.fastestCode}」，全部：${lastResult.allCodes.join("、")}`;
      fb.textContent = summary;
      card.appendChild(fb);
    }

    card.appendChild(actions);
    container.appendChild(card);

    if (stats.missed.length > 0) {
      const missedCard = document.createElement("div");
      missedCard.className = "card";
      const h = document.createElement("h3");
      h.className = "section-label";
      h.textContent = `本輪錯題（${stats.missed.length} 字，點擊查碼）`;
      const list = document.createElement("div");
      list.className = "chip-list is-dense";
      for (const ch of stats.missed) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "example-chip";
        b.textContent = ch;
        b.addEventListener("click", () => options.onLookup(ch));
        list.appendChild(b);
      }
      missedCard.append(h, list);
      container.appendChild(missedCard);
    }

    queueMicrotask(() => {
      if (container.isConnected) {
        if (lastResult) submitBtn.focus();
        else input.focus();
      }
    });
  };

  return {
    element: container,
    refresh: render,
    setSource(next: QuizSource) {
      source = next;
      nextQuestion();
    },
  };
}
