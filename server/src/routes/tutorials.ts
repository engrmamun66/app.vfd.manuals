import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { ah, badRequest, HttpError, intParam, notFound, str } from '../lib/http.js';
import { logActivity } from '../lib/audit.js';
import { parseCookies, resolveSession } from '../auth/sessions.js';

/**
 * Video tutorials shown as a playlist: on the login / registration page ("Out app") and inside the app ("In app").
 * The Super Admin adds a YouTube link or uploads a video file. Only active videos are shown to users.
 */
const dir = () => path.join(config.storageDir, 'tutorials');
const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const VIDEO_TYPES: Record<string, string> = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/ogg': '.ogv', 'video/quicktime': '.mov' };

const COLS = 'id, title, description, kind, youtube_id, file_name, mime, size_bytes, in_app, out_app, active, sort_order, created_at';

/** YouTube video id from a watch / youtu.be / embed / shorts / live link (or a bare 11-character id). */
export function youtubeId(input: string): string | null {
  const t = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(t)) return t;
  let u: URL;
  try { u = new URL(t.startsWith('http') ? t : `https://${t}`); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/); id = m ? m[1] : null; }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

const flag = (v: unknown, dflt: boolean) => (v === undefined || v === null || v === '' ? dflt : v === true || v === 1 || v === '1' || v === 'true' || v === 'on');

// ---------------- public / user side (mounted before the sign-in gate: the login page needs it) ----------------
export const tutorialsPublicRouter = Router();

const signedIn = (req: any) => !!resolveSession(parseCookies(req.headers.cookie)[config.sessionCookie]);

tutorialsPublicRouter.get(
  '/',
  ah(async (req, res) => {
    const scope = req.query.scope === 'in' ? 'in' : 'out';
    if (scope === 'in' && !signedIn(req)) throw new HttpError(401, 'Sign in to see the tutorials.');
    const rows = getDb().prepare(`SELECT ${COLS} FROM tutorial_videos WHERE active = 1 AND ${scope === 'in' ? 'in_app' : 'out_app'} = 1 ORDER BY sort_order, id`).all() as any[];
    res.json(rows.map(({ in_app, out_app, active, ...r }) => r));
  }),
);

