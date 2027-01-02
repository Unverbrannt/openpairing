/** `db.round.findMany` of a tournament whose rounds are all finished: no row for the query of those under way. */
export function finishedRounds(rows: readonly object[]) {
  return async (args?: { where?: { status?: unknown } }) => {
    const status = args?.where?.status as { in?: string[] } | string | undefined;
    return typeof status === "object" && status.in && !status.in.includes("COMPLETED") ? [] : [...rows];
  };
}
