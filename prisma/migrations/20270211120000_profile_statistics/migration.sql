-- Who sees a player's statistics and games, and what the moves of a game say
-- (docs/plans/profile-broadcast-statistics.md, step 6).
-- PlayerProfile: columns with constant defaults (metadata only, no rewrite);
-- every profile stays as public as it is. GameFacts: a new table, a cache
-- keyed by the hash of a PGN: it can be emptied at any time.
-- Rollback: drop the columns, the table and the enum.
CREATE TYPE "ProfileAudience" AS ENUM ('PUBLIC', 'OWNER', 'OFF');

ALTER TABLE "PlayerProfile"
  ADD COLUMN "statsAudience" "ProfileAudience" NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "gamesAudience" "ProfileAudience" NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "nemesisPublic" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "favouriteStats" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "badgesShown" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "yearReviewShown" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "GameFacts" (
  "pgnHash" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "facts" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GameFacts_pkey" PRIMARY KEY ("pgnHash")
);
