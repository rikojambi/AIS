import { useEffect, useRef } from 'react';

export interface RealtimeMessage {
  type: string;
  payload: Record<string, unknown>;
  at?: string;
}

type Listener = (message: RealtimeMessage) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let attempts = 0;

function scheduleReconnect(): void {
  if (reconnectTimer !== null) return;
  const delay = Math.min(15_000, 800 * 2 ** Math.min(attempts, 4));
  attempts += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect(): void {
  if (typeof window === 'undefined' || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) {
    return;
  }
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${window.location.host}/ws`);
  socket = ws;
  ws.onopen = () => {
    attempts = 0;
    if (pingTimer === null) {
      pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 30_000);
    }
  };
  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(String(event.data)) as RealtimeMessage;
      if (!message || typeof message.type !== 'string') return;
      for (const listener of listeners) listener(message);
    } catch {
      // Pesan yang bukan JSON diabaikan; koneksi tetap aktif.
    }
  };
  ws.onclose = () => {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    if (socket === ws) socket = null;
    scheduleReconnect();
  };
  ws.onerror = () => {
    ws.close();
  };
}

export function ensureRealtime(): void {
  connect();
}

export function closeRealtime(): void {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  socket?.close();
  socket = null;
  attempts = 0;
}

/** Mendengarkan siaran WebSocket dengan reconnect otomatis. */
export function useRealtime(listener: Listener, enabled = true): void {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => {
    if (!enabled) return;
    const wrapped: Listener = (message) => listenerRef.current(message);
    listeners.add(wrapped);
    ensureRealtime();
    return () => {
      listeners.delete(wrapped);
    };
  }, [enabled]);
}
