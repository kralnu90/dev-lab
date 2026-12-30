// The round trip to a voice actor: the pack that goes out (script.txt, script.html, script.json), and working out
// which line each returned file belongs to. No screens here, and nothing touches the network: files travel by hand.
import { slug, characterOf } from './model.js';
import { makeZip, crc32 } from '../../audio-lab/js/util/zip.js';

export const PACK_VERSION = 1;

/* ---------- names ----------
 * narrator_07: the character as in every exported file name, then the line's own number (the 007 of l007 there).
 * A line keeps its number for life, so moving, adding or deleting lines after the pack went out can't mix takes up. */
const digits = p => Math.max(2, String(p.lines.reduce((m, l) => Math.max(m, l.num), 0)).length);
export const actorName = (p, line) => `${slug(characterOf(p, line).name, 'voice')}_${String(line.num).padStart(digits(p), '0')}`;

const AUDIO = /\.(wav|wave|mp3|ogg|oga|opus|m4a|m4b|mp4|aac|flac|webm|weba|aif|aiff|caf|amr|3gp|3gpp|wma)$/i;
/** "Narrator 1" and narrator_001 → "narrator#1" (null if it doesn't end in a number). */
const keyOf = s => { const m = /^(.+?)[\s_.-]+0*(\d{1,9})$/.exec(s.trim()); return m ? `${slug(m[1], 'voice')}#${+m[2]}` : null; };
/**
 * Every reading of a file name, most literal first: [{ key, copy }]. Folder, extension and case don't count;
 * "x (1)", "x(2)", "x copy", "x - Copy", "Copy of x" and "x 2" (what phones and browsers call a second x) are x again.
 */
export function readName(file) {
  let s = String(file).split(/[\\/]/).pop().normalize('NFC').trim(), copy = 0; const out = [];
  if (AUDIO.test(s)) while (AUDIO.test(s)) s = s.replace(AUDIO, ''); else s = s.replace(/\.[a-z0-9]{1,5}$/i, '');
  for (let i = 0; i < 6; i++) {
    const key = keyOf(s); if (key) out.push({ key, copy });
    const m = /^(.*\S)\s*\((\d{1,4})\)$/.exec(s) || /^(.*[^\s_-])[\s_-]+copy(?:\s*(\d{1,4}))?$/i.exec(s) || /^copy of (.+)$/i.exec(s) || /^(.*\d)\s+(\d{1,3})$/.exec(s);
    if (!m) break; s = m[1]; copy += +m[2] || 1;
  }
  return out;
}

/* ---------- going out ---------- */
/** The pack as data: what script.json holds, and what the two readable versions are written from. */
export function packData(p, now = new Date()) {
  const cast = p.characters.map(c => ({ c, lines: p.lines.filter(l => characterOf(p, l) === c) })).filter(x => x.lines.length);
  return { actorPack: PACK_VERSION, project: { id: p.id, name: p.name }, created: now.toISOString(),
    characters: cast.map(({ c }) => ({ id: c.id, name: c.name, notes: c.notes })),
    lines: cast.flatMap(({ c, lines }) => lines.map(l => ({ id: l.id, characterId: c.id, file: actorName(p, l) + '.wav', text: l.text, notes: l.notes }))) };
}
const HOW = [
  'Record in a quiet room, with the phone about a hand\'s width from your mouth.',
  'Make one recording per line, and leave a moment of silence before and after.',
  'Name each recording exactly as shown. The ending (.wav, .m4a and so on) can be whatever your recorder makes.',
  'Use WAV if your recorder offers it. If not, whatever it makes is fine.',
  'More than one go at a line? Send them all: narrator_01 (1), narrator_01 (2) and so on.',
  'Send the recordings back as they are, or all together in one ZIP.'];
