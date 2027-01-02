/**
 * Who sees a player's statistics and games: everybody, only the player, or
 * nobody. Every page and every route that answers with them asks here. A
 * profile nobody has claimed is as public as its tournaments.
 */
import { cache } from "react";
import { z } from "zod";
import type { ProfileAudience } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export const MAX_FAVOURITE_STATS = 6;
export const audienceSettingsSchema = z.object({
  statsAudience: z.enum(["PUBLIC", "OWNER", "OFF"]),
  gamesAudience: z.enum(["PUBLIC", "OWNER", "OFF"]),
  nemesisPublic: z.boolean(),
  favouriteStats: z.array(z.string().max(40)).max(MAX_FAVOURITE_STATS),
  badgesShown: z.boolean(),
  yearReviewShown: z.boolean(),
});
export type AudienceSettings = z.infer<typeof audienceSettingsSchema>;
export const DEFAULT_AUDIENCE: AudienceSettings = { statsAudience: "PUBLIC", gamesAudience: "PUBLIC", nemesisPublic: false, favouriteStats: [], badgesShown: true, yearReviewShown: true };

export const mayRead = (audience: ProfileAudience, owner: boolean): boolean => audience === "PUBLIC" || (audience === "OWNER" && owner);

export interface ProfileView {
  /** The signed-in account is the player. */
  owner: boolean;
  stats: boolean;
  games: boolean;
  nemesis: boolean;
  settings: AudienceSettings;
}

/** Pure. */
export function viewOf(row: (AudienceSettings & { claimedByUserId: string | null }) | null, userId: string | null): ProfileView {
  const settings = row ?? DEFAULT_AUDIENCE;
  const owner = !!userId && row?.claimedByUserId === userId;
  return { owner, stats: mayRead(settings.statsAudience, owner), games: mayRead(settings.gamesAudience, owner), nemesis: owner || settings.nemesisPublic, settings };
}

const SELECT = { statsAudience: true, gamesAudience: true, nemesisPublic: true, favouriteStats: true, badgesShown: true, yearReviewShown: true, claimedByUserId: true } as const;
const load = (profileKey: string) => db.playerProfile.findUnique({ where: { profileKey }, select: SELECT });

/** What this visitor may see; once per request. */
export const profileView = cache(async (profileKey: string): Promise<ProfileView> => {
  const [row, session] = await Promise.all([load(profileKey), auth()]);
  return viewOf(row, session?.user?.id ?? null);
});

/** What everybody may see: pictures and caches that are the same for all. */
export const publicProfileView = async (profileKey: string): Promise<ProfileView> => viewOf(await load(profileKey), null);
