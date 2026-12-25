// What Claude may ask for, and the exact layout of it. Claude names things and says what goes where; it never sends a picture or
// code. Everything here is checked, measured and placed by the app. The result is a list of normal objects to look at first.
// It can add things, move what it was shown, and adjust shapes and texts. It can only remove what it drew itself. A pen stroke is
// never redrawn or resized: it can only move, as when ink written in a shape goes along with that shape.
import { isObj, scaled, typed, retyped, wide } from './objects.js';
import { bounds, copied, extent, shifted } from './group.js';

const PW = 1080,
  PH = 1398,
  EDGE = 20,
  MOST = { steps: 40, things: 300, count: 60, text: 300 };
export const INK = {
  navy: '#16213d',
  blue: '#1f5fe0',
  cyan: '#14a8dc',
  red: '#cf3350',
  'light red': '#f4778b',
  green: '#17805a',
  'light green': '#3fbe8c',
};
export const FILLS = {
  yellow: '#ffe033',
  cyan: '#5fd4ff',
  pink: '#ff9ac4',
  blue: '#c9dcff',
  green: '#c4ecd8',
  red: '#ffd0d6',
};
/** The answer can't be used. `say` is for the person, `message` for the log. */
export class Unusable extends Error {
  constructor(message, say = '') {
    super(message);
    this.say = say;
  }
}
const no = (what) => {
  throw new Unusable(what);
};
const nameFor = (table, hex) => Object.keys(table).find((k) => table[k] === hex);

/** What Claude is told about the picked things: a name, a kind and a place for each. No points of any stroke. `mine` is what it
 * drew itself a moment ago. */
export const describe = (items, mine = new Set()) =>
  items.map((s, i) => {
    const b = bounds(s).map(Math.round),
      own = isObj(s);
    return {
      id: `i${i + 1}`,
      kind: !own
        ? s.tool === 'marker'
          ? 'highlighter stroke'
          : 'pen stroke'
        : s.kind === 'poly' && s.v.length === 3
          ? 'triangle'
          : s.kind,
      left: b[0],
      top: b[1],
      right: b[2],
      bottom: b[3],
      ...(s.color ? { color: nameFor(INK, s.color) ?? nameFor(FILLS, s.color) ?? 'other' } : {}),
      ...(own && s.fill ? { fill: nameFor(FILLS, s.fill) ?? 'light' } : {}),
      ...(s.kind === 'text' ? { text: s.o.s } : {}),
      ...(s.kind === 'line' ? { from: s.a.map(Math.round), to: s.b.map(Math.round), ends: s.o.ends } : {}),
      ...(mine.has(s) ? { yours: true } : {}),
    };
  });

/* ---- reading the answer, strictly ---- */
const number = (v, lo, hi, what) =>
    typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
      ? v
      : no(`${what} is ${JSON.stringify(v)}`),
  maybe = (v, f) => (v === undefined || v === null ? undefined : f(v)),
  oneOf = (v, list, what) => (list.includes(v) ? v : no(`${what} is ${JSON.stringify(v)}`)),
  list = (v, max, what) =>
    Array.isArray(v) && v.length > 0 && v.length <= max ? v : no(`${what} is not a list of 1 to ${max}`),
  words = (v, what) => {
    if (typeof v !== 'string' || !v.trim() || v.length > MOST.text) no(`${what} is not a short text`);
    return v
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
      .trim();
  },
  named = (table, v, what) => table[oneOf(v, Object.keys(table), what)],
  spot = (v, what) =>
    Array.isArray(v) && v.length === 2 ? v.map((q) => number(q, 0, PH, what)) : no(`${what} is not a place`);

