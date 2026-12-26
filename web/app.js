// Inkcommit. Every change is saved on this device at once; sync.js copies it to your computer. A commit is a version you can go
// back to. If sorting is on, Claude reads committed pages there and suggests where they belong.
import { Ink, newNote, thumb } from './ink.js';
import {
  save,
  all,
  remove,
  saveCommit,
  catchUp,
  otherTabs,
  tidyCommits,
  keepCommit,
  commit as storedCommit,
  image as storedImage,
  keepImage,
  tidyImages,
  versions,
} from './store.js';
import { from as imagesFrom, onPicture, drawable, ready, prepare, place } from './images.js';
import { changed, record, last, pagesAt } from './commits.js';
import { showHistory } from './history.js';
import { createSync, touch, dirty, blank, fork } from './sync.js';
import { makePdf } from './pdf.js';
import { $, ago, ask, button, count, div, esc, hushUndo, I, icon, menu, toast } from './ui.js';
import { MARKS, PENS, sizer } from './controls.js';
import { sizesFor } from './sizes.js';
import { createInserts } from './inserts.js';
import { createQuick } from './quick.js';
import { createAsk } from './ask.js';
import { createCheck } from './pencil-check.js';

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
let setup = { ai: null, subjects: [], known: false };
try {
  const s = JSON.parse(localStorage.getItem('setup'));
  if (Array.isArray(s?.subjects)) setup = { ...setup, ...s };
} catch {
  /* asked again in a moment */
}
const own = (kind) =>
    extras
      .all()
      .filter((x) => x.kind === kind && !x.gone)
      .map((x) => x.name),
  filed = (k) => items.filter((n) => n.state === 'filed').map((n) => n[k]);
const projects = () => [...new Set([...own('project'), ...filed('project')])].filter(Boolean);
const keyFor = (kind, name) => `${kind}:${name.toLowerCase()}`;
/** The ones in settings.json count until someone renames or removes them here. */
const subjects = () => {
  const changed = new Set(extras.all().map((x) => x.key));
  return [
    ...new Set([
      ...setup.subjects.filter((s) => !changed.has(keyFor('subject', s))),
      ...own('subject'),
      ...filed('subject'),
    ]),
  ].filter(Boolean);
};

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
const GONE = '\0gone',
  PROJECT = '\0project:', // no name can start with this
  named = (s) => (s.startsWith(PROJECT) ? s.slice(PROJECT.length) : s),
  slim = matchMedia('(max-width:900px)');
const drafting = (n) => n.state === 'draft' || (n.state !== 'gone' && changed(n));
const names = (kind) => (kind === 'subject' ? subjects() : projects()),
  sameName = (kind, s) => names(kind).find((x) => x.toLowerCase() === s.toLowerCase()),
  LONGEST = 60; // for the name of a subject or project
const adder = (kind) => (done) =>
  ask(
    `New ${kind}`,
    '',
    'Add',
    (s) => {
      const same = sameName(kind, s);
      if (!same) extras.put({ key: keyFor(kind, s), kind, name: s });
      done(same ?? s);
    },
    false,
    LONGEST,
  );
const addSubject = adder('subject'),
  addProject = adder('project');
