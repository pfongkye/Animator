// Iki compose. Same call as packages/animate/src/pipeline.ts iki(): `node lib/iki-tool.mjs <tool> '<json>'` with cwd lab/.
// Copied (about 15 lines) instead of imported: animate's helper is a closure inside its pipeline and throws its own Stop type.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Longest Iki compose run in ms. The spec wants the preview within 30 s of a save. Chosen: 30 s. */
export const COMPOSE_TIMEOUT_MS = 30_000;

/** Iki is installed when the lab has the @ikijs/mcp package and the tool script. */
export function ikiInstalled(root: string): boolean {
  return fs.existsSync(path.join(root, 'node_modules/@ikijs/mcp/package.json')) && fs.existsSync(path.join(root, 'lib/iki-tool.mjs'));
}

/** First "INVALID: ..." line of an Iki tool output (same rule as packages/animate/src/helpers.ts invalidLine). */
const invalidLine = (text: string) => /^INVALID:.*$/m.exec(text)?.[0];

/** Runs one Iki tool in `root` (the lab folder). Resolves with stdout. Rejects with a one-line message. Paths in `args` must lie inside `root`: Iki refuses others. */
export function iki(root: string, tool: string, args: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('node', ['lib/iki-tool.mjs', tool, JSON.stringify(args)], { cwd: root, timeout: COMPOSE_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const bad = invalidLine(stdout);
      if (bad) return reject(new Error(bad));
      if (err) return reject(new Error((err as NodeJS.ErrnoException & { killed?: boolean }).killed ? `${tool} timed out after ${COMPOSE_TIMEOUT_MS / 1000} s` : `${tool} failed: ${(stderr || stdout || err.message).trim().slice(0, 300)}`));
      resolve(stdout);
    });
  });
}
