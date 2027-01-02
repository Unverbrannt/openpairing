import { addressWhere } from "@/lib/main-tournament/address";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Projector } from "@/components/hall/projector";
import { MatchProjector } from "@/components/match-format/match-projector";
import { projectorKeyFits } from "@/lib/api/projector";
import { auth } from "@/lib/auth";
import { hasProjectorBracket } from "@/lib/hall/load-projector-brackets";
import { LIVE_VIEW } from "@/lib/broadcast/view";
import { db } from "@/lib/db";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { loadPublicBracket, publicMatchOf } from "@/lib/knockout/load-public-bracket";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentAccess } from "@/lib/tournament-access";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hall");
  // The address holds the secret key: it goes to no other site and no search engine.
  return { title: buildPageTitle({ page: t("projector") }), referrer: "no-referrer", robots: { index: false } };
}

/**
 * The hall's projector view: the pairings of the current round, its live games,
 * the standings, the bracket or the round clock (docs/plans/broadcast-delay-results-projector.md).
 * It never waits for the broadcast delay, so it opens only by its secret link
 * (`?key=`) or for who may open the tournament in the dashboard.
 */
export default async function ProjectorPage({ params, searchParams }: { params: Promise<{ slugOrId: string }>; searchParams: Promise<{ key?: string | string[] }> }) {
  const [{ slugOrId }, { key }] = await Promise.all([params, searchParams]);
  const tournament = await db.tournament.findFirst({ where: addressWhere(slugOrId), select: { id: true, name: true, isMatch: true } });
  const byLink = tournament !== null && typeof key === "string" && (await projectorKeyFits(tournament.id, key));
  if (!byLink) {
    const session = await auth();
    if (!session?.user?.id) redirect(`/login?next=${encodeURIComponent(`/projector/${slugOrId}`)}`);
    if (!tournament || !(await getTournamentAccess(tournament.id))) notFound();
  }
  const api = `/api/projector/${tournament.id}`;
  const query = byLink ? `?key=${encodeURIComponent(key as string)}` : "";
  if (tournament.isMatch) {
    return <MatchProjector name={tournament.name} match={publicMatchOf(await loadPublicBracket(tournament.id, undefined, LIVE_VIEW))} clockUrl={`${api}/clock${query}`} />;
  }
  const [initial, hasBracket] = await Promise.all([getPairingsSnapshot(tournament.id, undefined, { view: LIVE_VIEW }), hasProjectorBracket(tournament.id)]);
  return <Projector initial={initial} api={api} query={query} hasBracket={hasBracket} />;
}
