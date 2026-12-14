import { describe, expect, it } from 'vitest';

describe('offline run (criterion 32)', () => {
  it('has no GEMINI_API_KEY', () => { expect(process.env.GEMINI_API_KEY).toBeUndefined(); });
  it('blocks fetch to any host except localhost', () => {
    expect(() => fetch('https://generativelanguage.googleapis.com/v1beta/models')).toThrow('blocked');
    expect(() => fetch('https://example.com/')).toThrow('blocked');
  });
});
