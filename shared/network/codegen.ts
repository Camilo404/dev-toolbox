import type { NetworkHeader, NetworkRequest } from '../types';
import { isPlaceholderBody, parsePlaceholderBytes } from './requestBody';
import { SENSITIVE_HEADERS } from './export';

export type CodeLanguage = 'curl' | 'powershell' | 'fetch' | 'axios' | 'python';

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function mergeHeaderMap(headers: NetworkHeader[]): Record<string, string> {
  const merged = new Map<string, { name: string; values: string[] }>();
  for (const header of headers) {
    const key = header.name.toLowerCase();
    const clean = sanitizeHeaderValue(header.value);
    const existing = merged.get(key);
    if (existing) existing.values.push(clean);
    else merged.set(key, { name: header.name, values: [clean] });
  }
  const out: Record<string, string> = {};
  for (const { name, values } of merged.values()) {
    const separator = name.toLowerCase() === 'cookie' || name.toLowerCase() === 'set-cookie' ? '; ' : ', ';
    out[name] = values.join(separator);
  }
  return out;
}

function placeholderByteCount(request: NetworkRequest): number | undefined {
  if (request.requestBodyPlaceholderBytes !== undefined) return request.requestBodyPlaceholderBytes;
  if (request.requestBody) return parsePlaceholderBytes(request.requestBody);
  return undefined;
}

function hasEmittableBody(request: NetworkRequest): boolean {
  if (!request.requestBody) return false;
  if (request.hasBinaryRequestBody) return false;
  if (isPlaceholderBody(request.requestBody)) return false;
  return true;
}

function binaryOmissionComment(request: NetworkRequest): string | undefined {
  if (!request.hasBinaryRequestBody && !(request.requestBody && isPlaceholderBody(request.requestBody))) return undefined;
  const bytes = placeholderByteCount(request);
  return bytes !== undefined ? `binary body omitted (${bytes} bytes)` : 'binary body omitted';
}

export function generateRequestCode(request: NetworkRequest, language: CodeLanguage, includeSensitive = false): string {
  const filtered = request.requestHeaders.filter((header) => includeSensitive || !SENSITIVE_HEADERS.has(header.name.toLowerCase()));
  const headers = filtered.map((header) => ({ name: header.name, value: sanitizeHeaderValue(header.value) }));
  if (language === 'fetch') return fetchCode(request, headers);
  if (language === 'axios') return axiosCode(request, headers);
  if (language === 'python') return pythonCode(request, headers);
  if (language === 'powershell') return powerShellCode(request, headers);
  return curlCode(request, headers);
}

function curlCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const lines = [`curl ${shellQuote(request.url)}`];
  const method: string = request.method;
  const body = hasEmittableBody(request);
  const omission = binaryOmissionComment(request);
  if (method !== 'GET') lines.push(`  -X ${method}`);
  else if (body) lines.push('  -X GET');
  headers.forEach((header) => lines.push(`  -H ${shellQuote(`${header.name}: ${sanitizeHeaderValue(header.value)}`)}`));
  if (body && request.requestBody) lines.push(`  --data-raw ${shellQuote(request.requestBody)}`);
  else if (omission) lines.push(`  # ${omission}`);
  return lines.map((line, index) => index < lines.length - 1 ? `${line} \\` : line).join('\n');
}

function fetchCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const options: string[] = [`method: ${JSON.stringify(request.method)}`];
  const merged = mergeHeaderMap(headers);
  if (Object.keys(merged).length) options.push(`headers: ${JSON.stringify(merged, null, 2).replace(/\n/g, '\n  ')}`);
  if (hasEmittableBody(request) && request.requestBody) options.push(`body: ${JSON.stringify(request.requestBody)}`);
  const omission = binaryOmissionComment(request);
  const omissionComment = omission ? `\n// ${omission}` : '';
  return `const response = await fetch(${JSON.stringify(request.url)}, {\n  ${options.join(',\n  ')}\n});${omissionComment}\n\nif (!response.ok) {\n  throw new Error(\`Request failed: \${response.status} \${response.statusText}\`);\n}\n\nconst contentType = response.headers.get('content-type') ?? '';\nconst data = response.status === 204\n  ? undefined\n  : contentType.includes('application/json')\n    ? await response.json()\n    : await response.text();\n// For binary responses use: await response.arrayBuffer() (or .blob()) instead of .text().`;
}

function axiosCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const fields = [`method: ${JSON.stringify(request.method.toLowerCase())}`, `url: ${JSON.stringify(request.url)}`];
  const merged = mergeHeaderMap(headers);
  if (Object.keys(merged).length) fields.push(`headers: ${JSON.stringify(merged, null, 2).replace(/\n/g, '\n  ')}`);
  if (hasEmittableBody(request) && request.requestBody) fields.push(`data: ${bodyExpression(request.requestBody)}`);
  else {
    const omission = binaryOmissionComment(request);
    if (omission) fields.push(`// ${omission}`);
  }
  return `import axios from 'axios';\n\nconst response = await axios({\n  ${fields.join(',\n  ')}\n});`;
}

function pythonCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const fields = [`${pythonString(request.method)}`, `${pythonString(request.url)}`];
  const merged = mergeHeaderMap(headers);
  // Double-quoted JSON strings are intentional: they are valid Python literals
  // for the common header/body shapes emitted here.
  if (Object.keys(merged).length) fields.push(`headers=${pythonValue(merged)}`);
  if (hasEmittableBody(request) && request.requestBody) fields.push(`data=${pythonString(request.requestBody)}`);
  else {
    const omission = binaryOmissionComment(request);
    if (omission) fields.push(`# ${omission}`);
  }
  return `import requests\n\nresponse = requests.request(\n    ${fields.join(',\n    ')}\n)\nresponse.raise_for_status()`;
}

export function psQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function powerShellCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const lines: string[] = [];
  const omission = binaryOmissionComment(request);
  const merged = mergeHeaderMap(headers);
  const headerEntries = Object.entries(merged).map(([name, value]) => `  ${psQuote(name)} = ${psQuote(value)}`);
  const contentType = merged['Content-Type'] ?? merged['content-type'];
  const useRestMethod = !request.hasBinaryRequestBody;
  const cmdlet = useRestMethod ? 'Invoke-RestMethod' : 'Invoke-WebRequest';
  lines.push(`${cmdlet} -Uri ${psQuote(request.url)} -Method ${psQuote(request.method)}`);
  if (headerEntries.length) {
    lines.push(`  -Headers @{`);
    lines.push(headerEntries.join('\n'));
    lines.push('  }');
  }
  if (hasEmittableBody(request) && request.requestBody) {
    lines.push(`  -Body ${psQuote(request.requestBody)}`);
    if (contentType) lines.push(`  -ContentType ${psQuote(contentType)}`);
  } else if (omission) {
    lines.push(`  # ${omission}`);
  }
  return lines.join('\n');
}

function bodyExpression(value: string): string {
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return JSON.stringify(value); }
}

function shellQuote(value: string) { return `'${value.replaceAll("'", "'\\''")}'`; }
function pythonString(value: string) { return JSON.stringify(value); }
function pythonValue(value: unknown): string {
  if (value === null) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return pythonString(value);
  if (Array.isArray(value)) return `[${value.map(pythonValue).join(', ')}]`;
  if (typeof value === 'object') return `{${Object.entries(value).map(([key, entry]) => `${pythonString(key)}: ${pythonValue(entry)}`).join(', ')}}`;
  return 'None';
}
