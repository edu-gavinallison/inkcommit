// Shapes and graphs. Each is a small record of what it is (corners, counts, colour), drawn fresh every time, so it can be
// changed at any point. A change makes a new record; the old one is kept by undo.
import { regular, straight } from './shapes.js';
import { drawImage } from './images.js';
const TAU = Math.PI * 2,
  hyp = Math.hypot,
  clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const isObj = (s) => s.tool === 'obj';
export const SHAPES = ['line', 'ellipse', 'rect', 'poly'];
export const isShape = (o) => SHAPES.includes(o.kind);

/* ---- graphs a curve can be put on, with true values ---- */
export const CURVES = {
  none: ['No curve'],
  line: ['Straight, y = x', (x) => x, { q: 4, nx: 5, ny: 5, sx: 1, sy: 1 }],
  square: ['Parabola, y = x²', (x) => x * x, { q: 2, nx: 3, ny: 5, sx: 1, sy: 2 }],
  sigmoid: ['Sigmoid', (x) => 1 / (1 + Math.exp(-x)), { q: 2, nx: 3, ny: 2, sx: 2, sy: 0.5 }],
  tanh: ['tanh', Math.tanh, { q: 4, nx: 3, ny: 2, sx: 1, sy: 0.5 }],
  relu: ['ReLU', (x) => Math.max(0, x), { q: 2, nx: 5, ny: 5, sx: 1, sy: 1 }],
  bell: [
    'Bell curve',
    (x) => Math.exp((-x * x) / 2) / Math.sqrt(TAU),
    { q: 2, nx: 3, ny: 2, sx: 1, sy: 0.2 },
  ],
  exp: ['Exponential, y = eˣ', Math.exp, { q: 2, nx: 3, ny: 5, sx: 1, sy: 4 }],
  loss: ['Falling loss', (x) => 0.4 + 4.4 * Math.exp(-x), { q: 1, nx: 5, ny: 5, sx: 1, sy: 1 }],
  sin: ['Sine wave', Math.sin, { q: 4, nx: 6, ny: 2, sx: 1, sy: 0.5 }],
};
export const STEPS = [0.1, 0.2, 0.25, 0.5, 1, 2, 3, 4, 5, 10, 20, 25, 50, 100];
const num = (v) => String(+v.toFixed(2)).replace('-', '−');

// Numbers, ticks and arrowheads shrink on a very small graph and grow on a very large one.
const detail = (o) => {
  const s = Math.min(o.w, o.h);
  return s < 220 ? Math.max(0.12, s / 220) : s > 520 ? s / 520 : 1;
};
const head = (size) => 13 + Math.max(0, size - 3) * 2;
/* ---- what each kind is made of, in its own frame from 0,0 to w,h ---- */
const line = (...p) => ({ p }),
  closed = (p, x) => ({ p: [...p, p[0]], closed: true, ...x });
const ring = (cx, cy, rx, ry = rx) => {
  const n = Math.max(32, Math.ceil(Math.max(rx, ry) / 2));
  return closed(
    Array.from({ length: n }, (_, i) => [
      cx + rx * Math.cos((i / n) * TAU),
      cy + ry * Math.sin((i / n) * TAU),
    ]),
  );
};
const tip = ([x1, y1], [x2, y2], h = 13) => {
  h = Math.min(h, hyp(x2 - x1, y2 - y1) * 0.45);
  const a = Math.atan2(y2 - y1, x2 - x1);
  return line(
    [x2 - h * Math.cos(a + 0.5), y2 - h * Math.sin(a + 0.5)],
    [x2, y2],
    [x2 - h * Math.cos(a - 0.5), y2 - h * Math.sin(a - 0.5)],
  );
};
const words = (s, x, y, align = 'center', size = 17) => ({ s, x, y, align, size });

