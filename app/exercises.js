// Turns lesson data into a queue of exercise steps. Content is data; exercises are generated.
import * as store from './store.js';

export const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pick = (a, n) => shuffle(a.slice()).slice(0, n);

export const tokensOf = (rom) => rom.replace(/[.!?,]/g, '').split(/\s+/).filter(Boolean);

function distract(item, pool, field, n) {
  const seen = new Set([item[field]]);
  const out = [];
  for (const it of shuffle(pool.slice())) {
    if (it.id === item.id || seen.has(it[field])) continue;
    seen.add(it[field]);
    out.push(it[field]);
    if (out.length >= n) break;
  }
  return out;
}

function mcStep(item, dir, pool) {
  const field = dir === 'rom2en' ? 'en' : 'rom';
  const options = shuffle([item[field], ...distract(item, pool, field, 3)]);
  return { kind: 'mc', dir, itemId: item.id, options, answer: options.indexOf(item[field]) };
}

function tilesStep(s, sentences) {
  const answer = tokensOf(s.rom).map((t) => t.toLowerCase());
  const have = new Set(answer);
  const extra = pick(
    [...new Set(sentences.filter((x) => x.id !== s.id).flatMap((x) => tokensOf(x.rom).map((t) => t.toLowerCase())))].filter((t) => !have.has(t)),
    2,
  );
  const accepted = [answer, ...(s.accept || []).map((a) => tokensOf(a).map((t) => t.toLowerCase()))];
  const bank = shuffle([...answer, ...extra]).map((text, i) => ({ id: i, text }));
  return { kind: 'tiles', sentenceId: s.id, prompt: s.en, answer, accepted, bank, fa: s.fa };
}

function sentMcStep(s, allSentences) {
  const wrong = pick(
    [...new Set(allSentences.filter((x) => x.id !== s.id && x.en !== s.en).map((x) => x.en))],
    2,
  );
  const options = shuffle([s.en, ...wrong]);
  return { kind: 'sentmc', sentenceId: s.id, rom: s.rom, fa: s.fa, options, answer: options.indexOf(s.en) };
}

const typeItem = (it) => ({ kind: 'type', itemId: it.id, prompt: it.en, target: { rom: it.rom, accept: it.accept, traps: it.traps, fa: it.fa, faAccept: it.faAccept }, fa: it.fa });
const typeSentence = (s) => ({ kind: 'type', sentenceId: s.id, prompt: s.en, target: { rom: s.rom, accept: s.accept, traps: s.traps, fa: s.fa, faAccept: s.faAccept }, fa: s.fa });

function contrastStep(c) {
  const options = shuffle([c.right, c.wrong]);
  return { kind: 'contrast', prompt: c.prompt, options, answer: options.indexOf(c.right), why: c.why };
}

export function buildLesson(lesson, C, { tts }) {
  const items = lesson.teach.map((id) => C.items[id]);
  const sentences = lesson.sentences || [];
  const allSentences = C.units.flatMap((u) => u.lessons.flatMap((l) => l.sentences || []));
  const st = store.state().items;
  const pool = Object.values(C.items).filter((it) => lesson.teach.includes(it.id) || st[it.id]);
  const steps = [];

  if (lesson.intro) steps.push({ kind: 'note', title: lesson.title, body: lesson.intro });

  // Warm-up: up to 3 due words from earlier lessons.
  for (const id of store.dueIds(3, lesson.teach)) {
    if (C.items[id]) steps.push({ ...mcStep(C.items[id], 'rom2en', pool), warm: true });
  }

  // Teach each word, then check it straight away.
  for (const it of items) {
    steps.push({ kind: 'card', itemId: it.id });
    steps.push(mcStep(it, 'rom2en', pool));
  }

  if (tts) for (const it of pick(items.filter((i) => i.fa), 3)) steps.push(mcStep(it, 'listen', pool));

  steps.push({ kind: 'match', itemIds: pick(items, 5).map((i) => i.id) });

  for (const it of pick(items.filter((i) => !i.recognition && i.rom.length > 3), 3)) steps.push(typeItem(it));

  const productive = sentences.filter((s) => !s.recognition);
  for (const s of sentences) steps.push(s.recognition ? sentMcStep(s, allSentences) : tilesStep(s, sentences));
  if (productive.length) steps.push(typeSentence(productive[productive.length - 1]));

  for (const c of lesson.contrasts || []) steps.push(contrastStep(c));
  return steps;
}

