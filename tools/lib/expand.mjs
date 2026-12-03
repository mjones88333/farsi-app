// Compact unit format -> standard unit. Units can mix both forms. See README, "Writing a unit".
//
//   items:    { "id": ["rom", "en", "fa", { extra }] }          extra: register, type, note, spoken, accept, faAccept, traps, recognition, review
//   lesson.s: [["rom", "en", "fa", { extra }]]                  ids become <lessonId>s1, s2...  extra: accept, faAccept, traps, recognition
//   lesson.c: [["prompt", "right", "wrong", "why"]]
//   nodes:    ["n", text]
//             ["h", rom, en, fa, { extra }]
//             ["c", prompt, [[rom, "b"|"o"|"x", say], ...]]       b best, o ok, x wrong
//             ["t", prompt, target, en, fa, { hint, accept, faAccept, traps }]
//             ["e", text]
//   Node ids are generated and each node leads to the next one. unit.review:true flags every new item and host line.

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function expandItem(id, v, flag) {
  if (isObj(v)) {
    const out = { type: v.rom && v.rom.includes(' ') ? 'phrase' : 'word', register: 'neutral', ...v };
    if (flag && out.review === undefined) out.review = true;
    return out;
  }
  const [rom, en, fa, extra = {}] = v;
  const out = { rom, en, type: rom.includes(' ') ? 'phrase' : 'word', register: 'neutral', ...(fa ? { fa } : {}), ...extra };
  if (flag && out.review === undefined) out.review = true;
  return out;
}

function expandSentences(lessonId, list) {
  return list.map((s, i) => {
    if (isObj(s)) return s;
    const [rom, en, fa, extra = {}] = s;
    return { id: `${lessonId}s${i + 1}`, rom, en, ...(fa ? { fa } : {}), ...extra };
  });
}

const GRADE = { b: 'best', o: 'ok', x: 'bad' };

function expandNodes(nodes, flag) {
  const ids = nodes.map((_, i) => (i === 0 ? 'start' : `n${i}`));
  return nodes.map((n, i) => {
    if (isObj(n)) return flag && n.t === 'host' && n.review === undefined ? { ...n, review: true } : n;
    const next = i + 1 < nodes.length ? ids[i + 1] : undefined;
    const base = { id: ids[i] };
    const [k, ...r] = n;
    if (k === 'n') return { ...base, t: 'narr', text: r[0], next };
    if (k === 'h') {
      const [rom, en, fa, extra = {}] = r;
      return { ...base, t: 'host', rom, en, ...(fa ? { fa } : {}), ...(flag ? { review: true } : {}), ...extra, next };
    }
    if (k === 'c') {
      const [prompt, options] = r;
      return { ...base, t: 'choose', prompt, options: options.map(([rom, g, say]) => ({ rom, grade: GRADE[g] || g, say })), next };
    }
    if (k === 't') {
      const [prompt, target, en, fa, extra = {}] = r;
      const { faAccept, ...rest } = extra;
      return { ...base, t: 'type', prompt, target, en, ...(fa ? { fa } : {}), ...(faAccept ? { faAccept } : {}), ...rest, next };
    }
    if (k === 'e') return { ...base, t: 'end', text: r[0] };
    throw new Error(`unknown node kind "${k}" in node ${i}`);
  });
}

export function expandUnit(u) {
  const flag = !!u.review;
  const out = { ...u };
  delete out.review;
  out.items = Object.fromEntries(Object.entries(u.items || {}).map(([id, v]) => [id, expandItem(id, v, flag)]));
  out.lessons = (u.lessons || []).map((l) => {
    const { s, c, ...rest } = l;
    const lesson = { ...rest };
    if (s) lesson.sentences = expandSentences(l.id, s);
    if (c) lesson.contrasts = c.map((x) => (isObj(x) ? x : { prompt: x[0], right: x[1], wrong: x[2], why: x[3] }));
    return lesson;
  });
  out.dialogues = (u.dialogues || []).map((d) => ({ ...d, nodes: expandNodes(d.nodes, flag) }));
  return out;
}
