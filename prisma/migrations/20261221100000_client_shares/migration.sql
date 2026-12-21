-- Read-only client links: a client opens /c/<token> to see their campaigns and videos
CREATE TABLE "ClientShare" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "label" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ClientShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ClientShare_token_key" ON "ClientShare"("token");
CREATE INDEX "ClientShare_clientId_idx" ON "ClientShare"("clientId");
ALTER TABLE "ClientShare" ADD CONSTRAINT "ClientShare_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
