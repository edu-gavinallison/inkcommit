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
export const save = (...notes) =>
  run('readwrite', (s) => {
    for (const n of notes) s.put(n);
  });
export const saveCommit = (note, ...blobs) =>
  run('readwrite', (s, c) => {
    for (const b of blobs) c.put(b);
    s.put(note);
  });
export const all = () => run('readonly', (s) => s.getAll());
export const remove = (id) => run('readwrite', (s) => s.delete(id));
export const commit = (id) => run('readonly', (_, c) => c.get(id));
export const keepCommit = (b) => run('readwrite', (_, c) => c.put(b));
export const image = (id) => run('readonly', (_, c, i) => i.get(id));
export const keepImage = (p) => run('readwrite', (_, c, i) => i.put(p));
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
