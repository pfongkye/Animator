// validate_iki takes the model JSON inline, which overflows argv for a full .iki. Usage: node chars/fox-parts-v2/validate.mjs <file.iki>
import fs from 'node:fs';
import { mcp } from '../../lib/mcp-client.mjs';
const c = mcp('node', ['node_modules/@ikijs/mcp/dist/cli.js']); await c.init();
const r = await c.call('validate_iki', { model: fs.readFileSync(process.argv[2], 'utf8') });
const out = r.result ?? r.error;
console.log((out.content ?? []).map((x) => x.text).filter(Boolean).join('\n') || JSON.stringify(out).slice(0, 4000));
c.close();
