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
        .sort(([left], [right]) => left.localeCompare(right))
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

export function jsonToTypescript(input: string, rootName = 'Root'): string {
  const value: unknown = JSON.parse(input);
  const interfaces: string[] = [];

  const infer = (item: unknown, name: string): string => {
    if (item === null) return 'null';
    if (Array.isArray(item)) {
      if (!item.length) return 'unknown[]';
      const types = [...new Set(item.map((entry) => infer(entry, `${name}Item`)))];
      return `(${types.join(' | ')})[]`;
    }
    if (typeof item === 'object') {
      const fields = Object.entries(item as Record<string, unknown>).map(([key, entry]) => {
        const safeKey = /^[a-zA-Z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
        return `  ${safeKey}: ${infer(entry, typeName(key))};`;
      });
      interfaces.push(`export interface ${name} {\n${fields.join('\n')}\n}`);
      return name;
    }
    return typeof item;
  };

  const rootType = infer(value, typeName(rootName));
  if (interfaces.length) return interfaces.reverse().join('\n\n');
  return `export type ${typeName(rootName)} = ${rootType};`;
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(normalized), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

export function decodeJwt(token: string): DecodedJwt {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts.every(Boolean)) throw new Error('Un JWT debe contener header, payload y firma.');
  const [header, payload, signature] = parts as [string, string, string];
  try {
    return { header: JSON.parse(decodeBase64Url(header)), payload: JSON.parse(decodeBase64Url(payload)), signature };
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
  const bytes = Uint8Array.from(atob(value.trim()), (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function timestampToDate(value: string): Date {
  if (!value.trim()) throw new Error('Introduce un timestamp numérico.');
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) throw new Error('Introduce un timestamp numérico.');
  const milliseconds = Math.abs(numeric) < 100_000_000_000 ? numeric * 1000 : numeric;
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) throw new Error('El timestamp está fuera del rango válido.');
  return date;
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  value: string;
}

export function diffLines(before: string, after: string): DiffLine[] {
  const left = before.split('\n');
  const right = after.split('\n');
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
