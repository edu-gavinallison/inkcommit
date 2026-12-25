// Every commit of a note, once more as a commit in a real git repository (data/git): a picture of each page and the words on it, in a
// folder named after the project or subject. Made from what is stored, so it catches up after a restart. It is a copy for
// reading and backing up; nothing here is read back into the notes, and nothing is ever pushed anywhere.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeSafely, type Commit, type Doc, type Store } from './store.ts';

/** Per note: the last commit written, its folder, and the top of its note.md. */
type Have = Record<string, { commit: string; at: string; head?: string }>;
export const slug = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '') || 'untitled';

/** The time zone as git writes it, such as -0500. */
const zone = (at: number) => {
  const m = -new Date(at).getTimezoneOffset(),
    two = (n: number) => String(n).padStart(2, '0');
  return `${m < 0 ? '-' : '+'}${two(Math.floor(Math.abs(m) / 60))}${two(Math.abs(m) % 60)}`;
};
const headOf = (title: string, n: Partial<Doc>) =>
  [
    `# ${title}`,
    n.about,
    [
      n.project && `Project: ${n.project}`,
      n.subject && `Subject: ${n.subject}`,
      n.tags?.length && `Tags: ${n.tags.join(', ')}`,
    ]
      .filter(Boolean)
      .join('  \n'),
  ]
    .filter(Boolean)
    .join('\n\n');

export async function startMirror(
  store: Store,
  dir: string,
  { ai = () => false as boolean, log = console.error, wait = 60e3 } = {},
) {
  const repo = path.join(dir, 'git'),
    file = path.join(dir, 'mirror.json');
  const { GIT_DIR: _d, GIT_WORK_TREE: _w, GIT_INDEX_FILE: _i, ...env } = process.env;
  const git = (args: string[], at?: number) =>
    new Promise<string>((ok, no) =>
      execFile(
        'git',
        [
          '-C',
          repo,
          '-c',
          'user.name=Inkcommit',
          '-c',
          'user.email=notes@inkcommit.invalid',
          '-c',
          'commit.gpgsign=false',
          '-c',
          'core.hooksPath=/dev/null',
          ...args,
        ],
        { env: at ? { ...env, GIT_AUTHOR_DATE: `@${Math.floor(at / 1000)} ${zone(at)}` } : env },
        (e, out, err) => (e ? no(Object.assign(new Error(err || e.message), { code: e.code })) : ok(out)),
      ),
    );
  let have: Have = {},
    busy = false,
    again = false,
    stopped = false,
    retry: NodeJS.Timeout | undefined,
    idle: Promise<void> = Promise.resolve();
  await fs.mkdir(repo, { recursive: true });
  try {
    await git(['init', '-q', '-b', 'main']);
  } catch (e) {
    log(
      `No git copy in data/git: ${(e as NodeJS.ErrnoException).code === 'ENOENT' ? 'git is not installed' : (e as Error).message}`,
    );
    return null;
  }
  try {
    have = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    /* first run */
  }
  /** `now` is written down only once git has the commit, so one that fails is tried again. */
  const save = async (id: string, now: Have[string] | undefined, message: string, at?: number) => {
    await git(['add', '-A']);
    // A version always gets its commit, even one whose pictures came out the same.
    if (at || (await git(['status', '--porcelain'])).trim())
      await git(['commit', '-q', '--allow-empty', '-m', message], at);
    if (now) have[id] = now;
    else delete have[id];
    await writeSafely(file, JSON.stringify(have));
  };

  async function round() {
    for (const [id, e] of store.index) {
      if (stopped) return;
      const n = e.info,
        commits = n.commits ?? [],
        title = n.title || 'Untitled'; // Claude's title is only a suggestion until it is accepted
      if (e.purged || n.state === 'gone') {
        if (have[id]) {
          await fs.rm(path.join(repo, have[id].at), { recursive: true, force: true });
          await save(id, undefined, `Delete "${n.title || 'a note'}"`);
        }
        continue;
      }
      if (!commits.length) continue;
      const where = n.state === 'filed' ? n.project || n.subject || 'Unsorted' : 'To sort',
        at = path.join(slug(where), `${slug(title)}-${id.slice(0, 4)}`),
        to = path.join(repo, at),
        note = path.join(to, 'note.md'),
        head = headOf(title, n);
      const move = async () => {
        const from = have[id]?.at;
        if (!from || from === at) return;
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.rename(path.join(repo, from), to).catch(() => {});
      };
      const messageOf = (c: Commit) => c.message || e.read?.said?.[c.id] || '';

      // Oldest first. A commit without pictures (from another device's copy, say) is named in the next one that has them.
      let skipped: string[] = [];
      for (let i = commits.findIndex((c) => c.id === have[id]?.commit) + 1; i < commits.length; i++) {
        const c = commits[i],
          read = e.read?.ink === c.ink && e.read.status !== 'reading' ? e.read : undefined;
        if (!store.hasPicturesOf(id, c)) {
          skipped.push(messageOf(c) || 'Update');
          continue;
        }
        // Claude's words and message come first
        const beingRead = e.read?.ink === c.ink && e.read.status === 'reading';
        if (ai() && !read && (beingRead || i === commits.length - 1)) break;
        const pages = await store.picturesOf(id, c);
        if (!pages) break;
        await move();
        await fs.rm(to, { recursive: true, force: true });
        await fs.mkdir(to, { recursive: true });
        for (const [k, p] of pages.entries()) await fs.writeFile(path.join(to, `page-${k + 1}.jpg`), p);
        await fs.writeFile(note, [head, read?.text].filter(Boolean).join('\n\n') + '\n');
        const also = skipped.length ? `\n\nAlso:\n${skipped.map((x) => `- ${x}`).join('\n')}` : '';
        const message = `${title}: ${messageOf(c) || (i ? 'Update' : 'First version')}${also}`;
        await save(id, { commit: c.id, at, head }, message, c.at);
        skipped = [];
      }

      const h = have[id];
      if (!h || (h.at === at && (h.head === undefined || h.head === head))) continue;
      const moved = path.dirname(h.at) !== path.dirname(at),
        renamed = h.at !== at;
      await move();
      const old = await fs.readFile(note, 'utf8').catch(() => ''),
        asRead = !e.read || e.read.ink === commits.find((c) => c.id === h.commit)?.ink;
      // A note.md from an older version of the app has no known top, so it is written again if its words are known.
      const words =
        h.head === undefined
          ? asRead
            ? (e.read?.text ?? '')
            : null
          : old.startsWith(h.head)
            ? old.slice(h.head.length).trim()
            : null;
      if (words !== null) await fs.writeFile(note, [head, words].filter(Boolean).join('\n\n') + '\n');
      await save(
        id,
        { ...h, at, head },
        moved
          ? `Move "${title}" to ${where}`
          : renamed
            ? `Rename to "${title}"`
            : `Update the details of "${title}"`,
      );
    }
    await store.tidyPictures((id) => have[id]?.commit);
  }
  function poke() {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    idle = (async () => {
      try {
        do {
          again = false;
          await round();
        } while (again && !stopped);
      } catch (e) {
        log(`Git copy, trying again in a minute: ${(e as Error).message}`);
        clearTimeout(retry);
        retry = setTimeout(poke, wait).unref();
      } finally {
        busy = false;
      }
    })();
  }
  poke();
  return {
    poke,
    repo,
    stop: async () => {
      stopped = true;
      clearTimeout(retry);
      await idle;
    },
  };
}
