/** How a place has changed since the last finished round: + = up. Pure. */
export type RankChanges = ReadonlyMap<string, number>;
export const NO_CHANGES: RankChanges = new Map();

export function rankChangesOf<R extends { rank: number }>(now: readonly R[], before: readonly R[], id: (row: R) => string): RankChanges {
  const was = new Map(before.map((row) => [id(row), row.rank]));
  return new Map(
    now.flatMap((row) => {
      const rank = was.get(id(row));
      return rank === undefined || rank === row.rank ? [] : [[id(row), rank - row.rank] as const];
    }),
  );
}

/** The changes against the table after `before`; none without an earlier finished round. */
export async function loadRankChanges<R extends { rank: number }>(
  now: readonly R[],
  before: number | null | undefined,
  id: (row: R) => string,
  tableAfter: (round: number) => Promise<readonly R[]>,
): Promise<RankChanges> {
  return before == null ? NO_CHANGES : rankChangesOf(now, await tableAfter(before), id);
}
