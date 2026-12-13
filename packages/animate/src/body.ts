import sharp from 'sharp';

/** Tallest body the rig accepts, as height over width. Chosen from the two fox sheets: sheet 2 (611x322, 0.53) rigs, sheet 1 (332x294, 0.89) fails with "hips ... leave no row line". */
export const BODY_MAX_RATIO = 0.6;
/** Ratio a taller body is cut to, from the bottom. Chosen: sheet 2's body, 322 / 611 = 0.53. */
export const BODY_CUT_RATIO = 0.53;

/** Height to cut a body of the given size to, or undefined when it needs no cut. */
export function bodyCutHeight(width: number, height: number): number | undefined {
  return height / width > BODY_MAX_RATIO ? Math.round(width * BODY_CUT_RATIO) : undefined;
}

/** Cuts the bottom off a body PNG that is too tall for the rig. Returns the sizes, or undefined when the file is unchanged. */
export async function cutBodyFile(file: string): Promise<{ from: [number, number]; to: [number, number] } | undefined> {
  const { width, height } = await sharp(file).metadata();
  if (!width || !height) return undefined;
  const h = bodyCutHeight(width, height);
  if (h === undefined) return undefined;
  const buf = await sharp(file).extract({ left: 0, top: 0, width, height: h }).png().toBuffer();
  await sharp(buf).toFile(file);
  return { from: [width, height], to: [width, h] };
}
