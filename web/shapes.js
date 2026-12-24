// Turns a rough stroke into a clean shape, or returns null when it doesn't look like one. Points are flat: x, y, pressure.
const hyp = Math.hypot,
  TAU = Math.PI * 2;
const xy = (pts) => {
  const o = [];
  for (let i = 0; i < pts.length; i += 3) o.push([pts[i], pts[i + 1]]);
  return o;
};
const len = (p) => p.reduce((s, q, i) => (i ? s + hyp(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
const toSeg = ([x, y], [ax, ay], [bx, by]) => {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return hyp(x - ax - t * dx, y - ay - t * dy);
};

/** The same path as n points, evenly spaced. */
function even(p, n) {
  const step = len(p) / (n - 1),
    out = [p[0]];
  let need = step,
    a = p[0];
  for (let i = 1; i < p.length; i++) {
    let d = hyp(p[i][0] - a[0], p[i][1] - a[1]);
    while (d >= need && d > 0) {
      const t = need / d;
      a = [a[0] + (p[i][0] - a[0]) * t, a[1] + (p[i][1] - a[1]) * t];
      out.push(a);
      d -= need;
      need = step;
    }
    need -= d;
    a = p[i];
  }
  while (out.length < n) out.push(p.at(-1));
  return out.slice(0, n);
}
const spread = (p, dist) => p.reduce((s, q) => s + dist(q), 0) / p.length;

/** The n points that matter most on a closed loop: drop the flattest corner again and again. */
function corners(loop, n) {
  const p = loop.slice(),
    area = (i) => {
      const a = p.at(i - 1),
        b = p[i],
        c = p[(i + 1) % p.length];
      return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
    };
  while (p.length > n) {
    let k = 0,
      best = Infinity;
    for (let i = 0; i < p.length; i++) {
      const v = area(i);
      if (v < best) {
        best = v;
        k = i;
      }
    }
    p.splice(k, 1);
  }
  return p;
}
const polyError = (loop, c) =>
  spread(loop, (q) => Math.min(...c.map((a, i) => toSeg(q, a, c[(i + 1) % c.length]))));

function ellipse(loop) {
  const m = [0, 1].map((k) => spread(loop, (q) => q[k]));
  let xx = 0,
    yy = 0,
    both = 0;
  for (const [x, y] of loop) {
    xx += (x - m[0]) ** 2;
    yy += (y - m[1]) ** 2;
    both += (x - m[0]) * (y - m[1]);
  }
  const fit = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a),
      r = loop.map(([x, y]) => [x * c + y * s, y * c - x * s]);
    const [x0, x1, y0, y1] = [
      Math.min(...r.map((q) => q[0])),
      Math.max(...r.map((q) => q[0])),
      Math.min(...r.map((q) => q[1])),
      Math.max(...r.map((q) => q[1])),
    ];
    const rx = (x1 - x0) / 2 || 1,
      ry = (y1 - y0) / 2 || 1,
      u = (x0 + x1) / 2,
      v = (y0 + y1) / 2;
    return {
      rx,
      ry,
      a,
      cx: u * c - v * s,
      cy: u * s + v * c,
      error: spread(r, ([x, y]) => Math.abs(hyp((x - u) / rx, (y - v) / ry) - 1) * Math.min(rx, ry)),
    };
  };
  const flat = fit(0),
    turned = fit(Math.atan2(2 * both, xx - yy) / 2);
  const e = turned.error < flat.error * 0.7 ? turned : flat;
  if (e.rx / e.ry > 0.84 && e.rx / e.ry < 1.19) {
    e.rx = e.ry = (e.rx + e.ry) / 2;
    e.a = 0;
  }
  return e;
}

/** The hand trembles while it holds still. Those points say where the stroke ended, nothing about its shape. */
function steady(p) {
  const near = 12,
    last = p.at(-1);
  let i = p.length - 1;
  while (i > 0 && hyp(p[i][0] - last[0], p[i][1] - last[1]) < near) i--;
  const rest = p.slice(i + 1),
    end = [0, 1].map((k) => spread(rest, (q) => q[k])),
    out = [p[0]];
  for (const q of p.slice(1, i + 1)) if (hyp(q[0] - out.at(-1)[0], q[1] - out.at(-1)[1]) >= 4) out.push(q);
  return [...out, end];
}
const snap = (angle, step, within = Infinity) => {
  const near = Math.round(angle / step) * step;
  return Math.abs(angle - near) <= within ? near : angle;
};
/** A line's end, pulled level, upright or to 45° when it's already close. */
export function straight(a, b, within = 0.06) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
    to = snap(angle, Math.PI / 4, within),
    d = hyp(b[0] - a[0], b[1] - a[1]);
  return to === angle ? b : [a[0] + d * Math.cos(to), a[1] + d * Math.sin(to)];
}
/** Equal sides, equal angles. */
export const regular = (cx, cy, r, n, turn = -Math.PI / 2) =>
  Array.from({ length: n }, (_, i) => [
    cx + r * Math.cos(turn + (i * TAU) / n),
    cy + r * Math.sin(turn + (i * TAU) / n),
  ]);

/** One way along, close to straight. Judged on averages of a dozen stretches, never on length: a trembling hand, or points
 *  the browser hands over twice, add length to a line without making it any less straight. */
