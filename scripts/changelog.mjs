#!/usr/bin/env node
// The lab's changelog, kept in one place: the What's New list in index.html (updated every release).
//   node scripts/changelog.mjs                    rewrite CHANGELOG.md from it
//   node scripts/changelog.mjs --check            exit 1 if CHANGELOG.md is out of date (CI)
//   node scripts/changelog.mjs --version 0.27.1   print that version's entry as Markdown (release notes)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

/** One What's New paragraph (inner HTML) as Markdown. */
export function toMarkdown(html) {
  return html
    .replace(/<strong>([\s\S]*?)<\/strong>/g, '**$1**')
    .replace(/<b>([\s\S]*?)<\/b>/g, '**$1**')
    .replace(/<em>([\s\S]*?)<\/em>/g, '*$1*')
    .replace(/<code>([\s\S]*?)<\/code>/g, '`$1`')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, '[$2]($1)')
    .replace(/<br\s*\/?>/g, '  \n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#39|amp|lt|gt|quot|apos|nbsp);/g, (_, e) => ENTITIES[e])
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** [{ version, text }] newest first, from index.html's What's New panel. */
export function entries(indexHtml) {
  const panel = indexHtml.slice(indexHtml.indexOf('id="newsPanel"'));
  const out = [];
  for (const m of panel.matchAll(/<p><strong>v(\d+\.\d+\.\d+)<\/strong>\s*[–-]\s*([\s\S]*?)<\/p>/g)) {
    out.push({ version: m[1], text: toMarkdown(m[2]) });
  }
  return out;
}

export function changelogMd(list) {
  return [
    '# Kralnu Dev Lab – changelog',
    '',
    "Every release, newest first. Written from the What's New list in `index.html` by `scripts/changelog.mjs`;",
    'each GitHub release (https://github.com/kralnu90/dev-lab/releases) carries its own entry in its notes.',
    '',
    ...list.flatMap((e) => [`## v${e.version}`, '', e.text, '']),
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const list = entries(readFileSync(join(root, 'index.html'), 'utf8'));
  if (!list.length) { console.error("No What's New entries found in index.html"); process.exit(1); }
  const args = process.argv.slice(2);
  const file = join(root, 'CHANGELOG.md');
  if (args[0] === '--version') {
    const e = list.find((x) => x.version === args[1]);
    if (!e) { console.error(`No What's New entry for v${args[1]} in index.html`); process.exit(1); }
    process.stdout.write(e.text + '\n');
  } else if (args[0] === '--check') {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== changelogMd(list)) {
      console.error('CHANGELOG.md is out of date: run  node scripts/changelog.mjs  and commit it.');
      process.exit(1);
    }
    console.log(`CHANGELOG.md is up to date (${list.length} releases, newest v${list[0].version}).`);
  } else {
    writeFileSync(file, changelogMd(list));
    console.log(`Wrote CHANGELOG.md: ${list.length} releases, newest v${list[0].version}.`);
  }
}
