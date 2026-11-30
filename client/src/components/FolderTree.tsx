import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { chooseDialog, confirmDialog, promptDialog } from './dialogs';
import { toast } from './toast';

export interface FolderRow { id: number; parent_id: number | null; name: string; display_order: number }

export interface FolderApi<T> {
  create: (name: string, parent: number | null) => Promise<unknown>;
  rename: (f: FolderRow, name: string) => Promise<unknown>;
  remove: (f: FolderRow, moveTo?: 'parent' | 'root') => Promise<unknown>;
  moveItem: (item: T, folder: number | null) => Promise<unknown>;
  moveFolder: (id: number, parent: number | null) => Promise<unknown>;
}

/** Folder picker (indented): "No folder" + every folder of the user. */
export function FolderSelect({ folders, value, onChange }: { folders: FolderRow[]; value: number | null; onChange: (v: number | null) => void }) {
  const opts = useMemo(() => {
    const out: { id: number; label: string }[] = [];
    const walk = (parent: number | null, depth: number) =>
      folders.filter((f) => f.parent_id === parent).sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name)).forEach((f) => (out.push({ id: f.id, label: `${'— '.repeat(depth)}${f.name}` }), walk(f.id, depth + 1)));
    walk(null, 0);
    return out;
  }, [folders]);
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-label="Folder">
      <option value="">No folder</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

const sortFolders = (a: FolderRow, b: FolderRow) => a.display_order - b.display_order || a.name.localeCompare(b.name);

/**
 * A list grouped into the user's folders: create / rename / delete folders, move an item with the "Folder" picker or by dragging it
 * onto a folder (or onto the empty area to take it out of its folder). Folders can be dragged into other folders too.
 */
export function FolderTree<T>({ folders, items, itemId, itemFolder, kind, api, renderItem }: {
  folders: FolderRow[];
  items: T[];
  itemId: (t: T) => number;
  itemFolder: (t: T) => number | null;
  kind: string; // drag payload type, so a note can never be dropped into the bookmark folders
  api: FolderApi<T>;
  renderItem: (item: T, drag: { draggable: boolean; onDragStart: (e: DragEvent) => void }) => ReactNode;
}) {
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [drop, setDrop] = useState<number | 'root' | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e: any) { toast(e?.message || 'Could not do that', 'error'); } finally { setBusy(false); }
  };
  const toggle = (id: number) => setClosed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const kids = (parent: number | null) => folders.filter((f) => f.parent_id === parent).sort(sortFolders);
  const inFolder = (id: number | null) => items.filter((t) => (itemFolder(t) ?? null) === id);
  const count = (id: number): number => inFolder(id).length + kids(id).reduce((n, f) => n + count(f.id), 0);

  const onDropTo = (e: DragEvent, target: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDrop(null);
    let d: { k: string; id: number };
    try { d = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }
    if (d.k === 'folder') { if (d.id !== target) run(() => api.moveFolder(d.id, target)); return; }
    if (d.k !== kind) return;
    const item = items.find((t) => itemId(t) === d.id);
    if (item && (itemFolder(item) ?? null) !== target) run(() => api.moveItem(item, target));
  };
  const over = (e: DragEvent, target: number | 'root') => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setDrop(target); };

  const newFolder = async (parent: number | null) => {
    const n = await promptDialog(parent === null ? 'New folder name' : 'New subfolder name', { title: parent === null ? 'New folder' : 'New subfolder', confirmLabel: 'Create' });
    if (n?.trim()) run(() => api.create(n.trim(), parent));
  };
  const rename = async (f: FolderRow) => {
    const n = await promptDialog('Rename folder', { title: 'Rename folder', defaultValue: f.name, confirmLabel: 'Rename' });
    if (n?.trim() && n.trim() !== f.name) run(() => api.rename(f, n.trim()));
  };
  const remove = async (f: FolderRow) => {
    if (count(f.id) === 0 && kids(f.id).length === 0) {
      if (await confirmDialog(`Delete the empty folder “${f.name}”?`, { danger: true })) run(() => api.remove(f));
      return;
    }
    const choice = await chooseDialog(`“${f.name}” is not empty. Nothing inside it will be deleted. Where should its content go?`, [{ label: 'Move to the parent folder', value: 'parent' }, { label: 'Move to the top level', value: 'root' }], { title: 'Delete folder' });
    if (choice === 'parent' || choice === 'root') run(() => api.remove(f, choice));
  };

  const dragItem = (t: T) => ({ draggable: true, onDragStart: (e: DragEvent) => { e.dataTransfer.setData('text/plain', JSON.stringify({ k: kind, id: itemId(t) })); e.dataTransfer.effectAllowed = 'move'; } });

  const level = (parent: number | null): ReactNode => (
    <>
      {kids(parent).map((f) => {
        const open = !closed.has(f.id);
        return (
          <li key={`f${f.id}`} className="fold-item">
            <div
              className={`fold-head ${drop === f.id ? 'dropping' : ''}`}
              draggable
              onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ k: 'folder', id: f.id })); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => over(e, f.id)}
              onDragLeave={() => setDrop((d) => (d === f.id ? null : d))}
              onDrop={(e) => onDropTo(e, f.id)}
            >
              <button type="button" className="small icon-only acc-chev" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} folder ${f.name}`} onClick={() => toggle(f.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <span className="fold-name" onClick={() => toggle(f.id)}>📁 <b>{f.name}</b> <span className="faint small-text">({count(f.id)})</span></span>
              <span className="fold-actions">
                <button type="button" className="small icon-only" title="New subfolder" aria-label={`New subfolder in ${f.name}`} onClick={() => newFolder(f.id)}>＋</button>
                <button type="button" className="small icon-only" title="Rename folder" aria-label={`Rename folder ${f.name}`} onClick={() => rename(f)}>✎</button>
                <button type="button" className="small icon-only" title="Delete folder" aria-label={`Delete folder ${f.name}`} onClick={() => remove(f)}>🗑</button>
              </span>
            </div>
            <div className={`slide ${open ? 'on' : ''}`} aria-hidden={!open}>
              <div className="slide-in fold-body">
                <ul className="saved-list compact">
                  {level(f.id)}
                  {count(f.id) === 0 && kids(f.id).length === 0 && <li className="fold-empty small-text faint">Empty — drag items here</li>}
                </ul>
              </div>
            </div>
          </li>
        );
      })}
      {inFolder(parent).map((t) => renderItem(t, dragItem(t)))}
    </>
  );

  return (
    <div className="fold-tree">
      <div className="row" style={{ marginBottom: 6 }}>
        <button type="button" className="small" onClick={() => newFolder(null)}>+ New folder</button>
        {folders.length > 0 && <span className="small-text faint">Drag an item onto a folder to move it.</span>}
      </div>
      <ul
        className={`saved-list compact fold-root ${drop === 'root' ? 'dropping' : ''}`}
        onDragOver={(e) => over(e, 'root')}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDrop(null); }}
        onDrop={(e) => onDropTo(e, null)}
      >
        {level(null)}
      </ul>
    </div>
  );
}
