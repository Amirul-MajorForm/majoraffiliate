/**
 * A wa.me link that opens a WhatsApp chat (the app on a phone, WhatsApp Web or desktop on a computer).
 * Numbers saved without a country code are taken as local to WHATSAPP_DEFAULT_COUNTRY_CODE (65, Singapore).
 * Returns null when the number can't be dialled.
 */
export function whatsappLink(raw: string | null | undefined, defaultCountryCode = process.env.NEXT_PUBLIC_WHATSAPP_DEFAULT_COUNTRY_CODE || '65'): string | null {
  if (!raw) return null;
  const first = raw.split(/[\n,/;]| or /i)[0].trim(); // a cell with two numbers: use the first
  const intl = /^(\+|00)/.test(first);
  let digits = first.replace(/^00/, '').replace(/\D/g, '');
  if (!digits) return null;
  if (!intl) {
    const cc = defaultCountryCode.replace(/\D/g, '');
    if (digits.startsWith('0')) digits = cc + digits.replace(/^0+/, '');
    else if (digits.length <= 8) digits = cc + digits; // local number without a country code
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}
