// Inkcommit. Every change is saved on this device at once; sync.js copies it to your computer. A commit is a version you can go
// back to. If sorting is on, Claude reads committed pages there and suggests where they belong.
import { Ink, newNote, thumb, drawStroke, boxOf } from './ink.js';
import {
  INSERTS,
  CURVES,
  STEPS,
  build,
  asTemplate,
  fromTemplate,
  reach,
  isShape,
  isPerfect,
  perfect,
  withSides,
} from './objects.js';
import {
  save,
  all,
  remove,
  saveCommit,
  keepCommit,
  commit as storedCommit,
  image as storedImage,
  keepImage,
  tidyImages,
} from './store.js';
import { from as imagesFrom, onPicture, drawable, ready, prepare, place } from './images.js';
import { changed, record, last, pagesAt } from './commits.js';
import { showHistory } from './history.js';
import { createSync, touch, dirty, blank } from './sync.js';
import { makePdf } from './pdf.js';

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const I = {
  back: '<path d="M14.5 5 7.5 12l7 7"/>',
  undo: '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4"/>',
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
const ago = (t) => {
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
const count = (n) => `${n} page${n === 1 ? '' : 's'}`;

let items = [],
  tab = 'filed',
  subject = '',
  pick = '',
  query = '',
  loaded = false;
const pagesOf = (n) => n.note.pages.length,
  guessOf = (n) => n.read?.guess,
  textOf = (n) => n.read?.text ?? '',
  failed = (n) => n.read?.status === 'failed' && !guessOf(n);
const nameOf = (n) => n.title || guessOf(n)?.title || 'Untitled';
/** Templates and subjects of your own. Kept here and on your computer; the newest change to each one wins. */
const extras = {
  all: () => {
    try {
      return JSON.parse(localStorage.getItem('extras')) ?? [];
    } catch {
      return [];
    }
  },
  take(list) {
    const m = new Map(this.all().map((x) => [x.key, x]));
    for (const x of list) if ((m.get(x.key)?.when ?? -1) < x.when) m.set(x.key, x);
    localStorage.setItem('extras', JSON.stringify([...m.values()]));
  },
  put(x) {
    try {
      this.take([{ ...x, when: Date.now() }]);
      sync.soon();
      return true;
    } catch {
      toast('This device couldn’t save that. Free up some space and try again.');
      return false;
    }
  },
};
/** From data/settings.json on the computer, remembered for when it can't be reached. ai: null until someone chooses. */
let setup = { ai: null, subjects: [], known: false, ...JSON.parse(localStorage.getItem('setup') ?? '{}') };
const own = (kind) =>
    extras
      .all()
      .filter((x) => x.kind === kind && !x.gone)
      .map((x) => x.name),
  filed = (k) => items.filter((n) => n.state === 'filed').map((n) => n[k]);
const projects = () => [...new Set([...own('project'), ...filed('project')])].filter(Boolean);
const subjects = () =>
  [
    ...new Set([
      ...setup.subjects,
      ...extras
        .all()
        .filter((x) => x.kind === 'subject' && !x.gone)
        .map((x) => x.name),
      ...items.filter((n) => n.state === 'filed').map((n) => n.subject),
    ]),
  ].filter(Boolean);

// Page pictures are drawn when they come into view, then kept, so a long archive stays quick.
const shots = new Map(),
  later = new IntersectionObserver(
    (list) => {
      for (const e of list)
        if (e.isIntersecting) {
          later.unobserve(e.target);
          e.target.draw?.();
        }
    },
    { rootMargin: '300px' },
  );
function paper(n, width = 480) {
  const el = document.createElement('div'),
    img = document.createElement('img'),
    key = `${n.id} ${width}`,
    had = shots.get(key);
  el.className = 'paper' + (pagesOf(n) > 1 ? ' stack' : '');
  img.alt = '';
  el.append(img);
  if (had) img.src = had.src;
  if (had?.ink !== n.ink) {
    const first = n.note.pages.slice(0, 1),
      draw = (whole) => {
        const c = thumb(n.note, width),
          { ink } = n;
        img.src = c.toDataURL('image/jpeg', 0.85);
        c.width = 0;
        if (whole) shots.set(key, { ink, src: img.src });
      };
    img.draw = () => (drawable(first) ? draw(true) : ready(first).then(draw));
    later.observe(img);
  }
  return el;
}
const button = (html, act, attrs = {}) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = html;
  b.onclick = act;
  for (const k in attrs) b.setAttribute(k, attrs[k]);
  return b;
};
const div = (cls, ...kids) => {
  const d = document.createElement('div');
  d.className = cls;
  d.append(...kids);
  return d;
};

function toast(text, undo) {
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

const GONE = '\0gone',
  named = (s) => s.replace(/^project:/, ''),
  slim = matchMedia('(max-width:900px)');
const drafting = (n) => n.state === 'draft' || (n.state === 'filed' && changed(n));
const addSubject = (done) =>
  ask('New subject', '', 'Add', (s) => {
    const same = subjects().find((x) => x.toLowerCase() === s.toLowerCase());
    if (!same) extras.put({ key: `subject:${s.toLowerCase()}`, kind: 'subject', name: s });
    done(same ?? s);
  });
const addProject = (done) =>
  ask('New project', '', 'Add', (s) => {
    const same = projects().find((x) => x.toLowerCase() === s.toLowerCase());
    if (!same) extras.put({ key: `project:${s.toLowerCase()}`, kind: 'project', name: s });
    done(same ?? s);
  });
const go = (t, s = '') => {
  tab = t;
  subject = s;
  clearSearch();
  $('#library').classList.remove('drawer');
  render();
};
function render() {
  if (!loaded) return;
  const live = items.filter((n) => n.state !== 'gone').sort((a, b) => b.when - a.when),
    by = (s) => live.filter((n) => n.state === s),
    gone = items.filter((n) => n.state === 'gone'),
    filed = by('filed'),
    drafts = live.filter(drafting),
    sort = by('sort');
  if (
    (subject === GONE && !gone.length) ||
    (subject.startsWith('project:') && !projects().includes(subject.slice(8)))
  )
    subject = '';
  const place = (d, name, n, t, s = '') =>
    button(`${icon(d)}<b>${esc(name)}</b>${n ? `<span>${n}</span>` : ''}`, () => go(t, s), {
      'aria-current': !query && tab === t && (t !== 'filed' || subject === s),
    });
  const head = (name, act) => {
      const h = div('head', Object.assign(document.createElement('h2'), { textContent: name }));
      h.append(button(icon(I.plus), act, { 'aria-label': `New ${name.toLowerCase().slice(0, -1)}` }));
      return h;
    },
    mine = projects();
  const nav = $('#places'),
    down = nav.scrollTop;
  nav.replaceChildren(
    place(I.notes, 'All notes', live.length, 'filed'),
    place(I.draft, 'Not committed', drafts.length, 'draft'),
    place(I.tray, 'To sort', sort.length, 'sort'),
    head('Subjects', () => addSubject((s) => go('filed', s))),
    ...subjects().map((s) => place(I.folder, s, filed.filter((n) => n.subject === s).length, 'filed', s)),
    head('Projects', () => addProject((p) => go('filed', `project:${p}`))),
    ...(mine.length
      ? mine.map((p) => place(I.box, p, filed.filter((n) => n.project === p).length, 'filed', `project:${p}`))
      : [div('hush', 'None yet')]),
    ...(gone.length ? [div('hush'), place(I.bin, 'Recently deleted', gone.length, 'filed', GONE)] : []),
  );
  nav.scrollTop = down;
  where();
  $('#title').textContent = query
    ? 'Search'
    : tab === 'draft'
      ? 'Not committed'
      : tab === 'sort'
        ? 'To sort'
        : subject === GONE
          ? 'Recently deleted'
          : named(subject) || 'All notes';
  $('#views').hidden = !query && tab === 'sort';
  $('#views').replaceChildren(
    ...[
      ['', I.tiles, 'Grid'],
      ['1', I.rows, 'List'],
    ].map(([v, d, name]) =>
      button(
        icon(d),
        () => {
          localStorage.setItem('as-list', v);
          render();
        },
        { 'aria-label': name, 'aria-pressed': asList() === !!v },
      ),
    ),
  );
  if (query) return renderSearch();
  const body =
    tab === 'sort'
      ? renderSort(sort)
      : tab === 'draft'
        ? drafts.length
          ? grid(drafts)
          : empty('Everything is committed. Notes with new ink wait here until you commit them.', I.draft)
        : renderPlace(live, filed, gone);
  const top = offer();
  $('#main').replaceChildren(top.length ? div('with-banner', div('banner', ...top), body) : body);
}
const asList = () => localStorage.getItem('as-list') === '1',
  grid = (list) => div(`pages scroll${asList() ? ' rows' : ''}`, ...list.map(card));
const clearSearch = () => {
  query = '';
  $('#q').value = '';
};
const empty = (text, d = I.notes) => {
  const e = div('empty', text);
  e.insertAdjacentHTML('afterbegin', icon(d));
  return e;
};
const hit = (s) => {
  const i = s.toLowerCase().indexOf(query);
  return i < 0
    ? ''
    : esc(s.slice(0, i)) +
        `<mark>${esc(s.slice(i, i + query.length))}</mark>` +
        esc(s.slice(i + query.length));
};

function card(n) {
  const b = button('', () => openNote(n)),
    found =
      query &&
      !nameOf(n).toLowerCase().includes(query) &&
      [n.about, n.project, (n.tags ?? []).join(', '), textOf(n)].find((s) =>
        s?.toLowerCase().includes(query),
      );
  const at = found ? found.toLowerCase().indexOf(query) : 0,
    cut =
      found &&
      (at > 20 ? '…' + found.slice(Math.min(at, found.indexOf(' ', at - 20) + 1)) : found).slice(0, 60);
  b.append(paper(n));
  const name = n.state === 'draft' ? n.title || 'Untitled' : nameOf(n),
    line = div('cap');
  line.innerHTML = `<span><b>${(query && hit(name)) || esc(name)}</b><span class="dim">${found ? hit(cut) : `${ago(n.when)}, ${n.commits?.length > 1 ? `${n.commits.length} commits` : count(pagesOf(n))}${drafting(n) && tab !== 'draft' ? '<br><span class="open">Not committed</span>' : n.state === 'sort' ? '<br>To sort' : ''}`}</span></span>`;
  line.firstChild.onclick = () => openNote(n);
  line.append(
    button(icon(I.more), (e) => menu(e.currentTarget, options(n)), {
      class: 'more',
      'aria-label': `Options for ${name}`,
    }),
  );
  return div('card', b, line);
}

/* ---------- options for a note ---------- */
function menu(from, list, cls = '') {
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
    if (touched === 'touch' && hidden && e.target === document.activeElement && e.target.matches('input'))
      e.target.blur();
  },
  true,
);
function ask(title, value, label, done, optional = false) {
  const back = div('back dark');
  back.innerHTML = `<form class="ask"><h1>${esc(title)}</h1><input aria-label="${esc(title)}" autocomplete="off"><div class="end"><button type="button" class="plain">Cancel</button><button class="go">${esc(label)}</button></div></form>`;
  const input = back.querySelector('input');
  input.value = value;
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
/** Built on the spot, so it also works away from your computer, and iPadOS lets the share sheet open. */
async function sharePdf(n) {
  if (!drawable(n.note.pages) && !(await ready(n.note.pages)))
    return toast('An image in this note isn’t on this device yet. Connect to your computer and try again.');
  const jpgs = n.note.pages.map((_, i) => {
    const c = thumb(n.note, 1620, i),
      b = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]);
    c.width = 0;
    return Uint8Array.from(b, (x) => x.charCodeAt(0));
  });
  const file = new File(
    [makePdf(jpgs)],
    `${
      nameOf(n)
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .trim() || 'Note'
    }.pdf`,
    { type: 'application/pdf' },
  );
  if (navigator.canShare?.({ files: [file] }))
    return navigator.share({ files: [file] }).catch((e) => {
      if (e.name !== 'AbortError') toast('The PDF couldn’t be shared. Try again.');
    });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}
