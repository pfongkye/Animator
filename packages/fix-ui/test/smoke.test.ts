import { expect, it } from 'vitest';
import { detectPartsWithCrops } from '../../parts/src/index.js';
import { PORT } from '../server/index.js';

it('imports parts as a library and knows the server port', () => {
  expect(typeof detectPartsWithCrops).toBe('function');
  expect(PORT).toBe(5174);
});
