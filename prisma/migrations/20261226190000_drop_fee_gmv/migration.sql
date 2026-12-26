-- Talent fee and GMV were removed from the app.
DROP INDEX "Affiliate_talentFee_idx";
DROP INDEX "Affiliate_gmv_idx";
ALTER TABLE "Affiliate" DROP COLUMN "talentFee", DROP COLUMN "gmv";
UPDATE "Affiliate" SET "manualFields" = array_remove(array_remove("manualFields", 'talentFee'), 'gmv') WHERE "manualFields" && ARRAY['talentFee', 'gmv'];
