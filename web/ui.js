// Small building blocks for the screens: icons, buttons, messages, menus and questions.
export const $ = (s) => document.querySelector(s);
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const icon = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
export const I = {
  back: '<path d="M14.5 5 7.5 12l7 7"/>',
  undo: '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4"/>',
  lasso:
    '<path d="M8.500 15.500C5.500 14.800 3.500 12.900 3.500 10.500c0-3.300 3.800-6 8.500-6s8.500 2.700 8.500 6-3.800 6-8.500 6c-.7 0-1.400-.1-2-.2" stroke-dasharray="3.200 2.800"/><circle cx="8.300" cy="16.500" r="1.800"/><path d="M8.300 18.300c.2 1.200-.4 2.200-1.800 2.700"/>',
  redo: '<path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h4"/>',
  pen: '<path d="M4 20l1.2-4.6L16 4.6a1.9 1.9 0 0 1 2.7 0l.7.7a1.9 1.9 0 0 1 0 2.7L8.6 18.8 4 20zM14 6.5l3.5 3.5"/>',
  marker: '<path d="m9 14 8-9.5 3.5 3L13 17l-4.5.5L9 14zM8.5 17.5 6 20H3.5l3-3.5"/>',
  eraser:
    '<path d="m8.5 19-4.6-4.6a1.6 1.6 0 0 1 0-2.3l8.2-8.2a1.6 1.6 0 0 1 2.3 0l5.2 5.2a1.6 1.6 0 0 1 0 2.3L12 19H8.500zM8 8l8 8M12 19h8"/>',
  blank: '<rect x="5" y="3" width="14" height="18" rx="1"/>',
  lined: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M8 8h8M8 12h8M8 16h8"/>',
  grid: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M5 9h14M5 15h14M9.700 3v18M14.300 3v18"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  insert: '<path d="M5 4v15h15M8.500 15l4-5 3 2.500L20 7"/>',
  add: '<rect x="4" y="3" width="12" height="16" rx="1"/><path d="M18 14v7M14.500 17.500h7"/>',
  side: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M9.500 5v14"/>',
  write:
    '<path d="M12 5H6.500A2.500 2.500 0 0 0 4 7.500v10A2.500 2.500 0 0 0 6.500 20h10a2.500 2.500 0 0 0 2.500-2.500V12M10 14l.500-3L18 3.500 20.500 6 13 13.500z"/>',
  notes:
    '<rect x="8" y="3.500" width="12" height="14" rx="2"/><path d="M16 20.500H6.500a2.500 2.500 0 0 1-2.500-2.500V7"/>',
  draft: '<circle cx="12" cy="12" r="4"/><path d="M2.500 12H8M16 12h5.500"/>',
  tray: '<path d="M4 13.500 6.500 5h11l2.500 8.500V18a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18zM4 13.500h4.500a3.500 3.500 0 0 0 7 0H20"/>',
  folder:
    '<path d="M3.500 7A1.500 1.500 0 0 1 5 5.500h4l2 2.500h8A1.500 1.500 0 0 1 20.500 9.500V17a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 17z"/>',
  box: '<path d="m12 3.500 8 4v9l-8 4-8-4v-9zM4 7.500l8 4 8-4M12 11.500v9"/>',
  bin: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  tiles:
    '<rect x="4" y="4" width="6.500" height="6.500" rx="1.200"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.200"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.200"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.200"/>',
  rows: '<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
  share: '<path d="M12 15V3.500M8 7l4-3.500L16 7M7 11H5.500v9h13v-9H17"/>',
  photo:
    '<rect x="3.500" y="5" width="17" height="14" rx="2"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 17 5-4.500 3 2.500 4-4 4.500 4"/>',
  x: '<path d="m5 5 14 14M19 5 5 19"/>',
  gauge: '<path d="M4 18a8.500 8.500 0 1 1 16 0M12 15l4-5"/>',
};
export const ago = (t) => {
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1
    ? 'Just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : m < 2880
          ? 'Yesterday'
          : `${Math.round(m / 1440)} days ago`;
};
export const count = (n) => `${n} page${n === 1 ? '' : 's'}`;