const DRAW = {
  image: ({ w, h }) => ({
    lines: [
      closed([
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]),
    ],
  }), // its edge, to pick it by
  ellipse: ({ w, h }) => ({ lines: [ring(w / 2, h / 2, w / 2, h / 2)] }),
  rect: ({ w, h }) => ({
    lines: [
      closed([
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]),
    ],
  }),
  chart({ w, h, o, size }) {
    const f0 = detail({ w, h }),
      hd = head(size) * f0,
      tk = 6 * f0,
      { q, nx, ny, sx, sy } = o,
      x0 = q === 1 ? 0 : w / 2,
      y0 = q === 4 ? h / 2 : h,
      ux = ((q === 1 ? w : w / 2) - 24 * f0) / nx,
      uy = ((q === 4 ? h / 2 : h) - 24 * f0) / ny,
      lines = [],
      texts = [];
    const xs = [],
      ys = [];
    for (let i = q === 1 ? 1 : -nx; i <= nx; i++) if (i) xs.push(i);
    for (let i = q === 4 ? -ny : 1; i <= ny; i++) if (i) ys.push(i);
    const X = (i) => x0 + i * ux,
      Y = (j) => y0 - j * uy,
      left = q === 1 ? 0 : X(-nx),
      low = q === 4 ? Y(-ny) : y0;
    if (o.grid) {
      for (const i of xs) lines.push({ ...line([X(i), Y(ny)], [X(i), low]), faint: true });
      for (const j of ys) lines.push({ ...line([left, Y(j)], [X(nx), Y(j)]), faint: true });
    }
    const across = [
        [q === 1 ? 0 : 0, y0],
        [w, y0],
      ],
      upward = [
        [x0, q === 4 ? h : h],
        [x0, 0],
      ];
    lines.push(line(...across), tip(...across, hd), line(...upward), tip(...upward, hd));
    if (q !== 1) lines.push(tip(across[1], across[0], hd));
    if (q === 4) lines.push(tip(upward[1], upward[0], hd));
    for (const i of xs) lines.push(line([X(i), y0 - tk], [X(i), y0 + tk]));
    for (const j of ys) lines.push(line([x0 - tk, Y(j)], [x0 + tk, Y(j)]));
    if (o.nums) {
      const wide = Math.max(...xs.map((i) => num(i * sx).length)) * 10 + 8,
        ex = Math.ceil((wide * f0) / ux),
        ey = Math.ceil((22 * f0) / uy),
        t = 17 * f0;
      for (const i of xs) if (i % ex === 0) texts.push(words(num(i * sx), X(i), y0 + 21 * f0, 'center', t));
      for (const j of ys) if (j % ey === 0) texts.push(words(num(j * sy), x0 - 12 * f0, Y(j), 'right', t));
      texts.push(words('0', x0 - 12 * f0, y0 + (q === 1 ? 14 : 19) * f0, 'right', t));
    }
    const f = CURVES[o.curve]?.[1];
    if (f) {
      let run = [];
      const cut = () => {
          if (run.length > 1) lines.push({ p: run, curve: true });
          run = [];
        },
        from = q === 1 ? 0 : -nx,
        top = ny + 0.35,
        bottom = q === 4 ? -top : -0.02;
      for (let i = 0; i <= 160; i++) {
        const x = from + ((nx - from) * i) / 160,
          y = f(x * sx) / sy;
        if (y > top || y < bottom) cut();
        else run.push([X(x), Y(y)]);
      }
      cut();
    }
    return { lines, texts };
  },
  numbers({ w, h, o, size }) {
    const f0 = Math.max(0.12, Math.min(1, w / 320)) * Math.max(1, w / 1000),
      hd = head(size) * f0,
      n = Math.round((o.to - o.from) / o.by),
      u = (w - 56 * f0) / n,
      y = h / 2,
      lines = [line([0, y], [w, y]), tip([0, y], [w, y], hd), tip([w, y], [0, y], hd)],
      texts = [];
    const every = Math.ceil(((Math.max(num(o.from).length, num(o.to).length) * 10 + 8) * f0) / u);
    for (let i = 0; i <= n; i++) {
      const x = 28 * f0 + i * u,
        zero = Math.abs(o.from + i * o.by) < 1e-9,
        k = (zero ? 12 : 7) * f0;
      lines.push(line([x, y - k], [x, y + k]));
      if (o.nums && (zero || i % every === 0))
        texts.push(words(num(o.from + i * o.by), x, y + 26 * f0, 'center', 17 * f0));
    }
    return { lines, texts };
  },
  matrix({ w, h, o }) {
    const { rows, cols, br, fill } = o,
      texts = [],
      e = Math.min(14, w * 0.12),
      cw = (w - e * 2) / cols,
      ch = (h - 12) / rows;
    const side = (x, d) =>
      br === 'bars'
        ? line([x, 0], [x, h])
        : br === 'round'
          ? {
              p: Array.from({ length: 25 }, (_, i) => {
                const t = i / 24;
                return [x + d * e * 1.15 * (2 * t - 1) ** 2, t * h];
              }),
            }
          : line([x + d * e, 0], [x, 0], [x, h], [x + d * e, h]);
    if (fill !== 'empty')
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
          texts.push(
            words(
              fill === 'identity' && r === c ? '1' : '0',
              e + (c + 0.5) * cw,
              6 + (r + 0.5) * ch,
              'center',
              clamp(Math.min(cw, ch) * 0.5, 2, 400),
            ),
          );
    return { lines: [side(0, 1), side(w, -1)], texts };
  },
  table({ w, h, o }) {
    const lines = [
      closed([
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ]),
    ];
    for (let i = 1; i < o.rows; i++)
      lines.push({ ...line([0, (h * i) / o.rows], [w, (h * i) / o.rows]), heavy: o.head && i === 1 });
    for (let i = 1; i < o.cols; i++) lines.push(line([(w * i) / o.cols, 0], [(w * i) / o.cols, h]));
    return { lines };
  },
  network({ w, h, o }) {
    const L = o.layers,
      r = Math.min(30, (h / Math.max(...L)) * 0.36, (w / L.length) * 0.3),
      at = L.map((n, i) =>
        Array.from({ length: n }, (_, j) => [
          L.length === 1 ? w / 2 : r + ((w - 2 * r) * i) / (L.length - 1),
          (h * (j + 0.5)) / n,
        ]),
      ),
      lines = [];
    if (o.links)
      for (let i = 1; i < at.length; i++)
        for (const a of at[i - 1])
          for (const b of at[i]) {
            const d = hyp(b[0] - a[0], b[1] - a[1]),
              u = ((b[0] - a[0]) / d) * r,
              v = ((b[1] - a[1]) / d) * r;
            lines.push({ ...line([a[0] + u, a[1] + v], [b[0] - u, b[1] - v]), thin: true });
          }
    for (const [x, y] of at.flat()) lines.push(ring(x, y, r));
    return { lines };
  },
  checklist({ h, o }) {
    const s = Math.min(30, (h / o.n) * 0.6);
    return {
      lines: Array.from({ length: o.n }, (_, i) => {
        const y = (h * (i + 0.5)) / o.n - s / 2;
        return closed([
          [0, y],
          [s, y],
          [s, y + s],
          [0, y + s],
        ]);
      }),
    };
  },
};
/* ---- typed text. Its box says how big the letters are, so it moves and resizes like everything else. ---- */
const FACE = (size) => `500 ${size}px "Avenir Next", system-ui, sans-serif`,
  LEAD = 1.25;
