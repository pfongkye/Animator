// render_poses needs a Chromium. Extracts @sparticuz/chromium, wraps it with --no-sandbox (root sandbox), runs the tool.
import chromium from '@sparticuz/chromium';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const exe = await chromium.executablePath();
fs.writeFileSync('/tmp/chromium-ns', `#!/bin/sh\nexec ${exe} --no-sandbox --disable-gpu "$@"\n`, { mode: 0o755 });
const r = spawnSync('node', ['lib/iki-tool.mjs', 'render_poses', process.argv[2]], { env: { ...process.env, CHROME_PATH: '/tmp/chromium-ns' }, stdio: 'inherit' });
process.exit(r.status ?? 1);
