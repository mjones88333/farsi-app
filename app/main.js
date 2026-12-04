import * as store from './store.js';
import { evaluate, isCorrect, sameTokens } from './matcher.js';
import { buildLesson, buildReview, buildCheckpoint, buildPractice, shuffle } from './exercises.js';
import { speak, ttsAvailable, ttsDetected, forced, setForced, voiceName, diagnostics } from './tts.js';

const APP_BUILD = '2026-12-04-units-51-52';

let C; // content
const $app = document.getElementById('app');
const GOAL_XP = 50;

// ---------- tiny DOM helpers ----------
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    e.append(k.nodeType ? k : document.createTextNode(k));
  }
  return e;
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mount = (el) => {
  $app.replaceChildren(el);
  window.scrollTo(0, 0);
};
const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}
const SPK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const speaker = (fa, cls = 'say', label = 'Listen') => {
  if (!fa || !ttsAvailable()) return document.createDocumentFragment();
  const b = h('button', { class: cls, type: 'button', onclick: () => speak(fa) });
  b.innerHTML = SPK;
  b.append(label);
  return b;
};
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- chrome ----------
const TABS = [
  ['learn', 'Learn', '◆', ''],
  ['practice', 'Practice', '↻', 'practice'],
  ['roleplay', 'Role-play', '✎', 'roleplay'],
  ['notes', 'Notes', '☰', 'notes'],
];
function shell(active, view, title = 'Farsi') {
  const streak = store.streakNow();
  return h(
    'div',
    { class: 'shell' },
    h('header', { class: 'top' }, h('h1', {}, title), h('div', { class: 'stats' }, h('span', { class: 'pill' + (streak ? ' hot' : '') }, streak ? `${streak}-day streak` : 'No streak yet'), h('span', { class: 'pill' }, `${store.state().xp} XP`))),
    h('main', { class: 'view' }, view),
    h('nav', { class: 'nav' }, h('div', { class: 'nav-in' }, TABS.map(([k, label, glyph, path]) => h('a', { href: '#/' + path, class: k === active ? 'on' : '' }, h('b', {}, glyph), label)))),
  );
}

// ---------- Learn ----------
function homeView() {
  const view = h('div', {});
  const xpT = store.xpToday();
  view.append(h('div', { class: 'card' }, h('b', {}, 'Today'), h('div', { class: 'small muted' }, xpT >= GOAL_XP ? `Goal reached: ${xpT} XP` : `${xpT} of ${GOAL_XP} XP. One short lesson gets you there.`), h('div', { class: 'goal' }, h('i', { style: `width:${Math.min(100, (xpT / GOAL_XP) * 100)}%` }))));
  const due = store.dueCount();
  if (due) view.append(h('div', { class: 'banner' }, h('div', {}, h('b', {}, `${due} word${due > 1 ? 's' : ''} due for review`), h('span', { class: 'small muted' }, 'Five minutes keeps them from fading.')), h('a', { class: 'btn', href: '#/review' }, 'Review')));
  const isDone = (l) => (l.checkpoint ? !!store.state().checkpoints[l.id]?.passed : !!store.state().lessons[l.id]);
  const firstOpen = C.units.find((u) => u.lessons.some((l) => !isDone(l)));
  for (const u of C.units) {
    const doneN = u.lessons.filter(isDone).length;
    const sec = h('details', { class: 'unit' + (doneN === u.lessons.length ? ' complete' : ''), open: u === firstOpen || undefined }, h('summary', {}, h('h3', {}, `${u.id.replace(/^u/, '')}. ${u.title}`), h('span', { class: 'small muted' }, `${doneN} of ${u.lessons.length} done`)), h('div', { class: 'muted small' }, u.blurb));
    u.lessons.forEach((l, i) => {
      const cp = l.checkpoint ? store.state().checkpoints[l.id] : null;
      const p = l.checkpoint ? cp : store.state().lessons[l.id];
      const passed = l.checkpoint ? !!cp?.passed : !!p;
      const sub = l.checkpoint
        ? `Checkpoint: ${l.checkpoint.size} questions, pass at ${Math.round((l.checkpoint.pass || 0.8) * 100)}%` + (cp ? `. ${cp.passed ? 'Passed' : 'Not passed yet'}, best ${Math.round(cp.best * 100)}%` : '')
        : l.practice
          ? 'Practice round, no new words' + (p ? `, done ${p.done}x, best ${Math.round(p.best * 100)}%` : '')
          : `${l.teach.length} words` + (p ? `, done ${p.done}x, best ${Math.round(p.best * 100)}%` : '');
      sec.append(
        h(
          'button',
          { class: 'lesson' + (passed ? ' done' : ''), onclick: () => go('#/lesson/' + l.id) },
          h('span', { class: 'dot' }, passed ? '✓' : l.checkpoint ? '★' : String(i + 1)),
          h('span', {}, h('b', {}, l.title), h('span', { class: 'small muted' }, sub)),
        ),
      );
    });
    view.append(sec);
  }
  return view;
}

