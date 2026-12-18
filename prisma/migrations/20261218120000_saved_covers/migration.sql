-- Saved cover images for tracked videos.
ALTER TABLE "TrackedVideo" ADD COLUMN "coverKey" TEXT;
ALTER TABLE "TrackedVideo" ADD COLUMN "coverAttempts" INTEGER NOT NULL DEFAULT 0;
