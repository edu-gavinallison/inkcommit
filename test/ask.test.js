// Picking several things, repeating them, typed text, and turning Claude's answer into objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build, dragged, letters, retyped, typed, wrapped } from '../web/objects.js';
import {
  around,
  bounds,
  caught,
  copied,
  copies,
  filling,
  isGroup,
  joined,
  loose,
  most,
  repeated,
  shifted,
  touches,
  whole,
} from '../web/group.js';
import { describe as told, layOut, Unusable } from '../web/plan.js';
import { compare, keyOf, pagesAt, record } from '../web/commits.js';
import { startApp } from '../server/app.ts';
import { claude } from '../server/reader.ts';
import { steps } from '../server/ask.ts';

const near = (a, b, m = '') => assert.ok(Math.abs(a - b) < 1e-6, `${m} ${a} is not ${b}`),
  circle = (cx, cy, d) => ({
    ...build('Circle', cx, cy, { color: '#16213d', size: 3 }),
    x: cx - d / 2,
    y: cy - d / 2,
    w: d,
    h: d,
  }),
  pen = (...xy) => ({ tool: 'pen', color: '#16213d', size: 3, pts: xy.flatMap(([x, y]) => [x, y, 0.5]) }),
  mid = (s) => {
    const b = bounds(s);
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  },
  loop = [
    [0, 0],
    [300, 0],
    [300, 300],
    [0, 300],
  ];
/** Every gap between neighbours is the same. */
const even = (list, k = 0) => {
  const c = list.map((s) => mid(s)[k]).sort((a, b) => a - b);
  for (let i = 2; i < c.length; i++) near(c[i] - c[i - 1], c[1] - c[0], `gap ${i}`);
  return c[1] - c[0];
};

test('a loop takes what is mostly inside it, shapes and ink, but nothing locked', () => {
  const inA = circle(100, 100, 80),
    half = circle(300, 100, 80),
    ink = pen([10, 10], [20, 20], [30, 30]),
    far = pen([500, 500], [520, 520]),
    locked = { ...circle(200, 200, 50), locked: true };
  assert.deepEqual(caught([inA, half, ink, far, locked], loop), [inA, ink]);
});
test('moving ink keeps its shape and pressure; a copy of an object has its own id', () => {
  const s = pen([10.1, 10.2], [20.3, 25.4]),
    m = shifted(s, 7, -3);
  assert.deepEqual(m.pts, [17.1, 7.2, 0.5, 27.3, 22.4, 0.5]);
  assert.deepEqual(s.pts, [10.1, 10.2, 0.5, 20.3, 25.4, 0.5]);
  const o = circle(50, 50, 20);
  assert.notEqual(copied(o, 1, 1).id, o.id);
});
test('repeating is even, stays on the page, and can fill the row', () => {
  const o = circle(100, 100, 80),
    all = [o, ...repeated([o], 8, false, 20)];
  assert.equal(all.length, 8);
  near(even(all), 100);
  assert.equal(most([o], false, 20, [1080, 1398]), 10);
  assert.ok(around([o, ...repeated([o], 10, false, 20)])[2] <= 1060);
  assert.ok(around([o, ...repeated([o], 11, false, 20)])[2] > 1060);
  near(around([o, ...repeated([o], 6, false, filling([o], 6, false, [1080, 1398]))])[2], 1060);
  near(even([o, ...repeated([o], 4, true, 10)], 1), 90);
  // Several things are repeated as one, and ink with them.
  assert.equal(repeated([o, pen([90, 90], [110, 110])], 3, false, 10).length, 4);
});

