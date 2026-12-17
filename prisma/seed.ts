// Fictional demo data. Every name, handle and number here is made up.
// Never put real workbook rows in this file: it is committed to Git.
// Run: npm run db:seed   (refuses to run when NODE_ENV=production unless SEED_DEMO=yes)
import { PrismaClient, type EngagementStatus, type Approval } from '@prisma/client';
import { engagementRate } from '../src/lib/metrics';

const prisma = new PrismaClient();

const HUES = [210, 262, 330, 20, 160, 45, 190, 290];
const cover = (i: number) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="270" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${HUES[i % 8]},70%,62%)"/><stop offset="1" stop-color="hsl(${(HUES[i % 8] + 40) % 360},65%,38%)"/></linearGradient></defs><rect width="270" height="480" fill="url(#g)"/><circle cx="135" cy="200" r="46" fill="rgba(255,255,255,.22)"/></svg>`)}`;

type Demo = { handle: string; name: string; followers: number; live: boolean | null; video: boolean | null; base: number; blacklist?: string };
const CREATORS: Demo[] = [
  { handle: 'demo.lina.glows', name: 'Lina Glows (demo)', followers: 182000, live: true, video: true, base: 9000 },
  { handle: 'demo.fitwithraf', name: 'Raf Fitness (demo)', followers: 96400, live: false, video: true, base: 5200 },
  { handle: 'demo.kitchen.mei', name: 'Mei in the Kitchen (demo)', followers: 412000, live: true, video: true, base: 15000 },
  { handle: 'demo.skinnotes', name: 'Skin Notes (demo)', followers: 23800, live: null, video: true, base: 2100 },
  { handle: 'demo.daily.amir', name: 'Amir Daily (demo)', followers: 61500, live: true, video: false, base: 1800 },
  { handle: 'demo.vitamin.vee', name: 'Vee Vitamins (demo)', followers: 8700, live: null, video: null, base: 600 },
  { handle: 'demo.momlife.sara', name: 'Sara Mom Life (demo)', followers: 135000, live: true, video: true, base: 7400 },
  { handle: 'demo.gymbro.ken', name: 'Ken Lifts (demo)', followers: 54000, live: false, video: true, base: 2600, blacklist: 'Demo: posted a competitor product in a paid slot and missed two deadlines.' },
  { handle: 'demo.glowup.nia', name: 'Nia Glow Up (demo)', followers: 271000, live: true, video: true, base: 11000 },
  { handle: 'demo.healthyhabits', name: 'Healthy Habits (demo)', followers: 39900, live: false, video: true, base: 3100 },
  { handle: 'demo.beauty.jo', name: 'Jo Beauty (demo)', followers: 15200, live: true, video: true, base: 1500 },
  { handle: 'demo.runner.tan', name: 'Tan Runs (demo)', followers: 77300, live: null, video: true, base: 4000 },
];

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== 'yes') {
    console.error('Refusing to seed demo data in production. Set SEED_DEMO=yes if you really want it.');
    process.exit(1);
  }
  const client = await prisma.client.upsert({ where: { name: 'Demo Wellness Co' }, update: {}, create: { name: 'Demo Wellness Co', notes: 'Fictional client for the demo.' } });
  const client2 = await prisma.client.upsert({ where: { name: 'Demo Skincare Lab' }, update: {}, create: { name: 'Demo Skincare Lab' } });
  const prodNames = ['Daily Multi', 'Fish Oil 1000', 'Sleep Calm', 'Glow Collagen'];
  const products = await Promise.all(prodNames.map((name) => prisma.product.upsert({ where: { clientId_name: { clientId: client.id, name } }, update: {}, create: { clientId: client.id, name } })));
  const serum = await prisma.product.upsert({ where: { clientId_name: { clientId: client2.id, name: 'Night Serum' } }, update: {}, create: { clientId: client2.id, name: 'Night Serum' } });
  const camp = async (clientId: string, name: string, start: string, end: string, prods: string[]) => {
    const c = await prisma.campaign.upsert({ where: { clientId_name: { clientId, name } }, update: {}, create: { clientId, name, startDate: new Date(start), endDate: new Date(end) } });
    for (const productId of prods) await prisma.campaignProduct.upsert({ where: { campaignId_productId: { campaignId: c.id, productId } }, update: {}, create: { campaignId: c.id, productId } });
    return c;
  };
  const july = await camp(client.id, 'July Affiliate 2026', '2026-07-01', '2026-07-31', [products[0].id, products[1].id]);
  const sept = await camp(client.id, 'September Affiliate 2026', '2026-09-01', '2026-09-30', [products[2].id, products[3].id]);
  const glow = await camp(client2.id, 'Night Serum Launch', '2026-11-01', '2026-12-15', [serum.id]);

  const now = Date.now();
  let vi = 0;
  const affs = [];
  for (const [i, d] of CREATORS.entries()) {
    const posts = Array.from({ length: 14 }, (_, k) => {
      const views = Math.round(d.base * (6 + ((i * 7 + k * 13) % 11)));
      const likes = Math.round(views * (0.04 + ((k * 3 + i) % 5) / 100));
      return {
        videoId: `90000${String(i).padStart(2, '0')}${String(k).padStart(12, '0')}`,
        caption: ['Morning routine, honest version', 'What I eat in a day', 'Trying the viral hack', 'Get ready with me', '3 things I stopped doing', 'Weekly reset', 'Q&A: your questions'][k % 7] + ' (demo)',
        postedAt: new Date(now - (k * 3 + i) * 86400e3),
        views: BigInt(views),
        likes,
        comments: Math.round(likes * 0.03),
        shares: Math.round(likes * 0.02),
        saves: Math.round(likes * 0.05),
        isPinned: k === 0 && i % 3 === 0,
        isAd: k === 4,
      };
    });
    const er = engagementRate(d.followers, posts.map((p) => ({ ...p, views: Number(p.views) })));
    const a = await prisma.affiliate.upsert({
      where: { handle: d.handle },
      update: {},
      create: {
        handle: d.handle,
        tiktokId: `demo-${i + 1}`,
        displayName: d.name,
        bio: 'Fictional creator for the demo. Not a real account.',
        followers: d.followers,
        following: 300 + i * 17,
        likesTotal: BigInt(d.followers * 23),
        videoCount: 120 + i * 9,
        engagementRate: er.rate,
        engagementSample: er.sample,
        avgViews: er.avgViews,
        canLivestream: d.live,
        canVideo: d.video,
        enrichmentStatus: i === 5 ? 'NEEDS_REFRESH' : 'OK',
        lastRefreshedAt: i === 5 ? null : new Date(now - (i + 1) * 3600e3 * 7),
        nextRefreshAt: new Date(now + (7 - (i % 7)) * 86400e3),
        lastActivityAt: posts[0].postedAt,
        source: 'seed',
        handles: { create: { handle: d.handle } },
        posts: i === 5 ? undefined : { create: posts.map((p) => ({ ...p, url: `https://www.tiktok.com/@${d.handle}/video/${p.videoId}`, coverUrl: cover(vi++) })) },
        snapshots: i === 5 ? undefined : { create: [{ followers: Math.round(d.followers * 0.94), engagementRate: er.rate, capturedAt: new Date(now - 7 * 86400e3), source: 'seed' }, { followers: d.followers, engagementRate: er.rate, source: 'seed' }] },
      },
    });
    if (d.blacklist && !a.isBlacklisted) {
      await prisma.blacklistEvent.create({ data: { affiliateId: a.id, action: 'ADD', reason: d.blacklist, userId: 'seed', userName: 'Demo admin' } });
      await prisma.affiliate.update({ where: { id: a.id }, data: { isBlacklisted: true, blacklistReason: d.blacklist, blacklistedAt: new Date(now - 20 * 86400e3), blacklistedBy: 'Demo admin' } });
    }
    affs.push(a);
  }

  const plan: [number, string, EngagementStatus, Approval | null, number][] = [
    [0, july.id, 'CONTENT_POSTED', 'APPROVED', 2], [1, july.id, 'CONTENT_POSTED', 'APPROVED', 1], [2, july.id, 'PENDING_CONTENT', 'APPROVED', 0],
    [3, july.id, 'CONTACTED', 'PENDING', 0], [7, july.id, 'DROPPED', 'APPROVED', 0], [6, sept.id, 'CONTENT_POSTED', 'APPROVED', 2],
    [8, sept.id, 'PENDING_CONTENT', 'APPROVED', 0], [9, sept.id, 'SHORTLISTED', null, 0], [0, sept.id, 'CONTENT_POSTED', 'APPROVED', 1],
    [10, glow.id, 'CONTENT_POSTED', 'APPROVED', 1], [8, glow.id, 'CONTACTED', null, 0], [11, glow.id, 'DECLINED', null, 0],
  ];
  for (const [ai, campaignId, status, approval, nVideos] of plan) {
    const a = affs[ai];
    const e = await prisma.engagement.upsert({
      where: { campaignId_affiliateId: { campaignId, affiliateId: a.id } },
      update: {},
      create: { campaignId, affiliateId: a.id, status, approval, notes: status === 'PENDING_CONTENT' ? 'Sample delivered. Waiting for draft.' : null, postedAt: status === 'CONTENT_POSTED' ? new Date(now - 10 * 86400e3) : null },
    });
    for (let k = 0; k < nVideos; k++) {
      const videoId = `91000${String(ai).padStart(2, '0')}${campaignId.slice(-4).replace(/\D/g, '0').padStart(4, '0')}${String(k).padStart(8, '0')}`;
      const url = `https://www.tiktok.com/@${a.handle}/video/${videoId}`;
      await prisma.trackedVideo.upsert({
        where: { dedupeKey: `v:${videoId}` },
        update: {},
        create: {
          dedupeKey: `v:${videoId}`, videoId, url, sourceUrls: [url], canonicalUrl: url, state: k === 1 ? 'UNAVAILABLE' : 'OK',
          error: k === 1 ? 'Demo: video was made private.' : null, affiliateId: a.id, campaignId, engagementId: e.id, authorHandle: a.handle,
          caption: k === 1 ? null : `Demo client video ${k + 1} for @${a.handle}`, coverUrl: k === 1 ? null : cover(vi++),
          postedAt: new Date(now - (12 + k) * 86400e3), views: BigInt(20000 + ai * 3100 + k * 900), likes: 1200 + ai * 40, comments: 40 + ai, shares: 12 + k,
        },
      });
    }
  }
  const recruit: [number, Approval, string | null][] = [[4, 'NOT_APPROVED', 'Audience mostly outside the target market'], [5, 'PENDING', null], [1, 'APPROVED', null], [11, 'APPROVED', null]];
  for (const [ai, approval, reason] of recruit) {
    await prisma.recruitmentRecord.upsert({
      where: { sourceKey: `seed|${affs[ai].handle}` },
      update: {},
      create: { sourceKey: `seed|${affs[ai].handle}`, affiliateId: affs[ai].id, clientId: client.id, drive: 'Demo November Recruitment', submittedAt: new Date(now - 30 * 86400e3), approval, reason, productInterest: 'Daily Multi', livestreamAnswer: 'Yes', videoAnswer: 'Yes' },
    });
  }
  console.log(`Seeded ${CREATORS.length} fictional creators, 2 clients, 3 campaigns.`);
  console.log('Create your first login with: npm run user:invite -- you@company.com "Your Name" admin');
}

main().finally(() => prisma.$disconnect());
