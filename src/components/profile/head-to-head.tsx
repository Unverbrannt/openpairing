import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { profileView } from "@/lib/profile/audience";
import { loadHeadToHead } from "@/lib/stats/player-load";

/** Two players' games against each other and the tournaments both played in. */
export async function HeadToHeadSection({ a, b }: { a: { profileKey: string; name: string }; b: { profileKey: string; name: string } }) {
  const [viewA, viewB] = await Promise.all([profileView(a.profileKey), profileView(b.profileKey)]);
  const duel = await loadHeadToHead({ key: a.profileKey, view: viewA }, { key: b.profileKey, view: viewB });
  const t = await getTranslations("stats");
  const format = await getFormat();
  return (
    <section style={{ marginTop: 24 }} data-testid="head-to-head">
      <h2 className="bg-h2">{t("duel.title")}</h2>
      {!duel ? (
        <p className="text-sm" style={{ color: "var(--bg-muted)" }}>{t("duel.private")}</p>
      ) : duel.games.length + duel.tournaments.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--bg-muted)" }}>{t("duel.none")}</p>
      ) : (
        <>
          <p style={{ fontSize: "1.125rem" }}>
            {t("duel.score", { a: a.name, b: b.name, wins: duel.wins, draws: duel.draws, losses: duel.losses })}
          </p>
          {duel.games.length > 0 && (
            <div style={{ overflowX: "auto", border: "1px solid var(--bg-rule)" }}>
              <table className="bg-table">
                <tbody>
                  {duel.games.map((g, i) => (
                    <tr key={i}>
                      <td className="num text-xs">{g.day ? format.day(g.day) : ""}</td>
                      <td>{g.tournament}, {t("roundNo", { round: g.round })}</td>
                      <td>{g.white}</td>
                      <td className="num whitespace-nowrap">{g.result}</td>
                      <td>{g.black}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {duel.tournaments.length > 0 && (
            <p className="text-sm">
              {t("duel.common", { count: duel.tournaments.length })} {duel.tournaments.map((x) => x.name).join(" · ")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
