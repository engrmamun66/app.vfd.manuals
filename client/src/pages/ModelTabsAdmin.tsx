import { useState } from 'react';
import { Crumbs } from '../components/ui';
import { ModelAliases } from '../components/SettingsModal';
import { patch } from '../lib/api';
import { useModels } from '../lib/models';

/** The "New" badge of each model tab: shown until the date. Set automatically (15 days) when a model is imported; the Super Admin can change or clear it. */
function NewBadgeDates() {
  const { allModels, reloadModels } = useModels();
  const [err, setErr] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const save = async (id: number, v: string | null) => { try { setErr(null); await patch(`/admin/models/${id}/new-until`, { newUntil: v }); reloadModels(); } catch (e: any) { setErr(e.message); } };
  return (
    <div style={{ maxWidth: 860, marginTop: 28 }}>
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

/** Super Admin: default tab names and order of the models for every user, and the "New" badge dates. */
export function ModelTabsAdmin() {
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Model Tabs' }]} />
      <h1>Model Tabs</h1>
      <ModelAliases defaultMode />
      <NewBadgeDates />
    </div>
  );
}
