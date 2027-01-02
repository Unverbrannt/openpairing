import { useTranslations } from "next-intl";

/** "Broadcast delayed by 15 minutes", or that this visitor sees it without the delay. Nothing where there is none. */
export function DelayNotice({ view }: { view: { delayMinutes: number; undelayed: boolean } }) {
  const t = useTranslations("broadcast");
  if (view.delayMinutes === 0) return null;
  return (
    <p role="status" data-testid="broadcast-delay" className="mb-3 text-sm">
      {view.undelayed ? (
        <>
          <strong className="bg-tag">{t("undelayed")}</strong> {t("undelayedHint", { minutes: view.delayMinutes })}
        </>
      ) : (
        t("delayed", { minutes: view.delayMinutes })
      )}
    </p>
  );
}
