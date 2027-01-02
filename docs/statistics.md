# Statistics: what is counted and how

Pages: `/public/players/<slug>` (tab "Statistics"), `/public/tournaments/<slug>/statistics`, the projector view "Round in numbers", `/public/players/compare`. Code: `src/lib/stats/`. Examples as tests: `src/lib/stats/__tests__/`.

## Which games

- Games played with a result. Byes, forfeits and unplayed games never count. An encounter of several games counts game by game.
- A game on a delayed live board counts when the delay has passed; so do its moves. A held captain report counts when it is released.
- A statistic needs 5 games unless its line below says otherwise. Every statistic shows how many games it rests on and lists them on a click.
- "Only games with moves": broadcast and online games that are over, and score sheets the player confirmed. "Only games with clock times": those whose PGN has `[%clk]`.
- A person is recognised by the profile (account, FIDE id, DSB id), never by the name.

## From results

| Key | Definition |
|---|---|
| expectation | Points beside the sum of the FIDE table's expectations (8.1.2); both players rated |
| form | Share of points in the last 10 games against all; from 11 games |
| bestTournament | Highest performance minus own rating; 5 rated games in the tournament. Performance = average of the opponents + the FIDE table's difference |
| streaks | Longest runs across tournaments; shown from 2 |
| strength | Stronger / weaker: 50 points or more apart |
| giants | Wins against 200 points more; from 1 |
| nemesis / favourite | Lowest share below 50 % / highest above 50 %; 3 games against the opponent |
| rival | Most games; of equally many the closer record; 3 games |
| settled | A win after a loss to the same opponent; one win for each loss |
| roundForm, start, deciders | First, middle, last round; rounds 1 and 2; tiebreak games and last rounds (not round 1) |
| comeback | The next game of the same tournament after a loss |
| dayTime | Start of the round: before 12:00, before 17:00, later; only rounds with a start time |
| doubleRounds | Days with two or more rounds by the schedule; from 10 games |
| board | Boards with 5 games or more; at least two such boards |

Tournament: `surprises` wins only, both rated · `playerOfTournament` highest performance minus own rating, 5 rated games · `climber` starting rank minus place · `lead` a change = none of the former leaders is in front · `tension` before the last round: points + one win reach the leader; from 3 rounds, none in team tournaments · `unbeaten` 3 games · `clubs` points from played games per member, 3 members · `ages` year of the tournament minus year of birth, groups of 5 people or more · `editions` the same organiser's finished public tournaments whose name is the same without year and number.

`progress`, `lead`, `tension`, `jump` and `climber` need one table for everybody: not in knockouts, groups, or tournaments of several stages.

## From moves (`facts.ts`)

- **Piece** here means knight, bishop, rook or queen of either side.
- **Endgame**: at most 6 pieces on the board. Its kind is the one that stood longest: pawns only; minor pieces only; rooks only; rooks and minor pieces; queens only; queens and other pieces.
- **Opening is over** (middlegame): at most 10 pieces are left, or a side has fewer than 4 pieces (the king counts) left on its back rank (`openingIsOver`).
- **Won from behind**: at least 2 points of material behind (pawn 1, knight and bishop 3, rook 5, queen 9) without a break for 10 half-moves, and won.
- **Exchange of queens**: no queen on the board; the move after which both were gone.
- **King walk**: moves of the king, castling aside. **Favourite square**: target squares; castling counts for the king's square.
- **Smothered mate**: mate by a knight, and every square beside the king is held by its own pieces.
- **Opening**: the last position of the game that is in the ECO list (transpositions count); families are the part before the colon. Data: lichess-org/chess-openings, CC0.

Moves are read once per PGN and kept in `GameFacts` under the PGN's hash; a corrected game is read again. After a change to what is read, raise `FACTS_VERSION`.

## From clock times (`clocks.ts`)

- Thinking time = time before + increment − time now. Only where the increment is known from the PGN or the tournament's time control; a clock that gains more than that (a new period) is left out. The first move has none.
- **Time trouble**: a move made with less than 60 seconds left.

## Achievements

First tournament win (place 1 of more than 2, no team), 100 games, giant slayer (200 points), 5 wins in a row, unbeaten through a finished tournament (5 games). Read from the games every time: a correction gives and takes them. None for losses.

## Left out

- The last board running and the latest game: the end of a game is only known for broadcast boards.
- Thinking times without a known increment.

## Who sees them (`src/lib/profile/audience.ts`)

Everybody, only the player, nobody; for statistics and games apart. The toughest opponent is the player's own unless they show it. Every page and every route asks `profileView`; a hidden profile answers 404.
