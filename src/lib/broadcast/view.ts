// How late the live games are seen. Everything that answers to the public reads
// its games through one of these views and `gamesAsOf` (states.ts). Pure;
// viewer.ts reads who is looking.

/** Minutes. */
export const BROADCAST_DELAY_MAX = 120;

export interface BroadcastView {
  /** Games are shown as they stood then; null = as they are. */
  cutoff: Date | null;
  delayMinutes: number;
  /** Seen at once although the public waits: the page says so. */
  undelayed: boolean;
}

/** As it is: the projector and the arbiter's own pages. */
export const LIVE_VIEW: BroadcastView = { cutoff: null, delayMinutes: 0, undelayed: false };

/** What everybody may see of a tournament read already. */
export const publicViewOf = (t: { broadcastDelayMinutes?: number | null } | null | undefined): BroadcastView => {
  const delayMinutes = t?.broadcastDelayMinutes ?? 0;
  return { cutoff: delayMinutes > 0 ? new Date(Date.now() - delayMinutes * 60_000) : null, delayMinutes, undelayed: false };
};
