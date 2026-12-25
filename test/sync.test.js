// The whole trip, with a real server on a spare port and a device that only remembers what it saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startApp } from '../server/app.ts';
import { parse } from '../server/reader.ts';
import { createSync, touch, dirty } from '../web/sync.js';
import { makePdf } from '../web/pdf.js';
import { record, pagesAt } from '../web/commits.js';
import { slug } from '../server/mirror.ts';
import { claude } from '../server/reader.ts';
import { execFileSync } from 'node:child_process';

const uid = () => crypto.randomUUID(),
  JPG = Buffer.from('ffd8ffc0000b080010000c01011100ffd9', 'hex');
const answer = (o = {}) =>
  JSON.stringify({
    text: 'eigenvectors keep direction',
    title: 'Eigenvectors',
    subject: 'Linear algebra',
    tags: ['Matrices'],
    ...o,
  });
async function mac(t, o = {}) {
  const data = o.data ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'notebook-')));
  let app;
  const calls = [];
  const start = async () => {
    app = await startApp({
      port: 0,
      data,
      run: () => async (p, pages, stop) => {
        calls.push([p, pages.length, pages[0].toString('latin1')]);
        return (o.run ?? answer)(p, stop);
      },
      reader: { waits: [0, 5, 5], log: () => {} },
      hasClaude: o.hasClaude,
    });
  };
  await fs.writeFile(
    path.join(data, 'settings.json'),
    JSON.stringify({ ai: true, git: false, ...o.settings }),
  );
  await start();
  t.after(async () => {
    await app.stop();
    await fs.rm(data, { recursive: true, force: true });
  });
  return {
    data,
    calls,
    get url() {
      return `http://127.0.0.1:${app.port}`;
    },
    get store() {
      return app.store;
    },
    get settings() {
      return app.settings;
    },
    get mirror() {
      return app.mirror;
    },
    restart: async (between = () => {}) => {
      await app.stop();
      await between();
      await start();
    },
    stop: () => app.stop(),
    start,
  };
}
/** A device: `disk` is all that survives a crash. `line` decides what happens to each request. */
function device(m, disk = new Map()) {
  const d = {
    disk,
    blobs: new Map(),
    items: [...disk.values()].map((v) => structuredClone(v)),
    open: null,
    line: 'up',
    splits: 0,
    sent: 0,
    extras: [],
    pictures: async () => JPG,
  };
  d.save = (...ns) => {
    for (const n of ns) disk.set(n.id, structuredClone(n));
  };
  d.sync = createSync({
    list: () => d.items,
    add: (n) => d.items.push(n),
    drop: async (n) => {
      disk.delete(n.id);
      d.items = d.items.filter((x) => x !== n);
    },
    put: async (ns) => d.save(...ns),
    busy: (n) => n === d.open,
    pictures: (n, i) => d.pictures(n, i),
    version: async (n, id) => {
      const pages = pagesAt(n, id, d.blobs);
      return pages && { note: { pages } };
    },
    blob: async (id) => d.blobs.get(id),
    image: async (id) => d.photos?.get(id),
    split: () => d.splits++,
    slow: d.slow ?? 3000,
    extras: {
      all: () => d.extras,
      take: (l) => {
        d.extras = l;
      },
    },
    fetch: async (u, o) => {
      if (d.line === 'down') throw new TypeError('Load failed');
      if (d.line === 'no answer' && o.method === 'PUT') {
        await fetch(m.url + u, { ...o, signal: undefined });
        throw new TypeError('Network connection was lost');
      }
      if (o.method === 'PUT') d.sent++;
      const r = await fetch(m.url + u, o);
      await d.during?.(u, o);
      return r;
    },
  });
  d.go = async () => {
    await d.sync.start();
    d.sync.stop();
    return d.sync.status();
  };
  d.write = (n, k = 1) => {
    for (let i = 0; i < k; i++)
      n.note.pages[0].strokes.push({
        id: uid(),
        tool: 'pen',
        color: '#000',
        size: 3,
        pts: [1, 2, 0.5, 3, 4, 0.5],
      });
    n.when = Date.now();
    touch(n, true);
    d.save(n);
  };
  d.make = (state = 'draft', title = '') => {
    const n = {
      id: uid(),
      state,
      title,
      about: '',
      when: Date.now(),
      note: { paper: 'lined', pages: [{ strokes: [] }] },
    };
    d.items.push(n);
    d.write(n);
    return n;
  };
  d.commit = (n, m = '') => {
    const r = record(n, d.blobs, m);
    n.commits = [...(n.commits ?? []), r.entry];
    d.blobs.set(r.blob.id, r.blob);
    if (n.state === 'draft') n.state = 'sort';
    touch(n);
    d.save(n);
    return r.entry;
  };
  d.crash = () => device(m, disk);
  return d;
}
const ink = (n) => n.note.pages[0].strokes.length,
  until = async (f) => {
    for (let i = 0; i < 200; i++) {
      if (await f()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail('never happened');
  };

test('a note reaches the computer, and another device gets it', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m),
    n = a.make('draft', 'Dot product');
  assert.deepEqual(await a.go(), { state: 'ok', heard: true, waiting: 0 });
  await b.go();
  assert.equal(b.items[0].title, 'Dot product');
  assert.deepEqual(b.items[0].note, n.note);
  assert.equal(dirty(b.items[0]), false);
  const sent = a.sent;
  await a.go();
  assert.equal(a.sent, sent, 'nothing is sent twice');
});
test('no connection: everything waits on the device, then goes', async (t) => {
  const m = await mac(t),
    a = device(m);
  a.line = 'down';
  const n = a.make();
  assert.deepEqual(await a.go(), { state: 'offline', heard: false, waiting: 1 });
  const later = a.crash();
  assert.equal(ink(later.items[0]), 1);
  await later.go();
  assert.equal((await m.store.load(n.id)).doc.note.pages[0].strokes.length, 1);
});
test('the computer saved it but the answer got lost: no copies, even after more writing and a restart', async (t) => {
  const m = await mac(t);
  let a = device(m);
  const n = a.make();
  a.line = 'no answer';
  assert.equal((await a.go()).waiting, 1);
  a.write(n);
  assert.equal((await a.go()).state, 'offline');
  a.write(n);
  a = a.crash();
  assert.deepEqual(await a.go(), { state: 'ok', heard: true, waiting: 0 });
  assert.equal(a.items.length, 1);
  assert.equal(a.splits, 0);
  assert.equal(m.store.index.size, 1);
  assert.equal(ink((await m.store.load(n.id)).doc), 3);
});
test('writing while a slow send is under way loses nothing', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make();
  let once = true;
  a.during = async (u, o) => {
    if (o.method === 'PUT' && !u.includes('pages') && once) {
      once = false;
      a.write(n, 5);
    }
  };
  await a.go();
  a.during = null;
  assert.equal(ink(n), 6);
  assert.equal(ink(a.disk.get(n.id)), 6);
  await a.go();
  assert.equal(ink((await m.store.load(n.id)).doc), 6);
  assert.equal(a.splits, 0);
});
test('changed on two devices: both versions are kept, on both', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m),
    n = a.make('draft', 'Plan');
  await a.go();
  await b.go();
  a.write(n, 2);
  b.write(b.items[0], 4);
  await a.go();
  await b.go();
  await a.go();
  await b.go();
  for (const d of [a, b]) {
    assert.deepEqual(d.items.map(ink).sort(), [3, 5]);
    assert.deepEqual([...d.disk.values()].map(ink).sort(), [3, 5]);
    assert.equal(new Set(d.items.map((x) => x.id)).size, 2);
  }
});
test('two tabs that both find the same clash make one copy, not two', async (t) => {
  const m = await mac(t),
    a = device(m),
    other = device(m),
    n = a.make('draft', 'Plan');
  await a.go();
  await other.go();
  a.write(n, 2);
  other.write(other.items[0], 4);
  await other.go();
  const b = a.crash(); // a second tab, with the same change
  let waiting = 0,
    both;
  const met = new Promise((ok) => (both = ok));
  for (const d of [a, b])
    d.during = async (u, o) => {
      if (o.method !== 'PUT' || d.met) return;
      d.met = true;
      if (++waiting === 2) both();
      await met; // both hear of the clash before either has saved
    };
  await Promise.all([a.go(), b.go()]);
  await other.go();
  assert.deepEqual(other.items.map(ink).sort(), [3, 5]);
  assert.deepEqual([...a.disk.values()].map(ink).sort(), [3, 5]);
});
test('a note another tab brings in while it is being saved is listed once', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m);
  a.make('draft', 'Plan');
  await a.go();
  const { save } = b;
  b.save = (...ns) => {
    save(...ns);
    for (const n of ns) if (!b.items.some((x) => x.id === n.id)) b.items.push(structuredClone(n));
  };
  await b.go();
  assert.equal(b.items.length, 1);
});
test('the page being written on is never replaced', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m),
    n = a.make();
  await a.go();
  await b.go();
  a.open = n;
  b.write(b.items[0], 3);
  await b.go();
  await a.go();
  assert.equal(ink(n), 1);
  a.open = null;
  await a.go();
  assert.equal(ink(n), 4);
});
test('the computer loses or damages its copy: the older one is used and the device sends its own again', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make();
  await a.go();
  a.write(n, 3);
  await a.go();
  a.write(n, 3);
  await a.go();
  await m.restart(() => fs.writeFile(path.join(m.data, 'notes', n.id, 'note.json'), '{"half'));
  assert.ok(m.store.index.get(n.id).rev < 3);
  await a.go();
  assert.equal(ink(n), 7);
  assert.equal(a.splits, 0);
  assert.equal(ink((await m.store.load(n.id)).doc), 7);
  await m.restart(() => fs.rm(path.join(m.data, 'notes', n.id), { recursive: true }));
  await a.go();
  assert.equal(ink((await m.store.load(n.id)).doc), 7);
});
test('erasing most of a page keeps the version before it', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make();
  a.write(n, 9);
  await a.go();
  a.write(n, 9);
  await a.go();
  n.note.pages[0].strokes = n.note.pages[0].strokes.slice(0, 1);
  touch(n, true);
  await a.go();
  const old = await fs.readdir(path.join(m.data, 'notes', n.id, 'old')),
    kept = await Promise.all(
      old.map(async (f) =>
        ink(JSON.parse(await fs.readFile(path.join(m.data, 'notes', n.id, 'old', f), 'utf8')).doc),
      ),
    );
  assert.ok(kept.includes(19), String(kept));
});
test('one note the computer refuses does not hold up the others', async (t) => {
  const m = await mac(t),
    a = device(m),
    bad = a.make(),
    ok = a.make();
  bad.state = 'nonsense';
  const s = await a.go();
  assert.equal(s.state, 'refused');
  assert.equal(s.waiting, 1);
  assert.ok(m.store.index.has(ok.id));
  assert.equal(ink(a.disk.get(bad.id)), 1);
});
test('deleted notes go from both sides after 30 days, and do not come back', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make();
  await a.go();
  n.state = 'gone';
  n.gone = Date.now();
  touch(n);
  await a.go();
  await m.store.purge();
  assert.ok(await m.store.load(n.id));
  await m.store.purge(Date.now() + 31 * 864e5);
  assert.equal(await m.store.load(n.id), null);
  await m.restart();
  await a.go();
  assert.equal(a.items.length, 0);
  assert.equal((await device(m).go()).waiting, 0);
});
test('templates and subjects: the newest change wins, wherever it was made', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m);
  a.extras = [
    { key: 'x', name: 'Old', when: 1 },
    { key: 'y', when: 5 },
  ];
  b.extras = [{ key: 'x', name: 'New', when: 2 }];
  await a.go();
  await b.go();
  await a.go();
  assert.equal(a.extras.find((x) => x.key === 'x').name, 'New');
  assert.equal(b.extras.length, 2);
  await m.restart();
  assert.equal(m.store.extras().length, 2);
});

