import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { del, get, patch, post, put, fmtBytes, fmtDate, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Crumbs, DateField, ErrorBox, Loading, Modal, PasswordInput, useAsync, download } from '../components/ui';
import { confirmDialog } from '../components/dialogs';
import { toast } from '../components/toast';

const TYPES: [string, string][] = [['brand', 'Brands'], ['model', 'Models'], ['category', 'Categories'], ['common_function', 'Common functions'], ['parameter', 'Parameters'], ['modbus_register', 'Modbus registers'], ['document', 'Documents']];

export function AdminContent() {
  const [type, setType] = useState('brand');
  const [q, setQ] = useState('');
  const { data, error, reload, setData } = useAsync<any[]>(() => get(`/admin/content/${type}`, { q }), [type, q]);
  const [drag, setDrag] = useState<number | null>(null);
  const [err, setErr] = useState<any>(null);
  const flag = async (id: number, k: string, v: boolean) => { setData((d) => d?.map((r) => (r.id === id ? { ...r, [k]: v ? 1 : 0 } : r)) ?? d); try { setErr(null); await patch(`/admin/content/${type}/${id}`, { [k]: v }); reload(); } catch (e) { setErr(e); reload(); } };
  const reorder = async (ids: number[]) => { try { await post(`/admin/content/${type}/reorder`, { orderedIds: ids }); reload(); } catch (e) { setErr(e); } };
  const onDrop = (target: number) => {
    if (drag === null || !data || drag === target) return;
    const ids = data.map((r) => r.id).filter((i) => i !== drag);
    ids.splice(ids.indexOf(target), 0, drag);
    setData(ids.map((i) => data.find((r) => r.id === i)));
    reorder(ids);
  };
  const cols: [string, string][] = [['visible', 'Visible'], ['active', 'Active'], ['show_dashboard', 'Dashboard'], ['show_nav', 'Navigation'], ['show_search', 'Search'], ['featured', 'Featured']];
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Content Visibility & Order' }]} />
      <h1>Content Visibility & Display Order</h1>
      <p className="muted prose">Hiding never deletes data and never changes technical values, evidence or verification status. Settings are stored in SQLite (<code>content_display</code>). Drag rows to reorder, or edit the order number.</p>
      <div className="tabs">{TYPES.map(([k, l]) => <button key={k} className={`tab ${type === k ? 'active' : ''}`} onClick={() => setType(k)}>{l}</button>)}</div>
      <input placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} aria-label="Filter" />
      <ErrorBox e={error || err} />
      <div className="table-wrap"><table><thead><tr><th style={{ width: 28 }}></th><th>Item</th><th>Group</th>{cols.map(([, l]) => <th key={l}>{l}</th>)}<th>Order</th></tr></thead><tbody>
        {data?.map((r) => (
          <tr key={r.id} draggable onDragStart={() => setDrag(r.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => onDrop(r.id)} style={r.visible ? undefined : { opacity: 0.55 }}>
            <td style={{ cursor: 'grab' }} aria-hidden>⠿</td><td>{r.label}</td><td className="small-text muted">{r.parent}</td>
            {cols.map(([k, l]) => <td key={k}><input type="checkbox" checked={!!r[k]} onChange={(e) => flag(r.id, k, e.target.checked)} aria-label={`${l}: ${r.label}`} /></td>)}
            <td><input type="number" defaultValue={r.display_order} key={r.display_order} style={{ width: 72 }} onBlur={(e) => Number(e.target.value) !== r.display_order && patch(`/admin/content/${type}/${r.id}`, { display_order: Number(e.target.value) }).then(reload).catch(setErr)} aria-label={`Order: ${r.label}`} /></td></tr>))}
        {data && !data.length && <tr><td colSpan={9} className="empty">No items.</td></tr>}</tbody></table></div>
    </div>
  );
}

