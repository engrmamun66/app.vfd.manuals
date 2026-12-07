import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, storagePaths } from '../config.js';
import { getDb } from '../db/index.js';
import { ah, badRequest, conflict, intParam, notFound, oneOf, paging, str, bool } from '../lib/http.js';
import { audit, logActivity } from '../lib/audit.js';
import { hashPassword, isValidEmail, normalizeEmail, passwordProblems } from '../auth/password.js';
import { createImpersonationSession, deviceLimits, enforceDeviceLimits, IMPERSONATION_TTL_MS, revokeSessions } from '../auth/sessions.js';
import { getAllAppSettings, getAppSetting, setAppSetting, userLimits } from '../services/settings.js';
import { ensureUserDirs, reconcileStorage, storageUsage } from '../services/storage.js';
import { broadcastReload, presenceSnapshot } from '../services/presence.js';
import { createBackup, listBackups, verifyBackup } from '../services/backup.js';
import { parseJson, randomToken, sha256 } from '../lib/util.js';
import { notifyRecipient, smtpConfig, sendMail } from '../services/mailer.js';
import { renderPdfPage } from '../services/ingestion/pdf.js';

/** Super Admin only (router mounted behind requireSuperAdmin). */
export const adminRouter = Router();

const activeSuperAdmins = () => (getDb().prepare("SELECT COUNT(*) c FROM users WHERE role='super_admin' AND status='enabled'").get() as any).c as number;

