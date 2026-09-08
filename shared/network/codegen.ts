import type { NetworkHeader, NetworkRequest } from '../types';

export type CodeLanguage = 'curl' | 'fetch' | 'axios' | 'python';

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-api-key']);

export function generateRequestCode(request: NetworkRequest, language: CodeLanguage, includeSensitive = false): string {
  const headers = request.requestHeaders.filter((header) => includeSensitive || !SENSITIVE_HEADERS.has(header.name.toLowerCase()));
  if (language === 'fetch') return fetchCode(request, headers);
  if (language === 'axios') return axiosCode(request, headers);
  if (language === 'python') return pythonCode(request, headers);
  return curlCode(request, headers);
}

function curlCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const lines = [`curl ${shellQuote(request.url)}`, `  -X ${request.method}`];
  headers.forEach((header) => lines.push(`  -H ${shellQuote(`${header.name}: ${header.value}`)}`));
  if (request.requestBody) lines.push(`  --data-raw ${shellQuote(request.requestBody)}`);
  return lines.map((line, index) => index < lines.length - 1 ? `${line} \\` : line).join('\n');
}

function fetchCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const options: string[] = [`method: ${JSON.stringify(request.method)}`];
  if (headers.length) options.push(`headers: ${JSON.stringify(Object.fromEntries(headers.map((header) => [header.name, header.value])), null, 2).replace(/\n/g, '\n  ')}`);
  if (request.requestBody) options.push(`body: ${JSON.stringify(request.requestBody)}`);
  return `const response = await fetch(${JSON.stringify(request.url)}, {\n  ${options.join(',\n  ')}\n});\n\nif (!response.ok) {\n  throw new Error(\`Request failed: \${response.status} \${response.statusText}\`);\n}\n\nconst contentType = response.headers.get('content-type') ?? '';\nconst data = response.status === 204\n  ? undefined\n  : contentType.includes('application/json')\n    ? await response.json()\n    : await response.text();\n// For binary responses use: await response.arrayBuffer() (or .blob()) instead of .text().`;
}

function axiosCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const fields = [`method: ${JSON.stringify(request.method.toLowerCase())}`, `url: ${JSON.stringify(request.url)}`];
  if (headers.length) fields.push(`headers: ${JSON.stringify(Object.fromEntries(headers.map((header) => [header.name, header.value])), null, 2).replace(/\n/g, '\n  ')}`);
  if (request.requestBody) fields.push(`data: ${bodyExpression(request.requestBody)}`);
  return `import axios from 'axios';\n\nconst response = await axios({\n  ${fields.join(',\n  ')}\n});`;
}

function pythonCode(request: NetworkRequest, headers: NetworkHeader[]): string {
  const fields = [`${pythonString(request.method)}`, `${pythonString(request.url)}`];
  if (headers.length) fields.push(`headers=${pythonValue(Object.fromEntries(headers.map((header) => [header.name, header.value])))}`);
  if (request.requestBody) fields.push(`data=${pythonString(request.requestBody)}`);
  return `import requests\n\nresponse = requests.request(\n    ${fields.join(',\n    ')}\n)\nresponse.raise_for_status()`;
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
