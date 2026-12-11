import type { Label } from '../labels.js';

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedPart {
  id: string;
  bbox: BBox;
  label: Label;
  confidence: number;
}

/** Raw 8-bit pixels, 3 (RGB) or 4 (RGBA) channels, row-major. */
export interface RawImage {
  data: Uint8Array;
  width: number;
  height: number;
  channels: 3 | 4;
}

export type ImageInput = string | Uint8Array | RawImage;

export interface DetectOptions {
  /** Sheet scale. Pixel sizes and classifier sizes are defined for a 1024x1024 sheet and multiplied by this. Default sqrt(width * height) / 1024. */
  scale?: number;
  /** Components under this many pixels are dropped. Default 40 at scale 1. */
  minArea?: number;
  /** Components whose bboxes are at most this many pixels apart can merge. Default 20 at scale 1. */
  mergeGap?: number;
  /** A component merges only if its area is at most this share of the other one. Default 0.25. */
  mergeMaxAreaRatio?: number;
  /** Background color. Default: median of the border pixels. */
  background?: [number, number, number];
  /** Clear the hook flicks at the corners of mouth_keyed (hand-cut fix 1 of the sheet-1 script). Default false. */
  trimMouthFlicks?: boolean;
  /** Erode, regrow and pad the top of mouth_interior (hand-cut fixes 2 to 4 of the sheet-1 script). Default false. */
  cleanMouthInterior?: boolean;
}

/** Pixels of one part, with transparent background. Coordinates are sheet coordinates. */
export interface PartCrop {
  id: string;
  rgba: Uint8Array;
  width: number;
  height: number;
}

export interface DetectResult {
  parts: DetectedPart[];
  crops: PartCrop[];
}
