-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "TokenKind" AS ENUM ('INVITE', 'RESET');

-- CreateEnum
CREATE TYPE "EnrichmentStatus" AS ENUM ('PENDING', 'OK', 'NEEDS_REFRESH', 'FAILED', 'NOT_FOUND');

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('PROFILE', 'VIDEO');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "EngagementStatus" AS ENUM ('SHORTLISTED', 'CONTACTED', 'PENDING_CONTENT', 'CONTENT_POSTED', 'DECLINED', 'DROPPED');

-- CreateEnum
CREATE TYPE "Approval" AS ENUM ('APPROVED', 'NOT_APPROVED', 'PENDING');

-- CreateEnum
CREATE TYPE "VideoState" AS ENUM ('PENDING', 'OK', 'UNAVAILABLE', 'INVALID');

-- CreateEnum
CREATE TYPE "BlacklistAction" AS ENUM ('ADD', 'REMOVE');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEW', 'APPLIED', 'DISCARDED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'MEMBER',
    "passwordHash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserToken" (
    "id" TEXT NOT NULL,
    "kind" "TokenKind" NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Affiliate" (
    "id" TEXT NOT NULL,
    "tiktokId" TEXT,
    "handle" TEXT NOT NULL,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "bio" TEXT,
    "followers" INTEGER,
    "following" INTEGER,
    "likesTotal" BIGINT,
    "videoCount" INTEGER,
    "engagementRate" DOUBLE PRECISION,
    "engagementSample" INTEGER,
    "avgViews" DOUBLE PRECISION,
    "canLivestream" BOOLEAN,
    "canVideo" BOOLEAN,
    "notes" TEXT,
    "manualFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enrichmentStatus" "EnrichmentStatus" NOT NULL DEFAULT 'PENDING',
    "lastRefreshedAt" TIMESTAMP(3),
    "lastRefreshError" TEXT,
    "nextRefreshAt" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "isBlacklisted" BOOLEAN NOT NULL DEFAULT false,
    "blacklistReason" TEXT,
    "blacklistedAt" TIMESTAMP(3),
    "blacklistedBy" TEXT,

    CONSTRAINT "Affiliate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AffiliateHandle" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AffiliateHandle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileSnapshot" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "followers" INTEGER,
    "likesTotal" BIGINT,
    "videoCount" INTEGER,
    "engagementRate" DOUBLE PRECISION,
    "engagementSample" INTEGER,
    "avgViews" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'apify',

    CONSTRAINT "ProfileSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshJob" (
    "id" TEXT NOT NULL,
    "kind" "JobKind" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "trigger" TEXT NOT NULL,
    "affiliateId" TEXT,
    "videoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requestedBy" TEXT,
    "usedActor" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "RefreshJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicPost" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "caption" TEXT,
    "postedAt" TIMESTAMP(3),
    "coverUrl" TEXT,
    "durationSec" INTEGER,
    "views" BIGINT,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "isAd" BOOLEAN NOT NULL DEFAULT false,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignProduct" (
    "campaignId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "CampaignProduct_pkey" PRIMARY KEY ("campaignId","productId")
);

-- CreateTable
CREATE TABLE "Engagement" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "status" "EngagementStatus" NOT NULL DEFAULT 'SHORTLISTED',
    "approval" "Approval",
    "notes" TEXT,
    "contactedAt" TIMESTAMP(3),
    "postedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "manualFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "blacklistOverrideReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Engagement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngagementProduct" (
    "engagementId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "EngagementProduct_pkey" PRIMARY KEY ("engagementId","productId")
);

-- CreateTable
CREATE TABLE "TrackedVideo" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "videoId" TEXT,
    "url" TEXT NOT NULL,
    "sourceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "canonicalUrl" TEXT,
    "state" "VideoState" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "affiliateId" TEXT,
    "campaignId" TEXT,
    "engagementId" TEXT,
    "authorHandle" TEXT,
    "caption" TEXT,
    "coverUrl" TEXT,
    "postedAt" TIMESTAMP(3),
    "views" BIGINT,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "metricsAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackedVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecruitmentRecord" (
    "id" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "clientId" TEXT,
    "drive" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "approval" "Approval",
    "reason" TEXT,
    "contactStatus" TEXT,
    "productInterest" TEXT,
    "livestreamAnswer" TEXT,
    "videoAnswer" TEXT,
    "manualFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecruitmentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestrictedContact" (
    "id" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "realName" TEXT,
    "whatsapp" TEXT,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestrictedContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlacklistEvent" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "action" "BlacklistAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlacklistEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PREVIEW',
    "includePersonal" BOOLEAN NOT NULL DEFAULT false,
    "plan" JSONB NOT NULL,
    "decisions" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRowLink" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sheet" TEXT NOT NULL,
    "row" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRowLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "LoginAttempt_key_createdAt_idx" ON "LoginAttempt"("key", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliate_tiktokId_key" ON "Affiliate"("tiktokId");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliate_handle_key" ON "Affiliate"("handle");

-- CreateIndex
CREATE INDEX "Affiliate_followers_idx" ON "Affiliate"("followers");

-- CreateIndex
CREATE INDEX "Affiliate_engagementRate_idx" ON "Affiliate"("engagementRate");

-- CreateIndex
CREATE INDEX "Affiliate_isBlacklisted_idx" ON "Affiliate"("isBlacklisted");

-- CreateIndex
CREATE UNIQUE INDEX "AffiliateHandle_handle_key" ON "AffiliateHandle"("handle");

-- CreateIndex
CREATE INDEX "ProfileSnapshot_affiliateId_capturedAt_idx" ON "ProfileSnapshot"("affiliateId", "capturedAt");

-- CreateIndex
CREATE INDEX "RefreshJob_status_createdAt_idx" ON "RefreshJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RefreshJob_usedActor_startedAt_idx" ON "RefreshJob"("usedActor", "startedAt");

-- CreateIndex
CREATE INDEX "PublicPost_affiliateId_postedAt_idx" ON "PublicPost"("affiliateId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicPost_affiliateId_videoId_key" ON "PublicPost"("affiliateId", "videoId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_name_key" ON "Client"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Campaign_clientId_name_key" ON "Campaign"("clientId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_clientId_name_key" ON "Product"("clientId", "name");

-- CreateIndex
CREATE INDEX "Engagement_status_idx" ON "Engagement"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Engagement_campaignId_affiliateId_key" ON "Engagement"("campaignId", "affiliateId");

-- CreateIndex
CREATE UNIQUE INDEX "TrackedVideo_dedupeKey_key" ON "TrackedVideo"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "TrackedVideo_videoId_key" ON "TrackedVideo"("videoId");

-- CreateIndex
CREATE INDEX "TrackedVideo_affiliateId_idx" ON "TrackedVideo"("affiliateId");

-- CreateIndex
CREATE INDEX "TrackedVideo_campaignId_idx" ON "TrackedVideo"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "RecruitmentRecord_sourceKey_key" ON "RecruitmentRecord"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "RestrictedContact_sourceKey_key" ON "RestrictedContact"("sourceKey");

-- CreateIndex
CREATE INDEX "BlacklistEvent_affiliateId_createdAt_idx" ON "BlacklistEvent"("affiliateId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "ImportRowLink_entityType_entityId_idx" ON "ImportRowLink"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRowLink_batchId_sheet_row_entityType_entityId_key" ON "ImportRowLink"("batchId", "sheet", "row", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserToken" ADD CONSTRAINT "UserToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateHandle" ADD CONSTRAINT "AffiliateHandle_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileSnapshot" ADD CONSTRAINT "ProfileSnapshot_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshJob" ADD CONSTRAINT "RefreshJob_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicPost" ADD CONSTRAINT "PublicPost_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignProduct" ADD CONSTRAINT "CampaignProduct_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignProduct" ADD CONSTRAINT "CampaignProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementProduct" ADD CONSTRAINT "EngagementProduct_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementProduct" ADD CONSTRAINT "EngagementProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackedVideo" ADD CONSTRAINT "TrackedVideo_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackedVideo" ADD CONSTRAINT "TrackedVideo_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackedVideo" ADD CONSTRAINT "TrackedVideo_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecruitmentRecord" ADD CONSTRAINT "RecruitmentRecord_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecruitmentRecord" ADD CONSTRAINT "RecruitmentRecord_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestrictedContact" ADD CONSTRAINT "RestrictedContact_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlacklistEvent" ADD CONSTRAINT "BlacklistEvent_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRowLink" ADD CONSTRAINT "ImportRowLink_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
