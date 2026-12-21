/**
 * The feed's publisher: the one job that holds a write token reads a completed `Deploy tests` run's
 * artifacts as data, aggregates them into lanes, appends them to the feed branch's index and detail
 * files, and — where a site directory is named — regenerates the static site from the feed.
 *
 *   node tools/compat-site/src/publish.ts --artifacts <dir> --feed <dir> [--site <dir>] [--event <file>]
 *
 * Only a completed scheduled or dispatched run of `main`, of this repository and not a fork, is
 * published: a pull request's run builds and serves code from wherever the pull request came from,
 * and its artifacts are not a measurement of this repository's adapter. The event is GitHub's; the
 * artifacts are untrusted JSON and are never executed.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

import { type Artifact, readArtifacts } from './artifact.ts';
import { writeSite } from './build-site.ts';
import { type FeedIndex, parseIndex, SCHEMA_VERSION, WORKFLOW_PATHS } from './contract.ts';
import { appendMeasurements, detailPath } from './feed.ts';
import { type Lane, mergeArtifacts } from './lane.ts';
import { nowIso } from './time.ts';
import { MAX_URL, recordOf, textOf } from './validate.ts';

export interface TrustedRun {
  readonly runId: string;
  readonly runAttempt: number;
  readonly repository: string;
  readonly runUrl: string;
}

interface RunFields {
  readonly id: number;
  readonly attempt: number;
  readonly runUrl: string;
}

function checkOrigin(
  event: Record<string, unknown>,
  run: Record<string, unknown>,
  expectedRepository: string,
): void {
  const repository = recordOf(event['repository'], 'event.repository');
  if (repository['full_name'] !== expectedRepository) {
    throw new Error(
      `the event belongs to ${String(repository['full_name'])}, not ${expectedRepository}`,
    );
  }
  const headRepository = recordOf(run['head_repository'], 'event.workflow_run.head_repository');
  if (headRepository['full_name'] !== expectedRepository) {
    throw new Error('a run from another repository or a fork does not publish this feed');
  }
  if (typeof run['path'] !== 'string' || !WORKFLOW_PATHS.has(run['path'])) {
    throw new Error('only runs of the Deploy tests workflow publish this feed');
  }
  if (run['event'] !== 'schedule' && run['event'] !== 'workflow_dispatch') {
    throw new Error(
      'only scheduled and dispatched runs publish this feed; a pull request never does',
    );
  }
  if (run['head_branch'] !== 'main') {
    throw new Error('only runs of main publish this feed');
  }
}

function positiveIntegerOf(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${what} is not a positive integer`);
  }
  return value;
}

function runFieldsOf(run: Record<string, unknown>, repository: string): RunFields {
  const id = positiveIntegerOf(run['id'], 'the workflow run id');
  const attempt = positiveIntegerOf(run['run_attempt'], 'the workflow run attempt');
  const runUrl = `https://github.com/${repository}/actions/runs/${String(id)}`;
  if (textOf(run['html_url'], 'event.workflow_run.html_url', MAX_URL) !== runUrl) {
    throw new Error('the workflow run URL does not name the repository and run id of the event');
  }
  return { id, attempt, runUrl };
}

/**
 * The run a `workflow_run` event describes, where it is one this feed publishes: a completed
 * `Deploy tests` run of `main` in this repository — scheduled, or dispatched by hand — and never a
 * pull request's, a fork's, or another workflow's.
 */
export function trustedRun(event: unknown, expectedRepository: string): TrustedRun {
  const read = recordOf(event, 'the event');
  const run = recordOf(read['workflow_run'], 'event.workflow_run');
  checkOrigin(read, run, expectedRepository);
  const fields = runFieldsOf(run, expectedRepository);
  return {
    runId: String(fields.id),
    runAttempt: fields.attempt,
    repository: expectedRepository,
    runUrl: fields.runUrl,
  };
}

export interface PublishOptions {
  readonly artifactsDirectory: string;
  readonly feedDirectory: string;
  readonly siteDirectory?: string;
  readonly event: unknown;
  readonly repository: string;
  readonly publishedAt: string;
}

