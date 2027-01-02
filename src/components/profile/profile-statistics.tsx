import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BadgesWall, type WallBadge } from "@/components/profile/badges-wall";
import { PlacesMap } from "@/components/stats/places-map";
import { StatsView } from "@/components/stats/stats-view";
import { getFormat } from "@/i18n/get-format";
import type { ProfileView } from "@/lib/profile/audience";
import { loadPlayerStats } from "@/lib/stats/player-load";
import { PLAYER_STATS, TOP_STATS } from "@/lib/stats/player-keys";
import { YearReviewSection } from "./year-review";

const AREAS = ["overview", "opponents", "openings", "style", "time"] as const;

/** The statistics of a profile as this visitor may see them: favourites, achievements, the rest by subject, the year. */
export async function ProfileStatistics({
  path,
  apiPath,
  profileKey,
  view,
  ids,
  year,
  badges,
  tournaments,
}: {
  path: string;
  apiPath: string;
  profileKey: string;
  view: ProfileView;
  ids: { pkz: string | null; fideId: string | null };
  year: string | undefined;
  badges: WallBadge[];
  tournaments: { tournamentId: string; tournamentName: string }[];
}) {
  const t = await getTranslations("stats");
  const data = await loadPlayerStats(profileKey, view);
  const wall = view.settings.badgesShown ? badges : [];
  const reached = data?.achievements ?? [];
  const format = await getFormat();
  const favourites = view.settings.favouriteStats.filter((k) => PLAYER_STATS.includes(k));
  const top = favourites.length > 0 ? favourites : TOP_STATS;
  const reasons = [view.owner && view.settings.statsAudience === "OWNER" && t("onlyYou"), view.owner && !view.settings.nemesisPublic && data?.stats.some((s) => s.key === "nemesis") && t("nemesisOnlyYou")].filter(Boolean);
  return (
    <section style={{ padding: "0 32px 24px" }} aria-labelledby="profile-statistics" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="profile-statistics" className="bg-h2" style={{ marginTop: 24 }}>
          {t("title")}
        </h2>
        {view.owner && (
          <Link href="/account/profile#player-profiles" className="text-sm underline underline-offset-2">
            {t("settingsLink")}
          </Link>
        )}
      </div>
      {reasons.length > 0 && <p className="text-sm" style={{ color: "var(--bg-muted)", margin: 0 }}>{reasons.join(" ")}</p>}
      {!data && (
        <p className="text-sm" style={{ color: "var(--bg-muted)" }} data-testid="stats-private">
          {view.owner ? t("switchedOff") : t("private")}
        </p>
      )}
      {(reached.length > 0 || wall.length > 0) && (
        <div data-testid="achievements">
          <h3 className="bg-h3">{t("area.achievements")}</h3>
          {reached.length > 0 && (
            <ul className="stats-grid" style={{ listStyle: "none", padding: 0, margin: "0 0 12px" }}>
              {reached.map((a) => {
                const game = data!.games[a.game];
                return (
                  <li key={a.key} className="stats-card" data-achievement={a.key}>
                    <strong>★ {t(`achievement.${a.key}`)}</strong>
                    <span className="stats-help">
                      {[a.day && format.day(a.day), a.tournament, t("roundNo", { round: game.round })].filter(Boolean).join(" · ")}
                      <br />
                      {game.white} – {game.black} {game.result}
                      {game.replay && (
                        <>
                          {" · "}
                          <Link href={`${path}?tab=games&game=${encodeURIComponent(game.replay)}`} className="underline underline-offset-2">
                            {t("replay")}
                          </Link>
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <BadgesWall badges={wall} tournaments={tournaments} without={reached.some((a) => a.key === "hundredGames") ? ["CENTURION"] : []} />
        </div>
      )}
      {data && (
        <StatsView
          stats={data.stats}
          total={data.total}
          top={top}
          areas={AREAS}
          gamesUrl={`${apiPath}/statistics`}
          version={String(data.total)}
          replayHref={view.games ? `${path}?tab=games&game=` : undefined}
          extra={data.places.length > 0 ? [{ key: "places", area: "time", content: <PlacesMap places={data.places} outline={data.outline} /> }] : []}
        />
      )}
      {data && <YearReviewSection path={path} apiPath={apiPath} profileKey={profileKey} view={view} ids={ids} year={year} />}
    </section>
  );
}
