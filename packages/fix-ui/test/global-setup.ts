// Builds the front end once for all test files. The server serves dist/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

export default async function setup(): Promise<void> {
  await build({ root: path.join(here, '..', 'src'), configFile: path.join(here, '..', 'vite.config.ts'), logLevel: 'silent' });
}
