import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { resolveBearerUser } from '../middleware/auth.ts';
import { db } from '../db/index.ts';
import { users, conversationMembers } from '../db/schema.ts';

interface AuthedSocket extends WebSocket {
  uid?: string;
  isAlive?: boolean;
}

const onlineSockets = new Map<string, Set<AuthedSocket>>();

export function getOnlineUids(): string[] {
  return Array.from(onlineSockets.keys());
}

export function isUserOnline(uid: string): boolean {
  const set = onlineSockets.get(uid);
  return Boolean(set && set.size > 0);
}

export function emitToUser(uid: string, event: Record<string, unknown>) {
  const sockets = onlineSockets.get(uid);
  if (!sockets || sockets.size === 0) return;
  const serialized = JSON.stringify(event);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

export function emitToUsers(uids: string[], event: Record<string, unknown>) {
  const unique = new Set(uids);
  for (const uid of unique) {
    emitToUser(uid, event);
  }
}

function broadcastPresence(uid: string, online: boolean) {
  const payload = JSON.stringify({
    type: 'presence:update',
    uid,
    online,
    lastSeenAt: new Date().toISOString(),
  });
  for (const [, set] of onlineSockets) {
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }
}

export function attachRealtimeServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const ws = client as AuthedSocket;
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (rawWs) => {
    const ws = rawWs as AuthedSocket;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
        const type = String(msg.type || '');

        if (type === 'auth') {
          const token = String(msg.token || '');
          const user = await resolveBearerUser(token);
          if (!user || user.isSuspended) {
            ws.send(JSON.stringify({ type: 'auth:error', error: 'Unauthorized' }));
            ws.close();
            return;
          }
          ws.uid = user.uid;
          if (!onlineSockets.has(user.uid)) {
            onlineSockets.set(user.uid, new Set());
          }
          onlineSockets.get(user.uid)!.add(ws);
          ws.send(
            JSON.stringify({
              type: 'auth:ok',
              uid: user.uid,
              onlineUids: getOnlineUids(),
            })
          );
          broadcastPresence(user.uid, true);
          return;
        }

        if (!ws.uid) return;

        if (type === 'typing:start' || type === 'typing:stop') {
          const conversationId = Number(msg.conversationId);
          if (!Number.isFinite(conversationId)) return;
          const members = await db
            .select({ userUid: conversationMembers.userUid })
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, conversationId));
          const targets = members
            .map((m) => m.userUid)
            .filter((u) => u !== ws.uid);
          emitToUsers(targets, {
            type,
            conversationId,
            uid: ws.uid,
            displayName: typeof msg.displayName === 'string' ? msg.displayName : '',
          });
          return;
        }

        if (
          type === 'call:ring' ||
          type === 'call:offer' ||
          type === 'call:answer' ||
          type === 'call:ice' ||
          type === 'call:decline' ||
          type === 'call:end'
        ) {
          const targetUid = String(msg.targetUid || '');
          if (!targetUid) return;
          emitToUser(targetUid, {
            ...msg,
            fromUid: ws.uid,
          });
        }
      } catch (err) {
        console.error('WebSocket message error:', err);
      }
    });

    ws.on('close', () => {
      if (!ws.uid) return;
      const set = onlineSockets.get(ws.uid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          onlineSockets.delete(ws.uid);
          broadcastPresence(ws.uid, false);
          db.update(users)
            .set({ lastSeenAt: new Date() })
            .where(eq(users.uid, ws.uid))
            .catch(() => {});
        }
      }
    });
  });

  return wss;
}
