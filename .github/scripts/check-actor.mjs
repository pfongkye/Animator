// Gate for .github/workflows/animate.yml. Exit 0 only when every name in ACTORS is in the allowlist.
// Usage: ACTORS="<github.actor> <github.triggering_actor>" node check-actor.mjs <allowlist-file>
// Reads nothing else from the environment and prints no environment values.
import fs from 'node:fs';

/** Logins in the file text: one per line, '#' starts a comment, case is ignored (GitHub logins are case-insensitive). */
export function parseAllowlist(text) {
  return new Set(
    text.split('\n').map((l) => l.replace(/#.*/, '').trim().toLowerCase()).filter((l) => /^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(l)),
  );
}

/** True when `actors` is non-empty and every actor is in the allowlist. An empty or missing name is never allowed. */
export function isAllowed(actors, allowed) {
  return actors.length > 0 && actors.every((a) => typeof a === 'string' && a.trim() !== '' && allowed.has(a.trim().toLowerCase()));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  const actors = (process.env.ACTORS ?? '').split(/\s+/).filter(Boolean);
  let allowed;
  try { allowed = parseAllowlist(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`cannot read allowlist ${file}`); process.exit(1); }
  if (actors.length !== 2 || !isAllowed(actors, allowed)) {
    console.error(`not allowed: ${actors.join(', ') || '(no actor)'} must all be listed in ${file}`);
    process.exit(1);
  }
  console.log(`allowed: ${[...new Set(actors)].join(', ')}`);
}
