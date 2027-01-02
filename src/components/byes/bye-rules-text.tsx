import { useTranslations } from "next-intl";
import type { ByeRules } from "@/lib/byes/rules";
import { POINTS_TEXT } from "@/lib/byes/rules";
import { byeRuleLines } from "@/lib/byes/summary";

/** The tournament's rules for byes in words. */
export function ByeRulesText({ rules, cutoffHours }: { rules: ByeRules; cutoffHours: number }) {
  const t = useTranslations("byes");
  const open = rules.rounds.some((p) => p !== null);
  return (
    <ul data-testid="bye-rules" style={{ margin: 0, paddingInlineStart: 18, fontSize: "0.8125rem", lineHeight: 1.6 }}>
      {byeRuleLines(rules).map((l) => (
        <li key={l.rounds}>
          {t("round", { round: l.rounds })}: {l.points === null ? t("closed") : t("worth", { points: POINTS_TEXT[l.points] })}
        </li>
      ))}
      {open && rules.max !== null && <li>{t("ruleMax", { max: rules.max })}</li>}
      {open && rules.maxScoring !== null && <li>{t("ruleScoring", { max: rules.maxScoring })}</li>}
      {open && <li>{t("ruleCutoff", { hours: cutoffHours })}</li>}
      {open && rules.approval && <li>{t("ruleApproval")}</li>}
    </ul>
  );
}
