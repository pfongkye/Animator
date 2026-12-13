// Allowlist helpers for check-actor.mjs.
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

