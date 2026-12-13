// Gate for .github/workflows/animate.yml. Exit 0 only when every name in ACTORS is in the allowlist.
// Usage: ACTORS="<github.actor> <github.triggering_actor>" node check-actor.mjs <allowlist-file>
// Always runs its check when started (no "is main module" test, which can be false and then exit 0). Prints no environment values.
import fs from 'node:fs';
import { isAllowed, parseAllowlist } from './allowlist.mjs';

const file = process.argv[2];
const actors = (process.env.ACTORS ?? '').split(/\s+/).filter(Boolean);
let allowed;
try { allowed = parseAllowlist(fs.readFileSync(file, 'utf8')); } catch { console.error(`cannot read allowlist ${file}`); process.exit(1); }
if (actors.length !== 2 || !isAllowed(actors, allowed)) {
  console.error(`not allowed: ${actors.join(', ') || '(no actor)'} must all be listed in ${file}`);
  process.exit(1);
}
console.log(`allowed: ${[...new Set(actors)].join(', ')}`);