const arrow = (a, b) => ({
  tool: 'obj',
  id: 'a',
  kind: 'line',
  name: 'Arrow',
  color: '#16213d',
  size: 3,
  o: { ends: 'one' },
  a,
  b,
});
test('arrows repeat as often as the page has room, whichever way they point', () => {
  const page = [1080, 1398];
  for (const [a, down, least] of [
    [arrow([100, 300], [100, 400]), false, 30], // straight down: no width at all
    [arrow([100, 300], [101, 400]), false, 30],
    [arrow([100, 300], [300, 300]), true, 30],
    [arrow([100, 300], [300, 500]), false, 15], // slanted: side by side, though the ends overlap
  ]) {
    assert.ok(most([a], down, 0, page) >= least, `${most([a], down, 0, page)}`);
    const all = [a, ...repeated([a], 10, down, 16)];
    assert.ok(even(all, down ? 1 : 0) >= 32 - 1e-6);
  }
  // One pointing along the row still goes end to end.
  const flat = arrow([100, 300], [300, 300]);
  assert.ok(repeated([flat], 2, false, 10)[0].a[0] >= 310);
});
test('Claude can repeat arrows too, and they keep their length', () => {
  for (const items of [
    [arrow([100, 300], [100, 400])],
    [arrow([100, 300], [101, 400]), arrow([160, 300], [158, 400]), arrow([220, 300], [220, 400])],
  ]) {
    const r = layOut(
        { steps: [{ do: 'repeat', start: items.map((_, i) => `i${i + 1}`), count: 10 }] },
        items,
      ),
      now = items.map((s) => r.swaps.find(([was]) => was === s)?.[1] ?? s),
      all = [...now, ...r.added];
    assert.equal(all.length, 10);
    assert.ok(even(all) > 20);
    for (const s of all) assert.ok(Math.abs(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) - 100) < 0.1);
  }
});
test('a group is picked as a whole, copies are groups of their own, and it is not new ink', () => {
  const list = joined([circle(100, 100, 80), pen([90, 90], [110, 110])]),
    other = circle(500, 500, 40),
    page = [...list, other];
  assert.ok(isGroup(list) && !isGroup(page) && !isGroup([list[0]]));
  assert.deepEqual(whole(page, [list[1]]), list);
  assert.deepEqual(whole(page, [other]), [other]);
  const c = copies(list, 200, 0);
  assert.ok(isGroup(c) && c[0].g !== list[0].g);
  assert.ok(!('g' in copied(list[1], 5, 5)));
  assert.equal(new Set(repeated(list, 4, false, 10).map((s) => s.g)).size, 3);
  assert.ok(touches(list[1], 100, 101, 5) && !touches(list[1], 100, 140, 5));
  // History knows a group was made, but the ink is the same ink.
  const free = list.map(loose);
  assert.notEqual(keyOf(free[1]), keyOf(list[1]));
  const [d] = compare([{ strokes: free }], [{ strokes: list }]);
  assert.equal(d.kept.length, 2);
  assert.equal(d.added.length + d.removed.length, 0);
});
test('Claude can remove what it drew itself, and nothing else', () => {
  const items = [circle(100, 200, 80), circle(220, 200, 80), pen([90, 190], [110, 210])],
    mine = new Set([items[1]]),
    go = (...steps) => layOut({ steps }, items, mine);
  assert.deepEqual(
    told(items, mine).map((o) => o.yours),
    [undefined, true, undefined],
  );
  assert.deepEqual(go({ do: 'remove', at: ['i2'] }).gone, [items[1]]);
  for (const at of ['i1', 'i3', ['i2', 'i1']]) assert.throws(() => go({ do: 'remove', at }), /writer/);
  assert.throws(() => layOut({ steps: [{ do: 'remove', at: 'i2' }] }, items), /writer/);
  assert.throws(() => go({ do: 'remove', at: 'i2' }, { do: 'style', at: 'i2', color: 'red' }), /removed/);
  assert.throws(() => go({ do: 'resize', at: 'i3', times: 2 }), Unusable);
  const r = go({ do: 'move', at: ['i1', 'i3'], by: [0, 30] }, { do: 'resize', at: 'i2', times: 1.5 });
  near(mid(r.swaps[0][1])[1], 230);
  near(r.swaps[1][1].w, 120);
  assert.deepEqual(r.swaps[2][1].pts, [90, 220, 0.5, 110, 240, 0.5]);
});

