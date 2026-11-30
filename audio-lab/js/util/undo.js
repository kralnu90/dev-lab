// Undo/redo history. Every edit is recorded as a command holding the project state
// before and after it (projects only hold instructions and sample IDs, so these are small).
// A gesture (e.g. dragging a clip) records ONE step when it ends, however many moves it made.

export class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null; // { label, before }
  }

  /** Record a completed edit given the JSON before and after. */
  push(label, before, after) {
    if (before === after) return false;
    this.undoStack.push({ label, before, after });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
    return true;
  }

  begin(label, before) { this.pending = { label, before }; }
  end(after) {
    const p = this.pending; this.pending = null;
    return p ? this.push(p.label, p.before, after) : false;
  }
  get inGesture() { return !!this.pending; }

  /** Returns the JSON to restore, or null. */
  undo() {
    const c = this.undoStack.pop();
    if (!c) return null;
    this.redoStack.push(c);
    return { json: c.before, label: c.label };
  }
  redo() {
    const c = this.redoStack.pop();
    if (!c) return null;
    this.undoStack.push(c);
    return { json: c.after, label: c.label };
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack.length = 0; this.redoStack.length = 0; this.pending = null; }
}
