"use client";

// The live games on the projector: both players with rating and points, the
// last move, the clocks, "Live" or the result.

import { useFormatter, useTranslations } from "next-intl";
import { AnimatedBoard } from "@/components/chess960/animated-board";
import { formatClock } from "@/lib/broadcast/clock";
import type { ProjectorGame, ProjectorPlayer } from "@/lib/hall/projector-games";
import { boardKey, LIVE_GAP, LIVE_PAD, liveLayout } from "@/lib/hall/projector-live";
import { CUT, pj } from "./projector-design";
import { useSize } from "./use-size";

const RESULT: Record<string, string> = { "1-0": "1 : 0", "0-1": "0 : 1", "1/2-1/2": "½ : ½" };
const NUMERIC: React.CSSProperties = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

export function LiveBoards({ games }: { games: ProjectorGame[] }) {
  const { ref, size } = useSize<HTMLUListElement>();
  const layout = size && liveLayout(games.length, size.width, size.height);
  return (
    <ul
      ref={ref}
      data-testid="projector-live"
      data-board={layout?.board}
      data-form={layout?.form}
      style={{
        height: "100%",
        margin: 0,
        padding: 0,
        listStyle: "none",
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignContent: "center",
        gap: LIVE_GAP,
        overflow: "hidden",
      }}
    >
      {layout &&
        games.map((g) => (
          <li
            key={g.id}
            className="projector-page"
            data-testid="projector-board"
            data-board-key={boardKey(g)}
            data-status={g.status}
            data-phase={g.phase}
            data-moves={g.moveCount}
            style={{ width: layout.cell.width, height: layout.cell.height, padding: LIVE_PAD, background: pj.card, border: `1px solid ${pj.rule}`, borderRadius: 10, overflow: "hidden", fontSize: layout.board * (layout.form === "beside" ? 0.062 : 0.068), lineHeight: 1.25 }}
          >
            {layout.form === "beside" ? <Beside game={g} board={layout.board} /> : <Stacked game={g} board={layout.board} />}
          </li>
        ))}
    </ul>
  );
}

const Diagram = ({ game: g, board }: { game: ProjectorGame; board: number }) => (
  <div style={{ flex: "none", width: board, height: board, borderRadius: 4, overflow: "hidden" }}>
    <AnimatedBoard fen={g.fen} trail={g.trail} size={board} highlightSquares={g.lastMove?.squares} ariaLabel={`${g.white.name} – ${g.black.name}`} />
  </div>
);

