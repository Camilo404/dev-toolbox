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
  if (/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input) && input.length >= 8) return 'encoders';
  return 'diff';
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
  if (Date.now() - transfer.createdAt > 60_000) return null;
  return transfer;
}
