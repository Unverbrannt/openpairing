# LiveChess on localhost, matching by name and Elo, projector views

Status: implemented (2027-01-02). No migration.

## LiveChess

The earlier WebSocket adapter was written from notes and never met a real
LiveChess: 2.2.11 answers its `subscribe` with an error, so it could deliver no
game. It is replaced by `LiveChessReader` (`src/lib/broadcast/livechess/`), written
against a running 2.2.11, recorded in `fixtures/real/dgt-livechess-ws`.

- **Who reads.** `localhost` is the arbiter's computer, not the server's: the
  browser reads it and pushes changed games as for a local folder (same runner,
  same route, kind `LIVECHESS`). Any other address the server polls. Existing
  sources keep working; one with a localhost address is now read by the browser.
- **CSP.** `connect-src` allows http and ws to localhost and 127.0.0.1 only.
- **Limits.** The Broadcast tab must stay open. Browsers may ask for access to
  the local network; Safari and Firefox may refuse it on an https page.
- A move taken back in LiveChess is taken over; in a folder the longer state
  stays, because there a shorter file may be half written.

## Matching

Manual > FIDE ID > both names > board number. Names come before the board: the
venue may number its boards as it likes. Umlauts count the same in every
spelling. The Elo (national, FIDE, now and at the start) decides between
pairings of the same names and accepts a nearly equal name; alone it matches
nothing. What is not certain stays open for the arbiter.

## Projector

`lib/hall/projector-view.ts`, chosen in the projector itself ("View"), kept in
that browser: pairings / all live games / live games with x pairings below that
change every y seconds / pairings first, then one of the two at the start of
the round or a set time before it.

- The start comes from the round clock; a round without one starts with the
  first broadcast move. Without any game to show, the pairings stay.
- Boards are never smaller than 150 px: more games than fit take turns.
- Below the boards come the pairings without a board first; all, where every
  pairing has one.
- All seven types. Not for a 1-against-1 match (`MatchProjector`), whose screen
  already is one match.

## Checked by hand

- [x] Both addresses of a running LiveChess 2.2.11: found, matched, started, shown.
- [x] The venue's boards in another order than the pairings.
- [x] The four views, the change at the start of the round and before it.
- [x] Reload of the Broadcast tab: goes on by itself.
