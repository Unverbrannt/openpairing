import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { StatsTables } from "@/components/league/public/stats-tables";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { LiveRefresher } from "@/components/standings/live-refresher";
import { RoundNumbers } from "@/components/stats/round-numbers";
import { StatsView } from "@/components/stats/stats-view";
import { visitorView } from "@/lib/broadcast/viewer";
import { loadLeagueStatsInput } from "@/lib/league/player-stats-load";
import { divisionStatsView } from "@/lib/league/player-stats-view";
import { loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadChromeData } from "@/lib/public/chrome-data";
import { liveVersion } from "@/lib/standings/live-version";
import { loadTournamentStats } from "@/lib/stats/tournament-load";

const TOP = ["surprises", "playerOfTournament", "climber", "unbeaten"];
const AREAS = ["highlights", "course", "field", "games"];

export async function generateMetadata({ params }: { params: Promise<{ slugOrId: string }> }): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("leaguePublic");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: t("statisticsTitle"), contexts: tournamentContexts(tournament) }) };
}

/**
 * A tournament's statistics, every format (docs/statistics.md). A league
 * division also has its player tables: top scorers, best percentage, best per
 * board (docs/plans/team-leagues.md, Phase 6).
 */
export default async function PublicStatisticsPage({ params }: { params: Promise<{ slugOrId: string }> }) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const [t, division, view] = await Promise.all([getTranslations("leaguePublic"), loadPublicLeagueDivision(tournament.id), visitorView(tournament.id)]);
  const [stats, version] = await Promise.all([loadTournamentStats(tournament.id, view, true), liveVersion(tournament.id, view)]);

  return (
    <>
      {division ? (
        <LeagueChrome chrome={chrome} activeTab="statistics" />
      ) : (
        <PublicTournamentChrome
          activeTab="statistics"
          basePath={basePath}
          tournament={tournament}
          currentRound={chrome.currentRound}
          roundsPlayed={chrome.roundsPlayed}
          event={chrome.event}
          editHref={chrome.editHref}
          playerCount={chrome.playerCount}
          hasBroadcastGames={chrome.hasBroadcastGames}
        />
      )}
      <div className="mx-auto max-w-6xl space-y-6 px-3 py-6 sm:px-8">
        <h2 className="bg-h2" style={{ margin: 0 }}>{t("statisticsTitle")}</h2>
        <LiveRefresher url={`/api/public/tournaments/${slugOrId}/live-version`} version={version} />
        {division && <StatsTables stats={divisionStatsView(await loadLeagueStatsInput([division.id]), division.id)} scope="division" teamHref={(team) => `${basePath}/teams/${team.id}`} />}
        <RoundNumbers rounds={stats.rounds} />
        <StatsView stats={stats.stats} total={stats.total} top={TOP} areas={AREAS} gamesUrl={`/api/public/tournaments/${slugOrId}/statistics`} version={version} single />
      </div>
    </>
  );
}
