/** The rules in short: rounds in a row with the same points are one line. Pure, client-safe. */
import type { ByePoints, ByeRules } from "./rules";

export interface ByeRuleLine {
  rounds: string;
  points: ByePoints | null;
}

export function byeRuleLines(rules: Pick<ByeRules, "rounds">): ByeRuleLine[] {
  const out: { from: number; to: number; points: ByePoints | null }[] = [];
  rules.rounds.forEach((points, i) => {
    const last = out.at(-1);
    if (last && last.points === points) last.to = i + 1;
    else out.push({ from: i + 1, to: i + 1, points });
  });
  return out.map((l) => ({ rounds: l.from === l.to ? `${l.from}` : `${l.from}–${l.to}`, points: l.points }));
}
