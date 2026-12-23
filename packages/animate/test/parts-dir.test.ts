import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UsageError } from '../src/args.js';
import { REQUIRED_LABELS, readApprovedPartsDir } from '../src/parts-dir.js';

const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

let dir: string;

/** A parts folder as the fix UI leaves it after approval: one PNG per part, parts.json, approved.json. */
function writeApprovedFolder(extra: Record<string, unknown> = {}): void {
  const parts: Record<string, string> = {};
  for (const id of REQUIRED_LABELS) {
    const file = path.join(dir, `${id}.png`);
    fs.writeFileSync(file, `png bytes of ${id}`);
    parts[`${id}.png`] = sha256(file);
  }
  fs.writeFileSync(path.join(dir, `body.orig.png`), 'original body');
  fs.writeFileSync(path.join(dir, 'parts.json'), '[]');
  const approved = { approvedAt: '2026-12-22T13:55:59.649Z', parts, layout: null, waived: [], ...extra };
  fs.writeFileSync(path.join(dir, 'approved.json'), JSON.stringify(approved));
}

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'animate-parts-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('readApprovedPartsDir', () => {
  it('returns the approved part files, the waivers and the approval date', () => {
    writeApprovedFolder({ waived: [{ part: 'body', rule: 'edge-touch', reason: 'keep it' }] });
    const r = readApprovedPartsDir(dir);
    expect(r.files.sort()).toEqual(REQUIRED_LABELS.map((l) => `${l}.png`).sort());
    expect(r.waivers).toEqual([{ part: 'body', rule: 'edge-touch', reason: 'keep it' }]);
    expect(r.approvedAt).toBe('2026-12-22T13:55:59.649Z');
    expect(r.layoutEdited).toBe(false);
  });

  it('reads approved.json from --approved when given', () => {
    writeApprovedFolder();
    const other = path.join(dir, 'elsewhere.json');
    fs.renameSync(path.join(dir, 'approved.json'), other);
    expect(readApprovedPartsDir(dir, other).files).toHaveLength(REQUIRED_LABELS.length);
  });

  it('reports an edited layout', () => {
    writeApprovedFolder({ layout: 'abc' });
    expect(readApprovedPartsDir(dir).layoutEdited).toBe(true);
  });

  it('refuses a folder that does not exist', () => {
    expect(() => readApprovedPartsDir(path.join(dir, 'nope'))).toThrow(UsageError);
  });

  it('refuses a folder with no approved.json', () => {
    writeApprovedFolder();
    fs.rmSync(path.join(dir, 'approved.json'));
    expect(() => readApprovedPartsDir(dir)).toThrow(/approve the character in the fix UI/);
  });

  it('refuses a part changed after approval', () => {
    writeApprovedFolder();
    fs.writeFileSync(path.join(dir, 'mouth_keyed.png'), 'edited later');
    expect(() => readApprovedPartsDir(dir)).toThrow(/mouth_keyed.png changed after approval/);
  });

  it('refuses a part PNG that approval does not list', () => {
    writeApprovedFolder();
    fs.writeFileSync(path.join(dir, 'hair_front.png'), 'new part');
    expect(() => readApprovedPartsDir(dir)).toThrow(/hair_front.png is not in approved.json/);
  });

  it('refuses a folder that lacks a required part', () => {
    writeApprovedFolder();
    const approved = JSON.parse(fs.readFileSync(path.join(dir, 'approved.json'), 'utf8'));
    delete approved.parts['nose.png'];
    fs.rmSync(path.join(dir, 'nose.png'));
    fs.writeFileSync(path.join(dir, 'approved.json'), JSON.stringify(approved));
    expect(() => readApprovedPartsDir(dir)).toThrow(/has no nose/);
  });
});
