import test from 'node:test';
import assert from 'node:assert/strict';
import { recognise } from '../web/shapes.js';
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const draw = (c, wobble = 5) =>
  c.slice(1).flatMap((b, j) => {
    const a = c[j],
      n = 40 + Math.floor((rnd() + 0.5) * 30);
    return Array.from({ length: n }, (_, i) => [
      a[0] + ((b[0] - a[0]) * i) / n + rnd() * wobble,
      a[1] + ((b[1] - a[1]) * i) / n + rnd() * wobble,
      0.4,
    ]).flat();
  });
const round = (rx, ry, turn = 0, gap = 0.1, wobble = 5) =>
  Array.from({ length: 160 }, (_, i) => {
    const t = 1 + (i / 159) * (Math.PI * 2 - gap),
      x = rx * Math.cos(t),
      y = ry * Math.sin(t);
    return [
      300 + x * Math.cos(turn) - y * Math.sin(turn) + rnd() * wobble,
      300 + x * Math.sin(turn) + y * Math.cos(turn) + rnd() * wobble,
      0.4,
    ];
  }).flat();
// What a real Pencil sends while the tip is held still for half a second: 115 trembling points.
const hold = (p) => {
  const [x, y] = p.slice(-3);
  return [...p, ...Array.from({ length: 115 }, () => [x + rnd() * 6, y + rnd() * 6, 0.4]).flat()];
};
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const many = (name, kind, make, check = () => {}) =>
  test(name, () => {
    const got = Array.from({ length: 60 }, () => recognise(hold(make())));
    const n = got.filter((s) => s?.kind === kind).length;
    assert.ok(n >= 57, `${n} of 60`);
    got.filter((s) => s?.kind === kind).forEach(check);
  });

const circle = (s) => assert.equal(s.w, s.h),
  equal = (s) => {
    const e = s.v.map((q, i) => D(q, s.v[(i + 1) % 3]));
    assert.ok(Math.max(...e) - Math.min(...e) < 1e-6);
  };
many('long lines', 'line', () =>
  draw([
    [100, 100],
    [420, 260 + rnd() * 100],
  ]),
);
many('short lines', 'line', () =>
  draw(
    [
      [100, 100],
      [150, 130],
    ],
    2,
  ),
);
many('bowed lines still count as straight', 'line', () =>
  Array.from({ length: 80 }, (_, i) => [
    100 + i * 4,
    100 + 18 * Math.sin((i / 79) * Math.PI) + rnd() * 3,
    0.4,
  ]).flat(),
);
many(
  'a nearly level line is level',
  'line',
  () =>
    draw(
      [
        [100, 100],
        [400, 108],
      ],
      2,
    ),
  (s) => assert.equal(s.a[1], s.b[1]),
);
many('circles', 'ellipse', () => round(90, 90 + rnd() * 10), circle);
many('circles that overlap where they close', 'ellipse', () => round(90, 92, 0, -0.5), circle);
many('a squashed circle is a true circle', 'ellipse', () => round(150, 90), circle);
many('small circles', 'ellipse', () => round(22, 22, 0, 0.1, 2), circle);
many(
  'triangles have equal sides',
  'poly',
  () =>
    draw([
      [200, 100],
      [320, 300],
      [80, 296],
      [206, 106],
    ]),
  (s) => {
    equal(s);
    assert.ok(
      Math.abs(s.v[1][1] - s.v[2][1]) < 1e-6 ||
        Math.abs(s.v[0][1] - s.v[1][1]) < 1e-6 ||
        Math.abs(s.v[0][1] - s.v[2][1]) < 1e-6,
      'one side is level',
    );
  },
);
many(
  'lopsided triangles too',
  'poly',
  () =>
    draw([
      [100, 100],
      [100, 300],
      [340, 303],
      [106, 104],
    ]),
  equal,
);
many(
  'boxes are level',
  'rect',
  () =>
    draw([
      [100, 100],
      [400, 108],
      [396, 260],
      [98, 255],
      [104, 106],
    ]),
  (s) => {
    assert.equal(s.rot, 0);
    assert.ok(s.w > s.h * 1.5);
  },
);
many(
  'squares have equal sides',
  'rect',
  () =>
    draw([
      [100, 100],
      [300, 104],
      [296, 290],
      [98, 285],
      [104, 106],
    ]),
  (s) => {
    assert.equal(s.rot, 0);
    assert.equal(s.w, s.h);
  },
);
many(
  'diamonds',
  'rect',
  () =>
    draw([
      [200, 100],
      [300, 200],
      [200, 300],
      [100, 200],
      [203, 104],
    ]),
  (s) => assert.ok(Math.abs(Math.abs(s.rot) - Math.PI / 4) < 1e-9),
);

// Batches of 4 points, each repeating some of the batch before: what made every line fail on an iPad while circles worked.
const doubled = (p, back) => {
  const o = [];
  for (let i = 0; i < p.length / 3; i += 4)
    for (let j = Math.max(0, i - back); j < Math.min(p.length / 3, i + 4); j++)
      o.push(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
  return o;
};
for (const back of [1, 2, 4, 8]) {
  many(`lines, with ${back} points handed over twice`, 'line', () =>
    doubled(
      draw(
        [
          [100, 100],
          [460, 190],
        ],
        2,
      ),
      back,
    ),
  );
  many(`circles, with ${back} points handed over twice`, 'ellipse', () =>
    doubled(round(90, 90, 0, 0.1, 2), back),
  );
}
many('a very quick line of only a few points', 'line', () => [100, 100, 0.4, 180, 110, 0.4, 300, 124, 0.4]);
many('a very shaky line', 'line', () =>
  draw(
    [
      [100, 100],
      [400, 180],
    ],
    22,
  ),
);
test('scribbling back and forth is not a line', () => {
  for (const n of [2, 3, 5]) {
    const c = [[100, 100]];
    for (let i = 0; i < n; i++) c.push(i % 2 ? [100, 104] : [300, 104]);
    if (n % 2 === 0) c.push([200, 104]);
    assert.notEqual(recognise(hold(draw(c)))?.kind, 'line');
  }
});

test('loopy, joined-up writing is not a line, at any size', () => {
  for (const turns of [4, 6, 10, 20])
    for (const tall of [18, 30]) {
      const n = turns * 30,
        s = Array.from({ length: n }, (_, i) => [
          100 + (i * 340) / n + tall * 0.7 * Math.cos((i / 30) * 6.283),
          200 + tall * Math.sin((i / 30) * 6.283),
          0.4,
        ]).flat();
      assert.equal(recognise(hold(s)), null, `${turns} turns, ${tall}`);
    }
});
test('writing is left alone', () => {
  const loops = Array.from({ length: 220 }, (_, i) => [
    100 + i * 1.6 + 18 * Math.cos(i / 7),
    200 + 20 * Math.sin(i / 7),
    0.4,
  ]).flat();
  const wave = Array.from({ length: 160 }, (_, i) => [100 + i * 2, 200 + 40 * Math.sin(i / 20), 0.4]).flat();
  for (const s of [
    loops,
    wave,
    draw([
      [100, 100],
      [100, 300],
      [300, 300],
    ]),
  ]) {
    assert.equal(recognise(s), null);
    assert.equal(recognise(hold(s)), null);
  }
  assert.equal(recognise([10, 10, 0.4]), null);
  assert.equal(recognise(hold([10, 10, 0.4])), null);
});
