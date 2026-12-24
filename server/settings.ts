// data/settings.json. Sorting is off until someone turns it on, because it sends pictures of pages to Claude.
import fs from 'node:fs/promises';
import path from 'node:path';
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
export async function openSettings(dir: string) {
  const file = path.join(dir, 'settings.json');
  let now = { ...FIRST };
  try {
    now = { ...FIRST, ...JSON.parse(await fs.readFile(file, 'utf8')) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error(`${file} isn't valid JSON. Fix it or delete it, then start again.`);
    await writeSafely(file, JSON.stringify(now, null, 2) + '\n');
  }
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
