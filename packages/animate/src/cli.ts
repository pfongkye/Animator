import { USAGE, UsageError, parseArgs } from './args.js';
import { animate } from './pipeline.js';

export async function main(argv: string[]): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); return 0; }
  try {
    return await animate(parseArgs(argv));
  } catch (e) {
    if (e instanceof UsageError) { console.error(`animate: ${e.message}\n${USAGE}`); return 2; }
    console.error(`animate: ${(e as Error).stack ?? e}`);
    return 1;
  }
}