/** Claude may still suggest a subject that was renamed or removed here since. */
const dropped = (s) => extras.all().some((x) => x.key === keyFor('subject', s) && x.gone);
/** Every note there moves along. Claude's older suggestion still has the old name, so it counts as answered. Returns the way back. */
function relabel(kind, from, to) {
  const before = [];
  for (const n of items) {
    const suggested = n.state === 'sort' && [n.choice?.[kind], guessOf(n)?.[kind]].includes(from);
    if (n[kind] === from || suggested)
      before.push([
        n,
        { [kind]: n[kind], settled: n.settled, choice: structuredClone(n.choice), touched: n.touched },
      ]);
    if (n[kind] === from) {
      n[kind] = to;
      if (n.read) n.settled = n.read.ink;
      keep(n);
    }
    if (!suggested) continue;
    n.choice ??= { subject: '', project: '', tags: [], ...structuredClone(guessOf(n) ?? {}) };
    n.choice[kind] = to;
    n.touched = true;
    store(n).catch(() => {});
  }
  return () => {
    for (const [n, was] of before) {
      if (n[kind] !== to && n[kind] !== was[kind]) continue; // moved on since
      Object.assign(n, was);
      keep(n);
    }
  };
}
function placeOptions(kind, name) {
  const at = (s) => go('filed', kind === 'project' ? PROJECT + s : s),
    here = items.some((n) => n[kind] === name && n.state !== 'gone'),
    gone = { key: keyFor(kind, name), kind, name, gone: true };
  return [
    [
      'Rename',
      () =>
        ask(
          `Rename ${kind}`,
          name,
          'Rename',
          (v) => {
            if (v === name) return;
            const other = names(kind).find((x) => x !== name && x.toLowerCase() === v.toLowerCase()),
              to = other ?? v,
              now = { key: keyFor(kind, to), kind, name: to };
            if (now.key !== gone.key) extras.put(gone);
            extras.put(now);
            const back = relabel(kind, name, to);
            at(to);
            toast(other ? `Joined with ${to}, which was already there` : `Renamed to ${to}`, () => {
              if (!other && now.key !== gone.key) extras.put({ ...now, gone: true });
              extras.put({ ...gone, gone: false });
              back();
              at(name);
            });
          },
          false,
          LONGEST,
        ),
    ],
    [
      'Remove',
      () => {
        if (kind === 'subject' && here)
          return toast(`${name} still has notes. Rename it, or move them first.`);
        extras.put(gone);
        const back = relabel(kind, name, '');
        go('filed');
        toast(`Removed ${name}`, () => {
          extras.put({ ...gone, gone: false });
          back();
          at(name);
        });
      },
      { class: 'bad' },
    ],
  ];
}
const go = (t, s = '') => {
  tab = t;
  subject = s;
  clearSearch();
  $('#library').classList.remove('drawer');
  render();
};
let shownPlace = '';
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
    (subject.startsWith(PROJECT) && !projects().includes(named(subject)))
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
    head('Projects', () => addProject((p) => go('filed', PROJECT + p))),
    ...(mine.length
      ? mine.map((p) => place(I.box, p, filed.filter((n) => n.project === p).length, 'filed', PROJECT + p))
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
  const real = !query && tab === 'filed' && subject && subject !== GONE;
  $('#place').hidden = !real;
  $('#place').onclick = (e) =>
    menu(e.currentTarget, placeOptions(subject.startsWith(PROJECT) ? 'project' : 'subject', named(subject)));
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
  const top = offer(),
    // The same place as before, such as after a tap on a subject in To sort: stay where it was scrolled to.
    here = [tab, subject, pick, asList()].join('|'),
    scrolled = () => document.querySelectorAll('#main .scroll, #main .sort'),
    was = here === shownPlace ? [...scrolled()].map((x) => x.scrollTop) : [];
  shownPlace = here;
  $('#main').replaceChildren(top.length ? div('with-banner', div('banner', ...top), body) : body);
  scrolled().forEach((x, i) => (x.scrollTop = was[i] ?? 0));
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
          n.state = n.was === 'filed' && !n.subject ? 'sort' : (n.was ?? 'draft'); // its subject may be gone by now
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
        if (changed(n)) c.ink = crypto.randomUUID();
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
  if (n.state !== 'draft' && changed(n))
    list.push([
      'Commit changes',
      () =>
        ask(
          'What changed?',
          '',
          'Commit',
          (m) =>
            commitNote(n, m)
              .then((made) => {
                render();
                toast(made ? 'Committed' : NOTHING);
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
      : empty(
          `No notes mention “${query}”. Try ${setup.ai ? 'a word from the page, a title or a tag' : 'a title or a subject'}.`,
        ),
  );
}
function renderPlace(live, filed, gone) {
  const shown =
    subject === GONE
      ? gone
      : subject.startsWith(PROJECT)
        ? filed.filter((n) => n.project === named(subject))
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
    !dropped(g.subject) &&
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
      textContent: `Claude suggests moving “${nameOf(n)}” to ${to}.`,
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
      'Let Claude sort your notes? Pictures of the pages you commit are sent to Anthropic, using the Claude login on your computer, with the note’s title, description and earlier text, and the names of your subjects and projects. That includes notes you have already committed. Claude suggests a title, subject and project. You decide.',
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
  } catch (e) {
    if (e.status === 424)
      return toast('Sorting needs Claude Code. Install it on your computer, sign in, then try again.');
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
  if (!r.ok) throw Object.assign(new Error('No settings'), { status: r.status });
  const was = JSON.stringify(setup);
  setup = { ...(await r.json()), known: true };
  localStorage.setItem('setup', JSON.stringify(setup));
  if (JSON.stringify(setup) !== was) soften(true);
}
const WHY = {
  signin: 'Claude Code isn’t signed in on your computer. Run “claude” there and sign in.',
  missing: 'Claude Code wasn’t found on your computer. Install it there and sign in.',
};
function renderSort(list) {
  if (!list.length) return empty('Everything is sorted. Commit a note and it shows up here.', I.tray);
  const n = list.find((x) => x.id === pick) ?? list[0];
  pick = n.id;
  const guess = guessOf(n);
  n.choice ??= { subject: '', project: '', tags: [] };
  if (guess && !n.touched)
    n.choice = {
      subject: dropped(guess.subject) ? '' : guess.subject,
      project: guess.project ?? '',
      tags: [...guess.tags],
    };
  const asked = (x) =>
    x.touched ? x.choice?.subject : dropped(guessOf(x).subject) ? '' : guessOf(x).subject;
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
      `<span><b>${esc(nameOf(x))}</b><span class="dim">${drafting(x) ? '<span class="open">Not committed</span>' : guessOf(x) ? (asked(x) ? `${esc(asked(x))}?` : 'Pick a subject') : failed(x) ? 'Needs a subject' : x.pictured === x.ink && !dirty(x) ? (setup.ai ? 'Claude is reading' : 'Pick a subject') : 'Waiting to be sent'}</span></span>`,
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
      ? `${WHY[n.read.why] ?? 'Claude couldn’t read this page.'} The note is safe. Pick a subject, or try again.`
      : guess
        ? 'Suggested by Claude. Change anything that’s off.'
        : n.read?.why
          ? 'Claude couldn’t read this page yet and will try again in a few minutes. You can file it yourself without waiting.'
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
        ...[...new Set([...subjects(), guess && !dropped(guess.subject) && guess.subject, n.choice.subject])]
          .filter(Boolean)
          .map((s) =>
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
            toast('Couldn’t reach your computer. Check that Inkcommit is running there.');
          }
        },
        { class: 'plain' },
      ),
    );
  return div('sort', div('list scroll', ...rows), div('view', div('', big)), f);
}

/* ---------- writing ---------- */
let ink,
  open = null,
  kind = 'pen',
  color = { pen: 0, marker: 0 },
  size = sizesFor(newNote()),
  savedAt = Promise.resolve(),
  timer;

const { inserts, saveTemplate } = createInserts({ ink: () => ink, extras }),
  asker = createAsk({ ink: () => ink, why: WHY }),
  { quick, placeQuick } = createQuick({ ink: () => ink, saveTemplate, several: asker.bar }),
  check = createCheck(() => ink);

const store = (...n) =>
  (savedAt = save(...n).catch((e) => {
    toast('This device couldn’t save the page. Keep the note open and free up some space.');
    throw e;
  }));
/** The tool sizes of each note, on this device only: choosing another pen is not a change to the note. */
const SIZES = 'sizes',
  allSizes = () => {
    try {
      return JSON.parse(localStorage.getItem(SIZES)) ?? {};
    } catch {
      return {};
    }
  },
  putSizes = (all) => {
    try {
      localStorage.setItem(SIZES, JSON.stringify(all));
    } catch {
      /* full: the sizes are only not remembered */
    }
  },
  keepSizes = (id) => putSizes({ ...allSizes(), [id]: size });
/** Save a change here now, and send it to your computer shortly. */
function keep(n) {
  touch(n);
  n.ink ??= crypto.randomUUID();
  store(n).catch(() => {});
  sync.soon(600);
}
const RESCUE = `rescue ${crypto.randomUUID()}`; // each tab has its own
const flush = () => {
  if (timer) {
    clearTimeout(timer);
    timer = null;
    if (open)
      store(open)
        .then(() => localStorage.removeItem(RESCUE))
        .catch(() => {});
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
  version: async (n, id) => {
    const blobs = await commitsOf(n),
      pages = pagesAt(n, id, blobs);
    return pages && { note: { paper: blobs.get(id).paper, pages } };
  },
  reading: () => setup.ai === true,
  blob: (id) => storedCommit(id),
  split: (n) => toast(`“${n.title}” was also changed on another device. Both are kept.`),
  changed: () => soften(),
});
otherTabs({
  split: (n, theirs) => {
    fork(n);
    if (!everything().some((x) => x.id === theirs.id)) items.push(theirs);
    toast(`“${n.title}” was also changed in another tab. Both are kept.`);
    soften(true);
  },
  take: (n, was) => {
    const mine = everything().find((x) => x.id === n.id);
    if (mine && n.stamp === was) {
      // the same version, or the one this tab is changing: only how far it was sent is new
      const { rev, acked, sent, read, pictured } = n;
      if ((rev ?? 0) >= (mine.rev ?? 0))
        Object.assign(mine, {
          rev,
          acked,
          read,
          pictured,
          sent: [...new Set([...(mine.sent ?? []), ...(sent ?? [])])],
        });
      return true;
    }
    if (mine && (mine === open || mine.stamp !== was)) return false; // a save here will notice and keep both
    if (mine) {
      for (const k of Object.keys(mine)) delete mine[k];
      Object.assign(mine, n);
    } else items.push(n);
    soften();
    return true;
  },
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
    document.activeElement?.matches('input, textarea') ||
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
  hushUndo();
  open = n;
  size = sizesFor(n.note, allSizes()[n.id]);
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
    onSelect: (sel, dragging) => {
      quick(sel, dragging);
      asker.picked(sel);
    },
    onPreview: asker.preview,
    onFinger: () => {
      if (ink.stats.type || localStorage.getItem('finger-hint')) return;
      localStorage.setItem('finger-hint', '1');
      toast('Fingers move the page. Write with a pencil or a mouse.');
    },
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
const NOTHING = 'Nothing has changed since the last commit';
/** The commit and the note that points to it are saved together, or neither is. False if there was nothing new to commit. */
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
  return !!r;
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
  asker.stop();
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
  savedAt.then(() => catchUp(n.id)).catch(() => {});
  renew();
}
function setTool(k) {
  kind = k;
  if (k !== 'lasso' && ink.group) ink.select(null);
  ink.tool =
    k === 'eraser' || k === 'lasso'
      ? { tool: k, color: '', size: size[k] ?? 0 }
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
      ['lasso', 'Lasso'],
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
            if (kind === 'pen' || kind === 'marker') setTool(kind);
            else bar();
          } else setTool(k);
        },
        { class: 'ink', 'aria-pressed': kind === k && color[k] === i },
      ),
    ),
    gap(),
    ...(kind === 'lasso'
      ? []
      : [
          sizer(
            `${kind === 'pen' ? 'Pen' : kind === 'marker' ? 'Highlighter' : 'Eraser'} size`,
            kind,
            () => size[kind],
            (v) => {
              size[kind] = ink.tool.size = v;
              keepSizes(open.id);
              if (ink.sel && kind !== 'eraser') ink.edit({ size: v });
            },
            () => (kind === 'eraser' ? '#8b93a1' : ink?.tool.color),
            () => ink.scale,
          ),
          gap(),
        ]),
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
      ...(open.note.pages.length > 1
        ? [[`${icon(I.bin)}Remove page ${ink.page + 1}`, () => ink.removePage(), { class: 'with' }]]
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
  if (open && !e.target.matches?.('input, textarea') && e.clipboardData.files.length) {
    e.preventDefault();
    addImages(e.clipboardData.files);
  }
});
$('#sheet').addEventListener('dragover', (e) => e.preventDefault());
$('#sheet').addEventListener('drop', (e) => {
  e.preventDefault();
  addImages(e.dataTransfer.files);
});

