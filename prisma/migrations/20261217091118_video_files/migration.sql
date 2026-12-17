-- AlterTable
ALTER TABLE "TrackedVideo" ADD COLUMN     "fileAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fileBytes" INTEGER,
ADD COLUMN     "fileError" TEXT,
ADD COLUMN     "fileKey" TEXT,
ADD COLUMN     "fileStoredAt" TIMESTAMP(3);