const emailSegments = ['all', 'free', 'payment_due', 'pro', 'subscribers', 'online', 'offline', 'long_time_not_logged', 'everyday_login', 'max_10_logins'] as const;
type EmailSegment = (typeof emailSegments)[number];
function emailRecipients(segment: EmailSegment, q = '', selectedIds?: number[]) {
  const db = getDb();
  const now = new Date().toISOString();
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const recent30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const onlineIds = presenceSnapshot().users.map((u) => u.userId);
  const filters: string[] = ["u.deleted_at IS NULL", "u.status = 'enabled'", "u.role = 'user'"];
  const args: unknown[] = [];
  const activeSub = "s.user_id=u.id AND s.status='active' AND s.deleted_at IS NULL AND s.starts_at <= ? AND s.ends_at > ?";
  switch (segment) {
    case 'free':
      filters.push('u.is_advisor = 0', 'NOT EXISTS (SELECT 1 FROM subscriptions s WHERE ' + activeSub + ')', '(u.full_access_until IS NULL OR u.full_access_until <= ?)');
      args.push(now, now, now);
      break;
    case 'payment_due':
      filters.push(`EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id=u.id AND s.status='active' AND s.deleted_at IS NULL AND s.starts_at <= ? AND s.ends_at > ? AND s.ends_at <= ?)`);
      args.push(now, now, due);
      break;
    case 'pro':
      filters.push(`(u.is_advisor=1 OR u.full_access_until > ? OR EXISTS (SELECT 1 FROM subscriptions s WHERE ${activeSub}))`);
      args.push(now, now, now);
      break;
    case 'subscribers':
      filters.push(`EXISTS (SELECT 1 FROM subscriptions s WHERE ${activeSub})`);
      args.push(now, now);
      break;
    case 'online':
    case 'offline':
      if (!onlineIds.length) filters.push(segment === 'online' ? '0=1' : '1=1');
      else { filters.push(`u.id ${segment === 'online' ? 'IN' : 'NOT IN'} (${onlineIds.map(() => '?').join(',')})`); args.push(...onlineIds); }
      break;
    case 'long_time_not_logged':
      filters.push('(u.last_login_at IS NULL OR u.last_login_at <= ?)'); args.push(recent30); break;
    case 'everyday_login':
      filters.push(`u.id IN (SELECT user_id FROM user_activity_logs WHERE event_type='login' AND created_at >= date('now','-6 days') GROUP BY user_id HAVING COUNT(DISTINCT date(created_at)) = 7)`);
      break;
    case 'max_10_logins':
      filters.push('u.login_count <= 10'); break;
  }
  if (selectedIds) {
    if (!selectedIds.length) return [];
    filters.push(`u.id IN (${selectedIds.map(() => '?').join(',')})`);
    args.push(...selectedIds);
  }
  if (q) { filters.push('(u.email LIKE ? OR u.display_name LIKE ? OR u.company LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  return db.prepare(`SELECT u.id, u.email, u.display_name, u.company, u.last_login_at, u.login_count,
      (SELECT MAX(s.ends_at) FROM subscriptions s WHERE s.user_id=u.id AND s.status='active' AND s.deleted_at IS NULL) subscription_end_date
    FROM users u WHERE ${filters.join(' AND ')} ORDER BY u.id`).all(...args) as { id: number; email: string; display_name: string | null; company: string | null; last_login_at: string | null; login_count: number; subscription_end_date: string | null }[];
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function brandedCampaignHtml(body: string) {
  const paragraphs = escapeHtml(body).split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px;line-height:1.6">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#f4f6f8;font:15px Arial,sans-serif;color:#20252b"><div style="max-width:620px;margin:24px auto;background:#fff;border:1px solid #e2e6ea;border-radius:10px;overflow:hidden"><div style="padding:20px 24px;border-bottom:1px solid #e2e6ea"><img src="cid:vfd-logo" alt="VFD Knowledge Hub" width="42" height="42" style="vertical-align:middle;margin-right:12px"><b style="font-size:18px">VFD Knowledge Hub</b></div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:26px 24px">${paragraphs}</td></tr></table><footer style="padding:18px 24px;background:#f8f9fa;border-top:1px solid #e2e6ea;color:#66717c;font-size:12px;line-height:1.6"><img src="cid:neta-logo" alt="NETA" width="34" height="34" style="vertical-align:middle;margin-right:8px"><span>Powered by NETA · Nur Engineering Technology &amp; Automation</span><br>This message was sent to you because you have an account with VFD Knowledge Hub. Delivery status is recorded for administration; opens and clicks are not tracked.</footer></div></body></html>`;
}

// ---------------- users ----------------
adminRouter.get(
  '/users',
  ah(async (req, res) => {
    const db = getDb();
    const q = req.query as any;
    const where = ['u.deleted_at IS NULL'];
    const args: unknown[] = [];
    const now = new Date().toISOString();
    if (q.q) (where.push('(u.email LIKE ? OR u.display_name LIKE ? OR u.company LIKE ?)'), args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`));
    if (q.status) (where.push('u.status = ?'), args.push(String(q.status)));
    if (q.role === 'advisor') where.push('u.is_advisor = 1');
    else if (q.role) (where.push('u.role = ?'), args.push(String(q.role)));
    const online = oneOf(q.online, 'online', ['all', 'online', 'offline'] as const, 'all');
    if (online !== 'all') {
      const onlineIds = presenceSnapshot().users.map((u) => u.userId);
      if (!onlineIds.length) where.push(online === 'online' ? '0=1' : '1=1');
      else {
        where.push(`u.id ${online === 'online' ? 'IN' : 'NOT IN'} (${onlineIds.map(() => '?').join(',')})`);
        args.push(...onlineIds);
      }
    }
    const access = oneOf(q.access, 'access', ['all', 'free', 'subscribed'] as const, 'all');
    if (access !== 'all') {
      const activeSubscription = "s.user_id=u.id AND s.status='active' AND s.deleted_at IS NULL AND s.starts_at <= ? AND s.ends_at > ?";
      where.push(access === 'subscribed'
        ? `EXISTS (SELECT 1 FROM subscriptions s WHERE ${activeSubscription})`
        : `NOT EXISTS (SELECT 1 FROM subscriptions s WHERE ${activeSubscription})`);
      args.push(now, now);
    }
    const rows = db
      .prepare(
        `SELECT u.id, u.email, u.display_name, CASE WHEN u.is_advisor=1 THEN 'advisor' ELSE u.role END role, u.status, u.phone, u.company, u.designation, u.created_at, u.last_login_at, u.login_count, u.must_change_password, u.full_access_until,
           (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at > ?) active_sessions,
           EXISTS (SELECT 1 FROM subscriptions sub WHERE sub.user_id=u.id AND sub.status='active' AND sub.deleted_at IS NULL AND sub.starts_at <= ? AND sub.ends_at > ?) has_active_subscription,
           (SELECT COUNT(*) FROM research_annotations a WHERE a.user_id=u.id) annotations_total,
           (SELECT COUNT(*) FROM research_annotations a WHERE a.user_id=u.id AND a.comment_text IS NOT NULL AND a.deletion_status='active') comments_active,
           (SELECT COUNT(*) FROM research_annotations a WHERE a.user_id=u.id AND a.deletion_status='trashed') annotations_trashed,
           (SELECT COUNT(*) FROM research_annotations a WHERE a.user_id=u.id AND a.highlight_color IS NOT NULL AND a.deletion_status='active') highlights,
           (SELECT COUNT(*) FROM research_bookmarks b WHERE b.user_id=u.id) bookmarks,
           (SELECT COUNT(*) FROM research_bookmark_folders f WHERE f.user_id=u.id) folders,
           (SELECT COUNT(*) FROM user_uploads up WHERE up.user_id=u.id AND up.purged_at IS NULL) files,
           (SELECT COALESCE(SUM(size_bytes + thumbnail_bytes),0) FROM user_uploads up WHERE up.user_id=u.id AND up.purged_at IS NULL) storage_bytes
         FROM users u WHERE ${where.join(' AND ')} ORDER BY (u.role = 'super_admin') DESC, (u.role = 'super_admin' AND u.status = 'enabled') DESC, u.id`,
      )
      .all(now, now, now, ...args) as any[];
    const sortKey = String(q.sort || '');
    if (['storage_bytes', 'last_login_at', 'created_at', 'files', 'comments_active'].includes(sortKey)) rows.sort((a, b) => (b[sortKey] ?? '') > (a[sortKey] ?? '') ? 1 : -1);
    rows.sort((a, b) => Number(b.role === 'super_admin') - Number(a.role === 'super_admin')); // Super Admins always first (stable, keeps the chosen order inside each group)
    res.json(rows.map((r) => ({ ...r, quota_bytes: userLimits(r.id).quotaBytes })));
  }),
);

adminRouter.get(
  '/users/summary',
  ah(async (_req, res) => {
    const db = getDb();
    const now = new Date().toISOString();
    const subscriptionCutoff = new Date(Date.now() + 3_600_000).toISOString();
    res.json({
      total: (db.prepare('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL').get() as any).c,
      enabled: (db.prepare("SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL AND status='enabled'").get() as any).c,
      disabled: (db.prepare("SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL AND status='disabled'").get() as any).c,
      premiumUsers: (db.prepare(`SELECT COUNT(*) c FROM users u WHERE u.deleted_at IS NULL AND u.status='enabled' AND (
        u.role='super_admin' OR u.is_advisor=1 OR u.full_access_until > ? OR EXISTS (
          SELECT 1 FROM subscriptions s WHERE s.user_id=u.id AND s.status='active' AND s.deleted_at IS NULL AND s.ends_at > ? AND s.starts_at <= ?
        )
      )`).get(now, now, subscriptionCutoff) as any).c,
      subscribedUsers: (db.prepare(`SELECT COUNT(DISTINCT s.user_id) c FROM subscriptions s JOIN users u ON u.id=s.user_id
        WHERE u.deleted_at IS NULL AND u.status='enabled' AND s.status='active' AND s.deleted_at IS NULL AND s.ends_at > ? AND s.starts_at <= ?`)
        .get(now, subscriptionCutoff) as any).c,
      neverLoggedIn: (db.prepare('SELECT COUNT(*) c FROM users WHERE deleted_at IS NULL AND last_login_at IS NULL').get() as any).c,
      recentRegistrations: db.prepare('SELECT id, email, created_at FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 10').all(),
      activeSessions: (db.prepare('SELECT COUNT(*) c FROM user_sessions WHERE revoked_at IS NULL AND expires_at > ?').get(now) as any).c,
      lastLogins: db.prepare('SELECT id, email, last_login_at FROM users WHERE deleted_at IS NULL AND last_login_at IS NOT NULL ORDER BY last_login_at DESC LIMIT 10').all(),
      presence: presenceSnapshot(),
    });
  }),
);

adminRouter.get('/email-campaigns/recipients', ah(async (req, res) => {
  const segment = oneOf(req.query.segment, 'segment', emailSegments, 'all');
  const q = str(req.query.q, 'search', { max: 100 }) ?? '';
  res.json(emailRecipients(segment, q));
}));

adminRouter.get('/email-campaigns', ah(async (_req, res) => {
  const db = getDb();
  const campaigns = db.prepare(`SELECT c.*, u.email created_by_email,
      (SELECT COUNT(*) FROM email_campaign_recipients r WHERE r.campaign_id=c.id AND r.status='sent') delivered,
      (SELECT COUNT(*) FROM email_campaign_recipients r WHERE r.campaign_id=c.id AND r.status='failed') failed
    FROM email_campaigns c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.id DESC LIMIT 50`).all();
  const policy = db.prepare('SELECT version, policy_text, created_at FROM email_tracking_policy WHERE id=1').get();
  res.json({ campaigns, policy });
}));

adminRouter.post('/email-campaigns', ah(async (req, res) => {
  const db = getDb();
  if (!smtpConfig().configured) throw badRequest('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM in .env first.');
  const templateKey = oneOf(req.body.templateKey, 'templateKey', ['thanks', 'request_pro', 'payment_due', 'subscriber_thanks', 'price_change', 'custom'] as const);
  const segment = oneOf(req.body.segment, 'segment', emailSegments);
  const subject = str(req.body.subject, 'subject', { required: true, max: 200 })!;
  const body = str(req.body.body, 'body', { required: true, max: 10000 })!;
  const mode = oneOf(req.body.mode, 'mode', ['selected', 'segment'] as const);
  let recipients: ReturnType<typeof emailRecipients>;
  if (mode === 'selected') {
    if (!Array.isArray(req.body.userIds) || req.body.userIds.length === 0 || req.body.userIds.length > 500) throw badRequest('Select between 1 and 500 users');
    const ids: number[] = [...new Set<number>((req.body.userIds as unknown[]).map((v) => intParam(v, 'userId', { required: true, min: 1 })!))];
    recipients = emailRecipients(segment, '', ids);
    if (recipients.length !== ids.length) throw badRequest('One or more selected users are no longer eligible for this recipient group. Refresh the list and select users again.');
  } else {
    recipients = emailRecipients(segment, str(req.body.q, 'search', { max: 100 }) ?? '');
  }
  if (!recipients.length) throw badRequest('There are no eligible recipients in this group');
  const now = new Date().toISOString();
  const campaignId = Number(db.prepare('INSERT INTO email_campaigns(created_by,template_key,segment,subject,body_text,recipient_count) VALUES (?,?,?,?,?,?)').run(req.user!.id, templateKey, segment, subject, body, recipients.length).lastInsertRowid);
  const insertRecipient = db.prepare("INSERT INTO email_campaign_recipients(campaign_id,user_id,email,status) VALUES (?,?,?,'pending')");
  const recipientRows = recipients.map((u) => ({ ...u, id: Number(insertRecipient.run(campaignId, u.id, u.email).lastInsertRowid), userId: u.id }));
  const personalize = (value: string, r: (typeof recipients)[number]) => value
    .replace(/\{\{\s*name\s*\}\}/gi, r.display_name?.trim() || r.email)
    .replace(/\{\{\s*subscription_end_date\s*\}\}/gi, r.subscription_end_date ? new Date(r.subscription_end_date).toLocaleDateString('en-GB', { timeZone: 'UTC' }) : 'your subscription end date');
  const attachments = [
    { filename: 'vfd-logo.svg', path: path.join(config.root, 'client', 'public', 'favicon.svg'), cid: 'vfd-logo' },
    { filename: 'neta-logo.jpg', path: path.join(config.root, 'client', 'public', 'neta-logo.jpg'), cid: 'neta-logo' },
  ];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < recipientRows.length; i += 5) {
    await Promise.all(recipientRows.slice(i, i + 5).map(async (r) => {
      try {
        const personalizedSubject = personalize(subject, r);
        const personalizedBody = personalize(body, r);
        const text = `${personalizedBody}\n\nPowered by NETA — Nur Engineering Technology & Automation\nThis message was sent to you because you have a VFD Knowledge Hub account. Delivery status is recorded for administration; opens and clicks are not tracked.`;
        await sendMail(r.email, personalizedSubject, text, brandedCampaignHtml(personalizedBody), attachments);
        db.prepare("UPDATE email_campaign_recipients SET status='sent', sent_at=? WHERE id=?").run(new Date().toISOString(), r.id);
        sent++;
      } catch (e) {
        db.prepare("UPDATE email_campaign_recipients SET status='failed', error=? WHERE id=?").run(String((e as Error)?.message ?? e).slice(0, 500), r.id);
        failed++;
      }
    }));
  }
  db.prepare('UPDATE email_campaigns SET sent_count=?, failed_count=? WHERE id=?').run(sent, failed, campaignId);
  logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_email_campaign_send', entityType: 'email_campaign', entityId: campaignId, meta: { templateKey, segment, requested: recipientRows.length, sent, failed } });
  res.json({ campaignId, requested: recipientRows.length, sent, failed, createdAt: now });
}));

adminRouter.get('/users/full-access-bulk', ah(async (_req, res) => {
  res.json({ days: getAppSetting<number>('bulk_full_access_days') });
}));

adminRouter.post(
  '/users/full-access-bulk',
  ah(async (req, res) => {
    const db = getDb();
    const days = intParam(req.body.days, 'days', { required: true, min: 0, max: 36500 })!;
    const all = bool(req.body.all);
    let where = 'deleted_at IS NULL';
    let args: unknown[] = [];
    if (!all) {
      if (!Array.isArray(req.body.userIds) || req.body.userIds.length === 0) throw badRequest('Select at least one user');
      const ids = [...new Set(req.body.userIds.map((id: unknown) => intParam(id, 'userId', { required: true, min: 1 })!))];
      where += ` AND id IN (${ids.map(() => '?').join(',')})`;
      args = ids;
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const accounts = db.prepare(`SELECT id, created_at FROM users WHERE ${where}`).all(...args) as { id: number; created_at: string }[];
    const update = db.prepare('UPDATE users SET full_access_until = ?, updated_at = ? WHERE id = ?');
    const apply = db.transaction(() => {
      for (const account of accounts) {
        const registeredAt = new Date(account.created_at).getTime();
        const elapsedDays = Number.isFinite(registeredAt) ? Math.max(0, Math.floor((now.getTime() - registeredAt) / 86_400_000)) : days;
        const remainingDays = Math.max(0, days - elapsedDays);
        const fullAccessUntil = remainingDays > 0 ? new Date(now.getTime() + remainingDays * 86_400_000).toISOString() : null;
        update.run(fullAccessUntil, nowIso, account.id);
      }
    });
    apply();
    const updated = accounts.length;
    setAppSetting('bulk_full_access_days', days, req.user!.id);
    logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_bulk_full_access', entityType: 'user', meta: { days, all, updated } });
    res.json({ updated });
  }),
);

adminRouter.get(
  '/users/:id',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const u = db.prepare("SELECT id, email, display_name, CASE WHEN is_advisor=1 THEN 'advisor' ELSE role END role, status, phone, company, designation, created_at, updated_at, last_login_at, login_count, failed_login_count, must_change_password, full_access_until FROM users WHERE id = ?").get(id) as any;
    if (!u) throw notFound('User not found');
    const dl = deviceLimits(id)!;
    const lim = userLimits(id);
    const usage = storageUsage(id);
    res.json({
      ...u,
      max_pcs: dl.max_pcs,
      max_phones: dl.max_phones,
      device_limit_custom: dl.custom,
      limits: lim,
      storage: { ...usage, remaining: Math.max(0, lim.quotaBytes - usage.total), percent: +((usage.total / lim.quotaBytes) * 100).toFixed(2) },
      sessions: db.prepare('SELECT id, created_at, expires_at, last_seen_at, user_agent, ip, revoked_at, revoke_reason, device_type FROM user_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
      loginHistory: db.prepare('SELECT success, reason, ip, user_agent, created_at FROM user_login_history WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(id),
      // counts only — private content itself is not exposed here
      counts: db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM research_annotations WHERE user_id=@id) annotations,
                  (SELECT COUNT(*) FROM research_annotations WHERE user_id=@id AND visibility='public') public_annotations,
                  (SELECT COUNT(*) FROM research_bookmarks WHERE user_id=@id) bookmarks,
                  (SELECT COUNT(*) FROM research_bookmark_folders WHERE user_id=@id) folders`,
        )
        .get({ id }),
      presence: presenceSnapshot().connections.filter((c) => c.userId === id),
    });
  }),
);

