"use client";

import { useTranslations } from "next-intl";
import { byeLabel } from "@/lib/byes/label";

/** "Freilos (½)" or the given word for the odd player's bye. */
export function useByeLabel(allocated: string): (row: { result: string; byeRequested?: boolean | null }) => string {
  const t = useTranslations("byes");
  return (row) => byeLabel(row, { requested: (points) => t("label", { points }), allocated });
}
