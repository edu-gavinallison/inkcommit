// Version history for ink. A stroke is known by a fingerprint of its content: the same fingerprint in two versions is
// the same ink. A commit stores only strokes the earlier ones don't have, and is never changed afterwards.
/** cyrb53 by bryc (public domain), plus the length. Quick and fine for telling strokes apart; not a cryptographic hash like git's. */
export function keyOf({ g, ...s }) {
  const t = JSON.stringify(s);
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + t.length.toString(36) + (g ? `.${g}` : '');
}
/** Without its group: putting things in a group doesn't make them new ink. */
const ink = (k) => k.split('.')[0];
export const last = (n) => n.commits?.at(-1);
/** Is there ink that no commit holds yet? */
export const changed = (n) => (last(n) ? last(n).ink !== n.ink : n.note.pages.some((p) => p.strokes.length));
const same = (a, b) =>
  a.length === b.length && a.every((p, i) => p.length === b[i].length && p.every((k, j) => k === b[i][j]));

/** `blobs` are the earlier commits this device has. If one is missing its strokes are simply stored again. Returns null when nothing changed. */
export function record(n, blobs, message = '', at = Date.now()) {
  const have = new Set(),
    add = {},
    before = blobs.get(last(n)?.id);
  for (const c of n.commits ?? []) for (const k in blobs.get(c.id)?.add ?? {}) have.add(k);
  const pages = n.note.pages.map((p) =>
    p.strokes.map((s) => {
      const k = keyOf(s);
      if (!have.has(k)) add[k] = s;
      return k;
    }),
  );
  if (before && before.paper === n.note.paper && same(before.pages, pages)) return null;
  const d = before ? count(before.pages, pages) : last(n) ? {} : { added: pages.flat().length, removed: 0 },
    id = crypto.randomUUID();
  return {
    entry: { id, at, message, ink: n.ink, pages: pages.length, ...d },
    blob: { id, at, message, paper: n.note.paper, pages, add: structuredClone(add) },
  };
}
function count(a, b) {
  const A = new Set(a.flat().map(ink)),
    B = new Set(b.flat().map(ink));
  return { added: [...B].filter((k) => !A.has(k)).length, removed: [...A].filter((k) => !B.has(k)).length };
}
/** The pages as they were at a commit, or null while a commit it leans on isn't on this device. */
export function pagesAt(n, id, blobs) {
  const it = blobs.get(id);
  if (!it) return null;
  const all = {};
  for (const c of n.commits) Object.assign(all, blobs.get(c.id)?.add);
  const pages = it.pages.map((p) => ({ strokes: p.map((k) => all[k]) }));
  return pages.every((p) => p.strokes.every(Boolean)) ? pages : null;
}
/** Page by page: ink that stayed, ink that was added, ink that went. */
export function compare(before, after) {
  return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => {
    const a = (before[i]?.strokes ?? []).map((s) => [ink(keyOf(s)), s]),
      b = (after[i]?.strokes ?? []).map((s) => [ink(keyOf(s)), s]),
      A = new Set(a.map((x) => x[0])),
      B = new Set(b.map((x) => x[0]));
    return {
      kept: b.filter(([k]) => A.has(k)).map((x) => x[1]),
      added: b.filter(([k]) => !A.has(k)).map((x) => x[1]),
      removed: a.filter(([k]) => !B.has(k)).map((x) => x[1]),
    };
  });
}
