export function formatJson(input: string, spaces = 2): string {
  return JSON.stringify(JSON.parse(input), null, spaces);
}

export function minifyJson(input: string): string {
  return JSON.stringify(JSON.parse(input));
}

export function sortJson(input: string, spaces = 2): string {
  const sortValue = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortValue);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, entry]) => [key, sortValue(entry)]));
    }
    return value;
  };
  return JSON.stringify(sortValue(JSON.parse(input)), null, spaces);
}

const typeName = (key: string) => {
  const name = key.replace(/[^a-zA-Z0-9_$]+(.)?/g, (_, char: string) => char?.toUpperCase() ?? '');
  return /^[a-zA-Z_$]/.test(name) ? name[0]!.toUpperCase() + name.slice(1) : `Type${name}`;
};

// Palabras reservadas de TypeScript/JavaScript: como miembros de interfaz
// deben ir entrecomilladas para no romper el código generado.
const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
  'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
  'interface', 'let', 'new', 'null', 'return', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'type', 'typeof', 'var', 'void', 'while', 'with',
  'yield', 'await', 'async', 'as', 'from', 'of', 'satisfies', 'declare',
  'abstract', 'readonly', 'namespace', 'module', 'package', 'private',
  'protected', 'public', 'static', 'never', 'unknown', 'any', 'object',
  'symbol', 'bigint', 'undefined', 'infer', 'keyof', 'override', 'asserts', 'is',
]);

const safeMemberKey = (key: string): string =>
  RESERVED.has(key) || !/^[A-Za-z_$][\w$]*$/.test(key) ? JSON.stringify(key) : key;

export function jsonToTypescript(input: string, rootName = 'Root'): string {
  const value: unknown = JSON.parse(input);
  const interfaces: string[] = [];
  const usedNames = new Set<string>();
  const allocateName = (base: string): string => {
    let candidate = base;
    let counter = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}${counter}`;
      counter += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  const infer = (item: unknown, name: string): string => {
    if (item === null) return 'null';
    if (Array.isArray(item)) {
      if (!item.length) return 'unknown[]';
      const types = [...new Set(item.map((entry) => infer(entry, `${name}Item`)))];
      return `(${types.join(' | ')})[]`;
    }
    if (typeof item === 'object') {
      const interfaceName = allocateName(name);
      const fields = Object.entries(item as Record<string, unknown>).map(([key, entry]) => {
        return `  ${safeMemberKey(key)}: ${infer(entry, typeName(key))};`;
      });
      interfaces.push(`export interface ${interfaceName} {\n${fields.join('\n')}\n}`);
      return interfaceName;
    }
    return typeof item;
  };

  const rootType = infer(value, typeName(rootName));
  if (interfaces.length) return interfaces.reverse().join('\n\n');
  return `export type ${typeName(rootName)} = ${rootType};`;
}

function cleanBase64Input(value: string): string {
  const clean = value.trim().replace(/\s+/g, '');
  if (clean.length % 4 === 1) throw new Error('El contenido no es Base64 válido.');
  return clean;
}

function padBase64(clean: string): string {
  return clean.padEnd(Math.ceil(clean.length / 4) * 4, '=');
}

export function encodeBase64Url(input: string): string {
  return encodeBase64(input).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeBase64Url(value: string): string {
  const normalized = cleanBase64Input(value).replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(padBase64(normalized)), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decodeJwt(token: string): DecodedJwt {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) throw new Error('Un JWT debe contener header, payload y firma.');
  const [header, payload, signature] = parts as [string, string, string];
  try {
    const decodedHeader: unknown = JSON.parse(decodeBase64Url(header));
    const decodedPayload: unknown = JSON.parse(decodeBase64Url(payload));
    if (!isJsonObject(decodedHeader) || !isJsonObject(decodedPayload)) {
      throw new Error('El token no contiene JSON Base64URL válido.');
    }
    return { header: decodedHeader, payload: decodedPayload, signature };
  } catch {
    throw new Error('El token no contiene JSON Base64URL válido.');
  }
}

export function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

export function decodeBase64(value: string): string {
  const bytes = Uint8Array.from(atob(padBase64(cleanBase64Input(value))), (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function splitLines(value: string): string[] {
  return value.split(/\r\n|\r|\n/);
}

export const TIMESTAMP_MS_THRESHOLD = 100_000_000_000;

export function classifyTimestamp(value: string): 'seconds' | 'milliseconds' {
  return Math.abs(Number(value.trim())) >= TIMESTAMP_MS_THRESHOLD ? 'milliseconds' : 'seconds';
}

export function timestampToDate(value: string): Date {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('Introduce un timestamp numérico.');
  if (!/^[+-]?\d+$/.test(trimmed)) throw new Error('Introduce un timestamp numérico.');
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) throw new Error('Introduce un timestamp numérico.');
  const milliseconds = classifyTimestamp(trimmed) === 'milliseconds' ? numeric : numeric * 1000;
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) throw new Error('El timestamp está fuera del rango válido.');
  return date;
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  value: string;
}

export function diffLines(before: string, after: string): DiffLine[] {
  const left = splitLines(before);
  const right = splitLines(after);
  const MAX_DIFF_LINES = 2000;
  const MAX_DIFF_CELLS = MAX_DIFF_LINES * MAX_DIFF_LINES;
  if (left.length > MAX_DIFF_LINES || right.length > MAX_DIFF_LINES || left.length * right.length > MAX_DIFF_CELLS) {
    throw new Error(`La comparación admite hasta ${MAX_DIFF_LINES.toLocaleString('es-ES')} líneas por panel para evitar bloquear el navegador.`);
  }
  const lengths = Array.from({ length: left.length + 1 }, () => Array<number>(right.length + 1).fill(0));
  for (let leftIndex = left.length - 1; leftIndex >= 0; leftIndex--) {
    for (let rightIndex = right.length - 1; rightIndex >= 0; rightIndex--) {
      lengths[leftIndex]![rightIndex] = left[leftIndex] === right[rightIndex]
        ? lengths[leftIndex + 1]![rightIndex + 1]! + 1
        : Math.max(lengths[leftIndex + 1]![rightIndex]!, lengths[leftIndex]![rightIndex + 1]!);
    }
  }
  const result: DiffLine[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      result.push({ kind: 'same', value: left[leftIndex]! }); leftIndex++; rightIndex++;
    } else if (lengths[leftIndex + 1]![rightIndex]! >= lengths[leftIndex]![rightIndex + 1]!) {
      result.push({ kind: 'removed', value: left[leftIndex++]! });
    } else {
      result.push({ kind: 'added', value: right[rightIndex++]! });
    }
  }
  while (leftIndex < left.length) result.push({ kind: 'removed', value: left[leftIndex++]! });
  while (rightIndex < right.length) result.push({ kind: 'added', value: right[rightIndex++]! });
  return result;
}

export function normalizeJsonForDiff(value: string): string {
  return JSON.stringify(JSON.parse(value), null, 2);
}