export interface PublishResult {
  readonly changed: boolean;
  readonly measurements: number;
  readonly sequence: number;
  readonly siteFiles: number;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, undefined, 2)}\n`);
}

/** Detail files are gzipped: a lane is a few hundred kilobytes of JSON and tens of kilobytes gzipped. */
function writeDetail(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, gzipSync(`${JSON.stringify(value)}\n`, { level: 9 }));
}

function artifactsOfRun(directory: string, trusted: TrustedRun): Artifact[] {
  const artifacts = readArtifacts(directory);
  for (const artifact of artifacts) {
    const { run } = artifact.metadata;
    if (String(run.id) !== trusted.runId || run.attempt !== trusted.runAttempt) {
      throw new Error(
        `${artifact.name} belongs to run ${String(run.id)} attempt ${String(run.attempt)}, not ${trusted.runId} attempt ${String(trusted.runAttempt)}`,
      );
    }
  }
  return artifacts;
}

function previousIndexOf(feedDirectory: string): FeedIndex | undefined {
  const indexFile = path.join(feedDirectory, 'index.json');
  return existsSync(indexFile)
    ? parseIndex(JSON.parse(readFileSync(indexFile, 'utf8')) as unknown)
    : undefined;
}

/** Writes the detail file of every newly retained measurement, checks every retained one has its
 * file, and removes the detail files the index no longer names. */
function writeDetails(
  feedDirectory: string,
  lanes: readonly Lane[],
  previous: FeedIndex | undefined,
  next: FeedIndex,
): void {
  const retained = new Set(next.measurements.map((measurement) => measurement.id));
  const known = new Set(previous?.measurements.map((measurement) => measurement.id));
  for (const lane of lanes) {
    if (retained.has(lane.summary.id) && !known.has(lane.summary.id)) {
      writeDetail(path.join(feedDirectory, detailPath(lane.summary.id)), {
        schemaVersion: SCHEMA_VERSION,
        id: lane.summary.id,
        suites: lane.suites,
      });
    }
  }
  for (const measurement of next.measurements) {
    if (
      !known.has(measurement.id) &&
      !existsSync(path.join(feedDirectory, detailPath(measurement.id)))
    ) {
      throw new Error(`the feed retains ${measurement.id} but its detail was not written`);
    }
  }
  const lanesDirectory = path.join(feedDirectory, 'lanes');
  if (existsSync(lanesDirectory)) {
    for (const file of readdirSync(lanesDirectory)) {
      if (file.endsWith('.json.gz') && !retained.has(file.slice(0, -'.json.gz'.length))) {
        rmSync(path.join(lanesDirectory, file));
      }
    }
  }
}

/**
 * Publishes one trusted run's artifacts into the feed directory and, where asked, the site
 * directory. Replaying the same run leaves the feed as it was and returns `changed: false`.
 */
export function publishRun(options: PublishOptions): PublishResult {
  const trusted = trustedRun(options.event, options.repository);
  const artifacts = artifactsOfRun(options.artifactsDirectory, trusted);
  const previous = previousIndexOf(options.feedDirectory);
  if (artifacts.length === 0) {
    return { changed: false, measurements: 0, sequence: previous?.sequence ?? 0, siteFiles: 0 };
  }
  const lanes = mergeArtifacts(artifacts, {
    repositoryUrl: `https://github.com/${trusted.repository}`,
  });
  const next = appendMeasurements(
    previous,
    lanes.map((lane) => lane.summary),
    options.publishedAt,
  );
  const changed = next !== previous;
  if (changed) {
    writeDetails(options.feedDirectory, lanes, previous, next);
    writeJson(path.join(options.feedDirectory, 'index.json'), next);
  }
  let siteFiles = 0;
  if (options.siteDirectory !== undefined && next.measurements.length > 0) {
    siteFiles = writeSite(options.feedDirectory, options.siteDirectory);
  }
  return { changed, measurements: lanes.length, sequence: next.sequence, siteFiles };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      artifacts: { type: 'string' },
      feed: { type: 'string' },
      site: { type: 'string' },
      event: { type: 'string' },
      repository: { type: 'string' },
    },
  });
  const eventPath = values.event ?? process.env['GITHUB_EVENT_PATH'];
  const repository = values.repository ?? process.env['GITHUB_REPOSITORY'];
  if (
    eventPath === undefined ||
    repository === undefined ||
    values.artifacts === undefined ||
    values.feed === undefined
  ) {
    throw new Error(
      'publish: --artifacts, --feed, an event file and a repository are all required',
    );
  }
  const event: unknown = JSON.parse(readFileSync(eventPath, 'utf8'));
  const result = publishRun({
    artifactsDirectory: values.artifacts,
    feedDirectory: values.feed,
    ...(values.site !== undefined && { siteDirectory: values.site }),
    event,
    repository,
    publishedAt: nowIso(),
  });
  const output = process.env['GITHUB_OUTPUT'];
  if (output !== '' && output !== undefined) {
    const lines = [
      `changed=${String(result.changed)}`,
      `sequence=${String(result.sequence)}`,
      `measurements=${String(result.measurements)}`,
    ];
    appendFileSync(output, `${lines.join('\n')}\n`);
  }
  const feed = result.changed
    ? `feed now at sequence ${String(result.sequence)}`
    : 'feed unchanged';
  console.log(
    `publish: ${String(result.measurements)} measurement(s) from this run; ${feed}; ${String(result.siteFiles)} site file(s)`,
  );
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
