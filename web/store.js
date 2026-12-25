// Notes, commits and pictures on this device. IndexedDB survives closing the app. Things saved together are saved all or nothing.
const KINDS = ['notes', 'commits', 'images'];
let db;
const open = () =>
  (db ??= new Promise((ok, no) => {
    const r = indexedDB.open('inkcommit', 2);
    r.onupgradeneeded = () => {
      for (const s of KINDS)
        if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => {
      r.result.onclose = () => {
        db = null;
      };
      r.result.onversionchange = () => {
        r.result.close();
        db = null;
      };
      ok(r.result);
    };
    r.onerror = () => {
      db = null;
      no(r.error);
    };
  }));
const run = async (mode, f) => {
  const go = (d) =>
    new Promise((ok, no) => {
      const t = d.transaction(KINDS, mode),
        r = f(...KINDS.map((k) => t.objectStore(k)));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  try {
    return await go(await open());
  } catch (e) {
    if (e?.name !== 'InvalidStateError') throw e;
    db = null;
    return go(await open());
  }
}; // iPadOS can drop the connection while the app sleeps
/** The stamp each note had when this tab last read or wrote it. Another stamp in the database means another tab changed it. */
const seen = new Map(),
  going = new Set(), // stamps on their way into the database
  tabs = new BroadcastChannel('notes');
/** What to do when a note was changed here and in another tab: set by the app, it must turn `n` into a note of its own. */
let split = () => {};
const write = (s, n, done) => {
  const { id } = n;
  s.get(id).onsuccess = (e) => {
    const now = e.target.result,
      mine = n.stamp !== seen.get(id); // changed here since the last save
    if (now?.stamp !== seen.get(id) && now?.stamp !== n.stamp) {
      if (seen.has(id) && !mine) return; // the other tab is ahead, and nothing here is lost
      if (now) {
        done.push([id, seen.has(id) ? now.stamp : n.stamp]);
        if (!seen.has(id)) return; // another tab already has this note, maybe with newer ink: a change here will keep both
        split(n, now);
      }
    }
    s.put(n);
    going.add(n.stamp);
    done.push([n.id, n.stamp]);
  };
};
/** Reads a note that another tab may have saved. `take(note, stamp)` says whether this tab goes on with that version. */
let take = () => false;
export const catchUp = async (id) => {
  const n = await run('readonly', (s) => s.get(id));
  if (n && take(n, seen.get(id))) seen.set(id, n.stamp);
};
export const otherTabs = (o) => {
  ({ split, take } = o);
  tabs.onmessage = async ({ data }) => {
    for (const id of data) await catchUp(id).catch(() => {});
  };
};
/** The versions of a note in the database that this tab knows of. Any other one comes from another tab. */
export const versions = (id) => [seen.get(id), ...going];
export const saveCommit = (note, ...blobs) => saveAll([note], blobs);
export const save = (...notes) => saveAll(notes, []);
async function saveAll(notes, blobs) {
  let done;
  await run('readwrite', (s, c) => {
    done = [];
    for (const b of blobs) c.put(b);
    for (const n of notes) write(s, n, done);
  });
  for (const [id, stamp] of done) {
    seen.set(id, stamp);
    going.delete(stamp);
  }
  tabs.postMessage(done.map(([id]) => id));
}
export const all = async () => {
  const list = await run('readonly', (s) => s.getAll());
  for (const n of list) seen.set(n.id, n.stamp);
  return list;
};
export const remove = async (id) => {
  await run('readwrite', (s) => s.delete(id));
  seen.delete(id);
};
export const commit = (id) => run('readonly', (_, c) => c.get(id));
export const keepCommit = (b) => run('readwrite', (_, c) => c.put(b));
export const image = (id) => run('readonly', (_, c, i) => i.get(id));
export const keepImage = (p) => run('readwrite', (_, c, i) => i.put(p));
/** Commits of notes that are gone for good go too. Everything happens in one step, so a commit being saved is never taken for one. */
export const tidyCommits = () =>
  run('readwrite', (s, c) => {
    s.getAll().onsuccess = (e) => {
      const used = new Set(e.target.result.flatMap((n) => (n.commits ?? []).map((x) => x.id)));
      c.getAllKeys().onsuccess = (k) => {
        for (const id of k.target.result) if (!used.has(id)) c.delete(id);
      };
    };
  });
/** Pictures no note has used for a day are let go. */
export const tidyImages = (used) =>
  run('readwrite', (_, c, i) => {
    i.openCursor().onsuccess = (e) => {
      const at = e.target.result;
      if (!at) return;
      if (!used.has(at.key) && Date.now() - at.value.at > 864e5) at.delete();
      at.continue();
    };
  });
