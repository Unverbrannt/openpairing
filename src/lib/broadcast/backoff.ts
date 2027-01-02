// The time until a source is asked again. Pure, client-safe.

export const POLL_SECONDS_MIN = 0.5;
const LONGEST_MS = 60_000;

/** 0 means "as fast as possible". */
export const pollSecondsOf = (entered: number): number => (entered === 0 ? POLL_SECONDS_MIN : entered);

/** The set interval; after failures in a row twice, four times … as long, at most a minute (or the interval itself). */
export function nextPollMs(pollSeconds: number, failures: number): number {
  const own = pollSeconds * 1_000;
  return failures <= 0 ? own : Math.max(own, Math.min(LONGEST_MS, Math.max(own, 1_000) * 2 ** Math.min(failures, 10)));
}
