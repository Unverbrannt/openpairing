import { z } from "zod";
import { BROADCAST_DELAY_MAX } from "@/lib/broadcast/view";
import { POLL_SECONDS_MIN } from "@/lib/broadcast/backoff";
import { parseLiveChessAddress } from "@/lib/broadcast/livechess/address";
import { MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";

/** 0 is entered for "as fast as possible" and kept as the smallest interval. */
export const BROADCAST_POLL_SECONDS_MIN = POLL_SECONDS_MIN;
export const BROADCAST_POLL_SECONDS_MAX = 120;
export const BROADCAST_POLL_SECONDS_DEFAULT = 10;
export const BROADCAST_URL_MAX = 2048;
/** Manual PGN uploads share the polled-fetch cap. */
export const BROADCAST_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

/** How often the browser looks into a local folder. */
export const BROADCAST_FOLDER_SECONDS_DEFAULT = 5;

export const BROADCAST_SOURCE_KINDS = ["PGN_URL", "PGN_UPLOAD", "LIVECHESS", "LOCAL_FOLDER"] as const;
export type BroadcastSourceKindValue = (typeof BROADCAST_SOURCE_KINDS)[number];

export const BROADCAST_SOURCE_STATUSES = ["ACTIVE", "PAUSED", "ERROR"] as const;

/** Attribution for result suggestions in the ResultSubmission queue
 *  (mirrors KIOSK_SUBMIT_EMAIL_SENTINEL). */
export const BROADCAST_SUBMIT_EMAIL_SENTINEL = "broadcast@anonymous.local";

const inRange = (n: number) => n === 0 || (n >= BROADCAST_POLL_SECONDS_MIN && n <= BROADCAST_POLL_SECONDS_MAX);
/** What a form may hold: 0, or half a second and more. */
export const isPollSeconds = (n: number): boolean => Number.isFinite(n) && inRange(n);
const pollSecondsSchema = z.number().refine(inRange, { message: "broadcastPollSeconds" });

/** A non-empty, length-capped address; scheme is checked per source kind. */
const broadcastUrlSchema = z.string().min(1).max(BROADCAST_URL_MAX);

function isHttpUrl(u: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(u).protocol);
  } catch {
    return false;
  }
}

/** The viewer, a web service, ws://… or host[:port] of a DGT LiveChess. */
const isLiveChessAddress = (u: string): boolean => parseLiveChessAddress(u) !== null;

/**
 * Venue board N ↔ our board mapping. `manual` keys are venue board numbers
 * (stringified ints, JSON object keys); values are Pairing/BoardPairing ids.
 */
export const boardMappingSchema = z.object({
  offset: z.number().int().min(-500).max(500).optional(),
  manual: z.record(z.string().regex(/^\d+$/), z.string().min(1)).optional(),
});

export type BoardMappingInput = z.infer<typeof boardMappingSchema>;

export const broadcastSourceSchema = z
  .object({
    kind: z.enum(BROADCAST_SOURCE_KINDS),
    url: broadcastUrlSchema.nullable().default(null),
    pollSeconds: pollSecondsSchema.default(BROADCAST_POLL_SECONDS_DEFAULT),
    /** null = source covers the whole tournament. */
    roundId: z.string().min(1).nullable().default(null),
    boardMapping: boardMappingSchema.nullable().default(null),
    /** Result suggestions feed the ResultSubmission queue — opt-in, never auto-apply. */
    suggestResults: z.boolean().default(false),
  })
  .refine((s) => s.kind !== "PGN_URL" || (s.url !== null && isHttpUrl(s.url)), {
    message: "broadcastUrlRequired",
    path: ["url"],
  })
  .refine((s) => s.kind !== "LIVECHESS" || (s.url !== null && isLiveChessAddress(s.url)), {
    message: "broadcastUrlRequired",
    path: ["url"],
  });

export type BroadcastSourceInput = z.infer<typeof broadcastSourceSchema>;

export const broadcastSourceDefaults: BroadcastSourceInput = {
  kind: "PGN_URL",
  url: null,
  pollSeconds: BROADCAST_POLL_SECONDS_DEFAULT,
  roundId: null,
  boardMapping: null,
  suggestResults: false,
};

