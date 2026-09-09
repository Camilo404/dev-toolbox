import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration } from './format';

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

  it('climbs the unit ladder past megabytes', () => {
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
    expect(formatBytes(1024 ** 4)).toBe('1.0 TB');
    expect(formatBytes(2.5 * 1024 ** 4)).toBe('2.5 TB');
    expect(formatBytes(1024 ** 5)).toBe('1.0 PB');
    expect(formatBytes(3 * 1024 ** 5)).toBe('3.0 PB');
  });
});

describe('formatDuration', () => {
  it('returns the placeholder for missing or invalid values', () => {
    expect(formatDuration(NaN)).toBe('—');
    expect(formatDuration(Infinity)).toBe('—');
    expect(formatDuration(-1)).toBe('—');
  });

  it('formats milliseconds below one second', () => {
    expect(formatDuration(0)).toBe('0 ms');
    expect(formatDuration(820)).toBe('820 ms');
    expect(formatDuration(999.4)).toBe('999 ms');
  });

  it('formats seconds below one minute', () => {
    expect(formatDuration(1000)).toBe('1.0 s');
    expect(formatDuration(3400)).toBe('3.4 s');
    expect(formatDuration(59_900)).toBe('59.9 s');
  });

  it('formats minutes and seconds above one minute', () => {
    expect(formatDuration(60_000)).toBe('1 min 0 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
    expect(formatDuration(3_661_000)).toBe('61 min 1 s');
  });
});
