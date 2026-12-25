// Keeps the devices and the computer the same. A note is always saved on the device first; this only copies it across, and tries
// again until the computer says it has it. If both sides changed, both versions are kept. No page or screen code here, so it can be tested.
const HERE = ['rev', 'stamp', 'acked', 'sent', 'read', 'pictured', 'choice', 'touched', 'edit']; // stays on this device
export const bare = (n) =>
  Object.fromEntries(Object.entries(n).filter(([k, v]) => !HERE.includes(k) && v !== undefined));
export const touch = (n, ink = false) => {
  n.stamp = crypto.randomUUID();
  if (ink) n.ink = crypto.randomUUID();
};
export const dirty = (n) => !n.acked || n.stamp !== n.acked;
export const blank = (n) => n.note.pages.every((p) => !p.strokes.length);
/** Changed in two places: this version becomes a note of its own, beside the other one. They share their commits, like two branches.
 * Its id and stamp follow from the change itself, so two tabs that both do this make the same note, not two. */
export function fork(n) {
  if (!n.stamp) touch(n);
  n.id = n.stamp;
  n.title = `${n.title || 'Untitled'} (other version)`;
  n.rev = 0;
  n.acked = null;
  n.sent = [];
  delete n.read;
  delete n.pictured;
  n.stamp = n.ink = n.stamp.replace(
    /^(.{14})(.)/,
    (_, a, b) => a + ((parseInt(b, 16) + 1) % 16).toString(16),
  );
}
const DAY = 864e5;

