-- Demo links: one made-up brand name over the real videos of several clients
ALTER TABLE "ClientShare" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "ClientShare" ADD COLUMN "clientIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ClientShare" ADD COLUMN "title" TEXT;