let ruler;
/** How wide a line of text is. Without a canvas, as in the tests, a fair guess. */
export function wide(s, size) {
  ruler ??= globalThis.document?.createElement('canvas').getContext('2d') ?? {
    measureText: (x) => ({ width: x.length * 56 }),
  };
  ruler.font = FACE(100);
  return (ruler.measureText(s).width * size) / 100;
}
export const letters = (o) => o.h / (o.o.s.split('\n').length * LEAD);
/** Breaks lines that would be wider than `most`, between words where it can. */
export function wrapped(s, size, most) {
  const out = [];
  for (const line of s.split('\n')) {
    let cur = '';
    for (const word of line.split(/(?<=\s)/)) {
      if (cur && wide((cur + word).trimEnd(), size) > most) {
        out.push(cur.trimEnd());
        cur = '';
      }
      cur += word;
      while (cur.length > 1 && wide(cur.trimEnd(), size) > most) {
        let n = cur.length - 1;
        while (n > 1 && wide(cur.slice(0, n), size) > most) n--;
        out.push(cur.slice(0, n));
        cur = cur.slice(n);
      }
    }
    out.push(cur.trimEnd());
  }
  return out.join('\n');
}
const sized = (s, size) => {
  const lines = s.split('\n');
  return { w: Math.max(8, ...lines.map((l) => wide(l, size))), h: lines.length * size * LEAD };
};
export function typed(s, x, y, { size = 30, align = 'center', ...look } = {}) {
  const { w, h } = sized(s, size);
  return {
    tool: 'obj',
    id: crypto.randomUUID(),
    kind: 'text',
    name: 'Text',
    color: '#16213d',
    size: 3,
    ...look,
    o: { s, align },
    x: x - w / 2,
    y: y - h / 2,
    w,
    h,
    rot: 0,
  };
}
/** Other words or another letter size. The top left corner stays, or the middle when the text is centred. */
export function retyped(o, s, size = letters(o)) {
  const { w, h } = sized(s, size),
    centred = o.o.align === 'center';
  return {
    ...o,
    o: { ...o.o, s },
    x: centred ? o.x + (o.w - w) / 2 : o.x,
    y: centred ? o.y + (o.h - h) / 2 : o.y,
    w,
    h,
  };
}

