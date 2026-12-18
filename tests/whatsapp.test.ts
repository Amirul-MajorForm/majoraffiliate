import { describe, expect, it } from 'vitest';
import { whatsappLink } from '@/lib/whatsapp';

describe('whatsappLink', () => {
  it('adds the default country code to local numbers', () => {
    expect(whatsappLink('9000 0001', '65')).toBe('https://wa.me/6590000001');
    expect(whatsappLink('+65 9000 0001', '65')).toBe('https://wa.me/6590000001');
    expect(whatsappLink('6590000001', '65')).toBe('https://wa.me/6590000001');
    expect(whatsappLink('+60 12-000 0001', '65')).toBe('https://wa.me/60120000001');
    expect(whatsappLink('0060120000001', '65')).toBe('https://wa.me/60120000001');
  });
  it('uses the first of several numbers and rejects junk', () => {
    expect(whatsappLink('9000 0001 / 9000 0002', '65')).toBe('https://wa.me/6590000001');
    expect(whatsappLink('n/a', '65')).toBeNull();
    expect(whatsappLink('', '65')).toBeNull();
    expect(whatsappLink('123', '65')).toBeNull();
  });
});
