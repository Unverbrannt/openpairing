"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { Text, Value } from "@/lib/stats/types";

/** The words and numbers of a statistic in the reader's language. */
export function useStatText() {
  const t = useTranslations("stats");
  const format = useFormat();
  const text = (x: Text): string => {
    if (typeof x === "string") return x;
    const values = { ...x.values };
    // "2027-01" → "Jan. 2027"; points with the reader's decimal sign.
    if (typeof values.month === "string") values.month = format.month(`${values.month}-01`);
    if (typeof values.points === "number") values.points = format.score(values.points);
    return t(`line.${x.key}`, values);
  };
  const value = (v: Value): string => {
    switch (v.kind) {
      case "share":
        return t("line.shareOf", { percent: Math.round(v.value * 100), count: v.of });
      case "part":
        return t("line.partOf", { percent: Math.round(v.value * 100), count: v.count });
      case "score":
        return `+${v.wins} =${v.draws} −${v.losses}`;
      case "number": {
        const n = format.number(Math.abs(v.value), { minimumFractionDigits: v.digits ?? 0, maximumFractionDigits: v.digits ?? 0, useGrouping: Math.abs(v.value) >= 10000 }); // a rating is 1720, not 1.720
        const zero = Number(Math.abs(v.value).toFixed(v.digits ?? 0)) === 0;
        return v.value < 0 && !zero ? `−${n}` : v.signed && !zero ? `+${n}` : n;
      }
      case "text":
        return text(v.text);
    }
  };
  return { t, text, value, format };
}
