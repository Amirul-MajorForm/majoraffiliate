-- AlterTable
ALTER TABLE "Affiliate" ADD COLUMN "talentFee" DOUBLE PRECISION,
ADD COLUMN "gmv" DOUBLE PRECISION;

-- CreateIndex
CREATE INDEX "Affiliate_talentFee_idx" ON "Affiliate"("talentFee");

-- CreateIndex
CREATE INDEX "Affiliate_gmv_idx" ON "Affiliate"("gmv");