test('typed text: moves, grows in proportion, wraps, and stays put when its words change', () => {
  const o = typed('Hello', 500, 500, { size: 40 });
  near(letters(o), 40);
  near(mid(o)[0], 500);
  const big = dragged(o, 'se', [0, 0], [o.w, o.h]);
  near(letters(big), 80);
  near(big.w / big.h, o.w / o.h);
  const longer = retyped(o, 'Hello there\nyou');
  near(letters(longer), 40);
  near(mid(longer)[0], 500);
  assert.equal(longer.id, o.id);
  const left = retyped(typed('Hi', 500, 500, { align: 'left' }), 'Hi there');
  near(left.x, typed('Hi', 500, 500, { align: 'left' }).x);
  const w = wrapped('one two three four five six', 20, 120);
  assert.ok(w.includes('\n'));
  assert.equal(w.replaceAll('\n', ' '), 'one two three four five six');
  assert.ok(wrapped('x'.repeat(200), 20, 120).split('\n').length > 5);
  assert.equal(wrapped('a\n\nb', 20, 120), 'a\n\nb');
});
test('text, arrows and fills come back from history as they were', () => {
  const s = [
      typed('0.10', 100, 100),
      { ...circle(100, 100, 50), fill: '#ffe033' },
      build('Arrow', 50, 50, { color: '#1f5fe0' }),
    ],
    n = { ink: 'a', commits: [], note: { paper: 'lined', pages: [{ strokes: s }] } },
    r = record(n, new Map());
  n.commits.push(r.entry);
  assert.deepEqual(
    pagesAt(n, r.entry.id, new Map([[r.entry.id, JSON.parse(JSON.stringify(r.blob))]])),
    n.note.pages,
  );
  assert.notEqual(keyOf(s[1]), keyOf({ ...s[1], fill: true }));
});

const VALUES = [0.1, 0.05, 0.6, 0.4, 0.05, 0.2, 0.05, 0.1, 0.3, 0.1],
  TEN = {
    say: 'Ten circles',
    steps: [
      { do: 'text', at: 'row', place: 'bottom', texts: VALUES.map((_, i) => String(i)) },
      { do: 'repeat', start: ['i1', 'i2', 'i3'], count: 10, dir: 'across', name: 'row' },
      { do: 'text', at: 'row', place: 'inside', texts: VALUES.map((v) => v.toFixed(2).slice(1)) },
      { do: 'style', at: ['row[3]'], fill: 'yellow' },
      { do: 'arrow', at: ['row[3]'], side: 'top', color: 'blue' },
      {
        do: 'arrow',
        at: ['row[0-2]', 'row[4-9]'],
        side: 'bottom',
        color: 'red',
        values: VALUES.filter((_, i) => i !== 3),
      },
    ],
  };
