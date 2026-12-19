/*
 * md-twins.js: write a Markdown copy of each sitemap page into a staged
 * site, index.md for /, landing.md for landing.html and so on, for the
 * readers that ask for text rather than a page.
 *
 *     node scripts/md-twins.js <staged site dir>    (pages.yml)
 *
 * This file is part of the Paraguayan Drone Combat Simulator.
 *
 * The Paraguayan Drone Combat Simulator is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at
 * your option) any later version.
 *
 * The Paraguayan Drone Combat Simulator is distributed in the hope that it will be useful, but
 * WITHOUT ANY WARRANTY, without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
 * General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with the Paraguayan Drone Combat Simulator. If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * Made from the staged page itself, so the copy can never say something
 * the page does not. Each page links its copy with <link rel="alternate"
 * type="text/markdown">. The text is the page's reading part: a
 * <noscript> holding an <h1>, the home page's no-script answer and the only
 * prose on a page that is otherwise the game (its loader has a <main>
 * too); else <main> (landing.html); else <body> less its <nav>. Only the
 * markup those pages use is converted: headings, paragraphs, lists, links,
 * strong, em and code. Anything else is dropped to its text.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitemapPages } from './site-dates.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    }
    return ENTITIES[e] ?? all;
  });
}

function oneLine(s) {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function twinName(file) {
  return file.replace(/\.html$/, '.md');
}

export function readingPart(page) {
  const html = page.replace(/<!--[\s\S]*?-->/g, '');
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/.exec(html);
  if (!body) {
    throw new Error('no <body>');
  }
  const answer = [...body[1].matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].find((m) => /<h1\b/.test(m[1]));
  if (answer) {
    return answer[1];
  }
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(body[1]);
  if (main) {
    return main[1];
  }
  return body[1].replace(/<nav\b[\s\S]*?<\/nav>/g, '');
}

/* Paragraph and line breaks are marked while tags are replaced, and every
 * newline of the source is a space: the HTML's own line wrapping says
 * nothing about the text. */
const PARA = '\u0000';
const LINE = '\u0001';

export function toMarkdown(fragment, pageUrl) {
  const s = decode(fragment
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g, (all, n, inner) => `${PARA}${'#'.repeat(Number(n))} ${oneLine(inner)}${PARA}`)
    .replace(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (all, href, inner) =>
      `[${oneLine(inner)}](${new URL(decode(href), pageUrl).href})`)
    .replace(/<\/?(strong|b)\b[^>]*>/g, '**')
    .replace(/<\/?(em|i)\b[^>]*>/g, '*')
    .replace(/<\/?code\b[^>]*>/g, '`')
    .replace(/<li\b[^>]*>/g, `${LINE}- `)
    .replace(/<br\s*\/?>/g, LINE)
    .replace(/<\/?(p|div|section|ul|ol|header|footer|article|aside|main|body|blockquote)\b[^>]*>/g, PARA)
    .replace(/<[^>]+>/g, ''));
  return s.split(PARA)
    .map((block) => block.split(LINE).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}

export function twin(html, url) {
  const title = /<title>([\s\S]*?)<\/title>/.exec(html);
  if (!title) {
    throw new Error(`${url}: no <title>`);
  }
  return `# ${decode(oneLine(title[1]))}\n\nSource: ${url}\n\n${toMarkdown(readingPart(html), url)}\n`;
}

export function writeTwins(siteDir) {
  const written = [];
  for (const { url, file } of sitemapPages(readFileSync(join(siteDir, 'sitemap.xml'), 'utf8'))) {
    const name = twinName(file);
    writeFileSync(join(siteDir, name), twin(readFileSync(join(siteDir, file), 'utf8'), url));
    written.push(name);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [siteDir] = process.argv.slice(2);
  if (!siteDir) {
    console.error('usage: node scripts/md-twins.js <staged site dir>');
    process.exit(2);
  }
  console.log(`markdown twins: ${writeTwins(siteDir).join(' ')}`);
}