// ---------- Practice ----------
function practiceView() {
  const st = store.state().items;
  const ids = Object.keys(st).filter((id) => C.items[id]);
  const counts = { new: 0, learning: 0, known: 0 };
  ids.forEach((id) => counts[store.status(id)]++);
  const due = store.dueCount();
  const weak = ids.filter((id) => st[id].wrong > 0).sort((a, b) => st[b].wrong - st[a].wrong).slice(0, 5);
  const view = h(
    'div',
    {},
    h('div', { class: 'card' }, h('b', {}, due ? `${due} word${due > 1 ? 's' : ''} due` : 'Nothing due right now'), h('p', { class: 'muted small' }, 'Review mixes multiple choice, listening and typing. Words you know well get typed.'), h('a', { class: 'btn block', href: due ? '#/review' : undefined, style: due ? '' : 'opacity:.4;pointer-events:none' }, 'Start review')),
    h('h2', {}, 'Where your words stand'),
    h('div', { class: 'card' }, h('span', { class: 'chip known' }, `${counts.known} known`), ' ', h('span', { class: 'chip' }, `${counts.learning} learning`), ' ', h('span', { class: 'chip new' }, `${counts.new} new`), h('p', { class: 'small muted' }, 'Known means three right in a row on a longer gap. Miss one and it drops back.')),
  );
  if (weak.length) {
    view.append(h('h2', {}, 'Weak spots'));
    weak.forEach((id) => view.append(h('div', { class: 'card' }, h('b', {}, C.items[id].rom), ` ${C.items[id].en}`, h('div', { class: 'small muted' }, `${st[id].wrong} wrong, ${st[id].correct} right`))));
  }
  return view;
}

// ---------- Session runner (lessons + review) ----------
const RENDER = {};

function runSession({ steps, kind, id, exit, done, checkpoint }) {
  let queue = steps.slice();
  let i = 0, first = 0, rightFirst = 0, xp = 0, answered = false;
  const fill = h('i');
  const flagBtn = h('button', { class: 'flag', type: 'button', 'aria-label': 'Flag this exercise for review', onclick: flagIt }, '⚑');
  const body = h('div', { class: 'sbody' });
  const foot = h('div', { class: 'sfoot' });
  const root = h('div', { class: 'session' }, h('div', { class: 'stop' }, h('button', { class: 'x', type: 'button', 'aria-label': 'Quit', onclick: quit }, '✕'), h('div', { class: 'bar' }, fill), flagBtn), body, foot);
  mount(root);
  show();

  function quit() {
    if (i > 0 && i < queue.length && !confirm('Quit? You will lose progress on this session.')) return;
    exit();
  }
  function flagIt() {
    const s = queue[i];
    if (!s) return;
    const it = s.itemId && C.items[s.itemId];
    const label = `${s.kind}: ${it ? it.rom : s.rom || s.prompt || s.target?.rom || s.title || ''}`;
    store.addFlag(s.itemId || s.sentenceId || s.kind, label);
    flagBtn.classList.add('on');
    toast('Flagged for review');
  }
  function show() {
    if (i >= queue.length) return finish();
    const step = queue[i];
    flagBtn.classList.remove('on');
    fill.style.width = Math.round((i / queue.length) * 100) + '%';
    body.replaceChildren();
    foot.replaceChildren();
    foot.className = 'sfoot';
    answered = false;
    RENDER[step.kind](step, makeApi(step));
    body.scrollTop = 0;
  }
  function advance() {
    i++;
    show();
  }
  function makeApi(step) {
    return {
      body,
      foot,
      speakNow: (fa) => setTimeout(() => speak(fa), 250),
      simple(label = 'Continue') {
        const b = h('button', { class: 'btn block', id: 'primary', type: 'button', onclick: advance }, label);
        foot.replaceChildren(b);
        b.focus();
      },
      mark(itemId, ok) {
        if (!step.retry) store.markItem(itemId, ok);
      },
      mistake(m) {
        if (!step.retry) store.addMistake({ ref: step.itemId || step.sentenceId || step.kind, kind: step.kind, ...m });
      },
      answer({ correct, detail, noRetry }) {
        if (answered) return;
        answered = true;
        if (!step.retry) {
          first++;
          if (correct) {
            rightFirst++;
            xp += 10;
            store.addXP(10);
          }
        }
        if (!correct && !step.retry && !noRetry) queue.push({ ...step, retry: true });
        foot.className = 'sfoot ' + (correct ? 'good' : 'bad');
        const b = h('button', { class: 'btn block ' + (correct ? 'good' : 'bad'), id: 'primary', type: 'button', onclick: advance }, 'Continue');
        foot.replaceChildren(h('div', { class: 'fb' }, h('b', {}, correct ? pickOne(['Correct', 'Right', 'Nice', 'Yes']) : 'Not quite'), detail ? h('p', {}, detail) : null), b);
        b.focus();
      },
    };
  }
  function finish() {
    const acc = first ? rightFirst / first : 1;
    store.addXP(10);
    xp += 10;
    const need = checkpoint ? checkpoint.pass || 0.8 : 0;
    const passed = acc >= need;
    if (checkpoint) store.completeCheckpoint(id, acc, passed);
    else if (kind === 'lesson') store.completeLesson(id, acc);
    fill.style.width = '100%';
    flagBtn.remove();
    const title = checkpoint ? (passed ? 'Checkpoint passed' : 'Not passed yet') : kind === 'lesson' ? 'Lesson complete' : 'Review done';
    body.replaceChildren(
      h(
        'div',
        { class: 'endcard' },
        h('div', { class: 'q' }, title),
        h('div', { class: 'score' }, `${Math.round(acc * 100)}%`),
        h('p', {}, `${rightFirst} of ${first} right on the first try.`),
        checkpoint && !passed ? h('p', {}, `You need ${Math.round(need * 100)}%. Redo the lessons you missed, then try again.`) : null,
        h('p', { class: 'muted' }, `+${xp} XP`),
        !checkpoint && acc < 0.7 ? h('p', { class: 'muted small' }, 'The ones you missed will come back in review.') : null,
      ),
    );
    foot.className = 'sfoot';
    const b = h('button', { class: 'btn block', id: 'primary', type: 'button', onclick: done }, 'Done');
    foot.replaceChildren(b);
    b.focus();
  }
}

