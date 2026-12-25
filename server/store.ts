// The computer's copy of every note: one folder each, plain files. A write goes to a new file that then takes the old one's
// place, so a crash or a full disk leaves the last good copy. What Claude reads is kept beside the note, never inside it.
import fs from 'node:fs/promises';
import path from 'node:path';

export type Guess = { title: string; subject: string; project: string; tags: string[] };
export type Commit = {
  id: string;
  at: number;
  message: string;
  ink: string;
  pages: number;
  added?: number;
  removed?: number;
};
export type Blob = { id: string; pages: string[][]; add: Record<string, unknown> };
export type Reading = {
  ink: string;
  status: 'reading' | 'done' | 'failed';
  text: string;
  guess: Guess | null;
  tries: number;
  at: number;
  said?: Record<string, string>;
  /** What went wrong: Claude Code isn't signed in, isn't installed, or something else that may pass. */
  why?: 'signin' | 'missing' | 'other';
};
export type Doc = {
  id: string;
  ink?: string;
  state: string;
  gone?: number;
  title?: string;
  about?: string;
  subject?: string;
  project?: string;
  tags?: string[];
  commits?: Commit[];
  images?: string[];
  note: { pages: { strokes: unknown[] }[] };
};
type Kept = { rev: number; stamp: string; at: number; doc: Doc };
export type Meta = {
  id: string;
  rev: number;
  state: string;
  gone?: number;
  ink?: string;
  pictured?: string;
  read?: Reading;
  purged?: true;
  missing?: string[];
  /** The newest commit, when its page pictures aren't here: older versions of the app didn't send them. */
  undrawn?: string;
  images?: string[];
};
type Entry = {
  rev: number;
  stamp: string;
  info: Omit<Doc, 'note'> & { pages: number };
  pictured?: string;
  read?: Reading;
  purged?: boolean;
  seq: number;
};
export type Extra = { key: string; when: number; gone?: boolean; [k: string]: unknown };

export const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DAY = 864e5,
  KEEP_OLD = 20,
  OLD_EVERY = 10 * 60e3;

export async function writeSafely(file: string, data: string | Uint8Array) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const f = await fs.open(tmp, 'w');
    try {
      await f.writeFile(data);
      await f.sync();
    } finally {
      await f.close();
    }
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}
const readJson = async <T>(file: string): Promise<T | null> => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
};
const good = (k: Kept | null): k is Kept =>
  !!k && Number.isInteger(k.rev) && typeof k.stamp === 'string' && Array.isArray(k.doc?.note?.pages);

