import { publicViewOf } from "@/lib/broadcast/view";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { loadTableState, scopeAt } from "@/lib/standings/table-state";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadGroupStandings } from "@/lib/reports/group-standings";
import { buildCrosstableMatrix, buildTeamCrosstableMatrix } from "@/lib/reports/crosstable";
import { loadLeagueTableNotes } from "@/lib/league/penalties";
import { loadCrosstableRounds, loadTeamCrosstableRounds } from "@/lib/reports/crosstable-rounds";
import { isTeamTournament, isTeamSystem } from "@/lib/tournament-types";
import type { KioskCrosstableSnapshot } from "./types";
import { fetchTournamentMeta, now } from "./shared";
import { loadKioskStages } from "./stage-pipeline";

export async function getCrosstableSnapshot(
  tournamentId: string,
): Promise<KioskCrosstableSnapshot> {
  const t = await fetchTournamentMeta(tournamentId);
  const pipeline = await loadKioskStages(tournamentId, { groups: true });
  const stageMeta = pipeline.context;
  const isTeam = pipeline.activeStage
    ? isTeamSystem(pipeline.activeStage.pairingSystem)
    : isTeamTournament(t.type);

  // The kiosk is public (Phase 5 review M1): captain reports the division
  // does not release before approval are held back.
  const state = await loadTableState(tournamentId, pipeline.activeStage?.id, {
    type: pipeline.activeStage?.pairingSystem ?? t.type,
    rrMode: t.rrMode,
    view: publicViewOf(t),
    ...(isTeam ? { publicView: true } : {}),
    league: await loadIsLeagueDivision({ type: t.type, eventId: t.eventId ?? null, remoteLeagueSeason: t.remoteLeagueSeason }),
  });
  const at = state.at();
  const live = at?.live ? { live: at.live } : {};
  const open = at?.open ? { open: at.open } : {};
  const lastRound = at?.round ?? null;

  if (lastRound === null) {
    return isTeam
      ? {
          variant: "team",
          tournamentName: t.name,
          tournamentType: t.type,
          round: null,
          rows: [],
          updatedAt: now(),
          ...stageMeta,
        }
      : {
          variant: "individual",
          tournamentName: t.name,
          tournamentType: t.type,
          round: null,
          rows: [],
          updatedAt: now(),
          ...stageMeta,
        };
  }

  // A grouped round-robin stage (open issues A12) or a WAM stage with groups
  // (final review, finding 2): one crosstable per group,
  // its rows ranked as the group's standings (`loadStageStandings`); a game
  // against another group's entrant cannot exist, so each matrix is the group's.
  if (pipeline.groups) {
    const roundOptions = { ...live, upToRound: lastRound, stageId: pipeline.activeStage?.id, type: pipeline.activeStage?.pairingSystem ?? t.type };
    if (isTeam) {
      const groupStandings = [];
      for (const group of pipeline.groups) {
        groupStandings.push(await loadScoreStandings(tournamentId, true, lastRound, scopeAt(group.scope, at), { publicView: true }));
      }
      // A group table that held captain results back (Phase 5 review M1): the matrix holds them back too.
      const heldBack = groupStandings.some((s) => (s.reportCounts?.held ?? 0) > 0);
      const teamRoundPairings = await loadTeamCrosstableRounds(tournamentId, heldBack ? { ...roundOptions, holdBackUnreleased: true } : roundOptions);
      const groups = [];
      for (const [i, group] of pipeline.groups.entries()) {
        const standings = groupStandings[i];
        groups.push({
          groupId: group.id,
          index: group.index,
          label: group.label,
          rows: buildTeamCrosstableMatrix(standings.rows, teamRoundPairings),
        });
      }
      return {
        variant: "grouped",
        kind: "team",
        tournamentName: t.name,
        tournamentType: t.type,
        round: lastRound,
        ...open,
        groups,
        updatedAt: now(),
        ...stageMeta,
      };
    }
    const roundPairings = await loadCrosstableRounds(tournamentId, roundOptions);
    const system = pipeline.activeStage?.pairingSystem ?? t.type;
    const groups = [];
    for (const group of pipeline.groups) {
      // A WAM stage's groups: the WAM group tables (final review, finding 2).
      const standings = await loadGroupStandings(tournamentId, system, { ...group, scope: { ...group.scope, ...live } }, lastRound);
      groups.push({
        groupId: group.id,
        index: group.index,
        label: group.label,
        rows: buildCrosstableMatrix(standings.rows, roundPairings),
      });
    }
    return {
      variant: "grouped",
      kind: "individual",
      tournamentName: t.name,
      tournamentType: t.type,
      round: lastRound,
      ...open,
      groups,
      updatedAt: now(),
      ...stageMeta,
    };
  }

  if (isTeam) {
    const standings = await loadScoreStandings(tournamentId, true, lastRound, scopeAt(pipeline.scope, at), { publicView: true });
    const teamRoundPairings = await loadTeamCrosstableRounds(tournamentId, {
      ...live,
      upToRound: lastRound,
      stageId: pipeline.activeStage?.id,
      type: pipeline.activeStage?.pairingSystem ?? t.type,
      ...((standings.reportCounts?.held ?? 0) > 0 ? { holdBackUnreleased: true } : {}),
    });
    const rows = buildTeamCrosstableMatrix(standings.rows, teamRoundPairings);
    // The league footnotes (Phase 2b review finding 12), as the standings snapshot carries them.
    const notes = await loadLeagueTableNotes(tournamentId, standings.rows, lastRound, undefined, standings.reportCounts);
    return {
      variant: "team",
      tournamentName: t.name,
      tournamentType: t.type,
      round: lastRound,
      ...open,
      rows,
      ...(notes.length > 0 ? { notes } : {}),
      updatedAt: now(),
      ...stageMeta,
    };
  }

  const standings = await loadScoreStandings(tournamentId, false, lastRound, scopeAt(pipeline.scope, at));
  const roundPairings = await loadCrosstableRounds(tournamentId, {
    ...live,
    upToRound: lastRound,
    stageId: pipeline.activeStage?.id,
  });
  const rows = buildCrosstableMatrix(standings.rows, roundPairings);
  return {
    variant: "individual",
    tournamentName: t.name,
    tournamentType: t.type,
    round: lastRound,
    ...open,
    rows,
    updatedAt: now(),
    ...stageMeta,
  };
}
