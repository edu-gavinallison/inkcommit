// Inkcommit's server. It listens on this computer only (127.0.0.1) and has no login: put it on your own devices with a private
// network such as Tailscale, never on the open internet.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ID, openStore, type Extra } from './store.ts';
import { startReader, type Run } from './reader.ts';
import { startMirror } from './mirror.ts';
import { askClaude, isAsk } from './ask.ts';
import { openSettings, type SettingsFile } from './settings.ts';
import { lockData } from './lock.ts';
import { makePdf } from '../web/pdf.js';

const web = path.resolve(import.meta.dirname, '..', 'web');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const JSON_TYPE = 'application/json; charset=utf-8',
  MB = 1024 * 1024;
class Bad extends Error {
  status: number;
  constructor(status: number, text: string) {
    super(text);
    this.status = status;
  }
}

async function body(req: http.IncomingMessage, type: RegExp, max: number) {
  // A page from another site can't send these types here without asking first, and it never gets a yes.
  if (!type.test(req.headers['content-type'] ?? '')) throw new Bad(415, 'Wrong type');
  const parts: Buffer[] = [];
  let n = 0;
  for await (const p of req) {
    n += p.length;
    if (n > max) throw new Bad(413, 'Too big');
    parts.push(p);
  }
  return Buffer.concat(parts);
}
const json = async (req: http.IncomingMessage, max: number) => {
  const b = await body(req, /^application\/json/, max);
  try {
    return JSON.parse(b.toString());
  } catch {
    throw new Bad(400, 'Not JSON');
  }
};
async function picture(req: http.IncomingMessage, number: string | undefined, url: URL) {
  const jpg = await body(req, /^image\/jpeg$/, 12 * MB),
    page = Number(number),
    of = Number(url.searchParams.get('of'));
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8 || !Number.isInteger(page) || page < 0 || !Number.isInteger(of))
    throw new Bad(400, 'Not a page');
  return { jpg, page, of };
}
const text = (v: unknown) => v === undefined || typeof v === 'string',
  listOf = (v: unknown, ok: (x: any) => boolean) => Array.isArray(v) && v.every(ok);
/** What a device sends to save a note. One odd note must not get in the way of the others later. */
function isSave(b: any, id: string) {
  const d = b?.doc;
  return (
    Number.isInteger(b?.base) &&
    b.base >= 0 &&
    typeof b.stamp === 'string' &&
    ID.test(b.stamp) &&
    Array.isArray(b.sent) &&
    d?.id === id &&
    ['draft', 'sort', 'filed', 'gone'].includes(d.state) &&
    listOf(d.note?.pages, (p) => Array.isArray(p?.strokes)) &&
    d.note.pages.length > 0 &&
    [d.title, d.about, d.subject, d.project, d.ink].every(text) &&
    (d.tags === undefined || listOf(d.tags, (t) => typeof t === 'string')) &&
    (d.images === undefined || listOf(d.images, (i) => typeof i === 'string')) &&
    (d.commits === undefined ||
      listOf(
        d.commits,
        (c) => typeof c?.id === 'string' && ID.test(c.id) && Number.isInteger(c.pages) && text(c.message),
      ))
  );
}

