import sharp from 'sharp';

/**
 * Source rows to keep so a body drawn `placedW` wide spans `space` canvas px (neck line to canvas bottom),
 * or undefined when it is not taller. A taller body would start above the neck line, and the rig also
 * rejects tall bodies: their arm gaps read as legs above the shoulders.
 */
export function bodyCutHeight(srcW: number, srcH: number, placedW: number, space: number): number | undefined {
  const keep = Math.round((space * srcW) / placedW);
  return srcH > keep ? keep : undefined;
}

/** A top row narrower than this share of the widest row is neck, not shoulders. Chosen: 0.6. */
export const NECK_STUB_WIDTH_SHARE = 0.6;
/**
 * Longest neck stub kept above the shoulders, in canvas px. Chosen: 140. The bodies of both fox sheets, the fix-UI
 * body and a live Gemini body measure 123 to 135; the recorded offline body 364, which left only its neck on screen.
 */
export const NECK_STUB_MAX = 140;

/**
 * Cuts the top off a body PNG whose neck stub is longer than `maxCanvas` canvas px at width `placedW`, so the
 * shoulders stay on screen after the bottom cut. Returns the sizes, or undefined when the file is unchanged.
 */
export async function trimNeckStubFile(file: string, placedW: number, maxCanvas = NECK_STUB_MAX): Promise<{ from: [number, number]; to: [number, number] } | undefined> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const widths = Array.from({ length: H }, (_, y) => {
    let a = -1, b = -1;
    for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; }
    return a < 0 ? 0 : b - a + 1;
  });
  const max = Math.max(...widths);
  const first = widths.findIndex((w) => w > 0);
  const shoulders = widths.findIndex((w) => w >= NECK_STUB_WIDTH_SHARE * max);
  if (first < 0 || shoulders < 0) return undefined;
  const keep = Math.round((maxCanvas * W) / placedW);
  const drop = shoulders - first - keep;
  if (drop <= 0) return undefined;
  const top = first + drop;
  const buf = await sharp(file).extract({ left: 0, top, width: W, height: H - top }).png().toBuffer();
  await sharp(buf).toFile(file);
  return { from: [W, H], to: [W, H - top] };
}

/** Cuts the bottom off a body PNG so it spans `space` canvas px at width `placedW`. Returns the sizes, or undefined when the file is unchanged. */
export async function cutBodyFile(file: string, placedW: number, space: number): Promise<{ from: [number, number]; to: [number, number] } | undefined> {
  const { width, height } = await sharp(file).metadata();
  if (!width || !height) return undefined;
  const h = bodyCutHeight(width, height, placedW, space);
  if (h === undefined) return undefined;
  const buf = await sharp(file).extract({ left: 0, top: 0, width, height: h }).png().toBuffer();
  await sharp(buf).toFile(file);
  return { from: [width, height], to: [width, h] };
}
