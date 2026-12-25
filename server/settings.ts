// data/settings.json. Sorting is off until someone turns it on, because it sends pictures of pages to Claude.
import fs from 'node:fs/promises';
import path from 'node:path';
import { StartError } from './lock.ts';
import { writeSafely } from './store.ts';

export type Settings = {
  ai: boolean | null;
  model: string;
  git: boolean;
  subjects: string[];
  hosts: string[];
};
const FIRST: Settings = {
  ai: null,
  model: 'sonnet',
  git: true,
  subjects: ['Learning', 'Ideas', 'Planning'],
  hosts: [],
};
const texts = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const RULES: Record<keyof Settings, [(v: unknown) => boolean, string]> = {
  ai: [(v) => v === null || typeof v === 'boolean', 'true, false or null'],
  model: [(v) => typeof v === 'string' && !!v, 'a name in quotes, such as "sonnet"'],
  git: [(v) => typeof v === 'boolean', 'true or false'],
  subjects: [texts, 'a list, such as ["Learning", "Ideas"]'],
  hosts: [texts, 'a list, such as ["notes.lan"]'],
};
export async function openSettings(dir: string) {
  const file = path.join(dir, 'settings.json');
  let now = { ...FIRST };
  try {
    now = { ...FIRST, ...JSON.parse(await fs.readFile(file, 'utf8')) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new StartError(`${file} isn't valid JSON. Fix it or delete it, then start again.`);
    await writeSafely(file, JSON.stringify(now, null, 2) + '\n');
  }
  for (const [k, [ok, what]] of Object.entries(RULES))
    if (!ok(now[k as keyof Settings]))
      throw new StartError(`"${k}" in ${file} must be ${what}. Fix it, then start again.`);
  return {
    get now() {
      return now;
    },
    set: async (o: Partial<Settings>) => {
      const next = { ...now, ...o };
      await writeSafely(file, JSON.stringify(next, null, 2) + '\n');
      now = next;
    },
  };
}
export type SettingsFile = Awaited<ReturnType<typeof openSettings>>;