/** One thing on the page as it will be. `was` is the original when it was there already. */
class Thing {
  constructor(now, was = null) {
    this.now = now;
    this.was = was;
    this.ride = [];
    this.out = {}; // how far arrows stick out on each side
  }
  get box() {
    return bounds(this.now);
  }
  get pen() {
    return !isObj(this.now);
  }
  get size() {
    const b = this.box;
    return [b[2] - b[0], b[3] - b[1]];
  }
  get mid() {
    const b = this.box;
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  }
  to([x, y]) {
    const [cx, cy] = this.mid,
      d = [x - cx, y - cy];
    if (Math.abs(d[0]) < 0.05 && Math.abs(d[1]) < 0.05) return;
    for (const t of [this, ...this.ride]) t.now = shifted(t.now, ...d);
  }
  resize(w, h) {
    const o = this.now,
      [ow, oh] = this.size;
    if (this.pen || (Math.abs(ow - w) < 0.01 && Math.abs(oh - h) < 0.01)) return;
    if ((o.kind === 'ellipse' || o.kind === 'rect') && !o.rot) {
      const [cx, cy] = this.mid;
      this.now = { ...o, x: cx - w / 2, y: cy - h / 2, w, h };
    } else if (o.kind === 'line') this.now = scaled(o, Math.hypot(w, h) / (Math.hypot(ow, oh) || 1));
    else this.now = scaled(o, Math.min(w / (ow || 1), h / (oh || 1)));
  }
}
const SIDES = ['top', 'bottom', 'left', 'right'],
  mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/**
 * Turns an answer into a change to the page: { say, swaps: [[was, now]], added, gone }. Throws Unusable when any part of it isn't
 * right, so half an answer is never drawn. `items` are the picked things, in the order describe() gave them, and `mine` those that
 * Claude drew itself and may take away again.
 */