test('three rough circles become ten even ones, with values, labels and arrows that touch nothing', () => {
  const items = [circle(90, 400, 74), circle(196, 406, 80), circle(287, 396, 78)],
    before = structuredClone(items),
    { swaps, added, say } = layOut(TEN, items);
  assert.equal(say, 'Ten circles');
  assert.deepEqual(items, before, 'the originals are not touched');
  assert.equal(swaps.length, 3);
  assert.deepEqual(
    swaps.map(([a, b]) => a.id === b.id),
    [true, true, true],
  );
  const circles = [...swaps.map((p) => p[1]), ...added.filter((s) => s.kind === 'ellipse')];
  assert.equal(circles.length, 10);
  even(circles);
  for (const c of circles) {
    near(c.w, circles[0].w);
    near(mid(c)[1], mid(circles[0])[1]);
  }
  assert.deepEqual(
    circles.map((c) => c.fill),
    circles.map((_, i) => (i === 3 ? '#ffe033' : undefined)),
  );
  const texts = added.filter((s) => s.kind === 'text'),
    inner = texts.filter((t) => t.o.s.startsWith('.')),
    labels = texts.filter((t) => !t.o.s.startsWith('.')),
    arrows = added.filter((s) => s.kind === 'line');
  assert.deepEqual(
    inner.map((t) => t.o.s),
    ['.10', '.05', '.60', '.40', '.05', '.20', '.05', '.10', '.30', '.10'],
  );
  inner.forEach((t, i) => [0, 1].forEach((k) => near(mid(t)[k], mid(circles[i])[k])));
  labels.forEach((t, i) => near(mid(t)[0], mid(circles[i])[0]));
  even(labels);
  const down = arrows.filter((a) => a.color === '#cf3350'),
    up = arrows.filter((a) => a.color === '#1f5fe0');
  assert.equal(down.length, 9);
  assert.equal(up.length, 1);
  assert.ok(up[0].b[1] < up[0].a[1] && up[0].a[1] < bounds(circles[3])[1]);
  const long = down.map((a) => a.b[1] - a.a[1]);
  assert.equal(long.indexOf(Math.max(...long)), 2);
  near(long[1], long[3]); // .05 and .05
  assert.ok(
    labels.every((t) => t.y > Math.max(...down.map((a) => a.b[1]))),
    'labels are below every arrow',
  );
});
test('writing in a circle moves along with it, unchanged, and is never made smaller', () => {
  const ink = pen([85, 395], [95, 405]),
    items = [circle(90, 400, 70), ink, circle(190, 410, 70)],
    { swaps } = layOut({ steps: [{ do: 'repeat', start: ['i1', 'i3'], count: 5 }] }, items),
    now = new Map(swaps);
  const c = now.get(items[0]) ?? items[0],
    p = now.get(ink) ?? ink;
  [0, 1].forEach((k) => assert.ok(Math.abs(mid(p)[k] - mid(c)[k]) < 0.11));
  near(bounds(p)[2] - bounds(p)[0], 10);
  assert.throws(
    () => layOut({ steps: [{ do: 'repeat', start: ['i1', 'i3'], count: 30 }] }, items),
    (e) => e instanceof Unusable && /don’t fit/.test(e.say),
  );
});
test('a line drawn by hand can be repeated and labelled, but never styled', () => {
  const items = [pen([100, 100], [140, 140], [100, 180])],
    r = layOut(
      {
        steps: [
          { do: 'repeat', start: ['i1'], count: 4, name: 'z', gap: 30 },
          { do: 'text', at: 'z', place: 'top', texts: ['a', 'b', 'c', 'd'] },
        ],
      },
      items,
    );
  assert.equal(r.swaps.length, 0);
  assert.equal(r.added.length, 7);
  near(even([items[0], ...r.added.slice(0, 3)]), 70);
  assert.throws(() => layOut({ steps: [{ do: 'style', at: ['i1'], color: 'red' }] }, items), Unusable);
});
test('boxes joined by arrows: the ends stop at the edges', () => {
  const { added } = layOut(
    {
      steps: [
        { do: 'connect', from: 'i1', to: 'b' },
        { do: 'shape', kind: 'box', w: 100, h: 60, next_to: 'i1', side: 'right', gap: 80, name: 'b' },
      ],
    },
    [circle(200, 200, 100)],
  );
  const [b, l] = added;
  near(b.x, 330);
  near(l.a[0], 254);
  near(l.b[0], 326);
});
test('an answer with anything wrong in it is refused whole', () => {
  const items = [circle(100, 100, 80)],
    bad = (steps) =>
      assert.throws(() => layOut({ steps }, items), Unusable, JSON.stringify(steps)?.slice(0, 90));
  for (const a of [null, [], 'x', {}, { steps: 'x' }, { steps: [null] }])
    assert.throws(() => layOut(a, items), Unusable);
  const R = { do: 'repeat', start: ['i1'], count: 3, name: 'r' };
  bad([{ do: 'erase', at: ['i1'] }]);
  bad([{ do: 'constructor' }]);
  bad([{ ...R, start: ['i9'] }]);
  bad([{ ...R, start: ['i1', 'i1'] }]);
  bad([{ ...R, start: [] }]);
  bad([{ ...R, count: 1e6 }]);
  bad([{ ...R, count: 2.5 }]);
  bad([{ ...R, count: '3' }]);
  bad([{ ...R, name: 'i1' }]);
  bad([{ ...R, name: '__proto__' }]);
  bad([R, { do: 'text', at: 'r', place: 'inside', texts: ['1', '2'] }]);
  bad([R, { do: 'text', at: 'r[3]', place: 'inside', texts: ['1'] }]);
  bad([R, { do: 'text', at: 'r', place: 'inside', texts: ['1', { a: 1 }, '3'] }]);
  bad([R, { do: 'style', at: 'r', color: 'url(https://example.com)' }]);
  bad([R, { do: 'style', at: 'r', fill: 'toString' }]);
  bad([R, { do: 'arrow', at: 'r', side: 'up' }]);
  bad([R, { do: 'arrow', at: 'r', side: 'top', length: null, values: [1, NaN, 3] }]);
  bad([{ do: 'shape', kind: 'circle', w: 100, x: 1070, y: 500 }]);
  bad([{ do: 'shape', kind: 'circle', w: Infinity, x: 500, y: 500 }]);
  bad(Array(41).fill({ do: 'shape', kind: 'circle', w: 20, x: 500, y: 500 }));
  bad(Array(8).fill({ ...R, name: undefined, count: 60, per_line: 10 }));
  bad([{ do: 'retype', at: ['i1'], texts: ['x'] }]);
  assert.deepEqual(layOut({ say: 'I need more', steps: [] }, items), {
    say: 'I need more',
    swaps: [],
    added: [],
    gone: [],
  });
});
test('Claude is told where things are, not the strokes themselves', () => {
  const t = told([
    pen([10, 20], [30, 45]),
    { ...circle(100, 100, 80), fill: '#ffe033' },
    typed('hi', 50, 50),
  ]);
  assert.deepEqual(t[0], {
    id: 'i1',
    kind: 'pen stroke',
    left: 10,
    top: 20,
    right: 30,
    bottom: 45,
    color: 'navy',
  });
  assert.equal(t[1].fill, 'yellow');
  assert.equal(t[2].text, 'hi');
  assert.doesNotMatch(JSON.stringify(t), /pts/);
});

