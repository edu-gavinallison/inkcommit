// One server per data folder. Each server keeps what is stored in mind, so two of them would write over each other's changes.
import fs from 'node:fs/promises';
import path from 'node:path';

const BEAT = 15e3,
  held = new Set<string>(); // by this process, so an old file with the same process number isn't mistaken for a running server

/** Something the person starting Inkcommit can fix. It is shown without a stack trace. */
export class StartError extends Error {}

const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

export async function lockData(dir: string) {
  const key = await fs.realpath(dir),
    file = path.join(key, 'server.lock');
  try {
    const { pid, url } = JSON.parse(await fs.readFile(file, 'utf8')),
      fresh = Date.now() - (await fs.stat(file)).mtimeMs < 4 * BEAT; // a number can be reused after a restart, a beat can't
    if (fresh && (pid === process.pid ? held.has(key) : running(pid)))
      throw new StartError(
        `Inkcommit is already running with the notes in ${dir}.${url ? ` Open ${url}` : ''}\nFor a second copy, give it its own folder: INKCOMMIT_DATA=/another/folder PORT=4341 npm start`,
      );
  } catch (e) {
    if (e instanceof StartError) throw e; // anything else: no lock, or one left by a crash
  }
  const write = (url = '') => fs.writeFile(file, JSON.stringify({ pid: process.pid, url }));
  await write();
  held.add(key);
  const beat = setInterval(() => fs.utimes(file, new Date(), new Date()).catch(() => {}), BEAT).unref();
  return {
    /** Says where it runs, for the message above. */
    at: write,
    free: async () => {
      clearInterval(beat);
      held.delete(key);
      await fs.rm(file, { force: true });
    },
  };
}
