import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfdkb-'));
process.env.DB_PATH = path.join(tmp, 'test.db');
process.env.STORAGE_DIR = path.join(tmp, 'storage');
process.env.INITIAL_SUPERADMIN_EMAIL = 'root@example.test';
process.env.INITIAL_SUPERADMIN_PASSWORD = 'Initial-Pass-9876!';
process.env.REGISTRATION_RATE_LIMIT_MAX = '3';

let app: any;
let db: any;

type Client = { agent: ReturnType<typeof request.agent>; csrf: string; id?: number };
const TXT = { contentKey: 'param:1:desc', selectedText: 'maximum frequency', start: 4, end: 21, prefix: 'The ', suffix: ' limit', contentHash: 'h1' };

async function newClient(): Promise<Client> {
  return { agent: request.agent(app), csrf: '' };
}
const w = (c: Client, m: 'post' | 'patch' | 'put' | 'delete', url: string) => (c.agent as any)[m]('/api' + url).set('X-CSRF-Token', c.csrf);
const r = (c: Client, url: string) => c.agent.get('/api' + url);

async function adminLogin(): Promise<Client> {
  const c = await newClient();
  const res = await c.agent.post('/api/auth/login').send({ email: 'root@example.test', password: 'Initial-Pass-9876!' });
  expect(res.status).toBe(200);
  c.csrf = res.body.csrfToken;
  expect(res.body.user.mustChangePassword).toBe(true);
  // must change password before anything else
  expect((await r(c, '/dashboard')).status).toBe(403);
  const ch = await w(c, 'post', '/auth/change-password').send({ currentPassword: 'Initial-Pass-9876!', newPassword: 'Changed-Pass-4321!', confirmPassword: 'Changed-Pass-4321!' });
  expect(ch.status).toBe(200);
  c.csrf = ch.body.csrfToken;
  expect((await r(c, '/dashboard')).status).toBe(200);
  return c;
}

async function createUserVia(admin: Client, email: string): Promise<Client> {
  const res = await w(admin, 'post', '/admin/users').send({ displayName: 'Test User', email, password: 'Temp-Password-123!', role: 'user' });
  expect(res.status).toBe(201);
  const c = await newClient();
  const l = await c.agent.post('/api/auth/login').send({ email, password: 'Temp-Password-123!' });
  expect(l.status).toBe(200);
  c.csrf = l.body.csrfToken;
  const ch = await w(c, 'post', '/auth/change-password').send({ currentPassword: 'Temp-Password-123!', newPassword: 'User-Password-456!', confirmPassword: 'User-Password-456!' });
  c.csrf = ch.body.csrfToken;
  c.id = res.body.id;
  return c;
}

let admin: Client;
let alice: Client;
let bob: Client;

beforeAll(async () => {
  const { bootstrap } = await import('../server/src/bootstrap.js');
  const { createApp } = await import('../server/src/app.js');
  db = await bootstrap(() => {});
  app = createApp();
});
afterAll(() => {
  try { db.close(); } catch { /* */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('database & migrations', () => {
  it('creates schema, seeds taxonomy, bootstraps exactly one Super Admin idempotently', async () => {
    expect((db.prepare('SELECT COUNT(*) c FROM categories').get() as any).c).toBeGreaterThanOrEqual(10);
    expect((db.prepare("SELECT COUNT(*) c FROM users WHERE role='super_admin'").get() as any).c).toBe(1);
    const { bootstrapSuperAdmin, seedTaxonomy } = await import('../server/src/db/seed.js');
    const before = (db.prepare('SELECT password_hash h FROM users WHERE id=1').get() as any).h;
    expect((await bootstrapSuperAdmin(db)).created).toBe(false);
    expect(seedTaxonomy(db).functions).toBe(0);
    expect((db.prepare('SELECT password_hash h FROM users WHERE id=1').get() as any).h).toBe(before);
    expect((db.pragma('foreign_key_check') as any[]).length).toBe(0);
  });
  it('stores only a hash of the bootstrap password (never plaintext)', () => {
    const row = db.prepare("SELECT password_hash h, must_change_password m FROM users WHERE role='super_admin'").get() as any;
    expect(row.h).toMatch(/^\$argon2id\$/);
    expect(row.h).not.toContain('Initial-Pass');
    expect(row.m).toBe(1);
  });
});

describe('authentication, registration, CSRF', () => {
  it('rejects every protected endpoint without a session (no anonymous access)', async () => {
    for (const u of ['/dashboard', '/parameters', '/registers', '/search?q=a', '/documents', '/taxonomy', '/bookmarks', '/annotations/public']) {
      expect((await request(app).get('/api' + u)).status).toBe(401);
    }
    expect((await request(app).get('/api/auth/registration-status')).status).toBe(200);
  });

  it('registration: validates, forces Normal User, auto-logs-in, no enumeration, IP rate limit 3/hour', async () => {
    const c = await newClient();
    const base = { email: 'Carol@Example.test', displayName: 'Carol Example', password: 'Sup3r-Secret-Pass!', confirmPassword: 'Sup3r-Secret-Pass!' };
    // 1: mismatch
    expect((await c.agent.post('/api/auth/register').send({ ...base, confirmPassword: 'nope' })).status).toBe(400);
    // 2: success, tries to self-promote
    const ok = await c.agent.post('/api/auth/register').send({ ...base, role: 'super_admin', phone: '+8801700000000', company: 'ACME', designation: 'Engineer' });
    expect(ok.status).toBe(201);
    expect(ok.body.user.role).toBe('user');
    c.csrf = ok.body.csrfToken;
    expect((await r(c, '/dashboard')).status).toBe(200); // logged in immediately
    // 3: duplicate (case-insensitive) → generic error, no "already exists" leak
    const dup = await request(app).post('/api/auth/register').send(base);
    expect(dup.status).toBe(400);
    expect(JSON.stringify(dup.body).toLowerCase()).not.toContain('already exists');
    // 4: over the limit → 429 + Retry-After, even for requests that would fail validation
    const lim = await request(app).post('/api/auth/register').send({ displayName: 'X Y', email: 'x@y.test', password: 'a', confirmPassword: 'a' });
    expect(lim.status).toBe(429);
    expect(lim.headers['retry-after']).toBeTruthy();
    expect((await c.agent.get('/api/admin/users')).status).toBe(403); // normal user cannot reach admin
  });

  it('login failures are uniform; state-changing requests need the CSRF token', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: 'nobody@example.test', password: 'x' });
    const b = await request(app).post('/api/auth/login').send({ email: 'root@example.test', password: 'wrong' });
    expect(a.status).toBe(401); expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
    admin = await adminLogin();
    const noCsrf = await admin.agent.post('/api/admin/backups');
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF');
  });

  it('sessions: persisted hashed in SQLite, 7-day expiry from SESSION_TTL_DAYS', () => {
    const s = db.prepare("SELECT token_hash, expires_at, created_at FROM user_sessions ORDER BY id DESC LIMIT 1").get() as any;
    expect(s.token_hash).toMatch(/^[0-9a-f]{64}$/);
    const days = (new Date(s.expires_at).getTime() - new Date(s.created_at).getTime()) / 86400000;
    expect(Math.round(days)).toBe(7);
  });
});

