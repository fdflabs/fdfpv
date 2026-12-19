/*
 * discovery-selftest.js: what search and answer engines read besides the
 * game, checked on a copy of the sitemap pages staged the way pages.yml
 * stages them.
 *
 *     node scripts/discovery-selftest.js      (npm run discovery:selftest)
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
 * CI checks out one commit, so a commit date here would be the tip's for
 * every file. The dates step is run with a fixed date for the pages dated
 * by commit; the pages that show their own date are dated from the source.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitemapPages, shownDate, stampDates, withDateModified } from './site-dates.js';
import { twinName, writeTwins } from './md-twins.js';
import { request } from './indexnow.js';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const COMMIT_DATE = '2001-02-03';
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? `: ${detail}` : ''}`);
  if (!ok) {
    failures += 1;
  }
}

function throws(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}

const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
const pages = sitemapPages(sitemap);
check('the sitemap names the four pages', pages.map((p) => p.file).join(' ') === 'index.html landing.html privacy.html terms.html',
  pages.map((p) => p.file).join(' '));

const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
const twins = new Map();
const site = mkdtempSync(join(tmpdir(), 'discovery-'));
try {
  copyFileSync(join(root, 'sitemap.xml'), join(site, 'sitemap.xml'));
  for (const { file } of pages) {
    copyFileSync(join(root, file), join(site, file));
  }
  stampDates(site, () => COMMIT_DATE);
  writeTwins(site);
  const staged = readFileSync(join(site, 'sitemap.xml'), 'utf8');
  for (const { url, file } of pages) {
    const source = readFileSync(join(root, file), 'utf8');
    const html = readFileSync(join(site, file), 'utf8');
    const want = shownDate(source) || COMMIT_DATE;
    const lastmod = new RegExp(`<loc>${url.replace(/[.]/g, '\\.')}</loc><lastmod>([^<]+)</lastmod>`).exec(staged);
    check(`${file}: sitemap lastmod is its date`, lastmod && lastmod[1] === want, lastmod ? lastmod[1] : 'none');
    let blocks = [];
    check(`${file}: its JSON-LD parses`, !throws(() => { blocks = jsonLd(html); }) && blocks.length === 1, `${blocks.length} blocks`);
    check(`${file}: JSON-LD dateModified is the sitemap's lastmod`, blocks[0] && blocks[0].dateModified === want,
      blocks[0] && blocks[0].dateModified);
    const name = twinName(file);
    const md = readFileSync(join(site, name), 'utf8');
    twins.set(name, md);
    const title = /<title>([^<]*)<\/title>/.exec(source)[1];
    check(`${file}: links its Markdown twin`, source.includes(`<link rel="alternate" type="text/markdown" href="/${name}" />`));
    check(`${name}: opens with the page's title and URL`, md.startsWith(`# ${title}\n\nSource: ${url}\n\n`));
    check(`${name}: carries the page's text, not its markup`, md.length > 500 && !/<[a-z][^>]*>/i.test(md), `${md.length} chars`);
    check(`llms.txt lists ${file} and ${name}`, llms.includes(`(${url})`) && llms.includes(`(${url.replace(/[^/]*$/, '')}${name})`));
  }
} finally {
  rmSync(site, { recursive: true, force: true });
}

check('a page that shows a date is dated by it', shownDate('<p class="updated">Last changed 3 October 2026.</p>') === '2026-10-03');
check('a page that shows none is dated by its commit', shownDate('<p>Hello</p>') === null);
check('a page with no JSON-LD date is refused', throws(() => withDateModified('<p></p>', COMMIT_DATE, 'x.html')));
check('a page with two is refused', throws(() => withDateModified('"dateModified": "a" "dateModified": "b"', COMMIT_DATE, 'x.html')));
check('a sitemap URL off the site is refused', throws(() => sitemapPages('<loc>https://example.com/</loc>')));

/* The home page's JSON-LD says only what its no-script answer says. */
const home = readFileSync(join(root, 'index.html'), 'utf8');
const answer = text(/<noscript>([\s\S]*?)<\/noscript>/.exec(home)[1]);
const game = jsonLd(home)[0];
check('home JSON-LD names the game the answer names', answer.includes(game.name));
for (const sentence of game.description.split(/(?<=\.) /)) {
  check(`home JSON-LD sentence is in the answer: "${sentence.slice(0, 40)}..."`, answer.includes(sentence));
}
check('the home twin is the no-script answer, not the loader',
  twins.get('index.md').includes(game.description.split('. ')[0]) && !twins.get('index.md').includes('INITIALIZING'));
const landingGame = jsonLd(readFileSync(join(root, 'landing.html'), 'utf8'))[0];
check('home and landing describe one game', game['@id'] === landingGame['@id'] && game.url === landingGame.url);

/* IndexNow: one key file holding its own key, and the sitemap's pages. */
let ping = null;
check('the IndexNow key file holds its key', !throws(() => { ping = request(); }));
check('IndexNow is sent the sitemap\'s pages', ping && ping.urlList.join(' ') === pages.map((p) => p.url).join(' '));
check('IndexNow is told where the key is', ping && ping.keyLocation === `https://${ping.host}/${ping.key}.txt`);

console.log(`discovery-selftest: ${failures ? 'FAIL' : 'PASS'}`);
process.exit(failures ? 1 : 0);
