/* Sets the "Added?" column in docs/vfd-manula-list-and-downlaodable-links.md:
   Yes when the brand has at least one manual in the database, otherwise No. Idempotent, only that column changes. */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const root = path.join(__dirname, '..');
const file = path.join(root, 'docs', 'vfd-manula-list-and-downlaodable-links.md');
const db = new Database(path.join(root, 'database', 'vfd-knowledge.db'), { readonly: true });
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const brands = db.prepare('SELECT DISTINCT b.name FROM brands b JOIN documents d ON d.brand_id = b.id').all().map((r) => norm(r.name));
db.close();
// "LS" in the database is "LS Electric" in the list: a name matches when one is a whole-word prefix of the other
const has = (name) => { const n = norm(name); return brands.some((b) => n === b || n.startsWith(b + ' ') || b.startsWith(n + ' ')); };

const lines = fs.readFileSync(file, 'utf8').split('\n');
let inTable = false, changed = 0;
const out = lines.map((l) => {
  if (l.startsWith('| # | Added?')) { inTable = true; return l; }
  if (inTable && l.startsWith('|---')) return l;
  if (inTable && l.startsWith('|')) {
    const c = l.replace(/^\|\s?/, '').replace(/\s?\|$/, '').split(' | ');
    const val = has(c[2]) ? 'Yes' : 'No';
    if (c[1] !== val) { c[1] = val; changed++; }
    return '| ' + c.join(' | ') + ' |';
  }
  if (inTable) inTable = false;
  return l;
});
fs.writeFileSync(file, out.join('\n'));
console.log(`Added? column updated (${changed} row(s) changed). Brands in database: ${brands.length}.`);
