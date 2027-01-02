-- Player details of an account (docs/plans/profile-broadcast-statistics.md, step 3):
-- what the registration forms start with. One nullable column, no rewrite, no
-- existing row changes. Rollback: ALTER TABLE "User" DROP COLUMN "playerDetails";
ALTER TABLE "User" ADD COLUMN "playerDetails" JSONB;
