// App state: the open project, selection, undo history and change events.
// All project edits go through app.edit() (or begin()/end() for drags) so they are undoable.

import { History } from './util/undo.js';
import { normalizeProject } from './storage/projects.js';

const listeners = new Map();

export const app = {
  project: null,
  history: new History(200),
  selection: { clips: new Set(), trackId: null },
  settings: null,

  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  },
  emit(evt, detail) { (listeners.get(evt) || []).forEach(f => { try { f(detail); } catch (e) { console.error(e); } }); },

  setProject(p) {
    this.project = normalizeProject(p);
    this.history.clear();
    this.selection.clips.clear();
    this.selection.trackId = this.project.tracks[0] ? this.project.tracks[0].id : null;
    this.emit('project', { kind: 'load' });
    this.emit('history');
    this.emit('selection');
  },

  /**
   * Make an undoable edit. kind: 'arrange' (timing changes → reschedule audio), 'mix' (mixer only), 'meta'.
   */
  edit(label, fn, kind = 'arrange') {
    if (this.history.inGesture) { fn(this.project); this.emit('project', { kind, label, live: true }); return; }
    const before = JSON.stringify(this.project);
    fn(this.project);
    const after = JSON.stringify(this.project);
    if (this.history.push(label, before, after)) {
      this.emit('project', { kind, label });
      this.emit('history');
    }
  },

  /** Start a gesture (drag/slider). Live changes emit 'project' with live:true; end() records one undo step. */
  begin(label) { if (!this.history.inGesture) this.history.begin(label, JSON.stringify(this.project)); },
  live(fn, kind = 'arrange') { fn(this.project); this.emit('project', { kind, live: true }); },
  end(kind = 'arrange') {
    if (!this.history.inGesture) return;
    if (this.history.end(JSON.stringify(this.project))) { this.emit('project', { kind, label: 'gesture' }); this.emit('history'); }
  },

  undo() { this._restore(this.history.undo()); },
  redo() { this._restore(this.history.redo()); },
  _restore(r) {
    if (!r) return;
    const keepId = this.project.id;
    this.project = JSON.parse(r.json);
    this.project.id = keepId;
    // drop selection of clips that no longer exist
    const ids = new Set(); for (const t of this.project.tracks) for (const c of t.clips) ids.add(c.id);
    for (const id of [...this.selection.clips]) if (!ids.has(id)) this.selection.clips.delete(id);
    if (!this.project.tracks.some(t => t.id === this.selection.trackId)) this.selection.trackId = this.project.tracks[0]?.id || null;
    this.emit('project', { kind: 'undo', label: r.label });
    this.emit('history', { undone: r.label });
    this.emit('selection');
  },

  /* helpers */
  track(id) { return this.project.tracks.find(t => t.id === id); },
  findClip(id) {
    for (const t of this.project.tracks) { const c = t.clips.find(c => c.id === id); if (c) return { track: t, clip: c }; }
    return null;
  },
  selectClips(ids, additive = false) {
    if (!additive) this.selection.clips.clear();
    for (const id of ids) this.selection.clips.add(id);
    const first = ids[0] && this.findClip(ids[0]);
    if (first) this.selection.trackId = first.track.id;
    this.emit('selection');
  },
  selectTrack(id) { this.selection.trackId = id; this.emit('selection'); },
  clearSelection() { if (this.selection.clips.size) { this.selection.clips.clear(); this.emit('selection'); } },
};
