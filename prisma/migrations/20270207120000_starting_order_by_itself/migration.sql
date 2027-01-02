-- The starting numbers follow the list by themselves until round 1 is paired
-- (docs/plans/profile-broadcast-statistics.md, step 2). "sortStartRankAuto"
-- existed without an effect; from now on it is the switch.
-- Survives: every row and every starting number. Changes: tournaments without
-- a paired round whose list is not in rating order today keep that order, the
-- switch is turned off for them.
-- "Player"."fideRatings" is new and empty until the field is saved next.
-- Locks: ACCESS EXCLUSIVE on "Player" (catalogue only), ROW EXCLUSIVE on "Tournament" for the matching rows, well under a second.
-- Rollback: UPDATE "Tournament" SET "sortStartRankAuto" = true;
-- ALTER TABLE "Player" DROP COLUMN "fideRatings".

ALTER TABLE "Player" ADD COLUMN     "fideRatings" JSONB;

UPDATE "Tournament" SET "sortStartRankAuto" = false
WHERE "id" IN (
  SELECT r."tournamentId" FROM (
    SELECT p."tournamentId", p."rating", LAG(p."rating") OVER (PARTITION BY p."tournamentId" ORDER BY p."startingRank", p."id") AS "before"
    FROM (
      SELECT pl."id", pl."tournamentId", pl."startingRank",
        CASE t."sortingDisplay"::text
          WHEN 'INTERNATIONAL_RATING' THEN pl."ratingInternational"
          WHEN 'INTERNATIONAL_RATING_ONLY' THEN pl."ratingInternational"
          WHEN 'NATIONAL_RATING' THEN pl."ratingNational"
          WHEN 'NATIONAL_RATING_ONLY' THEN pl."ratingNational"
          WHEN 'RATING_MAX' THEN GREATEST(pl."ratingNational", pl."ratingInternational")
          WHEN 'INT_THEN_NAT_RATING' THEN CASE WHEN pl."ratingInternational" > 0 THEN pl."ratingInternational" ELSE pl."ratingNational" END
          ELSE CASE WHEN pl."ratingNational" > 0 THEN pl."ratingNational" ELSE pl."ratingInternational" END
        END AS "rating"
      FROM "Player" pl
      JOIN "Tournament" t ON t."id" = pl."tournamentId"
      WHERE pl."active"
        AND NOT EXISTS (SELECT 1 FROM "Round" ro WHERE ro."tournamentId" = pl."tournamentId" AND ro."status"::text <> 'PENDING')
    ) p
  ) r
  WHERE r."rating" > r."before"
);
