// Builds ready-to-paste credits lists from sample licence info.

const OWN = new Set(['own work', 'own recording', 'kralnu original']);

export function isOwnWork(lic) {
  const l = (lic && lic.licence || '').toLowerCase();
  return OWN.has(l) || l.startsWith('kralnu original');
}

export function licenceLevel(lic) {
  const l = (lic && lic.licence || '').toLowerCase();
  if (l === 'cc0' || isOwnWork(lic)) return 'ok';
  if (l === 'cc-by') return 'credit';
  return 'check';
}

export function licenceAdvice(licence) {
  const l = (licence || '').toLowerCase();
  if (l === 'cc0') return 'CC0: free to use for anything, no credit needed (but it is kind to credit anyway).';
  if (l === 'own work' || l.startsWith('kralnu original')) return 'Your own work: no credit needed.';
  if (l === 'cc-by') return 'CC-BY: free to use, but you MUST credit the author in your game. Audio Lab adds it to the credits list for you.';
  return 'Other / unknown licence: check the terms before using this in a game. Some licences forbid commercial use or changes.';
}

/** samples: array of sample records. Returns { text, markdown, count } listing everything that is not own work. */
export function buildCredits(samples, title = 'Audio credits') {
  const items = samples.filter(s => !isOwnWork(s.licence));
  // group by author+licence+source so a 20-file pack is one line
  const groups = new Map();
  for (const s of items) {
    const L = s.licence || {};
    const key = [L.author || '', L.licence || '', L.source || '', L.url || ''].join('|');
    if (!groups.has(key)) groups.set(key, { ...L, names: [] });
    groups.get(key).names.push(s.name);
  }
  const lines = [], md = [`## ${title}`, ''];
  for (const g of groups.values()) {
    const who = g.author ? `by ${g.author}` : 'author unknown';
    const where = g.source ? ` (${g.source})` : '';
    const lic = g.licence || 'licence unknown';
    const names = g.names.map(n => `"${n}"`).join(', ');
    lines.push(`${names} ${who}${where}, licensed ${lic}${g.url ? ' – ' + g.url : ''}`);
    md.push(`- ${names} ${who}${where}, licensed **${lic}**${g.url ? ` – <${g.url}>` : ''}`);
  }
  if (!items.length) {
    lines.push('All sounds are original or own work. No credits needed.');
    md.push('- All sounds are original or own work. No credits needed.');
  }
  return { text: title + '\n' + lines.join('\n'), markdown: md.join('\n'), count: items.length };
}
