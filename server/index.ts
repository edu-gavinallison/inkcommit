import path from 'node:path';
import { startApp } from './app.ts';
import { claude } from './reader.ts';
import type { SettingsFile } from './settings.ts';

const data = process.env.INKCOMMIT_DATA ?? path.resolve(import.meta.dirname, '..', 'data');
const { port } = await startApp({
  port: Number(process.env.PORT ?? 4340),
  data,
  run: (s: SettingsFile) => claude(process.env.CLAUDE_BIN ?? 'claude', () => s.now.model),
});
console.log(`Inkcommit on http://localhost:${port}`);
