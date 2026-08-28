import { describe, expect, it } from 'vitest';
import type { NetworkRequest } from '../types';
import { captureBounds, filterRequests, sortRequests, waterfallPosition } from './filters';

const request = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
  id: '1', url: 'https://api.example.com/users', method: 'GET', type: 'fetch', startedAt: 1000,
  completedAt: 1250, duration: 250, status: 200, state: 'complete', fromCache: false,
  requestHeaders: [], responseHeaders: [], encodedDataLength: 2048, ...overrides,
});

describe('network filters', () => {
  it('supports structured and negated filters', () => {
    const values = [request(), request({ id: '2', url: 'https://cdn.example.com/app.js', method: 'POST', type: 'script', status: 503 })];
    expect(filterRequests(values, 'all', 'domain:api method:get status:2xx')).toEqual([values[0]]);
    expect(filterRequests(values, 'all', 'is:error -type:image')).toEqual([values[1]]);
  });

  it('filters by duration and transferred size', () => {
    expect(filterRequests([request()], 'all', 'larger:1kb slower:200ms')).toHaveLength(1);
    expect(filterRequests([request()], 'all', 'larger:3kb')).toHaveLength(0);
  });

  it('sorts without mutating the source', () => {
    const values = [request(), request({ id: '2', duration: 900 })];
    expect(sortRequests(values, 'duration').map((item) => item.id)).toEqual(['2', '1']);
    expect(values.map((item) => item.id)).toEqual(['1', '2']);
  });

  it('calculates bounded waterfall positions', () => {
    const values = [request(), request({ id: '2', startedAt: 1500, completedAt: 2000, duration: 500 })];
    const bounds = captureBounds(values);
    expect(bounds).toEqual({ start: 1000, end: 2000, duration: 1000 });
    expect(waterfallPosition(values[1]!, bounds)).toEqual({ left: 50, width: 50 });
  });
});
