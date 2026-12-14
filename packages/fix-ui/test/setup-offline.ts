// Criterion 32: tests run with no GEMINI_API_KEY and no network. Any fetch to a host other than this machine throws.
// A test that needs a mocked fetch replaces this one with vi.stubGlobal.
delete process.env.GEMINI_API_KEY;

const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error(`offline test run: fetch to ${url.origin} is blocked`);
  return realFetch(input, init);
}) as typeof fetch;
