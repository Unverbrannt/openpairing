# src/lib/broadcast — live game ingest

Plan + phase breakdown: `docs/plans/live-game-broadcast.md`. QA checklist:
`docs/qa/live-game-broadcast.md`.

## Shape

Ingest is split from transport: every source (PGN URL polling, manual PGN
upload, a local folder, DGT LiveChess) normalizes to `ParsedGame`
(`types.ts`), then shares match → diff → ingest.

- `parse.ts` — multi-game PGN → `ParsedGame[]` via **chessops** (never
  hand-roll PGN/FEN/SAN/Chess960 logic). Drops a truncated tail game; an
  illegal move truncates that game's move list and sets `error`. Venue board
  from `Board` tag or the Lichess `Round "R.B"` convention.
- `match.ts` — games ↔ pairings: manual mapping > FIDE IDs > both players' names >
  venue Board tag + offset. The Elo decides between equal names and lets a nearly
  equal name through; never the Elo alone. Ambiguity ⇒ `UNMATCHED`, never silently guessed.
- `candidates.ts` — Pairing/BoardPairing rows → matcher candidates (team
  venue boards = running counter over match order).
- `linked.ts` / `linked-players.ts` — a pairing can have several games
  (encounters: `gameNo`): which one a list shows, the link id `<id>#<n>`, and
  who really had White. Never read the names off `pairing.whitePlayer`.
- `folder-scan.ts` (client-safe) — LOCAL_FOLDER: what a look into the arbiter's
  folder means; the browser sends the changes to `sources/[sourceId]/push`.
  `preview.ts` = where games would go, `suggestion.ts` = the result offered
  (docs/plans/broadcast-local-folder-and-pgn-export.md).
- `livechess/` — DGT LiveChess 2 (checked against 2.2.11; recorded session in
  `fixtures/real/dgt-livechess-ws`): `address.ts` (viewer, web service, host:port;
  client-safe), `reader.ts` (`LiveChessReader.read()`: every game as PGN, over its
  WebSocket or from the web service's files), `pgn.ts`. A localhost address is
  the arbiter's own computer: their browser reads it and pushes the changes as
  for a folder (CSP `connect-src`, `isReadHere`); any other address the poller
  reads (docs/plans/livechess-and-projector-views.md).
- `diff.ts` — `gameChanged()` so unchanged games cause zero writes.
- `fetch-pgn.ts` — guarded fetch (2 MB cap, 10 s timeout, If-Modified-Since,
  SSRF guard; RFC-1918 deliberately allowed — venue LANs; see file header).
- `ingest.ts` — transactional parse → match → diff → write; pure
  `planGameWrites()` keeps arbiter-set links sticky; bumps
  `Tournament.broadcastRevision` only on change; opt-in result suggestions
  via the ResultSubmission queue (pairing-linked games only — team boards
  have no submission queue).
- `phase.ts` — **which boards anybody but the arbiter sees** (`isPublicBoard`): every public
  reader filters with it, every "LIVE" mark asks `isLiveBoard`. `seen.ts` marks a source that
  fell silent (`interruptedAt`), `backoff.ts` = the interval (0 = 0.5 s; longer after failures),
  `livechess/boards.ts` = which game lost its DGT board.
- `board-motion.ts` — how pieces glide from one position to the next, by comparing the two
  FENs; drawn by `components/chess960/animated-board.tsx`. Readers send `trail` (the last
  positions) so that several moves are played one after the other.
- `poller.ts` — 0.5 s in-process tick over ACTIVE PGN_URL and LIVECHESS sources (started in
  `src/instrumentation.ts`); one JobRun per source activation. Single
  replica only.
- `replay.ts` — client-safe per-ply replay for the game viewer.
- `snapshots.ts` — public/kiosk JSON snapshot (kiosk pattern, revision 304s).
- `states.ts` (what was on the board at a time), `view.ts` + `viewer.ts` (who sees
  which moment), `withheld.ts` (official results held back with the game),
  `outcome.ts` + `outcomes.ts` (is it over, and how), `auto-results.ts`.
- `pgn-tags.ts`, `clock.ts` — tag extraction from stored PGNs, clock format.

## Rules

- Validation schemas live in `src/lib/validations/broadcast.ts`.
- Results: entered by the broadcast itself, or only suggested (`broadcastAutoResults`,
  on for new tournaments; `auto-results.ts`; `BroadcastGame.autoEnteredAt` marks them until
  the arbiter changes them). A result entered by hand is never
  overwritten; a contradiction is reported (`result-notices.tsx`).
- The delay (docs/plans/broadcast-delay-results-projector.md): every public
  reader of `BroadcastGame` goes through `viewer.ts` (`visitorView`) and
  `states.ts`; never send a row as read from the database. A new public route
  that shows a game or a result belongs into `__tests__/delay.pglite.test.ts`.
- A game is over by `isOver` (`outcome.ts`): a result tag, mate or stalemate, or
  the official result. Never by silence or a lost connection.
- Fixtures: `__tests__/fixtures/real/<producer>/` (README + expectations.json
  per producer) and `crafted/` for anomalies, per repo convention.
