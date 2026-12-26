-- AlterEnum
ALTER TYPE "EngagementStatus" ADD VALUE 'ARRANGE_DELIVERY' BEFORE 'PENDING_CONTENT';

-- AlterTable
ALTER TABLE "Engagement" ADD COLUMN "clientSharedAt" TIMESTAMP(3),
ADD COLUMN "clientDecision" "Approval",
ADD COLUMN "clientDecidedAt" TIMESTAMP(3),
ADD COLUMN "clientDecidedVia" TEXT,
ADD COLUMN "clientNote" TEXT;

-- AlterTable
ALTER TABLE "FormResponse" ADD COLUMN "engagementId" TEXT;

-- Link answers already sent to the campaign entry they created.
UPDATE "FormResponse" r SET "engagementId" = e."id" FROM "Engagement" e WHERE e."campaignId" = r."campaignId" AND e."affiliateId" = r."affiliateId";

-- AddForeignKey
ALTER TABLE "FormResponse" ADD CONSTRAINT "FormResponse_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
