-- Videos the downloader reported as deleted or private used up their save attempts. Try once more so
-- they get marked Unavailable (the app now does that) instead of showing "No cover yet".
UPDATE "TrackedVideo" SET "fileAttempts" = 0
WHERE "fileKey" IS NULL AND "fileError" LIKE '%does not exist, or it is private or deleted%';
