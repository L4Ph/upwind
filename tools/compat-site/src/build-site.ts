/**
 * Builds the static site from a checkout of the feed: `index.json` and the `lanes/` detail files it
 * names. The CLI writes every file of the site into `--out`, replacing what was there.
 *
 *   node tools/compat-site/src/build-site.ts --feed <feed-dir> --out <site-dir>
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

import {
  type FeedIndex,
  type LaneDetail,
  parseIndex,
  parseLaneDetail,
  type SuiteReport,
} from './contract.ts';
import { detailPath } from './feed.ts';
import { renderSite } from './site.ts';

export interface FeedSnapshot {
  readonly index: FeedIndex;
  readonly details: ReadonlyMap<string, readonly SuiteReport[]>;
}

/** Reads and validates the feed: its index, and the detail file of every measurement it names. */
export function readFeed(feedDirectory: string): FeedSnapshot {
  const indexFile = path.join(feedDirectory, 'index.json');
  if (!existsSync(indexFile)) {
    throw new Error(`no feed index at ${indexFile}`);
  }
  const index = parseIndex(JSON.parse(readFileSync(indexFile, 'utf8')) as unknown);
  const details = new Map<string, readonly SuiteReport[]>();
  for (const measurement of index.measurements) {
    const file = path.join(feedDirectory, detailPath(measurement.id));
    if (!existsSync(file)) {
      throw new Error(
        `the feed names ${measurement.id} but ${detailPath(measurement.id)} is missing`,
      );
    }
    let raw: unknown;
    try {
      raw = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as unknown;
    } catch (error) {
      throw new Error(
        `${detailPath(measurement.id)} is not gzipped JSON: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    const detail: LaneDetail = parseLaneDetail(raw, measurement.id);
    details.set(measurement.id, detail.suites);
  }
  return { index, details };
}

/** Renders every file of the site from the feed into `outDirectory`, replacing what was there. */
export function writeSite(feedDirectory: string, outDirectory: string): number {
  const snapshot = readFeed(feedDirectory);
  const files = renderSite(snapshot.index, snapshot.details);
  rmSync(outDirectory, { recursive: true, force: true });
  for (const [relative, content] of files) {
    const target = path.join(outDirectory, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return files.size;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      feed: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (values.feed === undefined || values.out === undefined) {
    throw new Error('build-site: --feed and --out are both required');
  }
  const count = writeSite(values.feed, values.out);
  console.log(`build-site: wrote ${String(count)} file(s) to ${values.out}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