function commit() {
  ink.hush(); // a drawing that is only shown isn't part of the note
  ink.finish();
  flush();
  const first = !last(open);
  if (first && blank(open)) return toast('This note is empty. Write something first.');
  const box = $('#commit');
  box.hidden = false;
  box.innerHTML = `<form><h1>${first ? 'Commit' : 'Commit changes'}</h1><input name="message" placeholder="What changed (optional)" aria-label="What changed" autocomplete="off" ${first ? 'hidden' : ''}><input name="title" placeholder="Title (optional)" aria-label="Title" autocomplete="off"><input name="about" placeholder="What it's about (optional)" aria-label="What it's about" autocomplete="off"><p class="dim">${setup.ai ? (first ? 'Skip both if you like. Claude suggests a title and subject next.' : 'Leave “What changed” empty and Claude writes it for the newest commit.') : 'You can come back to this version at any time.'}</p><div class="end"><button type="button" class="plain">Keep writing</button><button class="go">Commit</button></div></form>`;
  const f = box.firstChild;
  f.title = '';
  f.elements.title.value = open.title;
  f.elements.about.value = open.about;
  f.querySelector('.plain').onclick = () => (box.hidden = true);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const n = open;
    let made;
    document.activeElement?.blur();
    delete n.edit;
    Object.assign(n, { title: f.elements.title.value.trim(), about: f.elements.about.value.trim() });
    try {
      made = await commitNote(n, f.elements.message.value.trim());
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
    toast(!made ? NOTHING : n.state === 'sort' ? 'Committed to To sort' : 'Committed');
  };
}

