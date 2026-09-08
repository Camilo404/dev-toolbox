import { describe, expect, it } from 'vitest';
import { formatBytes } from './format';

describe('formatBytes', () => {
  it('preserves the placeholder for missing values', () => {
    expect(formatBytes(undefined)).toBe('—');
    expect(formatBytes(null)).toBe('—');
  });

  it('does not render NaN or Infinity as fake sizes', () => {
    expect(formatBytes(NaN)).toBe('—');
    expect(formatBytes(Infinity)).toBe('—');
    expect(formatBytes(-Infinity)).toBe('—');
  });

  it('does not render negative values as sizes', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(-1024)).toBe('—');
    expect(formatBytes(-1_000_000)).toBe('—');
  });

  it('preserves valid outputs', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 ** 2)).toBe('1.0 MB');
  });
});
