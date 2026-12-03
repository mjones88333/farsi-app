// Build app/content.json from the Obsidian vault + content/course.json.
// Run after every tutoring session:  node tools/build-content.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const VAULT = path.resolve(appDir, '..', 'Learn Farsi');
const COURSE = path.join(appDir, 'content', 'course.json');
const OUT = path.join(appDir, 'app', 'content.json');

const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/\.md$/, '')
    .replace(/[^a-z0-9\-]+/g, '-')
    .replace(/^-+|-+$/g, '');

const ARABIC = /[؀-ۿݐ-ݿ]/;
const ROM_OK = /^[A-Za-z'’\-\s.,!?()\/]+$/;

// ---- markdown helpers -------------------------------------------------------
function parseNote(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const fm = {};
  let body = raw;
  if (m) {
    body = m[2];
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
      if (kv) fm[kv[1]] = kv[2].trim();
    }
  }
  return { fm, body };
}

const cleanMd = (s) =>
  s
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .trim();

function section(body, heading) {
  const re = new RegExp(`^##\\s+${heading}\\s*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'm');
  const m = body.match(re);
  return m ? cleanMd(m[1]) : '';
}

// ---- vault words ------------------------------------------------------------
const items = {};
const vaultIds = new Set();
const vocabDir = path.join(VAULT, 'Vocabulary');
for (const f of fs.readdirSync(vocabDir).filter((x) => x.endsWith('.md'))) {
  const { fm, body } = parseNote(path.join(vocabDir, f));
  if (!fm.romanization || !fm.english) {
    warn(`Vocabulary/${f}: missing romanization or english, skipped`);
    continue;
  }
  const id = slug(f);
  const spokenLine = body.match(/\*\*Spoken:\*\*\s*(.+)/);
  vaultIds.add(id);
  items[id] = {
    id,
    rom: fm.romanization,
    en: fm.english,
    type: fm.type || 'word',
    register: fm.register || 'neutral',
    spoken: spokenLine ? cleanMd(spokenLine[1]) : '',
    note: section(body, 'Notes'),
    source: 'vault',
    seed: { status: fm.status || 'new', correct_uses: Number(fm.correct_uses || 0) },
  };
}

// ---- course layer -----------------------------------------------------------
const course = JSON.parse(fs.readFileSync(COURSE, 'utf8'));
for (const [id, o] of Object.entries(course.items || {})) {
  if (items[id]) {
    const { note, ...rest } = o;
    Object.assign(items[id], rest);
    if (note) items[id].note = note;
  } else if (o.rom && o.en) {
    items[id] = { id, source: 'course', seed: { status: 'new', correct_uses: 0 }, ...o };
  } else {
    err(`course.json item "${id}" matches no vault note and has no rom/en`);
  }
}

// ---- lint -------------------------------------------------------------------
const checkRom = (where, s) => {
  if (ARABIC.test(s)) err(`${where}: Persian script in a displayed field`);
  else if (!ROM_OK.test(s)) err(`${where}: unexpected characters in romanization "${s}"`);
};
const used = new Set();
const sentenceIds = new Set();
for (const it of Object.values(items)) {
  checkRom(`item ${it.id} rom`, it.rom);
  if (ARABIC.test(it.en)) err(`item ${it.id}: Persian script in en`);
  if (!it.fa && !it.recognition) warn(`item ${it.id}: no fa (no audio)`);
  if (it.review) warn(`item ${it.id}: flagged for native review`);
}
for (const u of course.units) {
  for (const l of u.lessons) {
    if (!l.teach?.length) err(`lesson ${l.id}: nothing to teach`);
    for (const id of l.teach || []) {
      if (!items[id]) err(`lesson ${l.id}: unknown item "${id}"`);
      used.add(id);
    }
    for (const s of l.sentences || []) {
      if (sentenceIds.has(s.id)) err(`duplicate sentence id ${s.id}`);
      sentenceIds.add(s.id);
      checkRom(`sentence ${s.id}`, s.rom);
      if (!s.fa) warn(`sentence ${s.id}: no fa (no audio)`);
    }
    for (const c of l.contrasts || []) {
      checkRom(`contrast in ${l.id}`, c.right);
      checkRom(`contrast in ${l.id}`, c.wrong);
    }
  }
}
for (const id of vaultIds) if (!used.has(id)) warn(`vault word "${id}" is not taught in any lesson yet`);

let reviewNodes = 0;
for (const d of course.dialogues) {
  const ids = new Set(d.nodes.map((n) => n.id));
  if (ids.size !== d.nodes.length) err(`dialogue ${d.id}: duplicate node ids`);
  for (const n of d.nodes) {
    if (n.next && !ids.has(n.next)) err(`dialogue ${d.id}/${n.id}: next "${n.next}" not found`);
    if (n.rom) checkRom(`dialogue ${d.id}/${n.id}`, n.rom);
    if (n.target) checkRom(`dialogue ${d.id}/${n.id} target`, n.target);
    for (const o of n.options || []) checkRom(`dialogue ${d.id}/${n.id} option`, o.rom);
    if (n.t === 'host' && !n.fa) warn(`dialogue ${d.id}/${n.id}: host line has no fa (no audio)`);
    if (n.t === 'choose' && !(n.options || []).some((o) => o.grade === 'best')) err(`dialogue ${d.id}/${n.id}: no best option`);
    if (n.review) reviewNodes++;
  }
  if (!ids.has('start')) err(`dialogue ${d.id}: no start node`);
}

// ---- vault notes for the Notes tab -----------------------------------------
const culture = [];
const cultureDir = path.join(VAULT, 'Culture');
if (fs.existsSync(cultureDir)) {
  for (const f of fs.readdirSync(cultureDir).filter((x) => x.endsWith('.md'))) {
    const { body } = parseNote(path.join(cultureDir, f));
    const title = f.replace(/\.md$/, '');
    culture.push({ id: slug(f), title, body: cleanMd(body.replace(/^#\s+.*\n/, '')) });
  }
}

const vaultMistakes = [];
const mlog = path.join(VAULT, 'Mistake Log.md');
if (fs.existsSync(mlog)) {
  const { body } = parseNote(mlog);
  for (const line of body.split('\n')) {
    const m = line.match(/^\|\s*(\d{4}-\d{2}-\d{2})\s*\|(.+)\|\s*$/);
    if (!m) continue;
    const cells = m[2].split('|').map((c) => cleanMd(c.trim()));
    if (cells.length >= 3) vaultMistakes.push({ date: m[1], said: cells[0], correct: cells[1], why: cells[2] || '' });
  }
}

// ---- public vs full build ---------------------------------------------------
// Default is the PUBLIC build, safe to host: no mistake log, no culture notes, and no tutor-session
// remarks that name the learner. Pass --full for a private local build with everything.
const FULL = process.argv.includes('--full');
if (!FULL) {
  // Vault word notes mix course facts with tutor remarks about the learner ("He said -e",
  // "First attempt was...", "answered correctly in lesson 1"). Keep the facts, drop the remarks.
  const SESSION_REMARK = /\b(he|his|him|michael)\b|first attempt|first wrote|lesson \d|fixed on|answered correctly|unprompted|mistake log|not yet produced/i;
  const scrub = (txt) => txt.split(/(?<=[.!?])\s+/).filter((s) => !SESSION_REMARK.test(s)).join(' ');
  for (const it of Object.values(items)) {
    if (it.source !== 'vault') continue;
    if (it.note) it.note = scrub(it.note);
    if (it.spoken) it.spoken = scrub(it.spoken);
  }
}

// ---- write ------------------------------------------------------------------
const content = {
  built: new Date().toISOString(),
  public: !FULL,
  items,
  units: course.units,
  dialogues: course.dialogues,
  culture: FULL ? culture : [],
  vaultMistakes: FULL ? vaultMistakes : [],
};
content.version = crypto.createHash('sha1').update(JSON.stringify({ ...content, built: 0 })).digest('hex').slice(0, 10);

if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  for (const e of errors) console.error('  ✗ ' + e);
  process.exit(1);
}

fs.writeFileSync(OUT, JSON.stringify(content));
const nLessons = course.units.reduce((n, u) => n + u.lessons.length, 0);
console.log(`Built ${path.relative(appDir, OUT)}  (version ${content.version}, ${FULL ? 'FULL, do not commit' : 'public'})`);
console.log(`  ${Object.keys(items).length} items (${vaultIds.size} from vault), ${nLessons} lessons, ${course.dialogues.length} role-plays, ${content.vaultMistakes.length} logged mistakes included`);
console.log(`  ${reviewNodes} role-play lines + ${Object.values(items).filter((i) => i.review).length} items flagged for native review`);
if (warns.length) {
  console.log(`\n${warns.length} warning(s):`);
  for (const w of warns) console.log('  ! ' + w);
}
