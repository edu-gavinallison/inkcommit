// Several things picked at once: which ones a loop caught, moving them together, and evenly spaced copies.
import { dragged, frame, isObj, onInk, parts } from './objects.js';

const tenth = (v) => Math.round(v * 10) / 10;
/** The edges of what was drawn, without the room `reach` leaves around it: left, top, right, bottom. */
export function bounds(s) {
  if (isObj(s)) return frame(s);
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < s.pts.length; i += 3) {
    b[0] = Math.min(b[0], s.pts[i]);
    b[1] = Math.min(b[1], s.pts[i + 1]);
    b[2] = Math.max(b[2], s.pts[i]);
    b[3] = Math.max(b[3], s.pts[i + 1]);
  }
  return b;
}
export const union = (list) =>
  list.reduce(
    (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
export const around = (items) => union(items.map(bounds));

/** The same thing somewhere else. A pen stroke keeps its shape and pressure exactly. */
export const shifted = (s, dx, dy) =>
  isObj(s)
    ? dragged(s, 'move', [0, 0], [dx, dy])
    : { ...s, pts: s.pts.map((v, i) => (i % 3 === 2 ? v : tenth(v + (i % 3 ? dy : dx)))) };
export function copied(s, dx, dy) {
  const o = loose(shifted(s, dx, dy));
  return isObj(o) ? { ...o, id: crypto.randomUUID(), locked: false } : o;
}

/* ---- a group that stays: everything in it carries the same `g`, ink and objects alike ---- */
const newGroup = () => crypto.randomUUID().slice(0, 8);
export function loose(s) {
  if (!('g' in s)) return s;
  const { g: _, ...rest } = s;
  return rest;
}
export const joined = (items, g = newGroup()) => items.map((s) => ({ ...s, g }));
export const isGroup = (items) => items.length > 1 && !!items[0].g && items.every((s) => s.g === items[0].g);
/** The same things, and everything that is in a group with one of them. */
export function whole(list, items) {
  const some = new Set(items),
    groups = new Set(items.map((s) => s.g).filter(Boolean));
  return list.filter((s) => some.has(s) || (s.g && groups.has(s.g) && !s.locked));
}
/** Copies of several things. What was a group is a new group of its own, not part of the old one. */
export function copies(items, dx, dy) {
  const to = new Map();
  return items.map((s) => {
    const o = copied(s, dx, dy);
    if (!s.g) return o;
    if (!to.has(s.g)) to.set(s.g, newGroup());
    return { ...o, g: to.get(s.g) };
  });
}
/** Is this place on the line of it? */
export function touches(s, x, y, r) {
  if (isObj(s)) return onInk(s, x, y, r);
  const p = s.pts;
  for (let i = 0; i < p.length; i += 3) {
    const j = Math.max(0, i - 3),
      dx = p[i] - p[j],
      dy = p[i + 1] - p[j + 1],
      t = Math.max(0, Math.min(1, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - p[j] - t * dx, y - p[j + 1] - t * dy) <= r + s.size / 2) return true;
  }
  return false;
}

export function within([x, y], loop) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[i],
      [bx, by] = loop[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}
/** Points along what is drawn, close enough together that a long straight side counts for its length. */
function samples(s) {
  if (!isObj(s)) return Array.from({ length: s.pts.length / 3 }, (_, i) => [s.pts[i * 3], s.pts[i * 3 + 1]]);
  if (s.kind === 'text') {
    const [a, b, c, d] = frame(s);
    return [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => [a + (c - a) * t, (b + d) / 2]);
  }
  const out = [];
  for (const { p } of parts(s).lines)
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
  return out;
}
/** What a drawn loop takes in: everything that is mostly inside it. Locked things stay where they are. */
export const caught = (list, loop) =>
  list.filter((s) => {
    if (s.locked) return false;
    const p = samples(s);
    return p.length > 0 && p.filter((q) => within(q, loop)).length > p.length * 0.6;
  });

const MARGIN = 20,
  THIN = 16; // an arrow straight up has no width of its own, but its head needs this much
/** Where the selection starts and ends in one direction, and how much of it each copy has to stay clear of. */
export function extent(items, down) {
  const b = around(items),
    [lo, hi] = down ? [b[1], b[3]] : [b[0], b[2]];
  let size = hi - lo;
  if (items.length === 1 && items[0].kind === 'line') {
    // Slanted lines can stand side by side, closer than their ends are apart.
    const { a, b: z } = items[0],
      d = [Math.abs(z[0] - a[0]), Math.abs(z[1] - a[1])],
      [along, cross] = down ? [d[1], d[0]] : d;
    if (cross * 3 > along) size = Math.min(size, (THIN * Math.hypot(along, cross)) / cross);
  }
  return { lo, hi, size: Math.max(THIN, size) };
}
/** How many fit in a row from where the selection is, at this gap, counting the selection itself. */
export function most(items, down, gap, page) {
  const { hi, size } = extent(items, down);
  return Math.max(1, Math.floor((page[down ? 1 : 0] - MARGIN - hi) / (size + gap) + 1e-6) + 1);
}
/** The gap that makes `count` of them end at the edge of the page. */
export function filling(items, count, down, page) {
  const { hi, size } = extent(items, down);
  return (page[down ? 1 : 0] - MARGIN - hi) / (count - 1) - size;
}
/** The copies only. `count` includes the selection itself. */
export function repeated(items, count, down, gap) {
  const step = extent(items, down).size + gap,
    out = [];
  for (let i = 1; i < count; i++) out.push(...copies(items, down ? 0 : i * step, down ? i * step : 0));
  return out;
}