function Beside({ game: g, board }: { game: ProjectorGame; board: number }) {
  return (
    <div style={{ display: "flex", gap: "1em", height: "100%", alignItems: "center", justifyContent: "center" }}>
      <Diagram game={g} board={board} />
      <div style={{ flex: 1, maxWidth: board * 0.95, minWidth: 0, height: board, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <PlayerBlock player={g.black} side="black" toMove={g.toMove === "black"} />
        <div style={{ display: "grid", gap: "0.45em" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.7em", flexWrap: "wrap" }}>
            <BoardNumber game={g} />
            <Status game={g} large />
          </div>
          <LastMove game={g} />
        </div>
        <PlayerBlock player={g.white} side="white" toMove={g.toMove === "white"} />
      </div>
    </div>
  );
}

function Stacked({ game: g, board }: { game: ProjectorGame; board: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6em", width: "100%" }}>
        <BoardNumber game={g} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <LastMove game={g} />
        </span>
        <Status game={g} />
      </div>
      <PlayerLine player={g.black} side="black" toMove={g.toMove === "black"} />
      <Diagram game={g} board={board} />
      <PlayerLine player={g.white} side="white" toMove={g.toMove === "white"} />
    </div>
  );
}

function BoardNumber({ game: g }: { game: ProjectorGame }) {
  const t = useTranslations("broadcast");
  const key = boardKey(g);
  if (key === null) return null;
  return (
    <strong style={{ ...NUMERIC, background: pj.accent, color: pj.onAccent, padding: "0.08em 0.5em", borderRadius: "0.25em", fontWeight: 750 }}>
      {t("colBoard")} {key}
    </strong>
  );
}

function Status({ game: g, large = false }: { game: ProjectorGame; large?: boolean }) {
  const t = useTranslations("broadcast");
  if (g.status === "FINISHED") {
    return (
      <strong data-testid="projector-result" className="projector-pop" style={{ ...NUMERIC, fontSize: large ? "1.7em" : "1.2em", lineHeight: 1, fontWeight: 800 }}>
        {(g.result && RESULT[g.result]) ?? t("gameStatus_FINISHED")}
      </strong>
    );
  }
  if (g.phase === "interrupted") {
    return <span data-testid="projector-interrupted" style={{ color: pj.soft, fontWeight: 650, fontSize: large ? "1em" : "0.72em", lineHeight: 1.1, textAlign: "end" }}>{t("connectionLost")}</span>;
  }
  return (
    <span data-testid="projector-live-mark" style={{ display: "inline-flex", alignItems: "center", gap: "0.35em", color: pj.live, fontWeight: 750, whiteSpace: "nowrap" }}>
      <span aria-hidden="true" className="projector-dot" style={{ width: "0.55em", height: "0.55em", borderRadius: "50%", background: pj.live }} />
      {t("liveBadge")}
    </span>
  );
}

const LastMove = ({ game: g }: { game: ProjectorGame }) => (
  <div data-testid="projector-move" style={{ ...CUT, ...NUMERIC, fontWeight: 650 }}>
    {g.lastMove?.text ?? " "}
  </div>
);

/** A king's colour as a small square: whose line this is, also without the board. */
const SideMark = ({ side }: { side: "white" | "black" }) => (
  <span aria-hidden="true" style={{ flex: "none", width: "0.62em", height: "0.62em", borderRadius: 2, border: `0.1em solid ${pj.soft}`, background: side === "white" ? "#ffffff" : "#000000" }} />
);

function useFacts(player: ProjectorPlayer) {
  const t = useTranslations("hall");
  const format = useFormatter();
  const points = player.points === null ? null : t("points", { points: format.number(player.points, { maximumFractionDigits: 1 }) });
  return { rating: player.rating, points };
}

function Clock({ seconds, running }: { seconds: number | null; running: boolean }) {
  if (seconds === null) return null;
  return (
    <span data-testid="projector-clock-time" style={{ ...NUMERIC, fontWeight: 700, padding: "0.02em 0.4em", borderRadius: "0.25em", border: `2px solid ${running ? pj.accent : pj.rule}`, background: running ? pj.band : "transparent" }}>{formatClock(seconds)}</span>
  );
}

function PlayerBlock({ player, side, toMove }: { player: ProjectorPlayer; side: "white" | "black"; toMove: boolean }) {
  const { rating, points } = useFacts(player);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "0.25em" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.45em", fontSize: "1.18em", fontWeight: 700 }}>
        <SideMark side={side} />
        <span style={CUT}>{player.name}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "0.8em", color: pj.soft }}>
        <span style={{ ...CUT, ...NUMERIC, flex: 1 }}>{[rating, points].filter((x) => x !== null).join(" · ")}</span>
        <span style={{ color: pj.color }}>
          <Clock seconds={player.clockSec} running={toMove} />
        </span>
      </div>
    </div>
  );
}

function PlayerLine({ player, side, toMove }: { player: ProjectorPlayer; side: "white" | "black"; toMove: boolean }) {
  const { rating, points } = useFacts(player);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.4em", width: "100%" }}>
      <SideMark side={side} />
      <span style={{ ...CUT, fontWeight: 700 }}>{player.name}</span>
      <span style={{ ...NUMERIC, flex: 1, fontSize: "0.82em", color: pj.soft }}>{[rating, points].filter((x) => x !== null).join(" · ")}</span>
      <Clock seconds={player.clockSec} running={toMove} />
    </div>
  );
}
