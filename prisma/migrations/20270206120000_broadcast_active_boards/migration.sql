-- Only boards really playing are public, polling down to half a second, results
-- entered by themselves (docs/plans/profile-broadcast-statistics.md, step 1).
-- Survives: every row; the seconds of each source keep their value. Changes:
-- "pollSeconds" becomes a fraction, new nullable columns, and the DEFAULT of
-- "broadcastAutoResults": tournaments created from now on enter recognised
-- results, existing ones keep their setting.
-- Locks: ACCESS EXCLUSIVE on "BroadcastSource" (rewritten; a handful of rows
-- per tournament), "BroadcastGame", "BroadcastGameState" and "Tournament"
-- (catalogue only). Well under a second.
-- Rollback: round "pollSeconds" and turn it back to INTEGER, drop the columns,
-- set the default to false.

ALTER TABLE "Tournament" ALTER COLUMN "broadcastAutoResults" SET DEFAULT true;

ALTER TABLE "BroadcastSource" ALTER COLUMN "pollSeconds" SET DATA TYPE DOUBLE PRECISION,
ADD COLUMN     "interruptedAt" TIMESTAMP(3),
ADD COLUMN     "lastSeenAt" TIMESTAMP(3);

ALTER TABLE "BroadcastGame" ADD COLUMN     "autoEnteredAt" TIMESTAMP(3),
ADD COLUMN     "boardState" TEXT;

ALTER TABLE "BroadcastGameState" ADD COLUMN     "boardState" TEXT;
