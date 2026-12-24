import test from 'node:test';
import assert from 'node:assert/strict';
import {
  build,
  asTemplate,
  fromTemplate,
  INSERTS,
  parts,
  dragged,
  set,
  perfect,
  isPerfect,
  withSides,
  handles,
  onInk,
  CURVES,
} from '../web/objects.js';
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m ?? ''} ${a} is not ${b}`);
const get = (n) => build(n, 500, 500, { color: '#000', size: 3 });

test('every insert draws, has handles and survives a copy', () => {
  for (const n in INSERTS) {
    const o = get(n);
    assert.ok(parts(o).lines.length);
    assert.ok(handles(o, 1).some((h) => h.id === 'move'));
    assert.deepEqual(structuredClone(o), o);
    for (const l of parts(o).lines) for (const [x, y] of l.p) assert.ok(Number.isFinite(x + y), n);
  }
});
test('a side turns a circle into an oval, and one tap brings the circle back', () => {
  const o = get('Circle'),
    wide = dragged(o, 'e', [0, 0], [80, 30]);
  near(wide.w, 260);
  near(wide.h, 180);
  near(wide.x, o.x, 'left side stays');
  assert.ok(!isPerfect(wide));
  assert.ok(isPerfect(perfect(wide)));
});
test('a corner keeps the proportions and the opposite corner stays', () => {
  const o = get('Box');
  for (const [id, d] of [
    ['se', [60, 10]],
    ['nw', [-60, -10]],
    ['ne', [60, -10]],
    ['sw', [-60, 10]],
  ]) {
    const n = dragged(o, id, [0, 0], d);
    near(n.w / n.h, o.w / o.h);
    assert.ok(n.w > o.w);
    id.includes('e') ? near(n.x, o.x) : near(n.x + n.w, o.x + o.w);
    id.includes('s') ? near(n.y, o.y) : near(n.y + n.h, o.y + o.h);
  }
});
test('stretching a turned box moves only the side you pull', () => {
  const o = { ...get('Box'), rot: 0.6 },
    n = dragged(o, 'e', [0, 0], [50 * Math.cos(0.6), 50 * Math.sin(0.6)]);
  near(n.w, o.w + 50);
  near(n.h, o.h);
  const left = (q) => [q.x + q.w / 2 - (q.w / 2) * Math.cos(0.6), q.y + q.h / 2 - (q.w / 2) * Math.sin(0.6)];
  near(left(n)[0], left(o)[0]);
  near(left(n)[1], left(o)[1]);
});
test('one triangle corner moves alone', () => {
  const o = get('Triangle'),
    n = dragged(o, 'v0', [0, 0], [40, -25]);
  assert.deepEqual(n.v.slice(1), o.v.slice(1));
  near(n.v[0][0], o.v[0][0] + 40);
  assert.ok(isPerfect(perfect(n)));
  assert.equal(withSides(o, 6).v.length, 6);
});
test('nothing can be dragged down to nothing', () => {
  const n = dragged(get('Chart'), 'se', [0, 0], [-5000, -5000]);
  assert.ok(n.w >= 8 && n.h >= 8);
});
test('chart counts are what was asked for', () => {
  let o = get('Chart');
  for (const [nx, ny] of [
    [1, 1],
    [8, 3],
    [20, 20],
  ]) {
    o = set(set(set(o, 'nx', nx), 'ny', ny), 'nums', false);
    assert.equal(parts(o).lines.length, 4 + nx + ny);
  }
  o = set(set(set(o, 'nx', 4), 'sx', 10), 'nums', true);
  assert.deepEqual(
    parts(o)
      .texts.filter((t) => t.align === 'center')
      .map((t) => t.s),
    ['10', '20', '30', '40'],
  );
});
test('numbers thin out instead of overlapping', () => {
  const o = set(set(get('Chart'), 'sx', 100), 'nx', 20),
    t = parts(o).texts.filter((q) => q.align === 'center');
  assert.ok(t.length < 20);
  for (let i = 1; i < t.length; i++) assert.ok(t[i].x - t[i - 1].x >= 38);
});
test('curves pass through true values', () => {
  for (const [name, x, y] of [
    ['line', 2, 2],
    ['square', 2, 4],
    ['sigmoid', 0, 0.5],
    ['relu', -2, 0],
    ['bell', 0, 0.39894],
    ['exp', 0, 1],
    ['tanh', 0, 0],
  ]) {
    const o = set(get('Curve'), 'curve', name),
      { q, nx, ny, sx, sy } = o.o,
      x0 = o.x + o.w / 2,
      y0 = q === 4 ? o.y + o.h / 2 : o.y + o.h,
      ux = (o.w / 2 - 24) / nx,
      uy = ((q === 4 ? o.h / 2 : o.h) - 24) / ny;
    const line = parts(o)
        .lines.filter((l) => l.curve)
        .flatMap((l) => l.p),
      want = [x0 + (x / sx) * ux, y0 - (y / sy) * uy];
    assert.ok(Math.min(...line.map((p) => Math.hypot(p[0] - want[0], p[1] - want[1]))) < 3.5, name);
  }
});
test('a neural network takes 16 circles in a layer without squeezing them', () => {
  const o = set(get('Neural network'), 'layers', [16, 16, 16, 1]),
    rings = parts(o)
      .lines.filter((l) => l.closed)
      .map((l) => {
        const y = l.p.map((q) => q[1]),
          x = l.p.map((q) => q[0]);
        return [Math.min(...x), Math.min(...y), Math.max(...y)];
      });
  assert.equal(rings.length, 49);
  const first = rings.filter((r) => Math.abs(r[0] - rings[0][0]) < 1).sort((a, b) => a[1] - b[1]);
  assert.equal(first.length, 16);
  for (let i = 1; i < 16; i++) assert.ok(first[i][1] - first[i - 1][2] > 5);
  assert.ok(first[0][2] - first[0][1] > 24);
});
test('a matrix grows by whole cells', () => {
  const o = get('Matrix'),
    n = set(o, 'cols', 5);
  near((n.w - 28) / 5, (o.w - 28) / 3);
  near(n.h, o.h);
});
test('a new one always starts from its default', () => {
  const a = set(get('Chart'), 'nx', 12);
  assert.equal(a.o.nx, 12);
  assert.equal(get('Chart').o.nx, 5);
  a.o.ny = 99;
  assert.equal(get('Chart').o.ny, 5);
});
test('a template keeps every setting, and using it never changes it', () => {
  for (const n in INSERTS) {
    const o = { ...get(n), color: '#cf3350', size: 7, dash: true, locked: true },
      t = JSON.parse(JSON.stringify(asTemplate(o, 'Mine'))),
      a = fromTemplate(t, 200, 300),
      b = fromTemplate(t, 200, 300);
    assert.notEqual(a.id, b.id);
    assert.equal(a.locked, false);
    assert.deepEqual([a.color, a.size, a.dash, a.o], ['#cf3350', 7, true, o.o]);
    a.o.changed = 1;
    assert.equal(t.item.o.changed, undefined);
  }
});
test('tiny and huge graphs still draw properly', () => {
  for (const n in INSERTS)
    for (const [w, h] of [
      [8, 8],
      [40, 30],
      [3000, 2400],
    ]) {
      const o = { ...get(n), w, h, size: 0.4 };
      if ('a' in o || o.v) continue;
      for (const l of parts(o).lines)
        for (const [x, y] of l.p)
          assert.ok(
            x > o.x - w * 0.3 - 1 && x < o.x + w * 1.3 + 1 && y > o.y - h - 1 && y < o.y + 2 * h + 1,
            `${n} ${w}`,
          );
      for (const t of parts(o).texts ?? []) assert.ok(t.size > 0);
    }
});
test('tapping the outline finds it, the empty middle does not', () => {
  const o = get('Circle');
  assert.ok(onInk(o, 500, 410, 5));
  assert.ok(!onInk(o, 500, 500, 5));
});
test('an image keeps its shape from any corner, turns, is picked anywhere on it, and the eraser leaves it alone', async () => {
  const { place } = await import('../web/images.js'),
    { handles, dragged, inside, onInk } = await import('../web/objects.js'),
    { hits, inOrder } = await import('../web/ink.js');
  const o = place({ id: 'a', w: 2000, h: 1000 }, 500, 500),
    ids = handles(o, 1).map((h) => h.id);
  assert.equal(o.w, 620);
  assert.equal(o.h, 310);
  assert.deepEqual(ids, ['nw', 'ne', 'se', 'sw', 'turn', 'move']);
  const big = dragged(o, 'se', [0, 0], [200, 5]);
  assert.ok(Math.abs(big.w / big.h - 2) < 1e-9 && big.w > o.w);
  assert.ok(inside(o, 500, 500));
  assert.ok(!onInk(o, 500, 500, 10));
  assert.equal(hits(o, o.x, o.y, 20), false);
  const pen = { tool: 'pen' },
    mark = { tool: 'marker' };
  assert.deepEqual(inOrder([pen, mark, o]), [o, mark, pen]);
});
