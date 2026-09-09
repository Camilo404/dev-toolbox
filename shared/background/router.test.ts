import { describe, expect, it, vi } from 'vitest';
import {
  charsetFromContentType,
  classifyAiBotBlock,
  createMessageRouter,
  decodeBytes,
  inspectSitemapIndex,
  isCapturableUrl,
  parseRobots,
  probeInspect,
  probeSeo,
  routeMessage,
  seoFetch,
} from './helpers';
import type { FetchImpl, RouterDeps } from './helpers';

const RUNTIME_ID = 'test-extension-id';

function textResponse(text: string, headers: Record<string, string> = {}, status = 200) {
  return new Response(text, { status, headers });
}

function mockFetchImpl(routes: Record<string, Response>): FetchImpl {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    const response = routes[url];
    if (!response) return new Response('not found', { status: 404 });
    return response.clone();
  }) as unknown as FetchImpl;
}

function testDeps(overrides?: Partial<RouterDeps>): RouterDeps & { network: Record<string, ReturnType<typeof vi.fn>> } {
  const network = {
    capabilities: vi.fn(async () => ({ responseBodies: true })),
    start: vi.fn(async () => ({ ok: true as const, captureBodies: false })),
    stop: vi.fn(async () => ({ ok: true as const })),
    clear: vi.fn(async () => ({ ok: true as const })),
    snapshot: vi.fn(async () => ({ recording: false, requests: [] })),
    getBody: vi.fn(async () => ({ body: { state: 'unavailable' as const } })),
  };
  return {
    runtimeId: RUNTIME_ID,
    probes: { seo: vi.fn(async () => ({})), inspect: vi.fn(async () => ({})) },
    network,
    ...overrides,
  } as RouterDeps & { network: Record<string, ReturnType<typeof vi.fn>> };
}

const sender = { id: RUNTIME_ID };

