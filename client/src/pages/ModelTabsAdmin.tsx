import { useState } from 'react';
import { Crumbs, Loading, useAsync } from '../components/ui';
import { ModelAliases } from '../components/SettingsModal';
import { get, patch } from '../lib/api';
import { useModels } from '../lib/models';

/** The "New" badge of each model tab: shown until the date. Set automatically (15 days) when a model is imported; the Super Admin can change or clear it. */
function NewBadgeDates() {
  const { allModels, reloadModels } = useModels();
  const [err, setErr] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const save = async (id: number, v: string | null) => { try { setErr(null); await patch(`/admin/models/${id}/new-until`, { newUntil: v }); reloadModels(); } catch (e: any) { setErr(e.message); } };
  return (
    <div style={{ maxWidth: 860 }}>
      <h2>“New” badge</h2>
      <p className="muted small-text">A freshly imported model gets a “New” badge on its tab for 15 days. Change the date here; clear it to remove the badge. The badge is shown while the date is today or later.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="table-wrap"><table>
        <thead><tr><th>Brand</th><th>Model</th><th>New until</th><th>Status</th><th /></tr></thead>
        <tbody>
          {allModels.map((m) => {
            const on = !!m.new_until && m.new_until >= today;
            return (
              <tr key={m.id}>
                <td>{m.brand}</td><td>{m.name}</td>
                <td><input type="date" aria-label={`New until for ${m.brand} ${m.name}`} defaultValue={m.new_until ?? ''} key={`${m.id}-${m.new_until ?? ''}`} onBlur={(e) => { if ((e.target.value || null) !== (m.new_until ?? null)) save(m.id, e.target.value || null); }} /></td>
                <td><span className={`badge ${on ? 'strong' : 'dashed'}`}>{on ? 'New' : m.new_until ? 'Expired' : 'No badge'}</span></td>
                <td>{m.new_until && <button className="small" onClick={() => save(m.id, null)}>Clear</button>}</td>
              </tr>
            );
          })}
          {!allModels.length && <tr><td colSpan={5} className="empty">No models yet.</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

/** Active / inactive: a deactivated model is hidden from every user everywhere (tabs, parameters, registers, topics, search, library). The data is kept. */
function ModelAvailability() {
  const { reloadModels, reloadDefaults } = useModels();
  const { data, reload } = useAsync<any[]>(() => get('/models', { includeHidden: 1 }), []);
  const [err, setErr] = useState<string | null>(null);
  const set = async (id: number, active: boolean) => {
    try { setErr(null); await patch(`/admin/models/${id}/active`, { active }); reload(); reloadModels(); reloadDefaults(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div style={{ maxWidth: 860 }}>
      <h2>Model availability</h2>
      <p className="muted small-text">Switch a VFD model <strong>Inactive</strong> to make it unavailable to users: its tab, parameters, registers, topics, search results and manuals disappear for them. Nothing is deleted; switch it <strong>Active</strong> again to bring it back. You (Super Admin) still see it in the Admin pages.</p>
      {err && <div className="err" role="alert">{err}</div>}
      {!data ? <Loading /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Brand</th><th>Model</th><th>Parameters</th><th>Registers</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.map((m) => {
              const on = m.active !== 0 && m.visible !== 0;
              return (
                <tr key={m.id} style={on ? undefined : { opacity: 0.65 }}>
                  <td>{m.brand}</td><td>{m.name}</td><td>{m.param_count}</td><td>{m.register_count}</td>
                  <td><span style={{ fontWeight: on ? 650 : 400, color: on ? 'var(--fg)' : 'var(--fg-muted)' }}>{on ? 'Active' : 'Inactive'}</span></td>
                  <td><button className="small" onClick={() => set(m.id, !on)}>{on ? 'Deactivate' : 'Activate'}</button></td>
                </tr>
              );
            })}
            {!data.length && <tr><td colSpan={6} className="empty">No models yet.</td></tr>}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

/** Incoming models (manuals collected, not imported yet): choose which ones users see as "Incoming" tabs. */
function IncomingControl() {
  const { reloadDefaults } = useModels();
  const { data, reload } = useAsync<{ incomingAll?: { brand: string; name: string; label: string; hidden: boolean }[] }>(() => get('/models-defaults'), []);
  const [err, setErr] = useState<string | null>(null);
  const list = data?.incomingAll ?? [];
  const set = async (i: { brand: string; name: string }, hidden: boolean) => {
    try { setErr(null); await patch('/admin/incoming-visibility', { brand: i.brand, name: i.name, hidden }); reload(); reloadDefaults(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div style={{ maxWidth: 860 }}>
      <h2>Incoming models</h2>
      <p className="muted small-text">Manuals that are collected but not imported yet show to users as “Incoming” tabs. <strong>Hide</strong> an entry to remove its tab for users; <strong>Show</strong> brings it back. An entry disappears by itself once the model is imported.</p>
      {err && <div className="err" role="alert">{err}</div>}
      {!data ? <Loading /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Tab label</th><th>Brand</th><th>Model</th><th>Users see it</th><th /></tr></thead>
          <tbody>
            {list.map((i) => (
              <tr key={`${i.brand}|${i.name}`} style={i.hidden ? { opacity: 0.65 } : undefined}>
                <td>{i.label}</td><td>{i.brand}</td><td>{i.name}</td>
                <td><span style={{ fontWeight: i.hidden ? 400 : 650, color: i.hidden ? 'var(--fg-muted)' : 'var(--fg)' }}>{i.hidden ? 'Hidden' : 'Shown'}</span></td>
                <td><button className="small" onClick={() => set(i, !i.hidden)}>{i.hidden ? 'Show' : 'Hide'}</button></td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={5} className="empty">No incoming models.</td></tr>}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

/** Super Admin: default tab names and order of the models for every user, which models and Incoming tabs users can see, and the "New" badge dates. */
const TABS = [
  { id: 'names', label: 'Names & order' },
  { id: 'availability', label: 'Model availability' },
  { id: 'incoming', label: 'Incoming models' },
  { id: 'new', label: '“New” badge' },
] as const;
type TabId = (typeof TABS)[number]['id'];
const TAB_KEY = 'modelTabsAdmin.tab';

export function ModelTabsAdmin() {
  const [tab, setTab] = useState<TabId>(() => {
    try { const v = sessionStorage.getItem(TAB_KEY); return TABS.some((t) => t.id === v) ? (v as TabId) : 'names'; } catch { return 'names'; }
  });
  const pick = (id: TabId) => { setTab(id); try { sessionStorage.setItem(TAB_KEY, id); } catch { /* storage blocked: the tab still works */ } };
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Model Tabs' }]} />
      <h1>Model Tabs</h1>
      <div className="tabs" role="tablist" aria-label="Model Tabs sections" style={{ maxWidth: 860 }}>
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => pick(t.id)}>{t.label}</button>
        ))}
      </div>
      {tab === 'names' && <ModelAliases defaultMode />}
      {tab === 'availability' && <ModelAvailability />}
      {tab === 'incoming' && <IncomingControl />}
      {tab === 'new' && <NewBadgeDates />}
    </div>
  );
}
