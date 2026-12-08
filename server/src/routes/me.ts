import { Router } from 'express';
import { ah, badRequest } from '../lib/http.js';
import { getDb } from '../db/index.js';
import { getUserSettings, setUserSetting, USER_SETTING_DEFAULTS } from '../services/settings.js';
import { storageUsage } from '../services/storage.js';
import { userLimits } from '../services/settings.js';

/** Current user's own preferences & storage. The user id always comes from the session, never the request. */
export const meRouter = Router();

const COLORS = ['yellow', 'green', 'blue', 'pink', 'orange', 'purple'];

function validate(key: string, v: any) {
  switch (key) {
    case 'annotation_display':
      if (typeof v !== 'object' || v === null) throw badRequest('annotation_display must be an object');
      return { showOthersPublic: v.showOthersPublic !== false, showOwn: v.showOwn !== false, showHighlightBackgrounds: v.showHighlightBackgrounds !== false };
    case 'highlight_mode':
      return !!v;
    case 'default_highlight_color':
      if (!COLORS.includes(v)) throw badRequest('invalid color');
      return v;
    case 'split_view': {
      const ratio = Number(v?.ratio);
      return {
        enabled: !!v?.enabled,
        ratio: Number.isFinite(ratio) ? Math.min(0.85, Math.max(0.15, ratio)) : 0.55,
        collapsed: v?.collapsed === 'left' || v?.collapsed === 'right' ? v.collapsed : null,
      };
    }
    case 'language':
      if (!['en', 'bn'].includes(v)) throw badRequest('language must be en or bn');
      return v;
    case 'theme':
      if (!['light', 'dark', 'system'].includes(v)) throw badRequest('theme must be light, dark or system');
      return v;
    case 'accent':
      if (!['mono', 'blue', 'green', 'red', 'orange', 'purple', 'teal'].includes(v)) throw badRequest('invalid accent');
      return v;
    case 'page_transition_ms': {
      const ms = Number(v);
      if (!Number.isFinite(ms)) throw badRequest('page_transition_ms must be a number');
      return Math.min(2000, Math.max(100, Math.round(ms)));
    }
    case 'page_transition':
      if (!['none', 'fade', 'slide-up', 'slide-left', 'slide-right', 'zoom-in', 'zoom-out', 'blur', 'flip'].includes(v)) throw badRequest('invalid page_transition');
      return v;
    case 'explanation_levels_open':
      if (!Array.isArray(v)) throw badRequest('must be an array');
      return v.filter((x) => typeof x === 'string').slice(0, 10);
    case 'selected_model': {
      if (v === null) return null;
      const id = Number(v);
      if (!Number.isInteger(id) || !getDb().prepare('SELECT 1 FROM models WHERE id = ?').get(id)) throw badRequest('unknown model');
      return id;
    }
    case 'ui_settings': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw badRequest('ui_settings must be an object');
      return { show_verification_filter: v.show_verification_filter === true, show_evidence_filter: v.show_evidence_filter === true, show_export_csv: v.show_export_csv === true, show_export_json: v.show_export_json === true, show_searchable_text: v.show_searchable_text === true, importance_filter_style: v.importance_filter_style === 'stars' ? 'stars' : 'dropdown', access_filter_style: v.access_filter_style === 'buttons' ? 'buttons' : 'dropdown', selection_menu_autohide: v.selection_menu_autohide !== false, show_verification_column: v.show_verification_column !== false, compact_ui: v.compact_ui === true, multi_tab_view: v.multi_tab_view !== false, multi_tab_view_mobile: v.multi_tab_view_mobile === true, tab_tooltip_pos: v.tab_tooltip_pos === 'bottom' ? 'bottom' : 'top', sticky_model_tabs: v.sticky_model_tabs !== false, show_model_tabs_in_drawer: v.show_model_tabs_in_drawer === true, use_regex_search: v.use_regex_search === true, show_regex_mobile: v.show_regex_mobile === true, relative_manual_page_tray: v.relative_manual_page_tray !== false };
    }
    case 'model_order':
      if (!Array.isArray(v)) throw badRequest('model_order must be an array');
      return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    case 'hidden_models':
      if (!Array.isArray(v)) throw badRequest('hidden_models must be an array');
      return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    case 'model_aliases': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw badRequest('model_aliases must be an object');
      const out: Record<string, string> = {};
      for (const [k, a] of Object.entries(v)) {
        if (!/^\d+$/.test(k)) throw badRequest('invalid model id');
        const alias = String(a ?? '').trim();
        if (!alias) continue; // empty = no alias (tab shows the model name)
        if (alias.length > 16) throw badRequest('alias must be at most 16 characters');
        out[k] = alias;
      }
      return out;
    }
    case 'model_icons': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw badRequest('model_icons must be an object');
      const out: Record<string, string> = {};
      for (const [k, a] of Object.entries(v)) {
        if (!/^\d+$/.test(k)) throw badRequest('invalid model id');
        const icon = String(a ?? '').trim();
        if (!icon) continue; // empty = no icon
        const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(icon)];
        if (parts.length !== 1 || icon.length > 16) throw badRequest('icon must be a single character or emoji');
        out[k] = icon;
      }
      return out;
    }
    default:
      throw badRequest(`Unknown setting: ${key}`);
  }
}

