import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { AnnouncementEditor } from "@/components/announcement/announcement-editor";
import type { StatusKind } from "@/components/board-grid";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { announcementState } from "@/lib/announcement/store";
import { db } from "@/lib/db";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";
import { getTournamentAccess } from "@/lib/tournament-access";
import { isTeamTournament } from "@/lib/tournament-types";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("announcement"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** The announcement: a PDF of one's own, or one made from the tournament's data (docs/plans/profile-broadcast-statistics.md, step 5). */
export default async function AnnouncementPage({ params }: Props) {
  const { id } = await params;
  await requireTournamentPage(id);
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly || !access.canAccessConfig) redirect(`/tournaments/${id}`);
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, include: { _count: { select: { players: true, teams: true } } } });
  const [t, state] = await Promise.all([getTranslations("announcement"), getLocale().then((locale) => announcementState(id, locale))]);
  return (
    <div>
      <TournamentHero
        id={id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={isTeamTournament(tournament.type) ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8 flex flex-col gap-4">
        <h2 className="bg-h2">{t("title")}</h2>
        <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("intro")}</p>
        <AnnouncementEditor tournamentId={id} initial={state} publicAddress={tournament.publicSlug || id} isPublic={tournament.visibility !== "DRAFT"} />
      </div>
    </div>
  );
}
