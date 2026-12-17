// Builds a small fictional workbook with the same shape as the real affiliate sheet:
// a recruitment tab (leading space in its name), and a campaign tab whose header starts in column B.
// Every handle, name and number is made up.
import ExcelJS from 'exceljs';

export const FIXTURE = {
  recruitmentTab: ' Nov Demo Recruitment',
  campaignTab: 'Consolidated',
  client: 'Fixture Client',
};

export async function buildFixtureWorkbook(opts: { extraVideo?: string } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const r = wb.addWorksheet(FIXTURE.recruitmentTab);
  r.addRow([
    'Timestamp', 'Name', 'TikTok Handle (without @)', 'Whatsapp Number', 'Address For Sample Delivery',
    'I am interested to do branded livestreams', 'I am interested in creating videos for other brands', 'Link', 'Affiliate Status', 'Reason', 'Status', 'Posted Content',
  ]);
  r.addRow([new Date('2026-11-02T03:00:00Z'), 'Fixture Alpha', 'fx.alpha', '+00 0000 0001', '1 Fixture Street', 'Interested', 'Yes', 'https://www.tiktok.com/@fx.alpha', 'Approved', '', 'Contacted', '']);
  r.addRow([new Date('2026-11-03T03:00:00Z'), 'Fixture Beta', 'fx.beta', '+00 0000 0002', '2 Fixture Street', 'Not interested', 'No', '', 'Not Approved', 'Audience outside market', '', '']);
  r.addRow([new Date('2026-11-04T03:00:00Z'), 'Fixture Gamma', 'fx.gamma', '', '', '', '', '', 'Pending', '', '', '']);
  r.addRow([new Date('2026-11-05T03:00:00Z'), 'Fixture Delta', '  @FX.Delta ', '', '', 'Maybe later', '', '', 'Approved', '', '', '@/video/7400000000000000009']);

  const c = wb.addWorksheet(FIXTURE.campaignTab);
  c.addRow(['', 'TIkTok Handle', 'Status', 'Video Link', 'Account Link', 'Comment', 'Product', 'Campaign Name']);
  c.addRow(['', 'fx.alpha', 'Content Posted', 'https://www.tiktok.com/@fx.alpha/video/7400000000000000001\nhttps://vt.tiktok.com/ZSfx0001/', 'https://www.tiktok.com/@fx.alpha', 'Two videos in one cell', 'Fixture Multi', 'Fixture July Affiliate 2026']);
  c.addRow(['', 'fx.beta', 'Pending Content', '', 'https://www.tiktok.com/@fx.beta', '', 'Fixture Oil', 'Fixture July Affiliate 2026']);
  c.addRow(['', 'fx.epsilon', 'Content Posted', `https://www.tiktok.com/@fx.epsilon/video/7400000000000000002${opts.extraVideo ? `\n${opts.extraVideo}` : ''}`, '', '', 'Fixture Multi', 'Fixture Affiliate July']);
  c.addRow(['', 'fx.zeta', 'Contacted', 'not a link at all', '', '', '', 'Fixture July Affiliate 2026']);
  c.addRow(['', 'fx.alpha', 'Content Posted', 'https://www.tiktok.com/@fx.alpha/video/7400000000000000001', '', 'Same video again', '', 'Fixture July Affiliate 2026']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
