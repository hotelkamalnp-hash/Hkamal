import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { parseCookies, SESSION_COOKIE_NAME, verifySessionToken } from './security.ts';
import { listCollection } from './db.ts';
import type { GuestRoomSession, StaffRole } from '../src/types/hotel';

interface ConnectedClient {
  ws: WebSocket;
  isStaff: boolean;
  isGuestVerified: boolean;
  guestRoomToken?: string;
  guestBookingCode?: string;
  role: StaffRole | 'guest';
  userId?: string;
  isAlive: boolean;
}

const clients = new Set<ConnectedClient>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

export type RealtimeChannelScope = 'public' | 'staff' | 'guest_self';

export interface RealtimeTarget {
  roomNumber?: string;
  bookingCode?: string;
}

export interface RealtimeEventEnvelope {
  type: string;
  event: string;
  scope: RealtimeChannelScope;
  payload: unknown;
  timestamp: string;
}

function normalizeRoomToken(value?: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^room\s+/i, '')
    .trim();
}

function normalizeBookingToken(value?: string): string {
  return String(value || '').trim().toLowerCase();
}

export function attachWebSocketServer(httpServer: HttpServer): WebSocketServer {
  if (wss) return wss;

  wss = new WebSocketServer({ noServer: true });

  if (!heartbeatTimer) {
    heartbeatTimer = setInterval(() => {
      for (const client of clients) {
        if (client.ws.readyState !== WebSocket.OPEN) {
          clients.delete(client);
          continue;
        }
        if (!client.isAlive) {
          try {
            client.ws.terminate();
          } catch {
            // Ignore terminate errors
          }
          clients.delete(client);
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          clients.delete(client);
        }
      }
    }, 25000);
    if (typeof heartbeatTimer.unref === 'function') {
      heartbeatTimer.unref();
    }
  }

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      return; // Let other handlers (if any) handle or destroy unknown paths
    }

    const cookies = parseCookies(req.headers.cookie);
    const queryToken = reqUrl.searchParams.get('token') || '';
    const token = cookies[SESSION_COOKIE_NAME] || queryToken;
    const verified = token ? verifySessionToken(token) : null;

    let guestSessionMatch: GuestRoomSession | undefined;
    if (!verified) {
      const roomParam = normalizeRoomToken(reqUrl.searchParams.get('room') || '');
      const pinParam = (reqUrl.searchParams.get('pin') || '').trim();
      if (roomParam && pinParam) {
        guestSessionMatch = listCollection<GuestRoomSession>('guestSessions').find(
          (s) =>
            s.isActive &&
            normalizeRoomToken(s.roomNumber) === roomParam &&
            s.passcode === pinParam
        );
      }
    }

    wss!.handleUpgrade(req, socket, head, (ws) => {
      const client: ConnectedClient = {
        ws,
        isStaff: Boolean(verified),
        isGuestVerified: Boolean(guestSessionMatch),
        guestRoomToken: guestSessionMatch ? normalizeRoomToken(guestSessionMatch.roomNumber) : undefined,
        guestBookingCode: guestSessionMatch ? normalizeBookingToken(guestSessionMatch.bookingCode) : undefined,
        role: verified ? verified.role : 'guest',
        userId: verified?.sub,
        isAlive: true,
      };
      clients.add(client);

      ws.on('pong', () => {
        client.isAlive = true;
      });

      ws.send(
        JSON.stringify({
          type: 'connected',
          event: 'connected',
          scope: client.isStaff ? 'staff' : client.isGuestVerified ? 'guest_self' : 'public',
          payload: {
            role: client.role,
            roomNumber: guestSessionMatch?.roomNumber,
            bookingCode: guestSessionMatch?.bookingCode,
            serverTime: new Date().toISOString(),
          },
          timestamp: new Date().toISOString(),
        } satisfies RealtimeEventEnvelope)
      );

      ws.on('close', () => {
        clients.delete(client);
      });
      ws.on('error', () => {
        clients.delete(client);
      });
    });
  });

  return wss;
}

export function broadcastRealtimeEvent(
  type: string,
  payload: unknown,
  scope: RealtimeChannelScope = 'staff',
  target?: RealtimeTarget
): void {
  const frame = JSON.stringify({
    type,
    event: type,
    scope,
    payload,
    timestamp: new Date().toISOString(),
  } satisfies RealtimeEventEnvelope);

  const targetRoom = normalizeRoomToken(target?.roomNumber);
  const targetBooking = normalizeBookingToken(target?.bookingCode);

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (scope === 'staff' && !client.isStaff) continue;
    if (scope === 'guest_self') {
      if (!client.isGuestVerified) continue;
      const roomMatched = Boolean(targetRoom && client.guestRoomToken === targetRoom);
      const bookingMatched = Boolean(targetBooking && client.guestBookingCode === targetBooking);
      if (!roomMatched && !bookingMatched) continue;
    }
    try {
      client.ws.send(frame);
    } catch {
      // Ignore closed socket errors
    }
  }
}

export function broadcastStaffAndGuestEvent(
  type: string,
  payload: unknown,
  target?: RealtimeTarget
): void {
  broadcastRealtimeEvent(type, payload, 'staff');
  if (target && (target.roomNumber || target.bookingCode)) {
    broadcastRealtimeEvent(type, payload, 'guest_self', target);
  }
}

export function getActiveWebSocketCount(): number {
  let count = 0;
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN) count++;
  }
  return count;
}
