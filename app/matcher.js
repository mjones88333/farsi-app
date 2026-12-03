// Lenient Finglish matcher.
// Goal: grade pronunciation and word choice, not spelling. But never accept a real
// word error (dars for dard) just because it is one letter off.

const base = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`´]/g, "'");

const tokens = (s) =>
  base(s)
    .split(/[\s\-]+/)
    .map((t) => t.replace(/[^a-z]/g, ''))
    .filter(Boolean);

// Fold sets, applied per word.
const vowelFold = (w) => w.replace(/aa/g, 'a').replace(/oo|ou|uu/g, 'u').replace(/ee|ii/g, 'i');
const consFold = (w) => w.replace(/kh/g, 'k').replace(/gh|q/g, 'g').replace(/([^aeiou])\1+/g, '$1');
const endFold = (w) => (w.length > 2 ? w.replace(/(e|a)h$/, '$1') : w);

const join = (toks, ...fns) => toks.map((w) => fns.reduce((x, f) => f(x), w)).join('');

const exactKey = (s) => tokens(s).join('');
const keys = (s) => {
  const t = tokens(s);
  return {
    exact: t.join(''),
    end: join(t, endFold),
    vowel: join(t, endFold, vowelFold),
    cons: join(t, endFold, consFold),
    all: join(t, endFold, vowelFold, consFold),
  };
};

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// ---- Farsi script -----------------------------------------------------------
// The learner may type the answer in Persian script instead of Finglish. Script is only ever
// graded, never shown. Spacing, ZWNJ, diacritics and Arabic look-alike letters don't matter.
const FA = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/; // includes presentation forms from pasted text
export const hasScript = (s) => FA.test(s);

const faTokens = (s) =>
  s
    .normalize('NFKC') // presentation forms and ligatures back to plain letters
    .replace(/[ً-ٰٟۖ-ۭـ]/g, '') // diacritics, tatweel
    .replace(/[يى]/g, 'ی') // Arabic yeh -> Persian yeh
    .replace(/ك/g, 'ک') // Arabic kaf -> Persian kaf
    .replace(/[‌‍‎‏،؛؟٫٬.,!?;:"'«»()\-\s]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
// Written endings and their spoken twins, applied to both sides: hastid/hastin, dastetaan/dastetoon.
// Keep this list tiny. A fold that merges two real words lets a wrong answer through: an earlier
// -and/-an fold made the verb nakonad match the command nakon. List other written forms in script-answers.json.
const faFold = (w) => w.replace(/ید$/, 'ین').replace(/تان$/, 'تون').replace(/شان$/, 'شون').replace(/مان$/, 'مون');
const faKeys = (s) => {
  const t = faTokens(s);
  return { exact: t.join(''), fold: t.map(faFold).join('') };
};

function evaluateScript(input, target) {
  const forms = [target.fa, ...(target.faAccept || [])].filter(Boolean);
  if (!forms.length) return { result: 'wrong', note: 'Farsi script is not set up for this one yet. Type it in Finglish.' };
  const given = faKeys(input);
  const std = target.rom.replace(/[.!?\s]+$/, '');
  const main = faKeys(forms[0]);
  if (given.exact === main.exact) return { result: 'exact' };
  for (const f of forms) {
    const k = faKeys(f);
    if (given.exact === k.exact || given.fold === k.fold) return { result: 'variant', note: `Accepted. Say it: ${std}.` };
  }
  if (main.fold.length >= 4 && lev(given.fold, main.fold) <= 1) return { result: 'near', note: 'Close. Check the spelling.' };
  return { result: 'wrong' };
}

/**
 * Grade a typed answer, in Finglish or in Farsi script.
 * @param input   what the learner typed
 * @param target  { rom, accept?: string[], traps?: {wrong, why}[], fa?: string, faAccept?: string[] }
 * @returns { result: 'exact'|'variant'|'trap'|'near'|'wrong', note?: string }
 */
export function evaluate(input, target) {
  if (hasScript(input)) return evaluateScript(input, target);
  const given = keys(input);
  if (!given.exact) return { result: 'wrong' };
  const forms = [target.rom, ...(target.accept || [])];

  // Traps are real word errors from the Mistake Log. Check them first, and only when the
  // correct answer doesn't contain the same fragment.
  for (const trap of target.traps || []) {
    const frag = keys(trap.wrong).all;
    if (!frag) continue;
    const inInput = given.all.includes(frag);
    const inTarget = forms.some((f) => keys(f).all.includes(frag));
    if (inInput && !inTarget) return { result: 'trap', note: trap.why };
  }

  const std = target.rom.replace(/[.!?\s]+$/, '');
  let best = null;
  for (const f of forms) {
    const k = keys(f);
    if (given.exact === k.exact || given.end === k.end) return { result: 'exact' };
    if (given.vowel === k.vowel && given.cons !== k.cons) {
      best = best || { result: 'variant', note: `Accepted. Standard spelling: ${std}. Watch the vowel length when you say it.` };
    } else if (given.cons === k.cons && given.vowel !== k.vowel) {
      best = best || { result: 'variant', note: `Accepted. Standard spelling: ${std}. Say the kh and gh from the throat.` };
    } else if (given.all === k.all) {
      best = best || { result: 'variant', note: `Accepted. Standard spelling: ${std}.` };
    }
  }
  if (best) return best;

  const ref = keys(target.rom).all;
  const d = lev(given.all, ref);
  if (ref.length >= 4 && d <= 2) return { result: 'near', note: 'Close. Check the spelling of each word.' };
  return { result: 'wrong' };
}

export const isCorrect = (r) => r.result === 'exact' || r.result === 'variant';

/** Tile answers: compare token sequences. */
export function sameTokens(a, b) {
  return a.length === b.length && a.every((t, i) => exactKey(t) === exactKey(b[i]));
}

/** Spelling-insensitive key for one word. Words with the same key but different spelling are inconsistencies. */
export const foldKey = (word) => keys(word).all;

export const _test = { keys, lev };
