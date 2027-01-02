// The broadcast games linked to a pairing (docs/plans/broadcast-local-folder-and-pgn-export.md).
// An ordinary pairing has one; an encounter has one per game, told apart by
// `BroadcastGame.gameNo`. Pure, client-safe.

/** The one game a list shows for a pairing: the one being played, else the last one. */
export function shownBroadcastGame<G extends { status: string }>(games: readonly G[] | null | undefined): G | null {
  return games?.find((g) => g.status === "LIVE") ?? games?.at(-1) ?? null;
}

/** {@link shownBroadcastGame} for every pairing of a round; `games` in the order of their numbers. */
export function shownGameByLink<G extends { status: string }>(games: readonly G[], linkOf: (game: G) => string | null): Map<string, G> {
  const byLink = new Map<string, G>();
  for (const g of games) {
    const link = linkOf(g);
    if (link && byLink.get(link)?.status !== "LIVE") byLink.set(link, g);
  }
  return byLink;
}

/** The matcher's id of one game: the pairing's own id for game 1, `<id>#<n>` for game n of an encounter. */
export const linkIdOf = (pairingId: string, gameNo = 1): string => (gameNo > 1 ? `${pairingId}#${gameNo}` : pairingId);

/** The reverse of {@link linkIdOf}. */
export function parseLinkId(linkId: string): { id: string; gameNo: number } {
  const at = linkId.indexOf("#");
  return at < 0 ? { id: linkId, gameNo: 1 } : { id: linkId.slice(0, at), gameNo: Number(linkId.slice(at + 1)) };
}

/** What a stored row is linked to, as the matcher names it; null while unmatched. */
export function linkOfRow(row: { pairingId: string | null; boardPairingId: string | null; gameNo?: number }): string | null {
  return row.pairingId ? linkIdOf(row.pairingId, row.gameNo) : row.boardPairingId;
}
