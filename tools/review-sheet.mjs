// Make a printable review sheet for a native speaker.
//   node tools/review-sheet.mjs            all units
//   node tools/review-sheet.mjs u1         one unit
// Writes review/<unit>.html. Open it in a browser, print or save as PDF.
// Run tools/build-content.mjs first: the sheet reads app/content.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const C = JSON.parse(fs.readFileSync(path.join(root, 'app', 'content.json'), 'utf8'));
const want = process.argv[2];
const outDir = path.join(root, 'review');
fs.mkdirSync(outDir, { recursive: true });

const esc = (s = '') => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const md = (s = '') => esc(s).replace(/\*([^*]+)\*/g, '<i>$1</i>');
const fa = (s) => (s ? `<span class="fa" dir="rtl" lang="fa">${esc(s)}</span>` : '<span class="none">no audio</span>');
const blank = '<td class="ok"></td><td class="fix"></td>';
const head = '<tr><th>Romanization</th><th>English</th><th>Audio script</th><th>Notes</th><th class="ok">OK</th><th class="fix">Fix to</th></tr>';

function sheet(unit) {
  const taughtIds = [...new Set(unit.lessons.flatMap((l) => l.teach || []))];
  const items = taughtIds.map((id) => C.items[id]).filter(Boolean);
  const sentences = unit.lessons.flatMap((l) => l.sentences || []);
  const dialogues = C.dialogues.filter((d) => d.unitId === unit.id);
  const grammar = C.grammar.filter((g) => g.unitId === unit.id);

  const flagged = [
    ...items.filter((i) => i.review).map((i) => `Word: ${i.rom} (${i.en})`),
    ...dialogues.flatMap((d) => d.nodes.filter((n) => n.review).map((n) => `${d.title}: ${n.rom} (${n.en})`)),
  ];

  const wordRow = (i) => `<tr class="${i.review ? 'flag' : ''}"><td><b>${esc(i.rom)}</b></td><td>${esc(i.en)}</td><td>${fa(i.fa)}</td><td>${esc(i.register)}${i.spoken ? '. ' + md(i.spoken) : ''}${i.note ? '<br>' + md(i.note) : ''}</td>${blank}</tr>`;
  const sentRow = (s) => `<tr><td><b>${esc(s.rom)}</b></td><td>${esc(s.en)}</td><td>${fa(s.fa)}</td><td>${s.accept ? 'Also accepted: ' + esc(s.accept.join(', ')) : ''}</td>${blank}</tr>`;

  const nodeRows = (d) =>
    d.nodes
      .map((n) => {
        if (n.t === 'narr') return `<tr class="narr"><td colspan="4"><i>Scene: ${esc(n.text)}</i></td><td colspan="2"></td></tr>`;
        if (n.t === 'host') return `<tr class="${n.review ? 'flag' : ''}"><td><b>Host:</b> ${esc(n.rom)}</td><td>${esc(n.en)}</td><td>${fa(n.fa)}</td><td></td>${blank}</tr>`;
        if (n.t === 'choose')
          return n.options
            .map((o, i) => `<tr><td>${i === 0 ? `<i>${esc(n.prompt)}</i><br>` : ''}<b>You (${esc(o.grade)}):</b> ${esc(o.rom)}</td><td></td><td></td><td>${esc(o.say)}</td>${blank}</tr>`)
            .join('');
        if (n.t === 'type') return `<tr><td><i>${esc(n.prompt)}</i><br><b>You type:</b> ${esc(n.target)}</td><td>${esc(n.en)}</td><td></td><td>${n.accept ? 'Also accepted: ' + esc(n.accept.join(', ')) : ''}</td>${blank}</tr>`;
        return '';
      })
      .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Review sheet: ${esc(unit.title)}</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 24px; color: #111; max-width: 1100px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 28px 0 6px; border-bottom: 2px solid #111; }
  h3 { font-size: 15px; margin: 18px 0 4px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
  th, td { border: 1px solid #999; padding: 6px 8px; vertical-align: top; text-align: left; }
  th { background: #eee; } td.ok, th.ok { width: 40px; } td.fix, th.fix { width: 170px; }
  tr.flag td { background: #fff3cd; } tr.narr td { background: #f3f3f3; }
  .fa { font-size: 20px; } .none { color: #999; font-size: 12px; }
  .how { background: #eef6ff; border: 1px solid #9bc; padding: 10px 14px; border-radius: 6px; }
  @media print { body { margin: 8mm; } h2 { break-after: avoid; } tr { break-inside: avoid; } }
</style></head><body>
<h1>Review sheet: ${esc(unit.title)}</h1>
<div class="how">
  <p><b>What this is.</b> Lines from a Farsi course for a beginner who wants to talk with family from Mashhad. The course teaches <b>spoken</b> Farsi, not textbook Farsi. Romanization uses <b>aa</b> for the long a, <b>kh</b> and <b>gh</b> for the throat sounds, and <b>-s</b>, <b>-in</b>, <b>-e</b> endings as people say them.</p>
  <p><b>What to do.</b> For each row, tick OK or write the fix. Please check three things: is it what a family actually says, is the politeness level right (<i>to</i> vs <i>shomaa</i>), and does the audio script read the way it should be spoken. Yellow rows are the ones the author was least sure about. If a line would sound different in Mashhad, write that in Fix to.</p>
</div>
${flagged.length ? `<h2>Check these first (${flagged.length})</h2><ul>${flagged.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
<h2>Words (${items.length})</h2><table>${head}${items.map(wordRow).join('')}</table>
<h2>Sentences (${sentences.length})</h2><table>${head}${sentences.map(sentRow).join('')}</table>
<h2>Role-plays (${dialogues.length})</h2>
${dialogues.map((d) => `<h3>${esc(d.title)}</h3><p>${esc(d.scene)}</p><table>${head}${nodeRows(d)}</table>`).join('')}
${grammar.length ? `<h2>Grammar notes (${grammar.length})</h2>${grammar.map((g) => `<h3>${esc(g.title)}</h3><div>${md(g.body).replace(/\n\n/g, '<br><br>').replace(/\n- /g, '<br>- ')}</div><p>OK: ____ &nbsp; Fix: ______________________________</p>`).join('')}` : ''}
</body></html>`;
}

const todo = C.units.filter((u) => !want || u.id === want);
if (!todo.length) {
  console.error(`No unit "${want}". Units: ${C.units.map((u) => u.id).join(', ')}`);
  process.exit(1);
}
for (const u of todo) {
  const file = path.join(outDir, `${u.id}.html`);
  fs.writeFileSync(file, sheet(u));
  console.log('Wrote ' + path.relative(root, file));
}