export function layOut(answer, items, mine = new Set()) {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) no('The answer is not an object');
  const say = typeof answer.say === 'string' ? answer.say.replace(/\s+/g, ' ').trim().slice(0, 240) : '',
    steps = answer.steps;
  if (!Array.isArray(steps) || steps.length > MOST.steps) no('steps is not a list, or too long');
  const old = items.map((s) => new Thing(s, s)),
    fresh = [],
    names = new Map(old.map((t, i) => [`i${i + 1}`, [t]]));
  const add = (o) => {
    if (fresh.length >= MOST.things) no('Too many things');
    const t = new Thing(o);
    fresh.push(t);
    return t;
  };
  const call = (name, things) => {
    if (name === undefined) return;
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,30}$/i.test(name) || names.has(name))
      no(`The name ${name}`);
    names.set(name, things);
  };
  /** "row" is all of them, "row[2]" one, "row[3-9]" a stretch. */
  const find = (ref, what) => {
    const m = typeof ref === 'string' && /^([a-z]\w*)(?:\[(\d+)(?:-(\d+))?\])?$/i.exec(ref.trim()),
      all = m && names.get(m[1]);
    if (!all) no(`${what} points at ${JSON.stringify(ref)}`);
    if (m[2] === undefined) return all;
    const from = +m[2],
      to = m[3] === undefined ? from : +m[3];
    if (from > to || to >= all.length) no(`${what} points past the end: ${ref}`);
    return all.slice(from, to + 1);
  };
  const there = (things) => (things.some((t) => t.gone) ? no('It uses something it removed') : things);
  const targets = (v, what) =>
    there(Array.isArray(v) ? list(v, MOST.things, what).flatMap((r) => find(r, what)) : find(v, what));
  const perTarget = (v, at, what) =>
    list(v, MOST.things, what).length === at.length
      ? v
      : no(`${what} has ${v.length} for ${at.length} places`);
  const line = (a, b, color, ends = 'one', name = 'Arrow') =>
    add({ tool: 'obj', id: crypto.randomUUID(), kind: 'line', name, color, size: 3, o: { ends }, a, b });

  const DO = {
    remove(s) {
      for (const t of targets(s.at, 'at')) {
        if (!mine.has(t.was))
          throw new Unusable(
            'Remove something of the writer',
            'Claude can only remove what it drew itself, not what you drew.',
          );
        t.gone = true;
      }
    },
    move(s) {
      const by = list(s.by, 2, 'by').map((v) => number(v, -PH, PH, 'by'));
      if (by.length !== 2) no('by is not two numbers');
      for (const t of new Set(targets(s.at, 'at'))) t.now = shifted(t.now, ...by);
    },
    resize(s) {
      const k = number(s.times, 0.1, 10, 'times');
      for (const t of new Set(targets(s.at, 'at'))) {
        if (t.pen)
          throw new Unusable(
            'Resize a pen stroke',
            'Claude tried to resize your own pen strokes, so nothing was changed.',
          );
        t.now = scaled(t.now, k);
      }
    },
    repeat(s) {
      const start = targets(s.start, 'start'),
        count = number(s.count, start.length, MOST.count, 'count'),
        down = oneOf(s.dir ?? 'across', ['across', 'down'], 'dir') === 'down',
        per = maybe(s.per_line, (v) => number(v, 1, MOST.count, 'per_line')) ?? count,
        gap = maybe(s.gap, (v) => number(v, 0, 600, 'gap'));
      if (!Number.isInteger(count) || !Number.isInteger(per)) no('count is not whole');
      if (new Set(start).size !== start.length) no('start names one thing twice');
      // Writing in a shape belongs to it: it moves along when its shape does.
      for (const t of start) {
        const b = t.box;
        t.ride = old.filter((o) => {
          if (o.gone || start.includes(o)) return false;
          const [x, y] = o.mid;
          return x > b[0] && x < b[2] && y > b[1] && y < b[3];
        });
      }
      const stiff = start.some((t) => t.pen || t.ride.some((r) => r.pen)), // ink is never made bigger or smaller
        sizes = start.map((t) => t.size),
        pens = start.some((t) => t.pen);
      let w = pens ? Math.max(...sizes.map((q) => q[0])) : mean(sizes.map((q) => q[0])),
        h = pens ? Math.max(...sizes.map((q) => q[1])) : mean(sizes.map((q) => q[1]));
      const n = Math.min(per, count),
        lines = Math.ceil(count / per),
        [along, end] = down ? [h, PH] : [w, PW],
        // Arrows side by side need far less room than a shape as long as they are.
        clear = start.every((t) => t.now.kind === 'line')
          ? Math.max(...start.map((t) => extent([t.now], down).size))
          : along,
        k = down ? 1 : 0,
        mids = start.map((t) => t.mid),
        lead = Math.min(n, start.length),
        drawn = lead > 1 ? (mids[lead - 1][k] - mids[0][k]) / (lead - 1) : 0;
      let step =
          gap !== undefined ? clear + gap : drawn > clear * 1.05 ? drawn : clear * (clear < along ? 2 : 1.35),
        first = start[0].box[k],
        small = 1;
      const room = end - 2 * EDGE;
      if (first + (n - 1) * step + along > end - EDGE) {
        first = Math.max(EDGE, end - EDGE - (n - 1) * step - along);
        if ((n - 1) * step + along > room) {
          step = Math.max(clear * 1.1, (room - along) / Math.max(1, n - 1));
          small = Math.min(1, room / ((n - 1) * step + along));
          if (small < 0.999 && (stiff || small < 0.3))
            throw new Unusable(
              'It does not fit',
              `${n} of these don’t fit ${down ? 'down' : 'across'} the page at this size. Draw them smaller, or ask for more than one line.`,
            );
        }
      }
      w *= small;
      h *= small;
      step *= small;
      const other = 1 - k,
        across = (down ? w : h) + Math.max(step - clear, 0),
        base = mean(mids.slice(0, lead).map((q) => q[other])),
        at = (i) => {
          const a = first + (down ? h : w) / 2 + (i % per) * step,
            b = base + Math.floor(i / per) * across;
          return down ? [b, a] : [a, b];
        };
      if (lines > 1 && base + (lines - 1) * across > (down ? PW : PH)) no('Too many lines');
      const all = start.slice();
      start.forEach((t, i) => {
        if (!pens) t.resize(w, h);
        if (small < 1) for (const q of t.ride) q.now = scaled(q.now, small);
        t.to(at(i));
      });
      for (let i = start.length; i < count; i++) {
        const t = add(copied(start[0].now, 0, 0));
        t.to(at(i));
        all.push(t);
      }
      call(s.name, all);
    },
    shape(s) {
      const kind = oneOf(s.kind, ['circle', 'ellipse', 'box', 'triangle'], 'kind'),
        w = number(s.w, 8, PW, 'w'),
        h = kind === 'circle' ? w : number(s.h, 8, PH, 'h');
      let x, y;
      if (s.next_to !== undefined) {
        const [t, ...more] = targets(s.next_to, 'next_to'),
          side = oneOf(s.side, SIDES, 'side'),
          gap = maybe(s.gap, (v) => number(v, 0, 800, 'gap')) ?? 40,
          b = t.box;
        if (more.length) no('next_to is more than one thing');
        [x, y] = t.mid;
        if (side === 'right') x = b[2] + gap + w / 2;
        if (side === 'left') x = b[0] - gap - w / 2;
        if (side === 'bottom') y = b[3] + gap + h / 2;
        if (side === 'top') y = b[1] - gap - h / 2;
      } else {
        x = number(s.x, 0, PW, 'x');
        y = number(s.y, 0, PH, 'y');
      }
      const base = {
          tool: 'obj',
          id: crypto.randomUUID(),
          name: { circle: 'Circle', ellipse: 'Circle', box: 'Box', triangle: 'Triangle' }[kind],
          color: maybe(s.color, (v) => named(INK, v, 'color')) ?? INK.navy,
          size: 3,
          ...(s.fill === undefined || s.fill === 'none' ? {} : { fill: named(FILLS, s.fill, 'fill') }),
          o: {},
        },
        o =
          kind === 'triangle'
            ? {
                ...base,
                kind: 'poly',
                v: [
                  [x, y - h / 2],
                  [x + w / 2, y + h / 2],
                  [x - w / 2, y + h / 2],
                ],
              }
            : {
                ...base,
                kind: kind === 'box' ? 'rect' : 'ellipse',
                x: x - w / 2,
                y: y - h / 2,
                w,
                h,
                rot: 0,
              };
      call(s.name, [add(o)]);
    },
    style(s) {
      const change = {
        ...maybe(s.color, (v) => ({ color: named(INK, v, 'color') })),
        ...maybe(s.fill, (v) => ({ fill: v === 'none' ? false : named(FILLS, v, 'fill') })),
        ...maybe(s.dashed, (v) => ({ dash: oneOf(v, [true, false], 'dashed') })),
      };
      for (const t of targets(s.at, 'at')) {
        if (t.pen)
          throw new Unusable(
            'Style on a pen stroke',
            'Claude tried to change your own pen strokes, so nothing was drawn.',
          );
        if (t.now.kind !== 'image') t.now = { ...t.now, ...change };
      }
    },
    arrow(s) {
      const at = targets(s.at, 'at'),
        side = oneOf(s.side, SIDES, 'side'),
        away = oneOf(s.points ?? 'away', ['away', 'toward'], 'points') === 'away',
        color = maybe(s.color, (v) => named(INK, v, 'color')) ?? INK.navy,
        longest = maybe(s.longest, (v) => number(v, 20, 400, 'longest')) ?? 110,
        values = maybe(s.values, (v) =>
          perTarget(v, at, 'values').map((q) => Math.abs(number(q, -1e9, 1e9, 'values'))),
        ),
        top = Math.max(...(values ?? [0])),
        same = maybe(s.length, (v) => number(v, 10, 600, 'length')) ?? 60,
        [ux, uy] = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[side];
      at.forEach((t, i) => {
        const b = t.box,
          [mx, my] = t.mid,
          long = values ? 20 + (longest - 20) * (top ? values[i] / top : 0) : same,
          x = side === 'left' ? b[0] : side === 'right' ? b[2] : mx,
          y = side === 'top' ? b[1] : side === 'bottom' ? b[3] : my,
          near = [x + ux * 4, y + uy * 4],
          far = [near[0] + ux * long, near[1] + uy * long];
        line(...(away ? [near, far] : [far, near]), color);
        t.out[side] = Math.max(t.out[side] ?? 0, long + 4);
      });
    },
    connect(s) {
      const end = (v, what) => {
          if (Array.isArray(v)) return { mid: spot(v, what), box: null };
          const [t, ...more] = there(find(v, what));
          return more.length
            ? no(`${what} is more than one thing`)
            : { mid: t.mid, box: t.box, round: t.now.kind === 'ellipse' };
        },
        a = end(s.from, 'from'),
        b = end(s.to, 'to'),
        d = Math.hypot(b.mid[0] - a.mid[0], b.mid[1] - a.mid[1]);
      if (d < 12) no('connect goes nowhere');
      const u = [(b.mid[0] - a.mid[0]) / d, (b.mid[1] - a.mid[1]) / d],
        out = ({ box, round }) => {
          if (!box) return 0;
          const rx = (box[2] - box[0]) / 2 || 1,
            ry = (box[3] - box[1]) / 2 || 1;
          return (
            4 +
            (round
              ? 1 / Math.hypot(u[0] / rx, u[1] / ry)
              : 1 / Math.max(Math.abs(u[0]) / rx, Math.abs(u[1]) / ry))
          );
        },
        p = out(a),
        q = out(b);
      if (p + q > d - 8) no('connect has no room');
      const ends = oneOf(s.ends ?? 'one', ['none', 'one', 'both'], 'ends');
      line(
        [a.mid[0] + u[0] * p, a.mid[1] + u[1] * p],
        [b.mid[0] - u[0] * q, b.mid[1] - u[1] * q],
        maybe(s.color, (v) => named(INK, v, 'color')) ?? INK.navy,
        ends,
        ends === 'none' ? 'Line' : 'Arrow',
      );
    },
    text(s) {
      const color = maybe(s.color, (v) => named(INK, v, 'color')) ?? INK.navy,
        size = maybe(s.size, (v) => number(v, 8, 160, 'size'));
      if (s.at === undefined) {
        const t = words(list(s.texts, 1, 'texts')[0], 'text');
        add(typed(t, number(s.x, 0, PW, 'x'), number(s.y, 0, PH, 'y'), { size: size ?? 28, color }));
        return;
      }
      const at = targets(s.at, 'at'),
        texts = perTarget(s.texts, at, 'texts').map((v) => words(v, 'text')),
        place = oneOf(s.place, ['inside', ...SIDES], 'place'),
        tall = (t) => t.split('\n').length * 1.25,
        broad = (t) => Math.max(...t.split('\n').map((l) => wide(l, 1)));
      // All texts of one step have the same size, and it fits the tightest place.
      const fit = Math.min(
          ...at.map((t, i) => {
            const [w, h] = t.size,
              round = t.now.kind !== 'rect';
            return place === 'inside'
              ? Math.min(
                  (w * (round ? 0.72 : 0.88)) / broad(texts[i]),
                  (h * (round ? 0.6 : 0.8)) / tall(texts[i]),
                )
              : at.length > 1 && (place === 'top' || place === 'bottom')
                ? Math.max(w * 1.15, 24) / broad(texts[i])
                : Infinity;
          }),
        ),
        letters = Math.min(fit, size ?? (place === 'inside' ? 34 : 26));
      if (letters < 6)
        throw new Unusable(
          'Text too small',
          'The text doesn’t fit in these shapes. Make them bigger, or ask for shorter text.',
        );
      const level = (t, side) => {
        // labels in one row share a line, past the longest arrow
        const row = at.filter((q) => Math.abs(q.mid[1] - t.mid[1]) < t.size[1] / 2 + 1);
        return side === 'bottom'
          ? Math.max(...row.map((q) => q.box[3] + (q.out.bottom ?? 0)))
          : Math.min(...row.map((q) => q.box[1] - (q.out.top ?? 0)));
      };
      at.forEach((t, i) => {
        const [x, y] = t.mid,
          o = typed(texts[i], x, y, { size: letters, color }),
          b = t.box,
          dx =
            place === 'left'
              ? b[0] - (t.out.left ?? 0) - 10 - o.w / 2 - x
              : place === 'right'
                ? b[2] + (t.out.right ?? 0) + 10 + o.w / 2 - x
                : 0,
          dy =
            place === 'top' || place === 'bottom'
              ? level(t, place) + (place === 'top' ? -1 : 1) * (8 + o.h / 2) - y
              : 0;
        add(shifted(o, dx, dy));
      });
    },
    retype(s) {
      const at = targets(s.at, 'at'),
        texts = perTarget(s.texts, at, 'texts');
      at.forEach((t, i) => {
        if (t.now.kind !== 'text') no('retype on something else than text');
        t.now = retyped(t.now, words(texts[i], 'text'));
      });
    },
  };
  // What goes is gone before the rest. Shapes first, then what hangs on them, and text last, so a label can stay clear of an arrow.
  const TURN = {
    remove: -1,
    move: 0,
    resize: 0,
    repeat: 0,
    shape: 0,
    retype: 0,
    style: 1,
    arrow: 2,
    connect: 2,
    text: 3,
  };
  for (const s of steps)
    if (!s || typeof s !== 'object' || !Object.hasOwn(TURN, s.do)) no(`A step does ${JSON.stringify(s?.do)}`);
  for (const turn of [-1, 0, 1, 2, 3]) for (const s of steps) if (TURN[s.do] === turn) DO[s.do](s);

  const gone = old.filter((t) => t.gone).map((t) => t.was),
    swaps = old.filter((t) => !t.gone && t.now !== t.was).map((t) => [t.was, t.now]),
    added = fresh.map((t) => t.now);
  for (const s of [...swaps.map((p) => p[1]), ...added]) {
    const b = bounds(s);
    if (!b.every(Number.isFinite)) no('Something has no place');
    if (b[0] < 0 || b[1] < 0 || b[2] > PW || b[3] > PH)
      throw new Unusable(
        'Off the page',
        'The result would run off the page. Ask for something smaller, or move the drawing first.',
      );
  }
  return { say, swaps, added, gone };
}