RENDER.note = (s, api) => {
  api.body.append(h('p', { class: 'q' }, 'Before you start'), h('div', { class: 'big sm' }, s.title), h('div', { class: 'note-card' }, s.body));
  api.simple('Start');
};

RENDER.card = (s, api) => {
  const it = C.items[s.itemId];
  api.body.append(
    h('p', { class: 'q' }, 'New word'),
    h('div', { class: 'big' }, it.rom),
    h('div', { class: 'big sm' }, it.en),
    h('div', { class: 'kv' }, h('span', { class: 'chip reg' }, it.register), ' ', it.recognition ? h('span', { class: 'chip new' }, 'You will hear this one') : null),
    speaker(it.fa),
    it.spoken ? h('p', { class: 'kv' }, h('b', {}, 'Spoken: '), it.spoken) : '',
    it.note ? h('div', { class: 'note-card' }, it.note) : '',
  );
  if (it.fa) api.speakNow(it.fa);
  api.simple();
};

RENDER.mc = (s, api) => {
  const it = C.items[s.itemId];
  const q = (txt) => h('p', { class: 'q' }, s.warm ? 'Warm-up. ' + txt : s.review ? 'Review. ' + txt : txt);
  if (s.dir === 'rom2en') api.body.append(q('What does this mean?'), h('div', { class: 'big' }, it.rom), speaker(it.fa));
  else if (s.dir === 'en2rom') api.body.append(q('How do you say…'), h('div', { class: 'big sm' }, it.en));
  else {
    api.body.append(q('What do you hear?'), speaker(it.fa, 'say huge', 'Play'));
    api.speakNow(it.fa);
  }
  const btns = s.options.map((o, idx) => h('button', { class: 'opt', type: 'button', onclick: () => choose(idx) }, o));
  api.body.append(h('div', { class: 'opts' }, btns));
  function choose(idx) {
    const ok = idx === s.answer;
    btns.forEach((b, j) => {
      b.disabled = true;
      b.classList.add(j === s.answer ? 'right' : j === idx ? 'wrong' : 'dim');
    });
    api.mark(s.itemId, ok);
    if (!ok) api.mistake({ typed: s.options[idx], expected: s.options[s.answer], note: `${it.rom} = ${it.en}` });
    api.answer({ correct: ok, detail: `${it.rom} means ${it.en}.` });
  }
};

