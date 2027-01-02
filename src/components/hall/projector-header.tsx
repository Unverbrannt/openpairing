"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { BrandMark } from "@/components/nav/brand-mark";
import { CUT, pj } from "./projector-design";

/** The time of day, from the server's clock where it is known. */
function TimeOfDay({ offset }: { offset: number }) {
  const locale = useLocale();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setNow(Date.now() + offset);
    read();
    const timer = setInterval(read, 1_000);
    return () => clearInterval(timer);
  }, [offset]);
  return (
    <time data-testid="projector-time" style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
      {now !== null && new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(now)}
    </time>
  );
}

/** The slim line above every projector view: tournament, what the children say, round and time. */
export function ProjectorHeader({ name, round, offset = 0, children }: { name: string; round: string; offset?: number; children?: React.ReactNode }) {
  return (
    <header style={{ display: "flex", alignItems: "center", gap: "1.6vw", flex: "none", fontSize: "3.3vh", lineHeight: 1.25, paddingBottom: "1vh", borderBottom: `3px solid ${pj.accent}` }}>
      <span style={{ width: "4.2vh", height: "4.2vh", flex: "none" }}>
        <BrandMark tile className="h-full w-full" />
      </span>
      <h1 style={{ ...CUT, flex: 1, fontWeight: 650, letterSpacing: "-0.01em" }}>{name}</h1>
      {children}
      {round && <span style={{ ...CUT, maxWidth: "45vw", fontWeight: 650 }}>{round}</span>}
      <TimeOfDay offset={offset} />
    </header>
  );
}
