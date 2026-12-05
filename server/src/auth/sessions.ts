import type { Request, Response } from 'express';
import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/util.js';
import { clientIp } from './clientIp.js';
import { getAppSetting } from '../services/settings.js';

export interface SessionUser {
  id: number;
  email: string;
  role: 'super_admin' | 'advisor' | 'user';
  status: 'enabled' | 'disabled';
  must_change_password: number;
  display_name: string | null;
}
export interface SessionRow {
  id: number;
  user_id: number;
  csrf_token: string;
  expires_at: string;
  revoked_at: string | null;
  impersonator_user_id: number | null;
  impersonator_session_id: number | null;
}

/** Hook set by the socket layer so revocations disconnect live sockets. */
export const sessionEvents = {
  onRevoke: (_sessionIds: number[], _reason: string) => {},
};

/** Phone (incl. tablet) or PC, from the User-Agent. */
export function deviceType(ua: string): 'phone' | 'pc' {
  return /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ? 'phone' : 'pc';
}

/** Effective limits of a user: own value when the Super Admin set one, else the global default. */
export function deviceLimits(userId: number) {
  const r = getDb().prepare('SELECT role, max_pcs, max_phones, device_limit_custom FROM users WHERE id = ?').get(userId) as { role: string; max_pcs: number; max_phones: number; device_limit_custom: number } | undefined;
  if (!r) return undefined;
  const g = (k: string) => Math.max(1, Math.floor(Number(getAppSetting(k))) || 1);
  return { role: r.role, custom: !!r.device_limit_custom, max_pcs: r.device_limit_custom ? r.max_pcs : g('default_max_pcs'), max_phones: r.device_limit_custom ? r.max_phones : g('default_max_phones') };
}

/** Keeps the signed-in devices of a normal user within max_pcs / max_phones: the oldest sessions of a type are signed out. Returns the revoked ids. */
export function enforceDeviceLimits(userId: number): number[] {
  const db = getDb();
  const u = deviceLimits(userId);
  if (!u || u.role === 'super_admin') return [];
  const out: number[] = [];
  for (const [type, max] of [['pc', u.max_pcs], ['phone', u.max_phones]] as const) {
    const rows = db
      .prepare("SELECT id FROM user_sessions WHERE user_id = ? AND device_type = ? AND revoked_at IS NULL AND expires_at > ? AND impersonator_user_id IS NULL ORDER BY id DESC")
      .all(userId, type, new Date().toISOString()) as { id: number }[];
    for (const r of rows.slice(Math.max(1, max))) out.push(...revokeSessions({ sessionId: r.id }, 'device_limit'));
  }
  return out;
}

/** Creates a new session (new random id each login = rotation). Cookie and DB expiry use the same TTL. */
export function createSession(req: Request, res: Response, userId: number) {
  const db = getDb();
  const token = randomToken(32);
  const csrf = randomToken(24);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const ttlMs = config.sessionTtlDays * 86_400_000;
  const expires = new Date(Date.now() + ttlMs);
  const info = db
    .prepare(
      `INSERT INTO user_sessions(token_hash, csrf_token, user_id, expires_at, last_seen_at, user_agent, ip, device_type)
       VALUES (?,?,?,?,?,?,?,?)`,
    )
    .run(sha256(token), csrf, userId, expires.toISOString(), new Date().toISOString(), ua, clientIp(req), deviceType(ua));
  enforceDeviceLimits(userId); // the new session is the newest, so the oldest of the same device type are signed out
  res.cookie(config.sessionCookie, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    expires,
    path: '/',
  });
  return { sessionId: Number(info.lastInsertRowid), csrf };
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(config.sessionCookie, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed */
    }
  }
  return out;
}

/** Validates a raw session token: not revoked, not expired, account enabled. DB state is authoritative. */
export function resolveSession(token: string | undefined): { session: SessionRow; user: SessionUser } | null {
  if (!token || token.length > 200) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.id, s.user_id, s.csrf_token, s.expires_at, s.revoked_at, s.last_seen_at, s.impersonator_user_id, s.impersonator_session_id,
              u.id AS uid, u.email, CASE WHEN u.is_advisor=1 THEN 'advisor' ELSE u.role END role, u.status, u.must_change_password, u.display_name
       FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(sha256(token)) as any;
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (row.status !== 'enabled') return null;
  if (!row.last_seen_at || Date.now() - new Date(row.last_seen_at).getTime() > 60_000)
    db.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  return {
    session: { id: row.id, user_id: row.user_id, csrf_token: row.csrf_token, expires_at: row.expires_at, revoked_at: row.revoked_at, impersonator_user_id: row.impersonator_user_id ?? null, impersonator_session_id: row.impersonator_session_id ?? null },
    user: { id: row.uid, email: row.email, role: row.role, status: row.status, must_change_password: row.must_change_password, display_name: row.display_name },
  };
}

