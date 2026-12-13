// Builds the front end once for all test files (the server serves dist/) and unpacks Chromium once.
// Two test files that unpack it at the same time can fail with ETXTBSY.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import chromium from '@sparticuz/chromium';
import { build } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

export default async function setup(): Promise<void> {
  await build({ root: path.join(here, '..', 'src'), configFile: path.join(here, '..', 'vite.config.ts'), logLevel: 'silent' });
  await chromium.executablePath();
}
