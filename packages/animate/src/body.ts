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
