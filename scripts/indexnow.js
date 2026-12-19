/*
 * indexnow.js: after a deploy is live, tell IndexNow (Bing, Yandex and the
 * other engines that share it) that the sitemap's pages may have changed.
 *
 *     node scripts/indexnow.js <origin> <version>    (pages.yml, after deploy)
 *     node scripts/indexnow.js --dry-run              (print the request)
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
 * The key is public by design: IndexNow proves the site is ours by
 * fetching /<key>.txt, whose body is the key, from the site itself. So
 * the ping waits until the origin serves this deploy's version.json, then
 * reads the key file from the origin, and only then sends; an engine
 * told before the deploy is live would crawl the old pages. A bad answer
 * fails the step loudly; the deploy itself is already done by then.
 * version.json is asked for at a URL no cache has seen, because Pages
 * sends max-age=600 and its CDN would answer with the last deploy's.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitemapPages } from './site-dates.js';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const HOST = 'paraguayandronecombatsimulator.com';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const WAIT_TRIES = 60;
const WAIT_MS = 10_000;

export function keyFile() {
  const keys = readdirSync(root).filter((f) => /^[0-9a-f]{32}\.txt$/.test(f));
  if (keys.length !== 1) {
    throw new Error(`want one IndexNow key file at the root, found ${keys.length}`);
  }
  const key = keys[0].slice(0, -4);
  if (readFileSync(join(root, keys[0]), 'utf8').trim() !== key) {
    throw new Error(`${keys[0]} does not hold its own key`);
  }
  return key;
}

export function request() {
  const key = keyFile();
  const urlList = sitemapPages(readFileSync(join(root, 'sitemap.xml'), 'utf8')).map((p) => p.url);
  return { host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList };
}

async function waitForVersion(origin, version) {
  for (let i = 1; i <= WAIT_TRIES; i += 1) {
    try {
      const res = await fetch(`${origin}/version.json?indexnow=${Date.now()}`, { cache: 'no-store' });
      const live = res.ok ? (await res.json()).version : `HTTP ${res.status}`;
      if (live === version) {
        return;
      }
      console.log(`indexnow: ${origin} serves ${live}, waiting for ${version} (${i}/${WAIT_TRIES})`);
    } catch (e) {
      console.log(`indexnow: ${origin}/version.json: ${e.message} (${i}/${WAIT_TRIES})`);
    }
    await new Promise((r) => setTimeout(r, WAIT_MS));
  }
  throw new Error(`${origin} never served version ${version} in ${(WAIT_TRIES * WAIT_MS) / 60_000} minutes`);
}

async function main(origin, version) {
  const body = request();
  await waitForVersion(origin, version);
  const served = await fetch(`${origin}/${body.key}.txt?indexnow=${Date.now()}`, { cache: 'no-store' });
  const text = served.ok ? (await served.text()).trim() : '';
  if (text !== body.key) {
    throw new Error(`${origin}/${body.key}.txt answers HTTP ${served.status} without the key`);
  }
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  /* 200 and 202 both mean accepted. */
  if (res.status !== 200 && res.status !== 202) {
    throw new Error(`IndexNow answered HTTP ${res.status}: ${await res.text()}`);
  }
  console.log(`indexnow: ${body.urlList.length} URLs accepted (HTTP ${res.status})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--dry-run') {
    console.log(JSON.stringify(request(), null, 2));
  } else if (args.length !== 2) {
    console.error('usage: node scripts/indexnow.js <origin> <version> | --dry-run');
    process.exit(2);
  } else {
    main(args[0], args[1]).catch((e) => {
      console.error(`indexnow: ${e.message}`);
      process.exit(1);
    });
  }
}
