// Plays the whole course through the real exercise builder and role-play graphs, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const store0 = new Map();
globalThis.localStorage = { getItem: (k) => store0.get(k) ?? null, setItem: (k, v) => store0.set(k, v), removeItem: (k) => store0.delete(k) };

const { evaluate, isCorrect } = await import('../app/matcher.js');
const store = await import('../app/store.js');
const { buildLesson, buildCheckpoint, buildPractice, tokensOf } = await import('../app/exercises.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const C = JSON.parse(fs.readFileSync(path.join(here, '..', 'app', 'content.json'), 'utf8'));
store.init(C);

const lessons = C.units.flatMap((u) => u.lessons.map((l) => ({ u, l })));

test('every ordinary lesson builds, many times, with sound exercises', () => {
  for (const { l } of lessons.filter((x) => !x.l.checkpoint)) {
    for (let n = 0; n < 8; n++) {
      const steps = l.practice ? buildPractice(l, C, { tts: n % 2 === 0 }) : buildLesson(l, C, { tts: n % 2 === 0 });
      assert.ok(steps.length > 5, l.id);
      for (const s of steps) {
        const where = `${l.id}/${s.kind}`;
        if (s.kind === 'mc') {
          assert.equal(new Set(s.options).size, s.options.length, `${where}: duplicate option ${JSON.stringify(s.options)}`);
          assert.ok(s.answer >= 0, `${where}: answer missing`);
        }
        if (s.kind === 'match') {
          const its = s.itemIds.map((id) => C.items[id]);
          assert.equal(new Set(its.map((i) => i.en)).size, its.length, `${where}: two meanings alike`);
          assert.equal(new Set(its.map((i) => i.rom.toLowerCase())).size, its.length, `${where}: two words alike`);
        }
        if (s.kind === 'type') {
          assert.ok(isCorrect(evaluate(s.target.rom, s.target)), `${where}: own answer rejected: ${s.target.rom}`);
          if (s.target.fa) assert.ok(isCorrect(evaluate(s.target.fa, s.target)), `${where}: own script rejected: ${s.target.fa}`);
        }
        if (s.kind === 'tiles') {
          const bank = s.bank.map((b) => b.text);
          for (const t of s.answer) assert.ok(bank.includes(t), `${where}: tile "${t}" missing`);
          assert.ok(s.bank.length >= s.answer.length);
        }
        if (s.kind === 'sentmc') assert.equal(new Set(s.options).size, s.options.length, `${where}: duplicate option`);
        if (s.kind === 'contrast') assert.notEqual(s.options[0], s.options[1], `${where}`);
      }
    }
  }
});

test('every checkpoint builds with enough to ask', () => {
  for (const { l } of lessons.filter((x) => x.l.checkpoint)) {
    for (let n = 0; n < 5; n++) {
      const steps = buildCheckpoint(l, C);
      assert.ok(steps.length >= Math.min(l.checkpoint.size, 8), `${l.id}: only ${steps.length} steps`);
    }
  }
});

test('every lesson teaches words that exist, and every word is taught once', () => {
  const taught = new Map();
  for (const { l } of lessons) {
    for (const id of l.teach || []) {
      assert.ok(C.items[id], `${l.id}: unknown word ${id}`);
      if (!l.id.startsWith('u1l')) assert.ok(!taught.has(id), `${id} taught in ${taught.get(id)} and ${l.id}`); // Unit 1 is a pilot that overlaps
      taught.set(id, l.id);
    }
  }
});

test('every sentence can be built from tiles and accepts its own answers', () => {
  for (const { l } of lessons)
    for (const s of l.sentences || []) {
      assert.ok(tokensOf(s.rom).length >= 1, s.id);
      assert.ok(isCorrect(evaluate(s.rom, s)), `${s.id}: own romanization rejected`);
      if (s.fa) assert.ok(isCorrect(evaluate(s.fa, s)), `${s.id}: own script rejected`);
    }
});

test('every role-play can be finished, and a best path exists to the end', () => {
  for (const d of C.dialogues) {
    const byId = Object.fromEntries(d.nodes.map((n) => [n.id, n]));
    assert.ok(byId.start, `${d.id}: no start`);
    assert.ok(C.units.some((u) => u.lessons.some((l) => l.id === d.level)), `${d.id}: level ${d.level} is not a lesson`);
    // Walk the best path.
    let n = byId.start;
    let steps = 0;
    let bad = 0;
    while (n.t !== 'end') {
      assert.ok(steps++ < 60, `${d.id}: loop at ${n.id}`);
      if (n.t === 'choose') {
        assert.ok(n.options.some((o) => o.grade === 'best'), `${d.id}/${n.id}: no best option`);
        bad += n.options.filter((o) => o.grade === 'bad').length;
        assert.equal(new Set(n.options.map((o) => o.rom)).size, n.options.length, `${d.id}/${n.id}: duplicate options`);
      }
      if (n.t === 'type') {
        assert.ok(isCorrect(evaluate(n.target, { rom: n.target, accept: n.accept })), `${d.id}/${n.id}: own romanization rejected`);
        assert.ok(n.fa, `${d.id}/${n.id}: no script answer`);
        assert.ok(isCorrect(evaluate(n.fa, { rom: n.target, accept: n.accept, fa: n.fa, faAccept: n.faAccept })), `${d.id}/${n.id}: own script rejected`);
        bad += (n.traps || []).length;
      }
      const next = byId[n.next];
      assert.ok(next, `${d.id}/${n.id}: next "${n.next}" does not exist`);
      n = next;
    }
    assert.ok(bad >= 1, `${d.id}: nothing to get wrong`);
    const reached = new Set();
    const walk = (id) => {
      if (!id || reached.has(id)) return;
      reached.add(id);
      walk(byId[id]?.next);
    };
    walk('start');
    for (const x of d.nodes) assert.ok(reached.has(x.id), `${d.id}: node ${x.id} is never reached`);
  }
});
