import type { NetworkMessage } from '@/shared/types';

export async function sendNetworkMessage<T = unknown>(payload: NetworkMessage, retry = true): Promise<T> {
  try {
    const response = await browser.runtime.sendMessage(payload);
    if (response === undefined) throw new Error('El proceso de fondo no devolvió una respuesta.');
    return response as T;
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    if (retry && /receiving end does not exist|could not establish connection/i.test(message)) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return sendNetworkMessage<T>(payload, false);
    }
    if (/receiving end does not exist|could not establish connection|extension context invalidated/i.test(message)) {
      throw new Error('El proceso de fondo no está conectado. Recarga la extensión y vuelve a abrir el side panel.');
    }
    throw reason;
  }
}
