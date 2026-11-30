import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ACCESS_COOKIE, verifyAccessToken } from '../plugins/auth.js';
import { audit } from '../services/audit.js';

interface Client {
  socket: WebSocket;
  userId: string;
  schoolId: string | null;
  username: string;
  permissions: string[];
  roles: string[];
}

const clients = new Set<Client>();

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function canMonitor(client: Client): boolean {
  return (
    client.permissions.includes('*') ||
    client.permissions.includes('exam:monitor') ||
    client.roles.includes('super_admin')
  );
}

export function attachWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const token = readCookie(request.headers.cookie, ACCESS_COOKIE);
    const payload = token ? verifyAccessToken(token) : null;
    if (!payload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      const client: Client = {
        socket: ws,
        userId: payload.sub,
        schoolId: payload.schoolId,
        username: payload.username,
        permissions: payload.permissions ?? [],
        roles: payload.roles ?? [],
      };
      clients.add(client);
      const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null;
      const ip = request.socket.remoteAddress ?? null;
      void audit({
        actorId: client.userId,
        actorUsername: client.username,
        schoolId: client.schoolId,
        ip,
        userAgent,
        action: 'realtime:connect',
        entity: 'websocket',
      }).catch(() => undefined);
      ws.send(JSON.stringify({ type: 'ready', at: new Date().toISOString() }));
      ws.on('message', (raw) => {
        try {
          const message = JSON.parse(raw.toString()) as { type?: string };
          if (message.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', at: new Date().toISOString() }));
          }
        } catch {
          ws.send(JSON.stringify({ type: 'error', message: 'Format pesan tidak valid.' }));
        }
      });
      ws.on('close', () => {
        clients.delete(client);
        void audit({
          actorId: client.userId,
          actorUsername: client.username,
          schoolId: client.schoolId,
          ip,
          userAgent,
          action: 'realtime:disconnect',
          entity: 'websocket',
        }).catch(() => undefined);
      });
    });
  });

  return wss;
}

function send(client: Client, type: string, payload: unknown): void {
  if (client.socket.readyState !== 1) return;
  try {
    client.socket.send(JSON.stringify({ type, payload, at: new Date().toISOString() }));
  } catch {
    // Koneksi yang sedang ditutup tidak boleh menggagalkan permintaan API.
  }
}

export function broadcast(type: string, payload: unknown, schoolId?: string | null): void {
  for (const client of clients) {
    const sameSchool = schoolId === undefined || client.schoolId === schoolId || client.roles.includes('super_admin');
    if (sameSchool) send(client, type, payload);
  }
}

/** Siaran data ujian hanya untuk akun dengan izin memantau. */
export function broadcastToMonitors(type: string, payload: unknown, schoolId?: string | null): void {
  for (const client of clients) {
    if (!canMonitor(client)) continue;
    const sameSchool = schoolId === undefined || client.schoolId === schoolId || client.roles.includes('super_admin');
    if (sameSchool) send(client, type, payload);
  }
}

/** Pesan integritas yang ditujukan langsung ke akun siswa yang bersangkutan. */
export function broadcastToUsers(type: string, payload: unknown, userIds: readonly string[]): void {
  if (!userIds.length) return;
  const targets = new Set(userIds);
  for (const client of clients) {
    if (targets.has(client.userId)) send(client, type, payload);
  }
}

export function presence(schoolId: string | null) {
  return [...clients]
    .filter((c) => schoolId === null || c.schoolId === schoolId || c.roles.includes('super_admin'))
    .map((c) => ({ userId: c.userId, username: c.username }));
}
