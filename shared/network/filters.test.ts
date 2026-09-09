import { describe, expect, it } from 'vitest';
import type { NetworkRequest } from '../types';
import { captureBounds, countByCategory, filterRequests, mergeStatusToken, sortRequests, statusClass, waterfallPosition, waterfallSegments } from './filters';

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

  it('resolves type aliases like xhr, script, and images', () => {
    const xhr = request({ type: 'xmlhttprequest' });
    expect(filterRequests([xhr], 'all', 'type:xhr')).toHaveLength(1);
    expect(filterRequests([xhr], 'all', 'type:xh')).toHaveLength(1);
    const js = request({ id: '2', type: 'script' });
    expect(filterRequests([js], 'all', 'type:javascript')).toHaveLength(1);
    expect(filterRequests([js], 'all', 'type:script')).toHaveLength(1);
    const img = request({ id: '3', type: 'image' });
    expect(filterRequests([img], 'all', 'type:img')).toHaveLength(1);
    const ws = request({ id: '4', type: 'websocket' });
    expect(filterRequests([ws], 'all', 'type:ws')).toHaveLength(1);
    expect(filterRequests([ws], 'all', 'type:socket')).toHaveLength(1);
    const doc = request({ id: '5', type: 'main_frame' });
    expect(filterRequests([doc], 'all', 'type:doc')).toHaveLength(1);
  });

  it('parses k/m/g size suffixes', () => {
    const big = request({ encodedDataLength: 2 * 1024 * 1024 * 1024 });
    expect(filterRequests([big], 'all', 'larger:1g')).toHaveLength(1);
    expect(filterRequests([request()], 'all', 'larger:1k')).toHaveLength(1);
    expect(filterRequests([request()], 'all', 'larger:1g')).toHaveLength(0);
  });

  it('supports ms/s/m durations and rejects unknown units', () => {
    expect(filterRequests([request({ duration: 3 * 60 * 1000 })], 'all', 'slower:2m')).toHaveLength(1);
    expect(filterRequests([request()], 'all', 'slower:2m')).toHaveLength(0);
    expect(filterRequests([request()], 'all', 'slower:5h')).toHaveLength(0);
    expect(filterRequests([request({ duration: 100 })], 'all', 'faster:200ms')).toHaveLength(1);
  });

  it('excludes placeholder bodies from has:body', () => {
    const placeholder = request({ requestBody: '[cuerpo binario: 10 bytes]' });
    expect(filterRequests([placeholder], 'all', 'has:body')).toHaveLength(0);
    expect(filterRequests([request({ requestBody: '{"a":1}' })], 'all', 'has:body')).toHaveLength(1);
  });

  it('classifies statuses', () => {
    expect(statusClass(200, 'complete')).toBe('2xx');
    expect(statusClass(301, 'complete')).toBe('3xx');
    expect(statusClass(404, 'complete')).toBe('4xx');
    expect(statusClass(500, 'complete')).toBe('5xx');
    expect(statusClass(undefined, 'pending')).toBe('pending');
    expect(statusClass(undefined, 'complete')).toBe('other');
    expect(statusClass(200, 'error')).toBe('error');
  });

  it('counts categories in a single pass', () => {
    const values = [request(), request({ id: '2', type: 'script' })];
    expect(countByCategory(values)).toMatchObject({ all: 2, fetch: 1, js: 1 });
  });

  it('rewrites the status token without duplicating', () => {
    expect(mergeStatusToken('domain:api status:2xx', '4xx')).toBe('domain:api status:4xx');
    expect(mergeStatusToken('status:2xx status:3xx', 'all')).toBe('');
    expect(mergeStatusToken('is:error foo', '2xx')).toBe('foo status:2xx');
  });

  it('clamps waterfall segments to bounds', () => {
    const timed = request({ timings: { blocked: 10, dns: 20, send: 30, wait: 120, receive: 5 } });
    const bounds = captureBounds([timed, request({ id: '2', startedAt: 1000, completedAt: 3000, duration: 2000 })]);
    const segments = waterfallSegments(timed, bounds)!;
    expect(segments.length).toBeGreaterThan(0);
    for (const segment of segments) {
      expect(segment.left).toBeGreaterThanOrEqual(0);
      expect(segment.left).toBeLessThanOrEqual(100);
      expect(segment.width).toBeGreaterThan(0);
    }
    expect(waterfallSegments(request(), bounds)).toBeUndefined();
  });
});