const how = d => HOW.map(s => s.replace(/narrator_01/g, d.lines.length ? d.lines[0].file.replace(/\.wav$/, '') : 'narrator_01'));
const SKIPS = 'Numbers can skip: they follow the whole script, not one character.';
const dateOf = d => new Date(d.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const count = n => `${n} line${n === 1 ? '' : 's'}`;
const flat = s => String(s || '').replace(/\s*[\r\n]+\s*/g, ' ').trim();

export function packText(d) {
  const o = [d.project.name, `Script to record: ${count(d.lines.length)}`, dateOf(d), '', 'HOW TO RECORD', ...how(d).map(s => '- ' + s), '- ' + SKIPS];
  for (const c of d.characters) {
    const lines = d.lines.filter(l => l.characterId === c.id);
    o.push('', '', '='.repeat(32), `${c.name.toUpperCase()} (${count(lines.length)})`, '='.repeat(32)); if (flat(c.notes)) o.push(`About this character: ${flat(c.notes)}`);
    for (const l of lines) { o.push('', `File name: ${l.file}`, flat(l.text) || '(no words yet)'); if (flat(l.notes)) o.push(`[How to say it: ${flat(l.notes)}]`); }
  }
  return '\ufeff' + o.join('\r\n') + '\r\n'; // the mark at the start keeps ’ and é right in phone previews and Notepad
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function packHtml(d) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.project.name)}: script</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:16px;background:#fff;color:#16171d}h1{margin:0}h2{margin:2.4rem 0 .4rem;border-bottom:3px solid #7c5cff}article{border:1px solid #ccc;border-radius:12px;padding:12px 16px;margin:14px 0;break-inside:avoid}code{font-size:1rem;font-weight:700;color:#5a3bd6;overflow-wrap:anywhere}.say{font-size:1.6rem;line-height:1.35;margin:.4rem 0;overflow-wrap:anywhere}.how{margin:0;color:#8a4b00}</style></head><body>
<h1>${esc(d.project.name)}</h1><p>${count(d.lines.length)} to record · ${esc(dateOf(d))}</p><ul>${[...how(d), SKIPS].map(s => `<li>${esc(s)}</li>`).join('')}</ul>
${d.characters.map(c => `<h2>${esc(c.name)}</h2>${c.notes ? `<p>${esc(c.notes)}</p>` : ''}\n${d.lines.filter(l => l.characterId === c.id).map(l => `<article><code>${esc(l.file)}</code><p class="say">${esc(l.text) || '(no words yet)'}</p>${l.notes ? `<p class="how">How to say it: ${esc(l.notes)}</p>` : ''}</article>`).join('\n')}`).join('\n')}
</body></html>
`;
}
export const packName = p => `${slug(p.name, 'project')}_actor-pack.zip`;
export const buildPack = d => makeZip([{ name: 'script.txt', data: packText(d) }, { name: 'script.html', data: packHtml(d) }, { name: 'script.json', data: JSON.stringify(d, null, 2) }]);
/** Remember on each line the name it went out under, so a character renamed since still gets their takes. → anything new? */
export function markSent(p) {
  let fresh = false;
  for (const l of p.lines) { const n = actorName(p, l); if (!l.sent.includes(n)) { l.sent = [...l.sent, n].slice(-10); fresh = true; } }
  return fresh;
}

/* ---------- coming back ---------- */
/** Is this parsed JSON one of our packs? → { version, projectId, projectName, lines: [{ id, file }] } or null. */
export function readPack(j) {
  if (!j || typeof j !== 'object' || !Number.isInteger(j.actorPack) || !j.project || !j.project.id) return null;
  return { version: j.actorPack, projectId: String(j.project.id), projectName: String(j.project.name || 'another project').slice(0, 60), lines: (Array.isArray(j.lines) ? j.lines : []).filter(l => l && l.id && typeof l.file === 'string') };
}
/**
 * Which line does each file belong to? names: [string]; packs: from readPack (only this project's are used).
 * → [{ line, copy }], line = null if none. Several files may have the same line.
 */
export function matchNames(p, names, packs = []) {
  const map = new Map(), byId = new Map(p.lines.map(l => [l.id, l])), add = (n, l) => { const k = keyOf(n); if (k) map.set(k, l); };
  for (const l of p.lines) for (const n of l.sent) add(n, l);
  for (const l of p.lines) add(actorName(p, l), l);
  for (const k of packs) if (k.projectId === p.id && k.version === PACK_VERSION) for (const x of k.lines) if (byId.has(x.id)) add(x.file.replace(/\.wav$/i, ''), byId.get(x.id));
  return names.map(n => { const hit = readName(n).find(r => map.has(r.key)); return hit ? { line: map.get(hit.key), copy: hit.copy } : { line: null, copy: 0 }; });
}

/* ---------- zips made by anything ---------- */
/**
 * Lists a zip (phones and computers squeeze theirs, so this reads more than the lab's own plain ones).
 * → [{ name, read: async () => Uint8Array }]. read() says in plain words why a file can't be opened.
 */
export async function openZip(blob) {
  const bad = () => new Error('is not a ZIP, or is damaged'), part = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer());
  const from = Math.max(0, blob.size - 65557), tail = await part(from, blob.size); let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  if (n === 0xffff || start === 0xffffffff) throw new Error('is too big a ZIP to read here. Pick the recordings themselves instead');
  if (start + size > blob.size) throw bad();
  const dir = await part(start, start + size), out = [];
  for (let i = 0, o = 0; i < n; i++) {
    if (o + 46 > dir.byteLength || dir.getUint32(o, true) !== 0x02014b50) throw bad();
    const flags = dir.getUint16(o + 8, true), method = dir.getUint16(o + 10, true), crc = dir.getUint32(o + 16, true), packed = dir.getUint32(o + 20, true), full = dir.getUint32(o + 24, true), nl = dir.getUint16(o + 28, true), at = dir.getUint32(o + 42, true);
    if (o + 46 + nl > dir.byteLength) throw bad();
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, o + 46, nl)); o += 46 + nl + dir.getUint16(o + 30, true) + dir.getUint16(o + 32, true);
    if (/[\\/]$/.test(name)) continue; // a folder
    out.push({ name, read: async () => {
      if (flags & 1) throw new Error('is locked with a password');
      if (full > 400e6) throw new Error('is too big');
      if (method !== 0 && method !== 8) throw new Error('is packed in a way this browser can\'t open');
      const lh = await part(at, at + 30); if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new Error('is damaged');
      const a = at + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), body = blob.slice(a, a + packed); let u8;
      if (!method) u8 = new Uint8Array(await body.arrayBuffer());
      else {
        if (typeof DecompressionStream === 'undefined') throw new Error('is squeezed, and this browser is too old to open it. Unzip it first and pick the recordings');
        try { // never unpack more than the zip said there would be
          const r = body.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); u8 = new Uint8Array(full); let k = 0;
          for (;;) { const { done, value } = await r.read(); if (done) break; if (k + value.length > full) { r.cancel(); throw bad(); } u8.set(value, k); k += value.length; }
          if (k !== full) throw bad();
        } catch (x) { throw new Error('is damaged'); }
      }
      if (u8.length !== full || crc32(u8) !== crc) throw new Error('is damaged');
      return u8;
    } });
  }
  return out;
}