adminRouter.get(
  '/users/:id/storage/reconcile',
  ah(async (req, res) => {
    const id = intParam(req.params.id, 'id', { required: true })!;
    if (!getDb().prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound();
    res.json({ metadata: storageUsage(id), filesystem: reconcileStorage(id) });
  }),
);

adminRouter.post(
  '/users',
  ah(async (req, res) => {
    const db = getDb();
    const emailRaw = str(req.body.email, 'email', { required: true, max: 254 })!;
    const email = normalizeEmail(emailRaw);
    if (!isValidEmail(email)) throw badRequest('Invalid email');
    const selectedRole = oneOf(req.body.role, 'role', ['user', 'advisor', 'super_admin'] as const, 'user');
    const role = selectedRole === 'super_admin' ? 'super_admin' : 'user';
    const advisor = selectedRole === 'advisor' ? 1 : 0;
    const pw = String(req.body.password || '');
    const problems = passwordProblems(pw, email);
    if (problems.length) throw badRequest(problems.join(' '));
    if (db.prepare('SELECT 1 FROM users WHERE email_normalized = ?').get(email)) throw conflict('A user with this email already exists');
    // only one Super Admin is active at a time: a new one starts inactive and has to be activated explicitly
    const startStatus = role === 'super_admin' && activeSuperAdmins() > 0 ? 'disabled' : 'enabled';
    const id = Number(
      db
        .prepare("INSERT INTO users(email, email_normalized, password_hash, role, status, must_change_password, display_name, company, designation, phone, is_advisor) VALUES (?,?,?,?, ?, 1, ?,?,?,?,?)")
        .run(emailRaw, email, await hashPassword(pw), role, startStatus, str(req.body.displayName, 'Full name', { required: true, max: 100 })!, str(req.body.company, 'company', { max: 150 }), str(req.body.designation, 'designation', { max: 150 }), str(req.body.phone, 'phone', { max: 30 }), advisor).lastInsertRowid,
    );
    ensureUserDirs(id);
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_create_user', entityType: 'user', entityId: id, meta: { role: selectedRole } });
    res.status(201).json({ id });
  }),
);

adminRouter.patch(
  '/users/:id',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    if (!u) throw notFound();
    const previousRole = u.is_advisor ? 'advisor' : u.role;
    const reason = str(req.body.reason, 'reason', { max: 500 });
    const changes: Record<string, unknown> = {};
    if (req.body.status !== undefined) changes.status = oneOf(req.body.status, 'status', ['enabled', 'disabled'] as const);
    let nextRole: 'user' | 'advisor' | 'super_admin' | undefined;
    if (req.body.role !== undefined) {
      nextRole = oneOf(req.body.role, 'role', ['user', 'advisor', 'super_admin'] as const);
      changes.role = nextRole === 'super_admin' ? 'super_admin' : 'user';
      changes.is_advisor = nextRole === 'advisor' ? 1 : 0;
    }
    if (req.body.displayName !== undefined) changes.display_name = str(req.body.displayName, 'displayName', { max: 100 });
    // devices signed in at the same time (1-20 each)
    if (req.body.maxPcs !== undefined) { changes.max_pcs = intParam(req.body.maxPcs, 'maxPcs', { required: true, min: 1, max: 20 }); changes.device_limit_custom = 1; }
    if (req.body.maxPhones !== undefined) { changes.max_phones = intParam(req.body.maxPhones, 'maxPhones', { required: true, min: 1, max: 20 }); changes.device_limit_custom = 1; }
    if (req.body.useDefaultDeviceLimits === true) changes.device_limit_custom = 0; // back to the global default
    // free full-access end date (null / empty = none)
    if (req.body.fullAccessUntil !== undefined) {
      const raw = req.body.fullAccessUntil;
      if (raw === null || raw === '') changes.full_access_until = null;
      else {
        const d = new Date(String(raw));
        if (Number.isNaN(d.getTime())) throw badRequest('Invalid full-access date');
        changes.full_access_until = d.toISOString();
      }
    }
    // promoting someone to Super Admin does not make a second active Super Admin: the account stays inactive until it is activated
    if (nextRole === 'super_admin' && previousRole !== 'super_admin' && changes.status === undefined && u.status === 'enabled' && activeSuperAdmins() > 0) changes.status = 'disabled';
    const losingAdmin = previousRole === 'super_admin' && u.status === 'enabled' && (changes.status === 'disabled' || (nextRole !== undefined && nextRole !== 'super_admin'));
    if (losingAdmin && activeSuperAdmins() <= 1) throw conflict('This is the last active Super Admin. Create or enable another Super Admin first.');
    if (!Object.keys(changes).length) throw badRequest('Nothing to update');
    db.prepare(`UPDATE users SET ${Object.keys(changes).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(changes), new Date().toISOString(), id);
    // only one Super Admin is active: activating one deactivates every other Super Admin (their sessions end at once)
    const deactivated: number[] = [];
    if (changes.status === 'enabled' && (changes.role ?? u.role) === 'super_admin') {
      for (const o of db.prepare("SELECT id FROM users WHERE role = 'super_admin' AND status = 'enabled' AND id <> ?").all(id) as { id: number }[]) {
        db.prepare("UPDATE users SET status = 'disabled', updated_at = ? WHERE id = ?").run(new Date().toISOString(), o.id);
        revokeSessions({ userId: o.id }, 'superadmin_deactivated');
        logActivity({ userId: o.id, actorUserId: req.user!.id, event: 'admin_disable_account', entityType: 'user', entityId: o.id, meta: { reason: 'another Super Admin was activated' } });
        deactivated.push(o.id);
      }
    }
    let revoked: number[] = [];
    if (changes.status === 'disabled') revoked = revokeSessions({ userId: id }, 'account_disabled');
    else if (nextRole !== undefined && nextRole !== previousRole) revoked = revokeSessions({ userId: id }, 'role_changed'); // privilege change requires a new session
    else if (changes.device_limit_custom !== undefined) revoked = enforceDeviceLimits(id); // lowered limit: oldest extra sessions end
    for (const k of Object.keys(changes))
      logActivity({
        userId: id,
        actorUserId: req.user!.id,
        event: k === 'status' ? (changes.status === 'disabled' ? 'admin_disable_account' : 'admin_enable_account') : k === 'role' || k === 'is_advisor' ? 'admin_role_change' : 'admin_profile_change',
        entityType: 'user',
        entityId: id,
        meta: { from: k === 'role' || k === 'is_advisor' ? previousRole : u[k === 'display_name' ? 'display_name' : k], to: nextRole ?? changes[k], reason, revokedSessions: revoked.length },
      });
    res.json({ ok: true, revokedSessions: revoked.length, deactivatedSuperAdmins: deactivated });
  }),
);

/**
 * Delete an account (any user, Super Admins included) after the client's confirmation window.
 * The account is anonymised and its private content is removed; payments, subscriptions, audit entries and authored
 * content stay (they point at the id), so records and reports remain consistent.
 */
adminRouter.post(
  '/users/:id/delete',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    if (req.body?.confirm !== true) throw badRequest('Deleting an account has to be confirmed.');
    if (id === req.user!.id) throw conflict('You cannot delete the account you are signed in with.');
    const u = db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (!u) throw notFound('User not found');
    if (u.role === 'super_admin' && u.status === 'enabled' && activeSuperAdmins() <= 1) throw conflict('This is the last active Super Admin. Activate another Super Admin first.');
    const now = new Date().toISOString();
    const dead = `deleted-${id}@deleted.invalid`;
    db.transaction(() => {
      const bm = "SELECT id FROM research_bookmarks WHERE user_id = ?";
      db.prepare(`DELETE FROM research_bookmark_tag_relations WHERE bookmark_id IN (${bm})`).run(id);
      db.prepare('DELETE FROM research_bookmark_history WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM research_bookmarks WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM research_bookmark_folders WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM research_bookmark_tags WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM parameter_user_categories WHERE user_category_id IN (SELECT id FROM user_categories WHERE user_id = ?)').run(id);
      db.prepare('DELETE FROM user_categories WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(id);
      // their notes disappear for everyone (trashed, not erased)
      db.prepare("UPDATE research_annotations SET deletion_status = 'trashed', deleted_at = ?, deleted_by_user_id = ? WHERE user_id = ? AND deletion_status = 'active'").run(now, req.user!.id, id);
      db.prepare("UPDATE users SET email = ?, email_normalized = ?, display_name = 'Deleted user', phone = NULL, company = NULL, designation = NULL, password_hash = ?, status = 'disabled', must_change_password = 0, google_sub = NULL, full_access_until = NULL, is_advisor = 0, locked_until = NULL, deleted_at = ?, updated_at = ? WHERE id = ?")
        .run(dead, dead, 'deleted-account-no-login', now, now, id);
      // sessions of this account, and sessions in which it was "logged in as" someone else
      db.prepare("UPDATE user_sessions SET revoked_at = ?, revoke_reason = 'account_deleted' WHERE (user_id = ? OR impersonator_user_id = ?) AND revoked_at IS NULL").run(now, id, id);
    })();
    revokeSessions({ userId: id }, 'account_deleted'); // also closes live connections
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_delete_user', entityType: 'user', entityId: id, meta: { email: u.email, role: u.role } });
    res.json({ ok: true });
  }),
);

adminRouter.post(
  '/users/:id/reset-password',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const u = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id) as any;
    if (!u) throw notFound();
    // explicit password chosen by the Super Admin (validated like any password), or a generated one-time temporary password
    const chosen = typeof req.body?.password === 'string' && req.body.password !== '' ? req.body.password : null;
    if (chosen) {
      const problems = passwordProblems(chosen, u.email);
      if (problems.length) throw badRequest(problems.join(' '));
    }
    const mustChange = chosen ? req.body.mustChange !== false : true;
    const temp = chosen ?? crypto.randomBytes(9).toString('base64url') + 'a1!';
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = ?, failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?').run(await hashPassword(temp), mustChange ? 1 : 0, new Date().toISOString(), id);
    revokeSessions({ userId: id }, 'admin_password_reset');
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_password_reset', entityType: 'user', entityId: id, meta: { chosenByAdmin: !!chosen, mustChange } });
    if (chosen) return res.json({ ok: true, mustChangePassword: mustChange, note: 'Password set. All sessions of this user were ended.' });
    res.json({ temporaryPassword: temp, note: 'Share this securely. It is not stored in plain text and will not be shown again.' });
  }),
);

// "Login as": Super Admin opens a short session as another user (their own session stays alive for "Return to admin")
adminRouter.post(
  '/users/:id/impersonate',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const u = db.prepare('SELECT id, email, role, status FROM users WHERE id = ?').get(id) as any;
    if (!u) throw notFound();
    if (id === req.user!.id) throw badRequest('You are already signed in as this user.');
    if (u.role === 'super_admin') throw badRequest('Cannot sign in as another Super Admin.');
    if (u.status !== 'enabled') throw badRequest('This account is disabled. Enable it first.');
    if (req.sessionRow!.impersonator_user_id) throw badRequest('Already inside an impersonated session.');
    const s = createImpersonationSession(req, res, id, { userId: req.user!.id, sessionId: req.sessionRow!.id, expiresAt: req.sessionRow!.expires_at });
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'impersonation_start', entityType: 'session', entityId: s.sessionId, meta: { ttlMinutes: IMPERSONATION_TTL_MS / 60000 } });
    res.json({ ok: true, email: u.email, expiresInMinutes: IMPERSONATION_TTL_MS / 60000 });
  }),
);

/** One-time login link (30 minutes) to open the app as this user in another browser. Returns the key; the page builds the URL. */
adminRouter.post(
  '/users/:id/login-link',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const u = db.prepare('SELECT id, email, role, status FROM users WHERE id = ?').get(id) as any;
    if (!u) throw notFound();
    if (id === req.user!.id) throw badRequest('You are already signed in as this user.');
    if (u.role === 'super_admin') throw badRequest('Cannot sign in as another Super Admin.');
    if (u.status !== 'enabled') throw badRequest('This account is disabled. Enable it first.');
    const key = randomToken(32);
    const expires = new Date(Date.now() + 30 * 60_000);
    db.prepare('INSERT INTO login_links(key_hash, user_id, created_by_user_id, expires_at) VALUES (?,?,?,?)').run(sha256(key), id, req.user!.id, expires.toISOString());
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_login_link_create', entityType: 'user', entityId: id, meta: { minutes: 30 } });
    res.json({ key, expiresAt: expires.toISOString(), minutes: 30 });
  }),
);

adminRouter.put(
  '/users/:id/limits',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound();
    const prev = userLimits(id);
    const q = intParam(req.body.quotaBytes, 'quotaBytes', { min: 0 });
    const f = intParam(req.body.maxFileBytes, 'maxFileBytes', { min: 1024 });
    const a = intParam(req.body.maxAttachmentsPerComment, 'maxAttachmentsPerComment', { min: 0, max: 100 });
    db.prepare(
      `INSERT INTO user_storage_limits(user_id, quota_bytes, max_file_bytes, max_attachments_per_comment, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET quota_bytes=excluded.quota_bytes, max_file_bytes=excluded.max_file_bytes, max_attachments_per_comment=excluded.max_attachments_per_comment, updated_at=excluded.updated_at`,
    ).run(id, q, f, a, new Date().toISOString());
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_quota_change', entityType: 'user', entityId: id, meta: { from: prev, to: userLimits(id) } });
    res.json(userLimits(id));
  }),
);

/** Remote logout: one session, or all sessions of a user. */
adminRouter.post(
  '/sessions/:id/revoke',
  ah(async (req, res) => {
    const db = getDb();
    const sid = intParam(req.params.id, 'id', { required: true })!;
    const s = db.prepare('SELECT s.id, s.user_id, u.role FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id = ?').get(sid) as any;
    if (!s) throw notFound('Session not found');
    if (s.id === req.sessionRow!.id) throw badRequest('Use Logout to end your own current session');
    const ids = revokeSessions({ sessionId: sid }, 'admin_remote_logout');
    logActivity({ userId: s.user_id, actorUserId: req.user!.id, event: 'admin_remote_logout', entityType: 'session', entityId: sid, meta: { reason: str(req.body?.reason, 'reason', { max: 500 }), revoked: ids.length } });
    res.json({ revoked: ids.length });
  }),
);
/** Makes every browser of every signed-in user reload the page (not the Super Admin's own session). */
adminRouter.post(
  '/users/reload-all',
  ah(async (req, res) => {
    const asked = broadcastReload(req.sessionRow!.id);
    logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_reload_users', meta: { connections: asked } });
    res.json({ ok: true, connections: asked });
  }),
);
adminRouter.post(
  '/users/:id/revoke-all',
  ah(async (req, res) => {
    const id = intParam(req.params.id, 'id', { required: true })!;
    if (!getDb().prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound();
    const ids = revokeSessions({ userId: id, exceptSessionId: id === req.user!.id ? req.sessionRow!.id : undefined }, 'admin_remote_logout_all');
    logActivity({ userId: id, actorUserId: req.user!.id, event: 'admin_revoke_all_sessions', entityType: 'user', entityId: id, meta: { reason: str(req.body?.reason, 'reason', { max: 500 }), revoked: ids.length } });
    res.json({ revoked: ids.length });
  }),
);

adminRouter.get('/presence', ah(async (_req, res) => res.json(presenceSnapshot())));

// ---------------- logs ----------------
adminRouter.get(
  '/activity',
  ah(async (req, res) => {
    const db = getDb();
    const q = req.query as any;
    const { limit, offset } = paging(q, 100, 1000);
    const where = ['1=1'];
    const args: unknown[] = [];
    if (q.user) (where.push('(l.user_id = ? OR l.actor_user_id = ?)'), args.push(Number(q.user), Number(q.user)));
    if (q.event) (where.push('l.event_type LIKE ?'), args.push(`%${q.event}%`));
    if (q.from) (where.push('l.created_at >= ?'), args.push(String(q.from)));
    const total = (db.prepare(`SELECT COUNT(*) c FROM user_activity_logs l WHERE ${where.join(' AND ')}`).get(...args) as any).c;
    const rows = db
      .prepare(
        `SELECT l.*, u.email user_email, a.email actor_email FROM user_activity_logs l LEFT JOIN users u ON u.id=l.user_id LEFT JOIN users a ON a.id=l.actor_user_id
         WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...args, limit, offset)
      .map((r: any) => ({ ...r, metadata: parseJson(r.metadata_json, null), metadata_json: undefined }));
    res.json({ total, rows });
  }),
);