$('#new').innerHTML = `${icon(I.write)}<span>New note</span>`;
$('#new').onclick = write;
$('#hide').innerHTML = $('#show').innerHTML = icon(I.side);
$('#prefs').innerHTML = icon(I.gear);
$('#place').innerHTML = icon(I.more);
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
    localStorage.setItem(RESCUE, JSON.stringify({ ...open, since: versions(open.id) }));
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
addEventListener('keydown', (e) => {
  const typing = e.target.matches?.('input, textarea'),
    key = e.key.toLowerCase();
  if (key === 'escape') {
    const top = [...document.querySelectorAll('.back')].at(-1);
    if (top) top.remove();
    else if (!$('#commit').hidden) $('#commit').hidden = true;
    else if (open && asker.escape()) return;
    else if (open && (ink.sel || ink.group)) ink.select(null);
    return;
  }
  if (!open || typing || !$('#commit').hidden || document.querySelector('.back')) return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'z' || key === 'y')) {
    e.preventDefault();
    if (key === 'y' || e.shiftKey) ink.redo();
    else ink.undo();
  } else if ((key === 'delete' || key === 'backspace') && (ink.group || (ink.sel && !ink.sel.item.locked))) {
    e.preventDefault();
    if (ink.group) ink.removeGroup();
    else ink.removePicked();
  }
});

