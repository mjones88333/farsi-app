// Build app/content.json from the Obsidian vault + content/units/*.json.
// Run after every tutoring session and after editing a unit:  node tools/build-content.mjs
//   (default)  PUBLIC build, safe to host: no mistake log, no culture notes, no tutor remarks.
//   --full     private local build with everything. Never commit it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { foldKey } from '../app/matcher.js';
import { expandUnit } from './lib/expand.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const VAULT = process.env.FARSI_VAULT || path.resolve(appDir, '..', 'Learn Farsi');
const UNITS_DIR = path.join(appDir, 'content', 'units');
const GLOSSARY = path.join(appDir, 'content', 'glossary.json');
const OUT = path.join(appDir, 'app', 'content.json');
const FULL = process.argv.includes('--full');

const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);

const slug = (s) => s.toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9\-]+/g, '-').replace(/^-+|-+$/g, '');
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
const cleanMd = (s) => s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1').trim();
function section(body, heading) {
  const re = new RegExp(`^##\\s+${heading}\\s*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'm');
  const m = body.match(re);
  return m ? cleanMd(m[1]) : '';
}

// Vault notes mix course facts with tutor remarks about the learner. Public builds keep the facts.
const SESSION_REMARK = /\b(he|his|him|michael)\b|first attempt|first wrote|lesson \d|fixed on|answered correctly|unprompted|mistake log|not yet produced/i;
const scrub = (txt) => (FULL ? txt : txt.split(/(?<=[.!?])\s+/).filter((s) => !SESSION_REMARK.test(s)).join(' '));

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
    spoken: scrub(spokenLine ? cleanMd(spokenLine[1]) : ''),
    note: scrub(section(body, 'Notes')),
    source: 'vault',
    seed: { status: fm.status || 'new', correct_uses: Number(fm.correct_uses || 0) },
  };
}

// ---- units ------------------------------------------------------------------
const glossary = JSON.parse(fs.readFileSync(GLOSSARY, 'utf8'));
const MIN = glossary.minimums;
const unitFiles = fs.readdirSync(UNITS_DIR).filter((f) => /^u\d+\.json$/.test(f)).sort();
if (!unitFiles.length) err('content/units has no unit files');

const units = [];
const dialogues = [];
const grammar = [];
const itemOwner = {};
for (const f of unitFiles) {
  let u;
  try {
    u = expandUnit(JSON.parse(fs.readFileSync(path.join(UNITS_DIR, f), 'utf8')));
  } catch (e) {
    err(`${f}: ${e.message}`);
    continue;
  }
  for (const [id, o] of Object.entries(u.items || {})) {
    if (itemOwner[id]) err(`${f}: item "${id}" is already defined in ${itemOwner[id]}`);
    itemOwner[id] = f;
    if (items[id]) {
      const { note, ...rest } = o;
      Object.assign(items[id], rest);
      if (note) items[id].note = note;
    } else if (o.rom && o.en) {
      items[id] = { id, source: 'course', seed: { status: 'new', correct_uses: 0 }, ...o };
    } else {
      err(`${f}: item "${id}" matches no vault note and has no rom/en`);
    }
  }
  for (const d of u.dialogues || []) dialogues.push({ ...d, unitId: u.id });
  for (const g of u.grammar || []) grammar.push({ ...g, unitId: u.id });
  const { items: _i, dialogues: _d, grammar: _g, ...rest } = u;
  units.push(rest);
}

// ---- Farsi-script answers (typed answers in script are graded, never shown) --
const SCRIPT = path.join(appDir, 'content', 'script-answers.json');
const scriptAnswers = fs.existsSync(SCRIPT) ? JSON.parse(fs.readFileSync(SCRIPT, 'utf8')) : { items: {}, sentences: {}, nodes: {} };
for (const [id, list] of Object.entries(scriptAnswers.items || {})) {
  if (!items[id]) err(`script-answers: unknown item "${id}"`);
  else items[id].faAccept = list;
}
{
  const allSentences = new Map(units.flatMap((u) => u.lessons.flatMap((l) => (l.sentences || []).map((s) => [s.id, s]))));
  for (const [id, list] of Object.entries(scriptAnswers.sentences || {})) {
    if (!allSentences.has(id)) err(`script-answers: unknown sentence "${id}"`);
    else allSentences.get(id).faAccept = list;
  }
  const allNodes = new Map(dialogues.flatMap((d) => d.nodes.map((n) => [`${d.id}/${n.id}`, n])));
  for (const [key, v] of Object.entries(scriptAnswers.nodes || {})) {
    const n = allNodes.get(key);
    if (!n) err(`script-answers: unknown node "${key}"`);
    else if (n.t !== 'type') err(`script-answers: node "${key}" is not a typed answer`);
    else {
      n.fa = v.fa;
      n.faAccept = v.accept || [];
    }
  }
  for (const d of dialogues) for (const n of d.nodes) if (n.t === 'type' && !n.fa) warn(`dialogue ${d.id}/${n.id}: typed answer has no Farsi-script version in script-answers.json`);
}

// ---- lint -------------------------------------------------------------------
const checkRom =(where, s) => {
  if (ARABIC.test(s)) err(`${where}: Persian script in a displayed field`);
  else if (!ROM_OK.test(s)) err(`${where}: unexpected characters in romanization "${s}"`);
};
const tokensOf = (s) => s.toLowerCase().split(/[\s\-]+/).map((t) => t.replace(/[^a-z]/g, '')).filter(Boolean);
const spellings = new Map(); // fold key -> Map(spelling -> where)
const seeTokens = (where, s) => {
  for (const t of tokensOf(s)) {
    const k = foldKey(t);
    if (!spellings.has(k)) spellings.set(k, new Map());
    if (!spellings.get(k).has(t)) spellings.get(k).set(t, where);
  }
};

{
  const seenRom = new Map();
  const seenEn = new Map();
  for (const it of Object.values(items)) {
    const r = it.rom.toLowerCase();
    if (seenRom.has(r)) err(`duplicate word "${it.rom}": items ${seenRom.get(r)} and ${it.id}`);
    seenRom.set(r, it.id);
    const e = it.en.toLowerCase();
    if (seenEn.has(e) && itemOwner[it.id] && itemOwner[seenEn.get(e)]) warn(`same English meaning "${it.en}" on items ${seenEn.get(e)} and ${it.id}: a match or choice could be ambiguous`);
    seenEn.set(e, it.id);
  }
}
for (const it of Object.values(items)) {
  checkRom(`item ${it.id} rom`, it.rom);
  if (ARABIC.test(it.en)) err(`item ${it.id}: Persian script in en`);
  if (!it.fa && !it.recognition) warn(`item ${it.id}: no fa (no audio)`);
}

const taught = new Set();
const sentenceIds = new Set();
const lessonIds = new Set();
const unitIds = new Set(units.map((u) => u.id));
const reportRows = [];
let allText = ''; // folded text of every sentence and dialogue line, for the example-sentence check
const fold = (s) => tokensOf(s).map(foldKey).join(' ');

for (const u of units) {
  // pilot units get warnings instead of errors for count rules
  const count = (msg) => (u.pilot ? warn(`${u.id} (pilot): ${msg}`) : err(`${u.id}: ${msg}`));
  const real = u.lessons.filter((l) => !l.checkpoint);
  const unitWords = new Set();
  if (u.checkpointUnit) {
    if (!u.lessons.some((l) => l.checkpoint)) err(`${u.id}: a checkpoint unit needs a checkpoint lesson`);
    if (real.length) err(`${u.id}: a checkpoint unit teaches nothing, it only tests (found ${real.length} ordinary lessons)`);
  }

  if (!u.checkpointUnit && (real.length < MIN.lessonsPerUnit.min || real.length > MIN.lessonsPerUnit.max)) count(`${real.length} lessons, expected ${MIN.lessonsPerUnit.min} to ${MIN.lessonsPerUnit.max}`);

  for (const l of u.lessons) {
    if (lessonIds.has(l.id)) err(`duplicate lesson id ${l.id}`);
    lessonIds.add(l.id);

    if (l.checkpoint) {
      for (const c of l.checkpoint.covers || []) if (!unitIds.has(c)) err(`lesson ${l.id}: checkpoint covers unknown unit "${c}"`);
      if (!(l.checkpoint.size > 0)) err(`lesson ${l.id}: checkpoint needs a size`);
      continue;
    }

    if (!l.teach?.length) err(`lesson ${l.id}: nothing to teach`);
    let fresh = 0;
    for (const id of l.teach || []) {
      if (!items[id]) {
        err(`lesson ${l.id}: unknown item "${id}"`);
        continue;
      }
      if (!taught.has(id)) fresh++;
      taught.add(id);
      unitWords.add(id);
      seeTokens(`item ${id}`, items[id].rom);
      for (const a of items[id].accept || []) seeTokens(`item ${id} accept`, a);
    }
    if (fresh > MIN.newWordsPerLesson.max) count(`lesson ${l.id} teaches ${fresh} new words, max ${MIN.newWordsPerLesson.max}`);

    const sents = l.sentences || [];
    if (sents.length < MIN.sentencesPerLesson.min) count(`lesson ${l.id} has ${sents.length} sentences, min ${MIN.sentencesPerLesson.min}`);
    for (const s of sents) {
      if (sentenceIds.has(s.id)) err(`duplicate sentence id ${s.id}`);
      sentenceIds.add(s.id);
      checkRom(`sentence ${s.id}`, s.rom);
      seeTokens(`sentence ${s.id}`, s.rom);
      for (const a of s.accept || []) seeTokens(`sentence ${s.id} accept`, a);
      allText += ' ' + fold(s.rom);
      if (!s.fa) warn(`sentence ${s.id}: no fa (no audio)`);
    }
    for (const c of l.contrasts || []) {
      checkRom(`contrast in ${l.id}`, c.right);
      checkRom(`contrast in ${l.id}`, c.wrong); // allowed to be a misspelling, so not added to the spelling check
      seeTokens(`contrast ${l.id}`, c.right);
    }
  }

  if (!u.checkpointUnit && (unitWords.size < MIN.wordsPerUnit.min || unitWords.size > MIN.wordsPerUnit.max)) count(`${unitWords.size} words, expected ${MIN.wordsPerUnit.min} to ${MIN.wordsPerUnit.max}`);

  const ud = dialogues.filter((d) => d.unitId === u.id);
  const minScenes = u.checkpointUnit ? 1 : MIN.dialoguesPerUnit.min;
  if (ud.length < minScenes) count(`${ud.length} role-plays, min ${minScenes}`);
  reportRows.push({ id: u.id, title: u.title, lessons: real.length, words: unitWords.size, dialogues: ud.length, pilot: !!u.pilot });
}

let reviewNodes = 0;
for (const d of dialogues) {
  const ids = new Set(d.nodes.map((n) => n.id));
  if (ids.size !== d.nodes.length) err(`dialogue ${d.id}: duplicate node ids`);
  if (!ids.has('start')) err(`dialogue ${d.id}: no start node`);
  let wrongBranches = 0;
  for (const n of d.nodes) {
    if (n.next && !ids.has(n.next)) err(`dialogue ${d.id}/${n.id}: next "${n.next}" not found`);
    if (n.rom) {
      checkRom(`dialogue ${d.id}/${n.id}`, n.rom);
      seeTokens(`dialogue ${d.id}/${n.id}`, n.rom);
      allText += ' ' + fold(n.rom);
    }
    if (n.target) {
      checkRom(`dialogue ${d.id}/${n.id} target`, n.target);
      seeTokens(`dialogue ${d.id}/${n.id} target`, n.target);
      allText += ' ' + fold(n.target);
    }
    for (const a of n.accept || []) seeTokens(`dialogue ${d.id}/${n.id} accept`, a);
    for (const o of n.options || []) {
      checkRom(`dialogue ${d.id}/${n.id} option`, o.rom);
      seeTokens(`dialogue ${d.id}/${n.id} option`, o.rom);
      allText += ' ' + fold(o.rom);
      if (o.grade === 'bad') wrongBranches++;
    }
    if (n.t === 'type' && (n.traps || []).length) wrongBranches++;
    if (n.t === 'host' && !n.fa) warn(`dialogue ${d.id}/${n.id}: host line has no fa (no audio)`);
    if (n.t === 'choose' && !(n.options || []).some((o) => o.grade === 'best')) err(`dialogue ${d.id}/${n.id}: no best option`);
    if (n.review) reviewNodes++;
  }
  const u = units.find((x) => x.id === d.unitId);
  if (wrongBranches < MIN.wrongBranchPerDialogue.min) (u?.pilot ? warn : err)(`dialogue ${d.id}: no wrong branch (needs a "bad" option or a type node with traps)`);
}

// Spelling consistency: the same word spelled two ways across units.
const allowed = (glossary.allowVariants || []).map((g) => new Set(g));
for (const [, variants] of spellings) {
  if (variants.size < 2) continue;
  const names = [...variants.keys()];
  if (allowed.some((g) => names.every((n) => g.has(n)))) continue;
  err(`inconsistent spelling: ${names.map((n) => `"${n}" (${variants.get(n)})`).join(' vs ')}. Pick one, or list it under allowVariants in content/glossary.json`);
}

// Every taught word should appear in at least one sentence or role-play line.
for (const id of taught) {
  const k = fold(items[id].rom);
  if (k && !` ${allText} `.includes(` ${k} `)) warn(`word "${id}" is taught but never appears in a sentence or role-play`);
}
for (const id of vaultIds) if (!taught.has(id)) warn(`vault word "${id}" is not taught in any lesson yet`);

// ---- vault notes for the Notes tab -----------------------------------------
const culture = [];
const cultureDir = path.join(VAULT, 'Culture');
if (fs.existsSync(cultureDir)) {
  for (const f of fs.readdirSync(cultureDir).filter((x) => x.endsWith('.md'))) {
    const { body } = parseNote(path.join(cultureDir, f));
    culture.push({ id: slug(f), title: f.replace(/\.md$/, ''), body: cleanMd(body.replace(/^#\s+.*\n/, '')) });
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

// Grammar notes the vault tutor wrote (Grammar/*.md). Course-authored ones come from the unit files.
const grammarDir = path.join(VAULT, 'Grammar');
if (fs.existsSync(grammarDir)) {
  for (const f of fs.readdirSync(grammarDir).filter((x) => x.endsWith('.md'))) {
    const { body } = parseNote(path.join(grammarDir, f));
    const text = scrub(cleanMd(body.replace(/^#\s+.*\n/, '')));
    if (text.trim()) grammar.push({ id: 'v-' + slug(f), title: f.replace(/\.md$/, ''), body: text, source: 'vault' });
  }
}

// ---- practice lessons ---------------------------------------------------------
// Every ordinary unit gets an automatic last lesson that remixes its own words and sentences.
for (const u of units) {
  if (u.checkpointUnit) continue;
  u.lessons.push({ id: u.id + 'p', title: 'Practice: ' + u.title, practice: { unit: u.id }, teach: [], intro: 'No new words. A mixed round of everything in this unit: words, sentences, typing and the pairs you tend to mix up.' });
}

// ---- write ------------------------------------------------------------------
const content = {
  built: new Date().toISOString(),
  public: !FULL,
  items,
  units,
  dialogues,
  grammar,
  culture: FULL ? culture : [],
  vaultMistakes: FULL ? vaultMistakes : [],
};
content.version = crypto.createHash('sha1').update(JSON.stringify({ ...content, built: 0 })).digest('hex').slice(0, 10);

if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  for (const e of errors) console.error('  x ' + e);
  if (warns.length) console.error(`(${warns.length} warning(s) not shown)`);
  process.exit(1);
}

fs.writeFileSync(OUT, JSON.stringify(content));
const nLessons = units.reduce((n, u) => n + u.lessons.length, 0);
console.log(`Built ${path.relative(appDir, OUT)}  (version ${content.version}, ${FULL ? 'FULL, do not commit' : 'public'})`);
console.log(`  ${Object.keys(items).length} items (${vaultIds.size} from vault), ${units.length} unit(s), ${nLessons} lessons, ${dialogues.length} role-plays, ${grammar.length} grammar notes`);
for (const r of reportRows) console.log(`  ${r.id}${r.pilot ? ' (pilot)' : ''}: ${r.lessons} lessons, ${r.words} words, ${r.dialogues} role-plays  ${r.title}`);
console.log(`  ${reviewNodes} role-play lines + ${Object.values(items).filter((i) => i.review).length} items flagged for native review`);
if (warns.length) {
  console.log(`\n${warns.length} warning(s):`);
  for (const w of warns) console.log('  ! ' + w);
}