const made = new WeakMap();
export function parts(o) {
  if (made.has(o)) return made.get(o);
  let r;
  if (o.kind === 'text') {
    const size = letters(o),
      at = o.o.align === 'center' ? o.x + o.w / 2 : o.x;
    r = {
      lines: [],
      texts: o.o.s
        .split('\n')
        .map((s, i) =>
          words(s, at, o.y + (i + 0.5) * size * LEAD, o.o.align === 'center' ? 'center' : 'left', size),
        ),
    };
  } else if (o.kind === 'line')
    r = {
      lines: [
        line(o.a, o.b),
        ...(o.o.ends === 'one' || o.o.ends === 'both' ? [tip(o.a, o.b, head(o.size) + 2)] : []),
        ...(o.o.ends === 'both' ? [tip(o.b, o.a, head(o.size) + 2)] : []),
      ],
    };
  else if (o.kind === 'poly') r = { lines: [closed(o.v)] };
  else {
    const local = DRAW[o.kind](o),
      c = Math.cos(o.rot || 0),
      s = Math.sin(o.rot || 0),
      m = o.w / 2,
      n = o.h / 2,
      to = ([x, y]) => [o.x + m + (x - m) * c - (y - n) * s, o.y + n + (x - m) * s + (y - n) * c];
    r = {
      lines: local.lines.map((l) => ({ ...l, p: l.p.map(to) })),
      texts: local.texts?.map((t) => {
        const [x, y] = to([t.x, t.y]);
        return { ...t, x, y };
      }),
    };
  }
  made.set(o, r);
  return r;
}
export function drawObject(c, o) {
  if (o.kind === 'image') return drawImage(c, o);
  const { lines, texts = [] } = parts(o),
    size = o.mark ? o.size : o.size * 0.85;
  c.save();
  c.lineCap = o.dash ? 'butt' : 'round';
  c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = o.color;
  for (const l of lines) {
    c.beginPath();
    l.p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (l.closed) c.closePath();
    if (o.fill && l.closed && isShape(o)) {
      // Its own colour, lightly, or a named one like a highlighter: what is written underneath stays readable.
      const own = o.fill === true;
      c.globalAlpha = own ? 0.16 : 1;
      c.fillStyle = own ? o.color : o.fill;
      c.globalCompositeOperation = own ? 'source-over' : 'multiply';
      c.fill();
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = o.color;
    }
    c.globalAlpha = o.mark ? 0.42 : l.faint ? 0.22 : l.thin ? 0.5 : 1;
    c.lineWidth = l.faint ? 1.5 : l.thin ? size * 0.55 : l.heavy ? size * 1.9 : l.curve ? size * 1.3 : size;
    c.strokeStyle = l.curve ? (o.color === '#1f5fe0' ? '#cf3350' : '#1f5fe0') : o.color;
    c.setLineDash(o.dash && !l.faint && !l.curve && l.p.length !== 3 ? [size * 3.5, size * 2.8] : []);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.textBaseline = 'middle';
  for (const t of texts) {
    c.font = FACE(t.size);
    c.textAlign = t.align;
    if (o.kind === 'text') {
      // Capitals and digits are about 0.7 of the letter size, whatever the font. This puts them in the middle.
      c.textBaseline = 'alphabetic';
      c.fillText(t.s, t.x, t.y + t.size * 0.35);
    } else c.fillText(t.s, t.x, t.y);
  }
  c.restore();
}

/* ---- where it is ---- */
const span = (p) => {
  const x = p.map((q) => q[0]),
    y = p.map((q) => q[1]);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
};
export const frame = (o) =>
  o.kind === 'line'
    ? span([o.a, o.b])
    : o.kind === 'poly'
      ? span(o.v)
      : o.rot
        ? span(corners(o))
        : [o.x, o.y, o.x + o.w, o.y + o.h];
export const centre = (o) => {
  if (o.kind === 'poly') return [0, 1].map((k) => o.v.reduce((s, q) => s + q[k], 0) / o.v.length);
  const f = frame(o);
  return [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2];
};
const spin = ([x, y], [cx, cy], a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};
function corners(o, pad = 0) {
  const c = [o.x + o.w / 2, o.y + o.h / 2];
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => spin([c[0] + i * (o.w / 2 + pad), c[1] + j * (o.h / 2 + pad)], c, o.rot || 0));
}
/** Everything it paints, with room for numbers and arrowheads. */
export function reach(o) {
  const f = frame(o),
    m =
      o.size * 2 +
      (o.kind === 'chart' ? 64 * detail(o) : o.kind === 'numbers' ? 64 * Math.max(1, o.w / 1000) : 18);
  return [f[0] - m, f[1] - m, f[2] + m, f[3] + m];
}

