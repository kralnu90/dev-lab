// One frame of the animatic, shared by ▶ Play and the video export so they always match.
// Works on a route board (see routeBoard): its panels are the panels one play-through visits.
import { panelAt, mixAt, lineAt, castColor } from './model.js';
import { drawFrame } from './render.js';

/**
 * Draw the picture at time t. imgsOf(panel) → decoded pictures. Returns what to show as text:
 * { index (in the route), panel, local, line, scene, action }.
 */
export function drawAnimaticFrame(g, vb, imgsOf, t, w, h, { subs = 'dialogue' } = {}) {
  const { index, local } = panelAt(vb, t);
  const p = vb.panels[index];
  const mix = mixAt(vb, index, local);
  g.globalAlpha = 1;
  if (mix.from != null) {
    const q = vb.panels[mix.from];
    drawFrame(g, q, imgsOf(q), w, h, 1, mix.from);
    g.globalAlpha = mix.alpha;
  }
  drawFrame(g, p, imgsOf(p), w, h, local / p.duration, index);
  g.globalAlpha = 1;
  if (mix.black > 0) { g.fillStyle = `rgba(0,0,0,${mix.black})`; g.fillRect(0, 0, w, h); }
  const line = subs === 'off' ? null : lineAt(p, local);
  const scene = p.scene && p.scene.trim() && local < Math.min(2.5, p.duration * 0.6) ? p.scene.trim() : '';
  const action = subs === 'all' ? p.action.trim() : '';
  return { index, panel: p, local, line, scene, action };
}

/** Wrap text into lines that fit maxW. */
function wrap(g, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? line + ' ' + word : word;
      if (g.measureText(test).width > maxW && line) { out.push(line); line = word; } else line = test;
    }
    if (line) out.push(line);
  }
  return out.slice(0, 4);
}

function box(g, x, y, w, h, r, fill) {
  g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
}

/**
 * Burn the text into the picture (for video): subtitles at the bottom with the speaker in their cast colour,
 * the scene title card in the middle, the action at the top.
 */
export function drawCaptions(g, board, info, w, h) {
  const k = Math.min(w, h) / 540;
  g.save();
  g.textBaseline = 'top';
  if (info.scene) {
    g.font = `800 ${Math.round(34 * k)}px system-ui, sans-serif`;
    const tw = Math.min(w * 0.9, g.measureText(info.scene).width), pad = 20 * k, bh = 34 * k * 1.25 + pad;
    box(g, (w - tw) / 2 - pad, h / 2 - bh / 2, tw + pad * 2, bh, 12 * k, 'rgba(0,0,0,0.72)');
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.fillText(info.scene, w / 2, h / 2 - (34 * k * 1.25) / 2 + 4 * k, w * 0.9);
  }
  if (info.action) {
    g.font = `italic ${Math.round(18 * k)}px system-ui, sans-serif`;
    const lines = wrap(g, info.action, w * 0.86), lh = 18 * k * 1.35, pad = 10 * k;
    const tw = Math.max(...lines.map(l => g.measureText(l).width));
    box(g, (w - tw) / 2 - pad, 16 * k, tw + pad * 2, lines.length * lh + pad * 1.4, 8 * k, 'rgba(18,19,26,0.75)');
    g.fillStyle = '#ddd'; g.textAlign = 'center';
    lines.forEach((l, i) => g.fillText(l, w / 2, 16 * k + pad * 0.7 + i * lh));
  }
  if (info.line) {
    const fs = Math.round(24 * k);
    g.font = `${fs}px system-ui, sans-serif`;
    const who = info.line.who ? info.line.who + ': ' : '';
    g.font = `700 ${fs}px system-ui, sans-serif`;
    const whoW = g.measureText(who).width;
    g.font = `${fs}px system-ui, sans-serif`;
    // First line leaves room for the speaker's name; later lines use the full width.
    const maxW = w * 0.86;
    const words = info.line.line.split(/\s+/).filter(Boolean);
    const lines = []; let cur = '', first = true;
    for (const word of words) {
      const test = cur ? cur + ' ' + word : word;
      if (g.measureText(test).width > maxW - (first ? whoW : 0) && cur) { lines.push(cur); cur = word; first = false; } else cur = test;
    }
    if (cur || !lines.length) lines.push(cur);
    const shown = lines.slice(0, 3), lh = fs * 1.35, pad = 12 * k;
    const widths = shown.map((l, i) => g.measureText(l).width + (i === 0 ? whoW : 0));
    const tw = Math.max(...widths), bh = shown.length * lh + pad * 1.2;
    const y0 = h - bh - 26 * k;
    box(g, (w - tw) / 2 - pad * 1.3, y0, tw + pad * 2.6, bh, 10 * k, 'rgba(0,0,0,0.72)');
    g.textAlign = 'left';
    shown.forEach((l, i) => {
      let x = (w - widths[i]) / 2;
      const y = y0 + pad * 0.6 + i * lh;
      if (i === 0 && who) {
        g.font = `700 ${fs}px system-ui, sans-serif`; g.fillStyle = castColor(board, info.line.who) || '#ffb547';
        g.fillText(who, x, y); x += whoW;
      }
      g.font = `${fs}px system-ui, sans-serif`; g.fillStyle = '#fff';
      g.fillText(l, x, y);
    });
  }
  g.restore();
}
