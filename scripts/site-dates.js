/*
 * site-dates.js: write each sitemap page's real last-change date into a
 * staged site, as the sitemap's <lastmod> and as the page's JSON-LD
 * dateModified.
 *
 *     node scripts/site-dates.js <staged site dir>    (pages.yml)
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
 * A date written by hand in the source goes stale the day the page next
 * changes, and the build time is not a change of the page at all. So the
 * date is read, never typed: a page that shows its own "Last changed" line
 * (privacy.html, terms.html, whose terms say that line is the date they
 * last changed) is dated by that line, so the JSON-LD agrees with the text
 * a reader sees; any other page by its file's last commit. The commit date
 * needs the history, so pages.yml checks out with fetch-depth 0, and a
 * shallow clone is refused: in one every file would read as the tip's date.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const ORIGIN = 'https://paraguayandronecombatsimulator.com';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/* The sitemap's page files, in its order: / is index.html. */
export function sitemapPages(sitemap) {
  return [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
    const url = m[1];
    if (!url.startsWith(`${ORIGIN}/`)) {
      throw new Error(`sitemap URL off the site: ${url}`);
    }
    const path = url.slice(ORIGIN.length + 1);
    return { url, file: path === '' ? 'index.html' : path };
  });
}

/* "Last changed 13 October 2026." as 2026-10-13, or null. */
export function shownDate(html) {
  const m = /<p class="updated">Last changed (\d{1,2}) ([A-Z][a-z]+) (\d{4})\.<\/p>/.exec(html);
  if (!m) {
    return null;
  }
  const month = MONTHS.indexOf(m[2]) + 1;
  if (month === 0) {
    throw new Error(`not a month: ${m[2]}`);
  }
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function commitDate(file) {
  const date = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: root, encoding: 'utf8' }).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`no commit date for ${file}`);
  }
  return date;
}

export function withDateModified(html, date, file) {
  const re = /("dateModified":\s*)"[^"]*"/g;
  const n = (html.match(re) || []).length;
  if (n !== 1) {
    throw new Error(`${file}: ${n} JSON-LD dateModified fields, want exactly 1`);
  }
  return html.replace(re, `$1"${date}"`);
}

export function withLastmod(sitemap, dates) {
  return sitemap.replace(/<url><loc>([^<]+)<\/loc>(?:<lastmod>[^<]*<\/lastmod>)?<\/url>/g, (all, url) => {
    if (!dates.has(url)) {
      throw new Error(`no date for ${url}`);
    }
    return `<url><loc>${url}</loc><lastmod>${dates.get(url)}</lastmod></url>`;
  });
}

/* Dates every sitemap page of a staged site in place. dateOf(file, html)
 * is the source of commit dates; the selftest passes its own. */
export function stampDates(siteDir, dateOf) {
  const sitemapPath = join(siteDir, 'sitemap.xml');
  const sitemap = readFileSync(sitemapPath, 'utf8');
  const dates = new Map();
  for (const { url, file } of sitemapPages(sitemap)) {
    const path = join(siteDir, file);
    const html = readFileSync(path, 'utf8');
    const date = shownDate(html) || dateOf(file);
    writeFileSync(path, withDateModified(html, date, file));
    dates.set(url, date);
  }
  writeFileSync(sitemapPath, withLastmod(sitemap, dates));
  return dates;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [siteDir] = process.argv.slice(2);
  if (!siteDir) {
    console.error('usage: node scripts/site-dates.js <staged site dir>');
    process.exit(2);
  }
  const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: root, encoding: 'utf8' }).trim();
  if (shallow !== 'false') {
    console.error('site-dates: a shallow clone dates every file by its tip; check out with fetch-depth 0');
    process.exit(1);
  }
  for (const [url, date] of stampDates(siteDir, commitDate)) {
    console.log(`${date} ${url}`);
  }
}
