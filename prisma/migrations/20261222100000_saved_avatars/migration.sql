-- Profile photos are copied into our bucket, because TikTok's photo links expire
ALTER TABLE "Affiliate" ADD COLUMN "avatarKey" TEXT;
ALTER TABLE "Affiliate" ADD COLUMN "avatarSrc" TEXT;
ALTER TABLE "Affiliate" ADD COLUMN "avatarTried" TEXT;
ALTER TABLE "Affiliate" ADD COLUMN "avatarAttempts" INTEGER NOT NULL DEFAULT 0;