meRouter.get('/settings', ah(async (req, res) => res.json(getUserSettings(req.user!.id))));

meRouter.patch(
  '/settings',
  ah(async (req, res) => {
    const body = req.body ?? {};
    if ('userId' in body || 'user_id' in body) throw badRequest('user id cannot be supplied');
    for (const [k, v] of Object.entries(body)) {
      if (!(k in USER_SETTING_DEFAULTS)) throw badRequest(`Unknown setting: ${k}`);
      setUserSetting(req.user!.id, k, validate(k, v));
    }
    res.json(getUserSettings(req.user!.id));
  }),
);

/** "Back to default" for the UI settings tab: removes the user's own values of these keys, so the defaults apply again. */
const UI_KEYS = ['ui_settings', 'theme', 'accent', 'page_transition', 'page_transition_ms'];
meRouter.post(
  '/settings/reset-ui',
  ah(async (req, res) => {
    const ph = UI_KEYS.map(() => '?').join(',');
    getDb().prepare(`DELETE FROM user_settings WHERE user_id = ? AND key IN (${ph})`).run(req.user!.id, ...UI_KEYS);
    res.json(getUserSettings(req.user!.id));
  }),
);

meRouter.get(
  '/storage',
  ah(async (req, res) => {
    const lim = userLimits(req.user!.id);
    const u = storageUsage(req.user!.id);
    res.json({ ...u, quota: lim.quotaBytes, remaining: Math.max(0, lim.quotaBytes - u.total), percent: lim.quotaBytes ? +((u.total / lim.quotaBytes) * 100).toFixed(2) : 0, maxFileBytes: lim.maxFileBytes });
  }),
);

// ---------------- page notes: one rich-text note per user and page ----------------
const NOTE_TAGS = new Set(['p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'span', 'font', 'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'hr']);
const esc = (t: string) => t.replace(/&(?!(?:amp|lt|gt|quot|nbsp|#\d+);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cssColor = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\)|[a-z]{3,20})$/i;

/** Keeps a small allow-list of tags and style properties; images, scripts, events and unknown tags never survive. */
export function sanitizeNote(input: string): string {
  const out: string[] = [];
  let last = 0;
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\s*\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    out.push(esc(input.slice(last, m.index)));
    last = m.index + m[0].length;
    const tag = m[1].toLowerCase();
    if (!NOTE_TAGS.has(tag)) continue;
    if (m[0].startsWith('</')) { out.push(`</${tag}>`); continue; }
    const attrs: string[] = [];
    const style = /\sstyle\s*=\s*"([^"]*)"/i.exec(m[2])?.[1] ?? /\sstyle\s*=\s*'([^']*)'/i.exec(m[2])?.[1];
    if (style) {
      const keep: string[] = [];
      for (const d of style.split(';')) {
        const [k, ...r] = d.split(':');
        const key = k?.trim().toLowerCase();
        const val = r.join(':').trim();
        if ((key === 'color' || key === 'background-color') && cssColor.test(val)) keep.push(`${key}:${val}`);
        else if (key === 'text-align' && /^(left|right|center|justify)$/.test(val)) keep.push(`${key}:${val}`);
        else if (key === 'font-weight' && /^(bold|normal|[1-9]00)$/.test(val)) keep.push(`${key}:${val}`);
        else if (key === 'font-style' && /^(italic|normal)$/.test(val)) keep.push(`${key}:${val}`);
        else if (key === 'text-decoration' && /^(underline|line-through|none|underline line-through|line-through underline)$/.test(val)) keep.push(`${key}:${val}`);
        else if (key === 'font-size' && /^\d{1,2}(px|pt|em|rem)$/.test(val)) keep.push(`${key}:${val}`);
      }
      if (keep.length) attrs.push(` style="${keep.join(';')}"`);
    }
    if (tag === 'font') { const c = /\scolor\s*=\s*"([^"]*)"/i.exec(m[2])?.[1]; if (c && cssColor.test(c)) attrs.push(` color="${c}"`); }
    if (tag === 'a') {
      const h = /\shref\s*=\s*"([^"]*)"/i.exec(m[2])?.[1]?.replace(/&amp;/g, '&');
      if (h && /^(https?:\/\/|mailto:|\/)/i.test(h)) attrs.push(` href="${h.replace(/"/g, '&quot;').replace(/&/g, '&amp;')}" target="_blank" rel="noopener noreferrer"`);
    }
    out.push(`<${tag}${attrs.join('')}${tag === 'br' || tag === 'hr' ? ' /' : ''}>`);
  }
  out.push(esc(input.slice(last)));
  return out.join('');
}