RENDER.match = (s, api) => {
  const its = s.itemIds.map((id) => C.items[id]);
  const misses = new Set();
  let sel = null, matched = 0;
  const left = shuffle(its.slice()).map((it) => h('button', { class: 'opt', type: 'button', 'data-id': it.id, onclick: (e) => pickLeft(it, e.currentTarget) }, it.rom));
  const right = shuffle(its.slice()).map((it) => h('button', { class: 'opt', type: 'button', 'data-id': it.id, onclick: (e) => pickRight(it, e.currentTarget) }, it.en));
  api.body.append(h('p', { class: 'q' }, 'Match each word to its meaning'), h('div', { class: 'cols' }, h('div', { class: 'opts', style: 'margin:0' }, left), h('div', { class: 'opts', style: 'margin:0' }, right)));
  function pickLeft(it, btn) {
    if (btn.disabled) return;
    left.forEach((b) => b.classList.remove('sel'));
    sel = { it, btn };
    btn.classList.add('sel');
    speak(it.fa);
  }
  function pickRight(it, btn) {
    if (!sel || btn.disabled) return;
    if (sel.it.id === it.id) {
      [sel.btn, btn].forEach((b) => {
        b.disabled = true;
        b.classList.remove('sel');
        b.classList.add('right');
      });
      sel = null;
      if (++matched === its.length) {
        its.forEach((x) => api.mark(x.id, !misses.has(x.id)));
        api.answer({ correct: misses.size === 0, noRetry: true, detail: misses.size ? 'The ones you mixed up will come back in review.' : '' });
      }
    } else {
      misses.add(sel.it.id);
      misses.add(it.id);
      btn.classList.add('wrong');
      setTimeout(() => btn.classList.remove('wrong'), 450);
    }
  }
};

function typeUI(s, api, { onResult }) {
  const input = h('input', { class: 'field', type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', dir: 'auto', placeholder: 'Type in Finglish or Farsi script', 'aria-label': 'Your answer' });
  const check = h('button', { class: 'btn block', id: 'primary', type: 'button', disabled: true, onclick: submit }, 'Check');
  const idk = h('button', { class: 'link', type: 'button', onclick: giveUp }, "I don't know");
  input.addEventListener('input', () => (check.disabled = !input.value.trim()));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      e.preventDefault();
      submit();
    }
  });
  api.foot.replaceChildren(check, h('div', { style: 'text-align:center' }, idk));
  setTimeout(() => input.focus(), 50);
  function submit() {
    input.disabled = true;
    onResult(input.value.trim(), evaluate(input.value, s.target));
  }
  function giveUp() {
    input.disabled = true;
    onResult('', { result: 'wrong', gaveUp: true });
  }
  return input;
}

RENDER.type = (s, api) => {
  api.body.append(h('p', { class: 'q' }, s.review ? 'Review. How do you say…' : 'How do you say…'), h('div', { class: 'big sm' }, s.prompt));
  const input = typeUI(s, api, {
    onResult(val, r) {
      const ok = isCorrect(r);
      if (s.itemId) api.mark(s.itemId, ok);
      if (!ok && !r.gaveUp) api.mistake({ typed: val, expected: s.target.rom, note: r.note });
      if (ok && s.fa) speak(s.fa);
      const ans = s.target.rom;
      api.answer({ correct: ok, detail: ok ? (r.note ? r.note : '') : `${r.note ? r.note + ' ' : ''}Answer: ${ans}` });
    },
  });
  api.body.append(input);
};

RENDER.tiles = (s, api) => {
  api.body.append(h('p', { class: 'q' }, 'Build it in Farsi'), h('div', { class: 'big sm' }, s.prompt));
  const chosen = [];
  const area = h('div', { class: 'answer' });
  const bank = h('div', { class: 'bank' });
  const check = h('button', { class: 'btn block', id: 'primary', type: 'button', disabled: true, onclick: submit }, 'Check');
  const tiles = s.bank.map((t) => h('button', { class: 'tile', type: 'button', onclick: () => toggle(t) }, t.text));
  api.body.append(area, bank);
  tiles.forEach((t) => bank.append(t));
  api.foot.replaceChildren(check);
  function toggle(t) {
    const idx = chosen.findIndex((c) => c.id === t.id);
    if (idx >= 0) chosen.splice(idx, 1);
    else chosen.push(t);
    redraw();
  }
  function redraw() {
    area.replaceChildren(...chosen.map((c) => h('button', { class: 'tile', type: 'button', onclick: () => toggle(c) }, c.text)));
    s.bank.forEach((t, i) => tiles[i].classList.toggle('used', chosen.some((c) => c.id === t.id)));
    check.disabled = !chosen.length;
  }
  function submit() {
    const got = chosen.map((c) => c.text);
    const ok = s.accepted.some((a) => sameTokens(got, a));
    if (!ok) api.mistake({ typed: got.join(' '), expected: s.answer.join(' ') });
    if (ok && s.fa) speak(s.fa);
    api.answer({ correct: ok, detail: ok ? '' : `Answer: ${s.answer.join(' ')}` });
  }
};

