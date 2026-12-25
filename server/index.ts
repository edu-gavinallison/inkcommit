import path from 'node:path';
import { startApp } from './app.ts';
import { StartError } from './lock.ts';
import { claude, installed } from './reader.ts';
import type { SettingsFile } from './settings.ts';

const data = process.env.INKCOMMIT_DATA ?? path.resolve(import.meta.dirname, '..', 'data'),
  bin = process.env.CLAUDE_BIN ?? 'claude',
  wanted = Number(process.env.PORT || 4340);
try {
  if (!Number.isInteger(wanted) || wanted < 0 || wanted > 65535)
    throw new StartError(`PORT must be a number up to 65535, not ${process.env.PORT}.`);
  const { port, stop } = await startApp({
    port: wanted,
    data,
    run: (s: SettingsFile) => claude(bin, () => s.now.model),
    hasClaude: () => installed(bin),
  });
  console.log(`Inkcommit on http://localhost:${port}`);
  for (const s of ['SIGINT', 'SIGTERM'] as const)
    process.once(s, () => void stop().finally(() => process.exit()));
} catch (e) {
  if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE')
    console.error(
      `Port ${wanted} is in use by another program. Pick another one, for example: PORT=4341 npm start`,
    );
  else if (e instanceof StartError) console.error(e.message);
  else throw e;
  process.exit(1);
}
