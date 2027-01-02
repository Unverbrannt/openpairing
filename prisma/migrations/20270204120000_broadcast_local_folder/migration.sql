-- Broadcast from a local folder, and several broadcast games per pairing
-- (docs/plans/broadcast-local-folder-and-pgn-export.md).
-- Survives: every row and link. Changes: a new enum value; every existing game
-- gets gameNo 1 (a constant default: no table rewrite); "one game per pairing"
-- becomes "one per pairing and game number".
-- Locks: ACCESS EXCLUSIVE on "BroadcastGame" for the column and the index swap,
-- well under a second (the table holds the broadcast games only).
-- Rollback: delete rows with "gameNo" > 1, recreate the old unique index on
-- "pairingId", drop the new index and the column. The enum value stays (harmless).

-- AlterEnum
ALTER TYPE "BroadcastSourceKind" ADD VALUE 'LOCAL_FOLDER';

-- AlterTable
ALTER TABLE "BroadcastGame" ADD COLUMN     "gameNo" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "BroadcastGame_pairingId_gameNo_key" ON "BroadcastGame"("pairingId", "gameNo");

-- DropIndex
DROP INDEX "BroadcastGame_pairingId_key";