RENDER.sentmc = (s, api) => {
  api.body.append(h('p', { class: 'q' }, 'What does this mean?'), h('div', { class: 'big sm' }, s.rom), speaker(s.fa));
  if (s.fa) api.speakNow(s.fa);
  const btns = s.options.map((o, idx) => h('button', { class: 'opt', type: 'button', onclick: () => choose(idx) }, o));
  api.body.append(h('div', { class: 'opts' }, btns));
  function choose(idx) {
    const ok = idx === s.answer;
    btns.forEach((b, j) => {
      b.disabled = true;
      b.classList.add(j === s.answer ? 'right' : j === idx ? 'wrong' : 'dim');
    });
    if (!ok) api.mistake({ typed: s.options[idx], expected: s.options[s.answer], note: s.rom });
    api.answer({ correct: ok, detail: `${s.rom} means ${s.options[s.answer]}` });
  }
};

RENDER.contrast = (s, api) => {
  api.body.append(h('p', { class: 'q' }, 'Which one is right?'), h('div', { class: 'big sm' }, s.prompt));
  const btns = s.options.map((o, idx) => h('button', { class: 'opt', type: 'button', onclick: () => choose(idx) }, o));
  api.body.append(h('div', { class: 'opts' }, btns));
  function choose(idx) {
    const ok = idx === s.answer;
    btns.forEach((b, j) => {
      b.disabled = true;
      b.classList.add(j === s.answer ? 'right' : j === idx ? 'wrong' : 'dim');
    });
    if (!ok) api.mistake({ typed: s.options[idx], expected: s.options[s.answer], note: s.why });
    api.answer({ correct: ok, detail: s.why });
  }
};

// ---------- Lesson & review screens ----------
function lessonScreen(lid) {
  const lesson = C.units.flatMap((u) => u.lessons).find((l) => l.id === lid);
  if (!lesson) return go('#/');
  // Listen-and-pick exercises need a voice we can confirm, so they ignore the forced mode.
  const steps = lesson.checkpoint ? buildCheckpoint(lesson, C) : lesson.practice ? buildPractice(lesson, C, { tts: ttsDetected() }) : buildLesson(lesson, C, { tts: ttsDetected() });
  runSession({ steps, kind: 'lesson', id: lid, checkpoint: lesson.checkpoint, exit: () => go('#/'), done: () => go('#/') });
}
function reviewScreen() {
  const steps = buildReview(C, { tts: ttsDetected() });
  if (!steps.length) return go('#/practice');
  runSession({ steps, kind: 'review', exit: () => go('#/practice'), done: () => go('#/practice') });
}

// ---------- Role-play ----------
function roleplayListView() {
  const view = h('div', {}, h('p', { class: 'muted small' }, 'Scenes at the in-laws. Play the guest. A wrong move teaches you something, then you try again.'));
  for (const d of C.dialogues) {
    const p = store.state().roleplays[d.id];
    view.append(h('button', { class: 'lesson' + (p ? ' done' : ''), onclick: () => go('#/rp/' + d.id) }, h('span', { class: 'dot' }, p ? '✓' : '✎'), h('span', {}, h('b', {}, d.title), h('span', { class: 'small muted' }, p ? `Played ${p.done}x, best ${Math.round(p.best * 100)}%` : d.scene))));
  }
  return view;
}

