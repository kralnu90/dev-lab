// Daily challenge brief card for Pixel Art (Kralnu Dev Lab). Plain script, loaded next to the app, not part of the
// Vite build (it lives in source/public so builds copy it). When the sprite open in the editor is today's daily
// challenge (Studio Art's 📅 Daily writes the brief to localStorage "kdl:daily:card"), a small card floats over
// the drawing area with the brief: title, subject, size, light, focus, palette and the time left. Tap its header
// to fold it into a pill; on a phone it folds itself away when you start drawing. "Submit" goes back to Studio
// Art's daily screen. The folded state is remembered per day in "kdl:daily:card-ui".
(function () {
  'use strict';
  var KEY = 'kdl:daily:card', UI = 'kdl:daily:card-ui';
  var START = new Date(2026, 10, 30);
  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function dayNumber(d) { return Math.round((midnight(d || new Date()) - midnight(START)) / 86400000) + 1; }
  function leftText() {
    var now = new Date(), next = midnight(new Date(now.getTime() + 86400000)), m = Math.max(0, Math.floor((next - now) / 60000));
    return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' m left' : m + ' min left';
  }
  function read(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function brief() { var d = read(KEY); return d && d.day === dayNumber() && d.spriteName ? d : null; }
  function small() { var u = read(UI); return !!(u && u.day === dayNumber() && u.small); }
  function setSmall(v) { try { localStorage.setItem(UI, JSON.stringify({ day: dayNumber(), small: !!v })); } catch (e) { /* ignore */ } }

  var CSS = '.kdl-daily{position:absolute;left:8px;top:8px;z-index:30;width:min(340px,calc(100% - 16px));max-height:min(60%,460px);display:flex;flex-direction:column;' +
    'background:rgba(27,23,38,.96);color:#f1eefa;border:1px solid rgba(255,255,255,.14);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.45);font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.kdl-daily.small{width:auto;border-radius:99px}' +
    '.kdl-daily-head{display:flex;align-items:center;gap:8px;width:100%;background:none;border:0;color:inherit;font:inherit;padding:9px 12px;cursor:pointer;text-align:left;min-height:40px}' +
    '.kdl-daily-head b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}.kdl-daily.small .kdl-daily-head b{flex:none}' +
    '.kdl-daily-left{font-size:12px;color:#ffb547;white-space:nowrap}.kdl-daily-caret{opacity:.7}' +
    '.kdl-daily-body{padding:0 12px 10px;overflow-y:auto}.kdl-daily-body h3{margin:0 0 4px;font-size:16px}.kdl-daily-body p{margin:0 0 6px}' +
    '.kdl-daily-facts{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:#b8b0cc;margin:0 0 6px}' +
    '.kdl-daily-focus{background:rgba(255,181,71,.12);border-left:3px solid #ffb547;padding:5px 8px;border-radius:8px;font-size:13px}' +
    '.kdl-daily-pal{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0}.kdl-daily-pal span{width:24px;height:24px;border-radius:6px;border:1px solid rgba(255,255,255,.25)}' +
    '.kdl-daily-row{display:flex;gap:8px;margin-top:4px}.kdl-daily-row a,.kdl-daily-row button{flex:1;text-align:center;text-decoration:none;color:#fff;background:#7c5cff;border:0;border-radius:10px;padding:8px 10px;font:600 13px system-ui,sans-serif;cursor:pointer}' +
    '.kdl-daily-row button{background:rgba(255,255,255,.1)}';

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'style') e.style.cssText = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  var card = null, leftEl = null;
  function build(d) {
    if (!document.getElementById('kdl-daily-css')) { var st = el('style', { id: 'kdl-daily-css' }); st.textContent = CSS; document.head.appendChild(st); }
    var root = el('section', { 'class': 'kdl-daily', 'aria-label': 'Daily challenge brief' });
    function render() {
      var s = small();
      root.className = 'kdl-daily' + (s ? ' small' : '');
      leftEl = el('span', { 'class': 'kdl-daily-left', text: leftText() });
      var head = el('button', { 'class': 'kdl-daily-head', 'aria-expanded': String(!s) }, [el('b', { text: '📅 Day ' + d.day + (s ? '' : ' · ' + d.title) }), leftEl, el('span', { 'class': 'kdl-daily-caret', text: s ? '▴' : '▾' })]);
      head.addEventListener('click', function () { setSmall(!small()); render(); });
      root.innerHTML = ''; root.appendChild(head);
      if (s) return;
      var facts = [d.w + ' × ' + d.h, d.light ? '☀️ Light: ' + d.light : '', d.outline ? '✏️ Outline on the Sprite layer' : ''].filter(Boolean).map(function (t) { return el('span', { text: t }); });
      var pal = el('div', { 'class': 'kdl-daily-pal' }, (d.palette || []).map(function (c) { return el('span', { title: c, style: 'background:' + c }); }));
      var submit = el('a', { href: '../studio-art/?daily=1', text: '📤 Submit in Studio Art' });
      var fold = el('button', { type: 'button', text: '▾ Tuck away' });
      fold.addEventListener('click', function () { setSmall(true); render(); });
      root.appendChild(el('div', { 'class': 'kdl-daily-body' }, [
        el('h3', { text: d.title }), d.subject ? el('p', { text: 'Draw ' + d.subject + '.' }) : null,
        el('div', { 'class': 'kdl-daily-facts' }, facts),
        d.focus ? el('p', { 'class': 'kdl-daily-focus', text: 'Focus: ' + d.focus }) : null,
        (d.palette || []).length ? pal : null,
        (d.palette || []).length ? el('p', { style: 'font-size:12px;color:#b8b0cc', text: 'These colours are already in your palette.' }) : null,
        el('div', { 'class': 'kdl-daily-row' }, [fold, submit])]));
    }
    render();
    return root;
  }

  function check() {
    var name = document.querySelector('.editor .doc-name'), stage = document.querySelector('.editor .stage'), d = brief();
    var want = name && stage && d && name.textContent.trim() === d.spriteName;
    if (!want) { if (card) { card.remove(); card = null; } return; }
    if (card && card.parentNode === stage) return;
    card = build(d); stage.appendChild(card);
    // On a phone the card covers a lot: fold it away as soon as you start drawing.
    var cv = stage.querySelector('canvas');
    if (cv) cv.addEventListener('pointerdown', function () { if (card && !small() && stage.clientWidth < 700) { setSmall(true); var c = card; card = null; c.remove(); check(); } });
  }
  function start() {
    var app = document.getElementById('app') || document.body;
    new MutationObserver(check).observe(app, { childList: true, subtree: true, characterData: true });
    setInterval(function () { if (leftEl) leftEl.textContent = leftText(); check(); }, 30000);
    check();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.kdlDailyCard = { check: check, dayNumber: dayNumber };
})();
