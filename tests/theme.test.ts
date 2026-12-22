import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const TOKENS_PATH = resolve(process.cwd(), "src/ui/tokens.css");
const THEME_IDS = ["paper", "sky", "sage", "ink", "ocean", "forest"] as const;

function parseThemeVars(css: string, themeId: string): Record<string, string> {
  const regex = new RegExp(`html\\[data-theme="${themeId}"\\]\\s*\\{([^}]*)\\}`, "m");
  const match = css.match(regex);
  if (!match) throw new Error(`Missing CSS block for theme ${themeId}`);
  const vars: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const m = line.match(/(--[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/);
    if (m) vars[m[1]] = m[2].toLowerCase();
  }
  return vars;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const PAIRS: ReadonlyArray<[string, string]> = [
  ["--text-primary", "--bg-canvas"],
  ["--text-primary", "--bg-surface"],
  ["--text-secondary", "--bg-canvas"],
  ["--text-secondary", "--bg-surface"],
  ["--accent-fg", "--accent"],
  ["--accent-soft-fg", "--accent-soft"],
  ["--badge-short-fg", "--badge-short-bg"],
  ["--badge-supp-fg", "--badge-supp-bg"],
  ["--kana-source-fg", "--kana-source-bg"],
  ["--kana-target-fg", "--kana-target-bg"],
  ["--counterpart-fg", "--counterpart-bg"],
  ["--zhuyin-fg", "--zhuyin-bg"],
  ["--danger-fg", "--danger-bg"],
  ["--toast-fg", "--toast-bg"],
];

describe("6 Themes WCAG AA Contrast", () => {
  const css = readFileSync(TOKENS_PATH, "utf-8");

  for (const id of THEME_IDS) {
    it(`theme "${id}" meets >= 4.5:1 contrast for all semantic pairs`, () => {
      const vars = parseThemeVars(css, id);
      for (const [fgKey, bgKey] of PAIRS) {
        expect(vars[fgKey], `${id} missing ${fgKey}`).toBeDefined();
        expect(vars[bgKey], `${id} missing ${bgKey}`).toBeDefined();
        const ratio = contrastRatio(vars[fgKey], vars[bgKey]);
        expect(
          ratio,
          `${id} ${fgKey} (${vars[fgKey]}) on ${bgKey} (${vars[bgKey]}) = ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