function roleplayScreen(rid) {
  const d = C.dialogues.find((x) => x.id === rid);
  if (!d) return go('#/roleplay');
  const nodes = Object.fromEntries(d.nodes.map((n) => [n.id, n]));
  const chat = h('div', { class: 'chat' });
  const body = h('div', { class: 'sbody' }, h('div', { class: 'prompt' }, d.scene), h('div', { style: 'height:14px' }), chat);
  const foot = h('div', { class: 'sfoot' });
  const flagBtn = h('button', { class: 'flag', type: 'button', 'aria-label': 'Flag this line for review', onclick: () => { store.addFlag('rp:' + d.id + ':' + cur, `roleplay ${d.title}: ${nodes[cur]?.rom || nodes[cur]?.prompt || cur}`); flagBtn.classList.add('on'); toast('Flagged for review'); } }, '⚑');
  mount(h('div', { class: 'session' }, h('div', { class: 'stop' }, h('button', { class: 'x', type: 'button', 'aria-label': 'Leave', onclick: () => go('#/roleplay') }, '✕'), h('div', { style: 'flex:1;font-weight:700' }, d.title), flagBtn), body, foot));

  let cur = 'start', total = 0, good = 0, lastFa = null;
  const tried = new Set();
  const misses = [];
  const bestRom = (n) => n.options.find((o) => o.grade === 'best').rom;
  const scroll = () => requestAnimationFrame(() => (body.scrollTop = body.scrollHeight));
  const meBubble = (txt) => chat.append(h('div', { class: 'bubble me' }, h('div', { class: 'rom' }, txt)));
  const noteLine = (txt, cls) => chat.append(h('div', { class: 'note-line ' + cls }, txt));

  function hostBubble(n) {
    const en = h('div', { class: 'en', hidden: true }, n.en);
    const tools = h('div', { class: 'tools' }, h('button', { class: 'mini', type: 'button', onclick: () => (en.hidden = !en.hidden) }, 'English'), n.fa && ttsAvailable() ? h('button', { class: 'mini', type: 'button', onclick: () => speak(n.fa) }, 'Listen') : null);
    return h('div', { class: 'bubble host' }, h('div', { class: 'rom' }, n.rom), en, tools);
  }

  function step() {
    foot.replaceChildren();
    foot.className = 'sfoot';
    for (;;) {
      const n = nodes[cur];
      if (n.t === 'narr') chat.append(h('div', { class: 'narr' }, n.text));
      else if (n.t === 'host') {
        chat.append(hostBubble(n));
        lastFa = n.fa;
      } else if (n.t === 'choose') {
        scroll();
        if (lastFa) speak(lastFa);
        return askChoose(n);
      } else if (n.t === 'type') {
        scroll();
        if (lastFa) speak(lastFa);
        return askType(n);
      } else return finish(n);
      cur = n.next;
    }
  }

  function askChoose(n) {
    const fb = h('div', { class: 'note-line bad', hidden: true });
    const btns = shuffle(n.options.slice()).map((o) => {
      const b = h('button', { class: 'opt', type: 'button', onclick: () => pick(o, b) }, o.rom);
      return b;
    });
    foot.replaceChildren(h('div', { class: 'prompt', style: 'margin-bottom:8px' }, n.prompt), fb, h('div', { class: 'opts', style: 'margin-top:8px' }, btns));
    function pick(o, b) {
      const first = !tried.has(n.id);
      if (o.grade === 'bad') {
        if (first) {
          total++;
          misses.push({ said: o.rom, best: bestRom(n) });
          store.addMistake({ ref: `rp:${d.id}:${n.id}`, kind: 'roleplay', typed: o.rom, expected: bestRom(n), note: o.say });
          tried.add(n.id);
        }
        b.disabled = true;
        b.classList.add('wrong');
        fb.hidden = false;
        fb.textContent = o.say;
        return;
      }
      if (first) {
        total++;
        good++;
        tried.add(n.id);
      }
      meBubble(o.rom);
      noteLine(o.say, o.grade === 'ok' ? 'good' : 'good');
      cur = n.next;
      step();
    }
  }

  function askType(n) {
    const fb = h('div', { class: 'note-line bad', hidden: true });
    const input = h('input', { class: 'field', style: 'margin-top:8px', type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', dir: 'auto', placeholder: 'Type in Finglish or Farsi script', 'aria-label': 'Your reply' });
    const check = h('button', { class: 'btn block', type: 'button', style: 'margin-top:10px', disabled: true, onclick: submit }, 'Say it');
    // A node with no hint (the checkpoint scenes) offers no Hint button, only Show answer.
    const hint = n.hint ? h('button', { class: 'link', type: 'button', onclick: () => show(`Hint: ${n.hint}`) }, 'Hint') : '';
    const reveal = h('button', { class: 'link', type: 'button', onclick: () => show(`Answer: ${n.target}`) }, 'Show answer');
    input.addEventListener('input', () => (check.disabled = !input.value.trim()));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value.trim()) {
        e.preventDefault();
        submit();
      }
    });
    foot.replaceChildren(h('div', { class: 'prompt' }, n.prompt), fb, input, check, h('div', { style: 'text-align:center' }, hint, reveal));
    setTimeout(() => input.focus(), 50);
    function show(t) {
      fb.hidden = false;
      fb.textContent = t;
    }
    function submit() {
      const val = input.value.trim();
      const r = evaluate(val, { rom: n.target, accept: n.accept, traps: n.traps, fa: n.fa, faAccept: n.faAccept });
      const first = !tried.has(n.id);
      if (isCorrect(r)) {
        if (first) {
          total++;
          good++;
          tried.add(n.id);
        }
        meBubble(val);
        if (r.note) noteLine(r.note, 'good');
        cur = n.next;
        return step();
      }
      if (first) {
        total++;
        tried.add(n.id);
        misses.push({ said: val, best: n.target });
        store.addMistake({ ref: `rp:${d.id}:${n.id}`, kind: 'roleplay', typed: val, expected: n.target, note: r.note });
      }
      show(r.note || 'Not quite. Try again, or tap Hint.');
      input.select();
    }
  }

  function finish(n) {
    chat.append(h('div', { class: 'narr' }, n.text));
    const ratio = total ? good / total : 1;
    store.addXP(good * 10 + 10);
    store.completeRoleplay(d.id, ratio);
    const card = h('div', { class: 'endcard' }, h('div', { class: 'q' }, 'Scene complete'), h('div', { class: 'score' }, `${Math.round(ratio * 100)}%`), h('p', {}, `${good} of ${total} right on the first try. +${good * 10 + 10} XP`));
    chat.append(card);
    if (misses.length) {
      chat.append(h('h2', {}, 'Worth another look'), h('div', { class: 'card' }, misses.map((m) => h('p', { class: 'small', style: 'margin:8px 0' }, h('span', { class: 'muted' }, 'You said: '), m.said, h('br'), h('span', { class: 'muted' }, 'Better: '), h('b', {}, m.best)))));
    }
    foot.replaceChildren(h('button', { class: 'btn block', id: 'primary', type: 'button', onclick: () => go('#/roleplay') }, 'Done'), h('div', { style: 'text-align:center' }, h('button', { class: 'link', type: 'button', onclick: () => roleplayScreen(rid) }, 'Play again')));
    scroll();
  }

  step();
}

