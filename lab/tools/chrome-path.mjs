import chromium from '@sparticuz/chromium';
console.log(await chromium.executablePath());
console.log(JSON.stringify(chromium.args.slice(0,5)));
