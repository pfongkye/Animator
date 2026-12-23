import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Redraws one part. `referencePath` is the image that shows the style to match. Returns a PNG. */
export interface Redraw {
  redraw(partId: string, prompt: string, referencePath: string): Promise<Buffer>;
}

/** Folder of the recorded drawings that StubRedraw returns. */
export const RECORDED_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test', 'recorded');

export interface RedrawCall { partId: string; prompt: string; referencePath: string }

/**
 * Offline redraw. Returns the recorded PNG `<recorded dir>/<part label>.png` ('body' for the part id 'body' or 'body_2').
 * Makes no network call. Keeps every call it received in `calls`, so a test can check the prompt that arrived.
 */
export class StubRedraw implements Redraw {
  readonly calls: RedrawCall[] = [];
  constructor(private readonly dir: string = RECORDED_DIR) {}

  async redraw(partId: string, prompt: string, referencePath: string): Promise<Buffer> {
    this.calls.push({ partId, prompt, referencePath });
    const file = path.join(this.dir, `${partId.replace(/_\d+$/, '')}.png`);
    if (!/^[A-Za-z0-9_-]+$/.test(partId) || !fs.existsSync(file)) throw new Error(`offline mode has no recorded drawing for ${partId}`);
    return fs.readFileSync(file);
  }
}
