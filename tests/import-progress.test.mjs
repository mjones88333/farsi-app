import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', 'tools', 'import-progress.mjs');

function makeVault() {
  const v = fs.mkdtempSync(path.join(os.tmpdir(), 'farsi-vault-'));
  fs.mkdirSync(path.join(v, 'Vocabulary'));
  // BOM and CRLF on purpose: Obsidian on Windows writes both.
  const note = (rom, status, uses, bom = false) =>
    (bom ? '﻿' : '') + `---\r\ntags:\r\n  - vocab\r\nromanization: ${rom}\r\nenglish: x\r\nstatus: ${status}\r\ncorrect_uses: ${uses}\r\n---\r\n# ${rom}\r\n\r\nBody text stays.\r\n`;
  fs.writeFileSync(path.join(v, 'Vocabulary', 'salaam.md'), note('salaam', 'new', 1, true));
  fs.writeFileSync(path.join(v, 'Vocabulary', 'mersi.md'), note('mersi', 'known', 15));
  fs.writeFileSync(path.join(v, 'Vocabulary', 'na.md'), note('na', 'learning', 2));
  fs.writeFileSync(
    path.join(v, 'Mistake Log.md'),
    '# Mistake Log\r\n\r\n## Patterns\r\n\r\n| Pattern | Example |\r\n|---|---|\r\n\r\n## Log\r\n\r\n| Date | I said | Correct | Why | Lesson |\r\n|---|---|---|---|---|\r\n| 2026-11-10 | dars | dard | pain vs lesson | [[Lesson 3]] |\r\n',
  );
  return v;
}

function makeExport(dir) {
  const t = new Date(2026, 11, 4, 12).getTime();
  const exp = {
    app: 'farsi-app',
    schema: 1,
    exportedAt: '2026-12-04T12:00:00Z',
    state: {
      v: 1,
      xp: 100,
      items: {
        salaam: { box: 4, streak: 4, correct: 6, wrong: 0, seen: 6 }, // known, up from new
        mersi: { box: 0, streak: 0, correct: 15, wrong: 3, seen: 18 }, // app says new, vault says known: report only
        na: { box: 2, streak: 1, correct: 2, wrong: 0, seen: 2 }, // no change
      },
      mistakes: [
        { t, kind: 'type', typed: 'dast-e shomaa dars nakone', expected: 'Dast-e shomaa dard nakone.', note: 'Dard is pain | dars is lesson' },
        { t, kind: 'mc', typed: 'tea', expected: 'yes', note: 'recognition only, not imported' },
        { t, kind: 'roleplay', typed: 'Baleh, mersi.', expected: 'Na, mersi.', note: 'too eager' },
      ],
    },
  };
  const p = path.join(dir, 'export.json');
  fs.writeFileSync(p, JSON.stringify(exp));
  return p;
}

const run = (...a) => execFileSync('node', [script, ...a], { encoding: 'utf8' });

test('dry run changes nothing', () => {
  const v = makeVault();
  const before = fs.readFileSync(path.join(v, 'Vocabulary', 'salaam.md'), 'utf8');
  const out = run(makeExport(v), '--vault', v);
  assert.match(out, /Dry run/);
  assert.match(out, /status new -> known/);
  assert.equal(fs.readFileSync(path.join(v, 'Vocabulary', 'salaam.md'), 'utf8'), before);
});

test('write raises status and count, keeps BOM, CRLF and body', () => {
  const v = makeVault();
  run(makeExport(v), '--vault', v, '--write');
  const s = fs.readFileSync(path.join(v, 'Vocabulary', 'salaam.md'), 'utf8');
  assert.ok(s.startsWith('﻿---'), 'BOM kept');
  assert.match(s, /status: known\r\n/);
  assert.match(s, /correct_uses: 6\r\n/);
  assert.match(s, /Body text stays\./);
  assert.ok(!/[^\r]\n/.test(s.replace(/\r\n/g, '')), 'no bare LF introduced');
});

test('never lowers a status; reports it instead', () => {
  const v = makeVault();
  const out = run(makeExport(v), '--vault', v, '--write');
  assert.match(fs.readFileSync(path.join(v, 'Vocabulary', 'mersi.md'), 'utf8'), /status: known/);
  assert.match(out, /mersi\.md: vault says known, app says learning/);
});

test('adds typed and role-play mistakes once, skips recognition picks, is idempotent', () => {
  const v = makeVault();
  const exp = makeExport(v);
  run(exp, '--vault', v, '--write');
  const log1 = fs.readFileSync(path.join(v, 'Mistake Log.md'), 'utf8');
  assert.match(log1, /\| 2026-12-04 \| dast-e shomaa dars nakone \| Dast-e shomaa dard nakone\. \| Dard is pain \/ dars is lesson \| App \|/);
  assert.match(log1, /\| Baleh, mersi\. \| Na, mersi\. \|/);
  assert.ok(!log1.includes('recognition only'), 'mc picks not imported');
  assert.ok(log1.indexOf('dast-e shomaa dars') > log1.indexOf('[[Lesson 3]]'), 'appended after the existing rows');
  run(exp, '--vault', v, '--write');
  assert.equal(fs.readFileSync(path.join(v, 'Mistake Log.md'), 'utf8'), log1, 'second run adds nothing');
});

test('rejects a file that is not an export', () => {
  const v = makeVault();
  const bad = path.join(v, 'bad.json');
  fs.writeFileSync(bad, '{"hello":1}');
  assert.throws(() => run(bad, '--vault', v), /not a Farsi app progress export/i);
});
