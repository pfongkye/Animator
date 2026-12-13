#!/usr/bin/env node
import { register } from 'tsx/esm/api';
register();
const { main } = await import('../server/index.ts');
process.exitCode = await main(process.argv.slice(2));
