// The writing surface. Strokes are data (points in page units plus pressure); the canvas is only a view of them.
// Two canvases the size of the screen, however long the note is: `base` holds paper and finished ink, `live` the stroke
// being written. Nothing repaints more than the part that changed.
import { recognise, straight } from './shapes.js';
import {
  isObj,
  isShape,
  drawObject,
  reach,
  onInk,
  onLetters,
  inside,
  handles,
  outline,
  dragged,
  scaled,
  set,
  shiftBy,
} from './objects.js';
import { around, caught, copies, joined, loose, shifted, touches, union, whole } from './group.js';
export const PW = 1080,
  PH = 1398,
  GAP = 18;
const night = globalThis.matchMedia?.('(prefers-color-scheme: dark)'),
  desk = () => (night?.matches ? '#111214' : '#e6e8ec'),
  PAPER = '#fff',
  LINE = '#d3dbe7',
  GRID = '#dfe5ee',
  STEP = 39;

export const newNote = () => ({
  id: crypto.randomUUID(),
  title: '',
  about: '',
  paper: 'lined',
  made: Date.now(),
  changed: Date.now(),
  pages: [{ strokes: [] }],
});
const widthAt = (p, size) => Math.max(0.3, size * (0.45 + 1.1 * p));

/** pts is flat: x, y, pressure, x, y, pressure... */
export function drawStroke(c, s) {
  if (isObj(s)) return drawObject(c, s);
  const { pts, size } = s,
    n = pts.length / 3,
    fine = size < 2 ? 16 : 4;
  if (!n) return;
  c.strokeStyle = c.fillStyle = s.color;
  c.lineCap = c.lineJoin = 'round';
  const x = (i) => pts[i * 3],
    y = (i) => pts[i * 3 + 1];
  const w = s.tool === 'marker' ? () => size : (i) => Math.round(widthAt(pts[i * 3 + 2], size) * fine) / fine;
  if (n === 1) {
    c.beginPath();
    c.arc(x(0), y(0), w(0) / 2, 0, 7);
    c.fill();
    return;
  }
  c.globalAlpha = s.tool === 'marker' ? 0.42 : 1;
  // Curves run between midpoints, so few points still make a round line. Neighbours of equal width share one path.
  let cur = w(0);
  c.beginPath();
  c.lineWidth = cur;
  c.moveTo(x(0), y(0));
  let mx = x(0),
    my = y(0);
  for (let i = 1; i < n; i++) {
    const last = i === n - 1,
      wi = w(i);
    if (wi !== cur) {
      c.stroke();
      c.beginPath();
      c.lineWidth = cur = wi;
      c.moveTo(mx, my);
    }
    mx = last ? x(i) : (x(i) + x(i + 1)) / 2;
    my = last ? y(i) : (y(i) + y(i + 1)) / 2;
    c.quadraticCurveTo(x(i), y(i), mx, my);
  }
  c.stroke();
  c.globalAlpha = 1;
}

export function boxOf(s) {
  let a = Infinity,
    b = Infinity,
    d = -Infinity,
    e = -Infinity;
  for (let i = 0; i < s.pts.length; i += 3) {
    a = Math.min(a, s.pts[i]);
    d = Math.max(d, s.pts[i]);
    b = Math.min(b, s.pts[i + 1]);
    e = Math.max(e, s.pts[i + 1]);
  }
  const m = s.size + 2;
  return [a - m, b - m, d + m, e + m];
}
const boxes = new WeakMap();
const box = (s) => boxes.get(s) ?? (boxes.set(s, isObj(s) ? reach(s) : boxOf(s)), boxes.get(s));
/** Images lie at the bottom, then highlighter, then ink, so you can always write and mark on a picture. */
const depth = (s) => (s.kind === 'image' ? 0 : s.tool === 'marker' || s.mark ? 1 : 2);
export const inOrder = (list) => [0, 1, 2].flatMap((d) => list.filter((s) => depth(s) === d));

export function drawPaper(c, kind, y0 = 0, y1 = PH) {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, PW, PH);
  if (kind === 'blank') return;
  c.strokeStyle = kind === 'grid' ? GRID : LINE;
  c.lineWidth = 1;
  c.beginPath();
  for (let y = STEP * 2; y < PH; y += STEP)
    if (y >= y0 - 2 && y <= y1 + 2) {
      c.moveTo(0, y);
      c.lineTo(PW, y);
    }
  if (kind === 'grid') {
    for (let y = STEP; y < STEP * 2; y += STEP) {
      c.moveTo(0, y);
      c.lineTo(PW, y);
    }
    for (let x = STEP; x < PW; x += STEP) {
      c.moveTo(x, 0);
      c.lineTo(x, PH);
    }
  }
  c.stroke();
}
function drawPage(c, page, kind, y0, y1, x0 = 0, x1 = PW, skip = null) {
  drawPaper(c, kind, y0, y1);
  const seen = page.strokes.filter((s) => {
    if (skip?.has(s)) return false;
    const b = box(s);
    return b[3] >= y0 && b[1] <= y1 && b[2] >= x0 && b[0] <= x1;
  });
  for (const s of inOrder(seen)) drawStroke(c, s);
}
export function thumb(note, width = 420, index = 0) {
  const el = document.createElement('canvas'),
    k = width / PW;
  el.width = width;
  el.height = Math.round(PH * k);
  const c = el.getContext('2d');
  c.scale(k, k);
  drawPage(c, note.pages[index], note.paper, 0, PH);
  return el;
}

const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
export function hits(s, x, y, r) {
  // The eraser rubs out shapes and typed text. Graphs, tables and locked things stay, so rubbing out ink on a chart can't take the chart.
  if (isObj(s))
    return !s.locked && (s.kind === 'text' ? onLetters(s, x, y, r) : isShape(s) && onInk(s, x, y, r));
  const b = box(s),
    q = s.pts,
    reach = r + s.size / 2;
  if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return false;
  if (q.length === 3) return Math.hypot(x - q[0], y - q[1]) <= reach;
  for (let i = 3; i < q.length; i += 3)
    if (segDist(x, y, q[i - 3], q[i - 2], q[i], q[i + 1]) <= reach) return true;
  return false;
}