/** list(): all notes now, the open one too. put(notes): save on this device, all or nothing. busy(n): being written on. */
export function createSync({
  list,
  add,
  drop,
  put,
  busy = () => false,
  pictures,
  version = async () => null,
  reading = () => true,
  blob = async () => null,
  image = async () => null,
  extras,
  changed = () => {},
  split = () => {},
  fetch: get = (...a) => fetch(...a),
  slow = 25e3,
}) {
  const known = new Map();
  /** Another tab may have brought this note in while it was being saved here. */
  const show = (n) => list().some((x) => x.id === n.id) || add(n);
  let boot = '',
    since = 0,
    whole = false,
    running = null,
    again = false,
    timer,
    fails = 0,
    state = 'new',
    asked = 0;
  async function ask(url, method = 'GET', body, type = 'application/json') {
    const size = body?.size ?? body?.byteLength ?? body?.length ?? 0;
    const r = await get(url, {
      method,
      ...(body === undefined ? {} : { body, headers: { 'content-type': type } }),
      signal: AbortSignal.timeout(Math.round(slow + size / 8)),
    }); // big things get longer: enough for about 8 KB a second
    if (r.status >= 500 && r.status !== 507) throw new Error(`The computer answered ${r.status}`);
    if (state === 'offline') {
      state = 'new'; // it answers again: say so now, not after everything is sent
      changed();
    }
    return r;
  }
  const take = (n, k) => {
    for (const x of Object.keys(n)) if (!HERE.includes(x)) delete n[x];
    Object.assign(n, k.doc, { rev: k.rev, stamp: k.stamp, acked: k.stamp, sent: [] });
    delete n.edit;
  };

  async function pull() {
    const r = await ask(`/api/notes?boot=${boot}&since=${since}`);
    if (!r.ok) throw new Error('No list');
    const d = await r.json();
    if (d.all) known.clear();
    for (const m of d.notes) known.set(m.id, m);
    boot = d.boot;
    since = d.seq;
    whole = true;
    let news = false;
    for (const m of known.values()) {
      const n = list().find((x) => x.id === m.id);
      if (m.purged) {
        if (n && !dirty(n) && !busy(n)) {
          await drop(n);
          news = true;
        }
        continue;
      }
      if (!n) {
        if (m.state === 'gone' && Date.now() - m.gone > 30 * DAY) continue;
        const f = await ask(`/api/notes/${m.id}`);
        if (!f.ok) continue;
        const k = await f.json(),
          fresh = { id: m.id, read: m.read, pictured: m.pictured };
        take(fresh, k);
        if (list().some((x) => x.id === m.id)) continue;
        await put([fresh]);
        show(fresh);
        news = true;
        continue;
      }
      if (n.rev > m.rev && !dirty(n)) n.acked = null; // the computer went back to an older copy: send ours again
      if (n.rev !== m.rev && !dirty(n) && !busy(n)) {
        const f = await ask(`/api/notes/${m.id}`);
        if (f.ok) {
          const k = await f.json();
          if (!dirty(n) && !busy(n)) {
            take(n, k);
            await put([n]);
            news = true;
          }
        }
      }
      if (JSON.stringify(n.read) !== JSON.stringify(m.read) || n.pictured !== m.pictured) {
        n.read = m.read;
        n.pictured = m.pictured;
        await put([n]);
        news = true;
      }
    }
    for (const n of list()) if (n.rev && !known.has(n.id) && !dirty(n)) n.acked = null; // the computer lost it: send it again
    if (news) changed();
  }
  async function push(n) {
    if (!n.stamp) touch(n);
    const { id, stamp } = n;
    n.sent = [...new Set([...(n.sent ?? []), stamp])];
    const body = JSON.stringify({ base: n.rev ?? 0, sent: n.sent, stamp, doc: bare(n) });
    await put([n]); // written down before sending, so a lost answer is recognised even after a restart
    if (n.id !== id) return (again = true); // it was also changed in another tab, and is a note of its own now
    const r = await ask(`/api/notes/${n.id}`, 'PUT', body);
    if (r.ok) {
      n.rev = (await r.json()).rev;
      n.acked = stamp;
      n.sent = n.sent.slice(n.sent.indexOf(stamp) + 1);
      again = true; // the computer may now name commits it lacks
      await put([n]);
      return true;
    }
    if (r.status !== 409) return false;
    if (n.id !== id || n.stamp !== stamp) return (again = true); // it changed meanwhile, maybe because another tab sorted this out
    // Changed in two places. The computer's version keeps its place; this one becomes a copy beside it. Both are saved in one go.
    const k = await r.json(),
      theirs = { id: n.id };
    take(theirs, k);
    fork(n);
    await put([theirs, n]);
    show(theirs);
    split(n);
    changed();
    again = true;
    return true;
  }
  /** Sends a picture of each page as it was at a commit. False if they couldn't all be drawn, or the line is too slow for them. */
  async function drawCommit(n, id) {
    const old = await version(n, id),
      of = old?.note.pages.length ?? 0;
    for (let i = 0; i < of; i++) {
      const jpg = await pictures(old, i);
      if (!jpg) return false;
      try {
        const r = await ask(`/api/commits/${id}/pages/${i}?of=${of}`, 'PUT', jpg, 'image/jpeg');
        if (!r.ok) return false;
      } catch (e) {
        if (e.name === 'TimeoutError') return false;
        throw e;
      }
    }
    return of > 0;
  }
  /** Commits and images never change, so the computer only says which ones it lacks. */
  async function commits(n) {
    for (const id of known.get(n.id)?.missing ?? []) {
      const b = await blob(id);
      if (!b) continue;
      // The pictures go first, but a commit is never held up by them.
      await drawCommit(n, id);
      if ((await ask(`/api/commits/${id}`, 'PUT', JSON.stringify(b))).ok) again = true;
    }
    const { undrawn } = known.get(n.id) ?? {};
    if (undrawn && (await drawCommit(n, undrawn))) again = true;
    for (const id of known.get(n.id)?.images ?? []) {
      const p = await image(id);
      if (p && (await ask(`/api/images/${id}`, 'PUT', p.data, p.type)).ok) again = true;
    }
  }
  async function draw(n) {
    if (known.get(n.id)?.pictured === n.ink) return;
    const ink = n.ink,
      of = n.note.pages.length;
    for (let i = 0; i < of; i++) {
      if (dirty(n) || busy(n) || n.ink !== ink) return;
      const jpg = await pictures(n, i);
      if (!jpg) return; // an image on it hasn't arrived here yet
      const r = await ask(`/api/notes/${n.id}/pages/${i}?ink=${ink}&of=${of}`, 'PUT', jpg, 'image/jpeg');
      if (!r.ok) return;
    }
    again = true; // hear that they arrived
  }
  async function round() {
    let refused = 0;
    await pull();
    for (const n of [...list()])
      if (dirty(n) && !(blank(n) && !n.rev)) {
        if (busy(n) && Date.now() - n.when < 1200) {
          asked = 2500;
          continue;
        } // not while the pen is moving
        if (!(await push(n))) refused++;
      }
    if (extras) {
      const r = await ask('/api/extras', 'POST', JSON.stringify({ list: extras.all() }));
      if (r.ok) extras.take((await r.json()).list);
    }
    for (const n of [...list()]) await commits(n);
    if (again) return refused; // ask first what is still missing
    for (const n of [...list()])
      if (n.ink && !dirty(n) && !busy(n) && n.state !== 'gone' && !blank(n)) await draw(n);
    return refused;
  }
  function run() {
    clearTimeout(timer);
    asked = 0;
    if (running) {
      again = true;
      return running;
    }
    return (running = (async () => {
      let next = 30e3;
      try {
        let laps = 0,
          refused;
        do {
          again = false;
          refused = await round();
        } while (again && ++laps < 5);
        fails = 0;
        state = refused ? 'refused' : 'ok';
      } catch (e) {
        if (!(e instanceof TypeError && /fetch|load|network/i.test(e.message)) && e.name !== 'TimeoutError')
          console.warn('Sync:', e);
        state = 'offline';
        next = [4e3, 10e3, 30e3, 60e3][Math.min(fails++, 3)];
      } finally {
        running = null;
      }
      if (
        state === 'ok' &&
        list().some(
          (n) =>
            reading() &&
            ['sort', 'filed'].includes(n.state) &&
            n.commits?.length &&
            (n.read?.status === 'reading' || n.read?.ink !== n.commits.at(-1).ink),
        )
      )
        next = 4e3; // Claude is about to answer
      if (asked && state !== 'offline') next = Math.min(next, asked);
      changed();
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(run, next);
    })());
  }
  let stopped = false;
  return {
    run,
    soon: (ms = 1500) => {
      asked = ms;
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(run, ms);
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
    start: () => {
      stopped = false;
      return run();
    },
    status: () => ({
      state,
      heard: whole,
      waiting: list().filter((n) => dirty(n) && !(blank(n) && !n.rev)).length,
    }),
  };
}
