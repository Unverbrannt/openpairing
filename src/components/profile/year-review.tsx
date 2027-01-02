import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ProfileView } from "@/lib/profile/audience";
import { loadYearReview } from "@/lib/stats/player-load";
import type { YearReview } from "@/lib/stats/year-review";

type T = Awaited<ReturnType<typeof getTranslations>>;

/** The year in lines: the section on the profile and the picture say the same. */
export function yearLines(t: T, r: YearReview): { label: string; value: string }[] {
  const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");
  return [
    { label: t("year.games"), value: `${r.games} (+${r.wins} =${r.draws} −${r.losses})` },
    { label: t("year.tournaments"), value: String(r.tournaments) },
    ...(r.best ? [{ label: t("year.best"), value: `${r.best.tournament} (${r.best.performance})` }] : []),
    ...(r.opening ? [{ label: t("year.opening"), value: `${r.opening.name} (${r.opening.games})` }] : []),
    ...(r.opponent ? [{ label: t("year.opponent"), value: `${r.opponent.name} (${r.opponent.games})` }] : []),
    ...(r.rating ? [{ label: t("year.rating", { kind: r.rating.kind }), value: `${r.rating.from} → ${r.rating.to} (${sign(r.rating.to - r.rating.from)})` }] : []),
  ];
}

export async function YearReviewSection({ path, apiPath, profileKey, view, ids, year }: { path: string; apiPath: string; profileKey: string; view: ProfileView; ids: { pkz: string | null; fideId: string | null }; year: string | undefined }) {
  const loaded = await loadYearReview(profileKey, view, ids, year ? Number(year) : undefined);
  if (!loaded?.review) return null;
  const t = await getTranslations("stats");
  const { review, years } = loaded;
  return (
    <section className="stats-card wide" id="year" data-testid="year-review">
      <h3 className="bg-h3" style={{ margin: 0 }}>{t("year.title", { year: String(review.year) })}</h3>
      {years.length > 1 && (
        <nav className="flex flex-wrap gap-2 text-sm" aria-label={t("year.choose")}>
          {years.map((y) => (
            <Link key={y} href={`${path}?year=${y}#year`} aria-current={y === review.year ? "true" : undefined} className={y === review.year ? "font-semibold" : "underline underline-offset-2"}>
              {y}
            </Link>
          ))}
        </nav>
      )}
      <dl>
        {yearLines(t, review).map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
      {view.owner && (
        <p style={{ margin: 0 }}>
          <a href={`${apiPath}/year-review.png?year=${review.year}`} download={`${review.year}.png`} className="bg-btn sm" data-testid="year-picture">
            {t("year.picture")}
          </a>
        </p>
      )}
    </section>
  );
}