const FRAME = 14,
  /** The frame around a group, x, y, width, height. u is one screen point. */
  edge = (b, u) => [
    b[0] - FRAME * u,
    b[1] - FRAME * u,
    b[2] - b[0] + 2 * FRAME * u,
    b[3] - b[1] + 2 * FRAME * u,
  ],
  moveAt = (b, u) => [(b[0] + b[2]) / 2, b[3] + 38 * u];
function knob(c) {
  c.lineWidth = 2;
  c.fillStyle = '#1660cf';
  c.beginPath();
  c.arc(0, 0, 14, 0, 7);
  c.fill();
  c.strokeStyle = '#fff';
  c.beginPath();
}
function moveKnob(c) {
  knob(c);
  for (const [i, j] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    c.moveTo(0, 0);
    c.lineTo(i * 8, j * 8);
    c.moveTo(i * 5 - j * 3, j * 5 - i * 3);
    c.lineTo(i * 8, j * 8);
    c.lineTo(i * 5 + j * 3, j * 5 + i * 3);
  }
  c.stroke();
}
const inOrderOf = (list, some) => list.filter((s) => some.includes(s));
const HOLD_MS = 480,
  MIN_ZOOM = 0.28,
  MAX_ZOOM = 4;
export class Ink {
  constructor(
    host,
    {
      onChange = () => {},
      onView = () => {},
      onSelect = () => {},
      onHold = () => {},
      onFinger = () => {},
      onPreview = () => {},
    } = {},
  ) {
    this.onHold = onHold;
    this.onFinger = onFinger;
    this.onPreview = onPreview;
    this.host = host;
    this.onChange = onChange;
    this.onView = onView;
    this.onSelect = onSelect;
    this.sel = null;
    this.group = null; // several things picked with the lasso
    this.ghost = null; // a change that is shown, but not made yet
    this.drag = null;
    this.tool = { tool: 'pen', color: '#16213d', size: 3 };
    this.live = null;
    this.zoom = 1;
    this.sx = 0;
    this.sy = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.stats = {
      strokes: 0,
      points: 0,
      penMs: 0,
      pMin: 1,
      pMax: 0,
      delays: [],
      perEvent: 0,
      events: 0,
      cancelled: 0,
      palms: 0,
      shapes: 0,
      repeats: 0,
      type: '',
    };
    this.base = document.createElement('canvas');
    this.top = document.createElement('canvas');
    this.top.className = 'live';
    host.replaceChildren(this.base, this.top);
    this.b = this.base.getContext('2d', { alpha: false });
    this.t = this.top.getContext('2d');
    this.fingers = new Map();
    this.lastPen = -1e9;
    this.tapped = 0;
    const on = (type, f) => host.addEventListener(type, f, { passive: false });
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('pointercancel', (e) => {
      if (this.live?.id === e.pointerId) this.stats.cancelled++;
      this.up(e);
    });
    // Without this, Scribble swallows the start of quick strokes, and Safari scrolls, selects or zooms.
    for (const t of [
      'touchstart',
      'touchmove',
      'touchend',
      'gesturestart',
      'gesturechange',
      'contextmenu',
      'selectstart',
      'dblclick',
    ])
      on(t, (e) => e.preventDefault());
    on('wheel', (e) => {
      e.preventDefault();
      this.finish();
      if (e.ctrlKey) {
        const r = host.getBoundingClientRect();
        this.zoomAt(this.zoom * Math.exp(-e.deltaY / 120), e.clientX - r.left, e.clientY - r.top);
      } else this.moveTo(this.sx + e.deltaX / this.scale, this.sy + e.deltaY / this.scale);
    });
    this.seen = new ResizeObserver(() => this.resize());
    this.seen.observe(host);
  }
  open(note) {
    this.finish();
    this.select(null);
    this.ghost = null;
    this.note = note;
    this.undoStack = [];
    this.redoStack = [];
    this.sx = this.sy = 0;
    this.zoom = 1;
    this.resize();
  }
  resize() {
    const w = this.host.clientWidth,
      h = this.host.clientHeight;
    if (!w || !h || !this.note) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    for (const c of [this.base, this.top]) {
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * this.dpr);
    }
    this.dirty = null;
    this.look(this.zoom, this.sx, this.sy);
    this.paint();
    this.paintLive();
    this.onView(this);
  }

  /* ---- where the page sits on the screen ---- */
  get height() {
    return this.note.pages.length * (PH + GAP) - GAP;
  }
  get page() {
    return Math.min(
      this.note.pages.length - 1,
      Math.max(0, Math.floor((this.sy + this.h / this.scale / 2) / (PH + GAP))),
    );
  }
  get wholePage() {
    return Math.min(1, (this.h - 24) / PH / (this.w / PW));
  }
  look(zoom, sx, sy) {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    this.scale = (this.w / PW) * this.zoom;
    this.k = this.scale * this.dpr;
    const vw = this.w / this.scale,
      vh = this.h / this.scale,
      edge = this.zoom < 1 ? 12 / this.scale : 0;
    const lo = -edge,
      hi = this.height + Math.max(edge, 90) - vh;
    sx = vw >= PW ? (PW - vw) / 2 : Math.max(0, Math.min(sx, PW - vw));
    sy = this.height + edge * 2 <= vh ? (this.height - vh) / 2 : Math.max(lo, Math.min(sy, Math.max(lo, hi)));
    this.sx = Math.round(sx * this.k) / this.k;
    this.sy = Math.round(sy * this.k) / this.k;
  }
  /** Slides what is already drawn and paints only the strips that came into view. */
  moveTo(x, y) {
    const { sx, sy, k } = this,
      W = this.base.width,
      H = this.base.height;
    this.look(this.zoom, x, y);
    const dx = Math.round((this.sx - sx) * k),
      dy = Math.round((this.sy - sy) * k);
    if (!dx && !dy) return false;
    if (Math.abs(dx) >= W || Math.abs(dy) >= H) this.paint();
    else {
      const c = this.b;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'copy';
      c.drawImage(this.base, -dx, -dy);
      c.globalCompositeOperation = 'source-over';
      if (dy) dy > 0 ? this.paint(H - dy - 1, dy + 1) : this.paint(0, -dy + 1);
      if (dx) dx > 0 ? this.paint(0, H, W - dx - 1, dx + 1) : this.paint(0, H, 0, -dx + 1);
    }
    this.paintLive();
    this.settleSoon();
    this.onView(this);
    return true;
  }
  /** Zoom around a point on the screen. The old picture is stretched at once and redrawn sharp a few times a second. */
  zoomAt(zoom, x, y, px = this.sx + x / this.scale, py = this.sy + y / this.scale) {
    const s = (this.w / PW) * Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    this.look(zoom, px - x / s, py - y / s);
    if (performance.now() - (this.drawn?.at ?? 0) > 90) {
      this.paint();
      this.paintLive();
    } else {
      const d = this.drawn,
        f = `translate(${(d.sx - this.sx) * this.scale}px,${(d.sy - this.sy) * this.scale}px) scale(${this.scale / d.scale})`;
      this.base.style.transform = this.top.style.transform = f;
    }
    this.settleSoon();
    this.onView(this);
  }
  settleSoon() {
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      if (!this.live) {
        this.paint();
        this.paintLive();
      }
    }, 160);
  }
  show(zoom) {
    const i = this.page,
      whole = zoom < 1;
    this.look(
      zoom,
      0,
      whole ? i * (PH + GAP) - (this.h / ((this.w / PW) * zoom) - PH) / 2 : Math.max(this.sy, i * (PH + GAP)),
    );
    this.paint();
    this.paintLive();
    this.onView(this);
  }
  toggleZoom() {
    this.finish();
    this.show(Math.abs(this.zoom - 1) > 0.02 ? 1 : this.wholePage);
  }

  /** Repaint part of the screen, in canvas pixels. */
  paint(y = 0, h = this.base.height, x = 0, w = this.base.width) {
    const c = this.b,
      k = this.k;
    if (w >= this.base.width && h >= this.base.height) {
      this.base.style.transform = this.top.style.transform = '';
      this.drawn = { at: performance.now(), scale: this.scale, sx: this.sx, sy: this.sy };
    }
    y = Math.max(0, Math.floor(y));
    h = Math.ceil(h);
    x = Math.max(0, Math.floor(x));
    w = Math.ceil(w);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = desk();
    c.fillRect(x, y, w, h);
    const from = this.sy + y / k,
      to = from + h / k,
      left = this.sx + x / k;
    this.note.pages.forEach((p, i) => {
      const top = i * (PH + GAP);
      if (top > to || top + PH < from) return;
      c.save();
      c.setTransform(k, 0, 0, k, Math.round(-this.sx * k), Math.round((top - this.sy) * k));
      c.beginPath();
      c.rect(0, 0, PW, PH);
      c.clip();
      drawPage(
        c,
        this.ghost?.sheet === p ? { strokes: this.ghost.list } : p,
        this.note.paper,
        from - top,
        to - top,
        left,
        left + w / k,
        this.drag?.moved ? new Set(this.group?.items ?? [this.sel?.item]) : null,
      );
      c.restore();
    });
    c.restore();
  }
  repaintStroke(pageIndex, s) {
    this.repaintBox(pageIndex, box(s));
  }
  repaintBox(pageIndex, b) {
    const k = this.k,
      top = pageIndex * (PH + GAP) - this.sy;
    this.paint((top + b[1]) * k - 2, (b[3] - b[1]) * k + 5, (b[0] - this.sx) * k - 2, (b[2] - b[0]) * k + 5);
  }

  /* ---- Pencil ---- */
  at(e) {
    const r = this.rect;
    return [(e.clientX - r.left) / this.scale + this.sx, (e.clientY - r.top) / this.scale + this.sy];
  }
  down(e) {
    e.preventDefault();
    this.rect = this.host.getBoundingClientRect();
    const finger = e.pointerType === 'touch';
    // The Pencil draws, fingers move the page. A hand resting while the Pencil is in use does neither.
    if (finger && (this.live || performance.now() - this.lastPen < 350 || Math.max(e.width, e.height) > 90)) {
      this.stats.palms++;
      return;
    }
    if (this.live || (!finger && e.button > 0)) return;
    cancelAnimationFrame(this.glide);
    if (this.drag) return;
    if (this.ghost && !finger) return this.onPreview('busy'); // answer first; fingers can still move the page
    if (this.group && !this.fingers.size && this.grabs(e, finger)) return;
    if (this.sel && !this.sel.item.locked && !this.fingers.size) {
      const [x, y] = this.at(e),
        py = y - this.sel.top,
        u = 1 / this.scale,
        near = (finger ? 30 : 17) * u;
      const best = handles(this.sel.item, u)
        .map((h) => [Math.hypot(h.at[0] - x, h.at[1] - py), h.id])
        .sort((a, b) => a[0] - b[0])[0];
      const id = best[0] < near ? best[1] : finger && inside(this.sel.item, x, py, 10 * u) ? 'move' : null;
      if (id) {
        this.drag = {
          id: e.pointerId,
          handle: id,
          from: [x, py],
          item: this.sel.item,
          moved: false,
          sx: e.clientX,
          sy: e.clientY,
        };
        this.hold(e);
        return;
      }
    }
    const closing = !finger && !!(this.sel ?? this.group);
    if (!finger) this.select(null); // the Pencil writes anywhere that isn't a handle
    if (finger) {
      if (this.fingers.size < 2) this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.grip(e.timeStamp);
      this.moved = this.fingers.size > 1;
      return;
    }
    if (this.drawn.scale !== this.scale) this.paint();
    clearTimeout(this.settle);
    if (this.fingers.size) {
      this.fingers.clear();
      this.stats.palms++;
    }
    this.hold(e);
    const [, y] = this.at(e),
      pageIndex = Math.max(0, Math.min(this.note.pages.length - 1, Math.floor((y + GAP / 2) / (PH + GAP))));
    this.live = {
      id: e.pointerId,
      pageIndex,
      top: pageIndex * (PH + GAP),
      start: e.timeStamp,
      closing,
      gone: [],
      stroke: { ...this.tool, pts: [] },
    };
    this.stats.type = e.pointerType;
    if (this.tool.tool === 'eraser') this.rub(e);
    else {
      this.top.style.opacity = this.tool.tool === 'marker' ? 0.42 : 1;
      this.add(e);
      this.paintLive();
      if (this.tool.tool !== 'lasso') this.watchHold(e);
    }
  }
  hold(e) {
    try {
      this.host.setPointerCapture(e.pointerId);
    } catch {}
  }
  add(e) {
    if (e.timeStamp < this.live.last) {
      this.stats.repeats++;
      return;
    } // Safari can hand over a point it already gave
    this.live.last = e.timeStamp;
    const {
        stroke: { pts },
        top,
      } = this.live,
      [x, y] = this.at(e),
      n = pts.length;
    const raw = e.pointerType === 'pen' ? e.pressure : 0.4;
    if (n && Math.hypot(x - pts[n - 3], y - top - pts[n - 2]) < 0.5) return;
    const p = n ? pts[n - 1] * 0.55 + raw * 0.45 : raw;
    pts.push(Math.round(x * 10) / 10, Math.round((y - top) * 10) / 10, Math.round(p * 100) / 100);
    const s = this.stats;
    s.points++;
    if (raw > 0) s.pMin = Math.min(s.pMin, raw);
    s.pMax = Math.max(s.pMax, raw);
  }
  /** Keep the tip still at the end of a stroke and it becomes a clean line, circle, triangle or box. */
  watchHold(e) {
    const v = this.live,
      h = v.still;
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 5) return;
    clearTimeout(v.timer);
    v.still = { x: e.clientX, y: e.clientY };
    v.timer = setTimeout(() => {
      if (this.live !== v || v.shape) return;
      const q = v.stroke.pts,
        b = boxOf({ pts: q, size: 0 });
      if (Math.hypot(b[2] - b[0], b[3] - b[1]) * this.scale < 14) {
        // held on one spot: pick up what's there
        const found = this.find(q[0], q[1], v.pageIndex, 14);
        if (found) {
          this.live = null;
          this.paintLive();
          this.pick(found, v.pageIndex);
        }
        return;
      }
      const shape = recognise(q);
      this.onHold(shape?.kind ?? null, q);
      if (!shape) return;
      const { color, size, tool } = v.stroke;
      v.shape = {
        tool: 'obj',
        id: crypto.randomUUID(),
        color,
        size,
        o: shape.kind === 'line' ? { ends: 'none' } : {},
        ...(tool === 'marker' ? { mark: true } : {}),
        ...shape,
      };
      v.raw = v.stroke;
      v.grab = q.slice(-3, -1);
      v.guess = [];
      v.stroke = v.shape;
      this.stats.shapes++;
      this.paintLive();
    }, HOLD_MS);
  }
  move(e) {
    e.preventDefault();
    if (this.fingers.has(e.pointerId)) return this.pan(e);
    const g = this.drag;
    if (g?.id === e.pointerId) {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5) return;
      const [x, y] = this.at(e),
        was = g.moved;
      g.moved = true;
      if (this.group) {
        g.by = this.held(x - g.from[0], y - this.group.top - g.from[1]);
        if (!was) {
          this.repaintBox(this.group.page, this.group.far);
          this.onSelect(this.group, true);
        }
        this.soon();
        return;
      }
      g.next = dragged(g.item, g.handle, g.from, [x, y - this.sel.top], 1 / this.scale);
      if (!was) {
        this.repaintStroke(this.sel.page, g.item);
        this.onSelect(this.sel, true);
      }
      this.soon();
      return;
    }
    const v = this.live;
    if (v?.id !== e.pointerId) return;
    const many = e.getCoalescedEvents?.() ?? [],
      events = many.length ? many : [e];
    this.stats.events++;
    this.stats.perEvent += events.length;
    v.when ??= e.timeStamp;
    if (v.stroke.tool === 'eraser') {
      for (const p of events) this.rub(p);
      return;
    }
    if (v.shape) {
      const [x, y] = this.at(e),
        to = [x, y - v.top];
      if (v.adjusting || Math.hypot(to[0] - v.grab[0], to[1] - v.grab[1]) * this.scale > 7) {
        v.adjusting = true;
        if (v.shape.kind === 'line') v.stroke = { ...v.shape, b: straight(v.shape.a, to, 0.035) };
        else {
          const f = reach(v.shape),
            c = [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2];
          v.stroke = scaled(
            v.shape,
            Math.max(
              0.15,
              Math.hypot(to[0] - c[0], to[1] - c[1]) /
                Math.max(12, Math.hypot(v.grab[0] - c[0], v.grab[1] - c[1])),
            ),
          );
        }
        this.soon();
      }
      return;
    }
    for (const p of events) this.add(p);
    if (v.stroke.tool === 'lasso') return this.soon();
    v.guess = (e.getPredictedEvents?.() ?? []).slice(0, 2).map((p) => this.at(p));
    this.watchHold(e);
    this.soon();
  }
  soon() {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      this.paintLive();
      if (!this.live?.when) return;
      const d = this.stats.delays;
      d.push(performance.now() - this.live.when);
      if (d.length > 600) d.shift();
      this.live.when = null;
    });
  }
  paintLive() {
    const c = this.t,
      k = this.k,
      v = this.live,
      was = this.dirty;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (was) c.clearRect(...was);
    this.dirty = null;
    const show = (b, top) => {
      this.dirty = [
        Math.floor((b[0] - this.sx) * k) - 2,
        Math.floor((b[1] + top) * k) - 2,
        Math.ceil((b[2] - b[0]) * k) + 5,
        Math.ceil((b[3] - b[1]) * k) + 5,
      ];
      c.setTransform(k, 0, 0, k, Math.round(-this.sx * k), Math.round(top * k));
    };
    if (this.ghost && !v) return this.paintGhost(c, show);
    if (this.group && !v) return this.paintGroup(c, show);
    if (this.sel && !v) return this.paintSelection(c, show);
    if (v?.rubber) {
      // shows how big the eraser is while it's down
      const [x, y] = v.rubber,
        r = this.tool.size / 2,
        m = r + 4 / this.scale;
      this.top.style.opacity = 1;
      show([x - m, y - m, x + m, y + m], v.top - this.sy);
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fillStyle = 'rgba(47,123,230,.12)';
      c.fill();
      c.strokeStyle = '#2f7be6';
      c.lineWidth = 1.5 / this.scale;
      c.stroke();
      return;
    }
    if (v && isObj(v.stroke)) {
      this.top.style.opacity = 1;
      show(reach(v.stroke), v.top - this.sy);
      drawObject(c, v.stroke);
      return;
    }
    if (!v || !v.stroke.pts.length || v.stroke.tool === 'eraser') return;
    if (v.stroke.tool === 'lasso') {
      this.top.style.opacity = 1;
      show(boxOf(v.stroke), v.top - this.sy);
      c.beginPath();
      for (let i = 0; i < v.stroke.pts.length; i += 3) c.lineTo(v.stroke.pts[i], v.stroke.pts[i + 1]);
      c.fillStyle = 'rgba(47,123,230,.07)';
      c.fill();
      this.dashes(c);
      return;
    }
    // A short guess of where the tip is now, drawn but never saved.
    const s = { ...v.stroke, tool: 'pen', pts: v.stroke.pts.slice() },
      p = s.pts.at(-1);
    for (const [x, y] of v.guess ?? []) s.pts.push(x, y - v.top, p);
    if (v.stroke.tool === 'marker') for (let i = 2; i < s.pts.length; i += 3) s.pts[i] = 0.5;
    show(boxOf(s), v.top - this.sy);
    drawStroke(c, s);
  }
  dashes(c) {
    const u = 1 / this.scale;
    c.strokeStyle = '#2f7be6';
    c.lineWidth = 1.5 * u;
    c.lineCap = c.lineJoin = 'round';
    c.setLineDash([7 * u, 6 * u]);
    c.stroke();
    c.setLineDash([]);
  }
  paintGroup(c, show) {
    const { top, box, far, items } = this.group,
      by = this.drag?.moved ? this.drag.by : [0, 0],
      u = 1 / this.scale,
      pad = 60 * u;
    this.top.style.opacity = 1;
    show(
      [
        Math.min(far[0], box[0] - pad) + by[0],
        Math.min(far[1], box[1] - pad) + by[1],
        Math.max(far[2], box[2] + pad) + by[0],
        Math.max(far[3], box[3] + pad) + by[1],
      ],
      top - this.sy,
    );
    c.save();
    c.translate(...by);
    if (this.drag?.moved) for (const s of inOrder(items)) drawStroke(c, s);
    c.beginPath();
    c.rect(...edge(box, u));
    this.dashes(c);
    const [x, y] = moveAt(box, u);
    c.translate(x, y);
    c.scale(u, u);
    moveKnob(c);
    c.restore();
  }
  paintGhost(c, show) {
    const { box, top } = this.ghost,
      u = 1 / this.scale,
      [x, y, w, h] = edge(box, u);
    this.top.style.opacity = 1;
    show([x - 4 * u, y - 4 * u, x + w + 4 * u, y + h + 4 * u], top - this.sy);
    c.beginPath();
    c.rect(x, y, w, h);
    this.dashes(c);
  }
  paintSelection(c, show) {
    const { top, item } = this.sel,
      o = this.drag?.next ?? item,
      u = 1 / this.scale,
      h = o.locked ? [] : handles(o, u),
      b = reach(o),
      pad = 24 * u;
    this.top.style.opacity = 1;
    show(
      h.reduce(
        (q, { at: [x, y] }) => [
          Math.min(q[0], x - pad),
          Math.min(q[1], y - pad),
          Math.max(q[2], x + pad),
          Math.max(q[3], y + pad),
        ],
        [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad],
      ),
      top - this.sy,
    );
    if (this.drag?.moved) drawObject(c, o);
    c.save();
    c.lineCap = 'round';
    c.strokeStyle = '#2f7be6';
    c.lineWidth = 1.5 * u;
    const frame = outline(o, u);
    if (frame) {
      c.setLineDash(o.locked ? [7 * u, 6 * u] : []);
      c.globalAlpha = 0.65;
      c.beginPath();
      frame.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    }
    for (const {
      id,
      at: [x, y],
      bar,
    } of h) {
      c.save();
      c.translate(x, y);
      c.scale(u, u);
      c.lineWidth = 2;
      c.strokeStyle = '#2f7be6';
      c.fillStyle = '#fff';
      if (id === 'move') moveKnob(c);
      else if (id === 'turn') {
        knob(c);
        c.arc(0, 0, 6.5, -0.2, 4.4);
        c.moveTo(2.4, -4.4);
        c.lineTo(6.4, -1.3);
        c.lineTo(9.2, -5.4);
        c.stroke();
      } else if (bar !== undefined) {
        c.rotate(bar);
        c.beginPath();
        c.roundRect(-13, -4.5, 26, 9, 4.5);
        c.fill();
        c.stroke();
      } else {
        c.beginPath();
        c.arc(0, 0, 8, 0, 7);
        c.fill();
        c.stroke();
      }
      c.restore();
    }
    c.restore();
  }
  rub(e) {
    const v = this.live,
      list = this.note.pages[v.pageIndex].strokes,
      [x, y] = this.at(e);
    v.rubber = [x, y - v.top];
    this.soon();
    for (let i = list.length - 1; i >= 0; i--)
      if (hits(list[i], x, y - v.top, this.tool.size / 2)) {
        const [s] = list.splice(i, 1);
        v.gone.push([i, s]);
        this.repaintStroke(v.pageIndex, s);
      }
  }

  /* ---- fingers: one moves the page, two zoom ---- */
  grip(t) {
    const f = [...this.fingers.values()];
    if (!f.length) {
      this.grab = null;
      return;
    }
    const [a, b = a] = f,
      x = (a.x + b.x) / 2 - this.rect.left,
      y = (a.y + b.y) / 2 - this.rect.top;
    this.grab = {
      x0: x,
      y0: y,
      px: this.sx + x / this.scale,
      py: this.sy + y / this.scale,
      gap: Math.hypot(a.x - b.x, a.y - b.y),
      zoom: this.zoom,
      x,
      y,
      t,
      vx: 0,
      vy: 0,
      moving: f.length > 1,
    };
  }
  pan(e) {
    const f = this.fingers.get(e.pointerId),
      g = this.grab;
    f.x = e.clientX;
    f.y = e.clientY;
    const [a, b = a] = [...this.fingers.values()],
      x = (a.x + b.x) / 2 - this.rect.left,
      y = (a.y + b.y) / 2 - this.rect.top;
    if (!g.moving) {
      if (Math.hypot(x - g.x0, y - g.y0) < 9) return;
      g.moving = this.moved = true;
      g.x = x;
      g.y = y;
    }
    if (a !== b) {
      this.zoomAt((g.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(20, g.gap), x, y, g.px, g.py);
      return;
    }
    const dt = Math.max(1, e.timeStamp - g.t),
      dx = g.x - x,
      dy = g.y - y;
    g.vx = g.vx * 0.6 + (dx / dt) * 0.4;
    g.vy = g.vy * 0.6 + (dy / dt) * 0.4;
    g.x = x;
    g.y = y;
    g.t = e.timeStamp;
    this.moveTo(this.sx + dx / this.scale, this.sy + dy / this.scale);
  }
  up(e) {
    if (this.fingers.delete(e.pointerId)) {
      const g = this.grab;
      if (this.fingers.size) {
        this.grip(e.timeStamp);
        return;
      }
      if (Math.abs(this.zoom - 1) < 0.06 && this.zoom !== 1) this.look(1, this.sx, this.sy);
      if (this.drawn.scale !== this.scale) {
        this.paint();
        this.paintLive();
        this.onView(this);
      }
      if (!this.moved && this.ghost) return;
      if (!this.moved) {
        // two quick taps switch between full width and the whole page
        const [x, y] = this.at(e),
          i = Math.floor((y + GAP / 2) / (PH + GAP)),
          found = this.note.pages[i] && this.find(x, y - i * (PH + GAP), i, 24, true);
        if (found) {
          this.tapped = 0;
          this.pick(found, i);
          return;
        }
        if (this.sel || this.group) {
          this.select(null);
          this.tapped = 0;
          return;
        }
        if (e.timeStamp - this.tapped < 320) {
          this.tapped = 0;
          this.toggleZoom();
        } else {
          this.tapped = e.timeStamp;
          this.onFinger();
        }
        return;
      }
      if (g.gap === 0) this.onFinger();
      let fast = g.gap === 0 && e.timeStamp - g.t < 60 ? 16 : 0,
        vx = g.vx * fast,
        vy = g.vy * fast;
      const glide = () => {
        vx *= 0.95;
        vy *= 0.95;
        if (Math.hypot(vx, vy) > 0.3 && this.moveTo(this.sx + vx / this.scale, this.sy + vy / this.scale))
          this.glide = requestAnimationFrame(glide);
      };
      glide();
      return;
    }
    if (this.drag?.id === e.pointerId) {
      this.drop();
      return;
    }
    if (this.live?.id !== e.pointerId) return;
    this.stats.penMs += e.timeStamp - this.live.start;
    if (this.live.closing && this.live.stroke.pts && this.isTap(e)) {
      // a tap beside a picked shape only lets go of it
      clearTimeout(this.live.timer);
      this.live = null;
      this.paintLive();
      return;
    }
    this.finish();
  }

  /* ---- the lasso: several things picked at once ---- */
  gather(items, page) {
    this.select(null);
    if (!items.length) return;
    this.group = { items, page, top: page * (PH + GAP), box: around(items), far: union(items.map(box)) };
    this.paintLive();
    this.onSelect(this.group);
  }
  /** One thing, or everything in its group. */
  pick(item, page) {
    const all = whole(this.note.pages[page].strokes, [item]);
    if (all.length > 1) this.gather(all, page);
    else this.select(item, page);
  }
  /** Makes the picked things one group that is picked and moved as a whole, or takes it apart again. */
  tie(on) {
    const { items, page } = this.group,
      next = on ? joined(items) : items.map(loose);
    this.make({ page, swaps: items.map((s, i) => [s, next[i]]), gone: [], added: [] });
    this.gather(next, page);
  }
  /** Starts moving the group: by its handle with anything, or from inside its frame with a finger or the lasso. */
  grabs(e, finger) {
    const [x, y] = this.at(e),
      py = y - this.group.top,
      u = 1 / this.scale,
      [mx, my] = moveAt(this.group.box, u),
      [l, t, w, h] = edge(this.group.box, u),
      inFrame = x >= l && x <= l + w && py >= t && py <= t + h;
    if (
      Math.hypot(x - mx, py - my) > (finger ? 30 : 17) * u &&
      !(inFrame && (finger || this.tool.tool === 'lasso'))
    )
      return false;
    this.drag = { id: e.pointerId, from: [x, py], by: [0, 0], moved: false, sx: e.clientX, sy: e.clientY };
    this.hold(e);
    return true;
  }
  /** Some of the group always stays on its page, so it can be picked again. */
  held(dx, dy) {
    const [a, b, c, d] = this.group.box,
      keep = 30,
      between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return [between(dx, keep - c, PW - keep - a), between(dy, keep - d, PH - keep - b)].map(Math.round);
  }
  shiftGroup([dx, dy]) {
    const { items, page } = this.group,
      swaps = items.map((s) => [s, shifted(s, dx, dy)]);
    this.make({ page, swaps, gone: [], added: [] });
    this.gather(
      swaps.map((p) => p[1]),
      page,
    );
  }
  duplicateGroup() {
    const { items, page, box: b } = this.group,
      by = (lo, hi, end) => (hi + 36 <= end - 20 || lo - 36 < 20 ? 36 : -36),
      dx = by(b[0], b[2], PW),
      dy = by(b[1], b[3], PH),
      added = copies(inOrderOf(this.note.pages[page].strokes, items), dx, dy);
    this.make({ page, gone: [], added });
    this.gather(added, page);
  }
  /** What goes, with where it was. From the end, so the places before it still hold. */
  places(list, items) {
    return items
      .map((s) => [list.indexOf(s), s])
      .filter(([i]) => i >= 0)
      .sort((a, b) => b[0] - a[0]);
  }
  removeGroup() {
    const { items, page } = this.group,
      list = this.note.pages[page].strokes,
      gone = this.places(list, items);
    this.select(null);
    this.make({ page, gone, added: [] });
  }
  /** One change to a page, one undo, whatever it holds. */
  make(op) {
    this.step(op, 0, 1);
    this.done(op);
  }

  /* ---- a change to look at first. The note stays as it is until keep(). ---- */
  preview(sheet, { swaps = [], added = [], gone = [], also = [] }) {
    const page = this.note.pages.indexOf(sheet),
      to = new Map(swaps);
    if (page < 0 || [...to.keys(), ...gone].some((s) => !sheet.strokes.includes(s))) return false;
    this.finish();
    this.select(null);
    this.ghost = {
      sheet,
      top: page * (PH + GAP),
      list: [...sheet.strokes.filter((s) => !gone.includes(s)).map((s) => to.get(s) ?? s), ...added],
      box: around([...also, ...added, ...gone, ...to.values()]),
      swaps,
      added,
      gone,
      also,
    };
    this.paint();
    this.paintLive();
    return true;
  }
  cancel() {
    if (!this.ghost) return;
    this.ghost = null;
    this.paint();
    this.paintLive();
  }
  keep() {
    const { sheet, swaps, added, gone, also } = this.ghost,
      page = this.note.pages.indexOf(sheet);
    this.ghost = null;
    if (swaps.length || added.length || gone.length)
      this.make({ page, swaps, gone: this.places(sheet.strokes, gone), added });
    this.gather([...also, ...swaps.map((p) => p[1]), ...added], page);
  }
  /** Scrolls just enough to show what is new. */
  reveal() {
    const { box, top } = this.ghost,
      high = this.h / this.scale,
      room = 40 / this.scale;
    let y = this.sy;
    if (top + box[3] + room > y + high) y = top + box[3] + room - high;
    if (top + box[1] - room < y) y = top + box[1] - room;
    this.moveTo(this.sx, y);
  }
  /** Something else was asked for: a change that is only shown goes away. True if there was one. */
  hush() {
    if (!this.ghost) return false;
    this.cancel();
    this.onPreview('gone');
    return true;
  }

  /** Short and nearly still. A pencil tip always slides a little. */
  isTap(e) {
    const b = boxOf({ pts: this.live.stroke.pts, size: -2 }); // without the usual margin
    return e.timeStamp - this.live.start < 300 && Math.hypot(b[2] - b[0], b[3] - b[1]) * this.scale < 6;
  }

  /* ---- shapes and graphs: pick, change, let go ---- */
  find(x, y, pageIndex, near, within = false) {
    const list = this.note.pages[pageIndex].strokes.filter((s) => isObj(s) || s.g).reverse(),
      size = (o) => {
        const b = reach(o);
        return (b[2] - b[0]) * (b[3] - b[1]);
      };
    return (
      list.find((o) => touches(o, x, y, near / this.scale)) ??
      (within
        ? (list.filter((o) => isObj(o) && inside(o, x, y)).sort((a, b) => size(a) - size(b))[0] ??
          list.find((s) => {
            if (!s.g) return false;
            const b = around(whole(list, [s])); // between the things of a group
            return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
          }))
        : undefined)
    );
  }
  select(item, page = 0) {
    if (!item && !this.sel && !this.group) return;
    this.drop();
    this.group = null;
    this.sel = item ? { item, page, top: page * (PH + GAP) } : null;
    if (this.note) this.paintLive();
    this.onSelect(this.sel);
  }
  drop() {
    const g = this.drag;
    if (!g) return;
    if (this.group) {
      const { far, page } = this.group;
      this.drag = null;
      if (!g.moved) return this.onSelect(this.group);
      this.repaintBox(page, far);
      return this.shiftGroup(g.by);
    }
    this.drag = null;
    if (g.moved) this.swap(g.next);
    else this.paintLive();
  }
  /** Replace the picked object with a changed one. Quick repeats of the same change count as one undo. */
  swap(next, again = '') {
    const { page, item } = this.sel,
      list = this.note.pages[page].strokes,
      last = this.undoStack.at(-1),
      now = performance.now();
    list[list.indexOf(item)] = next;
    this.sel = { ...this.sel, item: next };
    this.repaintStroke(page, item);
    this.repaintStroke(page, next);
    this.paintLive();
    if (again && last?.again === again && last.swap[1] === item && now - last.at < 1500) {
      last.swap[1] = next;
      last.at = now;
      this.changed();
    } else this.done({ page, swap: [item, next], again, at: now });
    this.onSelect(this.sel);
  }
  edit(change) {
    if (this.sel?.item.kind === 'text' && 'size' in change) return; // its letters have a size of their own
    if (this.sel && (this.sel.item.kind !== 'image' || 'locked' in change))
      this.swap({ ...this.sel.item, ...change }, `edit ${Object.keys(change)}`);
  }
  setting(key, value) {
    if (!this.sel) return;
    const o = set(this.sel.item, key, value),
      b = reach(o),
      up = o.h > this.sel.item.h ? Math.min(Math.max(0, b[3] - PH + 20), Math.max(0, b[1] - 20)) : 0; // growing never runs off the bottom of the page
    this.swap(up ? dragged(o, 'move', [0, 0], [0, -up]) : o, `set ${key}`);
  }
  insert(item) {
    this.hush();
    this.finish();
    this.select(null);
    const page = this.page,
      y = this.sy + this.h / this.scale / 2 - page * (PH + GAP),
      x = this.sx + this.w / this.scale / 2;
    let o = item(x, y);
    const f = reach(o),
      tall = f[3] - f[1],
      free = this.h / this.scale - tall; // leave room above for its settings
    if (free > 0)
      o = dragged(
        o,
        'move',
        [0, 0],
        [0, Math.min(free * 0.75, 190 / this.scale) + this.sy - page * (PH + GAP) - f[1]],
      );
    this.put(o, page);
  }
  put(o, page) {
    const b = reach(o),
      dx = Math.max(0, 20 - b[0]) + Math.min(0, PW - 20 - b[2]),
      dy = Math.max(0, 20 - b[1]) + Math.min(0, PH - 20 - b[3]);
    if (dx || dy) o = { ...dragged(o, 'move', [0, 0], [dx, dy]) };
    this.note.pages[page].strokes.push(o);
    this.repaintStroke(page, o);
    this.done({ page, gone: [], added: [o] });
    this.select(o, page);
  }
  duplicate() {
    const { item, page } = this.sel;
    this.put({ ...shiftBy(item, 36), locked: false }, page);
  }
  removePicked() {
    const { item, page } = this.sel,
      list = this.note.pages[page].strokes,
      i = list.indexOf(item);
    this.select(null);
    list.splice(i, 1);
    this.repaintStroke(page, item);
    this.done({ page, gone: [[i, item]], added: [] });
  }

  /** Ends whatever is being written. A stroke Safari interrupts is kept, not thrown away. */
  finish() {
    this.drop();
    const v = this.live;
    if (!v) return;
    clearTimeout(v.timer);
    this.live = null;
    this.lastPen = performance.now();
    if (v.stroke.tool === 'eraser') {
      this.paintLive();
      if (v.gone.length) this.done({ page: v.pageIndex, gone: v.gone, added: [] });
      return;
    }
    if (v.stroke.tool === 'lasso') {
      this.paintLive();
      const q = v.stroke.pts,
        loop = Array.from({ length: q.length / 3 }, (_, i) => [q[i * 3], q[i * 3 + 1]]),
        b = boxOf({ pts: q, size: -2 }),
        found =
          Math.hypot(b[2] - b[0], b[3] - b[1]) * this.scale < 10 && !v.closing
            ? this.find(q[0], q[1], v.pageIndex, 14, true)
            : null;
      if (found)
        this.pick(found, v.pageIndex); // a tap picks one thing, or its group
      else {
        const all = this.note.pages[v.pageIndex].strokes;
        this.gather(whole(all, caught(all, loop)), v.pageIndex);
      }
      return;
    }
    const list = this.note.pages[v.pageIndex].strokes,
      s = v.stroke;
    list.push(s);
    this.stats.strokes++;
    this.repaintStroke(v.pageIndex, s);
    this.paintLive();
    if (v.raw) this.undoStack.push({ page: v.pageIndex, gone: [], added: [v.raw] }); // one undo brings back what was drawn by hand
    this.done({ page: v.pageIndex, gone: v.raw ? [[list.length - 1, v.raw]] : [], added: [s] });
    if (isObj(s)) this.select(s, v.pageIndex);
  }

  /* ---- undo: a change is "these strokes left, these came", or a page that came or left, or other paper ---- */
  done(op) {
    this.undoStack.push(op);
    this.redoStack = [];
    this.changed();
  }
  changed() {
    this.note.changed = Date.now();
    this.onChange(this.note);
    this.onView(this);
  }
  /** After undo or redo, the picked object follows its other version, or is let go if it's gone. */
  step(op, from, to) {
    if (op.paper) {
      this.note.paper = op.paper[to];
      this.paint();
      return;
    }
    if (op.sheet) return this.turn(op, op.added === (to === 1));
    const list = this.note.pages[op.page].strokes,
      picked = this.sel?.item;
    if (op.swap) {
      const [a, b] = [op.swap[from], op.swap[to]];
      list[list.indexOf(a)] = b;
      this.repaintStroke(op.page, a);
      this.repaintStroke(op.page, b);
      if (picked === a) {
        this.sel = { ...this.sel, item: b };
        this.onSelect(this.sel);
      }
    } else {
      const old = new Map((op.swaps ?? []).map((p) => [p[from], p[to]]));
      if (old.size) list.forEach((s, i) => old.has(s) && (list[i] = old.get(s)));
      if (to === 0) {
        for (const s of op.added) list.splice(list.lastIndexOf(s), 1);
        for (const [i, s] of [...op.gone].reverse()) list.splice(i, 0, s);
      } else {
        for (const [i] of op.gone) list.splice(i, 1);
        list.push(...op.added);
      }
      const seen = [...op.added, ...op.gone.map((g) => g[1]), ...(op.swaps ?? []).flat()];
      if (seen.length > 40) this.paint();
      else for (const s of seen) this.repaintStroke(op.page, s);
      if (picked && !list.includes(picked)) this.select(null);
      if (this.group?.page === op.page && !this.group.items.every((s) => list.includes(s))) {
        const items = this.group.items.map((s) => old.get(s) ?? s);
        if (items.every((s) => list.includes(s))) this.gather(items, op.page);
        else this.select(null);
      }
    }
    this.paintLive();
  }
  undo() {
    if (this.hush()) return; // taking back what is only shown
    this.finish();
    const op = this.undoStack.pop();
    if (!op) return;
    this.step(op, 1, 0);
    this.redoStack.push(op);
    this.changed();
  }
  redo() {
    if (this.hush()) return; // taking back what is only shown
    this.finish();
    const op = this.redoStack.pop();
    if (!op) return;
    this.step(op, 0, 1);
    this.undoStack.push(op);
    this.changed();
  }
  setPaper(kind) {
    if (kind === this.note.paper) return;
    this.hush();
    this.finish();
    const op = { paper: [this.note.paper, kind] };
    this.step(op, 0, 1);
    this.done(op);
  }
  addPage() {
    this.hush();
    this.finish();
    const op = { sheet: { strokes: [] }, at: this.note.pages.length, added: true };
    this.turn(op, true);
    this.done(op);
  }
  removePage() {
    this.hush();
    this.finish();
    if (this.note.pages.length < 2) return;
    const op = { sheet: this.note.pages[this.page], at: this.page, added: false };
    this.turn(op, false);
    this.done(op);
  }
  /** Puts a page in or takes it out, and shows the place where that happened. */
  turn({ sheet, at }, put) {
    this.select(null);
    if (put) this.note.pages.splice(at, 0, sheet);
    else this.note.pages.splice(at, 1);
    const show = put ? at : Math.max(0, at - 1);
    this.look(this.zoom, this.sx, show * (PH + GAP) - (this.zoom < 1 ? 12 / this.scale : 0));
    this.paint();
    this.paintLive();
    this.onView(this);
  }
}
