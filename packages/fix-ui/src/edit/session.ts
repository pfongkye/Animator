// One editing session on one part: the pixels, the selection, the clipboard and the history.
// The UI calls these methods. Nothing here touches the DOM.
import { History } from './history.js';
import { bucketFill, cloneImg, stroke, type Brush, type Colour, type Img } from './pixels.js';
import { combine, lassoMask, rectMask, wandMask, type SelectMode } from './selection.js';
import { extractClip, fillMask, flipClip, moveClip, partMask, pasteClip, rotateClip, scaleClip, clearMask, type Clip } from './transform.js';

export interface Snapshot { data: Uint8ClampedArray; mask: Uint8Array | undefined }

export class EditSession {
  readonly img: Img;
  /** The part as it was when loaded. The reference overlay uses it when there is no `.orig.png`. */
  readonly initial: Img;
  mask: Uint8Array | undefined;
  clipboard: Clip | undefined;
  private history: History<Snapshot>;
  private lastKind = '';
  private float: { base: Uint8ClampedArray; clip: Clip; whole: boolean } | undefined;
  /** History state at load or at the last save. */
  private saved: Snapshot;

  constructor(img: Img) {
    this.img = img;
    this.initial = cloneImg(img);
    this.history = new History(this.snapshot());
    this.saved = this.history.current;
  }

  get undoSteps() { return this.history.undoSteps; }
  get redoSteps() { return this.history.redoSteps; }
  /** True when the pixels differ from the last load or save. */
  get dirty() { return this.history.current !== this.saved; }
  markSaved(): void { this.saved = this.history.current; }

  snapshot(): Snapshot { return { data: new Uint8ClampedArray(this.img.data), mask: this.mask && new Uint8Array(this.mask) }; }
  restore(s: Snapshot): void { this.float = undefined; this.img.data.set(s.data); this.mask = s.mask && new Uint8Array(s.mask); }

  /** Records the current pixels and selection as one history step. A change of the selection alone is not a step. No step when nothing changed. */
  commit(kind = '', coalesce = false): boolean {
    const cur = this.history.current;
    const same = cur.data.every((v, i) => v === this.img.data[i]);
    if (same) { this.lastKind = ''; return false; }
    if (coalesce && kind && kind === this.lastKind && this.history.undoSteps > 0) this.history.amend(this.snapshot());
    else this.history.push(this.snapshot());
    this.lastKind = kind;
    return true;
  }

  undo(): boolean { const s = this.history.undo(); if (s) this.restore(s); this.lastKind = ''; return !!s; }
  redo(): boolean { const s = this.history.redo(); if (s) this.restore(s); this.lastKind = ''; return !!s; }

  // ----- selection (not history steps) -----
  select(shape: Uint8Array, mode: SelectMode = 'replace'): void {
    this.float = undefined;
    const m = combine(this.mask, shape, mode);
    this.mask = m.some((v) => v) ? m : undefined;
    this.lastKind = '';
  }
  selectRect(x0: number, y0: number, x1: number, y1: number, mode: SelectMode = 'replace') { this.select(rectMask(this.img.width, this.img.height, x0, y0, x1, y1), mode); }
  selectLasso(poly: [number, number][], mode: SelectMode = 'replace') { this.select(lassoMask(this.img.width, this.img.height, poly), mode); }
  selectWand(x: number, y: number, tolerance: number, mode: SelectMode = 'replace') { this.select(wandMask(this.img, x, y, tolerance), mode); }
  clearSelection(): void { this.float = undefined; this.mask = undefined; this.lastKind = ''; }

  // ----- pixel tools -----
  /** Applies one stroke on top of `base` (the pixels at the start of the stroke) without a history step. Call commit() when the stroke ends. */
  strokePreview(base: Snapshot, points: [number, number][], mode: 'paint' | 'erase', brush: Brush, colour: Colour, mirror: boolean): void {
    this.float = undefined;
    this.img.data.set(base.data);
    stroke(this.img, points, mode, brush, colour, { limit: this.mask, mirror });
  }
  stroke(points: [number, number][], mode: 'paint' | 'erase', brush: Brush, colour: Colour, mirror = false): boolean {
    this.float = undefined;
    stroke(this.img, points, mode, brush, colour, { limit: this.mask, mirror });
    return this.commit('stroke');
  }
  bucket(x: number, y: number, tolerance: number, colour: Colour, mirror = false): boolean {
    this.float = undefined;
    bucketFill(this.img, x, y, tolerance, colour, { limit: this.mask, mirror });
    return this.commit('bucket');
  }

  // ----- selection actions. With no selection they act on the whole part (the box of every pixel with alpha above 0). -----
  private target(): { mask: Uint8Array; whole: boolean } | undefined {
    if (this.mask) return { mask: this.mask, whole: false };
    const m = partMask(this.img);
    return m && { mask: m, whole: true };
  }
  /**
   * Transforms the selected pixels (or the whole part). The pixels are lifted once: `float.base` is the image without them and
   * `float.clip` is the lifted clip. Each further transform changes the clip and writes it onto `base` again. So pixels under
   * the new place are not lost for good: rotating four times by 90 degrees, or moving and moving back, returns the exact image.
   * The lift ends when the selection changes, when another tool acts, or on undo and redo.
   */
  private applyFloat(fn: (c: Clip) => Clip): boolean {
    if (!this.float) {
      const t = this.target();
      const clip = t && extractClip(this.img, t.mask);
      if (!t || !clip) return false;
      const base = new Uint8ClampedArray(this.img.data);
      for (let i = 0; i < t.mask.length; i++) if (t.mask[i]) base.fill(0, i * 4, i * 4 + 4);
      this.float = { base, clip, whole: t.whole };
    }
    this.float.clip = fn(this.float.clip);
    this.img.data.set(this.float.base);
    const next = pasteClip(this.img, this.float.clip);
    if (!this.float.whole) this.mask = next;
    return true;
  }
  private change(kind: string, fn: (c: Clip) => Clip, coalesce = false): boolean {
    return this.applyFloat(fn) && this.commit(kind, coalesce);
  }
  moveBy(dx: number, dy: number, coalesce = false) { return this.change('move', (c) => moveClip(c, dx, dy), coalesce); }
  flip(axis: 'h' | 'v') { return this.change('flip', (c) => flipClip(c, axis)); }
  rotate(deg: number) { return this.change('rotate', (c) => rotateClip(c, deg)); }
  scale(pct: number) { return this.change('scale', (c) => scaleClip(c, pct)); }

  /** Drag preview: goes back to `base`, moves the selection by (dx, dy) and leaves the commit to the caller. */
  movePreview(base: Snapshot, dx: number, dy: number): void {
    this.restore(base);
    this.applyFloat((c) => moveClip(c, dx, dy));
  }

  copy(): boolean {
    const t = this.target();
    const clip = t && extractClip(this.img, t.mask);
    if (clip) this.clipboard = clip;
    return !!clip;
  }
  /** Writes the clipboard into the part at its original position plus (dx, dy), and selects it. */
  paste(dx = 0, dy = 0): boolean {
    if (!this.clipboard) return false;
    this.float = undefined;
    this.mask = pasteClip(this.img, this.clipboard, dx, dy);
    return this.commit('paste');
  }
  /** Makes the selected pixels transparent. */
  delete(): boolean {
    if (!this.mask) return false;
    this.float = undefined;
    clearMask(this.img, this.mask);
    return this.commit('delete');
  }
  fill(colour: Colour): boolean {
    if (!this.mask) return false;
    this.float = undefined;
    fillMask(this.img, this.mask, colour);
    return this.commit('fill');
  }
}
