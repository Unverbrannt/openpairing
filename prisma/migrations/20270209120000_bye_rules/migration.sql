-- Byes per round (docs/plans/profile-broadcast-statistics.md, step 4).
-- Survives: every row. Changes: nothing, NULL means what held before.
-- Locks: ACCESS EXCLUSIVE per table, catalogue only. Rollback: drop the columns.
ALTER TABLE "Tournament" ADD COLUMN "byeRules" TEXT;
ALTER TABLE "ExcludedRound" ADD COLUMN "points" DOUBLE PRECISION;
ALTER TABLE "Pairing" ADD COLUMN "byeRequested" BOOLEAN;
