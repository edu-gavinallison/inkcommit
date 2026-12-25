// The history of one note: every commit, what each one added (green) and took away (red), and a way back to any of them.
import { drawStroke, drawPaper, inOrder, PW, PH } from './ink.js';
import { onPicture } from './images.js';
import { pagesAt, compare, changed } from './commits.js';

const ADDED = '#0b9a68',
  REMOVED = '#e0405c';
export function drawVersion(el, pages, before, i, paper, marks, width) {
  const k = width / PW,
    c = el.getContext('2d');
  el.width = width;
  el.height = Math.round(PH * k);
  c.setTransform(k, 0, 0, k, 0, 0);
  drawPaper(c, paper);
  if (!marks) {
    for (const s of inOrder(pages[i]?.strokes ?? [])) drawStroke(c, s);
    return;
  }
  const d = compare(before, pages)[i],
    layer = (list, alpha, look) => {
      if (!list.length) return;
      const o = document.createElement('canvas'),
        x = o.getContext('2d');
      o.width = el.width;
      o.height = el.height;
      x.scale(k, k);
      for (const s of inOrder(list)) drawStroke(x, look ? { ...s, ...look, fill: !!s.fill } : s);
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = alpha;
      if (look?.color === ADDED) {
        c.shadowColor = 'rgba(30,220,150,.75)';
        c.shadowBlur = 9 * k;
      }
      c.drawImage(o, 0, 0);
      c.restore();
      o.width = 0;
    };
  for (const image of [true, false]) {
    const of = (list) => list.filter((s) => (s.kind === 'image') === image);
    layer(of(d.kept), 0.32);
    layer(of(d.removed), 0.7, { color: REMOVED });
    layer(of(d.added), 1, { color: ADDED });
  }
}