/* ---------- a new version of the app ---------- */
let worker,
  fresh = false;
const renew = () => {
  if (
    fresh &&
    !open &&
    !document.querySelector('.back') &&
    !document.activeElement?.matches('input, textarea')
  ) {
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
  const saved = await all();
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('rescue'))) {
    const { since, ...r } = JSON.parse(localStorage.getItem(key)),
      i = saved.findIndex((n) => n.id === r.id),
      now = saved[i];
    // Saved after all, perhaps as a version of its own: that one has the stamp as its id.
    const safe = blank(r) || now?.stamp === r.stamp || saved.some((n) => n.id === r.stamp);
    if (!safe && now && since && !since.includes(now.stamp)) {
      fork(r); // another tab changed it too
      await store(r);
      saved.push(r);
      toast(`“${r.title}” was also changed in another tab. Both are kept.`);
    } else if (!safe && (!now || r.when >= now.when)) {
      await store(r);
      now ? (saved[i] = r) : saved.push(r);
    }
    localStorage.removeItem(key);
  }
  const old = saved.filter((n) => n.state === 'gone' && Date.now() - n.gone > 30 * 864e5 && !dirty(n));
  for (const n of old) await remove(n.id);
  tidyCommits().catch(() => {});
  tidyImages(new Set(saved.flatMap((n) => n.images ?? []))).catch(() => {});
  items = saved.filter((n) => !old.includes(n)).sort((a, b) => b.when - a.when);
  putSizes(Object.fromEntries(Object.entries(allSizes()).filter(([id]) => items.some((n) => n.id === id))));
} catch {
  toast('Saved pages couldn’t be read on this device.');
}
loaded = true;
render();
sync.start();
getSetup().catch(() => {});
navigator.storage?.persist?.();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (open) ink.show(ink.zoom);
});