export const button = (html, act, attrs = {}) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = html;
  b.onclick = act;
  for (const k in attrs) b.setAttribute(k, attrs[k]);
  return b;
};
export const div = (cls, ...kids) => {
  const d = document.createElement('div');
  d.className = cls;
  d.append(...kids);
  return d;
};

export function toast(text, undo) {
  const el = $('#toast');
  el.replaceChildren(text);
  if (undo)
    el.append(
      button('Undo', () => {
        undo();
        el.hidden = true;
      }),
    );
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 5000);
}

/** An Undo is only right while what it would undo is still the last thing that happened. */
export const hushUndo = () => {
  if ($('#toast button')) $('#toast').hidden = true;
};

export function menu(from, list, cls = '') {
  const back = div('back'),
    box = div(`menu ${cls}`),
    shut = () => back.remove();
  back.onpointerdown = (e) => {
    if (e.target === back) {
      e.preventDefault();
      shut();
    }
  };
  for (const it of list)
    box.append(
      it instanceof Node
        ? it
        : button(
            it[0],
            () => {
              shut();
              it[1]();
            },
            it[2],
          ),
    );
  back.append(box);
  document.body.append(back);
  const r = from.getBoundingClientRect(),
    w = box.offsetWidth,
    h = box.offsetHeight;
  box.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.right - w > 12 ? r.right - w : r.left))}px`;
  box.style.top = `${r.bottom + h + 8 < innerHeight ? r.bottom + 6 : Math.max(12, r.top - h - 6)}px`;
  return shut;
}
/** iPadOS can leave a box selected without showing the keyboard, and then a tap on it does nothing. Letting go of it first makes the
 *  tap count as a new one. After a Pencil tap nothing is selected for you: the Pencil opens Scribble there, a finger the keyboard. */
let touched = '';
addEventListener(
  'pointerdown',
  (e) => {
    touched = e.pointerType;
    const hidden = innerHeight - (visualViewport?.height ?? innerHeight) < 100;
    if (
      touched === 'touch' &&
      hidden &&
      e.target === document.activeElement &&
      e.target.matches('input, textarea')
    )
      e.target.blur();
  },
  true,
);
/** Like ask, for more than one line. */
export function askText(title, value, label, done) {
  const back = div('back dark');
  back.innerHTML = `<form class="ask"><h1>${esc(title)}</h1><textarea rows="4" maxlength="2000" aria-label="${esc(title)}"></textarea><div class="end"><button type="button" class="plain">Cancel</button><button class="go">${esc(label)}</button></div></form>`;
  const box = back.querySelector('textarea');
  box.value = value;
  back.querySelector('.plain').onclick = () => back.remove();
  back.firstChild.onsubmit = (e) => {
    e.preventDefault();
    const v = box.value.replace(/\s+$/, '');
    if (!v.trim()) return box.focus();
    back.remove();
    done(v);
  };
  document.body.append(back);
  if (touched !== 'pen') box.focus();
}
export function ask(title, value, label, done, optional = false, most = 0) {
  const back = div('back dark');
  back.innerHTML = `<form class="ask"><h1>${esc(title)}</h1><input aria-label="${esc(title)}" autocomplete="off"><div class="end"><button type="button" class="plain">Cancel</button><button class="go">${esc(label)}</button></div></form>`;
  const input = back.querySelector('input');
  input.value = value;
  if (most) input.maxLength = most;
  back.querySelector('.plain').onclick = () => back.remove();
  back.firstChild.onsubmit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v && !optional) return input.focus();
    back.remove();
    done(v);
  };
  document.body.append(back);
  if (touched !== 'pen') {
    input.focus();
    input.select();
  }
}
