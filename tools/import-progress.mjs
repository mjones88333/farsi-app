// Read an exported app progress file into the vault.
//   node tools/import-progress.mjs <export.json>            dry run, changes nothing
//   node tools/import-progress.mjs <export.json> --write    apply
//   --vault <path>   use another vault folder (for tests)
//
// What it changes:
//   Vocabulary/*.md   status goes up (new -> learning -> known) and correct_uses goes up, never down.
//                     If the app suggests a lower status it only reports it. The tutor decides.
//   Mistake Log.md    adds rows for typed, tile and role-play mistakes. Skips rows already there.
// It never touches anything else.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--vault');
const WRITE = flag('--write');
const here = path.dirname(fileURLToPath(import.meta.url));
const VAULT = path.resolve(opt('--vault') || process.env.FARSI_VAULT || path.join(here, '..', '..', 'Learn Farsi'));

if (!file) {
  console.error('Usage: node tools/import-progress.mjs <export.json> [--write] [--vault <path>]');
  process.exit(2);
}
const exp = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
if (exp.app !== 'farsi-app' || !exp.state) {
  console.error('That file is not a Farsi app progress export.');
  process.exit(2);
}
const S = exp.state;
const slug = (s) => s.toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9\-]+/g, '-').replace(/^-+|-+$/g, '');
const RANK = { new: 0, learning: 1, known: 2 };
const appStatus = (st) => (!st || !st.seen ? 'new' : st.streak >= 3 && st.box >= 3 ? 'known' : st.box >= 2 || st.correct >= 3 ? 'learning' : 'new');

const changes = [];
const notes = [];
const pendingWrites = new Map(); // path -> new text

// ---- vocabulary -------------------------------------------------------------
const vocabDir = path.join(VAULT, 'Vocabulary');
for (const f of fs.readdirSync(vocabDir).filter((x) => x.endsWith('.md'))) {
  const id = slug(f);
  const st = S.items?.[id];
  if (!st) continue;
  const p = path.join(vocabDir, f);
  const raw = fs.readFileSync(p, 'utf8');
  const fmEnd = raw.indexOf('\n---', raw.indexOf('---') + 3);
  if (fmEnd < 0) continue;
  let head = raw.slice(0, fmEnd);
  const tail = raw.slice(fmEnd);

  const getKey = (k) => (head.match(new RegExp(`^${k}:[ \\t]*(.*?)\\r?$`, 'm')) || [])[1];
  const setKey = (k, v) => (head = head.replace(new RegExp(`^(${k}:[ \\t]*)(.*?)(\\r?)$`, 'm'), `$1${v}$3`));
  const oldStatus = getKey('status');
  const oldCorrect = Number(getKey('correct_uses') || 0);
  if (oldStatus === undefined) {
    notes.push(`${f}: no status line, skipped`);
    continue;
  }

  const a = appStatus(st);
  const newStatus = RANK[a] > RANK[oldStatus] ? a : oldStatus;
  const newCorrect = Math.max(oldCorrect, st.correct || 0);
  if (RANK[a] < RANK[oldStatus]) notes.push(`${f}: vault says ${oldStatus}, app says ${a}. Left as is. Tutor to decide.`);

  if (newStatus !== oldStatus || newCorrect !== oldCorrect) {
    if (newStatus !== oldStatus) setKey('status', newStatus);
    if (getKey('correct_uses') !== undefined) setKey('correct_uses', String(newCorrect));
    else notes.push(`${f}: no correct_uses line, count not updated`);
    changes.push(`${f}: ${newStatus !== oldStatus ? `status ${oldStatus} -> ${newStatus}` : 'status unchanged'}, correct_uses ${oldCorrect} -> ${newCorrect}`);
    pendingWrites.set(p, head + tail);
  }
}

// ---- mistake log ------------------------------------------------------------
const logPath = path.join(VAULT, 'Mistake Log.md');
const KINDS = new Set(['type', 'tiles', 'roleplay', 'contrast']);
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const ymd = (t) => {
  const d = new Date(t);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
if (fs.existsSync(logPath)) {
  const raw = fs.readFileSync(logPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const existing = new Set(
    lines
      .filter((l) => /^\|\s*\d{4}-\d{2}-\d{2}/.test(l))
      .map((l) => {
        const c = l.split('|').map((x) => x.trim());
        return `${c[1]}|${c[2].toLowerCase()}|${c[3].toLowerCase()}`;
      }),
  );
  const rows = [];
  for (const m of S.mistakes || []) {
    if (!KINDS.has(m.kind) || !m.typed || !m.expected) continue;
    const row = [ymd(m.t), cell(m.typed), cell(m.expected), cell(m.note), 'App'];
    const key = `${row[0]}|${row[1].toLowerCase()}|${row[2].toLowerCase()}`;
    if (existing.has(key)) continue;
    existing.add(key);
    rows.push(`| ${row.join(' | ')} |`);
  }
  if (rows.length) {
    const logIdx = lines.findIndex((l) => /^##\s+Log\s*$/.test(l));
    let last = -1;
    for (let i = logIdx < 0 ? 0 : logIdx; i < lines.length; i++) if (/^\|/.test(lines[i])) last = i;
    if (last < 0) notes.push('Mistake Log has no table under "## Log", rows not added');
    else {
      lines.splice(last + 1, 0, ...rows);
      pendingWrites.set(logPath, lines.join(eol));
      changes.push(`Mistake Log.md: ${rows.length} new row(s)`);
    }
  }
} else notes.push('No Mistake Log.md found, mistakes not imported');

// ---- report -----------------------------------------------------------------
console.log(`${WRITE ? 'Applying' : 'Dry run'} against ${VAULT}`);
console.log(`Export from ${exp.exportedAt || 'unknown date'}: ${Object.keys(S.items || {}).length} words tracked, ${(S.mistakes || []).length} mistakes, ${S.xp || 0} XP`);
if (!changes.length) console.log('Nothing to change.');
for (const c of changes) console.log('  ' + c);
for (const n of notes) console.log('  note: ' + n);
if (WRITE) {
  for (const [p, text] of pendingWrites) fs.writeFileSync(p, text);
  console.log(`Wrote ${pendingWrites.size} file(s).`);
} else if (changes.length) console.log('Run again with --write to apply.');
