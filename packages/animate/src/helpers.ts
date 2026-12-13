/** Seconds of silence before the voice starts. Fixed by `lab/spikes/iki/page.ts` (the voice track starts 0.5 s into the clip). */
export const LEAD_SECONDS = 0.5;
/** Seconds of picture after the voice ends. Chosen. */
export const TAIL_SECONDS = 0.5;
/** Longest clip, in seconds. Chosen. */
export const MAX_CLIP_SECONDS = 60;

/** Clip length: lead + voice + tail, rounded up to 0.1 s. */
export function clipSeconds(audioSeconds: number): number {
  return Math.ceil((LEAD_SECONDS + audioSeconds + TAIL_SECONDS) * 10 - 1e-9) / 10;
}

/**
 * Layers to rig: every PNG of the compose output except preview.png, sorted by name, as the rig args of the fox chars list them.
 * `hair_front.png` is left out when it is the empty placeholder.
 */
export function rigLayers(files: string[], opts: { emptyHairFront: boolean }): string[] {
  return files
    .filter((f) => f.endsWith('.png') && f !== 'preview.png' && !(opts.emptyHairFront && f === 'hair_front.png'))
    .sort();
}

/** "Duration: 00:00:06.60" in the text ffmpeg prints for a file, in seconds. undefined when absent. */
export function parseDuration(ffmpegText: string): number | undefined {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(ffmpegText);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined;
}

/** First "INVALID: ..." line of an Iki tool output, or undefined. */
export function invalidLine(text: string): string | undefined {
  return /^INVALID:.*$/m.exec(text)?.[0];
}
