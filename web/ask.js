// What you can do with things picked together: repeat them evenly, or ask Claude to finish the drawing. Both show the result on
// the page first. Nothing is in the note until Keep, and one undo takes all of it back.
import { drawStroke, inOrder, PW, PH } from './ink.js';
import { around, extent, filling, isGroup, most, repeated } from './group.js';
import { drawable, ready } from './images.js';
import { describe, layOut } from './plan.js';
import { stepper } from './controls.js';
import { $, button, div, icon, toast } from './ui.js';

const SPARK =
    '<path d="M11 4.500 12.900 9.600 18 11.500 12.900 13.400 11 18.500 9.100 13.400 4 11.500 9.100 9.600zM18.500 3.500v4M16.500 5.500h4M18.500 16.500v4M16.500 18.500h4"/>',
  AGAIN =
    '<circle cx="5.500" cy="12" r="2.500"/><circle cx="12" cy="12" r="2.500"/><circle cx="18.500" cy="12" r="2.500"/>',
  COPY =
    '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
  TIE =
    '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><rect x="8" y="8" width="8" height="8" rx="1.500"/>',
  BIN = '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500"/>';
const MANY = 400, // things in one request
  PAGE = [PW, PH],
  WAIT = 110e3; // a little longer than the computer waits for Claude
const CHANGED =
    'The things you circled have changed since. Nothing was drawn. Circle them again and ask once more.',
  FAILED = {
    offline: 'Your computer can’t be reached, and Claude runs there. Nothing was changed.',
    slow: 'Claude took too long. Nothing was changed. Try again, or ask for less at once.',
    answer: 'Claude’s answer couldn’t be used. Nothing was changed. Try again, or say it another way.',
    busy: 'Claude is still busy with another request. Try again in a moment.',
    big: 'That is too much to send. Circle fewer things.',
    old: 'Inkcommit on your computer is older than this page. Restart it there, then try again.',
    other: 'Claude couldn’t answer. Nothing was changed. Try again in a moment.',
  };

/** Only the picked things, on white: writing that happens to lie between them is not in the picture. */
async function pictureOf(items) {
  if (!drawable([{ strokes: items }])) await ready([{ strokes: items }]);
  const b = around(items),
    view = {
      left: Math.max(0, Math.floor(b[0] - 24)),
      top: Math.max(0, Math.floor(b[1] - 24)),
      right: Math.min(PW, Math.ceil(b[2] + 24)),
      bottom: Math.min(PH, Math.ceil(b[3] + 24)),
    },
    w = Math.max(1, view.right - view.left),
    h = Math.max(1, view.bottom - view.top),
    k = Math.min(2, 1200 / Math.max(w, h)),
    el = document.createElement('canvas'),
    c = el.getContext('2d');
  el.width = Math.ceil(w * k);
  el.height = Math.ceil(h * k);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, el.width, el.height);
  c.scale(k, k);
  c.translate(-view.left, -view.top);
  for (const s of inOrder(items)) drawStroke(c, s);
  const picture = el.toDataURL('image/jpeg', 0.85).split(',')[1];
  el.width = 0;
  return { picture, view };
}