/**
 * Arbiter source form for the two pollable/connectable kinds (PGN_URL and
 * LIVECHESS; PGN_UPLOAD creates its source implicitly on upload). Maps to
 * broadcastSourceSchema on submit. URL scheme is validated per kind.
 */
export const broadcastSourceFormSchema = z
  .object({
    /** LOCAL_FOLDER shares the fields; it is created after its preview, not by this form. */
    kind: z.enum(["PGN_URL", "LIVECHESS", "LOCAL_FOLDER"]),
    url: broadcastUrlSchema.min(1, "broadcastUrlRequired"),
    // Registered with { valueAsNumber: true } in the form.
    pollSeconds: z.number().refine(inRange),
    /** "" = whole tournament. */
    roundId: z.string(),
    offset: z.number().int().min(-500).max(500),
    suggestResults: z.boolean(),
  })
  .refine((s) => (s.kind === "PGN_URL" ? isHttpUrl(s.url) : isLiveChessAddress(s.url)), {
    message: "broadcastUrlInvalid",
    path: ["url"],
  });

export type BroadcastSourceFormValues = z.infer<typeof broadcastSourceFormSchema>;

export const broadcastSourceFormDefaults: BroadcastSourceFormValues = {
  kind: "PGN_URL",
  url: "",
  pollSeconds: BROADCAST_POLL_SECONDS_DEFAULT,
  roundId: "",
  offset: 0,
  suggestResults: false,
};

/** Connection-test request for the arbiter LIVECHESS "test connection" button. */
export const broadcastTestConnectionSchema = z.object({
  url: broadcastUrlSchema.refine(isLiveChessAddress, { message: "broadcastUrlInvalid" }),
});

export type BroadcastTestConnectionInput = z.infer<typeof broadcastTestConnectionSchema>;

/** PATCH payload: any subset of the source fields plus pause/resume. */
export const broadcastSourceUpdateSchema = z.object({
  url: broadcastUrlSchema.nullable().optional(),
  pollSeconds: pollSecondsSchema.optional(),
  roundId: z.string().min(1).nullable().optional(),
  boardMapping: boardMappingSchema.nullable().optional(),
  suggestResults: z.boolean().optional(),
  status: z.enum(BROADCAST_SOURCE_STATUSES).optional(),
});

export type BroadcastSourceUpdateInput = z.infer<typeof broadcastSourceUpdateSchema>;

/**
 * Venue-relay ingest payload (Part B2): the relay normalizes LiveChess to a
 * PGN string and POSTs it. Size-capped like the upload route.
 */
export const broadcastRelayIngestSchema = z.object({
  pgn: z.string().min(1).max(BROADCAST_UPLOAD_MAX_BYTES),
});

/** From the arbiter's browser: the changed games, or only that it still reads the boards. */
export const broadcastPushSchema = z.union([broadcastRelayIngestSchema, z.object({ alive: z.literal(true) })]);

export type BroadcastRelayIngestInput = z.infer<typeof broadcastRelayIngestSchema>;

/** The games found in a local folder, before it is broadcast: where each of them would go. */
export const broadcastPreviewSchema = z.object({
  pgn: z.string().min(1).max(BROADCAST_UPLOAD_MAX_BYTES),
  roundId: z.string().min(1).nullable().default(null),
  offset: z.number().int().min(-500).max(500).default(0),
});

export type BroadcastPreviewInput = z.infer<typeof broadcastPreviewSchema>;

/** Manual match: arbiter assigns an unmatched game to a pairing (or clears it). */
export const broadcastManualMatchSchema = z.object({
  // Exactly one of these set; cleared = both null.
  pairingId: z.string().min(1).nullable().default(null),
  boardPairingId: z.string().min(1).nullable().default(null),
  /** The game of an encounter (several games in one pairing); left out = game 1. */
  gameNo: z.number().int().min(1).max(MAX_ENCOUNTER_GAMES).optional(),
});

export type BroadcastManualMatchInput = z.infer<typeof broadcastManualMatchSchema>;

/** How the public sees the live games, and what happens with their results. */
export const broadcastSettingsSchema = z
  .object({
    broadcastDelayMinutes: z.number().int().min(0).max(BROADCAST_DELAY_MAX),
    broadcastStaffLive: z.boolean(),
    broadcastAutoResults: z.boolean(),
  })
  .partial();

export type BroadcastSettingsInput = z.infer<typeof broadcastSettingsSchema>;
