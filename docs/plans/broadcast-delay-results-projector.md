# Broadcast delay, recognised results, projector

> Status: built (sections 1-5).

## 1. PGN

- The button of the pairing list exports the round on show.
- "Players for DGT LiveChess" (standings page): every active player once, place 1 - 2, 3 - 4 and so on; an odd last player meets a player already used. Only in the file. File name and Event tag say that it is a player list. Before round 1 in starting order.

## 2. Delay

- `Tournament.broadcastDelayMinutes` (0-120). Every state of a game is kept with the time it was valid (`BroadcastGameState`); a visitor gets the state of "now minus the delay".
- Held back with the game: moves, position, clocks, live mark, the game's official result on public pairings, kiosk, bracket and latest results. Not held back: standings, completed rounds and push messages.
- Staff see it live if `broadcastStaffLive` (default), marked "without delay".
- The projector always runs live, so it needs `Tournament.projectorKey` in its address or a login. Renewing the key closes the old link.

## 3. Results

- Over: result tag, mate, stalemate, or the official result. Never silence.
- `broadcastAutoResults` off: suggested. On: entered where the board has no result and no player's own submission waits. Never overwrites; contradictions are listed above the pairings.
- Result taken back: live again. League divisions with lineups are left to the match report.

## 4. Projector

- `Tournament.projectorLive` (JSON): places 1/2/4/6/8, seconds, fixed boards, minutes after the end. Read with every poll (2 s), so a change shows at once.
- A finished board stays for the set minutes, also a fixed one; then its place goes to the next running game.

## 5. Design

- One header (name, round, time) and one set of colours, light and dark (`components/hall/projector-design.ts`), for live boards, pairings, standings, bracket, round clock and the 1-against-1 match.
- Font at least 2.4 % of the screen's height, names in a bracket 1.8 %. What does not fit at that size is split into pages that take turns; no scroll bar.
- Standings: from the kiosk's snapshot (`lib/hall/projector-standings.ts`), at most three tiebreaks; the points are not repeated as a tiebreak. Groups with a heading each.
- Bracket (`lib/hall/projector-bracket.ts`): finished rounds are left out first, then the tree is split into parts. A WAM played as knockouts: one tree per group.
- Round clock alone fills the screen; beside other content it is one line.
- Routes `api/projector/[id]/{standings,bracket}` with the projector's guard. New results light up for a few seconds.

## Migration `20270205120000_broadcast_delay`

- New columns with defaults on `Tournament` and `BroadcastGame`, one new table. No row is changed or deleted. Short exclusive lock on both tables (no rewrite).
- Back: drop the table and the columns; only the settings and the history of states are lost.