/**
 * Checkpoint: a fixed-size quiz drawn from everything in the covered units. No cards, no hints.
 * A mix of typing and multiple choice, plus up to two "which is right" pairs from the lessons.
 */
export function buildCheckpoint(lesson, C) {
  const cp = lesson.checkpoint;
  const covered = C.units.filter((u) => cp.covers.includes(u.id)).flatMap((u) => u.lessons.filter((l) => !l.checkpoint));
  const items = [...new Set(covered.flatMap((l) => l.teach || []))].map((id) => C.items[id]).filter(Boolean);
  const contrasts = pick(covered.flatMap((l) => l.contrasts || []), 2);
  const nItems = Math.max(1, cp.size - contrasts.length);
  const steps = pick(items, nItems).map((it, i) => (!it.recognition && it.rom.length > 3 && i % 3 === 0 ? typeItem(it) : mcStep(it, i % 2 ? 'en2rom' : 'rom2en', items)));
  return [{ kind: 'note', title: lesson.title, body: lesson.intro || '' }, ...shuffle([...steps, ...contrasts.map(contrastStep)])];
}

/** Mixed review of due words. Lower boxes get easier exercise types. */
export function buildReview(C, { tts, limit = 10 }) {
  const ids = store.dueIds(limit);
  const st = store.state().items;
  const pool = Object.values(C.items).filter((it) => st[it.id]);
  const steps = [];
  for (const id of ids) {
    const it = C.items[id];
    const box = st[id].box;
    if (box >= 4 && !it.recognition && it.rom.length > 3) steps.push({ ...typeItem(it), review: true });
    else if (box >= 2) steps.push({ ...mcStep(it, 'en2rom', pool), review: true });
    else if (tts && it.fa && Math.random() < 0.4) steps.push({ ...mcStep(it, 'listen', pool), review: true });
    else steps.push({ ...mcStep(it, 'rom2en', pool), review: true });
  }
  return steps;
}

/**
 * Practice: an automatic extra lesson at the end of each unit. It reuses the unit's own words
 * and sentences in new combinations, so nothing new has to be authored or reviewed.
 */
export function buildPractice(lesson, C, { tts }) {
  const unit = C.units.find((u) => u.id === lesson.practice.unit);
  const lessons = unit.lessons.filter((l) => !l.checkpoint && !l.practice);
  const items = [...new Set(lessons.flatMap((l) => l.teach || []))].map((id) => C.items[id]).filter(Boolean);
  const sentences = lessons.flatMap((l) => l.sentences || []);
  const contrasts = lessons.flatMap((l) => l.contrasts || []);
  const typeable = items.filter((i) => !i.recognition && i.rom.length > 3);
  const steps = [{ kind: 'note', title: lesson.title, body: lesson.intro }];
  for (const [i, it] of pick(items, 8).entries()) steps.push(mcStep(it, i % 2 ? 'en2rom' : 'rom2en', items));
  if (tts) for (const it of pick(items.filter((i) => i.fa), 2)) steps.push(mcStep(it, 'listen', items));
  for (let k = 0; k < 2; k++) steps.push({ kind: 'match', itemIds: pick(items, 5).map((i) => i.id) });
  for (const it of pick(typeable, 4)) steps.push(typeItem(it));
  const productive = sentences.filter((s) => !s.recognition);
  for (const s of pick(productive, 4)) steps.push(tilesStep(s, sentences));
  for (const s of pick(sentences, 2)) steps.push(sentMcStep(s, sentences));
  if (productive.length) steps.push(typeSentence(pick(productive, 1)[0]));
  for (const c of pick(contrasts, 3)) steps.push(contrastStep(c));
  return steps;
}
