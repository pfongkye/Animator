/**
 * Extension point for AI-guided mode (later PR). Interface only, no implementation.
 * `GeminiRedraw` and `StubRedraw` implement it later.
 */
export interface Redraw {
  redraw(partId: string, prompt: string, referencePath: string): Promise<Buffer>;
}