adminRouter.get(
  '/audit',
  ah(async (req, res) => {
    const db = getDb();
    const q = req.query as any;
    const { limit, offset } = paging(q, 100, 1000);
    const where = ['1=1'];
    const args: unknown[] = [];
    if (q.entityType) (where.push('entity_type = ?'), args.push(String(q.entityType)));
    if (q.entityId) (where.push('entity_id = ?'), args.push(Number(q.entityId)));
    if (q.job) (where.push('import_job_id = ?'), args.push(Number(q.job)));
    const total = (db.prepare(`SELECT COUNT(*) c FROM audit_log WHERE ${where.join(' AND ')}`).get(...args) as any).c;
    res.json({ total, rows: db.prepare(`SELECT * FROM audit_log WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset) });
  }),
);

// ---------------- app settings ----------------
adminRouter.get('/settings', ah(async (_req, res) => res.json(getAllAppSettings())));
adminRouter.patch(
  '/settings',
  ah(async (req, res) => {
    const allowed: Record<string, (v: unknown) => unknown> = {
      default_max_pcs: (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 20) throw badRequest('PC limit must be 1-20'); return n; },
      default_max_phones: (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 20) throw badRequest('Phone limit must be 1-20'); return n; },
      manual_page_cache_days: (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 365) throw badRequest('Manual page cache duration must be 0-365 days'); return n; },
      registration_enabled: (v) => !!v,
      registration_otp_enabled: (v) => !!v,
      google_login_enabled: (v) => !!v,
      notify_email: (v) => {
        const t = String(v ?? '').trim();
        if (t && !isValidEmail(normalizeEmail(t))) throw badRequest('That e-mail address looks invalid.');
        return t;
      },
      notify_on_register: (v) => !!v,
      notify_on_payment: (v) => !!v,
      notify_on_message: (v) => !!v,
      notify_on_subscription: (v) => !!v,
      google_client_id: (v) => {
        const t = String(v ?? '').trim();
        if (t && !/^[A-Za-z0-9._-]{10,200}$/.test(t)) throw badRequest('That does not look like a Google client ID (it ends with .apps.googleusercontent.com).');
        return t;
      },
      app_title: (v) => str(v, 'app_title', { required: true, max: 150 }),
      default_language: (v) => oneOf(v, 'default_language', ['en', 'bn'] as const),
      default_model_aliases: (v) => {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) throw badRequest('default_model_aliases must be an object');
        const out: Record<string, string> = {};
        for (const [k, a] of Object.entries(v)) {
          if (!/^\d+$/.test(k)) throw badRequest('invalid model id');
          const alias = String(a ?? '').trim();
          if (!alias) continue;
          if (alias.length > 16) throw badRequest('alias must be at most 16 characters');
          out[k] = alias;
        }
        return out;
      },
      default_model_order: (v) => {
        if (!Array.isArray(v)) throw badRequest('default_model_order must be an array');
        return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
      },
    };
    for (const [k, v] of Object.entries(req.body ?? {})) {
      if (!allowed[k]) throw badRequest(`Unknown setting ${k}`);
      setAppSetting(k, allowed[k](v), req.user!.id);
      logActivity({ userId: req.user!.id, event: 'admin_setting_change', meta: { key: k, value: v } });
    }
    res.json(getAllAppSettings());
  }),
);

/** SMTP status (no secrets) and a test mail, so the administrator can check the setup. */
adminRouter.get('/mail', ah(async (_req, res) => {
  const c = smtpConfig();
  res.json({ configured: c.configured, host: c.host || null, port: c.port, from: c.from || null, recipient: notifyRecipient() || null });
}));
adminRouter.post(
  '/mail/test',
  ah(async (req, res) => {
    const to = notifyRecipient() || (req.user as any)?.email;
    if (!to) throw badRequest('Set the notification e-mail address first.');
    try {
      await sendMail(to, '[VFD KB] Test e-mail', 'SMTP works. You will get a mail when a user registers, submits a payment or sends a message.');
    } catch (e) {
      throw badRequest(`The test e-mail could not be sent: ${(e as Error).message}`);
    }
    res.json({ ok: true, to });
  }),
);

// ---------------- content display management ----------------
const ENTITY_SQL: Record<string, string> = {
  brand: `SELECT b.id, b.name label, NULL parent FROM brands b`,
  model: `SELECT m.id, m.name label, b.name parent FROM models m JOIN brands b ON b.id=m.brand_id`,
  category: `SELECT c.id, c.name label, NULL parent FROM categories c`,
  common_function: `SELECT f.id, f.name label, c.name parent FROM common_functions f JOIN categories c ON c.id=f.category_id`,
  parameter: `SELECT p.id, p.code || ' — ' || COALESCE(p.name,'') label, b.name || ' ' || m.name parent FROM parameters p JOIN models m ON m.id=p.model_id JOIN brands b ON b.id=m.brand_id`,
  modbus_register: `SELECT r.id, r.original_address || ' — ' || r.name label, b.name || ' ' || m.name parent FROM modbus_registers r JOIN models m ON m.id=r.model_id JOIN brands b ON b.id=m.brand_id`,
  document: `SELECT d.id, d.title label, b.name parent FROM documents d LEFT JOIN brands b ON b.id=d.brand_id`,
};

adminRouter.get(
  '/content/:type',
  ah(async (req, res) => {
    const type = oneOf(req.params.type, 'type', Object.keys(ENTITY_SQL) as any);
    const q = req.query as any;
    const like = q.q ? `%${q.q}%` : null;
    const rows = getDb()
      .prepare(
        `SELECT x.*, COALESCE(cd.visible,1) visible, COALESCE(cd.active,1) active, COALESCE(cd.show_dashboard,1) show_dashboard, COALESCE(cd.show_nav,1) show_nav,
           COALESCE(cd.show_search,1) show_search, COALESCE(cd.featured,0) featured, COALESCE(cd.display_order,1000) display_order
         FROM (${ENTITY_SQL[type]}) x LEFT JOIN content_display cd ON cd.entity_type = ? AND cd.entity_id = x.id
         ${like ? 'WHERE x.label LIKE ? OR x.parent LIKE ?' : ''} ORDER BY x.parent, COALESCE(cd.display_order,1000), x.label LIMIT 2000`,
      )
      .all(type, ...(like ? [like, like] : []));
    res.json(rows);
  }),
);

/** "New" badge date of a model tab (YYYY-MM-DD, or null to remove the badge). */
adminRouter.patch(
  '/models/:id/new-until',
  ah(async (req, res) => {
    const id = intParam(req.params.id, 'id', { required: true })!;
    const v = req.body?.newUntil;
    if (v !== null && !(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)))) throw badRequest('newUntil must be a date (YYYY-MM-DD) or null');
    const r = getDb().prepare('UPDATE models SET new_until = ? WHERE id = ?').run(v, id);
    if (!r.changes) throw badRequest('Unknown model');
    logActivity({ userId: req.user!.id, event: 'admin_setting_change', meta: { key: 'model_new_until', model_id: id, value: v } });
    res.json({ id, new_until: v });
  }),
);

/** Activate / deactivate a VFD model: a deactivated model is hidden from users everywhere (tabs, parameters, registers, topics, search, library). Data is kept. */
adminRouter.patch(
  '/models/:id/active',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    if (typeof req.body?.active !== 'boolean') throw badRequest('active must be true or false');
    if (!db.prepare('SELECT 1 FROM models WHERE id = ?').get(id)) throw badRequest('Unknown model');
    db.prepare("INSERT OR IGNORE INTO content_display(entity_type, entity_id) VALUES ('model', ?)").run(id);
    const prev = db.prepare("SELECT * FROM content_display WHERE entity_type='model' AND entity_id=?").get(id);
    db.prepare("UPDATE content_display SET active = ?, updated_by_user_id = ?, updated_at = ? WHERE entity_type='model' AND entity_id = ?").run(req.body.active ? 1 : 0, req.user!.id, new Date().toISOString(), id);
    audit({ entityType: 'content_display:model', entityId: id, operation: 'update', previous: prev, next: { active: req.body.active }, userId: req.user!.id, source: 'admin_panel' });
    res.json({ id, active: req.body.active });
  }),
);

/** Show / hide one Incoming model (manual collected but not imported) for users. */
adminRouter.patch(
  '/incoming-visibility',
  ah(async (req, res) => {
    const brand = str(req.body?.brand, 'brand', { max: 200 });
    const name = str(req.body?.name, 'name', { max: 200 });
    if (typeof req.body?.hidden !== 'boolean') throw badRequest('hidden must be true or false');
    const key = `${brand}|${name}`;
    const cur = new Set(((getAllAppSettings().hidden_incoming ?? []) as string[]).map(String));
    if (req.body.hidden) cur.add(key); else cur.delete(key);
    setAppSetting('hidden_incoming', [...cur], req.user!.id);
    logActivity({ userId: req.user!.id, event: 'admin_setting_change', meta: { key: 'hidden_incoming', incoming: key, hidden: req.body.hidden } });
    res.json({ key, hidden: req.body.hidden });
  }),
);

adminRouter.patch(
  '/content/:type/:id',
  ah(async (req, res) => {
    const db = getDb();
    const type = oneOf(req.params.type, 'type', Object.keys(ENTITY_SQL) as any);
    const id = intParam(req.params.id, 'id', { required: true })!;
    const flags = ['visible', 'active', 'show_dashboard', 'show_nav', 'show_search', 'featured'];
    db.prepare('INSERT OR IGNORE INTO content_display(entity_type, entity_id) VALUES (?,?)').run(type, id);
    const prev = db.prepare('SELECT * FROM content_display WHERE entity_type=? AND entity_id=?').get(type, id);
    const sets: Record<string, unknown> = {};
    for (const f of flags) if (f in req.body) sets[f] = bool(req.body[f]) ? 1 : 0;
    if ('display_order' in req.body) sets.display_order = intParam(req.body.display_order, 'display_order');
    if (!Object.keys(sets).length) throw badRequest('Nothing to update');
    db.prepare(`UPDATE content_display SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')}, updated_by_user_id = ?, updated_at = ? WHERE entity_type = ? AND entity_id = ?`).run(
      ...Object.values(sets),
      req.user!.id,
      new Date().toISOString(),
      type,
      id,
    );
    audit({ entityType: `content_display:${type}`, entityId: id, operation: 'update', previous: prev, next: sets, userId: req.user!.id, source: 'admin_panel' });
    res.json({ ok: true });
  }),
);

adminRouter.post(
  '/content/:type/reorder',
  ah(async (req, res) => {
    const db = getDb();
    const type = oneOf(req.params.type, 'type', Object.keys(ENTITY_SQL) as any);
    const ids: number[] = Array.isArray(req.body.orderedIds) ? req.body.orderedIds.map(Number).filter(Number.isInteger) : [];
    db.transaction(() => {
      ids.forEach((id, i) => {
        db.prepare('INSERT OR IGNORE INTO content_display(entity_type, entity_id) VALUES (?,?)').run(type, id);
        db.prepare('UPDATE content_display SET display_order = ?, updated_by_user_id = ?, updated_at = ? WHERE entity_type = ? AND entity_id = ?').run((i + 1) * 10, req.user!.id, new Date().toISOString(), type, id);
      });
    })();
    audit({ entityType: `content_display:${type}`, operation: 'reorder', next: ids, userId: req.user!.id, source: 'admin_panel' });
    res.json({ ok: true });
  }),
);

// ---------------- backups ----------------
adminRouter.get('/backups', ah(async (_req, res) => res.json(listBackups(getDb()))));

type ManualPageCacheRevision = { id: number; page_count: number; source_rel_path: string; sha256: string };
type ManualPageCacheJob = { running: boolean; total: number; completed: number; cached: number; failed: number; current: string | null; startedAt: string; finishedAt?: string };
let manualPageCacheJob: ManualPageCacheJob | null = null;

function cacheableManualRevisions(): ManualPageCacheRevision[] {
  return getDb().prepare("SELECT id, page_count, source_rel_path, sha256 FROM document_revisions WHERE file_format = 'pdf' AND page_count > 0 ORDER BY id").all() as ManualPageCacheRevision[];
}

function cachedManualPageKeys(revisions: ManualPageCacheRevision[]): Set<string> {
  const root = storagePaths.pageImages();
  const activeKeys = new Set(revisions.map((r) => `sha-${r.sha256.slice(0, 16)}`));
  const pages = new Set<string>();
  if (!fs.existsSync(root)) return pages;
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !activeKeys.has(dir.name)) continue;
    const abs = path.join(root, dir.name);
    for (const file of fs.readdirSync(abs)) {
      const match = /^p(\d+)@1\.5\.png$/i.exec(file);
      if (match) pages.add(`${dir.name}:${Number(match[1])}`);
    }
  }
  return pages;
}

