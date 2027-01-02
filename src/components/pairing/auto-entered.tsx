"use client";

import { useTranslations } from "next-intl";
import { Tag } from "@/components/board-grid/tag";

/** Beside a result the live broadcast entered; gone once the arbiter changes it. */
export function AutoEntered({ game }: { game?: { autoEntered?: boolean } | null }) {
  const t = useTranslations("broadcast");
  if (!game?.autoEntered) return null;
  return (
    <span className="print:hidden" title={t("autoEnteredHint")} data-testid="auto-entered">
      <Tag variant="muted">{t("autoEntered")}</Tag>
    </span>
  );
}
