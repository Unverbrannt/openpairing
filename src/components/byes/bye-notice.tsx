import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Tournament } from "@/generated/prisma/client";
import { offersByes, POINTS_TEXT } from "@/lib/byes/rules";
import { loadByeBoard } from "@/lib/byes/store";
import { db } from "@/lib/db";

/** Before a pairing: who sits out the next round. */
export async function ByeNotice({ tournament }: { tournament: Tournament }) {
  if (!offersByes(tournament) || tournament.status === "COMPLETED") return null;
  const last = await db.round.findFirst({ where: { tournamentId: tournament.id, status: { not: "PENDING" } }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } });
  const round = (last?.roundNumber ?? 0) + 1;
  if (round > tournament.rounds) return null;
  const entries = (await loadByeBoard(tournament)).filter((e) => e.round === round && e.status !== "REJECTED");
  const t = await getTranslations("byes");
  const names = (status: string) => entries.filter((e) => e.status === status).map((e) => `${e.name} (${POINTS_TEXT[e.points]})`).join(", ");
  const [out, waiting] = [names("APPROVED"), names("PENDING")];
  return (
    <p data-testid="bye-notice" className={waiting ? "bg-panel warn" : "bg-panel"} style={{ fontSize: "0.8125rem", margin: "0 0 8px", padding: "8px 12px" }}>
      {out ? t("sitOut", { round, names: out }) : t("sitOutNone", { round })} {waiting && <strong>{t("waiting", { names: waiting })} </strong>}
      <Link href={`/tournaments/${tournament.id}/players`} style={{ textDecoration: "underline" }}>{t("manage")}</Link>
    </p>
  );
}
