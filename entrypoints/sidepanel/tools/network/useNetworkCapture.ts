import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkCapabilities, NetworkMessage, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import { sendNetworkMessage } from './api';

export function useNetworkCapture() {
  const [tabId, setTabId] = useState<number>();
  const activeTabRef = useRef<number | undefined>(undefined);
  const [tabTitle, setTabTitle] = useState('Pestaña activa');
  const [requests, setRequests] = useState<NetworkRequest[]>([]);
  const [recording, setRecording] = useState(false);
  const [captureBodies, setCaptureBodies] = useState(false);
  const [capabilities, setCapabilities] = useState<NetworkCapabilities>({ responseBodies: false });
  const [error, setError] = useState('');
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  useEffect(() => {
    let disposed = false;
    let port: ReturnType<typeof browser.runtime.connect> | undefined;
    let heartbeat: number | undefined;
    let reconnect: number | undefined;
    const clearTimers = () => {
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      if (reconnect !== undefined) window.clearTimeout(reconnect);
    };
    const connect = () => {
      if (disposed) return;
      try {
        port = browser.runtime.connect({ name: 'network-monitor' });
        heartbeat = window.setInterval(() => {
          try { port?.postMessage({ type: 'network:keep-alive' }); } catch { /* onDisconnect reconnects. */ }
        }, 20_000);
        port.onDisconnect.addListener(() => {
          clearTimers();
          if (!disposed) reconnect = window.setTimeout(() => { setConnectionEpoch((current) => current + 1); connect(); }, 250);
        });
      } catch { reconnect = window.setTimeout(connect, 250); }
    };
    connect();
    return () => { disposed = true; clearTimers(); port?.disconnect(); };
  }, []);

  useEffect(() => {
    let disposed = false;
    const selectActiveTab = async (requestedTabId?: number) => {
      const tab = requestedTabId === undefined
        ? (await browser.tabs.query({ active: true, currentWindow: true }))[0]
        : await browser.tabs.get(requestedTabId);
      if (disposed || !tab?.id) return;
      const previousTab = activeTabRef.current;
      if (previousTab !== undefined && previousTab !== tab.id) await sendNetworkMessage({ type: 'network:stop', tabId: previousTab }).catch(() => undefined);
      if (disposed) return;
      activeTabRef.current = tab.id;
      setTabId(tab.id);
      setTabTitle(tab.title || tab.url || 'Pestaña activa');
      setRequests([]);
      setRecording(false);
      setError('');
      const [snapshot, available] = await Promise.all([
        sendNetworkMessage<{ recording: boolean; captureBodies: boolean; requests: NetworkRequest[] }>({ type: 'network:snapshot', tabId: tab.id }),
        sendNetworkMessage<NetworkCapabilities>({ type: 'network:capabilities' }),
      ]);
      if (disposed || activeTabRef.current !== tab.id) return;
      setRequests(snapshot.requests);
      setCaptureBodies(snapshot.captureBodies);
      setCapabilities(available);
      if (!snapshot.recording || (available.responseBodies && !snapshot.captureBodies)) {
        const started = await sendNetworkMessage<{ captureBodies: boolean }>({ type: 'network:start', tabId: tab.id, captureBodies: available.responseBodies });
        if (disposed || activeTabRef.current !== tab.id) {
          await sendNetworkMessage({ type: 'network:stop', tabId: tab.id }).catch(() => undefined);
          return;
        }
        setCaptureBodies(started.captureBodies);
      }
      setRecording(true);
    };
    const activated = ({ tabId: nextTabId }: { tabId: number }) => { void selectActiveTab(nextTabId).catch(setCaptureError); };
    void selectActiveTab().catch(setCaptureError);
    browser.tabs.onActivated.addListener(activated);
    return () => {
      disposed = true;
      browser.tabs.onActivated.removeListener(activated);
      if (activeTabRef.current !== undefined) void sendNetworkMessage({ type: 'network:stop', tabId: activeTabRef.current }).catch(() => undefined);
    };

    function setCaptureError(reason: unknown) {
      if (!disposed) setError(reason instanceof Error ? reason.message : 'No fue posible acceder a la pestaña activa.');
    }
  }, [connectionEpoch]);

  useEffect(() => {
    const receive = (message: NetworkMessage) => {
      if (tabId === undefined || !('tabId' in message) || message.tabId !== tabId) return;
      if (message.type === 'network:cleared') setRequests([]);
      if (message.type === 'network:update') setRequests((current) => upsertRequest(current, message.request));
      if (message.type === 'network:body-state') setRequests((current) => current.map((request) => request.id === message.requestId ? { ...request, responseBody: message.body } : request));
    };
    browser.runtime.onMessage.addListener(receive);
    return () => browser.runtime.onMessage.removeListener(receive);
  }, [tabId]);

  const clear = useCallback(async () => {
    if (tabId === undefined) return;
    try {
      await sendNetworkMessage({ type: 'network:clear', tabId });
      setRequests([]);
    } catch (reason) { setError(errorMessage(reason, 'No fue posible limpiar la captura.')); }
  }, [tabId]);

  const pause = useCallback(async () => {
    if (tabId === undefined) return;
    try { await sendNetworkMessage({ type: 'network:stop', tabId }); setRecording(false); setCaptureBodies(false); }
    catch (reason) { setError(errorMessage(reason, 'No fue posible pausar la captura.')); }
  }, [tabId]);

  const resume = useCallback(async () => {
    if (tabId === undefined) return;
    try {
      const result = await sendNetworkMessage<{ captureBodies: boolean }>({ type: 'network:start', tabId, captureBodies: capabilities.responseBodies });
      setCaptureBodies(result.captureBodies);
      setRecording(true);
    } catch (reason) { setError(errorMessage(reason, 'No fue posible reanudar la captura.')); }
  }, [capabilities.responseBodies, tabId]);

  const getBody = useCallback(async (requestId: string): Promise<NetworkResponseBody> => {
    if (tabId === undefined) return { state: 'unavailable', reason: 'No hay una pestaña activa.' };
    const result = await sendNetworkMessage<{ body: NetworkResponseBody }>({ type: 'network:get-body', tabId, requestId });
    return result.body;
  }, [tabId]);

  return { tabId, tabTitle, requests, recording, captureBodies, capabilities, error, setError, clear, pause, resume, getBody };
}

function upsertRequest(current: NetworkRequest[], request: NetworkRequest) {
  const index = current.findIndex((item) => item.id === request.id);
  if (index < 0) return [...current.slice(-999), request];
  const next = [...current];
  next[index] = request;
  return next;
}

function errorMessage(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
