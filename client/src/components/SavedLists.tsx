import { useState, type DragEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { get, post, patch, del, fmtDate } from '../lib/api';
import { Drawer, ErrorBox, Loading, SearchBox, useAsync } from './ui';
import { annUrl, type Ann } from './Annotatable';
import { FolderSelect, FolderTree, type FolderApi, type FolderRow } from './FolderTree';
import { toast } from './toast';

/** Small "list" icon used as the right half of the Save / Notes button groups. */
export function ListIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" />
    </svg>
  );
}

type Drag = { draggable: boolean; onDragStart: (e: DragEvent) => void };

/** One compact, single-line list row: title, an Open button and an expand arrow. Only one row is open at a time (accordion), the details slide open and shut. */
function AccItem({ open, onToggle, title, go, onGo, className, drag, children }: { open: boolean; onToggle: () => void; title: ReactNode; go?: string | null; onGo: () => void; className?: string; drag?: Drag; children: ReactNode }) {
  return (
    <li className={`acc-item ${open ? 'open' : ''} ${className ?? ''}`} {...drag}>
      <div className="acc-row">
        <span className="acc-title" onClick={onToggle}>{title}</span>
        {go && <Link to={go} onClick={onGo} className="btn small" draggable={false}>Open</Link>}
        <button type="button" className="small icon-only acc-chev" aria-expanded={open} aria-label={open ? 'Collapse details' : 'Expand details'} onClick={onToggle}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      <div className={`slide ${open ? 'on' : ''}`} aria-hidden={!open}><div className="slide-in acc-body">{children}</div></div>
    </li>
  );
}

/** "Folder: [picker]" inside an opened item: assigns the item to a folder. */
function AssignRow({ folders, value, onChange }: { folders: FolderRow[]; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <label className="assign-row small-text">
      <span className="muted">Folder</span>
      <FolderSelect folders={folders} value={value} onChange={onChange} />
    </label>
  );
}