export function onInk(o, x, y, r) {
  if (o.kind === 'text') return inside(o, x, y, Math.min(r, 8));
  for (const { p, faint } of parts(o).lines)
    if (!faint)
      for (let i = 1; i < p.length; i++) {
        const [ax, ay] = p[i - 1],
          dx = p[i][0] - ax,
          dy = p[i][1] - ay,
          t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        if (hyp(x - ax - t * dx, y - ay - t * dy) <= r + o.size / 2) return true;
      }
  return false;
}
/** Whether an eraser this big touches the letters. The empty room beside a short line doesn't count. */
export function onLetters(o, x, y, r) {
  if (o.rot) [x, y] = spin([x, y], centre(o), -o.rot);
  const size = letters(o);
  return o.o.s.split('\n').some((s, i) => {
    if (!s.trim()) return false;
    const w = wide(s, size),
      left = o.o.align === 'center' ? o.x + (o.w - w) / 2 : o.x,
      dx = Math.max(left - x, 0, x - left - w),
      dy = Math.max(Math.abs(y - o.y - (i + 0.5) * size * LEAD) - size * 0.4, 0);
    return hyp(dx, dy) <= r;
  });
}
export function inside(o, x, y, pad = 0) {
  if (o.kind === 'line') return onInk(o, x, y, pad + 8);
  if (o.rot) [x, y] = spin([x, y], centre(o), -o.rot);
  const f = o.rot ? [o.x, o.y, o.x + o.w, o.y + o.h] : frame(o);
  return x >= f[0] - pad && x <= f[2] + pad && y >= f[1] - pad && y <= f[3] + pad;
}

