-- Download a client video again while keeping the saved copy until the new one lands
ALTER TABLE "TrackedVideo" ADD COLUMN "fileRefetch" BOOLEAN NOT NULL DEFAULT false;
