import { useMemo, useState, type DragEvent } from 'react';
import { chooseDialog, confirmDialog, promptDialog } from './dialogs';
import { toast } from './toast';
import type { FolderRow } from './FolderTree';

export type FolderSel = 'all' | 'root' | number;

/**
 * Folder tree beside a full-page list (filter by folder): create / rename / delete folders, drag folders and items onto a folder.
 * Items are dragged with { k: kind, id } in the drag data; the page decides how to move them.
 */
export function FolderSidebar({ folders, count, sel, onSel, kind, allLabel, rootLabel, onCreate, onRename, onRemove, onMoveFolder, onDropItem }: {
  folders: FolderRow[];
  count: (f: FolderRow) => number;
  sel: FolderSel;
  onSel: (s: FolderSel) => void;
  kind: string;
  allLabel: string;
  rootLabel: string;
  onCreate: (name: string, parent: number | null) => Promise<unknown>;
  onRename: (f: FolderRow, name: string) => Promise<unknown>;
  onRemove: (f: FolderRow, moveTo?: 'parent' | 'root') => Promise<unknown>;
  onMoveFolder: (id: number, parent: number | null) => Promise<unknown>;
  onDropItem: (id: number, folder: number | null) => Promise<unknown>;
}) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drop, setDrop] = useState<number | 'root' | null>(null);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e: any) { toast(e?.message || 'Could not do that', 'error'); } };
  const kids = (parent: number | null) => folders.filter((f) => f.parent_id === parent).sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));
  const cur = useMemo(() => (typeof sel === 'number' ? folders.find((f) => f.id === sel) ?? null : null), [sel, folders]);

  const onDropTo = (e: DragEvent, target: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDrop(null);
    try {
      const d = JSON.parse(e.dataTransfer.getData('text/plain'));
      if (d.k === 'folder') { if (d.id !== target) run(() => onMoveFolder(d.id, target)); }
      else if (d.k === kind) run(() => onDropItem(d.id, target));
    } catch { /* not ours */ }
  };
  const over = (e: DragEvent, t: number | 'root') => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDrop(t); };

  const node = (parent: number | null): React.ReactNode => {
    const list = kids(parent);
    if (!list.length) return null;
    return (
      <ul>{list.map((f) => {
        const has = folders.some((c) => c.parent_id === f.id);
        const isOpen = open.has(f.id);
        return (
          <li key={f.id}>
            <div
              className={`node ${sel === f.id ? 'sel' : ''} ${drop === f.id ? 'dropping' : ''}`}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData('text/plain', JSON.stringify({ k: 'folder', id: f.id })); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => over(e, f.id)}
              onDragLeave={() => setDrop((d) => (d === f.id ? null : d))}
              onDrop={(e) => onDropTo(e, f.id)}
              onClick={() => onSel(f.id)}
            >
              <span className="tw" onClick={(e) => { e.stopPropagation(); const n = new Set(open); if (isOpen) n.delete(f.id); else n.add(f.id); setOpen(n); }}>{has ? (isOpen ? '▾' : '▸') : '·'}</span>
              <span style={{ flex: 1 }}>{f.name}</span><span className="faint small-text">{count(f)}</span>
            </div>
            {isOpen && node(f.id)}
          </li>
        );
      })}</ul>
    );
  };

  const createHere = async () => {
    const n = await promptDialog('New folder name', { title: typeof sel === 'number' ? 'New subfolder' : 'New folder', confirmLabel: 'Create' });
    if (n?.trim()) run(() => onCreate(n.trim(), typeof sel === 'number' ? sel : null));
  };
  const renameCur = async () => {
    if (!cur) return;
    const n = await promptDialog('Rename folder', { title: 'Rename folder', defaultValue: cur.name, confirmLabel: 'Rename' });
    if (n?.trim() && n.trim() !== cur.name) run(() => onRename(cur, n.trim()));
  };
  const removeCur = async () => {
    if (!cur) return;
    const nonEmpty = count(cur) > 0 || folders.some((c) => c.parent_id === cur.id);
    if (!nonEmpty) {
      if (await confirmDialog(`Delete the empty folder “${cur.name}”?`, { danger: true })) run(async () => { await onRemove(cur); onSel('all'); });
      return;
    }
    const choice = await chooseDialog(`“${cur.name}” is not empty. Nothing inside it will be deleted. Where should its content go?`, [{ label: 'Move to the parent folder', value: 'parent' }, { label: 'Move to the top level', value: 'root' }], { title: 'Delete folder' });
    if (choice === 'parent' || choice === 'root') run(async () => { await onRemove(cur, choice); onSel('all'); });
  };

  return (
    <aside className="card">
      <div className="tree">
        <ul>
          <li><div className={`node ${sel === 'all' ? 'sel' : ''}`} onClick={() => onSel('all')}>{allLabel}</div></li>
          <li><div className={`node ${sel === 'root' ? 'sel' : ''} ${drop === 'root' ? 'dropping' : ''}`} onClick={() => onSel('root')} onDragOver={(e) => over(e, 'root')} onDragLeave={() => setDrop((d) => (d === 'root' ? null : d))} onDrop={(e) => onDropTo(e, null)}>{rootLabel}</div></li>
        </ul>
        <hr />
        {node(null)}
        {!folders.length && <p className="muted small-text">No folders yet.</p>}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="small" onClick={createHere}>+ {typeof sel === 'number' ? 'Subfolder' : 'Folder'}</button>
        {cur && <><button className="small" onClick={renameCur}>Rename</button><button className="small danger" onClick={removeCur}>Delete</button></>}
      </div>
      <p className="small-text muted">Tip: drag folders and items onto a folder to move them.</p>
    </aside>
  );
}