/* ---- handles. They sit just outside the shape, so writing on or from its edge never grabs one. u is one screen point. ---- */
const gapOf = (o, u) => Math.max(18 * u, o.kind === 'chart' && o.o.nums ? 42 * detail(o) : 0);
export function handles(o, u) {
  if (o.kind === 'line') {
    const d = hyp(o.b[0] - o.a[0], o.b[1] - o.a[1]) || 1,
      x = (o.b[0] - o.a[0]) / d,
      y = (o.b[1] - o.a[1]) / d,
      g = 26 * u,
      m = centre(o),
      side = x < 0 ? -1 : 1;
    return [
      { id: 'a', at: [o.a[0] - x * g, o.a[1] - y * g] },
      { id: 'b', at: [o.b[0] + x * g, o.b[1] + y * g] },
      { id: 'move', at: [m[0] - y * side * 36 * u, m[1] + x * side * 36 * u] },
    ];
  }
  const pad = o.kind === 'poly' ? 34 * u : gapOf(o, u),
    c = centre(o),
    out = [];
  const box = o.kind === 'poly' ? (([a, b, e, f]) => ({ x: a, y: b, w: e - a, h: f - b }))(frame(o)) : o,
    mid = [box.x + box.w / 2, box.y + box.h / 2],
    rot = o.rot || 0,
    put = (i, j, more = 0) =>
      spin([mid[0] + i * (box.w / 2 + pad), mid[1] + j * (box.h / 2 + pad + more)], mid, rot);
  if (o.kind === 'poly') {
    o.v.forEach((q, i) => {
      const d = hyp(q[0] - c[0], q[1] - c[1]) || 1;
      out.push({
        id: `v${i}`,
        at: [q[0] + ((q[0] - c[0]) / d) * 22 * u, q[1] + ((q[1] - c[1]) / d) * 22 * u],
      });
    });
    out.push({ id: 'se', at: put(1, 1) });
  } else {
    for (const [id, i, j] of [
      ['nw', -1, -1],
      ['ne', 1, -1],
      ['se', 1, 1],
      ['sw', -1, 1],
    ])
      out.push({ id, at: put(i, j) });
    const room = 70 * u;
    const whole = o.kind === 'image' || o.kind === 'text'; // these only grow in proportion
    if (!whole)
      out.push({ id: 'e', at: put(1, 0), bar: rot + Math.PI / 2 }, { id: 's', at: put(0, 1), bar: rot });
    if (!whole && o.h > room) out.push({ id: 'w', at: put(-1, 0), bar: rot + Math.PI / 2 });
    if (!whole && o.w > room) out.push({ id: 'n', at: put(0, -1), bar: rot });
  }
  if (isShape(o) || o.kind === 'image') out.push({ id: 'turn', at: put(0, -1, 34 * u) });
  out.push({ id: 'move', at: put(0, 1, 34 * u) });
  return out;
}
export const outline = (o, u) =>
  o.kind === 'line' ? null : o.kind === 'poly' ? null : corners(o, gapOf(o, u));

