# Profile, registration, announcement, byes, live broadcast, statistics

Order of work; each step is finished, tested and usable on its own.

| Step | Content | State |
|---|---|---|
| 1 | Live broadcast: only boards played on, interval from 0.5 s, gliding pieces, results entered by themselves | done |
| 2 | Starting ranks follow the ratings, rating labels (FIDE Standard / Rapid / Blitz), live standings | done |
| 3 | Player data in the profile and in the registration | done |
| 4 | Byes per round | |
| 5 | Announcement: upload, or made from the tournament's data | |
| 6 | Games overview, player and tournament statistics, badges, year in review | |

## Step 1: live broadcast

- **Which boards are shown** (`lib/broadcast/phase.ts`): a board is *live* when its game belongs to a pairing, has
  a move, is not over, and the source answers and knows the board as running. Thinking long changes nothing.
  The public, kiosk and projector read `isPublicBoard` (live, interrupted, finished); kiosk and projector drop a
  finished board after the set time. The arbiter's table keeps every board with its state.
- **Interrupted**: a source silent for 20 s (or three intervals) is marked (`BroadcastSource.interruptedAt`), a DGT
  board LiveChess no longer lists too (`BroadcastGame.boardState`). The last position stays, with a note.
  A browser that reads a folder or LiveChess sends `{ alive: true }` every 8 s while nothing changes.
- **Interval**: 0.5 s at the least, 0 means 0.5 s. No question before the last answer, only changes are stored,
  the interval doubles after failures in a row up to a minute.
- **Motion** (`lib/broadcast/board-motion.ts`): the two positions are compared, so castling, en passant and
  promotion need no rule. One move 200 ms, several 120 ms each, more than six or a correction at once.
  `prefers-reduced-motion` switches it off.
- **Results**: entered by themselves in new tournaments; existing ones keep their setting.
  `BroadcastGame.autoEnteredAt` marks them until the arbiter changes them. No round is ever paired by this.

### Migration `20270206120000_broadcast_active_boards`

Adds nullable columns to `BroadcastSource`, `BroadcastGame`, `BroadcastGameState`, turns `BroadcastSource.pollSeconds`
into a number with decimals (table rewrite, a handful of rows) and changes the default of
`Tournament.broadcastAutoResults` to true. Existing rows keep their values. Lock: short ACCESS EXCLUSIVE per table.
Back: drop the columns, `pollSeconds` back to INTEGER with `round()`, default false.

## Step 2: starting ranks, rating labels, live standings

- **Starting ranks** (`lib/seeding/auto-order.ts`): before round 1 they follow rating, title, name after every
  registration, withdrawal and changed rating. An order set by hand stays until the arbiter agrees to drop it.
  Round 1 freezes them.
- **The rating's name** (`lib/rating-lists/used-rating.ts`): the heading names the list the numbers are from
  (FIDE Standard / Rapid / Blitz, or the national rating where that is what counts). A number from another list is
  marked beside it. A tournament in several formats has one column per format. A tournament created without a
  word about the list takes the one of its format. Field names in TRF, SWT and DWZ files are unchanged.
- **Live standings** (`lib/standings/live-rounds.ts`, `table-state.ts`, `live-version.ts`): the server counts the
  round under way; pages poll a small version and refresh themselves, so filters and the scroll position stay.
  The public table leaves out a live board's result until the delay is over; pairing reads the real results.

Migration `20270207120000_starting_order_by_itself`: new nullable column `Player.fideRatings`; a tournament not yet
paired whose list is not in rating order keeps its order (`sortStartRankAuto` off). Short locks.
Back: drop the column, set `sortStartRankAuto` to true.

## Step 3: player details

`User.playerDetails` (JSON) holds what the registration form asks about a person, never consents
(`lib/player-details/`). Profile and registration use the same fields component. Ratings are looked up again
when a form opens and show the list's date; without the list the saved number stays. After a registration with other
details the form asks whether the profile should take them. Registrations already made never change.

Migration `20270208120000_player_details`: one nullable column. Back: drop it.

## Step 4: byes per round

