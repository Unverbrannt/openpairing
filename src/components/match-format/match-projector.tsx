import { ProjectorClock } from "@/components/hall/projector-clock";
import { pj, PROJECTOR_FONT, themeVars } from "@/components/hall/projector-design";
import { ProjectorHeader } from "@/components/hall/projector-header";
import { PageRefresher } from "@/components/public/page-refresher";
import type { PublicMatch } from "@/lib/knockout/load-public-bracket";
import { PublicMatchView } from "./public-match";

/** The hall's projector view of a 1-against-1 match: the score filling the screen, current by itself. */
export function MatchProjector({ name, match, clockUrl }: { name: string; match: PublicMatch; clockUrl: string }) {
  return (
    <div className="match-projector" data-testid="match-projector" style={{ ...themeVars("light"), background: pj.background, color: pj.color, fontFamily: PROJECTOR_FONT }}>
      <PageRefresher />
      <ProjectorHeader name={name} round="">
        <ProjectorClock url={clockUrl} />
      </ProjectorHeader>
      <PublicMatchView match={match} />
    </div>
  );
}