describe('routeMessage', () => {
  it('dispatches seo:probe happy path with a mocked fetch', async () => {
    const page = '<html><head><title>t</title></head><body><p>hello world</p></body></html>';
    const fetchImpl = mockFetchImpl({
      'https://example.com/page': textResponse(page, { 'content-type': 'text/html; charset=utf-8' }),
      'https://example.com/robots.txt': textResponse('User-agent: *\nDisallow: /private\nSitemap: https://example.com/sitemap.xml\n'),
      'https://example.com/llms.txt': new Response('not found', { status: 404 }),
      'https://example.com/sitemap.xml': textResponse(
        '<urlset><url><loc>https://example.com/page</loc></url><url><loc>https://example.com/other</loc></url></urlset>',
        { 'content-type': 'application/xml' },
      ),
    });
    const deps = testDeps({ probes: { seo: (url) => probeSeo(url, fetchImpl), inspect: (url) => probeInspect(url, fetchImpl, async () => []) } });
    const result = await routeMessage({ type: 'seo:probe', url: 'https://example.com/page' }, sender, deps) as {
      fetched: boolean; context: string; rawWordCount: number;
      http: { status: number; chainLength: number };
      robotsTxt: { found: boolean };
      sitemap: { found: boolean; valid: boolean; includesThisUrl: boolean; urlCount: number };
    };
    expect(fetchImpl).toHaveBeenCalled();
    expect(result.fetched).toBe(true);
    expect(result.context).toBe('anonymous');
    expect(result.http.status).toBe(200);
    expect(result.http.chainLength).toBe(0);
    expect(result.rawWordCount).toBeGreaterThan(0);
    expect(result.robotsTxt.found).toBe(true);
    expect(result.sitemap.found).toBe(true);
    expect(result.sitemap.valid).toBe(true);
    expect(result.sitemap.includesThisUrl).toBe(true);
    expect(result.sitemap.urlCount).toBe(2);
  });

  it('dispatches inspect:probe happy path with a mocked fetch', async () => {
    const fetchImpl = mockFetchImpl({
      'https://example.com/': textResponse('', { 'content-security-policy': "default-src 'self'", server: 'nginx' }),
    });
    const deps = testDeps({ probes: { seo: (url) => probeSeo(url, fetchImpl), inspect: (url) => probeInspect(url, fetchImpl, async () => [{ name: 'sid', domain: 'example.com', secure: true, httpOnly: true, sameSite: 'Lax', session: false }]) } });
    const result = await routeMessage({ type: 'inspect:probe', url: 'https://example.com/' }, sender, deps) as {
      fetched: boolean; status: number; cookiesAvailable: boolean; headers: { csp: string; server: string };
    };
    expect(result.fetched).toBe(true);
    expect(result.status).toBe(200);
    expect(result.headers.csp).toBe("default-src 'self'");
    expect(result.headers.server).toBe('nginx');
    expect(result.cookiesAvailable).toBe(true);
  });

  it.each([
    'file:///etc/passwd',
    'chrome://settings',
    'chrome-extension://abcdef/page.html',
    'data:text/html,<p>hi</p>',
    'about:blank',
  ])('rejects non-http(s) probe URL %s WITHOUT calling fetch', async (url) => {
    const fetchImpl = mockFetchImpl({});
    const deps = testDeps({ probes: { seo: (url) => probeSeo(url, fetchImpl), inspect: (url) => probeInspect(url, fetchImpl, async () => []) } });
    for (const type of ['seo:probe', 'inspect:probe'] as const) {
      const result = await routeMessage({ type, url }, sender, deps);
      expect(result).toEqual({ ok: false, error: { code: 'unsupported-url' } });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns a coded error for unknown message types', async () => {
    const deps = testDeps();
    expect(await routeMessage({ type: 'nope:whatever' }, sender, deps)).toEqual({ ok: false, error: { code: 'unknown-message' } });
    expect(await routeMessage({ type: 'network:bogus', tabId: 7 }, sender, deps)).toEqual({ ok: false, error: { code: 'unknown-message' } });
    expect(await routeMessage(null, sender, deps)).toEqual({ ok: false, error: { code: 'unknown-message' } });
  });

  it('rejects sender mismatch without dispatching', async () => {
    const deps = testDeps();
    const result = await routeMessage({ type: 'seo:probe', url: 'https://example.com/' }, { id: 'some-other-extension' }, deps);
    expect(result).toEqual({ ok: false, error: { code: 'sender-mismatch' } });
    expect(deps.probes.seo).not.toHaveBeenCalled();
  });

  it('ignores network:* messages without a tabId', async () => {
    const deps = testDeps();
    expect(await routeMessage({ type: 'network:stop' }, sender, deps)).toBeUndefined();
    expect(await routeMessage({ type: 'network:snapshot' }, sender, deps)).toBeUndefined();
    expect(deps.network.stop).not.toHaveBeenCalled();
    expect(deps.network.snapshot).not.toHaveBeenCalled();
  });

  it('routes network:* messages with a tabId to the engine', async () => {
    const deps = testDeps();
    await routeMessage({ type: 'network:start', tabId: 3, captureBodies: true }, sender, deps);
    expect(deps.network.start).toHaveBeenCalledWith(3, true);
    await routeMessage({ type: 'network:get-body', tabId: 3, requestId: 'r1' }, sender, deps);
    expect(deps.network.getBody).toHaveBeenCalledWith(3, 'r1');
    await routeMessage({ type: 'network:capabilities' }, sender, deps);
    expect(deps.network.capabilities).toHaveBeenCalled();
  });

  it('createMessageRouter binds deps', async () => {
    const deps = testDeps();
    const route = createMessageRouter(deps);
    expect(await route({ type: 'wat' }, sender)).toEqual({ ok: false, error: { code: 'unknown-message' } });
  });
});

describe('parseRobots', () => {
  it('blocks an AI bot via the `*` group with full scope', () => {
    const parsed = parseRobots('User-agent: *\nDisallow: /\n', '/some/page');
    expect(parsed.blockedAiBots).toContainEqual({ bot: 'gptbot', scope: 'full' });
    expect(parsed.blockedAiBots).toContainEqual({ bot: 'ccbot', scope: 'full' });
  });

  it('reports partial scope for a narrower `*` rule that still binds', () => {
    const parsed = parseRobots('User-agent: *\nDisallow: /private\n', '/private/page');
    expect(parsed.blockedAiBots).toContainEqual({ bot: 'gptbot', scope: 'partial' });
    const elsewhere = parseRobots('User-agent: *\nDisallow: /private\n', '/public/page');
    expect(elsewhere.blockedAiBots).toEqual([]);
  });

  it('honors Allow overrides over the `*` disallow', () => {
    const parsed = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/public/\n', '/private/public/page');
    expect(parsed.blockedAiBots).toEqual([]);
  });

  it('keeps evaluating the `*` fallback when the bot has its own permissive group', () => {
    const parsed = parseRobots('User-agent: GPTBot\nDisallow:\n\nUser-agent: *\nDisallow: /\n', '/page');
    expect(parsed.blockedAiBots).toContainEqual({ bot: 'gptbot', scope: 'full' });
  });

  it('lets a bot-specific Allow beat the `*` disallow', () => {
    const parsed = parseRobots('User-agent: GPTBot\nAllow: /\n\nUser-agent: *\nDisallow: /\n', '/page');
    expect(parsed.blockedAiBots.find((entry) => entry.bot === 'gptbot')).toBeUndefined();
  });

  it('detects googlebot blocks for the target URL', () => {
    expect(parseRobots('User-agent: googlebot\nDisallow: /blocked\n', '/blocked/x').blocksThisUrl).toBe(true);
    expect(parseRobots('User-agent: googlebot\nDisallow: /blocked\n', '/open/x').blocksThisUrl).toBe(false);
  });
});

describe('classifyAiBotBlock', () => {
  it('classifies full, partial and allow-override outcomes', () => {
    expect(classifyAiBotBlock(['/'], [], '/x')).toBe('full');
    expect(classifyAiBotBlock(['/*'], [], '/x')).toBe('full');
    expect(classifyAiBotBlock(['/private'], [], '/private/x')).toBe('partial');
    expect(classifyAiBotBlock(['/private'], ['/private/public'], '/private/public/x')).toBeNull();
    expect(classifyAiBotBlock([], [], '/x')).toBeNull();
  });
});

describe('inspectSitemapIndex', () => {
  const index = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <sitemap><loc>https://example.com/s1.xml</loc></sitemap>',
    '  <sitemap><loc>https://example.com/s2.xml</loc></sitemap>',
    '</sitemapindex>',
  ].join('\n');

  it('counts only <url><loc> entries across children, not the index locs', async () => {
    const fetchChild = vi.fn(async (url: string) => {
      if (url === 'https://example.com/s1.xml') {
        return { ok: true, text: '<urlset><url><loc>https://example.com/target</loc></url><url><loc>https://example.com/a</loc></url></urlset>' };
      }
      return { ok: true, text: '<urlset><url><loc>https://example.com/b</loc></url></urlset>' };
    });
    const report = await inspectSitemapIndex(index, 'https://example.com/target', fetchChild);
    expect(fetchChild).toHaveBeenCalledTimes(2);
    expect(report.found).toBe(true);
    expect(report.valid).toBe(true);
    expect(report.urlCount).toBe(3);
    expect(report.includesThisUrl).toBe(true);
  });

  it('returns gzip-unsupported when a .xml.gz child cannot be decompressed', async () => {
    const gzIndex = index
      .replace('https://example.com/s1.xml', 'https://example.com/missing.xml')
      .replace('https://example.com/s2.xml', 'https://example.com/s2.xml.gz');
    const fetchChild = vi.fn(async (url: string) => {
      if (url.endsWith('.gz')) return { ok: true, text: '', bytes: new Uint8Array([31, 139, 8, 0]) };
      return { ok: false };
    });
    const report = await inspectSitemapIndex(gzIndex, 'https://example.com/target', fetchChild, { gunzip: null });
    expect(report.valid).toBe('gzip-unsupported');
    expect(report.urlCount).toBe(0);
  });

  it('decompresses .xml.gz children with an injected gunzip', async () => {
    const gzIndex = index.replace('https://example.com/s1.xml', 'https://example.com/s1.xml.gz');
    const fetchChild = vi.fn(async (url: string) => {
      if (url.endsWith('.gz')) return { ok: true, text: '', bytes: new Uint8Array([1, 2, 3]) };
      return { ok: true, text: '<urlset><url><loc>https://example.com/target</loc></url></urlset>' };
    });
    const report = await inspectSitemapIndex(
      gzIndex,
      'https://example.com/target',
      fetchChild,
      { gunzip: async () => '<urlset><url><loc>https://example.com/target</loc></url></urlset>' },
    );
    expect(report.valid).toBe(true);
    expect(report.urlCount).toBe(2);
    expect(report.includesThisUrl).toBe(true);
  });
});

