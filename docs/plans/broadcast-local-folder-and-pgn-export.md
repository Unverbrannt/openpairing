# Broadcast from a local folder, pairings as PGN

Builds on `live-game-broadcast.md`. Two features that fit together: a round exported as PGN, filled with moves and put into the folder finds its pairings again.

## 1. Local folder as a source (`LOCAL_FOLDER`)

The server cannot see the arbiter's disk, so the arbiter's **browser** reads the folder (File System Access API, mode `read`) and sends changed games to the server, which treats them as any other source.

- **Support** (January 2027): Chrome / Edge / Opera on a computer, over HTTPS or on localhost. Not in Firefox or Safari: there the PGN files are chosen by hand, as often as needed.
- **Setup** (`components/tournament/broadcast/folder-setup.tsx`): folder → preview (`POST …/broadcast/preview`, writes nothing) → confirm → source.
- **Running** (`use-folder-broadcast.ts`, `folder-runner.ts`): every 5 s (5–120) a look by `lib/broadcast/folder-scan.ts`; only files with another size or time are opened, only changed games are sent (`POST …/sources/[id]/push`, 409 `SOURCE_PAUSED`). The clock runs in a worker: timers of a background tab are slowed down to a minute.
- **No move is lost**: an empty, locked, cut-off or missing file, or one with fewer moves, leaves the last state; a file without a termination marker counts once it has not changed between two looks. The server keeps the longer game too (`allowShrink` only for LiveChess).
- **After a reload**: the folder handle and the fingerprints of what was sent are kept in IndexedDB per source. The browser may want a click to allow reading again.
- **Rights**: every route uses `requireTournamentAccess`.

### Matching

Manual mapping → both FIDE IDs → board + offset (unless the players contradict) → names. Colours the other way round and anything ambiguous stay `UNMATCHED`; the arbiter decides. Encounters: one `BroadcastGame` per game (`gameNo`), told apart by "Round 3.2", else by colours and results.

### Results

Never entered by themselves. The games table offers "Enter 1-0" (`suggestion.ts`, sent through the normal result route), for pairings, team boards and single games of an encounter, and points out a differing official result.

## 2. Pairings as PGN

`GET /api/tournaments/[id]/export/pgn` (`round`, `boards`, `files=one|zip`, `check=1`), button on the pairings page, all seven types. `lib/export/pgn-export-load.ts` takes boards, numbers and colours from the matcher's own candidates.

- Team rounds: `Board` counts through the matches, as the broadcast does. Several games of two players in a round: "3.1", "3.2".
- Left out: byes, unseated pairings, best-of games no longer needed.
- Moves from the linked broadcast / online game, else from a confirmed score sheet. A game linked with its colours reversed is written as it was played.
- Result: the official one, else the recorded game's, else `*`. A double forfeit has no PGN result: `*`.
- `TimeControl` only when the text can be read surely (`pgn-time-control.ts`).
- UTF-8 without a byte-order mark. File names are ASCII (ä → ae); names inside keep their letters.

## Migration `20270204120000_broadcast_local_folder`

New enum value, `BroadcastGame.gameNo` (default 1), unique per pairing and game instead of per pairing. Every row and link survives. Lock: ACCESS EXCLUSIVE on `BroadcastGame`, well under a second. Rollback: see the migration's header.

## Limits

One browser page does the work: closed page, sleeping computer or no internet means no new moves (they follow afterwards). Subfolders are not read.
