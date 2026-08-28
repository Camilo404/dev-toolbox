import type { NetworkRequest, NetworkResponseBody } from '../types';

export function buildHar(requests: NetworkRequest[], title: string, responseBodies?: Map<string, NetworkResponseBody>) {
  return {
    log: {
      version: '1.2',
      creator: { name: 'Dev Toolbox', version: '0.1.0' },
      pages: [{
        startedDateTime: new Date(requests[0]?.startedAt ?? Date.now()).toISOString(),
        id: 'page_1',
        title,
        pageTimings: {},
      }],
      entries: requests.map((request) => buildEntry(request, responseBodies?.get(request.id))),
    },
  };
}

function buildEntry(request: NetworkRequest, body?: NetworkResponseBody) {
  const contentType = body?.mimeType ?? headerValue(request.responseHeaders, 'content-type') ?? '';
  const content = {
    size: request.resourceSize ?? request.encodedDataLength ?? 0,
    mimeType: contentType,
    ...(body?.state === 'available' && body.text !== undefined
      ? { text: body.text, ...(body.base64Encoded ? { encoding: 'base64' } : {}) }
      : {}),
  };
  return {
    startedDateTime: new Date(request.startedAt).toISOString(),
    time: request.duration ?? 0,
    request: {
      method: request.method,
      url: request.url,
      httpVersion: request.protocol ?? 'HTTP/1.1',
      headers: request.requestHeaders,
      queryString: queryString(request.url),
      cookies: [],
      headersSize: -1,
      bodySize: request.requestBody?.length ?? 0,
      ...(request.requestBody ? { postData: { mimeType: headerValue(request.requestHeaders, 'content-type') ?? 'text/plain', text: request.requestBody } } : {}),
    },
    response: {
      status: request.status ?? 0,
      statusText: request.statusText ?? request.error ?? '',
      httpVersion: request.protocol ?? 'HTTP/1.1',
      headers: request.responseHeaders,
      cookies: [],
      content,
      redirectURL: headerValue(request.responseHeaders, 'location') ?? '',
      headersSize: -1,
      bodySize: request.resourceSize ?? request.encodedDataLength ?? -1,
    },
    cache: {},
    timings: { send: 0, wait: request.duration ?? 0, receive: 0 },
    pageref: 'page_1',
    serverIPAddress: request.ip,
  };
}

function queryString(value: string) {
  try { return [...new URL(value).searchParams].map(([name, entry]) => ({ name, value: entry })); }
  catch { return []; }
}

function headerValue(headers: { name: string; value: string }[], name: string) {
  return headers.find((header) => header.name.toLowerCase() === name)?.value;
}