/** The user's saved research bookmarks in a drawer: folders (create / rename / delete), assign with a picker, or drag and drop. */
export function SavedBookmarksModal({ onClose }: { onClose: () => void }) {
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, error, reload } = useAsync<any[]>(() => get('/bookmarks', { sort: 'date', limit: 300 }), []);
  const { data: folders, reload: reloadFolders } = useAsync<FolderRow[]>(() => get('/bookmarks/folders'), []);
  const here = loc.pathname + loc.search;
  const rows = (data ?? []).filter((b) => !q.trim() || `${b.name} ${b.notes ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const searching = q.trim().length > 0;
  const refresh = () => { reload(); reloadFolders(); };

  const api: FolderApi<any> = {
    create: async (name, parent) => { await post('/bookmarks/folders', { name, parent_id: parent }); refresh(); },
    rename: async (f, name) => { await patch(`/bookmarks/folders/${f.id}`, { name }); refresh(); },
    remove: async (f, moveTo) => { await del(`/bookmarks/folders/${f.id}`, moveTo ? { moveTo } : undefined); refresh(); },
    moveItem: async (b, folder) => { await patch(`/bookmarks/${b.id}`, { folder_id: folder }); refresh(); toast('Moved'); },
    moveFolder: async (id, parent) => { await patch(`/bookmarks/folders/${id}`, { parent_id: parent }); refresh(); toast('Moved'); },
  };

  const row = (b: any, drag?: Drag) => (
    <AccItem
      key={b.id}
      open={openId === b.id}
      onToggle={() => setOpenId(openId === b.id ? null : b.id)}
      className={b.research_url === here ? 'here' : ''}
      drag={drag}
      title={<>{b.favorite ? <span title="Favorite">★ </span> : null}<b>{b.name}</b>{b.research_url === here && <span className="badge strong" style={{ marginLeft: 6 }}>this page</span>}</>}
      go={b.research_url}
      onGo={() => {}}
    >
      <div className="small-text muted">{[b.brand_name, b.model_name].filter(Boolean).join(' ') || '—'}</div>
      {b.notes && <div className="small-text" style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{String(b.notes).slice(0, 300)}</div>}
      <div className="small-text faint">{fmtDate(b.created_at)}</div>
      {folders && <AssignRow folders={folders} value={b.folder_id ?? null} onChange={(f) => api.moveItem(b, f).catch((e: any) => toast(e?.message || 'Could not move', 'error'))} />}
    </AccItem>
  );

  return (
    <Drawer title="Saved bookmarks" onClose={onClose}>
      <div className="row" style={{ marginBottom: 8, justifyContent: 'space-between', flexWrap: 'nowrap', gap: 14 }}>
        <SearchBox icon="filter" placeholder="Filter saved bookmarks…" value={q} onChange={setQ} aria-label="Filter saved bookmarks" style={{ flex: 1, minWidth: 0 }} />
        <Link to="/bookmarks" onClick={onClose} className="small-text" style={{ whiteSpace: 'nowrap' }}>Recent →</Link>
      </div>
      <ErrorBox e={error} />
      {!data && !error && <Loading />}
      {data && rows.length === 0 && <div className="empty">{data.length ? 'No bookmark matches.' : 'You have not saved any bookmark yet.'}</div>}
      {data && folders && (searching
        ? <ul className="saved-list compact">{rows.map((b) => row(b))}</ul>
        : <FolderTree folders={folders} items={rows} itemId={(b) => b.id} itemFolder={(b) => b.folder_id ?? null} kind="bookmark" api={api} renderItem={(b, drag) => row(b, drag)} />)}
    </Drawer>
  );
}

/** The user's notes (comments and highlights): this page first, or everything. "All pages" is organised in folders. */
export function NotesListModal({ onClose }: { onClose: () => void }) {
  const loc = useLocation();
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, error, reload } = useAsync<Ann[]>(() => get('/annotations/mine'), []);
  const { data: folders, reload: reloadFolders } = useAsync<FolderRow[]>(() => get('/annotations/folders'), []);
  const path = loc.pathname;
  const rows = (data ?? []).filter((a) => all || (a.researchUrl ?? '').split('?')[0] === path || (a.researchUrl ?? '').startsWith(path + '/'));
  const refresh = () => { reload(); reloadFolders(); };

  const api: FolderApi<Ann> = {
    create: async (name, parent) => { await post('/annotations/folders', { name, parent_id: parent }); refresh(); },
    rename: async (f, name) => { await patch(`/annotations/folders/${f.id}`, { name }); refresh(); },
    remove: async (f, moveTo) => { await del(`/annotations/folders/${f.id}`, moveTo ? { moveTo } : undefined); refresh(); },
    moveItem: async (a, folder) => { await patch(`/annotations/${a.id}`, { folderId: folder }); refresh(); toast('Moved'); },
    moveFolder: async (id, parent) => { await patch(`/annotations/folders/${id}`, { parent_id: parent }); refresh(); toast('Moved'); },
  };

  const row = (a: Ann, drag?: Drag) => (
    <AccItem
      key={a.id}
      open={openId === a.id}
      onToggle={() => setOpenId(openId === a.id ? null : a.id)}
      drag={drag}
      title={<>{a.color && <span className={`swatch c-${a.color}`} />} {a.comment ? '💬 ' : ''}“{a.anchor.selectedText.replace(/\s+/g, ' ').slice(0, 80)}”</>}
      go={annUrl(a)}
      onGo={() => {}}
    >
      <div className="row between"><span className="badge dashed">{a.visibility}</span><span className="small-text faint">{fmtDate(a.createdAt)}</span></div>
      <blockquote className="small-text" style={{ margin: '6px 0' }}>“{a.anchor.selectedText.slice(0, 300)}”</blockquote>
      {a.comment && <p style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{a.comment}</p>}
      {a.isOwn && folders && <AssignRow folders={folders} value={a.folderId ?? null} onChange={(f) => api.moveItem(a, f).catch((e: any) => toast(e?.message || 'Could not move', 'error'))} />}
    </AccItem>
  );

  return (
    <Drawer title="My notes" onClose={onClose}>
      <div className="row between" style={{ marginBottom: 8 }}>
        <div className="tabs" style={{ margin: 0, border: 0 }}>
          <button className={`tab ${!all ? 'active' : ''}`} onClick={() => setAll(false)}>This page</button>
          <button className={`tab ${all ? 'active' : ''}`} onClick={() => setAll(true)}>All pages</button>
        </div>
        <Link to="/annotations" onClick={onClose} className="small-text">Open My Annotations page →</Link>
      </div>
      <ErrorBox e={error} />
      {!data && !error && <Loading />}
      {data && rows.length === 0 && !(all && (folders?.length ?? 0) > 0) && <div className="empty">{all ? 'You have no notes yet. Select any text and choose “Add Comment” or “Highlight”.' : 'No notes on this page yet.'}</div>}
      {data && folders && (all
        ? <FolderTree folders={folders} items={rows} itemId={(a) => a.id} itemFolder={(a) => a.folderId ?? null} kind="note" api={api} renderItem={(a, drag) => row(a, drag)} />
        : <ul className="saved-list compact">{rows.map((a) => row(a))}</ul>)}
    </Drawer>
  );
}
