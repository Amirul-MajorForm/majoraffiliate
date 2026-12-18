import { prisma } from './db';
import { HttpError } from './api';

export type MoveSummary = {
  from: string;
  to: string;
  campaignsMoved: number;
  campaignsMerged: number;
  campaignsKept: number;
  signupsMoved: number;
  signupsAlreadyThere: number;
  duplicateSignupsRemoved: number;
};

/**
 * Fix an import that was applied to the wrong client: move what that import created
 * (campaigns with their creators, videos and products, and sign-up records) to another client.
 * Only things created by this import move; anything the old client had before stays put.
 */
export async function moveImportToClient(batchId: string, toName: string, userId: string): Promise<MoveSummary> {
  const batch = await prisma.importBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new HttpError(404, 'Import not found.');
  if (batch.status !== 'APPLIED') throw new HttpError(409, 'Only an applied import can be moved.');
  const name = toName.trim();
  if (!name) throw new HttpError(400, 'Pick a client.');
  const from = await prisma.client.findUnique({ where: { name: batch.clientName } });
  if (!from) throw new HttpError(404, `Client "${batch.clientName}" no longer exists.`);
  if (from.name === name) throw new HttpError(400, `This import is already under ${name}.`);
  const since = batch.createdAt;

  return prisma.$transaction(
    async (tx) => {
      const to = await tx.client.upsert({ where: { name }, update: {}, create: { name } });
      const s: MoveSummary = { from: from.name, to: to.name, campaignsMoved: 0, campaignsMerged: 0, campaignsKept: 0, signupsMoved: 0, signupsAlreadyThere: 0, duplicateSignupsRemoved: 0 };
      const links = await tx.importRowLink.findMany({ where: { batchId } });

      // Campaigns: those this import created under the old client.
      const engLinks = links.filter((l) => l.entityType === 'engagement');
      const engagements = await tx.engagement.findMany({
        where: { id: { in: engLinks.map((l) => l.entityId) }, campaign: { clientId: from.id } },
        select: { id: true, campaignId: true, affiliate: { select: { handle: true } } },
      });
      const campaignIds = [...new Set(engagements.map((e) => e.campaignId))];
      const campaigns = await tx.campaign.findMany({ where: { id: { in: campaignIds } }, include: { products: { include: { product: true } } } });
      const sheetOf = new Map(engLinks.map((l) => [l.entityId, l.sheet]));

      for (const c of campaigns) {
        if (c.createdAt < since) {
          s.campaignsKept++; // it existed before this import: leave it with the old client
          continue;
        }
        const clash = await tx.campaign.findUnique({ where: { clientId_name: { clientId: to.id, name: c.name } } });
        let targetId = c.id;
        if (!clash) {
          await tx.campaign.update({ where: { id: c.id }, data: { clientId: to.id } });
          s.campaignsMoved++;
        } else {
          // The new client already has a campaign with this name: fold this one into it.
          targetId = clash.id;
          for (const e of await tx.engagement.findMany({ where: { campaignId: c.id } })) {
            const there = await tx.engagement.findUnique({ where: { campaignId_affiliateId: { campaignId: clash.id, affiliateId: e.affiliateId } } });
            if (there) {
              await tx.trackedVideo.updateMany({ where: { engagementId: e.id }, data: { engagementId: there.id } });
              await tx.engagement.delete({ where: { id: e.id } });
            } else {
              await tx.engagement.update({ where: { id: e.id }, data: { campaignId: clash.id } });
            }
          }
          await tx.trackedVideo.updateMany({ where: { campaignId: c.id }, data: { campaignId: clash.id } });
          s.campaignsMerged++;
        }

        // Products belong to a client, so give the new client its own copies.
        for (const cp of c.products) {
          if (cp.product.clientId === to.id) continue;
          const p = await tx.product.upsert({ where: { clientId_name: { clientId: to.id, name: cp.product.name } }, update: {}, create: { clientId: to.id, name: cp.product.name } });
          await tx.campaignProduct.upsert({ where: { campaignId_productId: { campaignId: targetId, productId: p.id } }, update: {}, create: { campaignId: targetId, productId: p.id } });
          const eps = await tx.engagementProduct.findMany({ where: { productId: cp.productId, engagement: { campaignId: targetId } } });
          for (const ep of eps) {
            await tx.engagementProduct.upsert({ where: { engagementId_productId: { engagementId: ep.engagementId, productId: p.id } }, update: {}, create: { engagementId: ep.engagementId, productId: p.id } });
          }
          await tx.engagementProduct.deleteMany({ where: { productId: cp.productId, engagement: { campaignId: targetId } } });
          await tx.campaignProduct.deleteMany({ where: { productId: cp.productId, campaignId: { in: [c.id, targetId] } } });
          const used = await tx.product.findUnique({ where: { id: cp.productId }, select: { createdAt: true, _count: { select: { campaigns: true, engagements: true } } } });
          if (used && used.createdAt >= since && !used._count.campaigns && !used._count.engagements) await tx.product.delete({ where: { id: cp.productId } });
        }
        if (clash) await tx.campaign.delete({ where: { id: c.id } });
      }

      // An earlier import may have read the same tracker tab as a sign-up form for the new client.
      for (const e of engagements) {
        const sheet = sheetOf.get(e.id);
        if (!sheet || !campaigns.some((c) => c.id === e.campaignId && c.createdAt >= since)) continue;
        const r = await tx.recruitmentRecord.deleteMany({ where: { sourceKey: { startsWith: `${to.id}|${sheet}|${e.affiliate.handle}|` } } });
        s.duplicateSignupsRemoved += r.count;
      }

      // Sign-up records this import created under the old client.
      const recIds = links.filter((l) => l.entityType === 'recruitment').map((l) => l.entityId);
      const recs = await tx.recruitmentRecord.findMany({ where: { id: { in: recIds }, clientId: from.id, createdAt: { gte: since }, sourceKey: { startsWith: `${from.id}|` } } });
      for (const r of recs) {
        const key = `${to.id}|${r.sourceKey.slice(from.id.length + 1)}`;
        const contact = await tx.restrictedContact.findUnique({ where: { sourceKey: r.sourceKey } });
        const contactThere = contact ? await tx.restrictedContact.findUnique({ where: { sourceKey: key } }) : null;
        if (contact) {
          if (contactThere) await tx.restrictedContact.delete({ where: { id: contact.id } });
          else await tx.restrictedContact.update({ where: { id: contact.id }, data: { sourceKey: key } });
        }
        if (await tx.recruitmentRecord.findUnique({ where: { sourceKey: key } })) {
          await tx.recruitmentRecord.delete({ where: { id: r.id } });
          s.signupsAlreadyThere++;
        } else {
          await tx.recruitmentRecord.update({ where: { id: r.id }, data: { clientId: to.id, sourceKey: key } });
          s.signupsMoved++;
        }
      }

      await tx.importBatch.update({ where: { id: batchId }, data: { clientName: to.name } });
      await tx.auditLog.create({ data: { userId, action: 'import.move', entity: 'import', entityId: batchId, detail: s } });
      return s;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
