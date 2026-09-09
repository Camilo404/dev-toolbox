import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_STATE_VERSION } from '../shared/storage';

// Smoke test for the store-screenshot seed: scripts/screenshots.mjs runs
// Playwright with top-level side effects, so it cannot be imported — assert on
// its source text instead. Locks R4 §1 #6 (seed drifted at `version: 2` with
// no color arrays while sanitize backfilled them silently).
const source = readFileSync(new URL('./screenshots.mjs', import.meta.url), 'utf8');

describe('screenshots seed state', () => {
  it('seeds devToolboxState at CURRENT_STATE_VERSION', () => {
    expect(CURRENT_STATE_VERSION).toBe(3);
    expect(source).toContain('devToolboxState:');
    expect(source).toMatch(/devToolboxState:\s*\{\s*version:\s*3\b/);
    expect(source).not.toMatch(/devToolboxState:\s*\{\s*version:\s*2\b/);
  });

  it('seeds empty colorHistory and colorPalette arrays', () => {
    expect(source).toContain('colorHistory: []');
    expect(source).toContain('colorPalette: []');
  });
});
