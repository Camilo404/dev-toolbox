import { describe, expect, it } from 'vitest';
import { buildAuditFilename, isAbsoluteHttpUrl, isValidTwitterCard, stripTrackingParams } from './socialMeta';

describe('socialMeta', () => {
  it('valida URLs absolutas http(s)', () => {
    expect(isAbsoluteHttpUrl('https://example.com/x.jpg')).toBe(true);
    expect(isAbsoluteHttpUrl('/relativa.jpg')).toBe(false);
    expect(isAbsoluteHttpUrl('javascript:void(0)')).toBe(false);
  });

  it('valida twitter:card', () => {
    expect(isValidTwitterCard('summary_large_image')).toBe(true);
    expect(isValidTwitterCard('Summary')).toBe(true);
    expect(isValidTwitterCard('foto')).toBe(false);
  });

  it('quita params de tracking antes de comparar', () => {
    expect(stripTrackingParams('https://example.com/a?utm_source=x&b=1')).toBe('https://example.com/a?b=1');
    expect(stripTrackingParams('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
  });

  it('construye nombres de archivo por host', () => {
    expect(buildAuditFilename('seo-audit', 'https://example.com/a', 'md')).toBe('seo-audit-example-com.md');
    expect(buildAuditFilename('seo-audit', 'no-url', 'md')).toBe('seo-audit.md');
  });
});
