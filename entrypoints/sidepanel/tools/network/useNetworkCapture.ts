import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkCapabilities, NetworkMessage, NetworkRequest, NetworkResponseBody } from '@/shared/types';
import { sendNetworkMessage } from './api';

export const MAX_RECONNECTS = 10;
const RECONNECT_DELAYS = [250, 1000, 3000, 10000];
const BODIES_OPT_IN_KEY = 'network:bodiesOptIn';
const FLUSH_FALLBACK_MS = 100;
const HEARTBEAT_MS = 20_000;

interface SnapshotResponse {
  recording: boolean;
  captureBodies: boolean;
  requests: NetworkRequest[];
  epoch?: number;
  wasRestarted?: boolean;
  skippedNonHttp?: number;
}

interface StartResponse {
  ok: true;
  captureBodies: boolean;
  warning?: string;
}

export function useNetworkCapture() {
  const [tabId, setTabId] = useState<number>();
  const activeTabRef = useRef<number | undefined>(undefined);
  const [tabTitle, setTabTitle] = useState('Pestaña activa');
  const [requests, setRequests] = useState<NetworkRequest[]>([]);
  const [recording, setRecording] = useState(false);
  const [captureBodies, setCaptureBodies] = useState(false);
  const [capabilities, setCapabilities] = useState<NetworkCapabilities>({ responseBodies: false });
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [captureRestarted, setCaptureRestarted] = useState(false);
  const [bodiesOptIn, setBodiesOptIn] = useState(false);
  const [connectionEpoch, setConnectionEpoch] = useState(0);

  const bodiesOptInRef = useRef(false);
  const lastEpochRef = useRef<number | undefined>(undefined);
  const requestsLengthRef = useRef(0);
  const pendingUpdatesRef = useRef(new Map<string, NetworkRequest>());
  const pendingBodiesRef = useRef(new Map<string, NetworkResponseBody>());
  const rafRef = useRef<number | undefined>(undefined);
  const flushTimerRef = useRef<number | undefined>(undefined);
  const heartbeatRef = useRef<number | undefined>(undefined);
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const reconnectsRef = useRef(0);

  useEffect(() => {
    requestsLengthRef.current = requests.length;
  }, [requests]);

  const flushBuffered = useCallback(() => {
    rafRef.current = undefined;
    flushTimerRef.current = undefined;
    if (pendingUpdatesRef.current.size === 0 && pendingBodiesRef.current.size === 0) return;
    const updates = [...pendingUpdatesRef.current.values()];
    const bodies = new Map(pendingBodiesRef.current);
    pendingUpdatesRef.current.clear();
    pendingBodiesRef.current.clear();
    setRequests((current) => {
      let next = current;
      for (const request of updates) next = upsertRequest(next, request);
      if (bodies.size) {
        next = next.map((request) => {
          const body = bodies.get(request.id);
          return body ? { ...request, responseBody: body } : request;
        });
      }
      return next;
    });
  }, []);

  const scheduleFlush = useCallback(() => {
    if (rafRef.current !== undefined || flushTimerRef.current !== undefined) return;
    if (typeof requestAnimationFrame === 'function') rafRef.current = requestAnimationFrame(flushBuffered);
    else flushTimerRef.current = window.setTimeout(flushBuffered, FLUSH_FALLBACK_MS);
  }, [flushBuffered]);

  const applySnapshot = useCallback((snapshot: SnapshotResponse) => {
    const epoch = snapshot.epoch ?? 0;
    if (lastEpochRef.current !== undefined && epoch !== lastEpochRef.current && requestsLengthRef.current > 0) {
      setCaptureRestarted(true);
    } else if (snapshot.wasRestarted && requestsLengthRef.current > 0) {
      setCaptureRestarted(true);
    }
    lastEpochRef.current = epoch;
    pendingUpdatesRef.current.clear();
    pendingBodiesRef.current.clear();
    setRequests(snapshot.requests);
    setRecording(snapshot.recording);
    setCaptureBodies(snapshot.captureBodies);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const active = activeTabRef.current;
    if (active === undefined) return;
    try {
      const snapshot = await sendNetworkMessage<SnapshotResponse>({ type: 'network:snapshot', tabId: active });
      applySnapshot(snapshot);
    } catch { /* keep current state; the reconnect loop retries. */ }
  }, [applySnapshot]);

  useEffect(() => {
    let disposed = false;
    const clearPortTimers = () => {
      if (heartbeatRef.current !== undefined) { window.clearInterval(heartbeatRef.current); heartbeatRef.current = undefined; }
      if (reconnectTimerRef.current !== undefined) { window.clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = undefined; }
    };
    const scheduleReconnect = () => {
      if (disposed) return;
      if (reconnectsRef.current >= MAX_RECONNECTS) {
        setError('background-unavailable');
        return;
      }
      const delay = RECONNECT_DELAYS[Math.min(reconnectsRef.current, RECONNECT_DELAYS.length - 1)] ?? 250;
      reconnectsRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = undefined;
        setConnectionEpoch((current) => current + 1);
        connect();
      }, delay);
    };
    const connect = () => {
      if (disposed) return;
      clearPortTimers();
      try {
        const port = browser.runtime.connect({ name: 'network-monitor' });
        reconnectsRef.current = 0;
        heartbeatRef.current = window.setInterval(() => {
          try { port.postMessage({ type: 'network:keep-alive' }); } catch { /* onDisconnect reconnects. */ }
        }, HEARTBEAT_MS);
        // Snapshot-on-connect: the background posts `network:port-ready` on
        // every (re)connect, so pull a fresh snapshot to recover after an SW
        // restart instead of showing stale rows.
        port.onMessage.addListener(() => { void refreshSnapshot(); });
        port.onDisconnect.addListener(() => {
          clearPortTimers();
          scheduleReconnect();
        });
      } catch { scheduleReconnect(); }
    };
    connect();
    return () => { disposed = true; clearPortTimers(); };
  }, [refreshSnapshot]);

  useEffect(() => {
    let disposed = false;
    void browser.storage.local.get(BODIES_OPT_IN_KEY).then((stored) => {
      if (disposed) return;
      const optedIn = stored[BODIES_OPT_IN_KEY] === true;
      bodiesOptInRef.current = optedIn;
      setBodiesOptIn(optedIn);
    }).catch(() => undefined);
    return () => { disposed = true; };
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
      setWarning('');
      const [snapshot, available] = await Promise.all([
        sendNetworkMessage<SnapshotResponse>({ type: 'network:snapshot', tabId: tab.id }),
        sendNetworkMessage<NetworkCapabilities>({ type: 'network:capabilities' }),
      ]);
      if (disposed || activeTabRef.current !== tab.id) return;
      applySnapshot(snapshot);
      setCapabilities(available);
      const wantBodies = bodiesOptInRef.current && available.responseBodies;
      if (!snapshot.recording || (wantBodies && !snapshot.captureBodies)) {
        const started = await sendNetworkMessage<StartResponse>({ type: 'network:start', tabId: tab.id, captureBodies: wantBodies });
        if (disposed || activeTabRef.current !== tab.id) {
          await sendNetworkMessage({ type: 'network:stop', tabId: tab.id }).catch(() => undefined);
          return;
        }
        setCaptureBodies(started.captureBodies);
        setWarning(started.warning ?? '');
      }
      setRecording(true);
    };
    const activated: Parameters<typeof browser.tabs.onActivated.addListener>[0] = ({ tabId: nextTabId }) => { void selectActiveTab(nextTabId).catch(setCaptureError); };
    const updated: Parameters<typeof browser.tabs.onUpdated.addListener>[0] = (updatedTabId, changeInfo, tab) => {
      if (updatedTabId !== activeTabRef.current) return;
      if (changeInfo.title === undefined && changeInfo.url === undefined) return;
      setTabTitle(tab.title || tab.url || 'Pestaña activa');
    };
    void selectActiveTab().catch(setCaptureError);
    browser.tabs.onActivated.addListener(activated);
    browser.tabs.onUpdated.addListener(updated);
    return () => {
      disposed = true;
      browser.tabs.onActivated.removeListener(activated);
      browser.tabs.onUpdated.removeListener(updated);
      if (activeTabRef.current !== undefined) void sendNetworkMessage({ type: 'network:stop', tabId: activeTabRef.current }).catch(() => undefined);
    };

    function setCaptureError(reason: unknown) {
      if (!disposed) setError(reason instanceof Error ? reason.message : 'No fue posible acceder a la pestaña activa.');
    }
  }, [applySnapshot, connectionEpoch]);

  useEffect(() => {
    const receive = (message: NetworkMessage) => {
      if (tabId === undefined || !('tabId' in message) || message.tabId !== tabId) return;
      if (message.type === 'network:cleared') {
        pendingUpdatesRef.current.clear();
        pendingBodiesRef.current.clear();
        setRequests([]);
        return;
      }
      if (message.type === 'network:update') {
        pendingUpdatesRef.current.set(message.request.id, message.request);
        scheduleFlush();
        return;
      }
      if (message.type === 'network:body-state') {
        pendingBodiesRef.current.set(message.requestId, message.body);
        scheduleFlush();
      }
    };
    browser.runtime.onMessage.addListener(receive);
    return () => browser.runtime.onMessage.removeListener(receive);
  }, [scheduleFlush, tabId]);

  useEffect(() => () => {
    if (rafRef.current !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafRef.current);
    if (flushTimerRef.current !== undefined) window.clearTimeout(flushTimerRef.current);
  }, []);

  const clear = useCallback(async () => {
    if (tabId === undefined) return;
    try {
      await sendNetworkMessage({ type: 'network:clear', tabId });
      pendingUpdatesRef.current.clear();
      pendingBodiesRef.current.clear();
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
      const result = await sendNetworkMessage<StartResponse>({ type: 'network:start', tabId, captureBodies: bodiesOptIn && capabilities.responseBodies });
      setCaptureBodies(result.captureBodies);
      setWarning(result.warning ?? '');
      setRecording(true);
    } catch (reason) { setError(errorMessage(reason, 'No fue posible reanudar la captura.')); }
  }, [bodiesOptIn, capabilities.responseBodies, tabId]);

  const toggleBodies = useCallback(async () => {
    const next = !bodiesOptInRef.current;
    bodiesOptInRef.current = next;
    setBodiesOptIn(next);
    try {
      await browser.storage.local.set({ [BODIES_OPT_IN_KEY]: next });
    } catch { /* opt-in persistence is best-effort. */ }
    if (next && tabId !== undefined) {
      try {
        const result = await sendNetworkMessage<StartResponse>({ type: 'network:start', tabId, captureBodies: capabilities.responseBodies });
        setCaptureBodies(result.captureBodies);
        setWarning(result.warning ?? '');
        setRecording(true);
      } catch (reason) { setError(errorMessage(reason, 'No fue posible activar la captura de bodies.')); }
    }
  }, [capabilities.responseBodies, tabId]);

  const clearRestartNotice = useCallback(() => setCaptureRestarted(false), []);

  const getBody = useCallback(async (requestId: string): Promise<NetworkResponseBody> => {
    if (tabId === undefined) return { state: 'unavailable', reason: 'No hay una pestaña activa.' };
    const result = await sendNetworkMessage<{ body: NetworkResponseBody }>({ type: 'network:get-body', tabId, requestId });
    return result.body;
  }, [tabId]);

  return { tabId, tabTitle, requests, recording, captureBodies, capabilities, error, warning, captureRestarted, bodiesOptIn, setError, clear, pause, resume, toggleBodies, clearRestartNotice, getBody };
}

function upsertRequest(current: NetworkRequest[], request: NetworkRequest) {
  const index = current.findIndex((item) => item.id === request.id);
  if (index < 0) return [...current.slice(-999), request];
  const next = [...current];
  next[index] = request;
  return next;
}

function errorMessage(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
