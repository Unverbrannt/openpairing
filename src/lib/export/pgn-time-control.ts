// A time control as the arbiter wrote it ("90+30", "90/40+30+30", "15 min +
// 5 s") as the PGN tag: seconds, sections joined by ":" ("40/5400+30:1800+30").
// Null for a text that names no time surely: the tag is optional. Pure.

const SECONDS = /^(s|sec|secs|sek|sekunden?|seconds?|'')$/;
const MINUTES = /^(m|min|mins|minuten?|minutes?|')$/;

interface Part {
  value: number;
  unit: "min" | "s" | null;
  /** "90/40": the moves of the period. */
  moves: number | null;
  /** Said to be per move. */
  perMove: boolean;
}

function readPart(text: string): Part | null {
  let rest = text.trim().replace(/[.]$/, "");
  const perMove = /(\/|pro|per|je)\s*(zug|move)$/.test(rest);
  rest = rest.replace(/\s*(\/|pro|per|je)\s*(zug|move)$/, "").trim().replace(/[.]$/, "");
  const match = rest.match(/^(\d+(?:\.\d+)?)\s*([a-z]+|'{1,2})?\.?(?:\s*\/\s*(\d+)\s*(?:züge|zuege|moves)?\.?)?$/);
  if (!match) return null;
  const word = match[2];
  const unit = word === undefined ? null : SECONDS.test(word) ? "s" : MINUTES.test(word) ? "min" : undefined;
  if (unit === undefined) return null;
  return { value: Number(match[1]), unit, moves: match[3] ? Number(match[3]) : null, perMove };
}

export function pgnTimeControl(text: string | null | undefined): string | null {
  const clean = (text ?? "").toLowerCase().replace(/[“”"″]/g, "''").replace(/[’′]/g, "'").replace(/,/g, ".").replace(/\b(plus|und|and)\b/g, "+").trim();
  if (!clean) return null;
  const parts = clean.split("+").map(readPart);
  if (parts.length > 4 || parts.some((p) => p === null)) return null;
  const all = parts as Part[];

  // The last one is the increment, unless it is a period of its own: "90/40+30"
  // is 40 moves in 90 minutes, then 30 minutes for the rest.
  const last = all[all.length - 1];
  const onePeriodBefore = all.length === 2 && all[0].moves !== null;
  const isIncrement = all.length > 1 && last.moves === null && last.unit !== "min" && (last.perMove || last.unit === "s" || !onePeriodBefore);
  const periods = isIncrement ? all.slice(0, -1) : all;
  // "900+10" is in seconds already: nobody plays 900 minutes.
  if (periods.some((p) => p.perMove || p.unit === "s" || p.value <= 0 || p.value > 300)) return null;
  // Every period but the last needs its moves.
  if (periods.slice(0, -1).some((p) => p.moves === null)) return null;
  const increment = isIncrement && last.value > 0 ? `+${last.value}` : "";
  return periods.map((p) => `${p.moves === null ? "" : `${p.moves}/`}${Math.round(p.value * 60)}${increment}`).join(":");
}