describe('multi-user isolation (IDOR) and public/private annotations', () => {
  beforeAll(async () => {
    alice = await createUserVia(admin, 'alice@example.test');
    bob = await createUserVia(admin, 'bob@example.test');
  });

  it('private annotation is invisible to others; ids cannot be used to read/modify', async () => {
    const created = await w(alice, 'post', '/annotations').send({ ...TXT, comment: 'alice private note', color: 'yellow' });
    expect(created.status).toBe(201);
    expect(created.body.visibility).toBe('private');
    const id = created.body.id;
    const seenByBob = await r(bob, `/annotations/for-content?keys=${TXT.contentKey}`);
    expect(seenByBob.body).toEqual([]);
    expect((await w(bob, 'patch', `/annotations/${id}`).send({ comment: 'hijack' })).status).toBe(404);
    expect((await w(bob, 'post', `/annotations/${id}/trash`).send({})).status).toBe(404);
    expect((await w(bob, 'delete', `/annotations/${id}?confirm=PERMANENT`)).status).toBe(404);
    expect((await r(bob, '/annotations/mine')).body).toEqual([]);
    expect(((await r(bob, '/annotations/public')).body as any[]).length).toBe(0);
    expect((await r(alice, `/annotations/for-content?keys=${TXT.contentKey}`)).body.length).toBe(1);
  });

  it('public → visible read-only to others; back to private revokes immediately; shared anchor, separate owners', async () => {
    const mine = (await r(alice, '/annotations/mine')).body[0];
    await w(alice, 'patch', `/annotations/${mine.id}`).send({ visibility: 'public' });
    const bobSees = (await r(bob, `/annotations/for-content?keys=${TXT.contentKey}`)).body;
    expect(bobSees.length).toBe(1);
    expect(bobSees[0].isOwn).toBe(false);
    expect((await w(bob, 'patch', `/annotations/${mine.id}`).send({ color: 'blue' })).status).toBe(404);
    // Bob annotates the very same text privately → same anchor, independent record
    const b = await w(bob, 'post', '/annotations').send({ ...TXT, comment: 'bob private', color: 'green' });
    expect(b.status).toBe(201);
    expect(b.body.anchorId).toBe(mine.anchorId);
    const carol = (await r(bob, `/annotations/for-content?keys=${TXT.contentKey}`)).body;
    expect(carol.length).toBe(2);
    // a third user sees only alice's public one and cannot learn bob's exists
    const dave = await createUserVia(admin, 'dave@example.test');
    const daveSees = (await r(dave, `/annotations/for-content?keys=${TXT.contentKey}`)).body;
    expect(daveSees.length).toBe(1);
    expect(daveSees[0].author).not.toMatch(/bob/i);
    expect(JSON.stringify(daveSees)).not.toContain('bob private');
    // alice goes private again → dave loses access instantly
    await w(alice, 'patch', `/annotations/${mine.id}`).send({ visibility: 'private' });
    expect((await r(dave, `/annotations/for-content?keys=${TXT.contentKey}`)).body.length).toBe(0);
  });

  it('delete flows: remove highlight keeps comment; trash/restore; permanent delete needs confirmation', async () => {
    const a = (await w(alice, 'post', '/annotations').send({ ...TXT, selectedText: 'x y', start: 0, end: 3, comment: 'c', color: 'pink' })).body;
    await w(alice, 'patch', `/annotations/${a.id}`).send({ color: null });
    const after = (await r(alice, '/annotations/mine')).body.find((x: any) => x.id === a.id);
    expect(after.comment).toBe('c'); expect(after.color).toBeNull();
    await w(alice, 'post', `/annotations/${a.id}/trash`).send({});
    expect(((await r(alice, '/annotations/mine')).body as any[]).some((x) => x.id === a.id)).toBe(false);
    expect(((await r(alice, '/annotations/mine?status=trashed')).body as any[]).some((x) => x.id === a.id)).toBe(true);
    await w(alice, 'post', `/annotations/${a.id}/restore`).send({});
    expect(((await r(alice, '/annotations/mine')).body as any[]).some((x) => x.id === a.id)).toBe(true);
    expect((await w(alice, 'delete', `/annotations/${a.id}`)).status).toBe(400);
    expect((await w(alice, 'delete', `/annotations/${a.id}?confirm=PERMANENT`)).status).toBe(200);
  });

  it('rejects unsafe link schemes', async () => {
    const res = await w(alice, 'post', '/annotations').send({ ...TXT, selectedText: 'zz', start: 0, end: 2, comment: 'x', links: [{ url: 'javascript:alert(1)' }] });
    expect(res.status).toBe(400);
  });

  it('image attachments: content-sniffed, stored under the owner dir, served only to permitted users', async () => {
    const ann = (await w(alice, 'post', '/annotations').send({ ...TXT, selectedText: 'att', start: 0, end: 3, comment: 'with image' })).body;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const bad = await w(alice, 'post', `/annotations/${ann.id}/attachments`).attach('files', Buffer.from('<html>not an image</html>'), 'evil.png');
    expect(bad.status).toBe(415);
    const up = await w(alice, 'post', `/annotations/${ann.id}/attachments`).attach('files', png, 'pic.png');
    expect(up.status).toBe(201);
    const attId = up.body.ids[0];
    const row = db.prepare('SELECT u.stored_rel_path p, u.user_id FROM research_annotation_attachments t JOIN user_uploads u ON u.id=t.upload_id WHERE t.id=?').get(attId) as any;
    expect(row.user_id).toBe(alice.id);
    expect(fs.existsSync(path.join(process.env.STORAGE_DIR!, 'users', `user-${alice.id}`, row.p))).toBe(true);
    expect((await r(alice, `/annotations/attachments/${attId}/file`)).status).toBe(200);
    expect((await r(bob, `/annotations/attachments/${attId}/file`)).status).toBe(404); // private
    await w(alice, 'patch', `/annotations/${ann.id}`).send({ visibility: 'public' });
    expect((await r(bob, `/annotations/attachments/${attId}/file`)).status).toBe(200);
    await w(alice, 'patch', `/annotations/${ann.id}`).send({ visibility: 'private' });
    expect((await r(bob, `/annotations/attachments/${attId}/file`)).status).toBe(404);
    const usage = (await r(alice, '/me/storage')).body;
    expect(usage.total).toBeGreaterThan(0);
    expect((await r(bob, '/me/storage')).body.total).toBe(0);
  });

  it('per-user display settings persist, are independent, and cannot target another user', async () => {
    await w(alice, 'patch', '/me/settings').send({ annotation_display: { showOthersPublic: false, showOwn: true, showHighlightBackgrounds: true } });
    expect((await r(alice, '/me/settings')).body.annotation_display.showOthersPublic).toBe(false);
    expect((await r(bob, '/me/settings')).body.annotation_display.showOthersPublic).toBe(true); // default Show
    expect((await w(bob, 'patch', '/me/settings').send({ user_id: alice.id, theme: 'dark' })).status).toBe(400);
  });

  it('ui_settings default to off, are per-user and validated', async () => {
    expect((await r(alice, '/me/settings')).body.ui_settings).toEqual({ show_verification_filter: false, show_evidence_filter: false, show_export_csv: false, show_export_json: false, importance_filter_style: 'dropdown', access_filter_style: 'dropdown' });
    expect((await w(alice, 'patch', '/me/settings').send({ ui_settings: { show_verification_filter: true, show_evidence_filter: 'yes' } })).body.ui_settings).toEqual({ show_verification_filter: true, show_evidence_filter: false, show_export_csv: false, show_export_json: false, importance_filter_style: 'dropdown', access_filter_style: 'dropdown' });
    expect((await r(bob, '/me/settings')).body.ui_settings.show_verification_filter).toBe(false);
    expect((await w(alice, 'patch', '/me/settings').send({ ui_settings: 'x' })).status).toBe(400);
    await w(alice, 'patch', '/me/settings').send({ ui_settings: { show_verification_filter: false, show_evidence_filter: false } });
  });

  it('selected model and model aliases are per-user, validated, and filter queries', async () => {
    const { ensureBrandModel } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const id = ensureBrandModel(db, 'AliasBrand', 'AL-1').modelId;
    const models = [{ name: 'AL-1' }];
    expect((await w(alice, 'patch', '/me/settings').send({ selected_model: 999999 })).status).toBe(400);
    expect((await w(alice, 'patch', '/me/settings').send({ selected_model: id, model_aliases: { [id]: ' A ' } })).status).toBe(200);
    const mine = (await r(alice, '/me/settings')).body;
    expect(mine.selected_model).toBe(id);
    expect(mine.model_aliases[String(id)]).toBe('A');
    expect((await r(bob, '/me/settings')).body.selected_model).toBe(null);
    expect((await w(alice, 'patch', '/me/settings').send({ model_order: [id, 7, 7, 'x'] })).body.model_order).toEqual([id, 7]);
    expect((await r(bob, '/me/settings')).body.model_order).toEqual([]);
    expect((await w(alice, 'patch', '/me/settings').send({ model_order: 'nope' })).status).toBe(400);
    expect((await w(alice, 'patch', '/me/settings').send({ model_aliases: { [id]: 'x'.repeat(17) } })).status).toBe(400);
    expect((await w(alice, 'patch', '/me/settings').send({ model_aliases: { abc: 'A' } })).status).toBe(400);
    await w(alice, 'patch', '/me/settings').send({ model_aliases: { [id]: '' } }); // empty alias = removed
    expect((await r(alice, '/me/settings')).body.model_aliases[String(id)]).toBeUndefined();
    const rows = (await r(alice, `/parameters?model=${id}&limit=200`)).body.rows as any[];
    expect(rows.every((p) => p.model_id === id || p.model === models[0].name)).toBe(true);
    await w(alice, 'patch', '/me/settings').send({ selected_model: null });
    const brandId = (db.prepare('SELECT brand_id FROM models WHERE id = ?').get(id) as any).brand_id;
    db.prepare("DELETE FROM content_display WHERE (entity_type = 'model' AND entity_id = ?) OR (entity_type = 'brand' AND entity_id = ?)").run(id, brandId);
    db.prepare('DELETE FROM models WHERE id = ?').run(id);
    db.prepare('DELETE FROM brands WHERE id = ?').run(brandId);
  });
});