describe('charsetFromContentType', () => {
  it('parses charset values', () => {
    expect(charsetFromContentType('text/html; charset=ISO-8859-1')).toBe('iso-8859-1');
    expect(charsetFromContentType('text/html; charset="utf-8"')).toBe('utf-8');
    expect(charsetFromContentType('application/json')).toBeUndefined();
    expect(charsetFromContentType(undefined)).toBeUndefined();
    expect(charsetFromContentType(null)).toBeUndefined();
  });

  it('decodes latin-1 bytes without mojibake', () => {
    expect(decodeBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), 'text/html; charset=iso-8859-1')).toBe('café');
  });
});

describe('isCapturableUrl', () => {
  it.each([
    ['http://example.com/', true],
    ['https://example.com/x', true],
    ['HTTPS://EXAMPLE.COM/', true],
    ['ws://example.com/socket', true],
    ['wss://example.com/socket', true],
    ['data:text/html,hi', false],
    ['chrome://settings', false],
    ['chrome-extension://abc/page.html', false],
    ['file:///etc/passwd', false],
    ['blob:https://example.com/uuid', false],
    ['about:blank', false],
  ])('isCapturableUrl(%s) === %s', (url, expected) => {
    expect(isCapturableUrl(url)).toBe(expected);
  });
});

describe('seoFetch', () => {
  it('follows a manual redirect loop and exposes chainLength', async () => {
    const fetchImpl = mockFetchImpl({
      'https://example.com/a': new Response(null, { status: 301, headers: { location: '/b' } }),
      'https://example.com/b': textResponse('<html><body><p>final destination</p></body></html>', { 'content-type': 'text/html' }),
    });
    const result = await seoFetch('https://example.com/a', 'text', fetchImpl);
    expect(result.ok).toBe(true);
    expect(result.chainLength).toBe(1);
    expect(result.redirected).toBe(true);
    expect(result.url).toBe('https://example.com/b');
    expect(result.text).toContain('final destination');
  });
});