function isLine(p, a, b) {
  const d = hyp(b[0] - a[0], b[1] - a[1]),
    ux = (b[0] - a[0]) / d,
    uy = (b[1] - a[1]) / d,
    n = Math.min(12, p.length);
  let far = -Infinity;
  for (let i = 0; i < n; i++) {
    const part = p.slice(Math.floor((i * p.length) / n), Math.floor(((i + 1) * p.length) / n)),
      x = spread(part, (q) => q[0]) - a[0],
      y = spread(part, (q) => q[1]) - a[1],
      along = x * ux + y * uy;
    if (
      Math.abs(x * uy - y * ux) > d * 0.11 + 4 ||
      along < far - d * 0.08 ||
      along < -d * 0.1 ||
      along > d * 1.1
    )
      return false;
    far = Math.max(far, along);
  }
  // Loops and joined-up writing average out to a line too, but they keep swinging from side to side.
  const side = p.map((q) => (q[0] - a[0]) * uy - (q[1] - a[1]) * ux),
    means = (k) =>
      Array.from({ length: k }, (_, i) =>
        side.slice(Math.floor((i * p.length) / k), Math.floor(((i + 1) * p.length) / k)),
      ).map((t) => ({ t, m: spread(t, (q) => q) }));
  const off = Math.sqrt(
      spread(
        means(n).flatMap(({ t, m }) => t.map((q) => (q - m) ** 2)),
        (q) => q,
      ),
    ),
    fine = means(Math.min(24, p.length));
  let swing = 0;
  for (let i = 1; i < fine.length; i++) swing += Math.abs(fine[i].m - fine[i - 1].m);
  return off < d * 0.02 + 4 && swing < d * 0.6 + 12;
}
/** What was drawn, as a perfect shape: a straight line, a circle, a triangle with equal sides or a true box. */
export function recognise(pts) {
  const drawn = xy(pts);
  if (drawn.length < 2) return null;
  const raw = steady(drawn);
  const xs = raw.map((q) => q[0]),
    ys = raw.map((q) => q[1]),
    size = hyp(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    L = len(raw);
  if (size < 24) return null;
  const a = raw[0],
    b = raw.at(-1),
    chord = hyp(b[0] - a[0], b[1] - a[1]),
    path = even(raw, 72);
  if (chord > size * 0.8 && isLine(raw, a, b)) return { kind: 'line', a, b: straight(a, b) };
  if (chord > L * 0.2 || chord > size * 0.45) return null; // a closed shape ends near where it began
  // Closed. A hand often runs past where it began, so cut the overlap at the point nearest the start.
  let end = path.length - 1,
    near = Infinity;
  for (let i = Math.floor(path.length * 0.75); i < path.length; i++) {
    const d = hyp(path[i][0] - a[0], path[i][1] - a[1]);
    if (d < near) {
      near = d;
      end = i;
    }
  }
  const loop = even([...path.slice(0, end + 1), a], 65).slice(0, 64);
  const e = ellipse(loop),
    three = corners(loop, 3),
    four = corners(loop, 4),
    e3 = polyError(loop, three),
    e4 = polyError(loop, four);
  const tri = e3 < e4 * 1.7 + size * 0.006,
    flat = tri ? e3 : e4;
  if (Math.min(e.error, flat) > size * 0.05) return null;
  if (e.error < flat) {
    const d = e.rx + e.ry;
    return { kind: 'ellipse', x: e.cx - d / 2, y: e.cy - d / 2, w: d, h: d, rot: 0 };
  }
  const c = tri ? three : four,
    cx = spread(c, (q) => q[0]),
    cy = spread(c, (q) => q[1]);
  if (tri) {
    // Equal sides, turned the way it was drawn: up, right, down or left when close to one of those.
    let s = 0,
      k = 0;
    for (const [x, y] of c) {
      const t = Math.atan2(y - cy, x - cx) * 3;
      s += Math.sin(t);
      k += Math.cos(t);
    }
    return {
      kind: 'poly',
      v: regular(
        cx,
        cy,
        spread(c, (q) => hyp(q[0] - cx, q[1] - cy)),
        3,
        snap(Math.atan2(s, k) / 3, Math.PI / 6),
      ),
    };
  }
  const side = (i) => {
      const p = c[i % 4],
        q = c[(i + 1) % 4];
      return [q[0] - p[0], q[1] - p[1]];
    },
    [p, q, r, t] = [0, 1, 2, 3].map(side);
  let turn = Math.atan2(p[1] - r[1], p[0] - r[0]),
    w = (hyp(...p) + hyp(...r)) / 2,
    h = (hyp(...q) + hyp(...t)) / 2;
  turn = snap(turn, Math.PI / 4, 0.17);
  while (turn > Math.PI / 4 + 0.001) {
    turn -= Math.PI / 2;
    [w, h] = [h, w];
  }
  while (turn < -Math.PI / 4 + 0.001) {
    turn += Math.PI / 2;
    [w, h] = [h, w];
  }
  if (w / h > 0.8 && w / h < 1.25) w = h = (w + h) / 2;
  return { kind: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, rot: turn + 0 }; // + 0 turns -0 into 0
}