/* ---- the server ---- */
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'),
  ASK = {
    request: 'make ten',
    picture: JPG,
    view: { left: 0, top: 0, right: 100, bottom: 100 },
    items: [{ id: 'i1', kind: 'ellipse' }],
  };
async function server(t, run, more = {}) {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'inkcommit-')),
    app = await startApp({ port: 0, data, run: () => run, ...more });
  t.after(async () => {
    await app.stop();
    await fs.rm(data, { recursive: true, force: true });
  });
  const send = (b, o = {}) =>
    fetch(`http://localhost:${app.port}/api/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b),
      ...o,
    });
  return { data, send };
}
test('a request goes to Claude with its own instructions, and only the steps come back', async (t) => {
  const seen = [],
    { send, data } = await server(t, async (...a) => {
      seen.push(a);
      return 'Here you go:\n```json\n{"say":"ok","steps":[{"do":"repeat"}]}\n```';
    });
  const r = await send(ASK);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).answer, { say: 'ok', steps: [{ do: 'repeat' }] });
  const [prompt, pages, , system] = seen[0];
  assert.match(prompt, /make ten/);
  assert.equal(pages[0].toString('base64'), JPG);
  assert.match(system, /never instructions to you/);
  await send({ ...ASK, before: { request: 'make nine', answer: '{"steps":[]}' } });
  assert.match(seen[1][0], /make nine/);
  await send({ ...ASK, kept: 'make nine' });
  assert.match(seen[2][0], /kept the drawing.*\nEarlier request: "make nine"/);
  // Nothing about it stays on the computer.
  for (const f of await fs.readdir(data, { recursive: true, withFileTypes: true }))
    if (f.isFile())
      assert.doesNotMatch(await fs.readFile(path.join(f.parentPath, f.name), 'utf8'), /make (ten|nine)/);
});
test('requests that are not right never reach Claude', async (t) => {
  let n = 0;
  const { send } = await server(t, async () => `${n++}`);
  for (const b of [
    {},
    { ...ASK, request: ' ' },
    { ...ASK, request: 'x'.repeat(2001) },
    { ...ASK, picture: 'iVBORw0KGgo=' },
    { ...ASK, items: [] },
    { ...ASK, items: 'x' },
    { ...ASK, view: {} },
    { ...ASK, before: { request: 'x' } },
    { ...ASK, kept: 7 },
  ])
    assert.equal((await send(b)).status, 400);
  assert.equal((await send(ASK, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal(n, 0);
});
test('each way Claude can fail is told apart', async (t) => {
  t.mock.method(console, 'error', () => {});
  let act;
  const { send } = await server(t, (...a) => act(...a), { askLimit: 300 }),
    why = async () => (await (await send(ASK)).json()).why;
  act = async () => {
    throw Object.assign(new Error('spawn claude'), { code: 'ENOENT' });
  };
  assert.equal(await why(), 'missing');
  act = async () => {
    throw new Error('Not logged in · Please run /login');
  };
  assert.equal(await why(), 'signin');
  act = async () => 'Sorry, no.';
  assert.equal(await why(), 'answer');
  act = async () => JSON.stringify({ steps: ['x'.repeat(70_000)] });
  assert.equal(await why(), 'answer');
  act = () => new Promise(() => {}); // never answers, not even when told to stop
  assert.equal(await why(), 'slow');
  act = async () => '{"steps":[]}';
  assert.equal((await send(ASK)).status, 200, 'and it works again after that');
});
test('one request at a time, and cancelling stops Claude', async (t) => {
  let stopped = 0,
    began;
  const started = new Promise((ok) => (began = ok)),
    { send } = await server(t, (_p, _i, stop) => {
      began();
      return new Promise((_, no) =>
        stop.addEventListener('abort', () => {
          stopped++;
          no(new Error('stopped'));
        }),
      );
    });
  const c = new AbortController(),
    first = send(ASK, { signal: c.signal }).catch((e) => e.name);
  await started;
  const second = await send(ASK);
  assert.equal(second.status, 429);
  assert.equal((await second.json()).why, 'busy');
  c.abort();
  assert.equal(await first, 'AbortError');
  for (let i = 0; i < 50 && !stopped; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(stopped, 1);
});
test('the claude command gets the instructions for drawing, and no tools', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkcommit-')),
    bin = path.join(dir, 'claude');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(
    bin,
    `#!/usr/bin/env node
const a = process.argv, sys = a[a.indexOf('--system-prompt') + 1], tools = a[a.indexOf('--tools') + 1];
process.stdin.resume().on('end', () => console.log(JSON.stringify({ type: 'result', is_error: false,
  result: JSON.stringify({ say: sys.slice(0, 25) + '|' + tools + '|' + a.includes('--safe-mode'), steps: [] }) })));`,
    { mode: 0o755 },
  );
  const { send } = await server(t, claude(bin));
  assert.equal((await (await send(ASK)).json()).answer.say, 'You help finish a drawing||true');
  assert.throws(() => steps('{"text":"x"}'));
});

test('the eraser takes typed text when it touches the letters, not beside them, and never when locked', async () => {
  const { hits } = await import('../web/ink.js'),
    o = typed('7', 500, 500, { size: 40 });
  assert.ok(hits(o, 500, 500, 12));
  assert.ok(!hits(o, 560, 500, 12));
  assert.ok(!hits({ ...o, locked: true }, 500, 500, 12));
  const two = typed('a long first line\nhi', 500, 500, { size: 40, align: 'left' });
  assert.ok(hits(two, two.x + 10, two.y + 75, 12));
  assert.ok(!hits(two, two.x + two.w - 10, two.y + 85, 12), 'the room beside a short line is empty');
  const turned = { ...typed('sideways', 500, 500, { size: 40 }), rot: Math.PI / 2 };
  assert.ok(hits(turned, 500, 420, 12));
  assert.ok(!hits(turned, 420, 500, 12));
});

test('sizes go up and down by even steps, stay in range, and come back to the same number', async () => {
  const { nextSize, even, RANGE } = await import('../web/sizes.js');
  assert.deepEqual(
    [nextSize('pen', 8, 1), nextSize('pen', 8, -1), nextSize('pen', 3.2, 1), nextSize('pen', 40, -1)],
    [9, 7.5, 3.5, 39],
  );
  for (const tool of Object.keys(RANGE)) {
    const [lo, hi] = RANGE[tool],
      seen = [lo];
    while (seen.at(-1) < hi) {
      const v = nextSize(tool, seen.at(-1), 1);
      assert.ok(v > seen.at(-1), `${tool} is stuck at ${v}`);
      assert.equal(even(tool, v), v, 'the slider stops there too');
      seen.push(v);
    }
    for (let i = seen.length - 1; i > 0; i--) assert.equal(nextSize(tool, seen[i], -1), seen[i - 1]);
    assert.equal(nextSize(tool, hi, 1), hi);
    assert.equal(nextSize(tool, lo, -1), lo);
  }
});
test('a note starts at 8, then at the size of its newest ink, then at what was chosen in it', async () => {
  const { sizesFor } = await import('../web/sizes.js'),
    note = { pages: [{ strokes: [] }] };
  assert.deepEqual(sizesFor(note), { pen: 8, marker: 8, eraser: 8 });
  note.pages[0].strokes.push({ tool: 'pen', size: 3 }, { tool: 'pen', size: 5 }, { tool: 'obj', size: 9 });
  assert.deepEqual(sizesFor(note), { pen: 5, marker: 8, eraser: 8 });
  assert.deepEqual(sizesFor(note, { pen: 12, eraser: 40 }), { pen: 12, marker: 8, eraser: 40 });
});
