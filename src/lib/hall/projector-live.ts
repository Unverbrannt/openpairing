/**
 * The live boards of the projector: how many, how often they change, which
 * stay, how long a finished one is still shown
 * (docs/plans/broadcast-delay-results-projector.md). One setting per
 * tournament, so every projector follows it at once. Pure, client-safe.
 */
import { z } from "zod";

/** The choices offered; any number up to the largest is allowed. */
export const LIVE_SLOT_CHOICES = [1, 2, 4, 6, 8] as const;
export const LIVE_LIMITS = { slots: [1, 12], seconds: [3, 600], lingerMinutes: [0, 120] } as const;

const whole = (key: keyof typeof LIVE_LIMITS) => z.number().int().min(LIVE_LIMITS[key][0]).max(LIVE_LIMITS[key][1]);

export const projectorLiveSchema = z.object({
  slots: whole("slots"),
  seconds: whole("seconds"),
  /** `boardKey`s, in the order they are shown. */
  fixed: z.array(z.string().regex(/^\d+(\.\d+)?$/)).max(LIVE_LIMITS.slots[1]),
  lingerMinutes: whole("lingerMinutes"),
});
export type ProjectorLive = z.infer<typeof projectorLiveSchema>;
export const PROJECTOR_LIVE_DEFAULTS: ProjectorLive = { slots: 4, seconds: 15, fixed: [], lingerMinutes: 5 };

export function readProjectorLive(stored: string | null | undefined): ProjectorLive {
  try {
    const parsed = projectorLiveSchema.safeParse({ ...PROJECTOR_LIVE_DEFAULTS, ...(JSON.parse(stored ?? "{}") as object) });
    return parsed.success ? parsed.data : PROJECTOR_LIVE_DEFAULTS;
  } catch {
    return PROJECTOR_LIVE_DEFAULTS;
  }
}

export interface LiveGame {
  id: string;
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  board: number | null;
  match: number | null;
  endedAt: string | null;
}

/** "7", or "2.3" for board 3 of the second team match: the same board in every round. */
export const boardKey = (g: Pick<LiveGame, "board" | "match">): string | null => (g.board === null ? null : g.match === null ? String(g.board) : `${g.match}.${g.board}`);

/** The games that may be on the screen: every running one, a finished one for a while. Running ones of one board come first. */
export function gamesOnShow<G extends LiveGame>(games: readonly G[], lingerMinutes: number, now: number): G[] {
  return games.filter((g) => g.status !== "FINISHED" || (g.endedAt !== null && Date.parse(g.endedAt) + lingerMinutes * 60_000 > now));
}

export interface LiveSlots {
  /** The games shown, place by place. */
  ids: string[];
  /** The last changing game shown: the next change goes on behind it. */
  cursor: string | null;
}
export const NO_SLOTS: LiveSlots = { ids: [], cursor: null };

/**
 * What the places show next. `turn`: the time for a change is over; otherwise
 * only the games gone are replaced, each by the next one, and no other board
 * moves.
 */
export function nextSlots(prev: LiveSlots, onShow: readonly LiveGame[], live: Pick<ProjectorLive, "slots" | "fixed">, turn: boolean): LiveSlots {
  const fixed: string[] = [];
  for (const key of live.fixed) {
    const there = onShow.filter((g) => boardKey(g) === key);
    const game = there.find((g) => g.status === "LIVE") ?? there.at(-1);
    if (game && fixed.length < live.slots) fixed.push(game.id);
  }
  const queue = onShow.map((g) => g.id).filter((id) => !fixed.includes(id));
  const places = Math.min(live.slots - fixed.length, queue.length);
  if (places === 0) return { ids: fixed, cursor: prev.cursor };

  const stay = prev.ids.filter((id) => queue.includes(id)).slice(0, places);
  const changing = turn && queue.length > places;
  // Keeps its place: the one that left is replaced where it was.
  const rotating: (string | null)[] = changing ? Array.from({ length: places }, () => null) : keepPlaces(prev.ids.filter((id) => !fixed.includes(id)), stay, places);

  let cursor = prev.cursor;
  const start = cursor === null ? 0 : queue.indexOf(cursor) + 1;
  // Behind the last one shown, from the front again at the end; what is on the screen comes last.
  const order = [...queue.slice(start), ...queue.slice(0, start)];
  const waiting = changing ? [...order.filter((id) => !stay.includes(id)), ...order.filter((id) => stay.includes(id))] : order.filter((id) => !stay.includes(id));
  for (let i = 0; i < places; i++) {
    if (rotating[i] !== null) continue;
    const next = waiting.shift();
    if (next === undefined) break;
    rotating[i] = next;
    cursor = next;
  }
  return { ids: [...fixed, ...rotating.filter((id): id is string => id !== null)], cursor };
}

/** The places as they were, null where a game left; too many: the first ones stay. */
function keepPlaces(before: readonly string[], stay: readonly string[], places: number): (string | null)[] {
  const kept: (string | null)[] = before.map((id) => (stay.includes(id) ? id : null));
  while (kept.length < places) kept.push(null);
  for (let i = kept.length - 1; i >= 0 && kept.length > places; i--) if (kept[i] === null) kept.splice(i, 1);
  return kept.slice(0, places);
}

/** How the boards stand on the screen. */
export interface LiveLayout {
  columns: number;
  rows: number;
  /** The side of a board in px. */
  board: number;
  /** Names beside the board (wide places) or above and below it. */
  form: "beside" | "stacked";
  cell: { width: number; height: number };
}

export const LIVE_GAP = 16;
/** Inside the card of a board, its border included. */
export const LIVE_PAD = 12;
/** Above and below the board: its number and both players, by the board's side. */
export const STACKED_EXTRA = 0.34;
/** The least width of the names beside it, by the board's side. */
export const BESIDE_EXTRA = 0.62;

/** The arrangement with the largest boards. */
export function liveLayout(count: number, width: number, height: number): LiveLayout {
  let best: LiveLayout = { columns: 1, rows: 1, board: 0, form: "stacked", cell: { width, height } };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(Math.max(1, count) / columns);
    const cell = { width: Math.floor((width - LIVE_GAP * (columns - 1)) / columns), height: Math.floor((height - LIVE_GAP * (rows - 1)) / rows) };
    const [inWidth, inHeight] = [cell.width - 2 * LIVE_PAD - 2, cell.height - 2 * LIVE_PAD - 2];
    const stacked = Math.floor(Math.min(inWidth, inHeight / (1 + STACKED_EXTRA)));
    const beside = Math.floor(Math.min(inHeight, inWidth / (1 + BESIDE_EXTRA)));
    const form = beside > stacked ? ("beside" as const) : ("stacked" as const);
    const board = Math.max(beside, stacked);
    if (board > best.board) best = { columns, rows, board, form, cell };
  }
  return best;
}
