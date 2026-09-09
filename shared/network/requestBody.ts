export const BINARY_BODY_PREFIX = '[cuerpo binario:';

export function isPlaceholderBody(value?: string): boolean {
  return !!value?.startsWith(BINARY_BODY_PREFIX);
}

export function parsePlaceholderBytes(value: string): number | undefined {
  if (!isPlaceholderBody(value)) return undefined;
  const match = /\[cuerpo binario:\s*(\d+)\s*bytes\]/.exec(value);
  if (!match?.[1]) return undefined;
  const bytes = Number(match[1]);
  return Number.isSafeInteger(bytes) ? bytes : undefined;
}
