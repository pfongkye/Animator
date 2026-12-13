import chromium from '@sparticuz/chromium';
import { chromium as pw, type Browser } from 'playwright-core';

/** Launches Chromium from @sparticuz/chromium. Same method as lab/lib/browser.mjs, plus --no-sandbox (the sandbox runs as root). */
export async function launch(): Promise<Browser> {
  return pw.launch({
    executablePath: await chromium.executablePath(),
    args: [...chromium.args, '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    headless: true,
  });
}