/** The object after dragging one handle from `from` to `to`. Corners keep the proportions, sides stretch. */
export function dragged(o, id, from, to, u = 1) {
  const dx = to[0] - from[0],
    dy = to[1] - from[1],
    c = centre(o),
    add = (q) => [q[0] + dx, q[1] + dy];
  if (id === 'move')
    return o.kind === 'line'
      ? { ...o, a: add(o.a), b: add(o.b) }
      : o.kind === 'poly'
        ? { ...o, v: o.v.map(add) }
        : { ...o, x: o.x + dx, y: o.y + dy };
  if (o.kind === 'line')
    return id === 'a'
      ? { ...o, a: straight(o.b, add(o.a), 0.035) }
      : { ...o, b: straight(o.a, add(o.b), 0.035) };
  if (id === 'turn') {
    const q = Math.PI / 12,
      was = Math.atan2(from[1] - c[1], from[0] - c[0]),
      now = Math.atan2(to[1] - c[1], to[0] - c[0]),
      lock = (a) => {
        const n = Math.round(a / q) * q;
        return Math.abs(a - n) < 0.06 ? n : a;
      };
    return o.kind === 'poly'
      ? { ...o, v: o.v.map((p) => spin(p, c, lock(now - was))) }
      : { ...o, rot: lock((o.rot || 0) + now - was) };
  }
  if (id[0] === 'v') {
    const k = +id.slice(1);
    return {
      ...o,
      v: o.v.map((q, i) => {
        if (i !== k) return q;
        const n = add(q);
        for (const other of o.v)
          if (other !== q) for (const a of [0, 1]) if (Math.abs(n[a] - other[a]) < 7 * u) n[a] = other[a];
        return n;
      }),
    };
  }
  if (o.kind === 'poly') {
    const f = frame(o),
      k = Math.max(
        8 / Math.max(f[2] - f[0], f[3] - f[1]),
        hyp(to[0] - f[0], to[1] - f[1]) / hyp(from[0] - f[0], from[1] - f[1]),
      );
    return { ...o, v: o.v.map((q) => [f[0] + (q[0] - f[0]) * k, f[1] + (q[1] - f[1]) * k]) };
  }
  const [lx, ly] = spin([dx, dy], [0, 0], -(o.rot || 0)),
    i = id.includes('e') ? 1 : id.includes('w') ? -1 : 0,
    j = id.includes('s') ? 1 : id.includes('n') ? -1 : 0,
    least = 8;
  let w = o.w + i * lx,
    h = o.h + j * ly;
  if (i && j) {
    const k = Math.max(w / o.w, h / o.h, least / Math.min(o.w, o.h));
    w = o.w * k;
    h = o.h * k;
  }
  w = Math.max(least, w);
  h = Math.max(least, h);
  if (o.kind === 'ellipse' || o.kind === 'rect')
    if (!(i && j) && Math.abs(w - h) < 7 * u) i ? (w = h) : (h = w); // stretching clicks back into a true circle or square
  const shift = spin([(i * (w - o.w)) / 2, (j * (h - o.h)) / 2], [0, 0], o.rot || 0),
    cx = o.x + o.w / 2 + shift[0],
    cy = o.y + o.h / 2 + shift[1];
  return { ...o, x: cx - w / 2, y: cy - h / 2, w, h };
}
export function scaled(o, k) {
  const c = centre(o),
    f = (q) => [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k];
  return o.kind === 'line'
    ? { ...o, a: f(o.a), b: f(o.b) }
    : o.kind === 'poly'
      ? { ...o, v: o.v.map(f) }
      : { ...o, x: c[0] - (o.w * k) / 2, y: c[1] - (o.h * k) / 2, w: o.w * k, h: o.h * k };
}
/** Back to equal sides. */
export function perfect(o) {
  const c = centre(o);
  if (o.kind === 'poly') {
    const r = o.v.reduce((s, q) => s + hyp(q[0] - c[0], q[1] - c[1]), 0) / o.v.length;
    return { ...o, v: regular(c[0], c[1], r, o.v.length) };
  }
  const d = (o.w + o.h) / 2;
  return { ...o, x: c[0] - d / 2, y: c[1] - d / 2, w: d, h: d };
}
export const isPerfect = (o) =>
  o.kind === 'poly'
    ? ((s) => Math.max(...s) - Math.min(...s) < 1)(
        o.v.map((q, i) => hyp(q[0] - o.v.at(i - 1)[0], q[1] - o.v.at(i - 1)[1])),
      )
    : Math.abs(o.w - o.h) < 1;