function manualPageCacheOverview(revisions = cacheableManualRevisions(), cachedKeys = cachedManualPageKeys(revisions)) {
  let total = 0;
  let cached = 0;
  for (const revision of revisions) {
    const key = `sha-${revision.sha256.slice(0, 16)}`;
    total += revision.page_count;
    for (let page = 1; page <= revision.page_count; page++) if (cachedKeys.has(`${key}:${page}`)) cached++;
  }
  return { total, cached };
}

adminRouter.get('/cache/manual-pages/status', ah(async (_req, res) => {
  if (manualPageCacheJob?.running) return res.json({ ...manualPageCacheJob, left: Math.max(0, manualPageCacheJob.total - manualPageCacheJob.completed) });
  const overview = manualPageCacheOverview();
  const job = manualPageCacheJob;
  res.json({ ...overview, completed: job?.completed ?? 0, failed: job?.failed ?? 0, current: null, running: false, left: Math.max(0, overview.total - overview.cached), startedAt: job?.startedAt ?? null, finishedAt: job?.finishedAt ?? null });
}));

adminRouter.post('/cache/manual-pages/start', ah(async (_req, res) => {
  if (manualPageCacheJob?.running) return res.json({ ...manualPageCacheJob, left: Math.max(0, manualPageCacheJob.total - manualPageCacheJob.completed) });
  const revisions = cacheableManualRevisions();
  const cachedKeys = cachedManualPageKeys(revisions);
  const initiallyCachedKeys = new Set(cachedKeys);
  const overview = manualPageCacheOverview(revisions, cachedKeys);
  const job: ManualPageCacheJob = { running: true, total: overview.total, completed: overview.cached, cached: overview.cached, failed: 0, current: null, startedAt: new Date().toISOString() };
  manualPageCacheJob = job;
  res.status(202).json({ ...job, left: job.total });
  void (async () => {
    for (const revision of revisions) {
      const cacheKey = `sha-${revision.sha256.slice(0, 16)}`;
      const pagesToCache = Array.from({ length: revision.page_count }, (_, index) => index + 1).filter((page) => !initiallyCachedKeys.has(`${cacheKey}:${page}`));
      if (!pagesToCache.length) continue;
      const abs = path.resolve(config.root, revision.source_rel_path);
      if (!abs.startsWith(path.resolve(config.root) + path.sep) || !fs.existsSync(abs)) {
        job.failed += pagesToCache.length;
        job.completed += pagesToCache.length;
        continue;
      }
      for (const page of pagesToCache) {
        job.current = `Revision ${revision.id}, page ${page} of ${revision.page_count}`;
        const pageKey = `${cacheKey}:${page}`;
        if (cachedKeys.has(pageKey)) {
          job.completed++;
          continue;
        }
        try {
          await renderPdfPage(abs, page, 1.5, cacheKey);
          if (!cachedKeys.has(pageKey)) { cachedKeys.add(pageKey); job.cached++; }
        } catch {
          job.failed++;
        } finally {
          job.completed++;
        }
      }
    }
    job.running = false;
    job.current = null;
    job.finishedAt = new Date().toISOString();
  })().catch(() => {
    job.running = false;
    job.current = null;
    job.finishedAt = new Date().toISOString();
  });
}));

