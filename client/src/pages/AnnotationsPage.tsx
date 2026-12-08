import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { del, get, patch, post } from '../lib/api';
import { Crumbs, ErrorBox, Loading, Pager, useAsync } from '../components/ui';
import { PageNoteTools, usePageNoteUi } from '../components/PageMenu';
import { FolderSelect, type FolderRow } from '../components/FolderTree';
import { FolderSidebar, type FolderSel } from '../components/FolderSidebar';
import { toast } from '../components/toast';
import { COLORS, VisibilitySwitch, annUrl, type Ann } from '../components/Annotatable';
import { confirmDialog } from '../components/dialogs';

export function AnnotationsPage() {
  const pageNote = usePageNoteUi('My Annotations');
  const nav = useNavigate();
  const [tab, setTab] = useState<'mine' | 'public' | 'trash'>('mine');
  const [f, setF] = useState<Record<string, string>>({});
  const [err, setErr] = useState<any>(null);
  const [sel, setSel] = useState<FolderSel>('all');
  const [page, setPage] = useState(1);
  const { data: folders, reload: reloadFolders } = useAsync<FolderRow[]>(() => get('/annotations/folders'), []);
  const folderQ = tab === 'mine' && sel !== 'all' ? sel : undefined;
  const { data: res, loading, reload } = useAsync<{ total: number; page: number; limit: number; rows: Ann[] }>(
    () => (tab === 'public' ? get('/annotations/public', { paged: 1, page, limit: 50 }) : get('/annotations/mine', { ...f, folder: folderQ, status: tab === 'trash' ? 'trashed' : undefined, paged: 1, page, limit: 50 })),
    [tab, JSON.stringify(f), folderQ, page],
  );
  const data = res?.rows;
  useEffect(() => { setPage(1); }, [tab, JSON.stringify(f), folderQ]);
  useEffect(() => { if (res && res.rows.length === 0 && page > 1) setPage(page - 1); }, [res]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => { reload(); reloadFolders(); };
  const run = async (fn: () => Promise<unknown>) => { try { setErr(null); await fn(); refresh(); } catch (e) { setErr(e); } };
  const moveNote = async (id: number, folder: number | null) => { await patch(`/annotations/${id}`, { folderId: folder }); refresh(); toast('Moved'); };
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <div className="page">
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'My Annotations' }]} />
      {tab === 'public' && <PageNoteTools title="My Annotations" />}
      <h1>My Annotations</h1>
      <div className="tabs">
        <button className={`tab ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>My annotations</button>
        <button className={`tab ${tab === 'public' ? 'active' : ''}`} onClick={() => setTab('public')}>Public (other users)</button>
        <button className={`tab ${tab === 'trash' ? 'active' : ''}`} onClick={() => setTab('trash')}>Trash</button>
      </div>
      {tab !== 'public' && (
        <div className="row" style={{ marginBottom: 12 }}>
          <input placeholder="Search selected text…" value={f.text ?? ''} onChange={(e) => set('text', e.target.value)} aria-label="Search selected text" />
          <input placeholder="Search comment…" value={f.comment ?? ''} onChange={(e) => set('comment', e.target.value)} aria-label="Search comment" />
          <select value={f.color ?? ''} onChange={(e) => set('color', e.target.value)} aria-label="Color"><option value="">Any color</option>{COLORS.map((c) => <option key={c}>{c}</option>)}</select>
          <select value={f.visibility ?? ''} onChange={(e) => set('visibility', e.target.value)} aria-label="Visibility"><option value="">Public + private</option><option value="private">Private</option><option value="public">Public</option></select>
          <select value={f.entityType ?? ''} onChange={(e) => set('entityType', e.target.value)} aria-label="Topic"><option value="">Any topic</option><option value="parameter">Parameter</option><option value="modbus_register">Modbus register</option><option value="document_page">Document page</option></select>
          <label style={{ display: 'inline-flex', gap: 5, margin: 0 }}><input type="checkbox" checked={f.reattach === '1'} onChange={(e) => set('reattach', e.target.checked ? '1' : '')} /> Needs reattachment</label>
          {pageNote.menu}
        </div>
      )}
      {tab !== 'public' && pageNote.extras}
      <ErrorBox e={err} />
      <div style={tab === 'mine' ? { display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 18, alignItems: 'start' } : undefined}>
        {tab === 'mine' && folders && (
          <FolderSidebar
            folders={folders}
            count={(f) => (f as any).item_count ?? 0}
            sel={sel}
            onSel={setSel}
            kind="note"
            allLabel="All annotations"
            rootLabel="No folder"
            onCreate={async (name, parent) => { await post('/annotations/folders', { name, parent_id: parent }); reloadFolders(); }}
            onRename={async (fo, name) => { await patch(`/annotations/folders/${fo.id}`, { name }); reloadFolders(); }}
            onRemove={async (fo, moveTo) => { await del(`/annotations/folders/${fo.id}`, moveTo ? { moveTo } : undefined); refresh(); }}
            onMoveFolder={async (id, parent) => { await patch(`/annotations/folders/${id}`, { parent_id: parent }); reloadFolders(); toast('Moved'); }}
            onDropItem={moveNote}
          />
        )}
        <div>
      {loading && !data ? <Loading /> : (
        <div className="stack">
          {data?.map((a) => (
            <div className="card" key={a.id} draggable={tab === 'mine' && a.isOwn} onDragStart={(e) => { e.dataTransfer.setData('text/plain', JSON.stringify({ k: 'note', id: a.id })); e.dataTransfer.effectAllowed = 'move'; }}>
              <div className="row between">
                <span>{a.color && <span className={`swatch c-${a.color}`} />} <b>{a.isOwn ? 'You' : a.author}</b> <span className="badge dashed">{a.visibility}</span> {a.status !== 'Active' && <span className="badge warn">{a.status}</span>}{a.anchor?.brand && <span className="small-text muted"> · {a.anchor.brand} {a.anchor.model}</span>}</span>
                <span className="small-text faint">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
              <div className="evidence-quote">{a.anchor?.selectedText}</div>
              {a.comment ? <p style={{ whiteSpace: 'pre-wrap' }}>{a.comment}</p> : <p className="muted">(highlight only)</p>}
              {(Array.isArray(a.links) ? a.links : []).map((l, i) => <div key={i}><a href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.text || l.url}</a></div>)}
              {Array.isArray(a.attachments) && a.attachments.length > 0 && <div className="att-grid">{a.attachments.map((t) => <a key={t.id} href={`/api/annotations/attachments/${t.id}/file`} target="_blank" rel="noreferrer"><img src={`/api/annotations/attachments/${t.id}/file?thumb=1`} alt={t.alt_text || 'attached image'} /></a>)}</div>}
              <div className="row" style={{ marginTop: 8 }}>
                {annUrl(a) && tab !== 'trash' && <button className="small" onClick={() => nav(annUrl(a)!)}>Open research location</button>}
                {a.isOwn && tab === 'mine' && (<>
                  {folders && <FolderSelect folders={folders} value={a.folderId ?? null} onChange={(fid) => moveNote(a.id, fid).catch((e) => setErr(e))} />}
                  <button className="small" onClick={() => run(() => patch(`/annotations/${a.id}`, { favorite: !a.favorite }))}>{a.favorite ? '★ Favorite' : '☆ Favorite'}</button>
                  <VisibilitySwitch value={a.visibility} onChange={(v) => run(() => patch(`/annotations/${a.id}`, { visibility: v }))} />
                  {a.color && a.comment && <button className="small" onClick={() => run(() => patch(`/annotations/${a.id}`, { color: null }))}>Remove highlight</button>}
                  <button className="small danger" onClick={async () => (await confirmDialog('Move this annotation to Trash? You can restore it later.', { danger: true })) && run(() => post(`/annotations/${a.id}/trash`))}>Delete</button></>)}
                {a.isOwn && tab === 'trash' && (<>
                  <button className="small" onClick={() => run(() => post(`/annotations/${a.id}/restore`))}>Restore</button>
                  <button className="small danger" onClick={async () => (await confirmDialog('PERMANENTLY delete this annotation and its attached images? This cannot be undone. Manufacturer documents are not affected.', { danger: true })) && run(() => del(`/annotations/${a.id}`, { confirm: 'PERMANENT' }))}>Permanently delete</button></>)}
              </div>
            </div>))}
          {data && !data.length && <div className="empty">{tab === 'trash' ? 'Trash is empty.' : tab === 'public' ? 'No public annotations from other users.' : 'No annotations. Select text on a research page to add a comment or highlight.'}</div>}
        </div>)}
          {res && res.total > res.limit && <Pager page={res.page} limit={res.limit} total={res.total} onPage={setPage} />}
          {res && res.total > 0 && <p className="small-text faint" style={{ marginTop: 6 }}>{res.total} in total · {res.limit} per page</p>}
        </div>
      </div>
      <p className="small-text muted" style={{ marginTop: 16 }}>Related: <Link to="/bookmarks">Research Bookmarks</Link></p>
    </div>
  );
}