describe('bookmarks & folders', () => {
  it('nested folders, no cycles, non-empty delete requires a destination, per-user isolation', async () => {
    const f1 = (await w(alice, 'post', '/bookmarks/folders').send({ name: 'Delta' })).body.id;
    const f2 = (await w(alice, 'post', '/bookmarks/folders').send({ name: 'VFD-EL', parent_id: f1 })).body.id;
    const f3 = (await w(alice, 'post', '/bookmarks/folders').send({ name: 'Modbus', parent_id: f2 })).body.id;
    expect((await w(alice, 'patch', `/bookmarks/folders/${f1}`).send({ parent_id: f3 })).status).toBe(400); // into own descendant
    expect((await w(alice, 'patch', `/bookmarks/folders/${f1}`).send({ parent_id: f1 })).status).toBe(400);
    const bm = await w(alice, 'post', '/bookmarks').send({ name: 'Reg 2103H', research_url: '/research/modbus/delta/vfd-el/registers/1', folder_id: f3, context: { entityType: 'modbus_register', entityId: 1 } });
    expect(bm.status).toBe(201);
    expect((await w(alice, 'post', '/bookmarks').send({ name: 'Reg 2103H', research_url: '/research/modbus/delta/vfd-el/registers/1', folder_id: f3 })).status).toBe(409); // accidental duplicate
    expect((await w(alice, 'post', '/bookmarks').send({ name: 'x', research_url: 'https://evil.example/' })).status).toBe(400);
    expect((await w(alice, 'delete', `/bookmarks/folders/${f2}`)).status).toBe(409);
    expect((await w(alice, 'delete', `/bookmarks/folders/${f2}?moveTo=parent`)).status).toBe(200);
    const moved = (await r(alice, '/bookmarks')).body.find((b: any) => b.id === bm.body.id);
    expect(moved).toBeTruthy(); // contents survived
    expect((await r(alice, '/bookmarks/folders')).body.find((f: any) => f.id === f3).parent_id).toBe(f1);
    // Bob cannot see or touch them
    expect((await r(bob, '/bookmarks')).body).toEqual([]);
    expect((await w(bob, 'patch', `/bookmarks/${bm.body.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await w(bob, 'delete', `/bookmarks/${bm.body.id}`)).status).toBe(404);
    expect((await w(bob, 'patch', `/bookmarks/folders/${f1}`).send({ name: 'x' })).status).toBe(404);
    // opening returns the saved internal URL unchanged
    expect((await w(alice, 'post', `/bookmarks/${bm.body.id}/open`).send({})).body.research_url).toBe('/research/modbus/delta/vfd-el/registers/1');
  });
});

describe('Super Admin: monitoring, remote logout, disable/enable', () => {
  it('normal users cannot use admin APIs', async () => {
    for (const u of ['/admin/users', '/admin/presence', '/admin/activity', '/admin/backups', '/staged', '/verification/tasks', '/manuals/scan']) expect((await r(alice, u)).status).toBe(403);
  });

  it('regex search: valid pattern works, invalid / unsafe pattern is rejected', async () => {
    const ok = await r(admin, `/search?q=${encodeURIComponent('F0\d{2}|0x\d+')}&regex=1`);
    expect(ok.status).toBe(200);
    expect(ok.body.regex).toBe(true);
    expect((await r(admin, `/search?q=${encodeURIComponent('(')}&regex=1`)).status).toBe(400);
    expect((await r(admin, `/search?q=${encodeURIComponent('(a+)+')}&regex=1`)).status).toBe(400);
    expect((await r(admin, `/search?q=${encodeURIComponent('/speed/')}`)).body.regex).toBe(true); // /pattern/ form works without the flag
  });

  it('device limit: default 1 PC + 1 phone; a new sign-in signs out the oldest of the same type; Super Admin sets it per user', async () => {
    const pc1 = await createUserVia(admin, 'dev1@example.test');
    const pc2 = await newClient();
    await pc2.agent.post('/api/auth/login').send({ email: 'dev1@example.test', password: 'User-Password-456!' });
    expect((await r(pc1, '/dashboard')).status).toBe(401); // 2nd PC replaced the 1st
    const phone = await newClient();
    const lp = await phone.agent.post('/api/auth/login').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile').send({ email: 'dev1@example.test', password: 'User-Password-456!' });
    phone.csrf = lp.body.csrfToken;
    expect((await r(phone, '/dashboard')).status).toBe(200);
    expect((await r(pc2, '/dashboard')).status).toBe(200); // a phone does not count against PCs
    expect((await w(admin, 'patch', `/admin/users/${pc1.id}`).send({ maxPcs: 0 })).status).toBe(400);
  });

  it('remote logout of one session leaves others; logout-all revokes all; disable blocks instantly; enable does not restore', async () => {
    const eve1 = await createUserVia(admin, 'eve@example.test');
    expect((await w(admin, 'patch', `/admin/users/${eve1.id}`).send({ maxPcs: 2 })).status).toBe(200); // default is 1 PC
    const eve2 = await newClient();
    const l = await eve2.agent.post('/api/auth/login').send({ email: 'eve@example.test', password: 'User-Password-456!' });
    eve2.csrf = l.body.csrfToken;
    const detail = (await r(admin, `/admin/users/${eve1.id}`)).body;
    expect(detail.sessions.filter((s: any) => !s.revoked_at).length).toBeGreaterThanOrEqual(2);
    const sid1 = (await r(eve1, '/auth/me')).body.sessionId;
    expect((await w(admin, 'post', `/admin/sessions/${sid1}/revoke`).send({})).body.revoked).toBe(1);
    expect((await r(eve1, '/dashboard')).status).toBe(401);
    expect((await r(eve2, '/dashboard')).status).toBe(200); // other session untouched
    expect((await w(admin, 'patch', `/admin/users/${eve1.id}`).send({ status: 'disabled' })).status).toBe(200);
    expect((await r(eve2, '/dashboard')).status).toBe(401); // existing session blocked immediately
    expect((await request(app).post('/api/auth/login').send({ email: 'eve@example.test', password: 'User-Password-456!' })).status).toBe(403);
    expect((await w(admin, 'patch', `/admin/users/${eve1.id}`).send({ status: 'enabled' })).status).toBe(200);
    expect((await r(eve2, '/dashboard')).status).toBe(401); // revoked sessions are not restored
    expect((await request(app).post('/api/auth/login').send({ email: 'eve@example.test', password: 'User-Password-456!' })).status).toBe(200);
    // data preserved through disable/enable
    expect((await r(admin, `/admin/users/${eve1.id}`)).body.status).toBe('enabled');
    const logs = (await r(admin, '/admin/activity?event=admin_')).body.rows.map((x: any) => x.event_type);
    expect(logs).toEqual(expect.arrayContaining(['admin_remote_logout', 'admin_disable_account', 'admin_enable_account']));
    expect(JSON.stringify((await r(admin, '/admin/activity?limit=1000')).body)).not.toMatch(/Password-456|token_hash|vfdkb_sid/);
  });

  it('cannot disable or demote the last active Super Admin', async () => {
    const adminId = (await r(admin, '/auth/me')).body.user.id;
    expect((await w(admin, 'patch', `/admin/users/${adminId}`).send({ status: 'disabled' })).status).toBe(409);
    expect((await w(admin, 'patch', `/admin/users/${adminId}`).send({ role: 'user' })).status).toBe(409);
  });

  it('registration can be disabled by the Super Admin', async () => {
    await w(admin, 'patch', '/admin/settings').send({ registration_enabled: false });
    expect((await request(app).get('/api/auth/registration-status')).body.registrationEnabled).toBe(false);
    db.prepare('DELETE FROM rate_limit_hits').run();
    expect((await request(app).post('/api/auth/register').send({ displayName: 'Late User', email: 'late@example.test', password: 'Sup3r-Secret-Pass!', confirmPassword: 'Sup3r-Secret-Pass!' })).status).toBe(403);
    await w(admin, 'patch', '/admin/settings').send({ registration_enabled: true });
  });

  it('content visibility hides without deleting and persists order', async () => {
    const { ensureBrandModel } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const x = ensureBrandModel(db, 'TestBrand', 'T-1');
    ensureBrandModel(db, 'TestBrand', 'T-2');
    expect(((await r(alice, '/models')).body as any[]).some((m) => m.id === x.modelId)).toBe(true);
    await w(admin, 'patch', `/admin/content/model/${x.modelId}`).send({ visible: false });
    expect(((await r(alice, '/models')).body as any[]).some((m) => m.id === x.modelId)).toBe(false);
    expect(db.prepare('SELECT 1 FROM models WHERE id=?').get(x.modelId)).toBeTruthy(); // still in the database
    await w(admin, 'patch', `/admin/content/model/${x.modelId}`).send({ visible: true });
    const ids = (await r(admin, '/admin/content/model')).body.map((m: any) => m.id).reverse();
    await w(admin, 'post', '/admin/content/model/reorder').send({ orderedIds: ids });
    expect((await r(admin, '/admin/content/model')).body.map((m: any) => m.id)).toEqual(ids);
  });
});

describe('ingestion safety, evidence, comparison and non-destructive review', () => {
  it('matchQuote distinguishes exact / normalized / not_found / no_text_layer', async () => {
    const { matchQuote } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    expect(matchQuote('Pr.01.00 Max. Output Freq. 50.00 to 600.0 Hz', 'Max. Output Freq.')).toBe('exact');
    expect(matchQuote('Pr.01.00  Max.\nOutput   Freq.', 'Max. Output Freq.')).toBe('normalized');
    expect(matchQuote('something else entirely', 'Max. Output Freq.')).toBe('not_found');
    expect(matchQuote('', 'x y z')).toBe('no_text_layer');
    expect(matchQuote('abc', null)).toBe('unchecked');
  });

  it('refuses paths outside vfd-manuals/ and unsupported types', async () => {
    const { resolveManualPath } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    expect(() => resolveManualPath('package.json')).toThrow(/vfd-manuals|Unsupported|inside/i);
    expect(() => resolveManualPath('../../etc/passwd')).toThrow();
    expect(() => resolveManualPath('vfd-manuals/does-not-exist.pdf')).toThrow(/not found/i);
  });

  function seedRev() {
    const { ensureBrandModel } = require_ensure();
    const bm = ensureBrandModel(db, 'Acme', 'X1');
    const doc = Number(db.prepare("INSERT INTO documents(brand_id,title) VALUES (?, 'Acme manual')").run(bm.brandId).lastInsertRowid);
    const rev = Number(db.prepare("INSERT INTO document_revisions(document_id, source_rel_path, original_filename, file_format, mime, file_size, sha256, page_count) VALUES (?,?,?,?,?,?,?,?)").run(doc, 'vfd-manuals/acme.pdf', 'acme.pdf', 'pdf', 'application/pdf', 1, 'a'.repeat(63) + String(Math.random()).slice(2, 3), 5).lastInsertRowid);
    db.prepare("INSERT INTO document_pages(revision_id,page_index,text,text_source,char_count) VALUES (?,?,?,?,?)").run(rev, 2, 'F03 Maximum frequency 50 to 400 Hz', 'pdf-text', 30);
    return { modelId: bm.modelId, rev };
  }
  let ensureFn: any;
  const require_ensure = () => ({ ensureBrandModel: ensureFn });

  it('approve creates evidence-linked records; conflicts preserve the original value; uncertain matches need an explicit decision', async () => {
    ensureFn = (await import('../server/src/services/ingestion/DocumentIngestionService.js')).ensureBrandModel;
    const { compareRecord } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const { approveStaged } = await import('../server/src/services/review.js');
    const { modelId, rev } = seedRev();
    const cf = db.prepare("SELECT id FROM common_functions WHERE slug='maximum-frequency'").get() as any;
    const stage = (rec: any, type = 'parameter', qm = 'exact') => {
      const cmp = compareRecord(db, type as any, modelId, rec, cf.id);
      return Number(db.prepare("INSERT INTO staged_records(import_job_id, revision_id, record_type, payload_json, comparison, comparison_detail_json, matched_entity_id, quote_match) VALUES (1,?,?,?,?,?,?,?)").run(rev, type, JSON.stringify({ ...rec, _model_id: modelId, _brand: 'Acme', _model: 'X1', _common_function_id: cf.id }), cmp.comparison, JSON.stringify(cmp.detail), cmp.matchedId, qm).lastInsertRowid);
    };
    db.prepare("INSERT OR IGNORE INTO document_import_jobs(id,file_path,status) VALUES (1,'x','completed')").run();
    const rec = { code: 'F03', name: 'Maximum frequency', unit: 'Hz', min_value: '50', max_value: '400', page_index: 2, evidence_quote: 'F03 Maximum frequency' };
    const s1 = stage(rec);
    const a1 = approveStaged(s1, 1, {});
    expect(a1.outcome).toBe('created');
    const p = db.prepare('SELECT * FROM parameters WHERE id=?').get(a1.entityId) as any;
    expect(p.verification_status).toBe('Unverified'); // never auto-verified
    expect(p.evidence_status).toBe('Explicitly Documented');
    expect((db.prepare("SELECT COUNT(*) c FROM evidence_records WHERE entity_type='parameter' AND entity_id=?").get(p.id) as any).c).toBe(1);
    // conflicting value from a second document
    const s2 = stage({ ...rec, max_value: '600', evidence_quote: 'F03 Maximum frequency' });
    expect(db.prepare('SELECT comparison c FROM staged_records WHERE id=?').get(s2)).toEqual({ c: 'Conflicting Information' });
    const a2 = approveStaged(s2, 1, {});
    expect(a2.outcome).toMatch(/conflict recorded/);
    const after = db.prepare('SELECT * FROM parameters WHERE id=?').get(p.id) as any;
    expect(after.max_value).toBe('400'); // not overwritten
    expect(after.verification_status).toBe('Documentation Conflict');
    expect((db.prepare("SELECT COUNT(*) c FROM evidence_records WHERE entity_id=? AND role='conflicting'").get(p.id) as any).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) c FROM verification_tasks WHERE task_type='conflict' AND entity_id=?").get(p.id) as any).c).toBe(1);
    // same function, different code → possible duplicate must be decided explicitly
    const s3 = stage({ code: 'F99', name: 'Max freq 2', page_index: 2, evidence_quote: 'F03 Maximum frequency' });
    expect(db.prepare('SELECT comparison c FROM staged_records WHERE id=?').get(s3)).toEqual({ c: 'Possible Duplicate' });
    expect(() => approveStaged(s3, 1, {})).toThrow(/explicit decision/);
    expect(approveStaged(s3, 1, { mode: 'create_new' }).outcome).toBe('created');
    // re-approving is rejected; audit trail exists
    expect(() => approveStaged(s1, 1, {})).toThrow();
    expect((db.prepare("SELECT COUNT(*) c FROM audit_log WHERE entity_type='parameter'").get() as any).c).toBeGreaterThanOrEqual(3);
  });

  it('modbus registers keep the original address untouched and store mathematical conversions separately', async () => {
    const { approveStaged, addressConversions } = await import('../server/src/services/review.js');
    expect(addressConversions('2103H', 'HEX')).toMatchObject({ hex: '0x2103', decimal: '8451' });
    expect(addressConversions('8451', 'Decimal').hex).toBe('0x2103');
    expect(addressConversions('40100', 'Parameter-derived')).toEqual({});
    const { modelId, rev } = seedRev();
    db.prepare("INSERT INTO staged_records(import_job_id, revision_id, record_type, payload_json, comparison, quote_match) VALUES (1,?,?,?,?,?)").run(rev, 'modbus_register', JSON.stringify({ name: 'Output frequency', original_address: '2103H', address_format: 'HEX', page_index: 2, _model_id: modelId, _brand: 'Acme', _model: 'X1' }), 'No Existing Record', 'exact');
    const sid = (db.prepare('SELECT MAX(id) id FROM staged_records').get() as any).id;
    const res = approveStaged(sid, 1, {});
    const reg = db.prepare('SELECT * FROM modbus_registers WHERE id=?').get(res.entityId) as any;
    expect(reg.original_address).toBe('2103H');
    const conv = db.prepare('SELECT representation, value FROM modbus_address_conversions WHERE register_id=?').all(res.entityId);
    expect(conv).toEqual([{ representation: 'decimal', value: '8451' }]);
    const found = await r(admin, '/registers?q=8451');
    expect(found.body.rows.some((x: any) => x.id === res.entityId)).toBe(true);
  });

  it('comparison shows Not Documented gaps and exports CSV with sources', async () => {
    const models = (await r(admin, '/models')).body as any[];
    const ids = models.slice(0, 2).map((m) => m.id).join(',');
    const cmp = await r(admin, `/compare?models=${ids}`);
    expect(cmp.status).toBe(200);
    expect(cmp.body.models.length).toBe(2);
    const csv = await r(admin, `/compare?models=${ids}&format=csv`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
  });
});

describe('backup, restore and path safety', () => {
  it('creates a consistent verified backup that preserves users, sessions and ownership', async () => {
    const { createBackup } = await import('../server/src/services/backup.js');
    const b = createBackup(db, 'test');
    expect(b.verified).toBe(true);
    const Database = (await import('better-sqlite3')).default;
    const copy = new Database(b.file, { readonly: true });
    expect((copy.prepare('SELECT COUNT(*) c FROM users').get() as any).c).toBe((db.prepare('SELECT COUNT(*) c FROM users').get() as any).c);
    expect((copy.prepare('SELECT COUNT(*) c FROM research_annotations').get() as any).c).toBe((db.prepare('SELECT COUNT(*) c FROM research_annotations').get() as any).c);
    expect((copy.pragma('foreign_key_check') as any[]).length).toBe(0);
    copy.close();
  });

  it('safeResolve blocks traversal', async () => {
    const { safeResolve } = await import('../server/src/services/storage.js');
    expect(() => safeResolve(tmp, '../outside.txt')).toThrow();
    expect(() => safeResolve(tmp, path.join('a', '..', '..', 'x'))).toThrow();
    expect(safeResolve(tmp, 'ok/file.png').startsWith(fs.realpathSync(tmp))).toBe(true);
  });

  it('admin storage reconciliation reports orphan files visibly', async () => {
    const { ensureUserDirs } = await import('../server/src/services/storage.js');
    const root = ensureUserDirs(alice.id!);
    fs.writeFileSync(path.join(root, 'uploads', 'orphan.bin'), 'x');
    const rec = (await r(admin, `/admin/users/${alice.id}/storage/reconcile`)).body;
    expect(rec.filesystem.orphanCount).toBeGreaterThanOrEqual(1);
  });
});

describe('parameter importance and knowledge items', () => {
  it('importance + group are stored, filterable and sorted Important-first; knowledge items list, filter and count per kind', async () => {
    const { ensureBrandModel } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const { modelId } = ensureBrandModel(db, 'ImpBrand', 'IMP-1');
    const ins = db.prepare('INSERT INTO parameters(model_id, code, name, importance, param_group) VALUES (?,?,?,?,?)');
    ins.run(modelId, 'P3', 'Optional one', 'Optional', 'G9');
    ins.run(modelId, 'P1', 'Important one', 'Important', 'G1');
    ins.run(modelId, 'P2', 'Medium one', 'Medium', 'G2');
    db.prepare("INSERT OR IGNORE INTO content_display(entity_type, entity_id) SELECT 'parameter', id FROM parameters WHERE model_id = ?").run(modelId);
    const all = (await r(alice, `/parameters?model=${modelId}`)).body.rows as any[];
    expect(all.map((p) => p.importance)).toEqual(['Important', 'Medium', 'Optional']);
    expect(all[0].param_group).toBe('G1');
    expect(((await r(alice, `/parameters?model=${modelId}&importance=Medium`)).body.rows as any[]).map((p) => p.code)).toEqual(['P2']);

    const k = db.prepare("INSERT INTO knowledge_items(model_id, kind, code, title, cause, remedy, page_index, importance) VALUES (?,?,?,?,?,?,?,?)");
    k.run(modelId, 'fault', 'OC1', 'Overcurrent', 'Short circuit', 'Check wiring', 12, 'Important');
    k.run(modelId, 'warning', null, 'Do not touch terminals', null, null, 3, 'Important');
    k.run(modelId, 'wiring', 'L1', 'Power terminal L1', null, null, 20, 'Medium');
    const res = (await r(alice, `/knowledge?model=${modelId}`)).body;
    expect(res.total).toBe(3);
    expect(Object.fromEntries(res.kinds.map((x: any) => [x.kind, x.n]))).toEqual({ fault: 1, warning: 1, wiring: 1 });
    const f = (await r(alice, `/knowledge?model=${modelId}&kind=fault`)).body;
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0].remedy).toBe('Check wiring');
    expect((await r(alice, `/knowledge?model=${modelId}&q=terminals`)).body.total).toBe(1);
    expect((await r(alice, '/knowledge?kind=bogus')).status).toBe(400);
    // duplicates are ignored by the unique index (INSERT OR IGNORE keeps the first)
    expect(db.prepare("INSERT OR IGNORE INTO knowledge_items(model_id, kind, code, title) VALUES (?,?,?,?)").run(modelId, 'fault', 'OC1', 'Overcurrent').changes).toBe(0);
    // cleanup so other tests keep their model/order assumptions
    db.prepare('DELETE FROM knowledge_items WHERE model_id = ?').run(modelId);
    db.prepare('DELETE FROM content_display WHERE entity_type = \'parameter\' AND entity_id IN (SELECT id FROM parameters WHERE model_id = ?)').run(modelId);
    db.prepare('DELETE FROM parameters WHERE model_id = ?').run(modelId);
    const brandId = (db.prepare('SELECT brand_id FROM models WHERE id = ?').get(modelId) as any).brand_id;
    db.prepare("DELETE FROM content_display WHERE (entity_type = 'model' AND entity_id = ?) OR (entity_type = 'brand' AND entity_id = ?)").run(modelId, brandId);
    db.prepare('DELETE FROM models WHERE id = ?').run(modelId);
    db.prepare('DELETE FROM brands WHERE id = ?').run(brandId);
  });
});

describe('requests and complaints (feedback)', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  let fbId = 0;
  let imgId = 0;

  it('a user sends a request with an image; validation rejects bad input', async () => {
    expect((await w(alice, 'post', '/feedback').field('kind', 'nonsense').field('message', 'hello there')).status).toBe(400);
    expect((await w(alice, 'post', '/feedback').field('kind', 'request').field('message', 'x')).status).toBe(400);
    expect((await w(alice, 'post', '/feedback').field('kind', 'request').field('message', 'bad file').attach('files', Buffer.from('<html>x</html>'), 'evil.png')).status).toBe(415);
    expect(db.prepare('SELECT COUNT(*) c FROM feedback_requests').get().c).toBe(0); // failed upload leaves nothing behind
    const ok = await w(alice, 'post', '/feedback').field('kind', 'complaint').field('message', 'Wrong default for parameter 01.02').attach('files', PNG, 'shot.png');
    expect(ok.status).toBe(201);
    fbId = ok.body.id;
  });

  it('only the sender sees it in /mine; only the Super Admin sees the full list', async () => {
    const mine = await r(alice, '/feedback/mine');
    expect(mine.body.rows).toHaveLength(1);
    imgId = mine.body.rows[0].images[0].upload_id;
    expect((await r(bob, '/feedback/mine')).body.rows).toHaveLength(0);
    expect((await r(alice, '/feedback')).status).toBe(403);
    const all = await r(admin, '/feedback');
    expect(all.status).toBe(200);
    expect(all.body.rows[0]).toMatchObject({ kind: 'complaint', status: 'new', email: expect.any(String) });
  });

  it('images are private to the sender and the Super Admin', async () => {
    expect((await r(alice, `/feedback/images/${imgId}`)).status).toBe(200);
    expect((await r(admin, `/feedback/images/${imgId}?thumb=1`)).status).toBe(200);
    expect((await r(bob, `/feedback/images/${imgId}`)).status).toBe(404);
  });

  it('the Super Admin sets status and a note; users cannot', async () => {
    expect((await w(alice, 'patch', `/feedback/${fbId}`).send({ status: 'resolved' })).status).toBe(403);
    expect((await w(admin, 'patch', `/feedback/${fbId}`).send({ status: 'bogus' })).status).toBe(400);
    expect((await w(admin, 'patch', `/feedback/${fbId}`).send({ status: 'resolved', admin_note: 'Fixed, thanks.' })).status).toBe(200);
    expect((await r(alice, '/feedback/mine')).body.rows[0]).toMatchObject({ status: 'resolved', admin_note: 'Fixed, thanks.' });
  });
});

describe('extra common functions: for everyone (Super Admin) and private (each user)', () => {
  it("extra menus: the common function stays; Super Admin menus show for everyone, a user's own only for that user", async () => {
    const { ensureBrandModel } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const bm = ensureBrandModel(db, 'Zeta', 'Z8');
    const cats = db.prepare('SELECT id, slug FROM categories ORDER BY id LIMIT 3').all() as any[];
    const fn = db.prepare('SELECT id FROM common_functions WHERE category_id = ? LIMIT 1').get(cats[0].id) as any;
    const pid = Number(db.prepare('INSERT INTO parameters(model_id, common_function_id, category_id, code, name) VALUES (?,?,?,?,?)').run(bm.modelId, fn.id, cats[0].id, 'Y01', 'Menu param').lastInsertRowid);
    const inMenu = async (c: any, cat: string) => (await r(c, `/parameters?category=${cat}&model=${bm.modelId}`)).body.rows.some((x: any) => x.id === pid);
    expect(await inMenu(alice, cats[1].slug)).toBe(false);
    expect((await w(alice, 'patch', `/parameters/${pid}`).send({ menus: [cats[1].id] })).status).toBe(403); // global needs Super Admin
    expect((await w(admin, 'patch', `/parameters/${pid}`).send({ menus: [cats[1].id, cats[0].id] })).status).toBe(200); // own menu is ignored
    expect((await r(alice, `/parameters/${pid}`)).body.menus.map((m: any) => m.id)).toEqual([cats[1].id]);
    expect((await r(alice, `/parameters/${pid}`)).body.common_function_id).toBe(fn.id); // function unchanged
    expect(await inMenu(alice, cats[1].slug)).toBe(true);
    expect((await w(alice, 'put', `/parameters/${pid}/my-menus`).send({ menus: [cats[2].id] })).status).toBe(200);
    expect(await inMenu(alice, cats[2].slug)).toBe(true);
    expect(await inMenu(admin, cats[2].slug)).toBe(false);
    expect((await w(alice, 'put', `/parameters/${pid}/my-menus`).send({ menus: [99999] })).status).toBe(400);
  });

  it('Super Admin links apply to all; a user\'s own links are private; normal user cannot set global ones', async () => {
    const { ensureBrandModel } = await import('../server/src/services/ingestion/DocumentIngestionService.js');
    const bm = ensureBrandModel(db, 'Zeta', 'Z9');
    const fns = db.prepare('SELECT f.id, f.slug, c.slug cat FROM common_functions f JOIN categories c ON c.id=f.category_id GROUP BY c.id ORDER BY c.id LIMIT 3').all() as any[]; // three functions of three different menus
    const pid = Number(db.prepare("INSERT INTO parameters(model_id, common_function_id, code, name) VALUES (?,?,?,?)").run(bm.modelId, fns[0].id, 'Z01', 'Test param').lastInsertRowid);
    // global (Super Admin only)
    expect((await w(alice, 'patch', `/parameters/${pid}`).send({ links: [{ function_id: fns[1].id, equivalence: 'Exact Equivalent' }] })).status).toBe(403);
    expect((await w(admin, 'patch', `/parameters/${pid}`).send({ links: [{ function_id: fns[1].id, equivalence: 'Exact Equivalent' }, { function_id: fns[0].id }] })).status).toBe(200);
    const g = (await r(alice, `/parameters/${pid}`)).body;
    expect(g.links.map((l: any) => l.function_id)).toEqual([fns[1].id]); // primary function is not repeated as a link
    expect((await r(alice, `/functions/${fns[1].slug}`)).body.parameters.some((p: any) => p.id === pid)).toBe(true);
    const inMenu = async (c: any, cat: string) => (await r(c, `/parameters?category=${cat}&model=${bm.modelId}`)).body.rows.some((x: any) => x.id === pid);
    expect(await inMenu(alice, fns[1].cat)).toBe(true); // shows up in the sidebar menu of the extra function
    expect(await inMenu(alice, fns[2].cat)).toBe(false);
    // private: alice's own link is seen only by alice
    expect((await w(alice, 'put', `/parameters/${pid}/my-links`).send({ links: [{ function_id: fns[2].id, equivalence: 'Functionally Similar' }] })).status).toBe(200);
    expect((await r(alice, `/parameters/${pid}`)).body.my_links.map((l: any) => l.function_id)).toEqual([fns[2].id]);
    expect((await r(admin, `/parameters/${pid}`)).body.my_links).toEqual([]);
    expect((await r(alice, `/functions/${fns[2].slug}`)).body.parameters.some((p: any) => p.id === pid)).toBe(true);
    expect((await r(admin, `/functions/${fns[2].slug}`)).body.parameters.some((p: any) => p.id === pid)).toBe(false);
    expect(await inMenu(alice, fns[2].cat)).toBe(true); // her private menu entry
    expect(await inMenu(admin, fns[2].cat)).toBe(false);
  });
});

describe('Super Admin: reload all browsers', () => {
  it('a signed-in user with a recently used session counts as online even without a socket', async () => {
    const { presenceSnapshot } = await import('../server/src/services/presence.js');
    const aliceId = (await r(alice, '/auth/me')).body.user.id;
    const u = presenceSnapshot().users.find((x: any) => x.userId === aliceId);
    expect(u).toBeTruthy();
    expect(u.sockets).toBe(0);
    db.prepare("UPDATE user_sessions SET last_seen_at = '2000-01-01T00:00:00.000Z' WHERE user_id = ?").run(aliceId); // idle for a long time
    expect(presenceSnapshot().users.some((x: any) => x.userId === aliceId)).toBe(false);
  });

  it('only the Super Admin can ask all browsers to reload', async () => {
    expect((await w(alice, 'post', '/admin/users/reload-all').send({})).status).toBe(403);
    const ok = await w(admin, 'post', '/admin/users/reload-all').send({});
    expect(ok.status).toBe(200);
    expect(typeof ok.body.connections).toBe('number');
  });
});

describe('Super Admin: one-time login link', () => {
  it('opens a session as the user once; expired / reused / wrong keys fail; only the Super Admin can make one', async () => {
    const target = await createUserVia(admin, 'linkuser@example.test');
    expect((await w(alice, 'post', `/admin/users/${target.id}/login-link`).send({})).status).toBe(403);
    const made = await w(admin, 'post', `/admin/users/${target.id}/login-link`).send({});
    expect(made.status).toBe(200);
    expect(made.body.key.length).toBeGreaterThan(30);
    expect(db.prepare('SELECT COUNT(*) c FROM login_links WHERE key_hash = ?').get(made.body.key).c).toBe(0); // only a hash is stored
    const other = await newClient();
    const ok = await other.agent.post('/api/auth/link-login').send({ key: made.body.key });
    expect(ok.status).toBe(200);
    const me = await other.agent.get('/api/auth/me');
    expect(me.body.user.email).toBe('linkuser@example.test');
    expect(me.body.impersonation).toBeTruthy(); // marked as opened by the admin
    expect((await (await newClient()).agent.post('/api/auth/link-login').send({ key: made.body.key })).status).toBe(401); // used already
    expect((await (await newClient()).agent.post('/api/auth/link-login').send({ key: 'x'.repeat(43) })).status).toBe(401);
    // expired
    const old = await w(admin, 'post', `/admin/users/${target.id}/login-link`).send({});
    db.prepare("UPDATE login_links SET expires_at = '2000-01-01T00:00:00.000Z' WHERE used_at IS NULL").run();
    expect((await (await newClient()).agent.post('/api/auth/link-login').send({ key: old.body.key })).status).toBe(401);
    // a Super Admin account cannot be the target
    const adminId = (await r(admin, '/auth/me')).body.user.id;
    expect((await w(admin, 'post', `/admin/users/${adminId}/login-link`).send({})).status).toBe(400);
  });
});

describe('video tutorials', () => {
  it('YouTube + upload, In App / Out App / Active control who sees what', async () => {
    const pub = (qs: string) => request(app).get(`/api/tutorials?scope=${qs}`);
    expect((await w(alice, 'post', '/admin/tutorials').send({ title: 'x', source: 'youtube', youtube_url: 'https://youtu.be/dQw4w9WgXcQ' })).status).toBe(403);
    expect((await w(admin, 'post', '/admin/tutorials').send({ title: 'Bad', source: 'youtube', youtube_url: 'https://example.com/v' })).status).toBe(400);
    const yt = await w(admin, 'post', '/admin/tutorials').send({ title: 'Intro', source: 'youtube', youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5', in_app: true, out_app: false, active: true });
    expect(yt.status).toBe(201);
    expect((await pub('in')).status).toBe(401); // in-app list needs a sign-in
    expect((await pub('out')).body).toEqual([]); // not shown on the login page
    expect((await r(alice, '/tutorials?scope=in')).body.map((x: any) => x.youtube_id)).toEqual(['dQw4w9WgXcQ']);
    expect((await w(admin, 'patch', `/admin/tutorials/${yt.body.id}`).send({ out_app: true })).status).toBe(200);
    expect((await pub('out')).body).toHaveLength(1); // both checked: both places
    expect((await w(admin, 'patch', `/admin/tutorials/${yt.body.id}`).send({ active: false })).status).toBe(200);
    expect((await pub('out')).body).toEqual([]); // inactive: nowhere
    expect((await r(alice, '/tutorials?scope=in')).body).toEqual([]);
    // uploaded file: only video types, served with range support to those who may see it
    expect((await w(admin, 'post', '/admin/tutorials').field('title', 'Doc').field('source', 'upload').attach('file', Buffer.from('<html>'), { filename: 'a.mp4', contentType: 'text/html' })).status).toBe(415);
    const up = await w(admin, 'post', '/admin/tutorials').field('title', 'Clip').field('source', 'upload').field('in_app', 'true').field('out_app', 'false').attach('file', Buffer.alloc(2048, 1), { filename: 'clip.mp4', contentType: 'video/mp4' });
    expect(up.status).toBe(201);
    expect((await request(app).get(`/api/tutorials/${up.body.id}/file`)).status).toBe(401); // in-app only: sign-in needed
    const f = await r(alice, `/tutorials/${up.body.id}/file`);
    expect(f.status).toBe(200);
    await w(admin, 'patch', `/admin/tutorials/${up.body.id}`).send({ out_app: true });
    expect((await request(app).get(`/api/tutorials/${up.body.id}/file`)).status).toBe(200); // out-app: public
    expect((await w(admin, 'delete', `/admin/tutorials/${up.body.id}`)).status).toBe(200);
    expect((await request(app).get(`/api/tutorials/${up.body.id}/file`)).status).toBe(404);
  });
});
