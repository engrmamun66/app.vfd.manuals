import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { parseJson } from '../lib/util.js';

/** Global application settings (Super Admin controlled). */
export const APP_SETTING_DEFAULTS: Record<string, unknown> = {
  registration_enabled: true,
  registration_otp_enabled: true, // e-mail code for form registrations (needs SMTP; Google sign-up skips it)
  google_login_enabled: false,
  notify_email: '',
  notify_on_register: true,
  notify_on_payment: true,
  notify_on_message: true,
  notify_on_subscription: true,
  google_client_id: '',
  app_title: 'VFD Knowledge Hub',
  default_language: 'en',
  new_model_days: 15, // a newly imported model carries the "New" tab badge for this many days
  manual_page_cache_days: 1, // private HTTP cache lifetime for manual page APIs; 0 disables browser caching
  default_max_pcs: 1, // PCs that can be signed in to one account at once (a user's own limit wins)
  default_max_phones: 1, // phones that can be signed in to one account at once
  default_model_aliases: {}, // Super Admin default tab labels { [modelId]: label }; users' own aliases win
  default_model_order: [], // Super Admin default tab order (model ids); users' own order wins
  hidden_incoming: [], // Incoming (not yet imported) models the Super Admin hides from users: keys "brand|name" as in data/incoming-models.json
  bulk_full_access_days: 30,
  allowed_image_types: ['image/jpeg', 'image/png', 'image/webp'],
};

export function getAppSetting<T = unknown>(key: string): T {
  const row = getDb().prepare('SELECT value_json FROM app_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
  return (row ? parseJson(row.value_json, APP_SETTING_DEFAULTS[key]) : APP_SETTING_DEFAULTS[key]) as T;
}
export function getAllAppSettings() {
  const out: Record<string, unknown> = { ...APP_SETTING_DEFAULTS };
  for (const r of getDb().prepare('SELECT key, value_json FROM app_settings').all() as { key: string; value_json: string }[])
    out[r.key] = parseJson(r.value_json, null);
  return out;
}
export function setAppSetting(key: string, value: unknown, userId: number) {
  getDb()
    .prepare(
      `INSERT INTO app_settings(key, value_json, updated_by_user_id, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by_user_id=excluded.updated_by_user_id, updated_at=excluded.updated_at`,
    )
    .run(key, JSON.stringify(value), userId, new Date().toISOString());
}

/** Per-user preferences (layout, annotation display, language...). Keys are allowlisted. */
export const USER_SETTING_DEFAULTS: Record<string, unknown> = {
  annotation_display: { showOthersPublic: true, showOwn: true, showHighlightBackgrounds: true },
  highlight_mode: true,
  default_highlight_color: 'green',
  split_view: { enabled: false, ratio: 0.55, collapsed: null },
  language: 'en',
  theme: 'light',
  accent: 'mono', // theme accent color: mono (black/white) | blue | green | red | orange | purple | teal
  explanation_levels_open: ['short'],
  selected_model: null, // model id used as the global filter on every page (null = all models)
  model_aliases: {}, // { [modelId]: short tab label }
  model_icons: {}, // { [modelId]: one emoji/symbol shown before the tab name }
  ui_settings: { show_verification_filter: false, show_evidence_filter: false, show_export_csv: false, show_export_json: false, show_searchable_text: false, importance_filter_style: 'dropdown', access_filter_style: 'dropdown', selection_menu_autohide: true, show_verification_column: true, compact_ui: false, multi_tab_view: true, multi_tab_view_mobile: false, tab_tooltip_pos: 'top', sticky_model_tabs: true, show_model_tabs_in_drawer: false, use_regex_search: false, show_regex_mobile: false, relative_manual_page_tray: false }, // optional list filters / display preferences
  page_transition_ms: 300, // duration of that animation in milliseconds
  page_transition: 'slide-up', // animation played when navigating between pages
  model_order: [], // personal tab/list order: model ids, first = leftmost
  hidden_models: [], // model ids switched Off (not shown as tabs)
};

export function getUserSettings(userId: number) {
  const out: Record<string, unknown> = structuredClone(USER_SETTING_DEFAULTS);
  for (const r of getDb().prepare('SELECT key, value_json FROM user_settings WHERE user_id = ?').all(userId) as { key: string; value_json: string }[])
    if (r.key in USER_SETTING_DEFAULTS) out[r.key] = parseJson(r.value_json, USER_SETTING_DEFAULTS[r.key]);
  return out;
}
export function setUserSetting(userId: number, key: string, value: unknown) {
  getDb()
    .prepare(
      `INSERT INTO user_settings(user_id, key, value_json, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(user_id, key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
    )
    .run(userId, key, JSON.stringify(value), new Date().toISOString());
}

export function userLimits(userId: number) {
  const r = getDb().prepare('SELECT * FROM user_storage_limits WHERE user_id = ?').get(userId) as any;
  return {
    quotaBytes: r?.quota_bytes ?? config.defaultQuotaBytes,
    maxFileBytes: r?.max_file_bytes ?? config.defaultMaxUploadBytes,
    maxAttachmentsPerComment: r?.max_attachments_per_comment ?? config.defaultMaxAttachments,
  };
}
