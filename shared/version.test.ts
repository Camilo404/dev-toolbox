import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_VERSION } from './version';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('APP_VERSION', () => {
  it('matches package.json version (single source of truth)', () => {
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('is a non-empty semver-like string', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
