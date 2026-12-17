-- AlterTable
ALTER TABLE "Affiliate" ADD COLUMN     "lastActivityAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Affiliate_lastActivityAt_idx" ON "Affiliate"("lastActivityAt");
