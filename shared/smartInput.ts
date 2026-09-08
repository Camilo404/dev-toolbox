import { parseColor } from './color';
import { isToolId } from './tools';
import type { ToolId, ToolTransfer } from './types';

export const TOOL_TRANSFER_KEY = 'devToolboxTransfer';

export function detectTool(value: string): ToolId {
  const input = value.trim();
  if (!input) return 'json';
  if (/^-?\d{9,13}$/.test(input)) return 'time-uuid';
  try {
    JSON.parse(input);
    return 'json';
  } catch {
    // Continue with formats that are not JSON.
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(input)) return 'jwt';
  if (/^https?:\/\//i.test(input) || /^[\w.-]+\.[a-z]{2,}(?:\/|\?|$)/i.test(input)) return 'url';
  if (parseColor(input)) return 'color';
  if (isBase64Like(input)) return 'encoders';
  return 'diff';
}

function isBase64Like(input: string): boolean {
  try {
    if (input.length < 8) return false;
    if (/\s/.test(input)) return false;
    if (!/^[A-Za-z0-9+/\-_]*={0,2}$/.test(input)) return false;
    const padding = input.endsWith('==') ? 2 : input.endsWith('=') ? 1 : 0;
    if (padding > 0 && input.length % 4 !== 0) return false;
    const body = padding > 0 ? input.slice(0, -padding) : input;
    if (body.includes('=')) return false;
    if (body.length === 0) return false;
    if (padding === 0 && body.length % 4 === 1) return false;
    const hasUpper = /[A-Z]/.test(body);
    const hasLower = /[a-z]/.test(body);
    const hasDigit = /[0-9]/.test(body);
    const hasSpecial = /[+/\-_]/.test(body);
    if (padding === 0 && !hasSpecial) {
      if (!(hasDigit && (hasUpper || hasLower))) return false;
    }
    let normalized = body.replace(/-/g, '+').replace(/_/g, '/');
    const mod = normalized.length % 4;
    if (mod === 2) normalized += '==';
    else if (mod === 3) normalized += '=';
    if (typeof globalThis.atob === 'function') {
      globalThis.atob(normalized);
    } else if (typeof Buffer !== 'undefined') {
      Buffer.from(normalized, 'base64');
    }
    return true;
  } catch {
    return false;
  }
}

export async function queueToolTransfer(toolId: ToolId, value: string): Promise<void> {
  const transfer: ToolTransfer = { toolId, value, createdAt: Date.now() };
  await browser.storage.local.set({ [TOOL_TRANSFER_KEY]: transfer });
}

export async function consumeToolTransfer(): Promise<ToolTransfer | null> {
  const stored = await browser.storage.local.get(TOOL_TRANSFER_KEY);
  const transfer = stored[TOOL_TRANSFER_KEY] as ToolTransfer | undefined;
  if (!transfer) return null;
  await browser.storage.local.remove(TOOL_TRANSFER_KEY);
  if (!transfer || typeof transfer !== 'object' || Array.isArray(transfer)) return null;
  if (!isToolId(transfer.toolId)) return null;
  if (typeof transfer.value !== 'string') return null;
  if (typeof transfer.createdAt !== 'number' || !Number.isFinite(transfer.createdAt)) return null;
  if (Date.now() - transfer.createdAt > 60_000) return null;
  return transfer;
}
