import { describe, expect, it } from 'vitest';
import { detectTool } from './smartInput';

describe('smart input detection', () => {
  it.each([
    ['{"name":"toolbox"}', 'json'],
    ['eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.signature', 'jwt'],
    ['https://example.com/path?q=1', 'url'],
    ['1700000000', 'time-uuid'],
    ['SG9sYSBtdW5kbw==', 'encoders'],
    ['plain text with spaces', 'diff'],
  ])('routes %s to %s', (value, expected) => expect(detectTool(value)).toBe(expected));
});
