// Undo and redo. Keeps whole snapshots. The start state is not a step, so `depth` steps need depth + 1 snapshots.

/** Undo depth. Chosen by the spec: 50 steps. */
export const HISTORY_DEPTH = 50;

export class History<T> {
  private states: T[];
  private at = 0;

  constructor(start: T, private depth = HISTORY_DEPTH) { this.states = [start]; }

  get current(): T { return this.states[this.at]; }
  /** Number of undo steps available. */
  get undoSteps(): number { return this.at; }
  get redoSteps(): number { return this.states.length - 1 - this.at; }

  /** Records a new state as one step. Clears redo. When the history is full, the oldest step is dropped. */
  push(state: T): void {
    this.states.length = this.at + 1;
    this.states.push(state);
    if (this.states.length > this.depth + 1) this.states.shift();
    this.at = this.states.length - 1;
  }

  /** Replaces the current state without adding a step (used to merge repeated arrow-key moves). */
  amend(state: T): void { this.states[this.at] = state; }

  undo(): T | undefined { return this.at > 0 ? this.states[--this.at] : undefined; }
  redo(): T | undefined { return this.at < this.states.length - 1 ? this.states[++this.at] : undefined; }
}
