import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
export async function launch() {
  return pw.launch({
    executablePath: await chromium.executablePath(),
    args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    headless: true,
  });
}