export function createAsk({ ink, why }) {
  const el = $('#panel');
  let mode = '', // '', 'form', 'wait', 'show', 'repeat'
    job = null,
    typed = '', // kept when the box closes by accident
    clock;
  const p = (text, cls = '') =>
    Object.assign(document.createElement('p'), { textContent: text, className: cls });
  const end = (...b) => div('end', ...b),
    plain = (text, act) => button(text, act, { class: 'plain' }),
    go = (text, act) => button(text, act, { class: 'go' });

  function panel(next, label, box, ...kids) {
    clearInterval(clock);
    mode = next;
    el.setAttribute('aria-label', label);
    el.replaceChildren(...kids);
    el.hidden = false;
    $('#quick').hidden = true;
    // On the side of the page where the drawing isn't. While typing it stays at the top, clear of an on-screen keyboard.
    const k = ink(),
      b = box ?? [0, k.sy, PW, k.sy],
      left = (b[0] + b[2]) / 2 > PW / 2 && b[2] - b[0] < PW * 0.6,
      low = next !== 'form' && ((b[1] + b[3]) / 2 - k.sy) * k.scale < k.h / 2;
    el.className = `${left ? 'left' : ''} ${low ? 'low' : ''}`;
    el.style.top = low ? '' : `${$('#sheet').offsetTop + 10}px`;
  }
  function shut() {
    clearInterval(clock);
    job?.stop?.abort();
    job = null;
    mode = '';
    el.hidden = true;
    el.replaceChildren();
  }
  /** Where a page's box is in the whole note. */
  const placed = (page, b) => {
    const top = page * (PH + 18);
    return [b[0], b[1] + top, b[2], b[3] + top];
  };
  const pageOf = (j) => ink().note.pages.indexOf(j.sheet),
    /** The same note, and every picked thing exactly as it was. */
    same = (j) =>
      ink().note === j.note && j.items.every((s) => j.sheet.strokes.includes(s)) && pageOf(j) >= 0,
    boxOf = (j) => (pageOf(j) < 0 ? null : placed(pageOf(j), around(j.items))),
    pickAgain = (j) => same(j) && ink().gather(j.items, pageOf(j));

  /* ---- repeat evenly: needs no Claude and no connection ---- */
  function repeat() {
    const k = ink(),
      { items, page } = k.group,
      j = { note: k.note, sheet: k.note.pages[page], items };
    let down = false,
      gap,
      count;
    const start = () => {
      const { size } = extent(items, down);
      gap = Math.round(Math.max(16, Math.min(60, size * 0.35)));
      if (most(items, down, gap, PAGE) < 2) gap = 0;
      count = Math.min(3, most(items, down, gap, PAGE));
    };
    const show = () => {
      if (!k.preview(j.sheet, { added: repeated(items, count, down, gap), also: items })) return shut();
      hint.textContent =
        most(items, down, 0, PAGE) < 2
          ? `There is no room for another one ${down ? 'below' : 'to the right'}. Move it first.`
          : '';
    };
    const hint = p('', 'dim'),
      fields = div('line'),
      build = () => {
        fields.replaceChildren(
          stepper(
            'How many',
            () => count,
            (d) => {
              const n = Math.max(1, Math.min(60, count + d));
              if (n > most(items, down, 0, PAGE))
                return (hint.textContent = `No more fit ${down ? 'below' : 'to the right'}.${
                  most(items, !down, 0, PAGE) > most(items, down, 0, PAGE)
                    ? ` Try ${down ? 'Across' : 'Down'}.`
                    : ''
                }`);
              count = n;
              if (count > most(items, down, gap, PAGE))
                gap = Math.max(0, Math.floor(filling(items, count, down, PAGE)));
              build.gap();
              show();
            },
          ),
          gapStep,
        );
      };
    const gapStep = div('step');
    build.gap = () =>
      gapStep.replaceChildren(
        ...stepper(
          'Space between',
          () => Math.round(gap),
          (d) => {
            const g = Math.max(0, Math.round(gap) + d * 2);
            if (d > 0 && count > most(items, down, g, PAGE)) return;
            gap = g;
            show();
          },
        ).childNodes,
      );
    const ways = div(
        'seg',
        ...[
          [false, 'Across'],
          [true, 'Down'],
        ].map(([v, name]) =>
          button(
            name,
            (e) => {
              down = v;
              for (const x of ways.children) x.setAttribute('aria-pressed', x === e.currentTarget);
              start();
              build.gap();
              build();
              show();
            },
            { 'aria-pressed': down === v },
          ),
        ),
      ),
      fill = button(
        'Fill the page',
        () => {
          if (count < 2) return;
          gap = Math.max(0, filling(items, count, down, PAGE));
          build.gap();
          show();
        },
        { class: 'pick' },
      );
    start();
    build.gap();
    build();
    panel(
      'repeat',
      'Repeat evenly',
      boxOf(j),
      fields,
      div('line', ways, fill),
      hint,
      end(
        plain('Cancel', () => {
          k.cancel();
          shut();
          pickAgain(j);
        }),
        go('Keep', () => {
          k.keep();
          shut();
        }),
      ),
    );
    job = j;
    show();
  }

  /* ---- Ask Claude ---- */
  function form(j = null, note = '') {
    const k = ink(),
      { items, page } = j ?? k.group,
      sheet = j?.sheet ?? k.note.pages[page],
      kept = !!j?.kept,
      again = kept || !!j?.before,
      box = document.createElement('textarea');
    box.setAttribute('aria-label', again ? 'What should be different?' : 'What should Claude do?');
    box.placeholder = again
      ? 'What should be different?'
      : 'What should Claude do? For example: make 8 of these, numbered 1 to 8';
    box.rows = 4;
    box.maxLength = 2000;
    box.value = typed;
    box.oninput = () => (typed = box.value);
    const send = () => {
      if (!box.value.trim()) return box.focus();
      box.blur();
      ask({ ...next, request: box.value.trim(), before: j?.before });
    };
    box.onkeydown = (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        send();
      }
    };
    const next = { note: k.note, sheet, items, kept: j?.kept, mine: j?.mine };
    panel(
      'form',
      'Ask Claude',
      boxOf(next),
      ...(note ? [p(note, 'say')] : []),
      box,
      p(
        `${again ? 'Sends the circled things, your earlier requests and this one' : 'Sends the circled things and your request'} to Claude (Anthropic), through your computer. Nothing else in your notes.`,
        'dim',
      ),
      end(
        plain(kept ? 'Close' : 'Cancel', () => {
          shut();
          pickAgain(next);
        }),
        go('Send', send),
      ),
    );
    job = next;
    box.focus();
  }
  async function ask(j) {
    const k = ink();
    if (!same(j)) return failed(j, CHANGED, false);
    if (j.items.length > MANY) return failed(j, FAILED.big);
    j.stop = new AbortController();
    j.items = [...j.items].sort((a, b) => around([a])[0] - around([b])[0]);
    k.select(null);
    const time = p('', 'dim'),
      from = Date.now(),
      tick = () =>
        (time.textContent = `${Math.round((Date.now() - from) / 1000)} seconds. You can keep writing.`);
    panel(
      'wait',
      'Ask Claude',
      boxOf(j),
      p('Claude is working on it'),
      time,
      end(
        plain('Cancel', () => {
          shut();
          pickAgain(j);
        }),
      ),
    );
    job = j;
    tick();
    clock = setInterval(tick, 1000);
    let r, o;
    try {
      const body = JSON.stringify({
        request: j.request,
        items: describe(j.items, j.mine),
        ...(await pictureOf(j.items)),
        ...(j.kept ? { kept: j.kept } : {}),
        ...(j.before ? { before: j.before } : {}),
      });
      if (job !== j) return;
      r = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.any([j.stop.signal, AbortSignal.timeout(WAIT)]),
      });
      o = await r.json().catch(() => ({}));
    } catch (e) {
      if (job === j) failed(j, e.name === 'TimeoutError' ? FAILED.slow : FAILED.offline);
      return;
    }
    // A stroke or a move under way is finished first.
    while (job === j && (k.live || k.drag)) await new Promise((ok) => setTimeout(ok, 60));
    if (job !== j) return;
    if (!r.ok || !o.answer) {
      const say = { 404: FAILED.old, 405: FAILED.old, 413: FAILED.big }[r.status];
      return failed(j, say ?? why[o.why] ?? FAILED[o.why] ?? FAILED.other);
    }
    if (!same(j)) return failed(j, CHANGED, false);
    let plan;
    try {
      plan = layOut(o.answer, j.items, j.mine);
    } catch (e) {
      console.warn('Answer not used:', e.message);
      return failed(j, e.say ? `${e.say} Nothing was changed.` : FAILED.answer);
    }
    typed = '';
    j.before = {
      request: j.before ? `${j.before.request}\nThen: ${j.request}` : j.request,
      answer: JSON.stringify(o.answer),
    };
    show(j, plan);
  }
  function failed(j, text, retry = true) {
    typed = j.request;
    panel(
      'show',
      'Ask Claude',
      boxOf(j),
      p(text, 'say'),
      end(
        plain('Close', () => {
          shut();
          pickAgain(j);
        }),
        ...(retry ? [plain('Edit', () => form(j)), go('Try again', () => ask({ ...j, stop: null }))] : []),
      ),
    );
    job = j;
  }
  function show(j, plan) {
    const k = ink(),
      some = plan.added.length + plan.swaps.length + plan.gone.length > 0,
      to = new Map(plan.swaps),
      also = j.items.filter((s) => !to.has(s) && !plan.gone.includes(s));
    if (some && !k.preview(j.sheet, { ...plan, also })) return failed(j, CHANGED, false);
    if (some) k.reveal();
    panel(
      'show',
      'Claude’s drawing',
      some ? placed(pageOf(j), k.ghost.box) : boxOf(j),
      p(plan.say || (some ? 'Here is the drawing.' : 'Claude didn’t draw anything.'), 'say'),
      ...(some ? [p(j.kept ? 'This change is not in your note yet.' : 'Not in your note yet.', 'dim')] : []),
      end(
        plain(some ? 'Cancel' : 'Close', () => {
          k.cancel();
          shut();
          pickAgain(j);
        }),
        ...(some
          ? [
              plain('Keep and change', () => {
                k.keep();
                shut();
                if (!k.group) return;
                form(
                  {
                    sheet: j.sheet,
                    items: k.group.items,
                    // Only the latest of a long list of requests still says something about the drawing.
                    kept: `${j.kept ? `${j.kept}\nThen: ` : ''}${j.before.request}`.slice(-6000),
                    mine: new Set([...[...(j.mine ?? [])].map((s) => to.get(s) ?? s), ...plan.added]),
                  },
                  'This drawing is in your note now, and stays picked. Say what to change, or close this and change it yourself.',
                );
              }),
              go('Keep', () => {
                k.keep();
                shut();
              }),
            ]
          : [
              plain('Change it', () => {
                k.cancel();
                form(j);
              }),
            ]),
      ),
    );
    job = j;
  }

  return {
    /** The buttons for things picked together. */
    bar() {
      const b = (d, label, act) => button(icon(d), act, { 'aria-label': label, class: 'ic' }),
        named = (d, label, act) => button(`${icon(d)}${label}`, act, { class: 'ic wide-ic' }),
        { items } = ink().group,
        tied = isGroup(items);
      return div(
        'line',
        named(SPARK, 'Ask Claude', () => form()),
        named(AGAIN, 'Repeat', repeat),
        ...(items.length > 1 ? [named(TIE, tied ? 'Ungroup' : 'Group', () => ink().tie(!tied))] : []),
        Object.assign(document.createElement('span'), { className: 'gap' }),
        b(COPY, 'Duplicate', () => ink().duplicateGroup()),
        b(BIN, 'Delete', () => ink().removeGroup()),
      );
    },
    /** Picking something else closes the box for typing. What was typed is there next time. */
    picked: (sel) => {
      if (mode === 'form' && sel?.items !== job?.items) shut();
    },
    preview(what) {
      if (what === 'gone') {
        const j = job;
        shut();
        if (j) pickAgain(j);
        return;
      }
      el.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], 180);
      toast('Keep or cancel the drawing first');
    },
    /** Escape. True if there was something to close. */
    escape() {
      if (!mode) return false;
      const j = job;
      ink().cancel();
      shut();
      if (j) pickAgain(j);
      return true;
    },
    stop() {
      ink()?.cancel();
      shut();
    },
  };
}