export async function openStore(dir: string) {
  const root = path.join(dir, 'notes'),
    saved = path.join(dir, 'commits'),
    shots = path.join(dir, 'images'),
    drawings = path.join(dir, 'commit-pages'),
    extrasFile = path.join(dir, 'extras.json');
  await fs.mkdir(root, { recursive: true });
  await fs.mkdir(saved, { recursive: true });
  await fs.mkdir(shots, { recursive: true });
  await fs.mkdir(drawings, { recursive: true });
  // Half-written files that a crash left behind. The good copy is beside them.
  for (const f of await fs.readdir(dir, { recursive: true, withFileTypes: true }))
    if (f.isFile() && /\.\d+\.[a-z0-9]+\.tmp$/.test(f.name))
      await fs.rm(path.join(f.parentPath, f.name), { force: true });
  const drawn = new Set<string>(); // commits whose page pictures are all here
  for (const f of await fs.readdir(drawings))
    if (ID.test(f)) drawn.add(f);
    else if (f.endsWith('.part')) await fs.rm(path.join(drawings, f), { recursive: true, force: true });
  const held = new Set(
    (await fs.readdir(saved)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)),
  );
  const seen = new Map(
    (await fs.readdir(shots)).filter((f) => /\.(jpg|png)$/.test(f)).map((f) => [f.slice(0, -4), f]),
  ); // image id: its file
  const index = new Map<string, Entry>(),
    locks = new Map<string, Promise<unknown>>(),
    boot = crypto.randomUUID();
  let seq = 0,
    extras: Extra[] = (await readJson<Extra[]>(extrasFile)) ?? [];
  const at = (id: string, ...rest: string[]) => path.join(root, id, ...rest);
  const info = ({ note, ...rest }: Doc) => ({ ...rest, pages: note.pages.length });
  /** One change at a time per note. */
  const locked = <T>(id: string, f: () => Promise<T>): Promise<T> => {
    const p = (locks.get(id) ?? Promise.resolve()).then(f, f);
    locks.set(
      id,
      p.catch(() => {}),
    );
    return p;
  };

  const olds = async (id: string) =>
    (await fs.readdir(at(id, 'old')).catch(() => [] as string[]))
      .filter((f) => /^\d+\.json$/.test(f))
      .sort((a, b) => parseInt(b) - parseInt(a));
  async function load(id: string): Promise<Kept | null> {
    const now = await readJson<Kept>(at(id, 'note.json'));
    if (good(now)) return now;
    for (const f of await olds(id)) {
      const k = await readJson<Kept>(at(id, 'old', f));
      if (good(k)) return k;
    }
    return null;
  }
  for (const id of await fs.readdir(root)) {
    if (!ID.test(id)) continue;
    const k = await load(id);
    if (k)
      index.set(id, {
        rev: k.rev,
        stamp: k.stamp,
        info: info(k.doc),
        pictured: (await readJson<{ ink: string }>(at(id, 'pages.json')))?.ink,
        read: (await readJson<Reading>(at(id, 'reading.json'))) ?? undefined,
        seq: ++seq,
      });
    else if (await readJson(at(id, 'purged.json')))
      index.set(id, { rev: 0, stamp: '', info: { id, state: 'gone', pages: 0 }, purged: true, seq: ++seq });
    else if (await fs.stat(at(id, 'note.json')).catch(() => null))
      console.error(`Note ${id} could not be read. Its files are untouched.`);
  }

  const missing = (e: Entry) => {
    const m = (e.info.commits ?? []).map((c) => c.id).filter((c) => !held.has(c));
    const i = (e.info.images ?? []).filter((x) => ID.test(x) && !seen.has(x));
    const c = ['sort', 'filed'].includes(e.info.state) ? e.info.commits?.at(-1) : undefined,
      undrawn = c && held.has(c.id) && !drawn.has(c.id) && e.pictured !== c.ink ? c.id : '';
    return {
      ...(m.length ? { missing: m } : {}),
      ...(undrawn ? { undrawn } : {}),
      ...(i.length ? { images: i } : {}),
    };
  };
  const meta = (id: string, e: Entry): Meta =>
    e.purged
      ? { id, rev: 0, state: 'gone', purged: true }
      : {
          id,
          rev: e.rev,
          state: e.info.state,
          gone: e.info.gone,
          ink: e.info.ink,
          pictured: e.pictured,
          read: e.read,
          ...missing(e),
        };
  const bump = (e: Entry) => {
    e.seq = ++seq;
  };
  const readPages = (folder: string, of: number) =>
    Promise.all(Array.from({ length: of }, (_, i) => fs.readFile(path.join(folder, `${i + 1}.jpg`))));
  const current = (id: string) => readJson<{ ink: string; of: number }>(at(id, 'pages.json'));
  async function setCurrent(id: string, e: Entry, ink: string, of: number) {
    await writeSafely(at(id, 'pages.json'), JSON.stringify({ ink, of }));
    for (const f of await fs.readdir(at(id)))
      if (f.startsWith('pages-') && f !== `pages-${ink}`)
        await fs.rm(at(id, f), { recursive: true, force: true });
    e.pictured = ink;
    bump(e);
  }
  return {
    boot,
    index,
    get seq() {
      return seq;
    },
    since: (n: number) => [...index].filter(([, e]) => e.seq > n).map(([id, e]) => meta(id, e)),
    load,
    /** `base` is the version the device started from, `sent` the saves it never heard back about. Anything else is a conflict. */
    put: (
      id: string,
      { base, sent, stamp, doc }: { base: number; sent: string[]; stamp: string; doc: Doc },
    ) =>
      locked(id, async () => {
        const e = index.get(id),
          live = e && !e.purged ? e : undefined;
        if (live && live.stamp === stamp) return { ok: true as const, rev: live.rev };
        if (live && base < live.rev && !sent.includes(live.stamp))
          return { ok: false as const, ...(await load(id))! };
        const kept: Kept = { rev: Math.max(live?.rev ?? 0, base) + 1, stamp, at: Date.now(), doc };
        await fs.mkdir(at(id, 'old'), { recursive: true });
        if (live) {
          // keep earlier versions: at most one every ten minutes, and always one before a page loses most of its ink
          const list = await olds(id),
            last = list[0] && (await fs.stat(at(id, 'old', list[0]))),
            was = await readJson<Kept>(at(id, 'note.json'));
          const ink = (d: Doc) => d.note.pages.reduce((n, p) => n + p.strokes.length, 0);
          if (good(was) && (!last || Date.now() - last.mtimeMs > OLD_EVERY || ink(doc) < ink(was.doc) / 2)) {
            await writeSafely(at(id, 'old', `${was.rev}.json`), JSON.stringify(was));
            for (const f of list.slice(KEEP_OLD - 1)) await fs.rm(at(id, 'old', f), { force: true });
          }
        }
        await writeSafely(at(id, 'note.json'), JSON.stringify(kept));
        await fs.rm(at(id, 'purged.json'), { force: true });
        const next: Entry = {
          rev: kept.rev,
          stamp,
          info: info(doc),
          pictured: live?.pictured,
          read: live?.read,
          seq: 0,
        };
        bump(next);
        index.set(id, next);
        return { ok: true as const, rev: kept.rev };
      }),
    /** Commits never change, so one that is here already is left alone. */
    commit: (id: string) =>
      ID.test(id) ? readJson<Blob>(path.join(saved, `${id}.json`)) : Promise.resolve(null),
    addCommit: (b: Blob) =>
      locked(`commit ${b.id}`, async () => {
        if (held.has(b.id)) return;
        await writeSafely(path.join(saved, `${b.id}.json`), JSON.stringify(b));
        held.add(b.id);
        for (const [id, e] of index) {
          const c = e.info.commits?.find((c) => c.id === b.id);
          if (!c) continue;
          bump(e);
          // Nothing written since: the note looks like this commit, so its pictures needn't be sent twice.
          if (drawn.has(c.id) && e.pictured !== c.ink)
            await locked(id, async () => {
              const now = index.get(id);
              if (now?.info.ink !== c.ink || now.info.pages !== c.pages) return;
              await fs.cp(path.join(drawings, c.id), at(id, `pages-${c.ink}`), { recursive: true });
              await setCurrent(id, now, c.ink, c.pages);
            });
        }
      }),
    /** Pictures of the pages as they were at a commit. They are sent before the commit itself, and count once all are here. */
    commitPicture: (id: string, page: number, of: number, jpg: Buffer) =>
      locked(`commit ${id}`, async () => {
        const known = [...index.values()].some((e) =>
          e.info.commits?.some((c) => c.id === id && c.pages === of),
        );
        if (!known || page >= of) return false;
        if (drawn.has(id)) return true;
        const part = path.join(drawings, `${id}.part`);
        await fs.mkdir(part, { recursive: true });
        await writeSafely(path.join(part, `${page + 1}.jpg`), jpg);
        if ((await fs.readdir(part)).filter((f) => /^\d+\.jpg$/.test(f)).length >= of) {
          await fs.rename(part, path.join(drawings, id));
          drawn.add(id);
          for (const e of index.values()) if (e.info.commits?.some((c) => c.id === id)) bump(e);
        }
        return true;
      }),
    hasPicturesOf: (id: string, c: Commit) => drawn.has(c.id) || index.get(id)?.pictured === c.ink,
    /** Never anything newer than the commit: ink that isn't committed stays out of it. */
    picturesOf: async (id: string, c: Commit) => {
      if (drawn.has(c.id)) return readPages(path.join(drawings, c.id), c.pages);
      const p = await current(id);
      return p?.ink === c.ink ? readPages(at(id, `pages-${p.ink}`), p.of) : null;
    },
    /** Keeps the pictures of each note's newest commit and of those the git copy still has to write. The rest can go. */
    tidyPictures: async (copied?: (id: string) => string | undefined) => {
      const need = new Set<string>();
      for (const [id, e] of index) {
        const list = e.info.commits ?? [];
        const from = copied ? list.findIndex((c) => c.id === copied(id)) + 1 : list.length;
        for (const c of [...list.slice(from), ...list.slice(-1)]) need.add(c.id);
      }
      for (const id of [...drawn])
        if (!need.has(id)) {
          drawn.delete(id);
          await fs.rm(path.join(drawings, id), { recursive: true, force: true });
        }
    },
    image: async (id: string) => {
      const f = seen.get(id);
      return f
        ? {
            data: await fs.readFile(path.join(shots, f)),
            type: f.endsWith('.png') ? 'image/png' : 'image/jpeg',
          }
        : null;
    },
    addImage: (id: string, data: Buffer, ext: 'jpg' | 'png') =>
      locked(`image ${id}`, async () => {
        if (seen.has(id)) return;
        await writeSafely(path.join(shots, `${id}.${ext}`), data);
        seen.set(id, `${id}.${ext}`);
        for (const e of index.values()) if (e.info.images?.includes(id)) bump(e);
      }),
    /** Page pictures arrive one by one; they count once every page of that exact ink is here. */
    picture: (id: string, page: number, of: number, ink: string, jpg: Buffer) =>
      locked(id, async () => {
        const e = index.get(id);
        if (!e || e.purged || e.info.ink !== ink || e.info.pages !== of || page >= of) return false;
        const folder = at(id, `pages-${ink}`);
        await fs.mkdir(folder, { recursive: true });
        await writeSafely(path.join(folder, `${page + 1}.jpg`), jpg);
        const have = (await fs.readdir(folder)).filter((f) => /^\d+\.jpg$/.test(f)).length;
        if (have >= of) await setCurrent(id, e, ink, of);
        return true;
      }),
    pictures: async (id: string) => {
      const p = await current(id);
      return p ? readPages(at(id, `pages-${p.ink}`), p.of) : null;
    },
    reading: (id: string, read: Reading | undefined) =>
      locked(id, async () => {
        const e = index.get(id);
        if (!e || e.purged) return;
        if (read && read.status !== 'reading')
          await writeSafely(at(id, 'reading.json'), JSON.stringify(read));
        e.read = read;
        bump(e);
      }),
    extras: () => extras,
    /** Templates and subjects: the newest change to each one wins. */
    addExtras: (list: Extra[]) =>
      locked('extras', async () => {
        const all = new Map(extras.map((x) => [x.key, x]));
        let changed = false;
        for (const x of list)
          if ((all.get(x.key)?.when ?? -1) < x.when) {
            all.set(x.key, x);
            changed = true;
          }
        if (changed) {
          const next = [...all.values()];
          await writeSafely(extrasFile, JSON.stringify(next));
          extras = next;
        }
        return extras;
      }),
    /** Notes deleted 30 days ago go for good. The empty folder tells other devices not to send them back. */
    purge: async (now = Date.now()) => {
      for (const [id, e] of index)
        if (!e.purged && e.info.state === 'gone' && e.info.gone && now - e.info.gone > 30 * DAY)
          await locked(id, async () => {
            const others = new Set(
              [...index]
                .filter(([x]) => x !== id)
                .flatMap(([, x]) => (x.info.commits ?? []).map((c) => c.id)),
            );
            for (const c of e.info.commits ?? [])
              if (!others.has(c.id)) {
                await fs.rm(path.join(saved, `${c.id}.json`), { force: true });
                held.delete(c.id);
                drawn.delete(c.id);
                await fs.rm(path.join(drawings, c.id), { recursive: true, force: true });
              }
            const kept = new Set(
              [...index].filter(([x]) => x !== id).flatMap(([, x]) => x.info.images ?? []),
            );
            for (const i of e.info.images ?? [])
              if (!kept.has(i) && seen.has(i)) {
                await fs.rm(path.join(shots, seen.get(i)!), { force: true });
                seen.delete(i);
              }
            await writeSafely(at(id, 'purged.json'), JSON.stringify({ at: now }));
            for (const f of await fs.readdir(at(id)))
              if (f !== 'purged.json') await fs.rm(at(id, f), { recursive: true, force: true });
            const p: Entry = {
              rev: 0,
              stamp: '',
              info: { id, state: 'gone', pages: 0 },
              purged: true,
              seq: 0,
            };
            bump(p);
            index.set(id, p);
          });
    },
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;
