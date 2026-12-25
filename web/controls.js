// The size slider, the − 5 + buttons, and the colors and sizes to choose from.
import { button, div } from './ui.js';

export const PENS = [
    ['Navy', '#16213d'],
    ['Blue', '#1f5fe0'],
    ['Cyan', '#14a8dc'],
    ['Red', '#cf3350'],
    ['Light red', '#f4778b'],
    ['Green', '#17805a'],
    ['Light green', '#3fbe8c'],
  ],
  MARKS = [
    ['Yellow', '#ffe033'],
    ['Cyan', '#5fd4ff'],
    ['Pink', '#ff9ac4'],
  ];
// Point size in page units, from a hair to a fat marker. The slider is finer at the small end.
export const RANGE = { pen: [0.4, 80], marker: [6, 160], eraser: [4, 200] };

/** Slide from the smallest point to the largest. The dot shows the true size on the page while you slide. */
export function slider(label, tool, get, set, tint, scale) {
  const [lo, hi] = RANGE[tool],
    el = div('size'),
    knob = document.createElement('i'),
    at = () => Math.log(get() / lo) / Math.log(hi / lo);
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', label);
  el.tabIndex = 0;
  const paint = () => {
    const p = Math.max(0, Math.min(1, at())),
      d = 9 + p * 19;
    knob.style.cssText = `left:${p * 100}%;width:${d}px;height:${d}px`;
    el.setAttribute('aria-valuenow', get());
    el.setAttribute('aria-valuemin', lo);
    el.setAttribute('aria-valuemax', hi);
  };
  const put = (p) => {
    const v = lo * (hi / lo) ** Math.max(0, Math.min(1, p));
    set(v < 3 ? +v.toFixed(1) : v < 12 ? Math.round(v * 2) / 2 : Math.round(v));
    paint();
  };
  const rail = div('rail', knob);
  el.append(rail);
  el.refresh = paint;
  paint();
  el.onpointerdown = (e) => {
    e.preventDefault();
    const r = rail.getBoundingClientRect(),
      id = e.pointerId,
      show = div('dot-show'),
      dot = document.createElement('i'),
      n = document.createElement('b');
    show.append(dot, n);
    document.body.append(show);
    const go = (q) => {
      if (q.pointerId !== id) return;
      put((q.clientX - r.left) / r.width);
      const d = Math.max(1, get() * scale() * (tool === 'pen' ? 0.9 : 1));
      dot.style.cssText = `width:${d}px;height:${d}px;background:${tint()}`;
      n.textContent = get();
      const w = show.offsetWidth;
      show.style.left = `${Math.max(10, Math.min(innerWidth - w - 10, r.left + at() * r.width - w / 2))}px`;
      show.style.top =
        r.bottom + show.offsetHeight + 24 < innerHeight
          ? `${r.bottom + 22}px`
          : `${r.top - show.offsetHeight - 22}px`;
    };
    const end = (q) => {
      if (q.pointerId !== id) return;
      show.remove();
      for (const [t, f] of on) removeEventListener(t, f);
      document.querySelectorAll('.size').forEach((x) => x.refresh?.());
    };
    const on = [
      ['pointermove', go],
      ['pointerup', end],
      ['pointercancel', end],
    ];
    for (const [t, f] of on) addEventListener(t, f);
    go(e);
  };
  el.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) {
      e.preventDefault();
      put(at() + d * 0.04);
    }
  };
  return el;
}

/** − 5 +, with hold to keep going. Built once per bar, it changes its own number so a held button isn't replaced under the finger. */
export function stepper(label, get, change) {
  const box = div('step'),
    show = document.createElement('b'),
    paint = () => {
      show.textContent = get();
    };
  const side = (sign, text) => {
    const b = button(text, null, { 'aria-label': `${sign > 0 ? 'More' : 'Less'}: ${label}` });
    let t;
    const go = () => {
        change(sign);
        paint();
      },
      stop = () => clearTimeout(t);
    b.onpointerdown = (e) => {
      e.preventDefault();
      go();
      const again = () => {
        if (!b.isConnected) return; // what it changed may have built new buttons in its place
        go();
        t = setTimeout(again, 110);
      };
      t = setTimeout(again, 420);
    };
    b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
    b.onclick = (e) => {
      if (e.detail === 0) go();
    }; // keyboard
    return b;
  };
  paint();
  box.append(label, side(-1, '−'), show, side(1, '+'));
  return box;
}
