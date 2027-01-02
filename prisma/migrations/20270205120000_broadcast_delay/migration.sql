-- Delayed broadcast, recognised results and the projector's live boards
-- (docs/plans/broadcast-delay-results-projector.md).
-- Survives: every row; nothing is removed or renamed. Changes: new columns with
-- constant defaults (no delay, results only suggested: as before), one new
-- table; the games already stored get the time of their last move as the time
-- of their state, the finished ones that of their last change as their end.
-- Locks: ACCESS EXCLUSIVE on "Tournament" and "BroadcastGame" for the columns
-- (catalogue only, no table rewrite; "stateAt" has a default that is the same
-- for all rows), then the UPDATE of "BroadcastGame" (broadcast games only):
-- well under a second.
-- Rollback: drop the table "BroadcastGameState" and the columns added here.

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "broadcastAutoResults" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "broadcastDelayMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "broadcastStaffLive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "projectorKey" TEXT,
ADD COLUMN     "projectorLive" TEXT;

-- AlterTable
ALTER TABLE "BroadcastGame" ADD COLUMN     "answeredTag" TEXT,
ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "officialTag" TEXT,
ADD COLUMN     "stateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "BroadcastGame" SET
  "stateAt" = COALESCE("lastMoveAt", "createdAt"),
  "endedAt" = CASE WHEN "status" = 'FINISHED' THEN "updatedAt" END;

-- CreateTable
CREATE TABLE "BroadcastGameState" (
    "id" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" "BroadcastGameStatus" NOT NULL,
    "pgn" TEXT NOT NULL,
    "currentFen" TEXT NOT NULL,
    "moveCount" INTEGER NOT NULL,
    "whiteClockSec" INTEGER,
    "blackClockSec" INTEGER,
    "resultTag" TEXT,
    "officialTag" TEXT,
    "lastMoveAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "gameId" TEXT NOT NULL,

    CONSTRAINT "BroadcastGameState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BroadcastGameState_gameId_validUntil_idx" ON "BroadcastGameState"("gameId", "validUntil");

-- CreateIndex
CREATE INDEX "BroadcastGameState_validUntil_idx" ON "BroadcastGameState"("validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "Tournament_projectorKey_key" ON "Tournament"("projectorKey");

-- AddForeignKey
ALTER TABLE "BroadcastGameState" ADD CONSTRAINT "BroadcastGameState_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "BroadcastGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;
