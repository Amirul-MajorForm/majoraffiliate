-- Video files now come from a downloader that can fetch TikTok Shop videos.
-- Give every client video that was not saved a fresh set of tries.
UPDATE "TrackedVideo" SET "fileAttempts" = 0, "fileError" = NULL WHERE "fileKey" IS NULL;
