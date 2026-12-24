// Every commit, once more as a commit in a real git repository (data/git): a picture of each page and the words on it, in a
// folder named after the project or subject. Made from what is stored, so it catches up after a restart. It is a copy for
// reading and backing up; nothing here is read back into the notes, and nothing is ever pushed anywhere.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeSafely, type Commit, type Store } from './store.ts';

type Have = Record<string, { commit: string; at: string }>;
export const slug = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '') || 'untitled';

export async function startMirror(
  store: Store,
  dir: string,
  { ai = () => false as boolean, log = console.error } = {},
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
        { env: at ? { ...env, GIT_AUTHOR_DATE: new Date(at).toISOString() } : env },
        (e, out, err) => (e ? no(new Error(err || e.message)) : ok(out)),
      ),
    );
  let have: Have = {},
    busy = false,
    again = false,
    stopped = false,
    idle: Promise<void> = Promise.resolve();
  await fs.mkdir(repo, { recursive: true });
  try {
    await git(['init', '-q', '-b', 'main']);
  } catch (e) {
    log(`No git copy: ${(e as Error).message}`);
    return { poke: () => {}, stop: async () => {}, repo };
  }
  try {
    have = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    /* first run */
  }
  const save = async (message: string, at?: number) => {
    await git(['add', '-A']);
    if ((await git(['status', '--porcelain'])).trim()) await git(['commit', '-q', '-m', message], at);
    await writeSafely(file, JSON.stringify(have));
  };

  async function round() {
    for (const [id, e] of store.index) {
      if (stopped) return;
      const h = have[id],
        n = e.info,
        title = n.title || e.read?.guess?.title || 'Untitled',
        newest = n.commits?.at(-1);
      if (e.purged || n.state === 'gone') {
        if (h) {
          await fs.rm(path.join(repo, h.at), { recursive: true, force: true });
          delete have[id];
          await save(`Delete "${n.title || 'a note'}"`);
        }
        continue;
      }
      if (!newest) continue;
      const where = n.state === 'filed' ? n.project || n.subject || 'Unsorted' : 'To sort',
        at = path.join(slug(where), `${slug(title)}-${id.slice(0, 4)}`),
        to = path.join(repo, at);
      const move = async () => {
        if (h && h.at !== at) {
          await fs.mkdir(path.dirname(to), { recursive: true });
          await fs.rename(path.join(repo, h.at), to).catch(() => {});
        }
      };
      const read = e.read?.ink === newest.ink ? e.read : undefined;
      if (
        h?.commit !== newest.id &&
        e.pictured === newest.ink &&
        (!ai() || (read && read.status !== 'reading'))
      ) {
        const pages = await store.pictures(id);
        if (!pages || store.index.get(id)?.pictured !== newest.ink) continue;
        await move();
        await fs.rm(to, { recursive: true, force: true });
        await fs.mkdir(to, { recursive: true });
        for (const [i, p] of pages.entries()) await fs.writeFile(path.join(to, `page-${i + 1}.jpg`), p);
        await fs.writeFile(
          path.join(to, 'note.md'),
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
            read?.text,
          ]
            .filter(Boolean)
            .join('\n\n') + '\n',
        );
        const from = n.commits!.findIndex((c) => c.id === h?.commit) + 1,
          say = (c: Commit) => c.message || e.read?.said?.[c.id] || '',
          list = n.commits!.slice(from);
        const first = say(newest) || (from ? 'Update' : 'First version'),
          rest = list.slice(0, -1).map(say).filter(Boolean);
        have[id] = { commit: newest.id, at };
        await save(
          `${title}: ${first}${rest.length ? `\n\nAlso:\n${rest.map((r) => `- ${r}`).join('\n')}` : ''}`,
          newest.at,
        );
      } else if (h && h.at !== at) {
        await move();
        have[id] = { ...h, at };
        await save(`Move "${title}" to ${where}`);
      }
    }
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
        log(`Git copy: ${(e as Error).message}`);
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
      await idle;
    },
  };
}
