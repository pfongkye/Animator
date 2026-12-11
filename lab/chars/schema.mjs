import { mcp } from '../lib/mcp-client.mjs';
const c = mcp('node', ['node_modules/@ikijs/mcp/dist/cli.js']); await c.init();
const r = await c.list();
for (const n of process.argv.slice(2)) { const t = r.result.tools.find((t) => t.name === n); console.log('=====', n, '\n', t.description.slice(0, 1800), '\n', JSON.stringify(t.inputSchema.properties, (k, v) => (k === 'description' && typeof v === 'string' ? v.slice(0, 500) : v), 1).slice(0, 4500), '\nrequired', t.inputSchema.required); }
c.close();