export function revokeSessions(where: { sessionId?: number; userId?: number; exceptSessionId?: number }, reason: string): number[] {
  const db = getDb();
  let rows: { id: number }[] = [];
  if (where.sessionId) rows = db.prepare('SELECT id FROM user_sessions WHERE id = ? AND revoked_at IS NULL').all(where.sessionId) as any;
  else if (where.userId)
    rows = db.prepare('SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND id != ?').all(where.userId, where.exceptSessionId ?? -1) as any;
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    const stmt = db.prepare('UPDATE user_sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?');
    const now = new Date().toISOString();
    db.transaction(() => ids.forEach((id) => stmt.run(now, reason, id)))();
    sessionEvents.onRevoke(ids, reason);
  }
  return ids;
}

// ---------------- "login as" (Super Admin impersonation) ----------------
const ADMIN_COOKIE = `${config.sessionCookie}_admin`;
export const IMPERSONATION_TTL_MS = 2 * 3_600_000;
const cookieOpts = (expires: Date) => ({ httpOnly: true, sameSite: 'lax' as const, secure: config.cookieSecure, expires, path: '/' });

/**
 * Starts a short-lived session for `targetId` and keeps the admin's own session token in a second httpOnly cookie
 * so "Return to admin" can restore it. The admin's session is NOT revoked.
 */
export function createImpersonationSession(req: Request, res: Response, targetId: number, admin: { userId: number; sessionId: number; expiresAt: string }) {
  const adminToken = parseCookies(req.headers.cookie)[config.sessionCookie];
  if (!adminToken) throw new Error('no admin session cookie');
  const db = getDb();
  const token = randomToken(32);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + IMPERSONATION_TTL_MS);
  const info = db
    .prepare(
      `INSERT INTO user_sessions(token_hash, csrf_token, user_id, expires_at, last_seen_at, user_agent, ip, impersonator_user_id, impersonator_session_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(sha256(token), csrf, targetId, expires.toISOString(), new Date().toISOString(), String(req.headers['user-agent'] || '').slice(0, 300), clientIp(req), admin.userId, admin.sessionId);
  res.cookie(ADMIN_COOKIE, adminToken, cookieOpts(new Date(admin.expiresAt)));
  res.cookie(config.sessionCookie, token, cookieOpts(expires));
  return { sessionId: Number(info.lastInsertRowid), csrf };
}

/**
 * Session opened from a one-time login link made by the Super Admin (another browser). It is an impersonation session
 * (the admin is recorded, passwords cannot be changed) without an admin session to return to.
 */
export function createLinkSession(req: Request, res: Response, targetId: number, adminUserId: number) {
  const db = getDb();
  const token = randomToken(32);
  const csrf = randomToken(24);
  const expires = new Date(Date.now() + IMPERSONATION_TTL_MS);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const info = db
    .prepare(
      `INSERT INTO user_sessions(token_hash, csrf_token, user_id, expires_at, last_seen_at, user_agent, ip, impersonator_user_id, device_type)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(sha256(token), csrf, targetId, expires.toISOString(), new Date().toISOString(), ua, clientIp(req), adminUserId, deviceType(ua));
  res.cookie(config.sessionCookie, token, cookieOpts(expires));
  return { sessionId: Number(info.lastInsertRowid), csrf };
}

/** Ends an impersonation session and restores the admin's own session cookie. Returns false if this is not an impersonation session or the admin session is gone. */
export function stopImpersonation(req: Request, res: Response): { ok: boolean; adminUserId?: number; targetUserId?: number } {
  const sr = req.sessionRow;
  if (!sr?.impersonator_session_id) return { ok: false };
  const cookies = parseCookies(req.headers.cookie);
  const adminToken = cookies[ADMIN_COOKIE];
  const admin = resolveSession(adminToken);
  revokeSessions({ sessionId: sr.id }, 'impersonation_end');
  res.clearCookie(ADMIN_COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
  if (!admin || admin.session.id !== sr.impersonator_session_id || admin.user.role !== 'super_admin') {
    clearSessionCookie(res); // admin session expired/revoked: they must sign in again
    return { ok: false };
  }
  res.cookie(config.sessionCookie, adminToken, cookieOpts(new Date(admin.session.expires_at)));
  return { ok: true, adminUserId: admin.user.id, targetUserId: sr.user_id };
}
