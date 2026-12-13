// validate_iki takes the model JSON inline, which overflows argv for a full .iki. Usage: node lib/validate-iki.mjs <file.iki>
// Prints the tool's text. Exit 1 when the text does not start with OK.
import fs from 'node:fs';
import { mcp } from './mcp-client.mjs';
const c = mcp('node', ['node_modules/@ikijs/mcp/dist/cli.js']); await c.init();
const r = await c.call('validate_iki', { model: fs.readFileSync(process.argv[2], 'utf8') });
const out = r.result ?? r.error;
const text = (out.content ?? []).map((x) => x.text).filter(Boolean).join('\n') || JSON.stringify(out).slice(0, 4000);
console.log(text);
c.close();
if (out.isError || !/^OK\b/.test(text)) process.exitCode = 1;
