// Undo / redo. Each entry is { label, undo(), redo() }. Capped so long sessions don't eat memory.
export class History {
  constructor(limit = 100) { this.limit = limit; this.done = []; this.undone = []; this.onChange = null; }
  push(entry) {
    this.done.push(entry);
    if (this.done.length > this.limit) this.done.shift();
    this.undone.length = 0;
    this.onChange && this.onChange();
  }
  undo() {
    const e = this.done.pop();
    if (!e) return null;
    e.undo(); this.undone.push(e);
    this.onChange && this.onChange();
    return e;
  }
  redo() {
    const e = this.undone.pop();
    if (!e) return null;
    e.redo(); this.done.push(e);
    this.onChange && this.onChange();
    return e;
  }
  clear() { this.done.length = 0; this.undone.length = 0; this.onChange && this.onChange(); }
  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
}
