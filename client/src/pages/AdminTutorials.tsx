import { useState } from 'react';
import { api, del, fmtBytes, patch, post } from '../lib/api';
import { Crumbs, ErrorBox, Loading, useAsync } from '../components/ui';
import { confirmDialog } from '../components/dialogs';
import { toast } from '../components/toast';
import { TutorialPlayer, TutorialsModal, VideoIcon, youtubeThumb, type Tutorial } from '../components/Tutorials';
import { get } from '../lib/api';

interface Row extends Tutorial { in_app: number; out_app: number; active: number; file_name?: string | null }

/** Super Admin: add / edit / order the video tutorials (YouTube link or uploaded file). */
export function AdminTutorials() {
  const { data: rows, reload, error } = useAsync<Row[]>(() => get('/admin/tutorials'), []);
  const [f, setF] = useState({ title: '', description: '', source: 'youtube' as 'youtube' | 'upload', url: '', in_app: true, out_app: false, active: true });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<any>(null);
  const [preview, setPreview] = useState<Row | null>(null);
  const [playlist, setPlaylist] = useState(false);

  const add = async () => {
    setErr(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.set('title', f.title);
      form.set('description', f.description);
      form.set('source', f.source);
      form.set('in_app', String(f.in_app));
      form.set('out_app', String(f.out_app));
      form.set('active', String(f.active));
      if (f.source === 'youtube') form.set('youtube_url', f.url);
      else if (file) form.set('file', file);
      await api('/admin/tutorials', { method: 'POST', form });
      setF({ ...f, title: '', description: '', url: '' });
      setFile(null);
      toast('Video added');
      reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const set = async (r: Row, body: Record<string, unknown>) => { try { await patch(`/admin/tutorials/${r.id}`, body); reload(); } catch (e) { setErr(e); } };
  const move = async (r: Row, dir: 'up' | 'down') => { try { await post(`/admin/tutorials/${r.id}/move`, { dir }); reload(); } catch (e) { setErr(e); } };
  const remove = async (r: Row) => {
    if (!(await confirmDialog(`Delete the video "${r.title}"?${r.kind === 'upload' ? ' The uploaded file is deleted too.' : ''}`, { danger: true, confirmLabel: 'Delete' }))) return;
    try { await del(`/admin/tutorials/${r.id}`); toast('Video deleted'); reload(); } catch (e) { setErr(e); }
  };
  const active = (rows ?? []).filter((r) => r.active);

  return (
    <div className="page">
      <Crumbs items={[{ label: 'Admin' }, { label: 'Video Tutorials' }]} />
      <div className="row between"><h1>Video Tutorials</h1>{active.length > 0 && <button className="small" onClick={() => setPlaylist(true)}><VideoIcon size={16} /> Play all ({active.length})</button>}</div>
      <p className="muted">Videos appear as a playlist: <b>In App</b> = in the menu after sign-in (Tutorials), <b>Out App</b> = on the login and registration pages. Check both for both places. Only <b>Active</b> videos are shown.</p>
      <ErrorBox e={error || err} />

      <div className="card" style={{ maxWidth: 760 }}>
        <h3 style={{ marginTop: 0 }}>Add a video</h3>
        <div className="field"><label htmlFor="tv-title">Title *</label><input id="tv-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} /></div>
        <div className="field"><label htmlFor="tv-desc">Short description</label><input id="tv-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={1000} /></div>
        <div className="field"><label>Source</label>
          <div className="seg" role="radiogroup" aria-label="Video source">
            {([['youtube', 'YouTube link'], ['upload', 'Upload video']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.source === k} className={f.source === k ? 'active' : ''} onClick={() => setF({ ...f, source: k })}>{l}</button>)}
          </div>
        </div>
        {f.source === 'youtube'
          ? <div className="field"><label htmlFor="tv-url">YouTube URL *</label><input id="tv-url" placeholder="https://www.youtube.com/watch?v=…  or  https://youtu.be/…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></div>
          : <div className="field"><label htmlFor="tv-file">Video file * <span className="muted small-text">MP4, WebM, OGG or MOV, up to 1 GB</span></label><input id="tv-file" type="file" accept="video/mp4,video/webm,video/ogg,video/quicktime" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />{file && <div className="small-text muted">{file.name} · {fmtBytes(file.size)}</div>}</div>}
        <div className="row" style={{ gap: 18, margin: '6px 0 10px' }}>
          <span className="small-text muted">Display:</span>
          <label className="check"><input type="checkbox" checked={f.in_app} onChange={(e) => setF({ ...f, in_app: e.target.checked })} /> In App</label>
          <label className="check"><input type="checkbox" checked={f.out_app} onChange={(e) => setF({ ...f, out_app: e.target.checked })} /> Out App</label>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </div>
        <button className="primary" disabled={busy || !f.title.trim() || (f.source === 'youtube' ? !f.url.trim() : !file)} onClick={add}>{busy ? (f.source === 'upload' ? 'Uploading…' : 'Adding…') : 'Add video'}</button>
        {busy && f.source === 'upload' && <span className="small-text muted" style={{ marginLeft: 8 }}>Large files take a while; keep this page open.</span>}
      </div>

      <h2 style={{ marginTop: 22 }}>Playlist</h2>
      {!rows ? <Loading /> : (
        <div className="table-wrap"><table className="rtable">
          <thead><tr><th>#</th><th>Video</th><th>In App</th><th>Out App</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} style={r.active ? undefined : { opacity: 0.6 }}>
                <td data-label="#" className="num">{i + 1}</td>
                <td className="rt-main">
                  <div className="row" style={{ flexWrap: 'nowrap', gap: 10 }}>
                    <button type="button" className="tut-thumb sm" onClick={() => setPreview(r)} aria-label={`Preview ${r.title}`}>{r.kind === 'youtube' && r.youtube_id ? <img src={youtubeThumb(r.youtube_id)} alt="" loading="lazy" /> : <VideoIcon size={20} />}</button>
                    <div><b>{r.title}</b><div className="small-text muted">{r.kind === 'youtube' ? `YouTube · ${r.youtube_id}` : `Upload · ${r.file_name ?? ''} · ${fmtBytes(r.size_bytes ?? 0)}`}{r.description ? ` — ${r.description}` : ''}</div></div>
                  </div>
                </td>
                <td data-label="In App"><input type="checkbox" checked={!!r.in_app} onChange={(e) => set(r, { in_app: e.target.checked })} aria-label="Show in app" /></td>
                <td data-label="Out App"><input type="checkbox" checked={!!r.out_app} onChange={(e) => set(r, { out_app: e.target.checked })} aria-label="Show on login and registration pages" /></td>
                <td data-label="Status"><button role="switch" aria-checked={!!r.active} aria-label={r.active ? 'Active' : 'Inactive'} className={`switch ${r.active ? 'on' : ''}`} onClick={() => set(r, { active: !r.active })}><span /></button> <span className="small-text">{r.active ? 'Active' : 'Inactive'}</span></td>
                <td className="rt-actions"><div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                  <button className="small" disabled={i === 0} onClick={() => move(r, 'up')} aria-label="Move up" title="Move up">↑</button>
                  <button className="small" disabled={i === rows.length - 1} onClick={() => move(r, 'down')} aria-label="Move down" title="Move down">↓</button>
                  <button className="small" onClick={() => setPreview(r)}>Preview</button>
                  <button className="small danger" onClick={() => remove(r)}>Delete</button>
                </div></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="empty">No videos yet. Add the first one above.</td></tr>}
          </tbody></table></div>
      )}

      {preview && (
        <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setPreview(null); }}>
          <div className="modal" style={{ maxWidth: 860, width: '94vw' }} role="dialog" aria-label={preview.title}>
            <div className="row between"><h3 style={{ margin: 0 }}>{preview.title}</h3><button className="small" onClick={() => setPreview(null)}>Close</button></div>
            <div className="tut-player" style={{ marginTop: 10 }}><TutorialPlayer v={preview} /></div>
          </div>
        </div>
      )}
      {playlist && <TutorialsModal list={active} onClose={() => setPlaylist(false)} />}
    </div>
  );
}
