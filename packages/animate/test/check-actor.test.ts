import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(ROOT, '.github/scripts/check-actor.mjs');
const REAL_LIST = path.join(ROOT, '.github/animate-allowed-users.txt');

function gate(actors: string, list = REAL_LIST) {
  const r = spawnSync('node', [SCRIPT, list], { env: { PATH: process.env.PATH, ACTORS: actors }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}
const tmpList = (text: string) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'allow-')), 'list.txt');
  fs.writeFileSync(f, text);
  return f;
};

describe('check-actor gate', () => {
  it('allows the owner as actor and as triggering actor', () => {
    expect(gate('pfongkye pfongkye').code).toBe(0);
  });
  it('ignores case', () => {
    expect(gate('PFongkye pfongkye').code).toBe(0);
  });
  it('denies a user who is not listed', () => {
    const r = gate('mallory mallory');
    expect(r.code).toBe(1);
    expect(r.out).toContain('not allowed');
  });
  it('denies when only one of actor and triggering actor is listed (a re-run by someone else)', () => {
    expect(gate('pfongkye mallory').code).toBe(1);
    expect(gate('mallory pfongkye').code).toBe(1);
  });
  it('denies no actor, one actor, three actors and a missing list', () => {
    expect(gate('').code).toBe(1);
    expect(gate('pfongkye').code).toBe(1);
    expect(gate('pfongkye pfongkye pfongkye').code).toBe(1);
    expect(gate('pfongkye pfongkye', '/nonexistent/list.txt').code).toBe(1);
  });
  it('does not treat a comment or a partial name as a match', () => {
    const list = tmpList('# bob\nalice # note\nbo\n');
    expect(gate('alice alice', list).code).toBe(0);
    expect(gate('bob bob', list).code).toBe(1);
    expect(gate('bo bo', list).code).toBe(0);
    expect(gate('alice# alice#', list).code).toBe(1);
  });
  it('lists only the owner in the committed allowlist', () => {
    const names = fs.readFileSync(REAL_LIST, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
    expect(names).toEqual(['pfongkye']);
  });
  it('the workflow runs the gate in a job that the video job needs, and uses no secrets or write permissions', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/animate.yml'), 'utf8');
    expect(wf).toMatch(/animate:\n\s+needs: authorize/);
    expect(wf).toContain('check-actor.mjs');
    expect(wf).toMatch(/permissions:\n\s+contents: read\n/);
    expect(wf).not.toMatch(/secrets\./);
    expect(wf).not.toMatch(/pull_request/);
    expect(wf).not.toMatch(/\b(printenv|env\s*$|export -p)/m);
    expect(wf).toContain('runs-on: ubuntu-latest');
    expect(wf).not.toMatch(/ubuntu-\d/);
  });
});
