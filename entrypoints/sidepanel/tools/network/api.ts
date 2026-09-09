import type { NetworkMessage } from '@/shared/types';

export interface NetworkBackoffOptions {
  retries?: number;
  delays?: number[];
  timeoutMs?: number;
}

export class NetworkBackgroundError extends Error {
  code: string;
  constructor(code: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'NetworkBackgroundError';
    this.code = code;
  }
}

const DEFAULT_RETRIES = 3;
const DEFAULT_DELAYS = [150, 400, 1000];
const DEFAULT_TIMEOUT_MS = 8000;

const TRANSIENT_PATTERN = /receiving end does not exist|message port closed|could not establish connection/i;
const INVALIDATED_PATTERN = /extension context invalidated/i;

export function isTransientMessageError(message: string): boolean {
  return TRANSIENT_PATTERN.test(message) && !INVALIDATED_PATTERN.test(message);
}

export function withTimeout<T>(promise: Promise<T>, ms = DEFAULT_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new NetworkBackgroundError('network-timeout'));
    if (controller.signal.aborted) {
      clearTimeout(timer);
      onAbort();
      return;
    }
    controller.signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (reason) => { clearTimeout(timer); reject(reason); },
    );
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendNetworkMessageWithBackoff<T = unknown>(payload: NetworkMessage, options?: NetworkBackoffOptions): Promise<T> {
  const retries = options?.retries ?? DEFAULT_RETRIES;
  const delays = options?.delays ?? DEFAULT_DELAYS;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let attempt = 0;
  for (;;) {
    try {
      const response = await withTimeout(browser.runtime.sendMessage(payload), timeoutMs);
      if (response === undefined) throw new NetworkBackgroundError('background-unavailable');
      return response as T;
    } catch (reason) {
      if (reason instanceof NetworkBackgroundError && reason.code === 'network-timeout') throw reason;
      const message = reason instanceof Error ? reason.message : String(reason);
      // `Extension context invalidated` is non-retryable: surface it at once.
      if (INVALIDATED_PATTERN.test(message)) throw new NetworkBackgroundError('background-unavailable');
      if (reason instanceof NetworkBackgroundError) throw reason;
      if (attempt < retries && TRANSIENT_PATTERN.test(message)) {
        await delay(delays[Math.min(attempt, delays.length - 1)] ?? 150);
        attempt += 1;
        continue;
      }
      throw reason;
    }
  }
}

export async function sendNetworkMessage<T = unknown>(payload: NetworkMessage, retry = true): Promise<T> {
  return sendNetworkMessageWithBackoff<T>(payload, { retries: retry ? DEFAULT_RETRIES : 0, delays: DEFAULT_DELAYS });
}
