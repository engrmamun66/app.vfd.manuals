/* Updates two columns of docs/vfd-manula-list-and-downlaodable-links.md from the database:
   Added?     Yes when the brand has a manual (document) in the database.
   Download?  Yes when that brand's PDF file exists in the vfd-manuals folder (source_rel_path of a revision).
   Idempotent, only those two columns change. */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const root = path.join(__dirname, '..');
const file = path.join(root, 'docs', 'vfd-manula-list-and-downlaodable-links.md');
const db = new Database(path.join(root, 'database', 'vfd-knowledge.db'), { readonly: true });
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const rows = db.prepare('SELECT b.name, r.source_rel_path p FROM document_revisions r JOIN documents d ON d.id = r.document_id JOIN brands b ON b.id = d.brand_id').all();
db.close();
const added = new Set(rows.map((r) => norm(r.name)));
const downloaded = new Set(rows.filter((r) => r.p && fs.existsSync(path.join(root, r.p))).map((r) => norm(r.name)));
// "LS" in the database is "LS Electric" in the list: a name matches when one is a whole-word prefix of the other
const match = (set, name) => { const n = norm(name); return [...set].some((b) => n === b || n.startsWith(b + ' ') || b.startsWith(n + ' ')); };

const raw = fs.readFileSync(file, 'utf8');
const eol = raw.includes('\r\n') ? '\r\n' : '\n';
let inTable = false, changed = 0, I = {};
const out = raw.split(/\r?\n/).map((l) => {
  if (l.startsWith('| # | Added?')) {
    inTable = true;
    const h = l.split('|').map((x) => x.trim()).filter(Boolean);
    I = { added: h.indexOf('Added?'), dl: h.indexOf('Download?'), brand: h.indexOf('Brand') };
    return l;
  }
  if (inTable && l.startsWith('|---')) return l;
  if (inTable && l.startsWith('|')) {
    const c = l.replace(/^\|\s?/, '').replace(/\s?\|$/, '').split(' | ');
    const set = (i, v) => { if (i >= 0 && c[i] !== v) { c[i] = v; changed++; } };
    set(I.added, match(added, c[I.brand]) ? 'Yes' : 'No');
    set(I.dl, match(downloaded, c[I.brand]) ? 'Yes' : 'No');
    return '| ' + c.join(' | ') + ' |';
  }
  if (inTable) inTable = false;
  return l;
});
fs.writeFileSync(file, out.join(eol));
console.log(`Added?/Download? updated (${changed} cell(s) changed). Brands in database: ${added.size}, with file in vfd-manuals: ${downloaded.size}.`);
