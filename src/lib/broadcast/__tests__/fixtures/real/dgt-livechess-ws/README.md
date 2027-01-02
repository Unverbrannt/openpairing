# DGT LiveChess 2: WebSocket session and web service

Recorded on 2027-01-02 from **DGT LiveChess 2.2.11** running on `localhost:1982`,
one tournament with one running game. The players' names are replaced; nothing
else is changed.

- `session-2.2.11.jsonl`: every frame of one session with `ws://localhost:1982/api/v1.0`,
  `from` = who sent it. The calls are those of LiveChess's own viewer
  (`/liveviewer/`): `session`, `tournaments`, `round` (`nr` counted from 0),
  `subscribe` to the feed `livegame`.
- `service-2.2.11.json`: the files of the same tournament's web service
  (`/service/<id>/`), path to content.
- `game-2.2.11.pgn`: that service's game file, with its `expectations.json`.

Used by `src/lib/broadcast/livechess/__tests__/reader.test.ts`. Not recorded yet:
a game with clock times, a finished game, Chess960 (covered by hand-written
messages in the same test).
