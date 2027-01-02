import { useTranslations } from "next-intl";
import { byeLabel } from "@/lib/byes/label";

/** "Runde 3: Freilos (½)" under a name in the crosstable, which has no cell for it. */
export function ByeRounds({ byes }: { byes?: readonly { roundNumber: number; result: string; byeRequested: true }[] }) {
  const t = useTranslations("byes");
  if (!byes?.length) return null;
  return (
    <small style={{ display: "block", fontWeight: 400, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
      {byes.map((b) => `${t("round", { round: b.roundNumber })}: ${byeLabel(b, { requested: (points) => t("label", { points }), allocated: "" })}`).join(", ")}
    </small>
  );
}
