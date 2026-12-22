// Rows pasted from Google Sheets (or Excel) go through the same importer as an uploaded workbook:
// they're written into a one-tab workbook in memory, then previewed and applied the usual way.
import ExcelJS from 'exceljs';
import { mapHeader } from './import';
import { normalizeHandle } from './tiktok';

export type PastedCell = string | { text: string; href?: string };
export const MAX_PASTE_ROWS = 5000;
export const MAX_PASTE_COLS = 60;

const text = (c: PastedCell | undefined) => (typeof c === 'string' ? c : c?.text ?? '').slice(0, 5000);
const href = (c: PastedCell | undefined) => (typeof c === 'object' && c?.href && /^https?:\/\//i.test(c.href) ? c.href.slice(0, 2000) : null);

/** Excel tab names: 31 characters, none of []:*?/\ . */
export function tabName(raw: string): string {
  const t = raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31);
  return t || 'Pasted';
}

/** A plain list of handles or profile links, with no header row. */
function looksLikeHandles(rows: PastedCell[][]): boolean {
  const first = rows.map((r) => text(r[0]).trim()).filter(Boolean);
  return first.length > 0 && first.every((v) => /tiktok\.com\/@/i.test(v) || !!normalizeHandle(v));
}

/** Does any of the first rows have a TikTok handle column the importer recognises? */
export function hasHeader(rows: PastedCell[][]): boolean {
  return rows.slice(0, 6).some((r) => mapHeader(r.map(text)).handle !== undefined);
}

export async function pastedWorkbook(rowsIn: PastedCell[][], sheet: string): Promise<{ buffer: Buffer; rows: number; headerAdded: boolean }> {
  let rows = rowsIn.slice(0, MAX_PASTE_ROWS + 6).map((r) => r.slice(0, MAX_PASTE_COLS)).filter((r) => r.some((c) => text(c).trim()));
  let headerAdded = false;
  if (!hasHeader(rows)) {
    if (!looksLikeHandles(rows)) throw new Error('No TikTok handle column found. Copy the header row too, or paste a single column of handles or profile links.');
    // A profile link becomes its handle; the importer's handle column expects a handle.
    const handleOf = (c: PastedCell | undefined) => {
      const v = text(c).trim();
      const m = (href(c) ?? v).match(/tiktok\.com\/@([^/?#\s]+)/i);
      return m ? decodeURIComponent(m[1]) : v;
    };
    rows = [['TikTok Handle'], ...rows.map((r) => [handleOf(r[0])])];
    headerAdded = true;
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(tabName(sheet));
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 1);
    r.forEach((c, j) => {
      const link = href(c);
      const t = text(c);
      row.getCell(j + 1).value = link ? { text: t || link, hyperlink: link } : t;
    });
    row.commit();
  });
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, rows: rows.length - 1, headerAdded };
}