// ============ Users & monitoring ============
export function AdminUsers() {
  const { socket, user: me } = useAuth();
  const [sort, setSort] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [onlineFilter, setOnlineFilter] = useState('all');
  const [accessFilter, setAccessFilter] = useState('all');
  const { data: users, reload, error } = useAsync<any[]>(() => get('/admin/users', { sort, q, status, online: onlineFilter, access: accessFilter }), [sort, q, status, onlineFilter, accessFilter]);
  const { data: sum, reload: reloadSum, setData: setSum } = useAsync(() => get('/admin/users/summary'), []);
  const [detail, setDetail] = useState<number | null>(null);
  const [create, setCreate] = useState(false);
  const [setAccessibility, setSetAccessibility] = useState(false);
  const [msg, setMsg] = useState<any>(null);
  useEffect(() => {
    if (!socket) return;
    const h = (p: any) => setSum((s: any) => (s ? { ...s, presence: p } : s));
    socket.on('presence:update', h);
    socket.emit('presence:get', (p: any) => p && !p.error && h(p));
    return () => void socket.off('presence:update', h);
  }, [socket]);
  const refresh = () => { reload(); reloadSum(); };
  const removeUser = async (u: any) => {
    if (!(await confirmDialog(`Delete ${u.email}${u.role === 'super_admin' ? ' (a Super Admin)' : ''}? The account is closed for good: the person is signed out at once, personal details and private bookmarks are removed and their notes are hidden. Payment and audit records stay. This cannot be undone.`, { danger: true, confirmLabel: 'Delete account' }))) return;
    try { await post(`/admin/users/${u.id}/delete`, { confirm: true }); setMsg(null); toast('Account deleted'); refresh(); } catch (e) { setMsg(e); }
  };
  const toggle = async (u: any) => {
    const to = u.status === 'enabled' ? 'disabled' : 'enabled';
    if (to === 'enabled' && u.role === 'super_admin') {
      if (!(await confirmDialog(`Activate the Super Admin ${u.email}? Only one Super Admin can be active at a time: every other Super Admin account (including yours, if you are one) becomes inactive and is signed out immediately.`, { danger: true, confirmLabel: 'Activate and deactivate the others' }))) return;
      try { await patch(`/admin/users/${u.id}`, { status: to }); setMsg(null); toast('Super Admin activated; the other Super Admins are inactive now'); refresh(); } catch (e) { setMsg(e); }
      return;
    }
    if (!(await confirmDialog(to === 'disabled' ? `Disable ${u.email}? All their sessions end immediately. Their data is kept.` : `Re-enable ${u.email}? Previously revoked sessions are NOT restored.`, { danger: true }))) return;
    try { await patch(`/admin/users/${u.id}`, { status: to }); setMsg(null); toast(to === 'disabled' ? 'Account disabled' : 'Account enabled'); refresh(); } catch (e) { setMsg(e); }
  };
  const logoutRemotely = async (u: any) => {
    if (!(await confirmDialog(`Sign ${u.email} out of every device now? They have to sign in again. The account stays enabled.`, { danger: true, confirmLabel: 'Logout remotely' }))) return;
    try { const r = await post(`/admin/users/${u.id}/revoke-all`, {}); setMsg(null); toast(`${r?.revoked ?? 0} session${r?.revoked === 1 ? '' : 's'} signed out`); refresh(); } catch (e) { setMsg(e); }
  };
  const reloadUsers = async () => {
    if (!(await confirmDialog('Reload the page in every browser of every signed-in user now? Unsaved text they are typing is lost. Your own page stays as it is.', { confirmLabel: 'Reload Users' }))) return;
    try { const r = await post('/admin/users/reload-all', {}); setMsg(null); toast(`Reload sent to ${r?.connections ?? 0} browser${r?.connections === 1 ? '' : 's'}`); } catch (e) { setMsg(e); }
  };
  const [loginAs, setLoginAs] = useState<any>(null);
  const P = sum?.presence;
  const closeMenu = (e: React.SyntheticEvent<HTMLElement>) => e.currentTarget.closest('details')?.removeAttribute('open');
  // the menu list is position: fixed (the table wrapper would clip it): place it under the button, or above when there is no room
  const placeMenu = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const d = e.currentTarget;
    if (!d.open) return;
    const list = d.querySelector('.more-menu-list') as HTMLElement | null;
    const sum = d.querySelector('summary');
    if (!list || !sum) return;
    const r = sum.getBoundingClientRect();
    const h = list.offsetHeight || 90;
    list.style.left = `${Math.max(8, r.right - list.offsetWidth)}px`;
    list.style.top = `${r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
    // closes on any click outside the menu, on Escape, or on scroll
    const stop = () => { window.removeEventListener('scroll', close, true); document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); d.removeEventListener('toggle', onToggleEnd); };
    const close = () => { d.removeAttribute('open'); stop(); };
    const onDown = (ev: Event) => { if (!d.contains(ev.target as Node)) close(); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') close(); };
    const onToggleEnd = () => { if (!d.open) stop(); };
    window.addEventListener('scroll', close, true);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    d.addEventListener('toggle', onToggleEnd);
  };
  return (
    <div className="page">
      <div className="row between"><h1>Users</h1><button className="primary" onClick={() => setCreate(true)}>Create user</button></div>
      <ErrorBox e={error || (msg instanceof Error ? msg : null)} />
      {sum && (
        <div className="stat-grid users-stats">
          {([['Users', sum.total], ['Online now', P?.uniqueOnlineUsers], ['Disabled', sum.disabled], ['Never logged in', sum.neverLoggedIn], ['Premium users', sum.premiumUsers, 'Enabled users with Pro access, including active trials and Super Admins'], ['Subscribed users', sum.subscribedUsers, 'Enabled users with a currently running subscription']] as [string, number | undefined, string?][]).map(([l, v, hint]) => <div className="stat" key={l} title={hint}><b>{v ?? '...'}</b><span>{l}</span></div>)}
        </div>
      )}
      {sum && <p className="small-text muted" style={{ marginTop: -8 }}>Open sessions: {sum.activeSessions} · live connections: {P?.socketConnections ?? '…'}. One person can have several sessions (devices) and connections (tabs).</p>}
      <div className="row users-filters" style={{ margin: '10px 0' }}>
        <input placeholder="Search users…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option></select>
        <select value={onlineFilter} onChange={(e) => setOnlineFilter(e.target.value)} aria-label="Online status"><option value="all">Online: All</option><option value="online">Online</option><option value="offline">Offline</option></select>
        <select value={accessFilter} onChange={(e) => setAccessFilter(e.target.value)} aria-label="Subscription access"><option value="all">Access: All</option><option value="free">Free</option><option value="subscribed">Subscribed</option></select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="">Sort: id</option><option value="storage_bytes">Sort: storage used</option><option value="last_login_at">Sort: last login</option><option value="created_at">Sort: registered</option><option value="files">Sort: uploads</option><option value="comments_active">Sort: comments</option></select>
        <button type="button" className="small" style={{ marginLeft: 'auto' }} onClick={reloadUsers} title="Reload the page in every browser of the signed-in users">Reload users</button>
        <button type="button" className="small" onClick={() => setSetAccessibility(true)}>Set accessibility</button>
      </div>
      <div className="table-wrap"><table className="rtable users-table"><thead><tr><th>User</th><th>Status</th><th>Type</th><th>Last login</th><th>Activity</th><th>Storage</th><th></th></tr></thead><tbody>
        {users?.map((u) => {
          const online = P?.users.find((x: any) => x.userId === u.id);
          const self = u.id === me?.id;
          const accountType = u.role === 'super_admin' ? 'Superadmin' : u.role === 'advisor' ? 'Advisor' : u.has_active_subscription ? 'Paid' : 'Free';
          return (
            <tr key={u.id}>
              <td className="rt-main"><a href="#" onClick={(e) => { e.preventDefault(); setDetail(u.id); }}>{u.email}</a><div className="small-text muted">{[u.display_name, u.company].filter(Boolean).join(' · ') || `#${u.id}`}{u.role === 'super_admin' ? <> · <b>Super Admin</b></> : u.role === 'advisor' && <> · <b>Advisor</b></>}</div></td>
              <td data-label="Status">{u.status !== 'enabled' ? <span className="badge dashed">Disabled</span> : online ? <span className="badge solid">Online</span> : <span className="badge">Offline</span>}</td>
              <td data-label="Type"><span className={`badge ${accountType === 'Paid' ? 'solid' : ''}`}>{accountType}</span></td>
              <td className="small-text" data-label="Last login">{u.last_login_at ? fmtDate(u.last_login_at) : 'Never'}<div className="muted">{u.login_count} logins</div></td>
              <td className="small-text" data-label="Activity">{u.comments_active} comments · {u.annotations_total} notes · {u.bookmarks} bookmarks</td>
              <td className="small-text rt-wide" data-label="Storage">{fmtBytes(u.storage_bytes)} / {fmtBytes(u.quota_bytes)}<div className="mini-bar"><i style={{ width: `${Math.min(100, (u.storage_bytes / (u.quota_bytes || 1)) * 100)}%` }} /></div></td>
              <td className="rt-actions"><div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                <button className="small" onClick={() => setDetail(u.id)}>Details</button>
                {!self && u.role !== 'super_admin' && u.status === 'enabled' && <button className="small primary" title="Open the app as this user (2 hours). Your admin session stays active." onClick={() => setLoginAs(u)}>Login as</button>}
                {!self && <details className="more-menu" onToggle={placeMenu}><summary className="small" aria-label="More actions">⋯</summary><div className="more-menu-list" onClick={closeMenu}><button type="button" onClick={() => logoutRemotely(u)}>Logout remotely</button><button type="button" onClick={() => toggle(u)}>{u.status === 'enabled' ? 'Disable account' : 'Enable account'}</button><button type="button" className="danger" onClick={() => removeUser(u)}>Delete account</button></div></details>}
              </div></td>
            </tr>);
        })}
        {users && !users.length && <tr><td colSpan={7} className="empty">No users found.</td></tr>}</tbody></table></div>
      {loginAs && <LoginAsModal u={loginAs} onClose={() => setLoginAs(null)} />}
      {detail && <UserDetail id={detail} onClose={() => { setDetail(null); refresh(); }} />}
      {create && <CreateUser onClose={() => { setCreate(false); refresh(); }} />}
      {setAccessibility && <BulkAccessibility userIds={users?.map((u) => u.id) ?? []} onClose={() => setSetAccessibility(false)} onApplied={() => { setSetAccessibility(false); refresh(); }} />}
    </div>
  );
}