adminRouter.post('/cache/manual-pages/clear', ah(async (req, res) => {
  if (manualPageCacheJob?.running) throw conflict('Wait for the manual page cache job to finish before deleting its cache.');
  const cacheDir = path.resolve(storagePaths.pageImages());
  const storageRoot = path.resolve(config.storageDir);
  if (!cacheDir.startsWith(storageRoot + path.sep)) throw badRequest('Invalid manual page cache directory');
  const countFiles = (dir: string): number => {
    if (!fs.existsSync(dir)) return 0;
    return fs.readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
      const full = path.join(dir, entry.name);
      return total + (entry.isDirectory() ? countFiles(full) : 1);
    }, 0);
  };
  const files = countFiles(cacheDir);
  fs.rmSync(cacheDir, { recursive: true, force: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  manualPageCacheJob = null;
  logActivity({ userId: req.user!.id, event: 'manual_page_cache_cleared', meta: { files } });
  res.json({ ok: true, files });
}));
adminRouter.post(
  '/backups',
  ah(async (req, res) => {
    const b = createBackup(getDb(), 'manual-admin', req.user!.id);
    logActivity({ userId: req.user!.id, event: 'backup_create', meta: { path: b.relPath } });
    res.status(201).json({ id: b.id, path: b.relPath, size: b.size, verified: b.verified });
  }),
);
adminRouter.get(
  '/backups/:id/download',
  ah(async (req, res) => {
    const b = getDb().prepare('SELECT * FROM backups WHERE id = ?').get(intParam(req.params.id, 'id', { required: true })) as any;
    if (!b) throw notFound();
    const abs = path.resolve(config.root, b.file_rel_path);
    if (!abs.startsWith(path.resolve(config.backupDir)) || !fs.existsSync(abs)) throw notFound('Backup file missing');
    if (!verifyBackup(abs)) throw conflict('Backup file failed verification');
    logActivity({ userId: req.user!.id, event: 'backup_download', meta: { id: b.id } });
    res.download(abs, path.basename(abs));
  }),
);