function options(n) {
  if (n.state === 'gone')
    return [
      [
        'Put back',
        () => {
          n.state = n.was ?? 'draft';
          delete n.gone;
          keep(n);
          render();
          toast(
            n.state === 'draft'
              ? 'Back in Not committed'
              : n.state === 'sort'
                ? 'Back in To sort'
                : 'Back in your notes',
          );
        },
      ],
    ];
  const list = [
    ...(n.commits?.length ? [['History', () => history(n)]] : []),
    ['Share as PDF', () => sharePdf(n)],
    [
      'Rename',
      () =>
        ask('Rename note', n.title, 'Rename', (v) => {
          n.title = v;
          delete n.edit;
          keep(n);
          render();
        }),
    ],
    [
      'Duplicate',
      () => {
        const { rev, acked, sent, read, pictured, ...own } = structuredClone(n),
          c = {
            ...own,
            id: crypto.randomUUID(),
            title: `${n.title || (n.state === 'draft' ? 'Untitled' : nameOf(n))} copy`,
            when: Date.now(),
          };
        c.ink = crypto.randomUUID();
        items.splice(items.indexOf(n), 0, c);
        keep(c);
        render();
        toast('Duplicated');
      },
    ],
  ];
  if (n.state === 'draft')
    list.push([
      'Commit',
      () => {
        const before = n.commits;
        commitNote(n)
          .then(() => {
            render();
            toast('Committed to To sort', () => {
              n.state = 'draft';
              n.commits = before;
              keep(n);
              render();
            });
          })
          .catch(() => {});
      },
    ]);
  if (n.state === 'filed' && changed(n))
    list.push([
      'Commit changes',
      () =>
        ask(
          'What changed?',
          '',
          'Commit',
          (m) =>
            commitNote(n, m)
              .then(() => {
                render();
                toast('Committed');
              })
              .catch(() => {}),
          true,
        ),
    ]);
  if (n.state === 'filed')
    list.push([
      'Move back to To sort',
      () => {
        n.state = 'sort';
        n.choice = { subject: n.subject, project: n.project ?? '', tags: n.tags ?? [] };
        n.touched = true;
        pick = n.id;
        keep(n);
        render();
        toast('Moved to To sort');
      },
    ]);
  list.push([
    'Delete',
    () => {
      n.was = n.state;
      n.state = 'gone';
      n.gone = Date.now();
      keep(n);
      render();
      toast('Moved to Recently deleted', () => {
        n.state = n.was;
        delete n.gone;
        keep(n);
        render();
      });
    },
    { class: 'bad' },
  ]);
  return list;
}
function renderSearch() {
  const found = items.filter(
    (n) =>
      n.state !== 'gone' &&
      [nameOf(n), n.about, n.subject, n.project, (n.tags ?? []).join(' '), textOf(n)]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  $('#main').replaceChildren(
    found.length
      ? grid(found)
      : empty(`No notes mention “${query}”. Try a word from the page, a title or a tag.`),
  );
}
function renderPlace(live, filed, gone) {
  const shown =
    subject === GONE
      ? gone
      : subject.startsWith('project:')
        ? filed.filter((n) => n.project === subject.slice(8))
        : subject
          ? filed.filter((n) => n.subject === subject)
          : live;
  const list = shown.length
      ? grid(shown)
      : empty(
          subject
            ? `Nothing in ${named(subject)} yet. Notes land here when you file them from To sort.`
            : 'Your notes show up here. Tap New note to start writing.',
        ),
    moves = subject === GONE ? [] : filed.filter(moving).map(moveCard);
  if (subject === GONE)
    list.prepend(
      Object.assign(document.createElement('p'), {
        className: 'dim wide-row',
        textContent: 'Deleted notes stay here for 30 days. Use the dots to put one back.',
      }),
    );
  if (moves.length) list.prepend(div('moves wide-row', ...moves));
  return list;
}
/** A filed note changed and Claude, reading the new commit, thinks it belongs elsewhere. It stays put until you say so. */
const moving = (n) => {
  const g = guessOf(n);
  return (
    g &&
    n.read.status === 'done' &&
    n.settled !== n.read.ink &&
    last(n)?.ink === n.read.ink &&
    (g.subject !== n.subject || (g.project && g.project !== n.project))
  );
};
function moveCard(n) {
  const g = guessOf(n),
    to = [g.project && g.project !== n.project && g.project, g.subject !== n.subject && g.subject]
      .filter(Boolean)
      .join(', '),
    text = Object.assign(document.createElement('p'), {
      textContent: `“${nameOf(n)}” has changed. Claude suggests ${to}.`,
    });
  return div(
    'move',
    text,
    button(
      'Leave it',
      () => {
        n.settled = n.read.ink;
        keep(n);
        render();
      },
      { class: 'plain' },
    ),
    button(
      'Move',
      () => {
        const { subject: s, project: p, settled } = n;
        Object.assign(n, { subject: g.subject, project: g.project || n.project, settled: n.read.ink });
        keep(n);
        render();
        toast(`Moved to ${to}`, () => {
          Object.assign(n, { subject: s, project: p, settled });
          keep(n);
          render();
        });
      },
      { class: 'go' },
    ),
  );
}
/** Asked once. Sorting sends pages away from your own devices, so it's off until you say yes. */
function offer() {
  if (!setup.known || setup.ai !== null) return [];
  const say = Object.assign(document.createElement('p'), {
    textContent:
      'Let Claude sort your notes? When you commit, pictures of the pages are sent to Anthropic, using the Claude login on your computer. It suggests a title, subject and project. You decide.',
  });
  return [
    div(
      'move offer',
      say,
      button('No thanks', () => choose(false), { class: 'plain' }),
      button('Turn on', () => choose(true), { class: 'go' }),
    ),
  ];
}
async function choose(ai) {
  try {
    await getSetup({ ai });
    toast(ai ? 'Claude will read committed notes' : 'Sorting stays off');
    render();
    sync.run();
  } catch {
    toast('Your computer can’t be reached. Try again when it can.');
  }
}
async function getSetup(change) {
  const r = await fetch(
    '/api/settings',
    change
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) }
      : {},
  );
  if (!r.ok) throw new Error('No settings');
  const was = JSON.stringify(setup);
  setup = { ...(await r.json()), known: true };
  localStorage.setItem('setup', JSON.stringify(setup));
  if (JSON.stringify(setup) !== was) soften(true);
}
function renderSort(list) {
  if (!list.length) return empty('Everything is sorted. Commit a note and it shows up here.', I.tray);
  const n = list.find((x) => x.id === pick) ?? list[0];
  pick = n.id;
  const guess = guessOf(n);
  n.choice ??= { subject: '', project: '', tags: [] };
  if (guess && !n.touched)
    n.choice = { subject: guess.subject, project: guess.project ?? '', tags: [...guess.tags] };
  const rows = list.map((x) => {
    const b = button(
      '',
      () => {
        pick = x.id;
        render();
      },
      { class: 'row', 'aria-current': x === n },
    );
    b.append(paper(x));
    b.insertAdjacentHTML(
      'beforeend',
      `<span><b>${esc(nameOf(x))}</b><span class="dim">${guessOf(x) ? `${esc(guessOf(x).subject)}?` : failed(x) ? 'Needs a subject' : x.pictured === x.ink && !dirty(x) ? (setup.ai ? 'Claude is reading' : 'Pick a subject') : 'Waiting to be sent'}</span></span>`,
    );
    return b;
  });
  const big = button('', () => openNote(n), { 'aria-label': 'Open the note' });
  big.append(paper(n, 960));
  const f = div('form scroll'),
    sec = (h, ...k) => {
      const d = div('', ...k);
      d.insertAdjacentHTML('afterbegin', `<h2>${h}</h2>`);
      return d;
    };
  const title = document.createElement('input');
  title.value = n.edit ?? (n.title || guess?.title || '');
  title.placeholder = 'Title';
  title.setAttribute('aria-label', 'Title');
  title.oninput = () => (n.edit = title.value);
  const say = document.createElement('p');
  say.className = 'say' + (failed(n) ? ' bad' : '');
  if (!setup.ai && !guess) say.textContent = 'Pick a subject, and a project if it has one.';
  else
    say.textContent = failed(n)
      ? 'Claude couldn’t read this page. The note is safe. Pick a subject, or try again.'
      : guess
        ? 'Suggested by Claude. Change anything that’s off.'
        : n.pictured === n.ink && !dirty(n)
          ? 'Claude is reading the page. You can file it yourself without waiting.'
          : 'Saved on this device. Claude reads it once it reaches your computer. You can file it yourself without waiting.';
  const add = button(
    'New subject',
    () =>
      addSubject((v) => {
        n.choice.subject = v;
        n.touched = true;
        render();
      }),
    { class: 'chip new' },
  );
  f.append(
    sec('Title', title),
    sec(
      'Subject',
      div(
        'chips',
        ...[...new Set([...subjects(), guess?.subject, n.choice.subject])].filter(Boolean).map((s) =>
          button(
            esc(s),
            () => {
              n.choice.subject = s;
              n.touched = true;
              render();
            },
            { class: 'chip', 'aria-pressed': n.choice.subject === s },
          ),
        ),
        add,
      ),
    ),
  );
  const none = button(
    'New project',
    () =>
      addProject((v) => {
        n.choice.project = v;
        n.touched = true;
        render();
      }),
    { class: 'chip new' },
  );
  f.append(
    sec(
      'Project',
      div(
        'chips',
        ...[...new Set([...projects(), n.choice.project])].filter(Boolean).map((s) =>
          button(
            esc(s),
            () => {
              n.choice.project = n.choice.project === s ? '' : s;
              n.touched = true;
              render();
            },
            { class: 'chip', 'aria-pressed': n.choice.project === s },
          ),
        ),
        none,
      ),
    ),
  );
  if (n.choice.tags.length)
    f.append(
      sec(
        'Tags',
        div(
          'chips',
          ...n.choice.tags.map((t) =>
            button(
              esc(t) + icon(I.x),
              () => {
                n.choice.tags = n.choice.tags.filter((x) => x !== t);
                n.touched = true;
                render();
              },
              { class: 'tag', 'aria-label': `Remove tag ${t}` },
            ),
          ),
        ),
      ),
    );
  f.append(say);
  if (n.choice.subject)
    f.append(
      button(
        `File in ${esc(n.choice.project || n.choice.subject)}`,
        () => {
          const { state, subject: s0, project, tags, title: t0, choice, settled } = n,
            before = { state, subject: s0, project, tags, title: t0, choice, settled };
          Object.assign(n, {
            state: 'filed',
            subject: n.choice.subject,
            project: n.choice.project,
            settled: n.read?.ink,
            tags: n.choice.tags,
            title: title.value.trim() || 'Untitled',
          });
          delete n.edit;
          keep(n);
          render();
          toast(`Filed in ${n.project || n.subject}`, () => {
            Object.assign(n, before);
            pick = n.id;
            tab = 'sort';
            keep(n);
            render();
          });
        },
        { class: 'go' },
      ),
    );
  if (failed(n))
    f.append(
      button(
        'Try again',
        async () => {
          try {
            const r = await fetch(`/api/notes/${n.id}/read`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            });
            if (!r.ok) throw 0;
            sync.run();
            toast('Claude is trying again');
          } catch {
            toast('Couldn’t reach your computer. Check that Tailscale is on.');
          }
        },
        { class: 'plain' },
      ),
    );
  return div('sort', div('list scroll', ...rows), div('view', div('', big)), f);
}