// ---------- Notes ----------
function md(src) {
  const out = [];
  let list = null;
  const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
  for (const line of src.split('\n')) {
    const li = line.match(/^\s*[-*]\s+(.*)$/);
    if (li) {
      if (!list) out.push((list = []));
      list.push(`<li>${inline(li[1])}</li>`);
      continue;
    }
    list = null;
    const hd = line.match(/^#{2,3}\s+(.*)$/);
    if (hd) out.push(`<h3>${inline(hd[1])}</h3>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.join('')}</ul>` : x)).join('');
}

function notesView(tab = 'words') {
  const tabs = [['words', 'Words'], ['mistakes', 'Mistakes'], C.grammar.length ? ['grammar', 'Grammar'] : null, C.culture.length ? ['culture', 'Culture'] : null, ['settings', 'Settings']].filter(Boolean);
  const view = h('div', {}, h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('a', { href: '#/notes/' + k, class: k === tab ? 'on' : '' }, l))));
  const st = store.state();
  if (tab === 'words') {
    const order = { new: 0, learning: 1, known: 2 };
    const ids = Object.values(C.items).filter((it) => st.items[it.id]).sort((a, b) => order[store.status(a.id)] - order[store.status(b.id)] || a.rom.localeCompare(b.rom));
    ids.forEach((it) => {
      const s = store.status(it.id);
      const detail = h('div', { class: 'd', hidden: true }, it.spoken ? h('p', { style: 'margin:0 0 6px' }, h('b', {}, 'Spoken: '), it.spoken) : null, it.note ? h('p', { style: 'margin:0 0 6px' }, it.note) : null, h('p', { class: 'small muted', style: 'margin:0' }, `${st.items[it.id].correct} right, ${st.items[it.id].wrong} wrong`), speaker(it.fa));
      view.append(h('button', { class: 'word', type: 'button', onclick: () => (detail.hidden = !detail.hidden) }, h('div', { class: 'r' }, h('span', {}, h('b', {}, it.rom), h('div', { class: 'small muted' }, it.en)), h('span', { class: 'chip ' + s }, s)), detail));
    });
  } else if (tab === 'mistakes') {
    const mine = st.mistakes.slice(-40).reverse();
    view.append(h('h2', {}, 'From the app'));
    if (!mine.length) view.append(h('p', { class: 'muted' }, 'None yet. Mistakes you make in lessons show up here.'));
    mine.forEach((m) => view.append(h('div', { class: 'card small' }, h('span', { class: 'muted' }, 'You: '), m.typed || '(gave up)', h('br'), h('span', { class: 'muted' }, 'Right: '), h('b', {}, m.expected || ''), m.note ? h('div', { class: 'muted' }, m.note) : null)));
    if (C.vaultMistakes.length) {
      view.append(h('h2', {}, 'From your tutor sessions'));
      const t = h('table', { class: 'log' }, h('tr', {}, h('th', {}, 'Said'), h('th', {}, 'Correct'), h('th', {}, 'Why')));
      C.vaultMistakes.slice().reverse().forEach((m) => t.append(h('tr', {}, h('td', {}, m.said), h('td', {}, h('b', {}, m.correct)), h('td', {}, m.why))));
      view.append(h('div', { class: 'card' }, t));
    }
  } else if (tab === 'grammar') {
    C.grammar.forEach((g) => {
      const d = h('div', { class: 'card prose' });
      d.innerHTML = `<h3 style="margin-top:0">${esc(g.title)}</h3>` + md(g.body);
      view.append(d);
    });
  } else if (tab === 'culture') {
    C.culture.forEach((c) => {
      const d = h('div', { class: 'card prose' });
      d.innerHTML = `<h3 style="margin-top:0">${esc(c.title)}</h3>` + md(c.body);
      view.append(d);
    });
  } else {
    view.append(settingsView());
  }
  return view;
}