function BulkAccessibility({ userIds, onClose, onApplied }: { userIds: number[]; onClose: () => void; onApplied: () => void }) {
  const [days, setDays] = useState('30');
  const [err, setErr] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { get('/admin/users/full-access-bulk').then((result: any) => { if (Number.isInteger(result?.days) && result.days >= 0 && result.days <= 36500) setDays(String(result.days)); }).catch(setErr); }, []);
  const apply = async (all: boolean) => {
    const value = Number(days);
    if (!Number.isInteger(value) || value < 0 || value > 36500) { setErr(new Error('Enter a whole number from 0 to 36500.')); return; }
    setSaving(true);
    try {
      const result = await post('/admin/users/full-access-bulk', all ? { days: value, all: true } : { days: value, userIds });
      toast(value === 0 ? `Free access removed for ${result.updated} users` : `Free access set for ${result.updated} users`);
      onApplied();
    } catch (e) { setErr(e); setSaving(false); }
  };
  return (
    <Modal title="Set accessibility" onClose={onClose}>
      <div className="field">
        <label htmlFor="bulk-access-days">Free full access (days)</label>
        <input id="bulk-access-days" type="number" min={0} max={36500} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
        <p className="small-text muted">Registered days are deducted from this allowance. Accounts older than the allowance get no free full access; 0 removes it.</p>
      </div>
      <ErrorBox e={err} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="small primary" onClick={() => apply(true)} disabled={saving}>Apply for all</button>
      </div>
    </Modal>
  );
}

/** "Login as": confirm, plus a one-time link (30 minutes) to open the same user in another browser. */
function LoginAsModal({ u, onClose }: { u: any; onClose: () => void }) {
  const [link, setLink] = useState<{ key: string; minutes: number } | null>(null);
  const [err, setErr] = useState<any>(null);
  useEffect(() => { post(`/admin/users/${u.id}/login-link`, {}).then(setLink).catch(setErr); }, [u.id]);
  const url = link ? `${window.location.origin}/login-link?key=${link.key}` : '';
  const copy = () => {
    const done = () => toast('Link copied');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => toast('Copy failed', 'error'));
    else toast('Copy failed', 'error');
  };
  return (
    <Modal title="Please confirm" onClose={onClose}>
      <p style={{ marginTop: 0 }}>Sign in as {u.email}? You will see the app exactly as this user. Use "Return to admin" to come back.</p>
      <div className="field">
        <label htmlFor="la-link">Login link for another browser <span className="muted small-text">— works once, valid {link?.minutes ?? 30} minutes</span></label>
        <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
          <input id="la-link" readOnly value={url || 'Creating the link…'} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
          <button type="button" className="small" onClick={copy} disabled={!url} aria-label="Copy link" title="Copy link">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
          </button>
        </div>
        <p className="small-text muted" style={{ margin: '4px 0 0' }}>Anyone who opens this link gets into this account, so share it only with yourself.</p>
      </div>
      <ErrorBox e={err} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" onClick={async () => { try { await post(`/admin/users/${u.id}/impersonate`, {}); window.location.assign('/'); } catch (e) { setErr(e); } }}>Confirm</button>
      </div>
    </Modal>
  );
}

