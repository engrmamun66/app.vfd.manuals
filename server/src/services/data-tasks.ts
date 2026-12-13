/**
 * Data tasks: data work that cannot run inside a (synchronous) migration because it is long or async - importing a manual
 * from its PDF (page text, OCR, page images). They run by themselves after the server has started, so a deployment needs no
 * hand-typed command file.
 *
 * Task "import-manual:<curated file>": for every data/curated/*.json that carries extracted records
 *   - skipped when the manual is already on this database (its PDF path has a revision, or the model already has parameters);
 *   - waits (no ledger row, retried at the next start) while the PDF is not in vfd-manuals/ yet - the PDF is the only thing uploaded by hand;
 *   - otherwise runs the same steps as the old command files, in order: backup, manual:new, import:manual, approve:all,
 *     verify:records --apply, topics:pages --apply (child processes of the same CLIs, so the result is identical).
 * Task "replace-manual:<curated file>": a curated file that declares `replaces_document` (its PDF is a newer / more complete edition of a
 * manual already on this database, one PDF per model) swaps the model's source PDF in place (services/replace-manual.ts), then stages
 * the records the new edition adds (registers ...), approves, verifies and links topic pages. It waits (no ledger row) until the new
 * PDF is uploaded; a PDF whose sha256 is not the one the curated file expects is refused and reported.
 * Task "sync-registers:<curated file>": a curated file with `"sync_registers": true` belongs to a manual that is already on this database and
 * keeps its PDF, but the file now carries more modbus_registers than the model has (the PDF printed a rule, not a table, and the registers were
 * derived from it). The task stages the registers (import:manual on the PDF that is already there), approves and verifies them; the PDF is
 * never touched. A model that is not on the database yet is skipped (the normal import brings the registers).
 * After any import / replacement it applies every data/function-maps/*.json (existing links are kept).
 *
 * The result of each task is kept in the table data_tasks (migration 29). A failed task is NOT retried by itself:
 * `npm run data:tasks -- --retry` runs it again. Switch the whole runner off with DATA_TASKS=off.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type Database from 'better-sqlite3';
import { config } from '../config.js';
import { createBackup } from './backup.js';
import { applyFunctionMapFile, findModel } from '../db/data-ops.js';
import { checkReplace, type ReplaceCurated } from './replace-manual.js';

type DB = Database.Database;
type Log = (m: string) => void;

interface Curated { sync_registers?: boolean; replaces_document?: { source_rel_path: string; sha256?: string | null } | null; document_file?: string; document_title?: string | null; document_revision?: string | null; brand?: string; model?: string; parameters?: unknown[]; knowledge_items?: unknown[]; modbus_registers?: unknown[] }
export interface TaskResult { name: string; status: 'done' | 'failed' | 'skipped' | 'waiting_for_pdf' | 'already_present'; detail?: string }

let running = false;
const tsxCli = () => path.join(config.root, 'node_modules', 'tsx', 'dist', 'cli.mjs');

function runCli(script: string, args: string[], log: Log): Promise<{ code: number; tail: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsxCli(), path.join(config.root, 'server', 'src', 'cli', script), ...args], { cwd: config.root, env: process.env, windowsHide: true });
    let tail = '';
    const keep = (b: Buffer) => { tail = (tail + b.toString()).slice(-1500); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => resolve({ code: 1, tail: String(e.message) }));
    child.on('close', (code) => { log(`  ${script} ${code === 0 ? 'ok' : 'FAILED (' + code + ')'}`); resolve({ code: code ?? 1, tail }); });
  });
}

const pdfOf = (c: Curated) => (c.document_file ? path.resolve(config.root, c.document_file) : '');
const relOf = (c: Curated) => String(c.document_file ?? '').replace(/\\/g, '/');

function present(db: DB, c: Curated): string | null {
  const rel = relOf(c).toLowerCase();
  const rev = db.prepare("SELECT id FROM document_revisions WHERE lower(replace(source_rel_path, char(92), '/')) = ? LIMIT 1").get(rel);
  if (rev) return 'its PDF is already imported';
  const models = findModel(db, c.brand, String(c.model ?? '')).filter((m) => m.name.toLowerCase() === String(c.model ?? '').toLowerCase());
  for (const m of models) if ((db.prepare('SELECT COUNT(*) n FROM parameters WHERE model_id = ?').get(m.id) as { n: number }).n > 0) return 'the model already has parameters';
  return null;
}

export function listManualTasks(): { name: string; curatedFile: string; data: Curated }[] {
  if (!fs.existsSync(config.curatedDir)) return [];
  const out: { name: string; curatedFile: string; data: Curated }[] = [];
  for (const f of fs.readdirSync(config.curatedDir).filter((x) => x.toLowerCase().endsWith('.json')).sort()) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(config.curatedDir, f), 'utf8').replace(/^﻿/, '')) as Curated;
      if (!data.document_file || !data.brand || !data.model) continue;
      if (!(data.parameters?.length || data.knowledge_items?.length || data.modbus_registers?.length)) continue; // empty stub
      out.push({ name: `import-manual:${f}`, curatedFile: f, data });
    } catch { /* unreadable file: not a task */ }
  }
  return out;
}