const notePath = (v: unknown) => {
  const p = String(v ?? '');
  if (!p.startsWith('/') || p.length > 300) throw badRequest('invalid path');
  return p;
};

meRouter.get('/page-note', ah(async (req, res) => {
  const r = getDb().prepare('SELECT html, updated_at FROM user_page_notes WHERE user_id = ? AND path = ?').get(req.user!.id, notePath(req.query.path)) as any;
  res.json({ html: r?.html ?? '', updated_at: r?.updated_at ?? null });
}));

meRouter.put('/page-note', ah(async (req, res) => {
  const path = notePath(req.body?.path);
  const html = sanitizeNote(String(req.body?.html ?? ''));
  if (html.length > 60000) throw badRequest('The note is too long.');
  const plain = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  const db = getDb();
  if (!plain) db.prepare('DELETE FROM user_page_notes WHERE user_id = ? AND path = ?').run(req.user!.id, path);
  else db.prepare("INSERT INTO user_page_notes(user_id, path, html, updated_at) VALUES (?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(user_id, path) DO UPDATE SET html = excluded.html, updated_at = excluded.updated_at").run(req.user!.id, path, html);
  res.json({ ok: true, html: plain ? html : '' });
}));

// ---------------- Sort data: the user's own row order on a list page ----------------
meRouter.put('/param-order', ah(async (req, res) => {
  const scope = String(req.body?.scope ?? '').slice(0, 200);
  const offset = Math.max(0, Math.floor(Number(req.body?.offset) || 0));
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 500) : [];
  if (!scope || !ids.length) throw badRequest('scope and ids are required');
  const db = getDb();
  const up = db.prepare('INSERT INTO user_param_order(user_id, scope, parameter_id, pos) SELECT ?, ?, id, ? FROM parameters WHERE id = ? ON CONFLICT(user_id, scope, parameter_id) DO UPDATE SET pos = excluded.pos');
  db.transaction(() => ids.forEach((id: number, i: number) => up.run(req.user!.id, scope, offset + i, id)))();
  res.json({ ok: true });
}));

meRouter.put('/register-order', ah(async (req, res) => {
  const scope = String(req.body?.scope ?? '').slice(0, 200);
  const offset = Math.max(0, Math.floor(Number(req.body?.offset) || 0));
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 500) : [];
  if (!scope || !ids.length) throw badRequest('scope and ids are required');
  const db = getDb();
  const up = db.prepare('INSERT INTO user_register_order(user_id, scope, register_id, pos) SELECT ?, ?, id, ? FROM modbus_registers WHERE id = ? ON CONFLICT(user_id, scope, register_id) DO UPDATE SET pos = excluded.pos');
  db.transaction(() => ids.forEach((id: number, i: number) => up.run(req.user!.id, scope, offset + i, id)))();
  res.json({ ok: true });
}));

meRouter.delete('/param-order', ah(async (req, res) => {
  const scope = String(req.query.scope ?? '').slice(0, 200);
  if (!scope) throw badRequest('scope is required');
  getDb().prepare('DELETE FROM user_param_order WHERE user_id = ? AND scope = ?').run(req.user!.id, scope);
  res.json({ ok: true });
}));
