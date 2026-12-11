import { mcp } from './mcp-client.mjs';
// Run one or more Iki MCP tool calls from the lab root. Usage: node lib/iki-tool.mjs <tool> '<json args>'
const [tool, json] = process.argv.slice(2);
const c = mcp('node', ['node_modules/@ikijs/mcp/dist/cli.js']); await c.init();
const r = await c.call(tool, JSON.parse(json));
const out = r.result ?? r.error;
const text = (out.content ?? []).map((x) => x.text).filter(Boolean).join('\n');
console.log(text || JSON.stringify(out).slice(0, 4000));
if (out.isError) process.exitCode = 1;
c.close();
