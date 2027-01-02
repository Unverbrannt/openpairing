/** Thinking times from the clock times of a game. Pure. */
import type { GameFacts } from "./facts";

export const TIME_TROUBLE_SECONDS = 60;

/** Seconds per own move, from the second on (the first has nothing before it); empty without an increment that is known. */
export function thinkingTimes(f: GameFacts, side: "white" | "black", increment: number | null): { move: number; seconds: number }[] {
  const clocks = f.clocks?.[side] ?? [];
  const added = f.increment ?? increment;
  if (added === null) return [];
  return clocks.flatMap((now, i) => {
    const before = i > 0 ? clocks[i - 1] : null;
    if (now === null || before === null) return [];
    const seconds = before + added - now;
    // More time than before: a new period began, or the clock was set.
    return seconds < 0 ? [] : [{ move: i + 1, seconds }];
  });
}
/** Own moves made with less than a minute left. */
export const movesInTrouble = (f: GameFacts, side: "white" | "black"): number => (f.clocks?.[side] ?? []).filter((c) => c !== null && c < TIME_TROUBLE_SECONDS).length;
export const hasClocks = (f: GameFacts, side: "white" | "black"): boolean => (f.clocks?.[side] ?? []).some((c) => c !== null);
