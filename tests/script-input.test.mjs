import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, isCorrect, hasScript } from '../app/matcher.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const C = JSON.parse(fs.readFileSync(path.join(here, '..', 'app', 'content.json'), 'utf8'));

const khoobam = { rom: 'Khoobam, mersi.', fa: 'خوبم، مرسی.' };

test('script is detected', () => {
  assert.ok(hasScript('خوبم'));
  assert.ok(!hasScript('khoobam'));
});

test('presentation-form letters (from pasted text) are read as plain letters', () => {
  const salaam = { rom: 'salaam', fa: 'سلام' };
  assert.ok(hasScript('ﺳﻼﻡ'));
  assert.equal(evaluate('ﺳﻼﻡ', salaam).result, 'exact');
});

test('exact script answer, ignoring punctuation and spacing', () => {
  assert.equal(evaluate('خوبم، مرسی.', khoobam).result, 'exact');
  assert.equal(evaluate('خوبم مرسی', khoobam).result, 'exact');
  assert.equal(evaluate('  خوبم   مرسی!  ', khoobam).result, 'exact');
});

test('ZWNJ, spaces and joined words all match', () => {
  const t = { rom: 'chaayi mikhorin', fa: 'چایی می‌خورین' };
  for (const v of ['چایی می‌خورین', 'چایی میخورین', 'چایی می خورین', 'چاییمیخورین']) assert.equal(evaluate(v, t).result, 'exact', v);
});

test('Arabic look-alike letters and diacritics are ignored', () => {
  assert.equal(evaluate('خُوبَم، مرسي', khoobam).result, 'exact'); // Arabic yeh, vowel marks
  assert.equal(evaluate('كتاب', { rom: 'ketaab', fa: 'کتاب' }).result, 'exact'); // Arabic kaf
});

test('written endings match their spoken twins and say how to say it', () => {
  const t = { rom: 'hastin', fa: 'هستین' };
  const r = evaluate('هستید', t);
  assert.equal(r.result, 'variant');
  assert.match(r.note, /Say it: hastin/);
  assert.equal(evaluate('دستتان درد نکنه', { rom: 'x', fa: 'دستتون درد نکنه' }).result, 'variant');
});

test('a command or truncated form is never accepted for the full word', () => {
  // Regression: an -and/-an fold once made the written nakonad match the command nakon.
  const dard = { rom: 'Dast-e shomaa dard nakone.', fa: 'دست شما درد نکنه.', faAccept: ['دست شما درد نکند'] };
  assert.ok(!isCorrect(evaluate('دست شما درد نکن', dard)));
  assert.equal(evaluate('دست شما درد نکن', dard).result, 'near');
  assert.ok(isCorrect(evaluate('دست شما درد نکند', dard)));
  // A written plural verb is only accepted where it is listed.
  assert.ok(!isCorrect(evaluate('هستند', { rom: 'hastan', fa: 'هستن' })));
  assert.ok(isCorrect(evaluate('هستند', { rom: 'hastan', fa: 'هستن', faAccept: ['هستند'] })));
});

test('listed alternatives are accepted as variants', () => {
  const t = { rom: 'chaayi', fa: 'چایی', faAccept: ['چای'] };
  assert.equal(evaluate('چای', t).result, 'variant');
});

test('a one-letter slip is a near-miss, a different word is wrong', () => {
  const t = { rom: 'khoobam', fa: 'خوبم' };
  assert.equal(evaluate('خوبن', t).result, 'near');
  assert.ok(!isCorrect(evaluate('خوبن', t)));
  assert.equal(evaluate('سلام', t).result, 'wrong');
});

test('script answer with no script on file says so instead of failing silently', () => {
  const r = evaluate('خوبم', { rom: 'khoobam' });
  assert.equal(r.result, 'wrong');
  assert.match(r.note, /Finglish/);
});

test('Finglish still works exactly as before', () => {
  assert.equal(evaluate('khoobam mersi', khoobam).result, 'exact');
});

// ---- data checks: the course's own script answers behave ------------------------------------
const typedItems = Object.values(C.items).filter((i) => i.fa && !i.recognition && i.rom.length > 3);
const targetOf = (i) => ({ rom: i.rom, accept: i.accept, fa: i.fa, faAccept: i.faAccept });

test('every typed word accepts its own script answer and all listed alternatives', () => {
  for (const i of typedItems) {
    assert.equal(evaluate(i.fa, targetOf(i)).result, 'exact', `${i.id}: ${i.fa}`);
    for (const a of i.faAccept || []) assert.ok(isCorrect(evaluate(a, targetOf(i))), `${i.id} alt: ${a}`);
  }
});

test('every sentence and role-play typed answer accepts its own script answer and alternatives', () => {
  for (const u of C.units)
    for (const l of u.lessons)
      for (const s of l.sentences || []) {
        const t = { rom: s.rom, accept: s.accept, fa: s.fa, faAccept: s.faAccept };
        assert.equal(evaluate(s.fa, t).result, 'exact', `${s.id}: ${s.fa}`);
        for (const a of s.faAccept || []) assert.ok(isCorrect(evaluate(a, t)), `${s.id} alt: ${a}`);
      }
  for (const d of C.dialogues)
    for (const n of d.nodes.filter((x) => x.t === 'type')) {
      const t = { rom: n.target, accept: n.accept, fa: n.fa, faAccept: n.faAccept };
      assert.ok(n.fa, `${d.id}/${n.id} has no script answer`);
      assert.equal(evaluate(n.fa, t).result, 'exact', `${d.id}/${n.id}`);
      for (const a of n.faAccept || []) assert.ok(isCorrect(evaluate(a, t)), `${d.id}/${n.id} alt: ${a}`);
    }
});

test('no word accepts the script answer of a different word', () => {
  const clashes = [];
  for (const a of typedItems)
    for (const b of typedItems) {
      if (a.id === b.id) continue;
      for (const answer of [b.fa, ...(b.faAccept || [])]) if (isCorrect(evaluate(answer, targetOf(a)))) clashes.push(`${a.id} accepts ${b.id}'s ${answer}`);
    }
  assert.deepEqual(clashes, []);
});