/** Opens over everything. `blobs` is a Map of the commits this device has. */
export function showHistory(
  n,
  blobs,
  { button, div, icon, esc, ago, name, message, related, onOpen, onRestore, onClose },
) {
  const $ = document.querySelector('#history'),
    marks = { on: true };
  let playing = 0,
    zoom = 1;
  const list = n.commits.map((c) => ({
    ...c,
    get pages() {
      return pagesAt(n, c.id, blobs);
    },
    paper: blobs.get(c.id)?.paper,
  }));
  if (changed(n)) list.push({ id: 'now', now: true, pages: n.note.pages, paper: n.note.paper, at: n.when });
  let at = list.length - 1;
  const rail = div('commits scroll'),
    sheet = div('versions scroll'),
    bar = div('top');
  const shut = () => {
      stop();
      $.hidden = true;
      $.replaceChildren();
      removeEventListener('resize', draw);
      quiet();
      onClose();
    },
    stop = () => {
      clearTimeout(playing);
      playing = 0;
    };
  /** 1 is the full width. Smaller shows whole pages, side by side when they fit. */
  const whole = () => {
    const w = Math.min(820, sheet.clientWidth - 40);
    return Math.min(1, (sheet.clientHeight - 40) / ((w * PH) / PW));
  };
  function look(z, x = sheet.clientWidth / 2, y = 0) {
    z = Math.max(0.25, Math.min(3, z));
    const k = z / zoom,
      left = (sheet.scrollLeft + x) * k - x,
      top = (sheet.scrollTop + y) * k - y;
    zoom = z;
    sheet.style.setProperty('--z', z);
    sheet.scrollLeft = left;
    sheet.scrollTop = top;
  }
  const flip = () => {
    look(zoom < 0.98 || zoom > 1.02 ? 1 : whole());
    draw();
  };
  let pinch = null;
  const two = (t) => {
    const r = sheet.getBoundingClientRect();
    return {
      d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
      x: (t[0].clientX + t[1].clientX) / 2 - r.left,
      y: (t[0].clientY + t[1].clientY) / 2 - r.top,
    };
  };
  sheet.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        stop();
        pinch = { d: two(e.touches).d, zoom };
      }
    },
    { passive: false },
  );
  sheet.addEventListener(
    'touchmove',
    (e) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const t = two(e.touches);
        look((pinch.zoom * t.d) / Math.max(20, pinch.d), t.x, t.y);
      }
    },
    { passive: false },
  );
  for (const t of ['touchend', 'touchcancel'])
    sheet.addEventListener(t, (e) => {
      if (pinch && e.touches.length < 2) {
        pinch = null;
        if (Math.abs(zoom - 1) < 0.05) look(1);
        draw();
      }
    });
  let calm;
  sheet.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = sheet.getBoundingClientRect();
      look(zoom * Math.exp(-e.deltaY / 120), e.clientX - r.left, e.clientY - r.top);
      clearTimeout(calm);
      calm = setTimeout(draw, 180);
    },
    { passive: false },
  );
  const quiet = onPicture(() => draw());
  function draw() {
    if ($.hidden) return;
    const { scrollLeft, scrollTop } = sheet;
    const v = list[at],
      pages = v.pages,
      before = at ? list[at - 1].pages : [],
      diff = marks.on && at > 0 && before;
    sheet.replaceChildren();
    if (!pages)
      sheet.append(
        div(
          'empty',
          'This version isn’t on this device yet. Connect to your computer and open the history again.',
        ),
      );
    else
      for (let i = 0; i < Math.max(pages.length, diff ? before.length : 0); i++) {
        const el = document.createElement('canvas');
        el.className = 'sheet';
        sheet.append(el);
        drawVersion(
          el,
          pages,
          before,
          i,
          v.paper,
          diff,
          Math.min(
            2000,
            Math.max(
              300,
              Math.round(Math.min(820, sheet.clientWidth || 700) * zoom * Math.min(devicePixelRatio || 1, 2)),
            ),
          ),
        );
      }
    sheet.scrollLeft = scrollLeft;
    sheet.scrollTop = scrollTop;
    [...rail.querySelectorAll('.commit')].forEach((b) => b.setAttribute('aria-current', +b.dataset.i === at));
    const tool = (label, act, a) => button(label, act, a);
    bar.replaceChildren(
      button(icon('<path d="M14.5 5 7.5 12l7 7"/>'), shut, { 'aria-label': 'Close history', class: 'ic' }),
      Object.assign(document.createElement('h1'), { textContent: name(n) }),
      tool(zoom < 0.98 || zoom > 1.02 ? 'Full width' : 'Whole page', flip, { class: 'plain' }),
      tool(
        'Show changes',
        () => {
          marks.on = !marks.on;
          draw();
        },
        { class: 'plain switch', 'aria-pressed': marks.on },
      ),
      ...(list.length > 1
        ? [
            tool(
              playing ? 'Stop' : 'Play',
              () => {
                if (playing) {
                  stop();
                  draw();
                } else {
                  at = 0;
                  step(true);
                }
              },
              { class: 'plain' },
            ),
          ]
        : []),
      v.now || at === list.length - 1
        ? tool(
            'Open note',
            () => {
              shut();
              onOpen();
            },
            { class: 'go' },
          )
        : tool(
            'Restore this version',
            () => {
              if (!pages) return;
              shut();
              onRestore(pages, v.paper);
            },
            { class: 'go' },
          ),
    );
  }
  function step(first) {
    if (!first) at++;
    playing = at < list.length - 1 ? setTimeout(step, 1100) : 0;
    draw();
    rail.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const v = list[i],
      b = button(
        '',
        () => {
          stop();
          at = i;
          draw();
          sheet.scrollTop = 0;
        },
        { class: `commit${v.now ? ' now' : ''}`, 'data-i': i },
      );
    b.innerHTML = `<b>${esc(v.now ? 'Not committed yet' : message(n, v, i))}</b><span class="dim">${ago(v.at)}${v.added || v.removed ? ` <i class="plus">+${v.added}</i>${v.removed ? ` <i class="minus">−${v.removed}</i>` : ''} ${v.added + v.removed === 1 ? 'stroke' : 'strokes'}` : ''}</span>`;
    rail.append(b);
  }
  const near = related(n);
  if (near.length)
    rail.append(
      Object.assign(document.createElement('h2'), { textContent: 'Related notes' }),
      ...near.map((r) =>
        button(
          `<b>${esc(name(r))}</b><span class="dim">${esc(r.project || r.subject || 'To sort')}</span>`,
          () => {
            shut();
            onOpen(r);
          },
          { class: 'rel' },
        ),
      ),
    );
  $.replaceChildren(bar, rail, sheet);
  $.hidden = false;
  addEventListener('resize', draw);
  draw();
}
