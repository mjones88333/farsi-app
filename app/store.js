// Progress store: spaced repetition, XP, streak, mistakes. Persists to localStorage.
// Content (words, lessons) lives in content.json. Only progress lives here.

const KEY = 'farsi.app.v1';
const DAY = 864e5;
const INTERVALS = [0, 1, 2, 4, 8, 16, 32]; // days per box

let C = null;
let S = null;
let saveTimer = null;

export const localDate = (d = new Date()) => {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};

const fresh = () => ({
  v: 1,
  created: Date.now(),
  items: {},
  lessons: {},
  roleplays: {},
  checkpoints: {},
  xp: 0,
  streak: { count: 0, last: null },
  days: {},
  mistakes: [],
  flags: [],
});

function seedState(sd) {
  const c = sd.correct_uses || 0;
  const now = Date.now();
  if (sd.status === 'known') return { box: 4, streak: 3, correct: Math.max(c, 3), wrong: 0, seen: Math.max(c, 3), due: now + 2 * DAY, seeded: true };
  if (sd.status === 'learning') return { box: 2, streak: 1, correct: c, wrong: 0, seen: Math.max(c, 1), due: now, seeded: true };
  return { box: 0, streak: 0, correct: c, wrong: 0, seen: 1, due: now, seeded: true };
}

export function init(content) {
  C = content;
  try {
    S = JSON.parse(localStorage.getItem(KEY));
  } catch {
    S = null;
  }
  if (!S || S.v !== 1) S = fresh();
  S.checkpoints ||= {}; // saved before checkpoints existed
  for (const it of Object.values(C.items)) {
    if (!S.items[it.id] && it.seed && it.source === 'vault') S.items[it.id] = seedState(it.seed);
  }
  save();
  try {
    navigator.storage?.persist?.();
  } catch {}
  return S;
}

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch {}
  }, 150);
}
export const saveNow = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch {}
};

export const state = () => S;

export function markItem(id, ok) {
  const st = (S.items[id] ||= { box: 0, streak: 0, correct: 0, wrong: 0, seen: 0, due: 0 });
  st.seen++;
  if (ok) {
    st.correct++;
    st.streak++;
    st.box = Math.min(6, st.box + 1);
    st.due = Date.now() + Math.max(INTERVALS[st.box] * DAY, 10 * 60e3);
  } else {
    st.wrong++;
    st.streak = 0;
    st.box = Math.max(0, st.box - 2);
    st.due = Date.now() + 10 * 60e3;
  }
  save();
}

export function status(id) {
  const st = S.items[id];
  if (!st || !st.seen) return 'new';
  if (st.streak >= 3 && st.box >= 3) return 'known';
  if (st.box >= 2 || st.correct >= 3) return 'learning';
  return 'new';
}

export function dueIds(limit = 10, exclude = []) {
  const now = Date.now();
  return Object.entries(S.items)
    .filter(([id, st]) => st.seen > 0 && st.due <= now && C.items[id] && !exclude.includes(id))
    .sort((a, b) => a[1].box - b[1].box || b[1].wrong - a[1].wrong)
    .slice(0, limit)
    .map(([id]) => id);
}
export const dueCount = () => {
  const now = Date.now();
  return Object.entries(S.items).filter(([id, st]) => st.seen > 0 && st.due <= now && C.items[id]).length;
};

export function addXP(n) {
  if (!n) return;
  S.xp += n;
  const day = localDate();
  S.days[day] = (S.days[day] || 0) + n;
  if (S.streak.last !== day) {
    const y = localDate(new Date(Date.now() - DAY));
    S.streak.count = S.streak.last === y ? S.streak.count + 1 : 1;
    S.streak.last = day;
  }
  save();
}
export const streakNow = () => {
  const today = localDate();
  const y = localDate(new Date(Date.now() - DAY));
  return S.streak.last === today || S.streak.last === y ? S.streak.count : 0;
};
export const xpToday = () => S.days[localDate()] || 0;

export function completeLesson(id, score) {
  const p = S.lessons[id] || { done: 0, best: 0 };
  S.lessons[id] = { done: p.done + 1, best: Math.max(p.best, score), last: Date.now() };
  save();
}
export function completeCheckpoint(id, score, passed) {
  const p = S.checkpoints[id] || { tries: 0, best: 0, passed: false };
  S.checkpoints[id] = { tries: p.tries + 1, best: Math.max(p.best, score), passed: p.passed || passed, last: Date.now() };
  save();
}
export function completeRoleplay(id, score) {
  const p = S.roleplays[id] || { done: 0, best: 0 };
  S.roleplays[id] = { done: p.done + 1, best: Math.max(p.best, score), last: Date.now() };
  save();
}

export function addMistake(m) {
  S.mistakes.push({ t: Date.now(), ...m });
  if (S.mistakes.length > 500) S.mistakes.splice(0, S.mistakes.length - 500);
  save();
}
export function addFlag(ref, label) {
  S.flags.push({ t: Date.now(), ref, label });
  save();
}

export function reset() {
  S = fresh();
  for (const it of Object.values(C.items)) if (it.seed && it.source === 'vault') S.items[it.id] = seedState(it.seed);
  saveNow();
}

// ---- export / import --------------------------------------------------------
export function exportData() {
  const date = localDate();
  const rows = Object.values(C.items)
    .filter((it) => S.items[it.id])
    .map((it) => {
      const st = S.items[it.id];
      return { id: it.id, rom: it.rom, en: it.en, status: status(it.id), correct: st.correct, wrong: st.wrong, box: st.box };
    });
  const md = [
    `# Farsi app progress, ${date}`,
    ``,
    `XP ${S.xp}, streak ${streakNow()} days, ${Object.keys(S.lessons).length} lessons touched, ${Object.keys(S.roleplays).length} role-plays played.`,
    ``,
    `## Words`,
    `| Word | Meaning | Status | Right | Wrong |`,
    `|---|---|---|---|---|`,
    ...rows.map((r) => `| ${r.rom} | ${r.en} | ${r.status} | ${r.correct} | ${r.wrong} |`),
    ``,
    `## Mistakes in the app`,
    ...(S.mistakes.length
      ? S.mistakes.slice(-60).map((m) => `- ${new Date(m.t).toISOString().slice(0, 10)}: typed "${m.typed ?? ''}", expected "${m.expected ?? ''}"${m.note ? ` (${m.note})` : ''}`)
      : ['None yet.']),
    ``,
    `## Flagged for review`,
    ...(S.flags.length ? S.flags.map((f) => `- ${f.label || f.ref}`) : ['None.']),
  ].join('\n');
  return { app: 'farsi-app', schema: 1, exportedAt: new Date().toISOString(), contentVersion: C.version, state: S, summaryMd: md };
}

export function importData(obj) {
  if (!obj || obj.app !== 'farsi-app' || !obj.state || obj.state.v !== 1) throw new Error('Not a Farsi app progress file.');
  S = obj.state;
  S.checkpoints ||= {};
  saveNow();
}
