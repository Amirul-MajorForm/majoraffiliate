-- Preferred creators
ALTER TABLE "Affiliate" ADD COLUMN "preferredAt" TIMESTAMP(3);
CREATE INDEX "Affiliate_preferredAt_idx" ON "Affiliate"("preferredAt");
