"use client";

import type { TournamentPlace } from "@/lib/stats/player-load";
import { useStatText } from "./stat-text";

const [WEST, EAST, SOUTH, NORTH] = [5.6, 15.3, 47.1, 55.2];
/** A degree of longitude is so much shorter here. */
const NARROW = 0.63;
const at = (lat: number, lng: number) => ({ x: (lng - WEST) * NARROW * 100, y: (NORTH - lat) * 100 });

/** Where the player's tournaments were: dots on Germany drawn from its postal codes, and the same as a list. */
export function PlacesMap({ places, outline }: { places: readonly TournamentPlace[]; outline: readonly [number, number][] }) {
  const { t, text } = useStatText();
  const onMap = places.filter((p): p is TournamentPlace & { lat: number; lng: number } => p.lat !== null && p.lng !== null && p.lng > WEST && p.lng < EAST && p.lat > SOUTH && p.lat < NORTH);
  return (
    <div className="flex flex-wrap gap-4" data-testid="places">
      {onMap.length > 0 && (
        <svg viewBox={`0 0 ${(EAST - WEST) * NARROW * 100} ${(NORTH - SOUTH) * 100}`} role="img" aria-label={t("name.places")} style={{ width: 200, flex: "none" }}>
          {outline.map(([lat, lng], i) => {
            const p = at(lat, lng);
            return <circle key={i} cx={p.x} cy={p.y} r={5} fill="var(--bg-rule)" />;
          })}
          {onMap.map((p) => {
            const c = at(p.lat, p.lng);
            return (
              <circle key={p.name} cx={c.x} cy={c.y} r={10 + 5 * Math.sqrt(p.tournaments)} fill="var(--bg-accent)" fillOpacity={0.85} stroke="var(--bg-surface)" strokeWidth={3}>
                <title>{`${p.name}: ${text({ key: "tournaments", values: { count: p.tournaments } })}`}</title>
              </circle>
            );
          })}
        </svg>
      )}
      <ul className="text-sm" style={{ margin: 0, padding: 0, listStyle: "none", maxHeight: 260, overflowY: "auto", flex: "1 1 140px" }} tabIndex={0} aria-label={t("name.places")}>
        {places.map((p) => (
          <li key={p.name}>
            {p.name}: {text({ key: "tournaments", values: { count: p.tournaments } })}
          </li>
        ))}
      </ul>
    </div>
  );
}
