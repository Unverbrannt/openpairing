# DGT LiveChess broadcast — arbiter runbook

How to get live games from a DGT LiveChess 2 server into OpenPairing2.
Plan: `docs/plans/live-game-broadcast.md` (Part B). QA:
`docs/qa/live-game-broadcast.md`.

Pick by where LiveChess runs and where OpenPairing2 runs.

## A. PGN URL (simplest — try this first)

If your LiveChess / LiveChess Cloud / Lichess broadcast publishes a
continuously-updated PGN URL, you don't need LiveChess at all:

1. Tournament → **Broadcast** tab → **Source type: PGN URL**.
2. Paste the PGN URL, set the poll interval (5–120 s), pick a round (or
   leave "whole tournament" to let the PGN's `Round` tags decide).
3. **Resume** the source. The server polls it and matches games to pairings.

## B. DGT LiveChess 2

Any address LiveChess shows works: the viewer
(`http://localhost:1982/liveviewer/index.html`), a web service
(`http://localhost:1982/service/<id>/`), or `host:port`.

### B1. LiveChess on the computer the Broadcast tab is open on (localhost)

Works wherever OpenPairing2 runs, also hosted.

1. Broadcast tab → **Source type: DGT LiveChess**, paste the address.
2. **Find games** shows each game and the pairing it would go to; **Start**.
3. Keep the page and LiveChess open. Chrome and Edge may ask once for access to
   the local network. Firefox and Safari may refuse a local address on an https
   page; use Chrome or Edge then.

### B1b. LiveChess on another computer, OpenPairing2 in the same network

1. Enter that computer's address (`192.168.1.50:1982`), **Test connection**,
   add the source and **Resume** it. The server reads it every few seconds.

### B2. Venue relay — OpenPairing2 is cloud-hosted

Only needed when nobody can keep the Broadcast tab open on the LiveChess
computer (otherwise: B1). A cloud server cannot reach the venue LAN, so run a small relay at the venue
that connects to LiveChess locally and forwards normalized updates to the
cloud over HTTPS.

1. Broadcast tab → create a **DGT LiveChess** source. On creation, an
   **ingest token** is shown **once** — copy it now (it is stored only as a
   hash and cannot be retrieved later; regenerate by recreating the source).
2. On a venue machine (Node ≥ 22) with the repo checked out:

   ```bash
   npx tsx scripts/broadcast-relay.ts \
     --livechess 192.168.1.50:1982 \
     --ingest https://<your-openpairing2>/api/tournaments/<tournamentId>/broadcast/ingest \
     --token <the-ingest-token>
   ```

   Or set `RELAY_LIVECHESS`, `RELAY_INGEST_URL`, `RELAY_INGEST_TOKEN`.
3. Keep the source **Active** (Resumed). A **Paused** source rejects relay
   traffic (HTTP 409), honouring the arbiter's pause. The relay auto-
   reconnects to LiveChess and retries failed POSTs on the next update.

The ingest endpoint is rate-limited (~120 req/min per token) and accepts a
`{ "pgn": "..." }` body with `Authorization: Bearer <token>`.

## Matching, results, and downloads (all topologies)

- Games match to pairings by FIDE ID, then by both **player names** (the **Elo**
  decides between equal names and helps with a misspelled one), then by **venue
  board number + offset**. Unmatched games surface first in the Broadcast tab's
  table with a manual pairing picker.
- For team events, venue boards are global 1..N across matches in published
  order; set a **board-number offset** if the venue numbers differ.
- **Result suggestions** are off by default. When enabled per source, a
  finished game creates a *pending* result submission for arbiter
  confirmation — results are never applied automatically.
- Spectators see the boards on the public **Games** tab and can download
  PGN (all rounds or `?round=`). Kiosk has a rotating `view=games`.

## Notes / limits

- Checked against LiveChess 2.2.11 (recorded session:
  `src/lib/broadcast/__tests__/fixtures/real/dgt-livechess-ws/`).
- The poller and the relay connection are **single-replica** (same caveat as
  `src/lib/jobs/runner.ts`).
- LiveChess takebacks (a shorter move list than stored) are accepted and
  overwrite the game.
