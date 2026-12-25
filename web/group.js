// Several things picked at once: which ones a loop caught, moving them together, and evenly spaced copies.
import { dragged, frame, isObj, parts } from './objects.js';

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
export const copied = (s, dx, dy) =>
  isObj(s) ? { ...shifted(s, dx, dy), id: crypto.randomUUID(), locked: false } : shifted(s, dx, dy);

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

const MARGIN = 20;
/** How many fit in a row from where the selection is, at this gap, counting the selection itself. */
export function most(items, down, gap, page) {
  const b = around(items),
    [lo, hi, end] = down ? [b[1], b[3], page[1]] : [b[0], b[2], page[0]],
    step = hi - lo + gap;
  return step < 1 ? 1 : Math.max(1, Math.floor((end - MARGIN - hi) / step + 1e-6) + 1);
}
/** The gap that makes `count` of them end at the edge of the page. */
export function filling(items, count, down, page) {
  const b = around(items),
    [lo, hi, end] = down ? [b[1], b[3], page[1]] : [b[0], b[2], page[0]];
  return (end - MARGIN - hi) / (count - 1) - (hi - lo);
}
/** The copies only. `count` includes the selection itself. */
export function repeated(items, count, down, gap) {
  const b = around(items),
    step = (down ? b[3] - b[1] : b[2] - b[0]) + gap,
    out = [];
  for (let i = 1; i < count; i++)
    for (const s of items) out.push(copied(s, down ? 0 : i * step, down ? i * step : 0));
  return out;
}