test('Claude reads a committed note; only a suggestion comes back', async (t) => {
  const m = await mac(t),
    a = device(m),
    draft = a.make(),
    n = a.make('draft', 'My own title');
  a.commit(n);
  await a.go();
  await until(() => m.store.index.get(n.id).read?.status === 'done');
  await a.go();
  assert.deepEqual(n.read.guess, {
    title: 'Eigenvectors',
    subject: 'Linear algebra',
    project: '',
    tags: ['matrices'],
  });
  assert.match(n.read.text, /eigenvectors/);
  assert.equal(a.disk.get(n.id).read.status, 'done');
  assert.equal(n.title, 'My own title');
  assert.equal(n.state, 'sort');
  assert.equal(n.subject, undefined);
  assert.equal((await m.store.load(n.id)).doc.read, undefined);
  assert.equal(draft.read, undefined);
  assert.equal(m.calls.length, 1);
  n.state = 'filed';
  n.subject = 'Topology';
  touch(n);
  await a.go();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(m.calls.length, 1, 'filing does not read it again');
  a.write(n);
  await a.go();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(m.calls.length, 1, 'changes wait for a commit');
  a.commit(n);
  await a.go();
  await until(() => m.calls.length === 2);
  assert.match(m.calls[1][0], /Topology/);
  assert.match(m.calls[1][0], /Earlier text/);
  await until(() => m.store.index.get(n.id).read.ink === n.ink);
});
test('Claude keeps failing: the note is safe, it says so, and trying again works', async (t) => {
  let broken = true;
  const m = await mac(t, {
      run: () => {
        if (broken) throw new Error('limit reached');
        return answer();
      },
    }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  await until(() => m.store.index.get(n.id).read?.status === 'failed');
  assert.equal(m.calls.length, 3);
  await a.go();
  assert.equal(n.read.status, 'failed');
  assert.equal(ink((await m.store.load(n.id)).doc), 1);
  await m.restart();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(m.calls.length, 3);
  broken = false;
  await fetch(`${m.url}/api/notes/${n.id}/read`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  await until(() => m.store.index.get(n.id).read.status === 'done');
});
test('a restart while Claude is reading starts that note again', async (t) => {
  let stuck = true;
  const m = await mac(t, { run: () => (stuck ? new Promise(() => {}) : answer()) }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  await until(() => m.calls.length === 1);
  stuck = false;
  await m.restart();
  await until(() => m.store.index.get(n.id).read?.status === 'done');
});
test('long notes are read in parts', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make();
  for (let i = 0; i < 9; i++) n.note.pages.push({ strokes: [] });
  touch(n, true);
  a.commit(n);
  await a.go();
  await until(() => m.store.index.get(n.id).read?.status === 'done');
  assert.deepEqual(
    m.calls.map((c) => c[1]),
    [8, 2],
  );
});
test('odd answers from Claude are refused or tidied', () => {
  assert.throws(() => parse('Sorry, I can’t'));
  assert.throws(() => parse('{"title":"x","subject":"y"}'));
  assert.throws(() => parse('{"text":"x","title":"","subject":"y"}'));
  assert.deepEqual(
    parse('```json\n' + answer({ tags: ['A', 'a', 5, 'b', 'c', 'd', 'e'], title: ' Two\nlines ' }) + '\n```')
      .guess,
    { title: 'Two lines', subject: 'Linear algebra', project: '', tags: ['a', 'b', 'c', 'd'] },
  );
});

test('the server only answers its own pages', async (t) => {
  const m = await mac(t),
    put = (p, o) =>
      fetch(m.url + p, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        ...o,
      }).then((r) => r.status);
  assert.equal((await fetch(m.url + '/..%2fpackage.json')).status, 404);
  assert.equal((await fetch(m.url + '/api/notes/..%2f..%2fx')).status, 404);
  assert.equal(await put('/api/notes/' + uid()), 400);
  assert.equal(await put('/api/notes/' + uid(), { headers: { 'content-type': 'text/plain' } }), 415);
  assert.equal(await put('/index.html'), 405);
  const other = await new Promise((ok) =>
    http.get(m.url + '/api/notes', { headers: { host: 'evil.example' } }, (r) => ok(r.statusCode)),
  );
  assert.equal(other, 403);
  m.settings.now.hosts.push('notes.lan');
  for (const [host, status] of [
    ['notes.lan', 200],
    ['notes.lan:8443', 200],
    ['mac.example.ts.net:8443', 200],
    ['notes.lan.evil.example', 403],
  ])
    assert.equal(
      await new Promise((ok) => http.get(m.url, { headers: { host } }, (r) => ok(r.statusCode))),
      status,
      host,
    );
  assert.equal((await fetch(m.url + '/%00')).status, 400);
  assert.match((await fetch(m.url)).headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const sw = await (await fetch(m.url + '/sw.js')).text();
  for (const f of ['/app.js', '/sync.js', '/style.css', '/icons/icon-512.png'])
    assert.ok(sw.includes(`"${f}"`), f);
});
test('a PDF has every page, and the computer makes one too', async (t) => {
  const s = Buffer.from(makePdf([JPG, JPG, JPG])).toString('latin1');
  assert.match(s, /\/Count 3/);
  assert.match(s, /\/Width 12\/Height 16/);
  const at = +/startxref\n(\d+)/.exec(s)[1];
  assert.equal(s.slice(at, at + 4), 'xref');
  for (const [i, o] of [...s.matchAll(/^(\d{10}) 00000 n/gm)].entries())
    assert.ok(s.slice(+o[1]).startsWith(`${i + 1} 0 obj`));
  const m = await mac(t),
    a = device(m),
    n = a.make();
  await a.go();
  const r = await fetch(`${m.url}/api/notes/${n.id}/pdf`);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
});

test('commits reach the computer and another device, and stay after a restart', async (t) => {
  const m = await mac(t),
    a = device(m),
    b = device(m),
    n = a.make();
  const c = a.commit(n, 'Start');
  a.write(n);
  const d = a.commit(n);
  await a.go();
  assert.deepEqual(m.store.since(0)[0].missing, undefined);
  await m.restart();
  assert.deepEqual((await m.store.commit(c.id)).add, a.blobs.get(c.id).add);
  await b.go();
  assert.deepEqual(
    b.items[0].commits.map((x) => x.id),
    [c.id, d.id],
  );
  assert.equal((await fetch(`${m.url}/api/commits/${d.id}`)).status, 200);
  assert.equal((await fetch(`${m.url}/api/commits/${uid()}`)).status, 404);
  await fs.rm(path.join(m.data, 'commits', `${c.id}.json`));
  await m.restart();
  await a.go();
  assert.ok(await m.store.commit(c.id), 'a lost commit is sent again');
});
test('two versions share their commits; deleting one leaves them for the other', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make(),
    c = a.commit(n),
    twin = { ...structuredClone(n), id: uid() };
  a.items.push(twin);
  touch(twin, true);
  await a.go();
  for (const x of [n, twin]) {
    x.state = 'gone';
    x.gone = Date.now();
    touch(x);
    await a.go();
    await m.store.purge(Date.now() + 31 * 864e5);
    assert.equal(!!(await m.store.commit(c.id)), x === n);
  }
});
test('Claude writes the message for a commit without one, and only suggests projects that exist', async (t) => {
  const m = await mac(t, { run: () => answer({ project: 'Robot arm', change: 'Add the second joint' }) }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  await until(() => m.store.index.get(n.id).read?.status === 'done');
  assert.equal(m.store.index.get(n.id).read.guess.project, '');
  assert.equal(m.store.index.get(n.id).read.said, undefined);
  a.extras = [{ key: 'project:robot arm', kind: 'project', name: 'Robot Arm', when: 1 }];
  a.write(n);
  const c = a.commit(n);
  await a.go();
  await until(() => m.calls.length === 2 && m.store.index.get(n.id).read.status === 'done');
  await a.go();
  assert.equal(n.read.said[c.id], 'Add the second joint');
  a.write(n);
  a.commit(n);
  await a.go();
  await until(() => m.calls.length === 3 && m.store.index.get(n.id).read.status === 'done');
  assert.equal(m.store.index.get(n.id).read.guess.project, 'Robot Arm');
  assert.equal(n.project, undefined);
});
test('sorting is off until it is turned on, and nothing is read before that', async (t) => {
  const m = await mac(t, { settings: { ai: null } }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(m.calls.length, 0);
  const post = (b) =>
    fetch(m.url + '/api/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b),
    });
  assert.equal((await post({ ai: 'yes' })).status, 400);
  assert.equal((await post({ ai: true })).status, 200);
  await until(() => m.calls.length === 1);
  assert.equal(JSON.parse(await fs.readFile(path.join(m.data, 'settings.json'), 'utf8')).ai, true);
});
test('without Claude Code sorting stays off, and a missing command is not tried again', async (t) => {
  const m = await mac(t, {
      settings: { ai: null },
      hasClaude: async () => false,
      run: () => {
        throw Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
      },
    }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  const r = await fetch(m.url + '/api/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"ai":true}',
  });
  assert.equal(r.status, 424);
  assert.equal(m.settings.now.ai, null);
  await m.settings.set({ ai: true });
  await m.restart();
  await until(() => m.store.index.get(n.id).read?.status === 'failed');
  assert.equal(m.calls.length, 1);
});
const setAi = (m, ai) =>
  fetch(m.url + '/api/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ai }),
  });
for (const [how, stop] of [
  ['turning sorting off', (m) => setAi(m, false)],
  [
    'deleting the note',
    async (m, a, n) => {
      n.state = 'gone';
      touch(n);
      await a.go();
    },
  ],
])
  test(`${how} stops a long note that is being read`, async (t) => {
    let answerNow, aborted;
    const m = await mac(t, {
        run: (p, signal) =>
          new Promise((ok) => {
            signal.addEventListener('abort', () => (aborted = true));
            answerNow = () => ok(answer());
          }),
      }),
      a = device(m),
      n = a.make();
    for (let i = 0; i < 19; i++) n.note.pages.push({ strokes: [] });
    a.commit(n);
    await a.go();
    await until(() => m.calls.length === 1);
    await stop(m, a, n);
    assert.ok(aborted, 'the running Claude is told to stop');
    answerNow();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(m.calls.length, 1, 'no more pages are sent');
    assert.equal(m.store.index.get(n.id).read, undefined);
  });
test('Claude Code that is not signed in says so at once, and one try reads every note that waited', async (t) => {
  let signedIn = false;
  const m = await mac(t, {
      run: () => {
        if (!signedIn) throw new Error('Not logged in · Please run /login');
        return answer();
      },
    }),
    a = device(m),
    n = a.make(),
    other = a.make();
  a.commit(n);
  a.commit(other);
  const read = (x) => m.store.index.get(x.id).read;
  await a.go();
  await until(() => [n, other].every((x) => read(x)?.status === 'failed'));
  assert.equal(m.calls.length, 2, 'it is not tried again on its own');
  assert.equal(read(n).why, 'signin');
  signedIn = true;
  await fetch(`${m.url}/api/notes/${n.id}/read`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  await until(() => [n, other].every((x) => read(x).status === 'done'));
  assert.equal(read(n).why, undefined);
});
test('API keys are not passed on to Claude', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notebook-')),
    bin = path.join(dir, 'claude');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(
    bin,
    `#!${process.execPath}\nconsole.log(JSON.stringify({ type: 'result', result: Object.keys(process.env).join() }))`,
    { mode: 0o755 },
  );
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_AUTH_TOKEN = 'made up';
  t.after(() => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
  });
  const seen = await claude(bin)('', [], new AbortController().signal);
  assert.match(seen, /PATH/);
  assert.doesNotMatch(seen, /ANTHROPIC_(API_KEY|AUTH_TOKEN)/);
});
test('two servers never share a data folder', async (t) => {
  const m = await mac(t);
  await assert.rejects(startApp({ port: 0, data: m.data, run: () => answer }), /already running.*Open http/);
  await m.restart(async () => {
    // left by a crash: that process is gone
    await fs.writeFile(path.join(m.data, 'server.lock'), JSON.stringify({ pid: 2 ** 30, url: '' }));
  });
  await m.stop();
  assert.ok(!(await fs.readdir(m.data)).includes('server.lock'));
  await m.start();
});
test('a setting of the wrong kind is named at the start', async (t) => {
  const m = await mac(t),
    file = path.join(m.data, 'settings.json');
  await m.stop();
  for (const [k, v] of [
    ['subjects', 'Learning, Ideas'],
    ['hosts', null],
    ['git', 'no'],
    ['model', 5],
  ]) {
    await fs.writeFile(file, JSON.stringify({ [k]: v }));
    await assert.rejects(
      startApp({ port: 0, data: m.data, run: () => answer }),
      new RegExp(`"${k}".*must be`),
    );
  }
  await fs.writeFile(file, '{}');
  await m.start();
});
test('a broken note, list or address is refused and never stops the others', async (t) => {
  const m = await mac(t, { settings: { ai: false } }),
    send = (method, p, b) =>
      fetch(m.url + p, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b),
      }).then((r) => r.status);
  for (const bad of [
    { commits: 5 },
    { commits: [null] },
    { commits: [{ id: 'x', pages: 1 }] },
    { title: {} },
    { tags: 'a' },
    { tags: [1] },
  ]) {
    const id = uid(),
      doc = { id, state: 'draft', note: { pages: [{ strokes: [] }] }, ...bad };
    assert.equal(await send('PUT', `/api/notes/${id}`, { base: 0, sent: [], stamp: uid(), doc }), 400);
  }
  assert.equal(await send('PUT', `/api/notes/${uid()}`, null), 400);
  assert.equal(await send('POST', '/api/settings', null), 400);
  assert.equal(await send('POST', '/api/extras', null), 400);
  const long = { key: `project:${'p'.repeat(300)}`, kind: 'project', name: 'p'.repeat(300), when: 1 };
  assert.equal(await send('POST', '/api/extras', { list: [long] }), 200, 'a long name is not a broken one');
  const { port } = new URL(m.url);
  const status = await new Promise((ok) => http.get({ port, path: '//' }, (r) => ok(r.statusCode)));
  assert.equal(status, 404);
  assert.equal((await fetch(m.url + '/api/notes')).status, 200);
});
test('files a crash left half written are cleared away', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make(),
    half = path.join(m.data, 'notes', n.id, 'note.json.123.abc4.tmp');
  await a.go();
  await m.restart(() => fs.writeFile(half, '{"half'));
  await assert.rejects(fs.stat(half));
  assert.equal(m.store.index.size, 1);
});
test('Claude never sees ink that is not committed, also when sorting is turned on later', async (t) => {
  const m = await mac(t, { settings: { ai: false } }),
    a = device(m),
    n = a.make(),
    draft = a.make(),
    first = a.commit(n);
  a.pictures = async (x) => Buffer.concat([JPG, Buffer.from(`${x.note.pages[0].strokes.length} strokes`)]);
  a.write(n, 5);
  await a.go();
  assert.equal(m.store.index.get(n.id).pictured, n.ink);
  await fetch(m.url + '/api/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"ai":true}',
  });
  await until(() => m.store.index.get(n.id).read?.status === 'done');
  assert.equal(m.store.index.get(n.id).read.ink, first.ink);
  assert.equal(m.calls.length, 1);
  assert.match(m.calls[0][2], /1 strokes$/);
  assert.equal(m.store.index.get(draft.id).read, undefined);
});
test('commits from before their pictures were sent get them now, so they are read and reach git', async (t) => {
  const m = await mac(t, { settings: { ai: false, git: true } }),
    a = device(m),
    n = a.make('draft', 'Old'),
    c = a.commit(n);
  a.write(n);
  await a.go();
  await m.restart(() => fs.rm(path.join(m.data, 'commit-pages'), { recursive: true })); // as an older version left it
  await fs.rm(path.join(m.data, 'mirror.json'), { force: true });
  await m.settings.set({ ai: true });
  const meta = async () => (await (await fetch(m.url + '/api/notes')).json()).notes[0];
  assert.equal((await meta()).undrawn, c.id);
  await a.crash().go(); // a device without the commit can't draw it, and says nothing wrong
  assert.equal((await meta()).undrawn, c.id);
  await a.go();
  await until(() => m.store.index.get(n.id).read?.status === 'done');
  assert.equal(m.store.index.get(n.id).read.ink, c.ink);
  assert.equal((await meta()).undrawn, undefined);
});
test('a line too slow for pictures still gets the commits across', async (t) => {
  const m = await mac(t, { settings: { ai: false } }),
    a = device(m),
    n = a.make(),
    c = a.commit(n);
  a.during = async (u) => {
    if (u.includes('/commits/') && u.includes('/pages/')) throw new DOMException('slow', 'TimeoutError');
  };
  a.write(n);
  await a.go();
  assert.ok(await m.store.commit(c.id));
});
test('every commit becomes a real git commit; filing moves it; deleting removes it', async (t) => {
  const m = await mac(t, { settings: { ai: false, git: true } }),
    a = device(m),
    n = a.make('draft', '../../Café & Plans'),
    git = (...x) => execFileSync('git', ['-C', path.join(m.data, 'git'), ...x], { encoding: 'utf8' }).trim(),
    log = () => gitLog(m);
  a.commit(n, '-m "$(touch x)"');
  await a.go();
  await until(() => log().length === 1 && log()[0]);
  assert.equal(log()[0], '../../Café & Plans: -m "$(touch x)"');
  const at = (d) => `${d}/café-plans-${n.id.slice(0, 4)}`;
  assert.deepEqual(git('-c', 'core.quotepath=off', 'ls-files').split('\n'), [
    `${at('to-sort')}/note.md`,
    `${at('to-sort')}/page-1.jpg`,
  ]);
  Object.assign(n, { state: 'filed', subject: 'Ideas', project: 'Robot arm' });
  touch(n);
  await a.go();
  await until(() => log().length === 2);
  assert.match(log()[0], /^Move .* to Robot arm$/);
  assert.match(git('-c', 'core.quotepath=off', 'ls-files'), /^robot-arm\/café/);
  a.write(n);
  a.commit(n, 'Second');
  a.write(n);
  a.commit(n, 'Third');
  await a.go();
  await until(() => log().length === 4);
  assert.match(log()[1], /: Second$/);
  assert.match(log()[0], /: Third$/);
  assert.match(
    git('show', 'HEAD:' + `robot-arm/café-plans-${n.id.slice(0, 4)}/note.md`),
    /Project: Robot arm/,
  );
  const kept = () => fs.readdir(path.join(m.data, 'commit-pages'));
  await until(async () => (await kept()).join() === n.commits.at(-1).id); // the rest is in git now
  await m.restart();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(log().length, 4, 'a restart adds nothing');
  n.title = 'Café';
  touch(n);
  await a.go();
  await until(() => log().length === 5);
  assert.equal(log()[0], 'Rename to "Café"');
  assert.match(git('show', `HEAD:robot-arm/café-${n.id.slice(0, 4)}/note.md`), /^# Café\n/);
  n.state = 'gone';
  n.gone = Date.now();
  touch(n);
  await a.go();
  await until(() => log().length === 6);
  assert.equal(git('ls-files'), '');
  assert.equal(git('remote'), '');
});
test('writing on while Claude reads does not lose a git commit', async (t) => {
  let answerNow;
  const m = await mac(t, {
      settings: { ai: true, git: true },
      run: () => new Promise((ok) => (answerNow = () => ok(answer({ change: 'Add a line' })))),
    }),
    a = device(m),
    n = a.make('draft', 'Pots'),
    log = () => gitLog(m).join('\n');
  a.commit(n);
  await a.go();
  await until(() => answerNow);
  a.write(n);
  await a.go();
  assert.equal(log(), '', 'it waits for the answer');
  answerNow();
  await until(() => log() === 'Pots: First version');
  a.commit(n, 'Mine');
  a.write(n);
  a.commit(n);
  answerNow = null;
  await a.go();
  await until(() => answerNow);
  await until(() => log().startsWith('Pots: Mine'));
  answerNow();
  await until(() => log().startsWith('Pots: Add a line'));
  assert.equal(log().split('\n').length, 3);
});
const gitLog = (m) => {
  try {
    const o = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    return execFileSync('git', ['-C', path.join(m.data, 'git'), 'log', '--format=%s'], o)
      .trim()
      .split('\n');
  } catch {
    return []; // nothing committed yet
  }
};
test('a commit git could not take is tried again, not skipped', async (t) => {
  t.mock.method(console, 'error', () => {});
  const m = await mac(t, { settings: { ai: false, git: true } }),
    a = device(m),
    n = a.make('draft', 'Pots'),
    lock = path.join(m.data, 'git', '.git', 'index.lock');
  a.commit(n, 'One');
  await a.go();
  await until(() => gitLog(m).length === 1);
  await fs.writeFile(lock, '');
  a.write(n);
  a.commit(n, 'Two');
  await a.go();
  await until(() => console.error.mock.callCount() > 0);
  await fs.rm(lock);
  a.write(n);
  a.commit(n, 'Three');
  await a.go();
  await until(() => gitLog(m).length === 3);
  assert.deepEqual(gitLog(m), ['Pots: Three', 'Pots: Two', 'Pots: One']);
});
test('git uses the title you gave a note, never one Claude only suggested', async (t) => {
  const m = await mac(t, { settings: { ai: true, git: true } }),
    a = device(m),
    n = a.make();
  a.commit(n);
  await a.go();
  await until(() => gitLog(m).length === 1);
  assert.equal(m.store.index.get(n.id).read.guess.title, 'Eigenvectors');
  assert.deepEqual(gitLog(m), ['Untitled: First version']);
});
test('a commit made while Claude reads the one before keeps that message in git', async (t) => {
  let answerNow;
  const m = await mac(t, {
      settings: { ai: true, git: true },
      run: () => new Promise((ok) => (answerNow = () => ok(answer({ change: 'Add a line' })))),
    }),
    a = device(m),
    n = a.make('draft', 'Pots');
  a.commit(n);
  await a.go();
  await until(() => answerNow);
  answerNow();
  await until(() => gitLog(m).length === 1);
  answerNow = null;
  a.write(n);
  a.commit(n);
  await a.go();
  await until(() => answerNow);
  a.write(n);
  a.commit(n, 'Mine');
  await a.go();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(gitLog(m).length, 1, 'it waits for the answer');
  answerNow();
  await until(() => gitLog(m).length === 2);
  assert.equal(gitLog(m)[0], 'Pots: Add a line');
});
test('folder names are safe whatever a note is called', () => {
  assert.equal(slug('../..//etc'), 'etc');
  assert.equal(slug('.git'), 'git');
  assert.equal(slug('!!!'), 'untitled');
  assert.equal(slug('Ünï 数学'), 'ünï-数学');
  assert.ok(slug('x'.repeat(200)).length <= 60);
});

test('an image reaches the computer once, survives a restart, comes back if lost, and goes with the last note that used it', async (t) => {
  const m = await mac(t),
    a = device(m),
    n = a.make(),
    id = uid(),
    data = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
  a.photos = new Map([[id, { id, type: 'image/jpeg', data }]]);
  n.images = [id];
  touch(n, true);
  await a.go();
  const get = () => fetch(`${m.url}/api/images/${id}`),
    file = path.join(m.data, 'images', `${id}.jpg`);
  let r = await get();
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), data);
  await m.restart();
  assert.equal((await get()).status, 200);
  await fs.rm(file);
  await m.restart();
  await a.go();
  assert.equal((await get()).status, 200);
  const twin = { ...structuredClone(n), id: uid() };
  a.items.push(twin);
  touch(twin, true);
  await a.go();
  for (const x of [n, twin]) {
    x.state = 'gone';
    x.gone = Date.now();
    touch(x);
    await a.go();
    await m.store.purge(Date.now() + 31 * 864e5);
    assert.equal((await get()).status, x === n ? 200 : 404);
  }
});
test('only real pictures are taken, and only under a proper name', async (t) => {
  const m = await mac(t),
    put = (id, body, type = 'image/png') =>
      fetch(`${m.url}/api/images/${id}`, { method: 'PUT', headers: { 'content-type': type }, body }).then(
        (r) => r.status,
      );
  assert.equal(await put(uid(), '<svg onload=x>'), 400);
  assert.equal(await put(uid(), 'x', 'text/html'), 415);
  assert.equal(await put('..%2f..%2fx', new Uint8Array([0xff, 0xd8])), 400);
  assert.equal(await put(uid(), Buffer.from('89504e470d0a', 'hex')), 200);
});