/** The video file (range requests work, so the player can seek). Out-app videos are public; in-app videos need a session. */
tutorialsPublicRouter.get(
  '/:id/file',
  ah(async (req, res) => {
    const id = intParam(req.params.id, 'id', { required: true })!;
    const v = getDb().prepare('SELECT * FROM tutorial_videos WHERE id = ? AND active = 1 AND kind = ?').get(id, 'upload') as any;
    if (!v || !v.file_path) throw notFound('Video not found');
    if (!v.out_app && !(v.in_app && signedIn(req))) throw new HttpError(401, 'Sign in to watch this video.');
    const file = path.join(dir(), path.basename(v.file_path));
    if (!fs.existsSync(file)) throw notFound('Video file is missing');
    res.setHeader('Content-Type', v.mime || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(file);
  }),
);

// ---------------- Super Admin ----------------
export const tutorialsAdminRouter = Router();

fs.mkdirSync(dir(), { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => { fs.mkdirSync(dir(), { recursive: true }); cb(null, dir()); },
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(12).toString('hex')}${VIDEO_TYPES[file.mimetype] ?? '.bin'}`),
  }),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => (VIDEO_TYPES[file.mimetype] ? cb(null, true) : cb(new HttpError(415, 'Only MP4, WebM, OGG or MOV video files are accepted.') as any)),
});

const removeFile = (file: string | null | undefined) => { if (file) fs.rmSync(path.join(dir(), path.basename(file)), { force: true }); };

tutorialsAdminRouter.get('/', ah(async (_req, res) => res.json(getDb().prepare(`SELECT ${COLS} FROM tutorial_videos ORDER BY sort_order, id`).all())));

tutorialsAdminRouter.post(
  '/',
  upload.single('file'),
  ah(async (req, res) => {
    const db = getDb();
    const file = (req as any).file as { filename: string; originalname: string; mimetype: string; size: number } | undefined;
    try {
      const title = str(req.body.title, 'title', { required: true, max: 160 })!;
      const description = str(req.body.description, 'description', { max: 1000 });
      const source = req.body.source === 'upload' ? 'upload' : 'youtube';
      let yt: string | null = null;
      if (source === 'youtube') {
        yt = youtubeId(String(req.body.youtube_url || ''));
        if (!yt) throw badRequest('That does not look like a YouTube link. Paste a link such as https://www.youtube.com/watch?v=… or https://youtu.be/…');
      } else if (!file) throw badRequest('Choose a video file to upload.');
      const next = ((db.prepare('SELECT COALESCE(MAX(sort_order), 0) m FROM tutorial_videos').get() as any).m ?? 0) + 10;
      const id = Number(
        db
          .prepare('INSERT INTO tutorial_videos(title, description, kind, youtube_id, file_path, file_name, mime, size_bytes, in_app, out_app, active, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(title, description, source === 'upload' ? 'upload' : 'youtube', yt, file?.filename ?? null, file?.originalname?.slice(0, 200) ?? null, file?.mimetype ?? null, file?.size ?? null, flag(req.body.in_app, true) ? 1 : 0, flag(req.body.out_app, false) ? 1 : 0, flag(req.body.active, true) ? 1 : 0, next).lastInsertRowid,
      );
      logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_tutorial_add', entityType: 'tutorial', entityId: id, meta: { title, source } });
      res.status(201).json({ id });
    } catch (e) {
      removeFile(file?.filename); // nothing is kept when the entry is refused
      throw e;
    }
  }),
);

tutorialsAdminRouter.patch(
  '/:id',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const v = db.prepare('SELECT * FROM tutorial_videos WHERE id = ?').get(id) as any;
    if (!v) throw notFound();
    const ch: Record<string, unknown> = {};
    if (req.body.title !== undefined) ch.title = str(req.body.title, 'title', { required: true, max: 160 });
    if (req.body.description !== undefined) ch.description = str(req.body.description, 'description', { max: 1000 });
    if (req.body.in_app !== undefined) ch.in_app = flag(req.body.in_app, true) ? 1 : 0;
    if (req.body.out_app !== undefined) ch.out_app = flag(req.body.out_app, false) ? 1 : 0;
    if (req.body.active !== undefined) ch.active = flag(req.body.active, true) ? 1 : 0;
    if (req.body.youtube_url !== undefined) {
      if (v.kind !== 'youtube') throw badRequest('This is an uploaded video; it has no YouTube link.');
      const yt = youtubeId(String(req.body.youtube_url));
      if (!yt) throw badRequest('That does not look like a YouTube link.');
      ch.youtube_id = yt;
    }
    if (!Object.keys(ch).length) throw badRequest('Nothing to update');
    db.prepare(`UPDATE tutorial_videos SET ${Object.keys(ch).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(ch), new Date().toISOString(), id);
    logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_tutorial_edit', entityType: 'tutorial', entityId: id, meta: ch });
    res.json({ ok: true });
  }),
);

/** Moves a video one place up or down in the playlist. */
tutorialsAdminRouter.post(
  '/:id/move',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const dirn = req.body.dir === 'up' ? 'up' : 'down';
    const all = db.prepare('SELECT id FROM tutorial_videos ORDER BY sort_order, id').all() as { id: number }[];
    const i = all.findIndex((x) => x.id === id);
    if (i < 0) throw notFound();
    const j = dirn === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < all.length) [all[i], all[j]] = [all[j], all[i]];
    db.transaction(() => all.forEach((x, k) => db.prepare('UPDATE tutorial_videos SET sort_order = ? WHERE id = ?').run((k + 1) * 10, x.id)))();
    res.json({ ok: true });
  }),
);

tutorialsAdminRouter.delete(
  '/:id',
  ah(async (req, res) => {
    const db = getDb();
    const id = intParam(req.params.id, 'id', { required: true })!;
    const v = db.prepare('SELECT * FROM tutorial_videos WHERE id = ?').get(id) as any;
    if (!v) throw notFound();
    db.prepare('DELETE FROM tutorial_videos WHERE id = ?').run(id);
    removeFile(v.file_path);
    logActivity({ userId: req.user!.id, actorUserId: req.user!.id, event: 'admin_tutorial_delete', entityType: 'tutorial', entityId: id, meta: { title: v.title } });
    res.json({ ok: true });
  }),
);
