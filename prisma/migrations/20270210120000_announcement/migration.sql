-- The announcement of a tournament as a PDF (docs/plans/profile-broadcast-statistics.md, step 5).
-- Survives: every row. Changes: a new table. Locks: SHARE ROW EXCLUSIVE on "Tournament"
-- for the key, an instant. Rollback: drop the table and the type.
CREATE TYPE "AnnouncementSource" AS ENUM ('UPLOAD', 'GENERATED');
CREATE TABLE "TournamentAnnouncement" (
    "tournamentId" TEXT NOT NULL,
    "options" JSONB,
    "logoKey" TEXT,
    "source" "AnnouncementSource",
    "storageKey" TEXT,
    "fileName" TEXT,
    "sizeBytes" INTEGER,
    "facts" JSONB,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TournamentAnnouncement_pkey" PRIMARY KEY ("tournamentId")
);
ALTER TABLE "TournamentAnnouncement" ADD CONSTRAINT "TournamentAnnouncement_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
