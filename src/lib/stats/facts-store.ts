/**
 * The facts of games, read from their moves once and kept under the PGN's
 * hash: a corrected game has another hash and is read again.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/ingest/hash";
import { FACTS_VERSION, readGameFacts, type GameFacts } from "./facts";

/** PGN → its facts; a PGN without a legal move has none. */
export async function loadGameFacts(pgns: readonly string[]): Promise<Map<string, GameFacts>> {
  const byHash = new Map([...new Set(pgns)].map((pgn) => [sha256(pgn), pgn]));
  const out = new Map<string, GameFacts>();
  if (byHash.size === 0) return out;
  const kept = await db.gameFacts.findMany({ where: { pgnHash: { in: [...byHash.keys()] }, version: FACTS_VERSION } });
  for (const row of kept) if (row.facts) out.set(byHash.get(row.pgnHash)!, row.facts as unknown as GameFacts);
  const known = new Set(kept.map((r) => r.pgnHash));
  const fresh: { pgnHash: string; facts: GameFacts }[] = [];
  for (const [pgnHash, pgn] of byHash) {
    if (known.has(pgnHash)) continue;
    const facts = readGameFacts(pgn);
    if (!facts) continue;
    out.set(pgn, facts);
    fresh.push({ pgnHash, facts });
    // Other requests get their turn while many games are read.
    if (fresh.length % 10 === 0) await new Promise((r) => setImmediate(r));
  }
  if (fresh.length > 0) {
    await db.gameFacts.deleteMany({ where: { pgnHash: { in: fresh.map((r) => r.pgnHash) } } });
    await db.gameFacts.createMany({ data: fresh.map((r) => ({ ...r, version: FACTS_VERSION, facts: r.facts as unknown as Prisma.InputJsonValue })), skipDuplicates: true });
  }
  return out;
}
