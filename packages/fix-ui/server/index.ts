import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createApp, PORT } from './app.js';

export { PORT, createApp };

const USAGE = 'usage: fix-ui [--offline] <parts-dir>\n       fix-ui [--offline] --sheet <image> <out-dir>\n--offline: AI-guided mode uses recorded drawings and makes no network call';

export async function main(argv: string[]): Promise<number> {
  const offline = argv.includes('--offline');
  const args = argv.filter((a) => a !== '--offline');
  const rest = args.filter((a) => a !== '--sheet');
  const sheet = args[0] === '--sheet';
  if (rest.length !== (sheet ? 2 : 1) || (args.includes('--sheet') && !sheet) || rest.some((a) => a.startsWith('--'))) {
    console.error(USAGE);
    return 2;
  }
  if (sheet ? !fs.existsSync(rest[0]) : !fs.existsSync(rest[0]) || !fs.statSync(rest[0]).isDirectory()) {
    console.error(`fix-ui: ${sheet ? 'no such file' : 'no such folder'}: ${rest[0]}`);
    return 1;
  }
  if (sheet) {
    try { await sharp(fs.readFileSync(rest[0])).metadata(); } catch (e) {
      console.error(`fix-ui: ${rest[0]} is not an image: ${(e as Error).message}`);
      return 1;
    }
  }
  const app = sheet ? createApp({ sheetPath: rest[0], dir: path.resolve(rest[1]), offline }) : createApp({ dir: path.resolve(rest[0]), offline });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(PORT, '127.0.0.1', resolve);
  }).catch((e) => { console.error(`fix-ui: ${(e as Error).message}`); process.exit(1); });
  // Closing the server removes lab/.fix-ui/run-* (the pipeline work folder).
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { app.closeAllConnections(); app.close(() => process.exit(0)); });
  console.log(`fix-ui listening on http://localhost:${PORT}/`);
  return await new Promise<number>(() => {}); // runs until killed
}
