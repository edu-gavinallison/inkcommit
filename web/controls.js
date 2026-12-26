// The size buttons and slider, the − 5 + buttons, and the colors and sizes to choose from.
import { COMMON, RANGE, even, nextSize } from './sizes.js';
import { button, div, menu } from './ui.js';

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
const refresh = () => document.querySelectorAll('.size, .slide').forEach((x) => x.refresh?.());

/** − 8 +, one step a tap, with hold to keep going. The number opens a long slider and common sizes. */
export function sizer(label, tool, get, set, tint, scale) {
  const el = div('size'),
    put = (v) => {
      set(v);
      refresh();
    };
  const side = (sign, text) => {
    const b = button(text, null, { 'aria-label': `${sign > 0 ? 'Larger' : 'Smaller'}: ${label}` }),
      go = () => {
        const v = nextSize(tool, get(), sign);
        if (v !== get()) put(v);
      };
    b.onpointerdown = (e) => {
      if (e.button) return;
      e.preventDefault();
      // The bar may be built again while the button is held, so the window listens for the end.
      const stop = (q) => {
        if (q.pointerId !== e.pointerId) return;
        clearTimeout(t);
        for (const k of ['pointerup', 'pointercancel']) removeEventListener(k, stop);
      };
      for (const k of ['pointerup', 'pointercancel']) addEventListener(k, stop);
      const again = () => {
        go();
        t = setTimeout(again, 90);
      };
      let t = setTimeout(again, 420);
      go();
    };
    b.onclick = (e) => {
      if (e.detail === 0) go();
    }; // keyboard
    return b;
  };
  const number = button('', () => {
    const chips = COMMON[tool].map((v) => {
        const b = button(`${v}`, () => put(v), { 'aria-label': `${label} ${v}` });
        b.value = v;
        return b;
      }),
      box = div('sizes', slider(label, tool, get, set, tint, scale), div('seg', ...chips));
    box.classList.add('slide');
    box.refresh = () => chips.forEach((b) => b.setAttribute('aria-pressed', +b.value === get()));
    box.refresh();
    menu(number, [box]);
  });
  el.refresh = () => {
    number.textContent = get();
    number.setAttribute('aria-label', `${label}: ${get()}`);
  };
  el.refresh();
  el.append(side(-1, '−'), number, side(1, '+'));
  return el;
}

/** Slide from the smallest point to the largest. The dot shows the true size on the page while you slide. */
function slider(label, tool, get, set, tint, scale) {
  const [lo, hi] = RANGE[tool],
    el = div('slide'),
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
    const v = even(tool, lo * (hi / lo) ** Math.max(0, Math.min(1, p)));
    if (v !== get()) set(v);
    refresh();
  };
  const rail = div('rail', knob);
  el.append(rail);
  el.refresh = paint;
  paint();
  el.onpointerdown = (e) => {
    e.preventDefault();
    const r = rail.getBoundingClientRect(),
      below = (el.closest('.menu') ?? rail).getBoundingClientRect(),
      id = e.pointerId,
      // Taking hold of the knob doesn't move it.
      off = e.clientX - r.left - at() * r.width,
      grip = Math.abs(off) < 24 ? off : 0,
      show = div('dot-show'),
      dot = document.createElement('i'),
      n = document.createElement('b');
    show.append(dot, n);
    document.body.append(show);
    const go = (q) => {
      if (q.pointerId !== id) return;
      if (q !== e || !grip) put((q.clientX - grip - r.left) / r.width);
      const d = Math.max(1, get() * scale() * (tool === 'pen' ? 0.9 : 1));
      dot.style.cssText = `width:${d}px;height:${d}px;background:${tint()}`;
      n.textContent = get();
      const w = show.offsetWidth;
      show.style.left = `${Math.max(10, Math.min(innerWidth - w - 10, r.left + at() * r.width - w / 2))}px`;
      show.style.top =
        below.bottom + show.offsetHeight + 12 < innerHeight
          ? `${below.bottom + 10}px`
          : `${below.top - show.offsetHeight - 10}px`;
    };
    const end = (q) => {
      if (q.pointerId !== id) return;
      show.remove();
      for (const [t, f] of on) removeEventListener(t, f);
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
      set(nextSize(tool, get(), d));
      refresh();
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
