import path from 'node:path';
import { startApp } from './app.ts';
import { claude, installed } from './reader.ts';
import type { SettingsFile } from './settings.ts';

const data = process.env.INKCOMMIT_DATA ?? path.resolve(import.meta.dirname, '..', 'data'),
  bin = process.env.CLAUDE_BIN ?? 'claude',
  wanted = Number(process.env.PORT ?? 4340);
try {
  const { port } = await startApp({
    port: wanted,
    data,
    run: (s: SettingsFile) => claude(bin, () => s.now.model),
    hasClaude: () => installed(bin),
  });
  console.log(`Inkcommit on http://localhost:${port}`);
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
  console.error(`Port ${wanted} is in use. Pick another one, for example: PORT=4341 npm start`);
  process.exit(1);
}