/* ---------- writing ---------- */
const PENS = [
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
const RANGE = { pen: [0.4, 80], marker: [6, 160], eraser: [4, 200] };
let ink,
  open = null,
  kind = 'pen',
  color = { pen: 0, marker: 0 },
  size = { pen: 3.2, marker: 32, eraser: 24 },
  savedAt = Promise.resolve(),
  timer;

const store = (...n) =>
  (savedAt = save(...n).catch((e) => {
    toast('This device couldn’t save the page. Keep the note open and free up some space.');
    throw e;
  }));
/** Save a change here now, and send it to your computer shortly. */
function keep(n) {
  touch(n);
  n.ink ??= crypto.randomUUID();
  store(n).catch(() => {});
  sync.soon(600);
}
const flush = () => {
  if (timer) {
    clearTimeout(timer);
    timer = null;
    if (open) store(open).catch(() => {});
  }
};
const everything = () => (open && !items.includes(open) ? [open, ...items] : items);
const sync = createSync({
  list: everything,
  busy: (n) => n === open,
  extras,
  put: (notes) => store(...notes),
  add: (n) => {
    items.push(n);
    items.sort((a, b) => b.when - a.when);
  },
  drop: async (n) => {
    await remove(n.id);
    items = items.filter((x) => x !== n);
  },
  image: (id) => storedImage(id),
  pictures: async (n, i) =>
    (drawable(n.note.pages) || (await ready(n.note.pages))) &&
    new Promise((ok, no) => {
      const c = thumb(n.note, 1620, i);
      c.toBlob(
        (b) => {
          c.width = 0;
          b ? ok(b) : no(new Error('No picture'));
        },
        'image/jpeg',
        0.9,
      );
    }),
  blob: (id) => storedCommit(id),
  split: (n) => toast(`“${n.title}” was also changed on another device. Both are kept.`),
  changed: () => soften(),
});
// News from your computer redraws the lists, but never under a finger that is typing or choosing.
let shownState = '';
function soften(force) {
  where();
  const now = JSON.stringify(
    items.map((n) => [n.id, n.stamp, n.state, n.read, n.pictured === n.ink, dirty(n)]),
  );
  if (
    (now === shownState && !force) ||
    $('#library').hidden ||
    document.activeElement?.matches('input') ||
    document.querySelector('.back')
  )
    return;
  shownState = now;
  const keepAt = [...document.querySelectorAll('.scroll')].map((x) => x.scrollTop);
  render();
  document.querySelectorAll('.scroll').forEach((x, i) => {
    x.scrollTop = keepAt[i] ?? 0;
  });
}
const CLOUD = '<path d="M7 18.500h10a4 4 0 0 0 .600-7.950A6 6 0 0 0 6.100 10 4.300 4.300 0 0 0 7 18.500z"/>';
function where() {
  const { state, waiting } = sync.status(),
    el = $('#sync'),
    many = `${waiting} note${waiting === 1 ? '' : 's'}`,
    bad = state === 'offline' || state === 'refused';
  el.innerHTML =
    icon(
      CLOUD +
        (bad
          ? '<path d="M4 4l16 16"/>'
          : waiting || state === 'new'
            ? ''
            : '<path d="m9 14 2.200 2 3.800-4"/>'),
    ) +
    `<span>${bad ? (waiting ? `${waiting} waiting to send` : 'Computer not reachable') : waiting || state === 'new' ? 'Sending' : 'Synced'}</span>`;
  el.className = bad ? 'warn' : '';
  const say =
    state === 'offline'
      ? `Your computer can’t be reached. ${waiting ? `${many} ${waiting === 1 ? 'is' : 'are'} safe on this device and will be sent when it’s back.` : 'Everything was sent before that.'}`
      : state === 'refused'
        ? `Your computer couldn’t save ${many}. ${waiting === 1 ? 'It is' : 'They are'} safe on this device. Check that it has free space.`
        : waiting || state === 'new'
          ? 'Sending to your computer'
          : 'Every note is on your computer';
  el.setAttribute('aria-label', say);
  el.onclick = () => {
    toast(say);
    sync.run();
  };
  $('#show').style.color = bad ? 'var(--warn)' : '';
}
function write() {
  openNote({
    id: crypto.randomUUID(),
    state: 'draft',
    title: '',
    about: '',
    when: Date.now(),
    note: newNote(),
  });
}
function openNote(n) {
  if (n.state === 'gone') return toast('Put this note back first. Use the dots under it.');
  open = n;
  $('#library').hidden = true;
  $('#writer').hidden = false;
  ink ??= new Ink($('#sheet'), {
    onChange: () => {
      open.when = Date.now();
      touch(open, true);
      clearTimeout(timer);
      timer = setTimeout(flush, 200);
      sync.soon(2500);
      bar();
    },
    onView: (k) => {
      $('#where').textContent = `Page ${k.page + 1} of ${k.note.pages.length}`;
      const z = $('#zoom');
      if (z) z.textContent = `${Math.round(k.zoom * 100)}%`;
      placeQuick();
    },
    onSelect: quick,
  });
  bar();
  ink.open(n.note);
  setTool(kind);
  bar();
}
const CLOCK = '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>';
/** The commits of a note that this device has, fetching the rest from the computer when `all` is set. */
async function commitsOf(n, everything = false) {
  const m = new Map();
  await Promise.all(
    (n.commits ?? []).map(async (c) => {
      let b = await storedCommit(c.id).catch(() => null);
      if (!b && everything)
        try {
          const r = await fetch(`/api/commits/${c.id}`, { signal: AbortSignal.timeout(8000) });
          if (r.ok) {
            b = await r.json();
            await keepCommit(b);
          }
        } catch {
          /* not reachable now */
        }
      if (b) m.set(c.id, b);
    }),
  );
  return m;
}
/** The commit and the note that points to it are saved together, or neither is. */
async function commitNote(n, message = '') {
  const r = record(n, await commitsOf(n), message),
    before = { state: n.state, commits: n.commits, stamp: n.stamp, when: n.when };
  if (r) n.commits = [...(n.commits ?? []), r.entry];
  else if (last(n)) n.commits = [...n.commits.slice(0, -1), { ...last(n), ink: n.ink }];
  if (n.state === 'draft') n.state = 'sort';
  n.when = Date.now();
  touch(n);
  try {
    await (savedAt = saveCommit(n, ...(r ? [r.blob] : [])));
  } catch (e) {
    Object.assign(n, before);
    toast('This device couldn’t save the commit. Your note is unchanged. Free up some space and try again.');
    throw e;
  }
  sync.soon(300);
}
const messageOf = (n, c, i) => c.message || n.read?.said?.[c.id] || (i ? 'Update' : 'First version');
/** Notes that share a project, tags or telling words. */
function related(n) {
  const words = (x) =>
      new Set(
        `${nameOf(x)} ${(x.tags ?? guessOf(x)?.tags ?? []).join(' ')} ${textOf(x)}`
          .toLowerCase()
          .match(/\p{L}{5,}/gu) ?? [],
      ),
    mine = words(n);
  return items
    .filter((x) => x !== n && x.state !== 'gone' && x.commits?.length)
    .map((x) => {
      const w = words(x);
      let hit = 0;
      for (const k of mine) if (w.has(k)) hit++;
      return [
        x,
        (n.project && x.project === n.project ? 4 : 0) +
          (x.tags ?? []).filter((t) => n.tags?.includes(t)).length * 2 +
          (hit / Math.sqrt(Math.max(4, w.size))) * 2,
      ];
    })
    .filter(([, s]) => s >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([x]) => x);
}
async function history(n) {
  const blobs = await commitsOf(n, true);
  $('#library').hidden = true;
  showHistory(n, blobs, {
    button,
    div,
    icon,
    esc,
    ago,
    name: nameOf,
    message: messageOf,
    related,
    onClose: () => {
      $('#library').hidden = false;
      render();
    },
    onOpen: (other = n) => openNote(other),
    onRestore: (pages, paper) => {
      const was = { pages: n.note.pages, paper: n.note.paper, ink: n.ink };
      n.note.pages = structuredClone(pages);
      n.note.paper = paper;
      n.when = Date.now();
      touch(n, true);
      keep(n);
      render();
      toast('Restored. Commit it to keep it as the latest version.', () => {
        n.note.pages = was.pages;
        n.note.paper = was.paper;
        keep(n);
        n.ink = was.ink;
        store(n).catch(() => {});
        render();
      });
    },
  });
}
async function close() {
  ink.finish();
  flush();
  const n = open,
    empty = blank(n);
  if (empty && n.state === 'draft') {
    if (n.rev) {
      n.state = 'gone';
      n.was = 'draft';
      n.gone = Date.now();
      keep(n);
    } else {
      items = items.filter((x) => x !== n);
      savedAt
        .catch(() => {})
        .then(() => remove(n.id))
        .catch(() => {});
    }
  } else if (!items.includes(n)) items.unshift(n);
  sync.soon(300);
  open = null;
  $('#writer').hidden = true;
  $('#library').hidden = false;
  $('#check').hidden = true;
  render();
  renew();
}
function setTool(k) {
  kind = k;
  ink.tool =
    k === 'eraser'
      ? { tool: k, color: '', size: size.eraser }
      : { tool: k, color: (k === 'pen' ? PENS : MARKS)[color[k]][1], size: size[k] };
  bar();
}
// The tools the hand reaches for all the time sit together in the left middle; the rest is at the two ends.
const SIDE = 'tools-on-right',
  onRight = () => localStorage.getItem(SIDE) === '1';
function bar() {
  const b = (d, label, act, a = {}) =>
      button(d.startsWith('<i') ? d : icon(d), act, { 'aria-label': label, ...a }),
    gap = () => Object.assign(document.createElement('span'), { className: 'gap' });
  const list = kind === 'marker' ? MARKS : PENS,
    k = kind === 'marker' ? 'marker' : 'pen';
  const back = button(`${icon(I.back)}Notes`, close, { class: 'back-to', 'aria-label': 'Back to notes' }),
    name = button(
      esc(open.title || (open.state === 'draft' ? 'Untitled' : nameOf(open))),
      () => {
        const n = open;
        ask('Rename note', n.title, 'Rename', (v) => {
          n.title = v;
          delete n.edit;
          if (n !== open) return (keep(n), render());
          touch(n);
          if (!blank(n)) store(n).catch(() => {});
          bar();
        });
      },
      { class: 'name', 'aria-label': 'Rename note' },
    );
  const main = div(
    'main',
    b(I.undo, 'Undo', () => ink.undo(), ink?.undoStack.length ? {} : { disabled: '' }),
    b(I.redo, 'Redo', () => ink.redo(), ink?.redoStack.length ? {} : { disabled: '' }),
    gap(),
    ...[
      ['pen', 'Pen'],
      ['eraser', 'Eraser'],
      ['marker', 'Highlighter'],
    ].map(([t, name]) => b(I[t], name, () => setTool(t), { class: 'tool', 'aria-pressed': kind === t })),
    gap(),
    ...list.map(([name, c], i) =>
      b(
        `<i style="background:${c}"></i>`,
        name,
        () => {
          color[k] = i;
          if (ink.sel) {
            ink.edit({ color: c });
            if (kind !== 'eraser') setTool(kind);
            else bar();
          } else setTool(k);
        },
        { class: 'ink', 'aria-pressed': kind === k && color[k] === i },
      ),
    ),
    gap(),
    slider(
      `${kind === 'pen' ? 'Pen' : kind === 'marker' ? 'Highlighter' : 'Eraser'} size`,
      kind,
      () => size[kind],
      (v) => {
        size[kind] = ink.tool.size = v;
        if (ink.sel && kind !== 'eraser') ink.edit({ size: v });
      },
      () => (kind === 'eraser' ? '#8b93a1' : ink?.tool.color),
    ),
    gap(),
    b(I.insert, 'Insert', (e) => inserts(e.currentTarget)),
    b(I.photo, 'Add image', () => $('#photos').click()),
  );
  const more = (e) =>
    menu(e.currentTarget, [
      ...[
        ['lined', 'Lined paper'],
        ['grid', 'Grid paper'],
        ['blank', 'Blank paper'],
      ].map(([k, name]) => [
        `${icon(I[k])}${name}`,
        () => ink.setPaper(k),
        { class: 'with', 'aria-pressed': open.note.paper === k },
      ]),
      ...(open.commits?.length
        ? [
            [
              `${icon(CLOCK)}History`,
              () => {
                const n = open;
                close();
                history(n);
              },
              { class: 'with part' },
            ],
          ]
        : []),
      [
        `${icon(I.share)}Share as PDF`,
        () => {
          ink.finish();
          sharePdf(open);
        },
        { class: 'with' },
      ],
      [`${icon(I.gauge)}Pencil check`, check, { class: 'with' }],
    ]);
  const right = div(
    '',
    button(`${Math.round((ink?.zoom ?? 1) * 100)}%`, () => ink.toggleZoom(), {
      id: 'zoom',
      'aria-label': 'Whole page or full width',
    }),
    b(I.add, 'Add page', () => ink.addPage()),
    b(I.more, 'Paper and more', more),
    button(changed(open) ? 'Commit' : 'Done', () => (changed(open) || ink.live ? commit() : close()), {
      class: 'go',
    }),
  );
  $('#bar').className = onRight() ? 'swap' : '';
  $('#bar').replaceChildren(div('top', div('', back), name, right), main);
}
/** Slide from the smallest point to the largest. The dot shows the true size on the page while you slide. */
function slider(label, tool, get, set, tint) {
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
      const d = Math.max(1, get() * ink.scale * (tool === 'pen' ? 0.9 : 1));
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

/* ---------- images ---------- */
imagesFrom(async (id) => {
  const here = await storedImage(id).catch(() => null);
  if (here) return here;
  const r = await fetch(`/api/images/${id}`, { signal: AbortSignal.timeout(20e3) });
  if (!r.ok) return null;
  const p = { id, type: r.headers.get('content-type'), data: await r.arrayBuffer(), at: Date.now() };
  await keepImage(p).catch(() => {});
  return p;
});
onPicture(() => {
  if (open) {
    ink.paint();
    ink.paintLive();
  }
});
async function addImages(files) {
  const n = open,
    list = [...files].filter((f) => f.type.startsWith('image/'));
  if (!n || !list.length) return;
  let i = 0;
  for (const f of list) {
    let p;
    try {
      p = await prepare(f);
    } catch {
      toast('That image couldn’t be opened. Try a JPEG or PNG.');
      continue;
    }
    try {
      await keepImage(p);
    } catch {
      return toast('This device couldn’t save the image. Free up some space and try again.');
    }
    if (open !== n) return;
    n.images = [...new Set([...(n.images ?? []), p.id])];
    const d = 36 * i++;
    await ready([{ strokes: [{ kind: 'image', pic: p.id }] }]);
    if (open !== n) return;
    ink.insert((x, y) => place(p, x + d, y + d));
  }
}
$('#photos').onchange = (e) => {
  addImages(e.target.files).finally(() => {
    e.target.value = '';
  });
};
addEventListener('paste', (e) => {
  if (open && !e.target.matches?.('input') && e.clipboardData.files.length) {
    e.preventDefault();
    addImages(e.clipboardData.files);
  }
});
$('#sheet').addEventListener('dragover', (e) => e.preventDefault());
$('#sheet').addEventListener('drop', (e) => {
  e.preventDefault();
  addImages(e.dataTransfer.files);
});

/* ---------- inserts and templates ---------- */
const BOOK = '<path d="M7 4h10v16l-5-4-5 4z"/>',
  DEFAULT = { color: '#16213d', size: 3 },
  ONDARK = { '#16213d': '#f1f5ff', '#1f5fe0': '#8ab6ff', '#cf3350': '#ff93a6', '#17805a': '#58d6ae' };
const night = matchMedia('(prefers-color-scheme: dark)');
const templates = () => extras.all().filter((x) => x.kind === 'template' && !x.gone),
  saveOne = (t) => extras.put({ ...t, kind: 'template' });
const KIND = {
  chart: 'Chart',
  numbers: 'Number line',
  matrix: 'Matrix',
  table: 'Table',
  network: 'Neural network',
  checklist: 'Checklist',
  line: 'Line',
  ellipse: 'Circle',
  rect: 'Box',
  poly: 'Triangle',
};
function saveTemplate() {
  const o = ink.sel.item;
  ask('Save as template', o.name ?? KIND[o.kind], 'Save', (name) => {
    if (saveOne(asTemplate(o, name))) toast(`Saved. Find “${name}” under Insert.`);
  });
}
function inserts(from) {
  let shut;
  const picture = (o) => {
    const thick = o.size,
      b = reach({ ...o, size: 3 }),
      el = document.createElement('canvas'),
      c = el.getContext('2d'),
      w = b[2] - b[0],
      h = b[3] - b[1],
      s = Math.min(196 / w, 128 / h, 1.5);
    el.width = 200;
    el.height = 132;
    c.translate(100 - (b[0] + w / 2) * s, 66 - (b[1] + h / 2) * s);
    c.scale(s, s);
    drawStroke(c, {
      ...o,
      color: (night.matches && ONDARK[o.color]) || o.color,
      size: Math.max(3.2 / s, Math.min(thick, 20 / s)),
    });
    return `<img alt="" src="${el.toDataURL()}">`;
  };
  const tile = (o, name, make) =>
    button(`${picture(o)}<span>${esc(name)}</span>`, () => {
      shut();
      ink.insert(make);
    });
  const head = (text) => Object.assign(document.createElement('p'), { className: 'dim', textContent: text }),
    mine = templates();
  const own = mine.map((t) =>
    div(
      'tile',
      tile(fromTemplate(t, 0, 0), t.name, (x, y) => fromTemplate(t, x, y)),
      button(
        icon(I.more),
        (e) =>
          menu(e.currentTarget, [
            [
              'Rename',
              () => {
                shut();
                ask('Rename template', t.name, 'Rename', (v) => {
                  saveOne({ ...t, name: v });
                });
              },
            ],
            [
              'Delete',
              () => {
                shut();
                saveOne({ ...t, gone: true });
                toast(`Deleted “${t.name}”`, () => saveOne(t));
              },
              { class: 'bad' },
            ],
          ]),
        { class: 'dots', 'aria-label': `Options for ${t.name}` },
      ),
    ),
  );
  shut = menu(
    from,
    [
      head(
        mine.length
          ? 'My templates'
          : 'To make your own template, pick something on the page and tap the bookmark.',
      ),
      ...own,
      ...(mine.length ? [head('Start fresh')] : []),
      ...Object.keys(INSERTS).map((name) =>
        tile(build(name, 0, 0, DEFAULT), name, (x, y) => build(name, x, y, DEFAULT)),
      ),
    ],
    'grid',
  );
}

/* ---------- quick settings for the picked shape or graph ---------- */
const LOCK = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  OPEN = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.500-2"/>',
  COPY =
    '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
  BIN = '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500"/>',
  DASH = '<path d="M3 12h4M10 12h4M17 12h4"/>',
  FILL =
    '<circle cx="12" cy="12" r="8"/><path d="M6.500 17.500 17.500 6.500M4.500 13.500l9-9M10.500 19.500l9-9"/>';
/** − 5 +, with hold to keep going. Built once per bar, it changes its own number so a held button isn't replaced under the finger. */
function stepper(label, get, change) {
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
const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  pretty = (v) => String(v).replace('-', '−');
let quickFor = '';
function quick(sel, dragging = false) {
  const el = $('#quick');
  if (!sel || dragging) {
    el.hidden = true;
    if (!sel) quickFor = '';
    return;
  }
  const o = sel.item,
    now = () => ink.sel.item,
    val = (k) => now().o[k];
  // Counting up or down only changes the drawing. The bar is rebuilt when its buttons would differ.
  const key = JSON.stringify([
    o.id,
    o.color,
    o.locked,
    o.dash,
    o.fill,
    o.kind === 'poly' && isPerfect(o),
    isShape(o) && o.w === o.h,
    Object.entries(o.o)
      .filter(([, v]) => typeof v !== 'number' || o.kind === 'chart')
      .filter(([k]) => !['nx', 'ny', 'sx', 'sy'].includes(k))
      .map(([k, v]) => (Array.isArray(v) ? v.length : `${k}${v}`)),
  ]);
  el.hidden = false;
  if (key === quickFor) {
    el.querySelector('.size')?.refresh();
    return placeQuick();
  }
  quickFor = key;
  const b = (d, label, act, on) =>
    button(icon(d), act, {
      'aria-label': label,
      class: 'ic',
      ...(on === undefined ? {} : { 'aria-pressed': on }),
    });
  const flag = (label, k) =>
    button(label, () => ink.setting(k, !val(k)), { class: 'pick', 'aria-pressed': !!o.o[k] });
  const choose = (label, k, list) =>
    div(
      'seg',
      ...list.map(([v, name]) =>
        button(name, () => ink.setting(k, v), {
          'aria-pressed': o.o[k] === v,
          'aria-label': `${label}: ${name}`,
        }),
      ),
    );
  const count = (label, k, lo, hi) =>
    stepper(
      label,
      () => pretty(val(k)),
      (d) => {
        const v = between(val(k) + d, lo, hi);
        if (v !== val(k)) ink.setting(k, v);
      },
    );
  const pace = (label, k) =>
    stepper(
      label,
      () => pretty(val(k)),
      (d) => {
        const i = STEPS.indexOf(val(k)),
          v = STEPS[between((i < 0 ? 4 : i) + d, 0, STEPS.length - 1)];
        if (v !== val(k)) ink.setting(k, v);
      },
    );
  const more =
    {
      chart: () => [
        [
          count('Across', 'nx', 1, 20),
          pace('steps of', 'sx'),
          count('Up', 'ny', 1, 20),
          pace('steps of', 'sy'),
        ],
        [
          choose('Shows', 'q', [
            [1, 'Corner'],
            [2, 'Top half'],
            [4, 'All four'],
          ]),
          flag('Numbers', 'nums'),
          flag('Grid', 'grid'),
          button(
            `${esc(CURVES[o.o.curve][0].split(',')[0])}`,
            (e) =>
              menu(
                e.currentTarget,
                Object.entries(CURVES).map(([k, [name]]) => [esc(name), () => ink.setting('curve', k)]),
              ),
            { class: 'pick', 'aria-label': 'Curve', 'aria-pressed': o.o.curve !== 'none' },
          ),
        ],
      ],
      numbers: () => [
        [
          ['From', 'from'],
          ['To', 'to'],
        ]
          .map(([label, k]) =>
            stepper(
              label,
              () => pretty(val(k)),
              (d) => {
                const { from, to, by } = now().o,
                  v = +(val(k) + d * by).toFixed(4),
                  n = (k === 'from' ? to - v : v - from) / by;
                if (n >= 1 && n <= 40.001) ink.setting(k, v);
              },
            ),
          )
          .concat(pace('Count by', 'by'), flag('Numbers', 'nums')),
      ],
      matrix: () => [
        [count('Rows', 'rows', 1, 10), count('Columns', 'cols', 1, 10)],
        [
          choose('Brackets', 'br', [
            ['square', '[ ]'],
            ['round', '( )'],
            ['bars', '| |'],
          ]),
          choose('Inside', 'fill', [
            ['empty', 'Empty'],
            ['zeros', 'Zeros'],
            ['identity', 'Identity'],
          ]),
        ],
      ],
      table: () => [
        [count('Rows', 'rows', 1, 20), count('Columns', 'cols', 1, 12), flag('Heading line', 'head')],
      ],
      network: () => {
        const size = (i) =>
          stepper(
            '',
            () => val('layers')[i],
            (d) => {
              const L = [...val('layers')];
              L[i] = between(L[i] + d, 1, 16);
              if (L[i] !== val('layers')[i]) ink.setting('layers', L);
            },
          );
        return [
          [
            stepper(
              'Layers',
              () => val('layers').length,
              (d) => {
                const L = [...val('layers')];
                if (d > 0 && L.length < 6) L.splice(-1, 0, L.at(-2) ?? 3);
                else if (d < 0 && L.length > 2) L.splice(-2, 1);
                else return;
                ink.setting('layers', L);
              },
            ),
            flag('Links', 'links'),
          ],
          [
            Object.assign(document.createElement('span'), {
              className: 'hint',
              textContent: 'Circles in each',
            }),
            ...o.o.layers.map((_, i) => size(i)),
          ],
        ];
      },
      checklist: () => [[count('Boxes', 'n', 1, 16)]],
      line: () => [
        [
          choose('Ends', 'ends', [
            ['none', 'Line'],
            ['one', 'Arrow'],
            ['both', 'Both ends'],
          ]),
          ...(o.o.ends === 'one'
            ? [
                button(
                  'Flip',
                  () => {
                    const { a, b } = now();
                    ink.swap({ ...now(), a: b, b: a });
                  },
                  { class: 'pick' },
                ),
              ]
            : []),
        ],
      ],
      poly: () => [
        [
          stepper(
            'Sides',
            () => now().v.length,
            (d) => {
              const n = between(now().v.length + d, 3, 10);
              if (n !== now().v.length) ink.swap(withSides(now(), n), 'sides');
            },
          ),
        ],
      ],
    }[o.kind]?.() ?? [];
  const common = [
    ...PENS.map(([name, c]) =>
      button(`<i style="background:${c}"></i>`, () => ink.edit({ color: c }), {
        class: 'ink',
        'aria-label': name,
        'aria-pressed': o.color === c,
      }),
    ),
    b(DASH, 'Dashed', () => ink.edit({ dash: !o.dash }), !!o.dash),
  ];
  common.push(
    slider(
      'Line size',
      o.mark ? 'marker' : 'pen',
      () => now().size,
      (v) => ink.edit({ size: v }),
      () => now().color,
    ),
  );
  if (isShape(o) && o.kind !== 'line')
    common.push(b(FILL, 'Shaded', () => ink.edit({ fill: !o.fill }), !!o.fill));
  if (isShape(o) && o.kind !== 'line' && !isPerfect(o))
    common.push(
      button(
        { ellipse: 'Make a circle', rect: 'Make a square', poly: 'Equal sides' }[o.kind],
        () => ink.swap(perfect(now()), 'perfect'),
        { class: 'pick' },
      ),
    );
  const lock = b(
    o.locked ? LOCK : OPEN,
    o.locked ? 'Unlock' : 'Lock in place',
    () => ink.edit({ locked: !now().locked }),
    !!o.locked,
  );
  if (o.locked) {
    lock.append('Unlock');
    lock.classList.add('wide-ic');
    el.replaceChildren(
      div(
        'line',
        Object.assign(document.createElement('span'), { className: 'hint', textContent: 'Locked in place' }),
        lock,
      ),
    );
  } else if (o.kind === 'image')
    el.replaceChildren(
      div(
        'line',
        lock,
        b(COPY, 'Duplicate', () => ink.duplicate()),
        b(BIN, 'Delete', () => ink.removePicked()),
      ),
    );
  else
    el.replaceChildren(
      ...more.map((r) => div('line', ...r)),
      div(
        'line',
        ...common,
        Object.assign(document.createElement('span'), { className: 'gap' }),
        lock,
        b(BOOK, 'Save as template', saveTemplate),
        b(COPY, 'Duplicate', () => ink.duplicate()),
        b(BIN, 'Delete', () => ink.removePicked()),
      ),
    );
  placeQuick();
}
/** Above the object, where the writing hand isn't; otherwise below, otherwise at the edge of the page. */
function placeQuick() {
  const el = $('#quick');
  if (el.hidden || !ink?.sel) return;
  const b = reach(ink.sel.item),
    s = ink.scale,
    up = $('#sheet').offsetTop,
    top = (b[1] + ink.sel.top - ink.sy) * s,
    bottom = (b[3] + ink.sel.top - ink.sy) * s,
    mid = ((b[0] + b[2]) / 2 - ink.sx) * s,
    w = el.offsetWidth,
    h = el.offsetHeight,
    room = isShape(ink.sel.item) || ink.sel.item.kind === 'image' ? 62 : 6;
  const y =
    top - room - h > 6
      ? top - room - h
      : bottom + 62 + h < ink.h - 6
        ? bottom + 62
        : top > ink.h - bottom
          ? 10
          : ink.h - h - 10;
  el.style.left = `${Math.round(Math.max(10, Math.min(ink.w - w - 10, mid - w / 2)))}px`;
  el.style.top = `${Math.round(up + y)}px`;
}
function commit() {
  ink.finish();
  flush();
  const first = !last(open);
  if (first && blank(open)) return toast('This note is empty. Write something first.');
  const box = $('#commit');
  box.hidden = false;
  box.innerHTML = `<form><h1>${first ? 'Commit' : 'Commit changes'}</h1><input name="message" placeholder="What changed (optional)" aria-label="What changed" autocomplete="off" ${first ? 'hidden' : ''}><input name="title" placeholder="Title (optional)" aria-label="Title" autocomplete="off"><input name="about" placeholder="What it's about (optional)" aria-label="What it's about" autocomplete="off"><p class="dim">${setup.ai ? (first ? 'Skip both if you like. Claude suggests a title and subject next.' : 'Leave “What changed” empty and Claude writes it.') : 'You can come back to this version at any time.'}</p><div class="end"><button type="button" class="plain">Keep writing</button><button class="go">Commit</button></div></form>`;
  const f = box.firstChild;
  f.title = '';
  f.elements.title.value = open.title;
  f.elements.about.value = open.about;
  f.querySelector('.plain').onclick = () => (box.hidden = true);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const n = open;
    document.activeElement?.blur();
    delete n.edit;
    Object.assign(n, { title: f.elements.title.value.trim(), about: f.elements.about.value.trim() });
    try {
      await commitNote(n, f.elements.message.value.trim());
    } catch {
      return;
    }
    box.hidden = true;
    close();
    if (n.state === 'sort') {
      tab = 'sort';
      pick = n.id;
    }
    render();
    toast(n.state === 'sort' ? 'Committed to To sort' : 'Committed');
  };
}

/* ---------- what the Pencil really sends ---------- */
let checking;
function results() {
  const s = ink.stats,
    d = [...s.delays].sort((a, b) => a - b),
    v = /Version\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '';
  return {
    input: s.type || 'nothing yet',
    safari: v,
    fullScreen: !!navigator.standalone || matchMedia('(display-mode: standalone)').matches,
    extraPoints: 'getCoalescedEvents' in PointerEvent.prototype,
    predicted: 'getPredictedEvents' in PointerEvent.prototype,
    pointsPerSecond: s.penMs ? Math.round((s.points / s.penMs) * 1000) : 0,
    pressure: s.pMax ? [+s.pMin.toFixed(2), +s.pMax.toFixed(2)] : null,
    delayMs: d.length ? +d[d.length >> 1].toFixed(1) : 0,
    slowestMs: d.length ? +d[Math.floor(d.length * 0.95)].toFixed(1) : 0,
    repeats: s.repeats,
    strokes: s.strokes,
    cutOff: s.cancelled,
    shapes: s.shapes,
    palms: s.palms,
    screen: [innerWidth, innerHeight, devicePixelRatio],
    touch: navigator.maxTouchPoints,
  };
}
function check() {
  const el = $('#check');
  el.hidden = !el.hidden;
  clearInterval(checking);
  if (el.hidden) return;
  const show = () => {
    if (el.hidden) return clearInterval(checking);
    const r = results();
    el.querySelector('dl').innerHTML = [
      ['Writing with', r.input === 'pen' ? 'Pencil' : r.input],
      ['Points per second', r.pointsPerSecond || '–'],
      ['Pressure', r.pressure ? r.pressure.join(' to ') : '–'],
      ['Delay in the page', r.delayMs ? `${r.delayMs} ms` : '–'],
      ['Strokes', r.strokes],
      ['Shapes straightened', r.shapes],
      ['Strokes cut off', r.cutOff],
      ['Resting hand ignored', r.palms],
      ['Full screen', r.fullScreen ? 'Yes' : 'No'],
      ['Safari', r.safari || '–'],
    ]
      .map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`)
      .join('');
  };
  el.innerHTML = '<h2>Pencil check</h2><dl></dl>';
  el.append(
    button(
      'Send to your computer',
      async () => {
        try {
          const r = await fetch('/api/pencil-check', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(results()),
          });
          if (!r.ok) throw 0;
          toast('Sent to your computer');
        } catch {
          toast('Couldn’t reach your computer. Check that Tailscale is on.');
        }
      },
      { class: 'go' },
    ),
  );
  show();
  checking = setInterval(show, 500);
}

$('#new').innerHTML = `${icon(I.write)}New note`;
$('#new').onclick = write;
$('#hide').innerHTML = $('#show').innerHTML = icon(I.side);
$('#prefs').innerHTML = icon(I.gear);
const fold = (on) => {
  localStorage.setItem('wide', on ? '1' : '');
  $('#library').classList.toggle('wide', on);
};
fold(localStorage.getItem('wide') === '1');
$('#hide').onclick = () => (slim.matches ? $('#library').classList.remove('drawer') : fold(true));
$('#show').onclick = () => (slim.matches ? $('#library').classList.add('drawer') : fold(false));
$('#shade').onclick = () => $('#library').classList.remove('drawer');
$('#prefs').onclick = (e) =>
  menu(e.currentTarget, [
    [
      setup.ai ? 'Turn off sorting by Claude' : 'Turn on sorting by Claude',
      () => {
        if (setup.ai) choose(false);
        else {
          setup.ai = null;
          setup.known = true;
          $('#library').classList.remove('drawer');
          render();
        }
      },
    ],
    [
      onRight() ? 'Put writing tools on the left' : 'Put writing tools on the right',
      () => {
        localStorage.setItem(SIDE, onRight() ? '' : '1');
        toast('Changed. You’ll see it when you open a note.');
      },
    ],
  ]);
$('#q').oninput = (e) => {
  query = e.target.value.trim().toLowerCase();
  render();
};
/** The page may be gone before a normal save lands. localStorage is written on the spot, so the last strokes are there next time. */
const pause = () => {
  if (!open) return;
  ink.finish();
  if (!timer) return;
  flush();
  try {
    localStorage.setItem('rescue', JSON.stringify(open));
    savedAt.then(() => localStorage.removeItem('rescue')).catch(() => {});
  } catch {
    /* too big: the normal save is under way */
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    sync.run();
    sync.stop();
  } else {
    sync.start();
    worker?.update().catch(() => {});
  }
});
addEventListener('pagehide', pause);
addEventListener('online', () => sync.run());

/* ---------- a new version of the app ---------- */
let worker,
  fresh = false;
const renew = () => {
  if (fresh && !open && !document.querySelector('.back') && !document.activeElement?.matches('input')) {
    fresh = false;
    savedAt.catch(() => {}).then(() => location.reload());
  }
};
if (navigator.serviceWorker) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had) {
      fresh = true;
      renew();
    }
  });
  navigator.serviceWorker
    .register('/sw.js')
    .then((r) => {
      worker = r;
    })
    .catch(() => {});
}

try {
  const saved = await all(),
    kept = localStorage.getItem('rescue');
  if (kept) {
    const r = JSON.parse(kept),
      i = saved.findIndex((n) => n.id === r.id);
    if (!blank(r) && (i < 0 || (saved[i].stamp !== r.stamp && r.when >= saved[i].when))) {
      await store(r);
      i < 0 ? saved.push(r) : (saved[i] = r);
    }
    localStorage.removeItem('rescue');
  }
  const old = saved.filter((n) => n.state === 'gone' && Date.now() - n.gone > 30 * 864e5 && !dirty(n));
  for (const n of old) await remove(n.id);
  tidyImages(new Set(saved.flatMap((n) => n.images ?? []))).catch(() => {});
  items = saved.filter((n) => !old.includes(n)).sort((a, b) => b.when - a.when);
} catch {
  toast('Saved pages couldn’t be read on this device.');
}
loaded = true;
render();
sync.start();
getSetup().catch(() => {});
navigator.storage?.persist?.();
night.addEventListener('change', () => {
  if (open) ink.show(ink.zoom);
});