- **Rules** (`lib/byes/rules.ts`, `Tournament.byeRules`): points per round (0, ½, 1 or none allowed), the most byes
  per player, how many of them score, deadline before the round, confirmation by the arbiter. Without own rules every
  round is open with `pointsForRequestedBye`, as before. Individual Swiss only; the other systems have no byes on request.
- **Requested or allocated:** `Pairing.byeRequested` tells them apart where the result does not (a requested bye worth
  1, an allocated one worth less). Lists say "Bye (½)" for a requested one; the allocated one keeps its own word and
  its own points (`pointsForBye`).
- **Players** enter and take back their own byes until the deadline or the pairing: with the registration, in the
  portal, with the account that registered them, or by the personal link of the confirmation mail.
- **The arbiter** (`lib/byes/arbiter.ts`) enters, changes and removes any bye in "Edit player"
  (`player-bye-editor.tsx`); the rules are a section of the settings, the overview stands above the player table. In a paired round the arbiter
  decides what becomes of the game; nothing is paired anew. A finished round changes only when confirmed. The player
  gets a mail. New rules list the byes they touch first; paired rounds keep their points unless the arbiter says so.
- **FIDE** (read in January 2027: the rules in force from council decision CM3-2025/17, and the Arbiters' Manual 2026):
  a player absent by arrangement is not paired and scores what the tournament rules say, else zero (C.04.2 art. 3.3).
  The odd player's bye is worth a win unless the rules say otherwise and is given at most once, never to somebody who
  scored a win without playing (C.04.1 art. 3, 4). Byes have no colour. Tiebreaks: C.07 art. 16. TRF: U, F, H, Z.

Migration `20270209120000_bye_rules`: three nullable columns (`Tournament.byeRules`, `ExcludedRound.points`,
`Pairing.byeRequested`); no row changes, short locks. Back: drop them.

## Step 5: announcement

One row per tournament (`TournamentAnnouncement`, migration `20270210120000_announcement`: a new table, no existing row touched, rollback = drop the table and the enum). `src/lib/announcement/`: `options.ts` (sections, languages, limits; pure), `facts.ts` (what the tournament says, what is missing, a mark per section), `content.ts` (the facts in words), `pdf.ts` (A4 pages), `store.ts` (files, publishing).

- Upload: PDF checked by its content (`%PDF-`, `%%EOF`, opened by pdf-lib), 8 MB at most, public at once.
- Generated: only what was entered; missing sections are listed for the arbiter and left out. Hidden sections, own texts, language (the 27 whose letters the PDF font has: not ar, hy, ja, zh), logo, QR code to the registration while it is open. Preview first, then publish; any change hides the preview again.
- Out of date: the marks (hashes) stored at publishing are compared with the facts of now; the changed sections are named. Nothing is made again by itself.
- A further stage shows the announcement of the whole tournament. Not part of backups and offline copies (files on the server, like pictures).

## Step 6: statistics and games

- Definitions, sources and what is left out: `docs/statistics.md`.
- `src/lib/stats/`: `load-games.ts` (played games of players or of a tournament), `load-moves.ts` (their moves: broadcast first, else the confirmed score sheet), pure definitions in `player-results.ts`, `player-moves.ts`, `tournament-results.ts`, `tournament-moves.ts`, `achievements.ts`, `year-review.ts`. Every definition gives a `Stat`; one component (`components/stats/stats-view.tsx`) shows them all.
- Computed from the stored games at each read, so a correction counts at once. Kept: what the moves say (`GameFacts`, by the PGN's hash) and, in memory, a tournament's statistics per `liveVersion`.
- Visibility: `src/lib/profile/audience.ts`, checked by pages and routes. Settings on Account → Profile.
- The year's picture is made on the player's click only and is not stored.
- Opening names: `scripts/build-openings.ts` writes `openings-data.ts` from lichess-org/chess-openings (CC0). English in every language.
- Migration `20270211120000_profile_statistics`: additive (an enum, six columns with defaults on `PlayerProfile`, the table `GameFacts`). Nothing existing changes; a short lock on `PlayerProfile`. Back: drop them; only the settings are lost.
