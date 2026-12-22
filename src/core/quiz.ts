import { getFastestCode } from "./search";
import { CodeFlag, type CharacterEntry } from "./types";

export type QuizSource = "favorites" | "short2" | "common";

export interface QuizCheckResult {
  correct: boolean;
  input: string;
  matchedCode?: string;
  isShort: boolean;
  fastestCode: string;
  allCodes: string[];
}

export interface QuizStats {
  answered: number;
  correct: number;
  streak: number;
  missed: string[];
}

export function createQuizStats(): QuizStats {
  return { answered: 0, correct: 0, streak: 0, missed: [] };
}

/** 判定作答是否符合該字任一標準碼或簡碼（忽略空白與大小寫）。 */
export function checkQuizAnswer(
  entry: CharacterEntry,
  rawInput: string,
): QuizCheckResult {
  const normalized = rawInput.replace(/\s+/g, "").toUpperCase();
  const matched = entry.codes.find((c) => c.code === normalized);
  const fastestCode = getFastestCode(entry.codes) ?? "";
  return {
    correct: Boolean(matched),
    input: normalized,
    matchedCode: matched?.code,
    isShort: matched?.flag === CodeFlag.Short,
    fastestCode,
    allCodes: entry.codes.map((c) => c.code),
  };
}

/** 取得提示：level=1 顯示最簡碼首碼，level=2 顯示完整字碼。 */
export function getQuizHint(entry: CharacterEntry, level: 1 | 2): string {
  const fastest = getFastestCode(entry.codes) ?? "";
  if (!fastest) return "";
  if (level === 1) {
    return `${fastest[0]}${"·".repeat(Math.max(0, fastest.length - 1))}`;
  }
  return entry.codes.map((c) => c.code).join("、");
}

export function recordQuizResult(
  stats: QuizStats,
  char: string,
  correct: boolean,
): QuizStats {
  const missed = correct
    ? stats.missed
    : stats.missed.includes(char)
      ? stats.missed
      : [...stats.missed, char];
  return {
    answered: stats.answered + 1,
    correct: stats.correct + (correct ? 1 : 0),
    streak: correct ? stats.streak + 1 : 0,
    missed,
  };
}

export function pickNextQuizEntry(
  pool: readonly CharacterEntry[],
  prevChar?: string,
  rng: () => number = Math.random,
): CharacterEntry | null {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  let idx = Math.floor(rng() * pool.length);
  if (pool[idx].char === prevChar) {
    idx = (idx + 1) % pool.length;
  }
  return pool[idx];
}
