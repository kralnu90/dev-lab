// Undo/redo. Pixel edits are stored as compact diffs (changed indices plus
// before/after values), so even a long history stays small.

export interface Command {
  label: string;
  /** approximate bytes, for the memory cap */
  bytes: number;
  undo(): void;
  redo(): void;
}

export class History {
  private stack: Command[] = [];
  private index = 0; // number of applied commands
  private bytes = 0;
  onChange: () => void = () => {};

  constructor(public maxSteps = 2000, public maxBytes = 96 * 1024 * 1024) {}

  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.stack.length; }
  get size() { return this.stack.length; }

  /** Record a command that has already been applied. */
  push(cmd: Command): void {
    for (const dropped of this.stack.splice(this.index)) this.bytes -= dropped.bytes;
    this.stack.push(cmd);
    this.bytes += cmd.bytes;
    this.index = this.stack.length;
    while (this.stack.length > 1 && (this.stack.length > this.maxSteps || this.bytes > this.maxBytes)) {
      this.bytes -= this.stack.shift()!.bytes;
      this.index--;
    }
    this.onChange();
  }

  undo(): Command | null {
    if (!this.canUndo) return null;
    const cmd = this.stack[--this.index];
    cmd.undo();
    this.onChange();
    return cmd;
  }

  redo(): Command | null {
    if (!this.canRedo) return null;
    const cmd = this.stack[this.index++];
    cmd.redo();
    this.onChange();
    return cmd;
  }

  clear(): void {
    this.stack = [];
    this.index = 0;
    this.bytes = 0;
    this.onChange();
  }
}

/** Build a command from a before/after snapshot of one pixel buffer. */
export function pixelDiffCommand(
  label: string, resolve: () => Uint32Array, before: Uint32Array, after: Uint32Array,
): Command | null {
  let n = 0;
  for (let i = 0; i < after.length; i++) if (before[i] !== after[i]) n++;
  if (!n) return null;
  const idx = new Uint32Array(n), was = new Uint32Array(n), now = new Uint32Array(n);
  for (let i = 0, j = 0; i < after.length; i++) {
    if (before[i] !== after[i]) { idx[j] = i; was[j] = before[i]; now[j] = after[i]; j++; }
  }
  return {
    label,
    bytes: n * 12 + 64,
    undo() { const t = resolve(); for (let j = 0; j < n; j++) t[idx[j]] = was[j]; },
    redo() { const t = resolve(); for (let j = 0; j < n; j++) t[idx[j]] = now[j]; },
  };
}

/** A command made from two closures (for palette, rename, etc.). */
export function simpleCommand(label: string, undo: () => void, redo: () => void, bytes = 256): Command {
  return { label, bytes, undo, redo };
}
