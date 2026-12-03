import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { config } from '../config.js';
import { parseCookies, resolveSession, sessionEvents } from '../auth/sessions.js';
import { getDb } from '../db/index.js';

/**
 * Authenticated real-time presence (§34). Identity always comes from the server-side session
 * found via the HttpOnly cookie in the handshake; client-supplied ids are ignored.
 */
interface Conn {
  socketId: string;
  userId: number;
  sessionId: number;
  email: string;
  connectedAt: string;
  lastHeartbeat: number;
  userAgent: string;
  ip: string;
}

const ACTIVE_SESSION_MS = 10 * 60_000; // a session used within the last 10 minutes = the user is online
let io: Server | null = null;
const conns = new Map<string, Conn>();

export function presenceSnapshot() {
  const list = [...conns.values()];
  const users = new Map<number, { userId: number; email: string; sockets: number; sessions: Set<number>; since: string; lastHeartbeat: number }>();
  for (const c of list) {
    const u = users.get(c.userId) ?? { userId: c.userId, email: c.email, sockets: 0, sessions: new Set<number>(), since: c.connectedAt, lastHeartbeat: 0 };
    u.sockets++;
    u.sessions.add(c.sessionId);
    if (c.connectedAt < u.since) u.since = c.connectedAt;
    u.lastHeartbeat = Math.max(u.lastHeartbeat, c.lastHeartbeat);
    users.set(c.userId, u);
  }
  // signed-in users whose session was used lately count as online even without a live socket (a phone that froze the tab, a "login as" / support-mode session, a page still loading)
  const recent = new Date(Date.now() - ACTIVE_SESSION_MS).toISOString();
  const bySession = getDb()
    .prepare(
      `SELECT s.user_id userId, u.email email, MIN(s.created_at) since, MAX(s.last_seen_at) lastSeen, GROUP_CONCAT(s.id) ids
       FROM user_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ? AND u.status = 'enabled' AND u.deleted_at IS NULL GROUP BY s.user_id`,
    )
    .all(new Date().toISOString(), recent) as { userId: number; email: string; since: string; lastSeen: string; ids: string }[];
  for (const r of bySession) {
    const u = users.get(r.userId);
    const ids = r.ids.split(',').map(Number);
    if (u) ids.forEach((i) => u.sessions.add(i));
    else users.set(r.userId, { userId: r.userId, email: r.email, sockets: 0, sessions: new Set(ids), since: r.since, lastHeartbeat: new Date(r.lastSeen).getTime() });
  }
  const activeSessions = (getDb().prepare("SELECT COUNT(*) c FROM user_sessions WHERE revoked_at IS NULL AND expires_at > ?").get(new Date().toISOString()) as any).c;
  return {
    socketConnections: list.length,
    uniqueOnlineUsers: users.size,
    connectedSessions: new Set(list.map((c) => c.sessionId)).size,
    activeAuthenticatedSessions: activeSessions,
    users: [...users.values()].map((u) => ({ ...u, sessions: [...u.sessions], lastHeartbeat: new Date(u.lastHeartbeat).toISOString() })),
    connections: list.map((c) => ({ ...c, lastHeartbeat: new Date(c.lastHeartbeat).toISOString() })),
  };
}

function broadcastToAdmins() {
  io?.to('super_admins').emit('presence:update', presenceSnapshot());
}

/** Asks every connected browser (except the sender's session) to reload the page. Returns how many connections were asked. */
export function broadcastReload(exceptSessionId?: number): number {
  if (!io) return 0;
  let n = 0;
  for (const c of conns.values()) {
    if (c.sessionId === exceptSessionId) continue;
    io.sockets.sockets.get(c.socketId)?.emit('app:reload');
    n++;
  }
  return n;
}

function disconnectSessions(sessionIds: number[], reason: string) {
  if (!io) return;
  for (const c of [...conns.values()]) {
    if (!sessionIds.includes(c.sessionId)) continue;
    const s = io.sockets.sockets.get(c.socketId);
    s?.emit('session:revoked', { reason });
    s?.disconnect(true);
    conns.delete(c.socketId);
  }
  broadcastToAdmins();
}

export function attachPresence(server: HttpServer) {
  io = new Server(server, { path: '/socket.io', serveClient: false, cors: { origin: false }, pingInterval: 20_000, pingTimeout: 25_000 }); // socket.io's ping/pong detects closed tabs and lost networks
  sessionEvents.onRevoke = (ids, reason) => disconnectSessions(ids, reason);

  io.use((socket, next) => {
    const token = parseCookies(socket.handshake.headers.cookie)[config.sessionCookie];
    const r = resolveSession(token);
    if (!r) return next(new Error('unauthorized'));
    (socket.data as any).userId = r.user.id;
    (socket.data as any).sessionId = r.session.id;
    (socket.data as any).role = r.user.role;
    (socket.data as any).token = token;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const d = socket.data as any;
    const user = getDb().prepare('SELECT email FROM users WHERE id = ?').get(d.userId) as any;
    conns.set(socket.id, {
      socketId: socket.id,
      userId: d.userId,
      sessionId: d.sessionId,
      email: user?.email ?? '',
      connectedAt: new Date().toISOString(),
      lastHeartbeat: Date.now(),
      userAgent: String(socket.handshake.headers['user-agent'] || '').slice(0, 200),
      ip: String(socket.handshake.address || ''),
    });
    if (d.role === 'super_admin') socket.join('super_admins');
    broadcastToAdmins();

    // re-validate the session on every event (revocation / disablement / expiry)
    const stillValid = () => {
      const r = resolveSession(d.token);
      if (!r || r.session.id !== d.sessionId) {
        socket.emit('session:revoked', { reason: 'session_invalid' });
        socket.disconnect(true);
        return null;
      }
      return r;
    };

    socket.on('heartbeat', () => {
      if (!stillValid()) return;
      const c = conns.get(socket.id);
      if (c) c.lastHeartbeat = Date.now();
    });
    socket.on('presence:get', (ack?: (x: unknown) => void) => {
      const r = stillValid();
      if (!r || r.user.role !== 'super_admin') return ack?.({ error: 'forbidden' });
      ack?.(presenceSnapshot());
    });
    socket.on('disconnect', () => {
      conns.delete(socket.id);
      broadcastToAdmins();
    });
  });

  // sweep stale connections and sessions that became invalid
  const timer = setInterval(() => {
    let changed = false;
    for (const c of [...conns.values()]) {
      const s = io!.sockets.sockets.get(c.socketId);
      const sess = getDb()
        .prepare('SELECT s.revoked_at, s.expires_at, u.status FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id = ?')
        .get(c.sessionId) as any;
      const invalid = !sess || sess.revoked_at || new Date(sess.expires_at).getTime() <= Date.now() || sess.status !== 'enabled';
      if (invalid || !s) {
        if (invalid) s?.emit('session:revoked', { reason: 'session_invalid' });
        s?.disconnect(true);
        conns.delete(c.socketId);
        changed = true;
      }
    }
    if (changed) broadcastToAdmins();
  }, 30_000);
  timer.unref();
  // the online list also depends on recently used sessions (no socket event when they appear or go idle): refresh open Users pages every 15 s
  const push = setInterval(() => { if (io?.sockets.adapter.rooms.get('super_admins')?.size) broadcastToAdmins(); }, 15_000);
  push.unref();
  return io;
}

export function closePresence() {
  io?.close();
  io = null;
  conns.clear();
}
