/** The name of an opening by its position: transpositions find the same one. */
import { OPENINGS } from "./openings-data";

export interface OpeningName {
  eco: string;
  name: string;
}
let table: Map<string, OpeningName> | null = null;

export function openingAt(fen: string): OpeningName | null {
  table ??= new Map(OPENINGS.split("|").map((row) => {
    const [position, eco, name] = row.split(";");
    return [position, { eco, name }];
  }));
  return table.get(fen.split(" ").slice(0, 4).join(" ")) ?? null;
}

/** "Sicilian Defense: Najdorf Variation" → "Sicilian Defense": what statistics and filters group by. */
export const openingFamily = (name: string): string => name.split(":")[0].trim();