function settingsView() {
  const st = store.state();
  const wrap = h('div', {});
  wrap.append(
    h('h2', {}, 'Audio'),
    h(
      'div',
      { class: 'card' },
      h('p', { style: 'margin:0 0 8px' }, ttsAvailable() ? `Voice: ${voiceName()}` : 'No Persian voice found, so speaker buttons are hidden.'),
      h('label', { style: 'display:flex;gap:10px;align-items:flex-start;margin:8px 0' }, h('input', { type: 'checkbox', checked: forced(), style: 'margin-top:4px;width:20px;height:20px', onchange: (e) => { setForced(e.target.checked); route(); } }), h('span', {}, 'Show speaker buttons even if no Persian voice is listed', h('div', { class: 'small muted' }, 'Turn this on after installing a Persian engine such as eSpeak NG and choosing it as your phone’s speech engine.'))),
      ttsAvailable() ? h('button', { class: 'btn ghost block', type: 'button', onclick: () => speak('سلام. حال شما چطوره؟') }, 'Test voice: "salaam, haal-e shomaa chetore?"') : null,
      h('p', { class: 'small muted', style: 'margin:10px 0 0' }, 'Android has no built-in Persian voice. eSpeak NG is a free third-party engine that has one, and it sounds robotic. If the test is silent or reads letters one by one, the engine is not set up for Persian.'),
      voiceDiagnostics(),
    ),
    h('h2', {}, 'Progress'),
    h(
      'div',
      { class: 'card' },
      h('p', { class: 'small muted', style: 'margin:0 0 10px' }, 'Export saves your progress as a file. Drop it into the vault and your tutor reads it next session. Import loads a file back in.'),
      h('button', { class: 'btn block', type: 'button', onclick: doExport }, 'Export progress'),
      h('div', { style: 'height:8px' }),
      h('label', { class: 'btn ghost block' }, 'Import progress', h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: doImport })),
    ),
    h('h2', {}, `Flagged for review (${st.flags.length})`),
    st.flags.length ? h('div', { class: 'card small' }, st.flags.map((f) => h('div', {}, f.label))) : h('p', { class: 'muted small' }, 'Tap the flag on any exercise that looks wrong. They go into your export for a native speaker to check.'),
    h('h2', {}, 'Danger zone'),
    h('button', { class: 'btn ghost block', type: 'button', onclick: () => confirm('Reset all progress on this device? Export first if you want a copy.') && (store.reset(), toast('Progress reset'), go('#/')) }, 'Reset progress'),
    h('p', { class: 'small muted' }, `Content ${C.version}, built ${C.built.slice(0, 10)}.`),
  );
  return wrap;
}

function voiceDiagnostics() {
  const pre = h('pre', { class: 'small', style: 'white-space:pre-wrap;margin:8px 0 0;overflow-wrap:anywhere' });
  const fill = () => {
    const d = diagnostics();
    pre.textContent = [
      `App build: ${APP_BUILD}`,
      `Speech supported: ${d.supported ? 'yes' : 'no'}`,
      `Voices Chrome lists: ${d.count}`,
      `Persian voice found: ${d.detected ? 'yes' : 'no'}`,
      `Force toggle: ${d.forced ? 'on' : 'off'}`,
      d.voices.length ? '\n' + d.voices.join('\n') : '',
    ].join('\n');
  };
  fill();
  return h('details', { style: 'margin-top:10px' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Voice diagnostics'), h('button', { class: 'btn ghost', type: 'button', style: 'margin-top:8px;min-height:40px;padding:8px 14px', onclick: () => { fill(); toast('Refreshed'); } }, 'Refresh'), pre);
}

function doExport() {
  const data = store.exportData();
  const name = `farsi-progress-${store.localDate()}.json`;
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  toast('Saved ' + name);
}
function doImport(e) {
  const f = e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const obj = JSON.parse(rd.result);
      if (!confirm('Replace the progress on this device with this file?')) return;
      store.importData(obj);
      toast('Progress imported');
      go('#/');
    } catch (err) {
      toast(err.message || 'Could not read that file');
    }
  };
  rd.readAsText(f);
}

// ---------- router ----------
function route() {
  const [, a, b] = (location.hash || '#/').split('/');
  if (a === 'lesson') return lessonScreen(b);
  if (a === 'review') return reviewScreen();
  if (a === 'rp') return roleplayScreen(b);
  if (a === 'practice') return mount(shell('practice', practiceView(), 'Practice'));
  if (a === 'roleplay') return mount(shell('roleplay', roleplayListView(), 'Role-play'));
  if (a === 'notes') return mount(shell('notes', notesView(b), 'Notes'));
  mount(shell('learn', homeView()));
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON' || t.tagName === 'TEXTAREA')) return;
  document.getElementById('primary')?.click();
});

async function boot() {
  try {
    const res = await fetch('content.json', { cache: 'no-cache' });
    C = await res.json();
  } catch {
    $app.textContent = 'Could not load the course. Open the app once while online.';
    return;
  }
  store.init(C);
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