/** The offline copy is one set of files under one version, so old and new code never mix. */
async function worker() {
  const files = (await fs.readdir(web, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile() && TYPES[path.extname(f.name)] && f.name !== 'sw.js')
    .map((f) => path.relative(web, path.join(f.parentPath, f.name)))
    .sort();
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(await fs.readFile(path.join(web, f)));
  return (
    `const VERSION = '${hash.digest('hex').slice(0, 16)}', FILES = ${JSON.stringify(['/', ...files.filter((f) => f !== 'index.html').map((f) => '/' + f)])};\n` +
    (await fs.readFile(path.join(web, 'sw.js'), 'utf8'))
  );
}

export async function startApp({
  port,
  data,
  run,
  reader: options = {},
  askLimit = 90e3,
  hasClaude = async () => true,
}: {
  port: number;
  data: string;
  run: (s: SettingsFile) => Run;
  reader?: object;
  askLimit?: number;
  hasClaude?: () => Promise<boolean>;
}) {
  await fs.mkdir(data, { recursive: true });
  const lock = await lockData(data);
  try {
    return await start();
  } catch (e) {
    await lock.free();
    throw e;
  }

  async function start() {
    const settings = await openSettings(data),
      store = await openStore(data),
      ai = () => settings.now.ai === true;
    const mirror = settings.now.git ? await startMirror(store, data, { ai }) : null;
    const claude = run(settings),
      reader = startReader(store, claude, {
        defaults: () => settings.now.subjects,
        on: ai,
        done: () => mirror?.poke(),
        ...options,
      });
    const poke = () => {
      void reader.poke();
      mirror?.poke();
    };
    let asking = false; // one request at a time, so a slow one can't pile up
    await store.purge();
    const daily = setInterval(() => store.purge().catch(console.error), 864e5 / 4);
    const answer = async (req: http.IncomingMessage, res: http.ServerResponse) => {
      const send = (status: number, content: string | Uint8Array, type = 'text/plain; charset=utf-8') =>
        res
          .writeHead(status, {
            'content-type': type,
            'cache-control': 'no-cache',
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer',
            'content-security-policy': "frame-ancestors 'none'", // no other site can show it in a frame
          })
          .end(content);
      const reply = (o: unknown, status = 200) => send(status, JSON.stringify(o), JSON_TYPE);
      const host = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
      try {
        if (
          !/^(localhost|127\.0\.0\.1|[\w.-]+\.ts\.net)$/i.test(host) &&
          !settings.now.hosts.some((h) => [host, req.headers.host].includes(h.toLowerCase()))
        )
          throw new Bad(403, 'Not here');
        if (!URL.canParse('http://x' + req.url)) throw new Bad(400, 'Not an address');
        const url = new URL('http://x' + req.url),
          where = decodeURIComponent(url.pathname),
          at = where.split('/').slice(1),
          how = `${req.method} ${at[1] ?? ''}`;
        if (where.includes('\0')) throw new Bad(400, 'Not an address');
        if (at[0] === 'api') {
          const id = at[2] ?? '';
          if (at[1] === 'notes' && id && !ID.test(id)) throw new Bad(404, 'Not found');
          if (how === 'GET notes' && !id) {
            const from =
              url.searchParams.get('boot') === store.boot ? Number(url.searchParams.get('since')) || 0 : 0;
            return reply({ boot: store.boot, seq: store.seq, all: !from, notes: store.since(from) });
          }
          if (how === 'GET notes' && at.length === 3) {
            const k = store.index.get(id)?.purged ? null : await store.load(id);
            if (!k) throw new Bad(404, 'Not found');
            return reply(k);
          }
          if (how === 'GET notes' && at[3] === 'pdf') {
            const p = await store.pictures(id);
            if (!p) throw new Bad(404, 'No pages yet');
            return send(200, makePdf(p), 'application/pdf');
          }
          if (how === 'PUT notes' && at.length === 3) {
            const b = await json(req, 80 * MB);
            if (!isSave(b, id)) throw new Bad(400, 'Not a note');
            const r = await store.put(id, b);
            if (r.ok) poke();
            return reply(r, r.ok ? 200 : 409);
          }
          if (how === 'PUT notes' && at[3] === 'pages') {
            const { jpg, page, of } = await picture(req, at[4], url),
              ink = url.searchParams.get('ink') ?? '';
            if (!ID.test(ink)) throw new Bad(400, 'Not a page');
            if (!(await store.picture(id, page, of, ink, jpg)))
              throw new Bad(409, 'The note has changed since');
            poke();
            return reply({ ok: true });
          }
          if (how === 'GET commits') {
            const c = await store.commit(id);
            if (!c) throw new Bad(404, 'Not found');
            return reply(c);
          }
          if (how === 'PUT commits' && at[3] === 'pages') {
            const { jpg, page, of } = await picture(req, at[4], url);
            if (!ID.test(id)) throw new Bad(400, 'Not a commit');
            if (!(await store.commitPicture(id, page, of, jpg)))
              throw new Bad(409, 'No note has this commit');
            poke();
            return reply({ ok: true });
          }
          if (how === 'PUT commits') {
            const b = await json(req, 80 * MB);
            if (
              !ID.test(id) ||
              b?.id !== id ||
              !Array.isArray(b.pages) ||
              !b.pages.every((p: unknown) => Array.isArray(p)) ||
              typeof b.add !== 'object' ||
              !b.add
            )
              throw new Bad(400, 'Not a commit');
            await store.addCommit(b);
            if (!mirror) await store.tidyPictures();
            poke();
            return reply({ ok: true });
          }
          if (how === 'GET images') {
            const p = await store.image(id);
            if (!p) throw new Bad(404, 'Not found');
            return send(200, p.data, p.type);
          }
          if (how === 'PUT images') {
            const b = await body(req, /^image\/(jpeg|png)$/, 30 * MB),
              ext =
                b[0] === 0xff && b[1] === 0xd8
                  ? 'jpg'
                  : b.subarray(0, 4).toString('latin1') === '\x89PNG'
                    ? 'png'
                    : null;
            if (!ID.test(id) || !ext) throw new Bad(400, 'Not an image');
            await store.addImage(id, b, ext);
            return reply({ ok: true });
          }
          if (how === 'GET settings') return reply({ ai: settings.now.ai, subjects: settings.now.subjects });
          if (how === 'POST settings') {
            const b = await json(req, 1000);
            if (typeof b?.ai !== 'boolean') throw new Bad(400, 'Not a setting');
            if (b.ai && !(await hasClaude())) throw new Bad(424, 'Claude Code was not found');
            await settings.set({ ai: b.ai });
            if (b.ai) await reader.again(); // it may be signed in by now
            poke();
            return reply({ ai: b.ai, subjects: settings.now.subjects });
          }
          // Only when someone taps Send: what they circled and what they wrote, whether sorting is on or not. Nothing is kept here.
          if (how === 'POST ask' && !id) {
            const b = await json(req, 6 * MB);
            if (!isAsk(b)) throw new Bad(400, 'Not a request');
            if (asking) return reply({ why: 'busy' }, 429);
            asking = true;
            const gone = new AbortController();
            res.once('close', () => gone.abort()); // the person cancelled or left
            try {
              const r = await askClaude(claude, b, askLimit, gone.signal);
              return reply(r, r.answer ? 200 : 502);
            } finally {
              asking = false;
            }
          }
          if (how === 'POST notes' && at[3] === 'read') {
            await json(req, 1000);
            await reader.again(id);
            return reply({ ok: true });
          }
          if (how === 'POST extras') {
            const list = (await json(req, 10 * MB))?.list;
            if (
              !Array.isArray(list) ||
              !list.every(
                (x: Extra) => typeof x?.key === 'string' && x.key.length < 1000 && Number.isFinite(x.when),
              )
            )
              throw new Bad(400, 'Not a list');
            return reply({ list: await store.addExtras(list) });
          }
          if (how === 'POST pencil-check') {
            await fs.appendFile(
              path.join(data, 'pencil-check.jsonl'),
              JSON.stringify({ at: new Date().toISOString(), ...(await json(req, 20_000)) }) + '\n',
            );
            return reply({ ok: true });
          }
          throw new Bad(404, 'Not found');
        }
        if (req.method !== 'GET') throw new Bad(405, 'Not allowed');
        if (where === '/sw.js') return send(200, await worker(), TYPES['.js']);
        const file = path.resolve(web, '.' + (where === '/' ? '/index.html' : where));
        if (!file.startsWith(web + path.sep)) throw new Bad(404, 'Not found');
        send(200, await fs.readFile(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code,
          status =
            e instanceof Bad
              ? e.status
              : code === 'ENOENT' || code === 'EISDIR'
                ? 404
                : e instanceof URIError
                  ? 400
                  : code === 'ENOSPC'
                    ? 507
                    : 500;
        if (status >= 500) console.error(req.method, req.url?.split('?')[0], e);
        if (!res.headersSent) {
          if (!req.complete) res.setHeader('connection', 'close');
          send(status, e instanceof Bad ? e.message : status === 404 ? 'Not found' : 'That didn’t work');
        }
      }
    };
    const busy = new Set<Promise<unknown>>(), // answers under way, so stopping never leaves one half done
      server = http.createServer((req, res) => {
        const p = answer(req, res).finally(() => busy.delete(p));
        busy.add(p);
      });
    await new Promise<void>((ok, no) => {
      server.once('error', no);
      server.listen(port, '127.0.0.1', () => ok());
    }).catch(async (e) => {
      reader.stop();
      clearInterval(daily);
      await mirror?.stop();
      throw e;
    });
    await lock.at(`http://localhost:${(server.address() as { port: number }).port}`);
    return {
      store,
      reader,
      mirror,
      settings,
      port: (server.address() as { port: number }).port,
      stop: async () => {
        reader.stop();
        await mirror?.stop();
        clearInterval(daily);
        server.closeAllConnections();
        await new Promise((ok) => server.close(ok));
        await Promise.allSettled(busy);
        await lock.free();
      },
    };
  }
}