export function withSides(o, n) {
  const c = centre(o),
    r = o.v.reduce((s, q) => s + hyp(q[0] - c[0], q[1] - c[1]), 0) / o.v.length;
  return { ...o, v: regular(c[0], c[1], r, n, n === 4 ? -Math.PI / 4 : -Math.PI / 2) };
}

/** Change a setting. Things made of cells grow or shrink so each cell keeps its size. */
export function set(o, key, value) {
  const n = { ...o, o: { ...o.o, [key]: value } };
  if (o.kind === 'matrix' || o.kind === 'table') {
    const pad = o.kind === 'matrix' ? [28, 12] : [0, 0];
    if (key === 'cols') n.w = ((o.w - pad[0]) / o.o.cols) * value + pad[0];
    if (key === 'rows') n.h = ((o.h - pad[1]) / o.o.rows) * value + pad[1];
  }
  if (o.kind === 'network' && key === 'layers') n.h = Math.max(o.h, Math.max(...value) * 40); // tall layers get room, so circles stay big enough to write in
  if (o.kind === 'checklist' && key === 'n') n.h = (o.h / o.o.n) * value;
  if (o.kind === 'numbers' && key === 'by') {
    const k = value / o.o.by;
    n.o.from = +(o.o.from * k).toFixed(4);
    n.o.to = +(o.o.to * k).toFixed(4);
  }
  if (key === 'curve' && value !== 'none') Object.assign(n.o, CURVES[value][2]);
  return n;
}

/* ---- the insert list ---- */
const chart = (x, w, h) => [
  'chart',
  { q: 1, nx: 5, ny: 5, sx: 1, sy: 1, nums: true, grid: false, curve: 'none', ...x },
  w,
  h,
];
export const INSERTS = {
  Chart: chart({}, 460, 360),
  'Four quadrants': chart({ q: 4 }, 440, 440),
  Curve: chart({ curve: 'sigmoid', ...CURVES.sigmoid[2] }, 480, 260),
  'Number line': ['numbers', { from: -5, to: 5, by: 1, nums: true }, 600, 40],
  Line: ['line', { ends: 'none' }, 260, 0],
  Matrix: ['matrix', { rows: 3, cols: 3, br: 'square', fill: 'empty' }, 262, 210],
  'Column vector': ['matrix', { rows: 3, cols: 1, br: 'square', fill: 'empty' }, 106, 210],
  Table: ['table', { rows: 4, cols: 3, head: true }, 510, 240],
  'Neural network': ['network', { layers: [3, 4, 1], links: true }, 460, 340],
  Arrow: ['line', { ends: 'one' }, 240, 0],
  Circle: ['ellipse', {}, 180, 180],
  Box: ['rect', {}, 260, 170],
  Triangle: ['poly', {}, 200, 200],
  Checklist: ['checklist', { n: 5 }, 30, 350],
};
export function build(name, x, y, look) {
  const [kind, o, w, h] = INSERTS[name],
    base = { tool: 'obj', id: crypto.randomUUID(), kind, name, size: 3, ...look, o: { ...o } };
  if (kind === 'line') return { ...base, a: [x - w / 2, y], b: [x + w / 2, y] };
  if (kind === 'poly') return { ...base, v: regular(x, y, w / 2, 3) };
  return { ...base, x: x - w / 2, y: y - h / 2, w, h, rot: 0 };
}
/** A template is the object itself, settings, colour, size and all, kept without a place on a page. */
export const asTemplate = (o, name) => ({
  key: crypto.randomUUID(),
  name,
  item: structuredClone({ ...o, locked: false, g: undefined }),
});
export function fromTemplate(t, x, y) {
  const f = frame(t.item);
  return {
    ...structuredClone(dragged(t.item, 'move', [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2], [x, y])),
    id: crypto.randomUUID(),
  };
}
export const shiftBy = (o, d) => ({
  ...dragged(o, 'move', [0, 0], [d, d]),
  id: crypto.randomUUID(),
  g: undefined,
});
