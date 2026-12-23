import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { bodyCutHeight, cutBodyFile } from '../src/body.js';
import { clipSeconds, invalidLine, parseDuration, rigLayers } from '../src/helpers.js';
import { prerequisites } from '../src/pipeline.js';

describe('clipSeconds', () => {
  it('adds 0.5 s before and after the voice and rounds up to 0.1 s', () => {
    expect(clipSeconds(5.76)).toBe(6.8);
    expect(clipSeconds(3.14)).toBe(4.2);
    expect(clipSeconds(5.1)).toBe(6.1);
  });
});

describe('rigLayers', () => {
  const files = ['preview.png', 'face.png', 'body.png', 'hair_front.png', 'notes.txt'];
  it('lists sorted PNG layers without preview.png', () => {
    expect(rigLayers(files, { emptyHairFront: false })).toEqual(['body.png', 'face.png', 'hair_front.png']);
  });
  it('drops an empty hair_front', () => {
    expect(rigLayers(files, { emptyHairFront: true })).toEqual(['body.png', 'face.png']);
  });
});

describe('ffmpeg and Iki text', () => {
  it('parses a duration', () => {
    expect(parseDuration('  Duration: 00:01:06.60, start: 0')).toBeCloseTo(66.6);
    expect(parseDuration('no duration')).toBeUndefined();
  });
  it('finds the first INVALID line', () => {
    expect(invalidLine('ok\nINVALID: mouth open\nINVALID: other')).toBe('INVALID: mouth open');
    expect(invalidLine('fine')).toBeUndefined();
  });
});

describe('body cut', () => {
  it('keeps the rows that span the neck line to the canvas bottom at the placed width', () => {
    // 380 px wide drawn at 909: the 270 px from neck top to canvas bottom are 270 * 380 / 909 = 112.9 source rows.
    expect(bodyCutHeight(380, 502, 909, 270)).toBe(113);
    expect(bodyCutHeight(380, 100, 909, 270)).toBeUndefined();
  });
  it('cuts the bottom of the file and leaves a short enough file unchanged', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'body-'));
    const tall = path.join(dir, 'tall.png');
    await sharp({ create: { width: 100, height: 100, channels: 4, background: '#f00' } }).png().toFile(tall);
    expect(await cutBodyFile(tall, 200, 80)).toEqual({ from: [100, 100], to: [100, 40] });
    expect((await sharp(tall).metadata()).height).toBe(40);
    expect(await cutBodyFile(tall, 200, 80)).toBeUndefined();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('prerequisites', () => {
  it('names every missing lab file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-'));
    const missing = prerequisites(dir);
    expect(missing).toContain('models/kokoro-v1.0.onnx');
    expect(missing).toContain('tools/rhubarb-bin/*/rhubarb');
    expect(missing).toContain('bin/ffmpeg');
  });
});
