import test from 'node:test';
import assert from 'node:assert/strict';
import { keyOf, record, pagesAt, compare, changed } from '../web/commits.js';

const s = (...pts) => ({ tool: 'pen', color: '#000', size: 3, pts }),
  uid = () => crypto.randomUUID();
function book(...strokes) {
  const blobs = new Map(),
    n = { ink: uid(), note: { paper: 'lined', pages: [{ strokes }] } };
  return {
    n,
    blobs,
    commit: (m, from = blobs) => {
      const r = record(n, from, m);
      if (r) {
        n.commits = [...(n.commits ?? []), r.entry];
        blobs.set(r.blob.id, JSON.parse(JSON.stringify(r.blob)));
      }
      return r;
    },
    edit: (f) => {
      f(n.note.pages);
      n.ink = uid();
    },
  };
}
test('every version comes back exactly as it was', () => {
  const b = book(s(1, 1, 0.5)),
    was = [];
  const go = (f) => {
    b.edit(f);
    was.push(structuredClone(b.n.note.pages));
    b.commit();
  };
  go((p) => p[0].strokes.push(s(2, 2, 0.5)));
  go((p) => p[0].strokes.shift());
  go((p) => p.push({ strokes: [s(3, 3, 1)] }));
  go((p) => p[0].strokes.splice(0));
  go((p) => p[0].strokes.push(s(1, 1, 0.5)));
  b.n.commits.forEach((c, i) => assert.deepEqual(pagesAt(b.n, c.id, b.blobs), was[i]));
});
test('a commit stores only new ink, even when old ink comes back', () => {
  const b = book(s(1, 1, 1), s(2, 2, 1));
  b.commit();
  b.edit((p) => p[0].strokes.pop());
  assert.deepEqual(Object.keys(b.commit().blob.add), []);
  b.edit((p) => p[0].strokes.push(s(2, 2, 1), s(9, 9, 1)));
  const r = b.commit('Add nine');
  assert.deepEqual(Object.keys(r.blob.add), [keyOf(s(9, 9, 1))]);
  assert.equal(r.entry.added, 2);
  assert.equal(r.entry.removed, 0);
  assert.equal(r.entry.message, 'Add nine');
});
test('nothing changed, nothing committed; a change of paper counts', () => {
  const b = book(s(1, 1, 1));
  assert.ok(changed(b.n));
  b.commit();
  assert.equal(changed(b.n), false);
  b.edit(() => {});
  assert.ok(changed(b.n));
  assert.equal(b.commit(), null);
  b.n.note.paper = 'grid';
  assert.ok(b.commit());
});
test('a commit made without the earlier ones on hand stands on its own', () => {
  const b = book(s(1, 1, 1));
  b.commit();
  b.edit((p) => p[0].strokes.push(s(2, 2, 1)));
  const r = b.commit('', new Map());
  assert.equal(Object.keys(r.blob.add).length, 2);
  assert.equal(r.entry.added, undefined);
  assert.equal(pagesAt(b.n, r.entry.id, new Map([[r.blob.id, r.blob]]))[0].strokes.length, 2);
  assert.equal(pagesAt(b.n, b.n.commits[0].id, new Map()), null);
});
test('an incomplete version is never shown as if it were whole', () => {
  const b = book(s(1, 1, 1));
  b.commit();
  b.edit((p) => p[0].strokes.push(s(2, 2, 1)));
  const r = b.commit();
  assert.equal(pagesAt(b.n, r.entry.id, new Map([[r.blob.id, r.blob]])), null);
});
test('changes are split into kept, added and removed; a moved shape is both', () => {
  const box = { tool: 'obj', kind: 'rect', x: 1 },
    [d, e] = compare(
      [{ strokes: [s(1, 1, 1), s(2, 2, 1), box] }],
      [{ strokes: [s(1, 1, 1), s(3, 3, 1), { ...box, x: 5 }] }, { strokes: [s(4, 4, 1)] }],
    );
  assert.deepEqual([d.kept.length, d.added.length, d.removed.length, e.added.length], [1, 2, 2, 1]);
});
test('fingerprints tell apart strokes that differ a little', () => {
  const seen = new Set();
  for (let i = 0; i < 40000; i++) seen.add(keyOf(s(i / 10, 200, 0.4, i % 7, 3, 0.5)));
  assert.equal(seen.size, 40000);
});
