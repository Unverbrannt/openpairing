import JSZip from "jszip";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { authed, route, validate } from "@/lib/api/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { gameFiles, pgnFileStem, roundPgn } from "@/lib/export/pgn-export";
import { loadPgnRound, pairedRounds } from "@/lib/export/pgn-export-load";

const querySchema = z.object({
  /** Left out: the round being played. */
  round: z.coerce.number().int().min(1).optional(),
  /** "1,2,7"; left out = every board. */
  boards: z
    .string()
    .regex(/^\d+(,\d+)*$/)
    .transform((list) => [...new Set(list.split(",").map(Number))].sort((a, b) => a - b))
    .optional(),
  /** One file with all games, or a zip with a file per game. */
  files: z.enum(["one", "zip"]).default("one"),
  check: z.enum(["0", "1"]).default("0"),
});

/**
 * GET — the pairings of a round as PGN: players, board and round of every
 * game, with the result and the moves known so far; byes are left out.
 * `?check=1` answers JSON: the rounds to choose from and the round's games.
 */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/export/pgn", { ns: "apiError" }, async (request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const query = validate(querySchema, Object.fromEntries(new URL(request.url).searchParams), { ns: "apiError", key: "validationFailed" });
  const { numbers: rounds, current } = await pairedRounds(id);
  const number = query.round ?? current;
  const loaded = number === undefined ? null : await loadPgnRound(id, number);
  if (query.check === "1") {
    return NextResponse.json({
      rounds,
      round: loaded?.round ?? null,
      games: (loaded?.games ?? []).map((g) => ({ board: g.board, gameNo: g.gameNo, white: g.white.name, black: g.black.name, result: g.result, hasMoves: g.recorded !== null })),
    });
  }
  const games = loaded?.games.filter((g) => !query.boards || query.boards.includes(g.board)) ?? [];
  if (!loaded || games.length === 0) {
    return NextResponse.json({ error: (await getTranslations("pgnExport"))("noGames") }, { status: 404 });
  }
  const round = { ...loaded, games };
  const stem = pgnFileStem(round.event, round.round, games.length === loaded.games.length ? null : [...new Set(games.map((g) => g.board))]);
  if (query.files === "one") return download(roundPgn(round), "application/x-chess-pgn; charset=utf-8", `${stem}.pgn`);
  const zip = new JSZip();
  for (const f of gameFiles(round)) zip.file(f.fileName, f.content);
  return download(await zip.generateAsync({ type: "blob" }), "application/zip", `${stem}.zip`);
});

function download(body: BodyInit, type: string, fileName: string): Response {
  return new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "no-store" } });
}