function CreateUser({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ email: '', password: '', role: 'user', displayName: '' });
  const [err, setErr] = useState<any>(null);
  return (
    <Modal title="Create user" onClose={onClose}>
      <div className="field"><label>Full name *</label><input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></div>
      <div className="field"><label>Email</label><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      <div className="field"><label>Temporary password (user must change it at first login)</label><PasswordInput value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
      <div className="field"><label>Role</label><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="user">Normal User</option><option value="advisor">Advisor</option><option value="super_admin">Super Admin</option></select></div>
      <ErrorBox e={err} />
      <button className="primary" onClick={async () => { try { await post('/admin/users', f); onClose(); } catch (e) { setErr(e); } }}>Create</button>
    </Modal>
  );
}

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function UserDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: u, reload } = useAsync(() => get(`/admin/users/${id}`), [id]);
  const { data: rec } = useAsync(() => get(`/admin/users/${id}/storage/reconcile`), [id]);
  const [msg, setMsg] = useState<any>(null);
  const [lim, setLim] = useState<any>(null);
  const [newPw, setNewPw] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [fa, setFa] = useState('');
  const [tab, setTab] = useState('overview');
  const [dev, setDev] = useState({ pcs: 1, phones: 1 });
  useEffect(() => { if (u) setDev({ pcs: u.max_pcs ?? 1, phones: u.max_phones ?? 1 }); }, [u?.max_pcs, u?.max_phones]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (u) setFa(u.full_access_until ? toLocalInput(new Date(u.full_access_until)) : ''); }, [u?.full_access_until]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (u) setLim({ quotaMB: Math.round(u.limits.quotaBytes / 1048576), fileMB: Math.round(u.limits.maxFileBytes / 1048576), att: u.limits.maxAttachmentsPerComment }); }, [u]);
  const run = async (fn: () => Promise<any>) => { try { const r = await fn(); if (r?.temporaryPassword || r?.note) setMsg(r); else { setMsg(null); toast('Done'); } reload(); } catch (e) { setMsg(e); } }; // a plain {ok:true} is not shown; a temporary password / note is
  if (!u || !lim) return <Modal title="User" onClose={onClose}><Loading /></Modal>;
  const s = u.storage;
  const online = u.presence.length > 0;
  const pct = Math.min(100, s.percent ?? 0);
  return (
    <Modal title={u.email} onClose={onClose} wide>
      <div className="ud-head">
        <div className="ud-badges">
          <span className={`badge ${u.role === 'super_admin' ? 'solid' : ''}`}>{u.role === 'super_admin' ? 'Super Admin' : u.role === 'advisor' ? 'Advisor' : 'Normal User'}</span>
          <span className={`badge ${u.status === 'enabled' ? 'strong' : 'dashed'}`}>{u.status}</span>
          {online ? <span className="badge solid">online · {u.presence.length} tab(s)</span> : <span className="badge dashed">offline</span>}
          <span className="small-text muted">#{u.id}{u.company ? ` · ${u.company}` : ''}</span>
        </div>
        <div className="ud-stats">
          <div><b>{fmtDate(u.created_at)}</b><span>Registered</span></div>
          <div><b>{u.last_login_at ? fmtDate(u.last_login_at) : '—'}</b><span>Last login</span></div>
          <div><b>{u.login_count}</b><span>Logins ({u.failed_login_count} failed)</span></div>
          <div><b>{fmtBytes(s.total)}</b><span>of {fmtBytes(u.limits.quotaBytes)} ({pct}%)</span></div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {([['overview', 'Overview'], ['access', 'Access & security'], ['storage', 'Storage & limits'], ['devices', 'Devices'], ['sessions', `Sessions (${u.sessions.length})`], ['history', 'Login history']] as [string, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <ErrorBox e={msg instanceof Error ? msg : null} />
      {msg && !(msg instanceof Error) && <div className="ok-box small-text">{msg.note && <div>{msg.note}</div>}{msg.temporaryPassword && <div>Temporary password: <b className="mono">{msg.temporaryPassword}</b></div>}</div>}
      {tab === 'overview' && (<>
        <table className="ud-table"><tbody>
          <tr><th>ID</th><td>{u.id}</td></tr><tr><th>Role</th><td>{u.role}</td></tr><tr><th>Status</th><td>{u.status}</td></tr><tr><th>Registered</th><td>{fmtDate(u.created_at)}</td></tr><tr><th>Last login</th><td>{fmtDate(u.last_login_at)}</td></tr><tr><th>Logins / failed</th><td>{u.login_count} / {u.failed_login_count}</td></tr>
          <tr><th>Full access until</th><td>{u.full_access_until ? <>{fmtDate(u.full_access_until)} {new Date(u.full_access_until) > new Date() ? <span className="badge solid">active</span> : <span className="badge dashed">expired</span>}</> : '—'}</td></tr><tr><th>Phone</th><td>{u.phone ?? '—'}</td></tr><tr><th>Company</th><td>{u.company ?? '—'}</td></tr><tr><th>Designation</th><td>{u.designation ?? '—'}</td></tr></tbody></table>
        <p className="small-text muted">Content counts (private items are never shown here): {u.counts.annotations} annotations ({u.counts.public_annotations} public), {u.counts.bookmarks} bookmarks, {u.counts.folders} folders.</p>
      </>)}
      {tab === 'access' && (<div className="ud-sections">
        <section><h3>Role &amp; sessions</h3><div className="row">
          <select value={u.role} onChange={(e) => run(() => patch(`/admin/users/${u.id}`, { role: e.target.value }))} aria-label="Role"><option value="user">Normal User</option><option value="advisor">Advisor</option><option value="super_admin">Super Admin</option></select>
            <button className="small" onClick={async () => (await confirmDialog('Generate a one-time temporary password? All sessions of this user will end.')) && run(() => post(`/admin/users/${u.id}/reset-password`))}>Reset password</button>
            <button className="small" onClick={() => run(() => post(`/admin/users/${u.id}/revoke-all`, {}))}>Log out all sessions</button></div></section>
        <section><h3>Free full access until</h3>
          <div className="row">
            <DateField withTime label="Full access until" value={fa} onChange={setFa} />
            <button className="small primary" onClick={() => run(() => patch(`/admin/users/${u.id}`, { fullAccessUntil: fa ? new Date(fa).toISOString() : null }))}>Save date</button>
            <button className="small" onClick={() => { const d = new Date(Date.now() + 2 * 86400000); setFa(toLocalInput(d)); }}>+2 days from now</button>
            <button className="small" onClick={() => run(() => patch(`/admin/users/${u.id}`, { fullAccessUntil: null }))}>Remove</button></div>
          <div className="small-text faint">Until this date the user has Pro features without a subscription. After it passes, a subscription is needed.</div>
        </section>
        <section><h3>Set password</h3>
          <div className="row"><PasswordInput value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" placeholder="New password for this user" />
            <button className="small primary" disabled={!newPw} onClick={async () => (await confirmDialog(`Set this password for ${u.email}? All sessions of this user will end.`)) && run(async () => { const r = await post(`/admin/users/${u.id}/reset-password`, { password: newPw, mustChange }); setNewPw(''); return r; })}>Set password</button></div>
          <label style={{ margin: '6px 0 0', display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />Require the user to change it at next login</label>
        </section>
      </div>)}
      {tab === 'devices' && (<div className="ud-sections">
        <section><h3>Devices at the same time</h3>
          <div className="small-text faint" style={{ marginBottom: 6 }}>Signed in now: {u.sessions.filter((x: any) => !x.revoked_at && new Date(x.expires_at) > new Date() && x.device_type === 'pc').length} PC · {u.sessions.filter((x: any) => !x.revoked_at && new Date(x.expires_at) > new Date() && x.device_type === 'phone').length} phone</div>
          <div className="row">
            <label>PCs <input type="number" min={1} max={20} value={dev.pcs} onChange={(e) => setDev({ ...dev, pcs: Number(e.target.value) })} style={{ width: 70 }} /></label>
            <label>Phones <input type="number" min={1} max={20} value={dev.phones} onChange={(e) => setDev({ ...dev, phones: Number(e.target.value) })} style={{ width: 70 }} /></label>
            <button className="small primary" onClick={() => run(() => patch(`/admin/users/${u.id}`, { maxPcs: dev.pcs, maxPhones: dev.phones }))}>Save</button>
            {u.device_limit_custom && <button className="small" onClick={() => run(() => patch(`/admin/users/${u.id}`, { useDefaultDeviceLimits: true }))}>Use global default</button>}</div>
          <div className="small-text faint">How many PCs and phones can be signed in to this account at once ({u.device_limit_custom ? 'set for this user' : 'global default'}). A new sign-in beyond the limit signs out the oldest session of that device type. Super Admin accounts have no limit.</div>
        </section>
      </div>)}
      {tab === 'storage' && (<div className="ud-sections">
        <section><h3>Usage</h3><div className="ud-bar"><div style={{ width: `${pct}%` }} /></div><table className="ud-table"><tbody>
          <tr><th>Total used</th><td>{fmtBytes(s.total)} ({s.percent}% of {fmtBytes(u.limits.quotaBytes)})</td></tr><tr><th>Remaining</th><td>{fmtBytes(s.remaining)}</td></tr>
          <tr><th>Files</th><td>{s.files}</td></tr><tr><th>Images</th><td>{fmtBytes(s.images)}</td></tr><tr><th>Comment attachments</th><td>{fmtBytes(s.attachments)}</td></tr><tr><th>Documents</th><td>{fmtBytes(s.documents)}</td></tr><tr><th>Exports</th><td>{fmtBytes(s.exports)}</td></tr><tr><th>Thumbnails</th><td>{fmtBytes(s.thumbnails)}</td></tr></tbody></table>
          {rec && <div className="small-text" style={{ marginTop: 6 }}><b>Filesystem reconciliation:</b> {fmtBytes(rec.filesystem.filesystemBytes)} in {rec.filesystem.filesystemFiles} files on disk · missing files: {rec.filesystem.missingFileUploadIds.length} · size mismatches: {rec.filesystem.sizeMismatchUploadIds.length} · orphan files: {rec.filesystem.orphanCount}
            {(rec.filesystem.missingFileUploadIds.length > 0 || rec.filesystem.orphanCount > 0) && <span className="badge warn" style={{ marginLeft: 4 }}>inconsistent</span>}</div>}
        </section>
        <section><h3>Limits</h3>
          <div className="row"><label style={{ margin: 0 }}>Quota MB <input type="number" style={{ width: 80 }} value={lim.quotaMB} onChange={(e) => setLim({ ...lim, quotaMB: e.target.value })} /></label><label style={{ margin: 0 }}>Max file MB <input type="number" style={{ width: 70 }} value={lim.fileMB} onChange={(e) => setLim({ ...lim, fileMB: e.target.value })} /></label><label style={{ margin: 0 }}>Images / comment <input type="number" style={{ width: 60 }} value={lim.att} onChange={(e) => setLim({ ...lim, att: e.target.value })} /></label>
            <button className="small primary" onClick={() => run(() => put(`/admin/users/${u.id}/limits`, { quotaBytes: Math.round(lim.quotaMB * 1048576), maxFileBytes: Math.round(lim.fileMB * 1048576), maxAttachmentsPerComment: Number(lim.att) }))}>Save</button>
          </div>
        </section>
      </div>)}
      {tab === 'sessions' && (<div className="table-wrap"><table><thead><tr><th>#</th><th>Device</th><th>IP</th><th>Created</th><th>Last seen</th><th>Expires</th><th>State</th><th></th></tr></thead><tbody>{u.sessions.map((x: any) => {
        const live = u.presence.some((c: any) => c.sessionId === x.id);
        const active = !x.revoked_at && new Date(x.expires_at) > new Date();
        return <tr key={x.id}><td>{x.id}</td><td className="small-text">{(x.user_agent ?? '').slice(0, 60)}</td><td className="small-text">{x.ip}</td><td className="small-text">{fmtDate(x.created_at)}</td><td className="small-text">{fmtDate(x.last_seen_at)}</td><td className="small-text">{fmtDate(x.expires_at)}</td>
          <td>{x.revoked_at ? <span className="badge dashed">revoked: {x.revoke_reason}</span> : active ? <span className="badge strong">active{live ? ' · connected' : ''}</span> : <span className="badge dashed">expired</span>}</td>
          <td>{active && <button className="small" onClick={async () => (await confirmDialog('Log out this session only?')) && run(() => post(`/admin/sessions/${x.id}/revoke`, {}))}>Log out</button>}</td></tr>;
      })}</tbody></table></div>)}
      {tab === 'history' && (<div className="table-wrap" style={{ maxHeight: 200, overflow: 'auto' }}><table><tbody>{u.loginHistory.map((h: any, i: number) => <tr key={i}><td className="small-text">{fmtDate(h.created_at)}</td><td>{h.success ? 'success' : 'FAILED'}</td><td className="small-text">{h.reason}</td><td className="small-text">{h.ip}</td></tr>)}</tbody></table></div>)}
    </Modal>
  );
}

// ============ Logs ============
export function AdminLogs() {
  const [tab, setTab] = useState<'activity' | 'audit'>('activity');
  const [event, setEvent] = useState('');
  const [user, setUser] = useState('');
  const { data } = useAsync(() => (tab === 'activity' ? get('/admin/activity', { event, user, limit: 200 }) : get('/admin/audit', { limit: 200 })), [tab, event, user]);
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Activity & Audit Logs' }]} />
      <h1>Activity & Audit Logs</h1>
      <div className="tabs"><button className={`tab ${tab === 'activity' ? 'active' : ''}`} onClick={() => setTab('activity')}>User activity</button><button className={`tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>Technical-record audit trail</button></div>
      {tab === 'activity' && <div className="row" style={{ marginBottom: 8 }}><input placeholder="Event contains…" value={event} onChange={(e) => setEvent(e.target.value)} /><input placeholder="User id" value={user} onChange={(e) => setUser(e.target.value)} style={{ width: 90 }} /></div>}
      <div className="table-wrap"><table>
        {tab === 'activity' ? (<><thead><tr><th>When</th><th>Event</th><th>User</th><th>Actor</th><th>Entity</th><th>Details</th></tr></thead><tbody>{data?.rows.map((r: any) => <tr key={r.id}><td className="small-text">{fmtDate(r.created_at)}</td><td><span className="badge">{r.event_type}</span></td><td className="small-text">{r.user_email ?? '—'}</td><td className="small-text">{r.actor_email !== r.user_email ? r.actor_email : ''}</td><td className="small-text">{r.entity_type ? `${r.entity_type} #${r.entity_id}` : ''}</td><td className="mono small-text">{r.metadata ? JSON.stringify(r.metadata).slice(0, 160) : ''}</td></tr>)}</tbody></>)
          : (<><thead><tr><th>When</th><th>Entity</th><th>Operation</th><th>Source</th><th>Job</th><th>Change</th></tr></thead><tbody>{data?.rows.map((r: any) => <tr key={r.id}><td className="small-text">{fmtDate(r.created_at)}</td><td className="small-text">{r.entity_type} #{r.entity_id}</td><td>{r.operation}</td><td className="small-text">{r.source}</td><td>{r.import_job_id ?? ''}</td><td className="mono small-text">{(r.previous_json ?? '').slice(0, 80)} → {(r.new_json ?? '').slice(0, 120)}</td></tr>)}</tbody></>)}
      </table></div>
      {data && <p className="small-text muted">{data.total} entries (showing latest 200)</p>}
    </div>
  );
}

// ============ Settings & backups ============
export function AdminSettings({ embedded }: { embedded?: boolean } = {}) {
  const { data: s, reload, setData: setS } = useAsync(() => get('/admin/settings'), []);
  const { data: backups, reload: reloadB } = useAsync<any[]>(() => get('/admin/backups'), []);
  const [msg, setMsg] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('general');
  const [draft, setDraft] = useState<any>(null); // edits are kept here until "Save changes"
  useEffect(() => { if (s && !draft) setDraft(s); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = draft;
  const setD = (k: string, v: unknown) => setDraft((x: any) => ({ ...x, [k]: v }));
  const TAB_KEYS: Record<string, string[]> = {
    general: ['registration_enabled', 'default_max_pcs', 'default_max_phones', 'app_title'],
    google: ['google_login_enabled', 'google_client_id'],
    mail: ['notify_email', 'registration_otp_enabled', 'notify_on_register', 'notify_on_payment', 'notify_on_message', 'notify_on_subscription'],
    backups: [],
  };
  // each tab saves only its own fields
  const changed = s && d ? (TAB_KEYS[tab] ?? []).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(s[k])) : [];
  const saveAll = async () => {
    const body: Record<string, unknown> = {};
    for (const k of changed) body[k] = k === 'default_max_pcs' || k === 'default_max_phones' ? Number(d[k]) : typeof d[k] === 'string' && k !== 'app_title' ? d[k].trim() : d[k];
    setBusy(true);
    try { const r = await patch('/admin/settings', body); setS((x: any) => ({ ...x, ...Object.fromEntries(changed.map((k) => [k, r[k]])) })); setDraft((x: any) => ({ ...x, ...Object.fromEntries(changed.map((k) => [k, r[k]])) })); setMsg(null); toast('Saved'); } catch (e) { setMsg(e); } finally { setBusy(false); }
  };
  const discard = () => setDraft((x: any) => ({ ...x, ...Object.fromEntries(changed.map((k) => [k, s[k]])) }));
  return (
    <div className={embedded ? '' : 'page'}>
      {!embedded && <Crumbs items={[{ label: 'Admin' }, { label: 'Application Settings' }]} />}
      {!embedded && <h1>Application Settings</h1>}
      <div className="tabs" role="tablist" style={{ maxWidth: 640, marginBottom: 12 }}>
        {([['general', 'General'], ['google', 'Google sign-in'], ['mail', 'E-mail'], ['backups', 'Backups']] as [string, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <ErrorBox e={msg instanceof Error ? msg : null} />
      {tab === 'general' && s && d && (
        <div className="card" style={{ maxWidth: 640 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--fg)', fontWeight: 400 }}><input type="checkbox" checked={!!d.registration_enabled} onChange={(e) => setD('registration_enabled', e.target.checked)} /> Allow new user registration (currently: <b>{s.registration_enabled ? 'enabled' : 'disabled'}</b>)</label>
          <p className="small-text muted">When disabled, new registrations are rejected; existing users can still sign in. New registrations always receive the Normal User role.</p>
          <div className="field"><label>Devices per account at the same time (default for all users)</label>
            <div className="row"><label>PCs <input type="number" min={1} max={20} value={d.default_max_pcs ?? ''} style={{ width: 70 }} onChange={(e) => setD('default_max_pcs', e.target.value)} /></label>
              <label>Phones <input type="number" min={1} max={20} value={d.default_max_phones ?? ''} style={{ width: 70 }} onChange={(e) => setD('default_max_phones', e.target.value)} /></label></div>
            <p className="small-text muted" style={{ margin: 0 }}>A new sign-in beyond the limit signs out the oldest session of that device type. A limit set on a user's Devices tab wins. Super Admin has no limit.</p></div>
          <div className="field"><label>Application title</label><input value={d.app_title ?? ''} onChange={(e) => setD('app_title', e.target.value)} /></div>
        </div>)}
      {tab === 'google' && s && d && (
        <div className="card stack" style={{ maxWidth: 640, marginTop: 12 }}>
          <h3 style={{ margin: 0 }}>Sign in with Google</h3>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--fg)', fontWeight: 400 }}><input type="checkbox" checked={!!d.google_login_enabled} onChange={(e) => setD('google_login_enabled', e.target.checked)} /> Allow users to sign in / sign up with Google</label>
          <div className="field"><label htmlFor="g-cid">Google OAuth client ID</label><input id="g-cid" style={{ width: '100%' }} placeholder="1234567890-abc….apps.googleusercontent.com" value={d.google_client_id ?? ''} onChange={(e) => setD('google_client_id', e.target.value)} /></div>
          <p className="small-text muted" style={{ margin: 0 }}>
            Create a <b>Web application</b> OAuth client in Google Cloud Console (APIs &amp; Services → Credentials) and add <b>{window.location.origin}</b> under “Authorized JavaScript origins”. No client secret is needed.
            A Google user with the same e-mail address as an existing account is linked to it. A new e-mail address creates a Normal User (when registration is open) with the free full-access period.
          </p>
        </div>)}
      {tab === 'mail' && s && d && <MailSettings s={d} setD={setD} setMsg={setMsg} />}
      {changed.length > 0 && (
        <div className="save-bar" role="region" aria-label="Unsaved changes">
          <span>{changed.length} unsaved change{changed.length > 1 ? 's' : ''} in this tab</span>
          <button type="button" onClick={discard} disabled={busy}>Discard</button>
          <button type="button" className="primary" onClick={saveAll} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      )}
      {tab === 'backups' && (<>
      <h2 style={{ marginTop: 0 }}>Database backups</h2>
      <div className="row"><button className="primary" disabled={busy} onClick={async () => { setBusy(true); try { setMsg(await post('/admin/backups')); reloadB(); } catch (e) { setMsg(e); } finally { setBusy(false); } }}>Create verified backup now</button>
        <button onClick={() => download('/export?scope=taxonomy&format=json')}>Export taxonomy JSON</button></div>
      {msg && !(msg instanceof Error) && <div className="ok-box small-text mono">{JSON.stringify(msg)}</div>}
      <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>#</th><th>File</th><th>Operation</th><th>Size</th><th>Verified</th><th>Created</th><th></th></tr></thead><tbody>
        {backups?.map((b) => <tr key={b.id}><td>{b.id}</td><td className="mono small-text">{b.file_rel_path}</td><td>{b.operation}</td><td>{fmtBytes(b.size_bytes ?? 0)}</td><td>{b.verified ? '✓' : '✗'}</td><td className="small-text">{fmtDate(b.created_at)}</td><td><a className="btn small" href={`/api/admin/backups/${b.id}/download`}>Download</a></td></tr>)}
        {backups && !backups.length && <tr><td colSpan={7} className="empty">No backups yet.</td></tr>}</tbody></table></div>
      <p className="small-text muted prose">Restore: stop the app, replace <code>database/vfd-knowledge.db</code> with a backup file (delete any <code>-wal</code>/<code>-shm</code> files), start the app. Backups are taken automatically before each import and before schema migrations.</p>
      </>)}
    </div>
  );
}

/** Super Admin: HTTP cache duration and generated manual-page cache cleanup. */
export function AdminCache() {
  const { data: settings, error, setData } = useAsync<any>(() => get('/admin/settings'), []);
  const [days, setDays] = useState('1');
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<any>(null);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState<any>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const status = await get('/admin/cache/manual-pages/status');
        if (cancelled) return;
        setCacheStatus(status);
        if (status.running) timer = setTimeout(poll, 1000);
      } catch (e) { if (!cancelled) setActionError(e); }
    };
    void poll();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [cacheStatus?.running]);
  useEffect(() => {
    if (settings) setDays(String(settings.manual_page_cache_days ?? 1));
  }, [settings?.manual_page_cache_days]);
  const save = async () => {
    setSaving(true); setActionError(null); setMessage('');
    try {
      const updated = await patch('/admin/settings', { manual_page_cache_days: Number(days) });
      setData(updated);
      setMessage('Cache duration saved.');
      toast('Cache duration saved');
    } catch (e) { setActionError(e); } finally { setSaving(false); }
  };
  const clear = async () => {
    if (!(await confirmDialog('Delete the generated manual page images and text-position cache? They will be recreated as pages are requested.', { danger: true, confirmLabel: 'Delete page caches' }))) return;
    setClearing(true); setActionError(null); setMessage('');
    try {
      const result = await post('/admin/cache/manual-pages/clear', {});
      setCacheStatus(await get('/admin/cache/manual-pages/status'));
      setMessage(`Cleared ${result.files} cached file${result.files === 1 ? '' : 's'}.`);
      toast('Manual page cache cleared');
    } catch (e) { setActionError(e); } finally { setClearing(false); }
  };
  const startCache = async () => {
    setActionError(null); setMessage('');
    try {
      setCacheStatus(await post('/admin/cache/manual-pages/start', {}));
      toast('Manual page cache started');
    } catch (e) { setActionError(e); }
  };
  const validDays = /^\d+$/.test(days) && Number(days) <= 365;
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Super Admin' }, { label: 'System' }, { label: 'Cache' }]} />
      <h1>Cache</h1>
      {error && <ErrorBox e={error} />}
      <ErrorBox e={actionError instanceof Error ? actionError : null} />
      {message && <div className="ok-box small-text">{message}</div>}
      <div className="grid2" style={{ alignItems: 'start' }}>
      <section className="card stack" style={{ maxWidth: 680 }}>
        <div>
          <h2 style={{ margin: '0 0 6px' }}>Manual page API cache</h2>
          <p className="small-text muted" style={{ margin: 0 }}>Set how long browsers may reuse manual page data, rendered page images, and selectable-text positions before requesting them again.</p>
        </div>
        <div className="field" style={{ maxWidth: 240 }}>
          <label htmlFor="manual-page-cache-days">Cache duration (days)</label>
          <input id="manual-page-cache-days" type="number" min={0} max={365} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
          <span className="small-text muted">0 disables browser caching. Maximum: 365 days.</span>
        </div>
        <div className="row"><button type="button" className="primary" disabled={!validDays || saving} onClick={save}>{saving ? 'Saving…' : 'Save cache duration'}</button></div>
        <hr />
        <div>
          <h3 style={{ margin: '0 0 6px' }}>Generated page cache</h3>
          <p className="small-text muted" style={{ margin: 0 }}>Delete server-side rendered page images and text-position files. They are regenerated when requested. Browsers may retain previously cached responses until their current cache duration expires.</p>
        </div>
        <div className="row"><button type="button" disabled={clearing || cacheStatus?.running} onClick={clear}>{clearing ? 'Deleting…' : `Delete manual page caches (${(cacheStatus?.cached ?? 0).toLocaleString()} cached pages)`}</button></div>
      </section>
      <section className="card stack" style={{ maxWidth: 680 }} aria-live="polite">
        <div>
          <h2 style={{ margin: '0 0 6px' }}>Page image cache</h2>
          <p className="small-text muted" style={{ margin: 0 }}>Render all pages from imported VFD PDF manuals into the server cache. The job runs in the background and updates progress here.</p>
        </div>
        <div>
          <div><b>Total page images cached</b></div>
          <div style={{ fontSize: '1.35rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{cacheStatus ? `${cacheStatus.cached.toLocaleString()} of ${cacheStatus.total.toLocaleString()}` : 'Loading…'}</div>
        </div>
        {cacheStatus?.running && <div className="stack" style={{ gap: 6 }}>
          <progress max={Math.max(cacheStatus.total, 1)} value={cacheStatus.completed} style={{ width: '100%' }} />
          <span className="small-text">{cacheStatus.completed.toLocaleString()} done · {cacheStatus.left.toLocaleString()} left{cacheStatus.failed ? ` · ${cacheStatus.failed.toLocaleString()} failed` : ''}</span>
          {cacheStatus.current && <span className="small-text muted">Caching {cacheStatus.current}</span>}
        </div>}
        {!cacheStatus?.running && cacheStatus?.failed > 0 && <p className="small-text" role="status">Finished with {cacheStatus.failed.toLocaleString()} page{cacheStatus.failed === 1 ? '' : 's'} that could not be cached.</p>}
        <div className="row"><button type="button" className="primary" disabled={!cacheStatus || cacheStatus.running || !cacheStatus.total || cacheStatus.cached >= cacheStatus.total} onClick={startCache}>{cacheStatus?.running ? 'Caching pages…' : cacheStatus?.total && cacheStatus.cached >= cacheStatus.total ? 'All pages cached' : 'Start cache'}</button></div>
      </section>
      </div>
    </div>
  );
}

// ============ User settings (self) ============
export function MySettings({ embedded }: { embedded?: boolean } = {}) {
  const { user, settings, updateSettings, refresh } = useAuth();
  const { data: st } = useAsync(() => get('/me/storage'), []);
  const { data: sessions, reload } = useAsync<any[]>(() => get('/auth/sessions'), []);
  const [p, setP] = useState({ displayName: user?.displayName ?? '', phone: user?.phone ?? '', company: user?.company ?? '', designation: user?.designation ?? '' });
  const [msg, setMsg] = useState<any>(null);
  return (
    <div className={embedded ? '' : 'page'}>
      {!embedded && <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Settings' }]} />}
      {!embedded && <h1>Settings</h1>}
      <div className="grid2">
        <div className="card"><h2>Profile</h2><p className="muted small-text">{user?.email}</p>
          {(['displayName', 'phone', 'company', 'designation'] as const).map((k) => <div className="field" key={k}><label>{({ displayName: 'Full name *', phone: 'Phone', company: 'Company', designation: 'Designation' })[k]}</label><input value={(p as any)[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></div>)}
          <ErrorBox e={msg instanceof Error ? msg : null} />
          <div className="row"><button className="primary" disabled={p.displayName.trim().length < 2} onClick={async () => { try { await patch('/auth/profile', p); setMsg({ ok: true }); refresh(); } catch (e) { setMsg(e); } }}>Save profile</button>{!embedded && <Link className="btn" to="/settings/password">Change password</Link>}</div></div>
        <div className="card"><h2>Preferences</h2>
          <div className="field"><label>Language of explanations</label><select value={settings?.language} onChange={(e) => updateSettings({ language: e.target.value as any })}><option value="en">English</option></select></div>
          <div className="field"><label>Theme</label><select value={settings?.theme} onChange={(e) => updateSettings({ theme: e.target.value as any })}><option value="light">Light (black & white)</option><option value="dark">Dark</option><option value="system">System</option></select></div>
          <h3>Your storage</h3>{st && <div className="small-text">{fmtBytes(st.total)} of {fmtBytes(st.quota)} used ({st.percent}%) · {st.files} files · max file {fmtBytes(st.maxFileBytes)}</div>}</div>
      </div>
      <h2 style={{ marginTop: 20 }}>Active sessions</h2>
      <div className="table-wrap"><table><thead><tr><th>Device</th><th>Created</th><th>Last seen</th><th>Expires</th><th></th></tr></thead><tbody>{sessions?.filter((s) => !s.revoked_at && new Date(s.expires_at) > new Date()).map((s) => <tr key={s.id}><td className="small-text">{(s.user_agent ?? '').slice(0, 70)} {s.current && <span className="badge solid">this session</span>}</td><td className="small-text">{fmtDate(s.created_at)}</td><td className="small-text">{fmtDate(s.last_seen_at)}</td><td className="small-text">{fmtDate(s.expires_at)}</td><td>{!s.current && <button className="small" onClick={async () => { await del(`/auth/sessions/${s.id}`); reload(); }}>Sign out</button>}</td></tr>)}</tbody></table></div>
    </div>
  );
}

/** E-mail notifications to the administrator: who gets them and for which events. The SMTP server itself is set in .env. */
function MailSettings({ s, setD, setMsg }: { s: any; setD: (k: string, v: unknown) => void; setMsg: (m: any) => void }) {
  const { data: mail, reload } = useAsync(() => get('/admin/mail'), []);
  const [busy, setBusy] = useState(false);
  const save = setD;
  const test = async () => {
    setBusy(true);
    try { const r = await post('/admin/mail/test', {}); setMsg({ ok: true, note: `Test e-mail sent to ${r.to}.` }); } catch (e) { setMsg(e); } finally { setBusy(false); }
  };
  return (
    <div className="card stack" style={{ maxWidth: 640, marginTop: 12 }}>
      <h3 style={{ margin: 0 }}>E-mail notifications</h3>
      {mail && (mail.configured
        ? <div className="ok-box small-text">SMTP is set: <b>{mail.host}:{mail.port}</b>, sending as <b>{mail.from}</b>.</div>
        : <div className="err small-text">SMTP is <b>not configured</b>. Add <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and <code>SMTP_FROM</code> to the <code>.env</code> file and restart the server.</div>)}
      <div className="field"><label htmlFor="n-mail">Send notifications to</label><input id="n-mail" type="email" style={{ width: '100%' }} placeholder="you@example.com" value={s.notify_email ?? ''} onChange={(e) => save('notify_email', e.target.value)} /></div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--fg)', fontWeight: 400 }}><input type="checkbox" checked={s.registration_otp_enabled !== false} onChange={(e) => save('registration_otp_enabled', e.target.checked)} /> Confirm new registrations with an e-mail code (OTP) — form sign-ups only, needs SMTP</label>
      {([['notify_on_register', 'A user registers'], ['notify_on_payment', 'A user submits a payment'], ['notify_on_message', 'A user sends a message (request / complaint)'], ['notify_on_subscription', 'A user changes the subscription type (monthly ↔ yearly)']] as const).map(([k, l]) => (
        <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--fg)', fontWeight: 400 }}><input type="checkbox" checked={s[k] !== false} onChange={(e) => save(k, e.target.checked)} /> Mail me when {l.charAt(0).toLowerCase() + l.slice(1)}</label>
      ))}
      <div className="row"><button disabled={busy || !mail?.configured} onClick={test}>{busy ? 'Sending…' : 'Send test e-mail'}</button></div>
    </div>
  );
}