function setTask(db: DB, name: string, status: string, detail: string | null, started?: boolean) {
  db.prepare(
    `INSERT INTO data_tasks(name, status, detail, started_at, finished_at) VALUES (?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)
     ON CONFLICT(name) DO UPDATE SET status = excluded.status, detail = excluded.detail, ${started ? "started_at = excluded.started_at, finished_at = NULL" : "finished_at = excluded.finished_at"}`,
  ).run(name, status, detail, started ? null : new Date().toISOString());
}

/** Applies every function map file (existing links are kept). Returns the number of newly linked parameters + registers. */
export function applyAllFunctionMaps(db: DB, log: Log): number {
  const dir = path.join(config.root, 'data', 'function-maps');
  if (!fs.existsSync(dir)) return 0;
  let linked = 0;
  db.transaction(() => {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const r = applyFunctionMapFile(db, path.join(dir, f), { apply: true });
      const n = (r.parameters?.linked ?? 0) + (r.registers?.linked ?? 0);
      if (n) log(`Function map ${f}: ${n} linked`);
      linked += n;
    }
  })();
  return linked;
}

export async function runDataTasks(db: DB, opts: { log?: Log; retryFailed?: boolean; dryRun?: boolean } = {}): Promise<TaskResult[]> {
  const log = opts.log ?? console.log;
  const results: TaskResult[] = [];
  if (process.env.DATA_TASKS === 'off') return results;
  if (running) return results;
  running = true;
  try {
    let imported = 0;
    for (const t of listManualTasks()) {
      if (!t.data.replaces_document) continue;
      const name = `replace-manual:${t.curatedFile}`;
      const row = db.prepare('SELECT status FROM data_tasks WHERE name = ?').get(name) as { status: string } | undefined;
      if (row && (row.status === 'done' || row.status === 'already_present')) continue;
      if (row?.status === 'failed' && !opts.retryFailed) continue;
      const chk = checkReplace(db, t.data as unknown as ReplaceCurated);
      if (chk.state === 'already_replaced') { if (!opts.dryRun) setTask(db, name, 'already_present', chk.detail); results.push({ name, status: 'already_present', detail: chk.detail }); continue; }
      if (chk.state === 'not_applicable') continue; // fresh database: the normal import brings the new PDF
      if (chk.state === 'waiting_for_pdf') { results.push({ name, status: 'waiting_for_pdf', detail: chk.detail }); continue; }
      if (chk.state === 'pdf_mismatch') { results.push({ name, status: 'failed', detail: chk.detail }); log(`Data task ${name} refused: ${chk.detail}`); continue; }
      if (opts.dryRun) { results.push({ name, status: 'skipped', detail: 'dry run: would replace the PDF' }); continue; }
      log(`Data task ${name}: replacing the source PDF of ${t.data.brand} ${t.data.model} by ${relOf(t.data)}`);
      setTask(db, name, 'running', null, true);
      let failed: string | null = null;
      const rel = relOf(t.data);
      const steps: [string, string[]][] = [
        ['replace-manual.ts', [t.curatedFile]], // takes its own backup
        ['import-manual.ts', [rel]],
        ['approve-all.ts', []],
        ['verify-records.ts', ['--apply']],
        ['link-topic-pages.ts', ['--apply']],
      ];
      for (const [script, args] of steps) {
        const r = await runCli(script, args, log);
        if (r.code !== 0) { failed = `${script} exited ${r.code}: ${r.tail.replace(/\s+/g, ' ').slice(-400)}`; break; }
      }
      if (failed) { setTask(db, name, 'failed', failed); results.push({ name, status: 'failed', detail: failed }); log(`Data task ${name} FAILED: ${failed}`); continue; }
      setTask(db, name, 'done', null);
      imported++;
      results.push({ name, status: 'done' });
    }
    for (const t of listManualTasks()) {
      if (!t.data.sync_registers) continue;
      const name = `sync-registers:${t.curatedFile}`;
      const row = db.prepare('SELECT status FROM data_tasks WHERE name = ?').get(name) as { status: string } | undefined;
      if (row && (row.status === 'done' || row.status === 'already_present')) continue;
      if (row?.status === 'failed' && !opts.retryFailed) continue;
      if (!present(db, t.data)) continue; // manual not on this database yet: the normal import brings the registers
      const want = t.data.modbus_registers?.length ?? 0;
      const models = findModel(db, t.data.brand, String(t.data.model ?? '')).filter((m) => m.name.toLowerCase() === String(t.data.model ?? '').toLowerCase());
      const have = models.reduce((n, m) => n + (db.prepare('SELECT COUNT(*) n FROM modbus_registers WHERE model_id = ?').get(m.id) as { n: number }).n, 0);
      if (have >= want) { if (!opts.dryRun) setTask(db, name, 'already_present', `${have} registers present`); results.push({ name, status: 'already_present', detail: `${have} registers present` }); continue; }
      const pdf = pdfOf(t.data);
      if (!pdf || !fs.existsSync(pdf)) { results.push({ name, status: 'waiting_for_pdf', detail: relOf(t.data) }); continue; }
      if (opts.dryRun) { results.push({ name, status: 'skipped', detail: `dry run: would stage ${want - have} registers` }); continue; }
      log(`Data task ${name}: staging the registers of ${t.data.brand} ${t.data.model} (${have} -> ${want})`);
      setTask(db, name, 'running', null, true);
      try {
        log(`  backup: ${createBackup(db, `data-task-${name.replace(/[^a-z0-9]+/gi, '-')}`).relPath}`);
        const steps: [string, string[]][] = [
          ['import-manual.ts', [relOf(t.data)]],
          ['approve-all.ts', []],
          ['verify-records.ts', ['--apply']],
        ];
        let failed: string | null = null;
        for (const [script, args] of steps) {
          const r = await runCli(script, args, log);
          if (r.code !== 0) { failed = `${script} exited ${r.code}: ${r.tail.replace(/\s+/g, ' ').slice(-400)}`; break; }
        }
        if (failed) { setTask(db, name, 'failed', failed); results.push({ name, status: 'failed', detail: failed }); log(`Data task ${name} FAILED: ${failed}`); continue; }
        setTask(db, name, 'done', null);
        imported++;
        results.push({ name, status: 'done' });
      } catch (e: any) {
        setTask(db, name, 'failed', String(e?.message ?? e));
        results.push({ name, status: 'failed', detail: String(e?.message ?? e) });
      }
    }
    for (const t of listManualTasks()) {
      const row = db.prepare('SELECT status FROM data_tasks WHERE name = ?').get(t.name) as { status: string } | undefined;
      if (row && (row.status === 'done' || row.status === 'already_present')) continue;
      if (row?.status === 'failed' && !opts.retryFailed) continue;
      const why = present(db, t.data);
      if (why) { if (!opts.dryRun) setTask(db, t.name, 'already_present', why); results.push({ name: t.name, status: 'already_present', detail: why }); continue; }
      const pdf = pdfOf(t.data);
      if (!pdf || !fs.existsSync(pdf)) { results.push({ name: t.name, status: 'waiting_for_pdf', detail: relOf(t.data) }); continue; }
      if (opts.dryRun) { results.push({ name: t.name, status: 'skipped', detail: 'dry run: would import' }); continue; }

      log(`Data task ${t.name}: importing ${t.data.brand} ${t.data.model} from ${relOf(t.data)}`);
      setTask(db, t.name, 'running', null, true);
      try {
        log(`  backup: ${createBackup(db, `data-task-${t.curatedFile.replace(/\.json$/i, '')}`).relPath}`);
        const rel = relOf(t.data);
        const steps: [string, string[]][] = [
          ['new-manual.ts', [rel, '--brand', String(t.data.brand), '--model', String(t.data.model), ...(t.data.document_revision ? ['--revision', t.data.document_revision] : []), ...(t.data.document_title ? ['--title', t.data.document_title] : [])]],
          ['import-manual.ts', [rel]],
          ['approve-all.ts', []],
          ['verify-records.ts', ['--apply']],
          ['link-topic-pages.ts', ['--apply']],
        ];
        let failed: string | null = null;
        for (const [script, args] of steps) {
          const r = await runCli(script, args, log);
          if (r.code !== 0) { failed = `${script} exited ${r.code}: ${r.tail.replace(/\s+/g, ' ').slice(-400)}`; break; }
        }
        if (failed) { setTask(db, t.name, 'failed', failed); results.push({ name: t.name, status: 'failed', detail: failed }); log(`Data task ${t.name} FAILED: ${failed}`); continue; }
        setTask(db, t.name, 'done', null);
        imported++;
        results.push({ name: t.name, status: 'done' });
      } catch (e: any) {
        setTask(db, t.name, 'failed', String(e?.message ?? e));
        results.push({ name: t.name, status: 'failed', detail: String(e?.message ?? e) });
      }
    }
    if (imported && !opts.dryRun) log(`Function maps applied: +${applyAllFunctionMaps(db, log)} links`);
  } finally {
    running = false;
  }
  return results;
}
