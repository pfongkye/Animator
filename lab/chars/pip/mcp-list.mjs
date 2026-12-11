import { mcp } from '../../lib/mcp-client.mjs';
const c = mcp('node', ['node_modules/@ikijs/mcp/dist/cli.js']);
await c.init();
const r = await c.list();
for (const t of r.result.tools) console.log(t.name);
const t = r.result.tools.find((t) => t.name === 'auto_rig_from_layers');
console.log(JSON.stringify(t.inputSchema.properties, null, 1).slice(0, 3500));
console.log('required', t.inputSchema.required);
c.close();
