/**
 * The published feed's shapes: one summary per measured lane in `index.json`, and a compact
 * per-suite record in `lanes/<id>.json.gz`. The deploy-tests records they are built from live in
 * `records.ts`.
 */

import {
  type CacheMode,
  type NodeLine,
  type Population,
  type Target,
  CACHE_MODES,
  NODE_LINES,
  POPULATIONS,
  TARGETS,
} from './records.ts';
import { timeOf } from './time.ts';
import {
  booleanOf,
  commitOf,
  integerOf,
  MAX_ID,
  MAX_PATH,
  MAX_PATHS,
  MAX_SHARDS,
  MAX_URL,
  nonNegativeOf,
  oneOf,
  recordOf,
  textOf,
  versionOf,
} from './validate.ts';

export const SCHEMA_VERSION = 1;
export const WORKFLOW = '.github/workflows/deploy-tests.yaml';
/** The ref spellings `workflow_run.path` takes for a run of the default branch. */
export const WORKFLOW_PATHS: ReadonlySet<string> = new Set([
  `${WORKFLOW}@main`,
  `${WORKFLOW}@refs/heads/main`,
  WORKFLOW,
]);
export const FEED_BRANCH = 'deploy-tests-results';
export const SITE_BRANCH = 'deploy-tests-site';
/** How many measurements the published index keeps at most. */
export const HISTORY_LIMIT = 200;

/** The counts a lane's headline and breakdown are drawn from. */
export interface Counts {
  readonly suites: {
    readonly listed: number;
    readonly reported: number;
    readonly missing: number;
    readonly broken: number;
  };
  readonly cases: {
    readonly passed: number;
    /** `test.failing` cases whose body completed: counted as passing. */
    readonly gates: number;
    /** Failures read as saying nothing against the adapter: still not passing, shown apart. */
    readonly reviewed: {
      readonly vercel: number;
      readonly upstream: number;
      readonly environment: number;
    };
    readonly skipped: number;
    /** Failures the reviewed record does not account for. */
    readonly failed: number;
  };
}

/** One published measurement: a lane of one workflow run. */
export interface MeasurementSummary {
  readonly id: string;
  readonly runId: string;
  readonly runAttempt: number;
  readonly target: Target;
  readonly node: NodeLine;
  readonly population: Population;
  readonly cache: CacheMode;
  readonly next: { readonly version: string; readonly commit: string };
  readonly adapterCommit: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly selection: 'all' | readonly string[];
  readonly shards: {
    readonly expected: number;
    readonly present: number;
    readonly missing: readonly number[];
  };
  /** Whether every shard present was judged against `REVIEWED.md`; never for a host run. */
  readonly judged: boolean;
  readonly counts: Counts;
  readonly runUrl: string;
}

/** A failing case, and how it read. */
export interface SuiteFailure {
  readonly fullName: string;
  readonly reading: 'failed' | 'vercel' | 'upstream' | 'environment';
}

/** One suite of a lane, as the site lists it. */
export interface SuiteReport {
  readonly path: string;
  readonly status: 'passed' | 'failed' | 'missing';
  /** The suite failed outside its cases, or its result could not be read. */
  readonly broken: boolean;
  readonly counts: {
    readonly passed: number;
    readonly gates: number;
    readonly reviewed: number;
    readonly skipped: number;
    readonly failed: number;
  };
  readonly failures: readonly SuiteFailure[];
}

/** `lanes/<id>.json.gz`: the per-suite record behind one measurement. */
export interface LaneDetail {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly suites: readonly SuiteReport[];
}

/** `index.json`: every retained measurement, in publication order. */
export interface FeedIndex {
  readonly schemaVersion: 1;
  readonly sequence: number;
  readonly publishedAt: string;
  readonly measurements: readonly MeasurementSummary[];
}

/** Whether a Next.js version is a prerelease: a canary, rc or beta, numbered as the next minor. */
export function isPrerelease(version: string): boolean {
  return version.includes('-');
}

function compareCore(coreA: string, coreB: string): number {
  const left = coreA.split('.').map(Number);
  const right = coreB.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

function compareIdentifier(leftId: string, rightId: string): number {
  const leftNumber = /^\d+$/u.test(leftId) ? Number(leftId) : undefined;
  const rightNumber = /^\d+$/u.test(rightId) ? Number(rightId) : undefined;
  if (leftNumber !== undefined && rightNumber !== undefined) {
    return leftNumber - rightNumber;
  }
  if (leftNumber !== undefined) {
    return -1;
  }
  if (rightNumber !== undefined) {
    return 1;
  }
  return leftId.localeCompare(rightId);
}

function comparePrerelease(preA: string, preB: string): number {
  // Prerelease identifiers compare numerically where both are numbers (`canary.10` after
  // `canary.9`), and a number sorts before an identifier that is not one.
  const idsA = preA.split('.');
  const idsB = preB.split('.');
  for (let index = 0; index < Math.max(idsA.length, idsB.length); index += 1) {
    const leftId = idsA[index];
    if (leftId === undefined) {
      return -1;
    }
    const rightId = idsB[index];
    if (rightId === undefined) {
      return 1;
    }
    if (leftId !== rightId) {
      return compareIdentifier(leftId, rightId);
    }
  }
  return 0;
}

/** Orders dotted version numbers, prerelease suffixes after their release, as semver orders them. */
export function compareVersions(a: string, b: string): number {
  const [coreA = '', preA = ''] = a.split('-', 2);
  const [coreB = '', preB = ''] = b.split('-', 2);
  const core = compareCore(coreA, coreB);
  if (core !== 0 || (preA === '' && preB === '')) {
    return core;
  }
  if (preA === '') {
    return 1;
  }
  if (preB === '') {
    return -1;
  }
  return comparePrerelease(preA, preB);
}

function countsOf(value: unknown, what: string): Counts {
  const read = recordOf(value, what);
  const suites = recordOf(read['suites'], `${what}.suites`);
  const cases = recordOf(read['cases'], `${what}.cases`);
  const reviewed = recordOf(cases['reviewed'], `${what}.cases.reviewed`);
  return {
    suites: {
      listed: nonNegativeOf(suites['listed'], `${what}.suites.listed`),
      reported: nonNegativeOf(suites['reported'], `${what}.suites.reported`),
      missing: nonNegativeOf(suites['missing'], `${what}.suites.missing`),
      broken: nonNegativeOf(suites['broken'], `${what}.suites.broken`),
    },
    cases: {
      passed: nonNegativeOf(cases['passed'], `${what}.cases.passed`),
      gates: nonNegativeOf(cases['gates'], `${what}.cases.gates`),
      reviewed: {
        vercel: nonNegativeOf(reviewed['vercel'], `${what}.cases.reviewed.vercel`),
        upstream: nonNegativeOf(reviewed['upstream'], `${what}.cases.reviewed.upstream`),
        environment: nonNegativeOf(reviewed['environment'], `${what}.cases.reviewed.environment`),
      },
      skipped: nonNegativeOf(cases['skipped'], `${what}.cases.skipped`),
      failed: nonNegativeOf(cases['failed'], `${what}.cases.failed`),
    },
  };
}

// eslint-disable-next-line sonarjs/function-return-type -- the feed schema names the union: all, or the selected paths.
function selectionOf(value: unknown): 'all' | readonly string[] {
  if (value === 'all') {
    return 'all';
  }
  if (Array.isArray(value) && value.length <= MAX_PATHS) {
    return value.map((entry) => textOf(entry, 'a selected path', MAX_PATH));
  }
  throw new TypeError('measurement.selection is neither all nor a list of paths');
}

function summaryOf(value: unknown): MeasurementSummary {
  const read = recordOf(value, 'a measurement');
  const next = recordOf(read['next'], 'measurement.next');
  const shards = recordOf(read['shards'], 'measurement.shards');
  if (!Array.isArray(shards['missing'])) {
    throw new TypeError('measurement.shards.missing is not a list');
  }
  const target = oneOf(read['target'], TARGETS, 'measurement.target');
  const node = oneOf(read['node'], NODE_LINES, 'measurement.node');
  const population = oneOf(read['population'], POPULATIONS, 'measurement.population');
  const cache = oneOf(read['cache'], CACHE_MODES, 'measurement.cache');
  const version = versionOf(next['version'], 'measurement.next.version');
  const runId = textOf(read['runId'], 'measurement.runId', MAX_ID);
  if (!/^\d+$/u.test(runId)) {
    throw new TypeError('measurement.runId is not a decimal run id');
  }
  const id = textOf(read['id'], 'measurement.id', MAX_ID);
  const runAttempt = integerOf(read['runAttempt'], 'measurement.runAttempt', 1);
  const expected = `${runId}-${String(runAttempt)}-${target}-${node}-${population}-${cache}-${version}`;
  if (id !== expected) {
    throw new TypeError(`measurement id ${id} does not name its lane (${expected})`);
  }
  const runUrl = textOf(read['runUrl'], 'measurement.runUrl', MAX_URL);
  if (
    !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+(?:\/attempts\/\d+)?$/u.test(
      runUrl,
    )
  ) {
    throw new TypeError('measurement.runUrl is not a GitHub Actions run URL');
  }
  return {
    id,
    runId,
    runAttempt,
    target,
    node,
    population,
    cache,
    next: { version, commit: commitOf(next['commit'], 'measurement.next.commit') },
    adapterCommit: commitOf(read['adapterCommit'], 'measurement.adapterCommit'),
    startedAt: timeOf(read['startedAt'], 'measurement.startedAt'),
    finishedAt: timeOf(read['finishedAt'], 'measurement.finishedAt'),
    selection: selectionOf(read['selection']),
    shards: {
      expected: integerOf(shards['expected'], 'measurement.shards.expected', 1, MAX_SHARDS),
      present: integerOf(shards['present'], 'measurement.shards.present', 0, MAX_SHARDS),
      missing: shards['missing'].map((entry) => integerOf(entry, 'a missing shard', 1, MAX_SHARDS)),
    },
    judged: booleanOf(read['judged'], 'measurement.judged'),
    counts: countsOf(read['counts'], 'measurement.counts'),
    runUrl,
  };
}

/** Validates `index.json` as `publish.ts` writes it. */
export function parseIndex(raw: unknown): FeedIndex {
  const read = recordOf(raw, 'the feed index');
  if (read['schemaVersion'] !== SCHEMA_VERSION) {
    throw new TypeError('the feed index has an unsupported schema');
  }
  const measurementsRaw = read['measurements'];
  if (!Array.isArray(measurementsRaw) || measurementsRaw.length > HISTORY_LIMIT) {
    throw new TypeError('the feed index measurements are not a bounded list');
  }
  const measurements = measurementsRaw.map((entry) => summaryOf(entry));
  const ids = new Set(measurements.map((measurement) => measurement.id));
  if (ids.size !== measurements.length) {
    throw new TypeError('the feed index names a measurement twice');
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    sequence: integerOf(read['sequence'], 'the feed sequence', 0),
    publishedAt: timeOf(read['publishedAt'], 'the feed publishedAt'),
    measurements,
  };
}

const FAILURE_READINGS = ['failed', 'vercel', 'upstream', 'environment'] as const;
const SUITE_STATUSES = ['passed', 'failed', 'missing'] as const;

function suiteReportOf(entry: unknown, id: string): SuiteReport {
  const suite = recordOf(entry, `a suite of ${id}`);
  const counts = recordOf(suite['counts'], 'suite counts');
  if (!Array.isArray(suite['failures'])) {
    throw new TypeError('suite failures are not a list');
  }
  return {
    path: textOf(suite['path'], 'a suite path', MAX_PATH),
    status: oneOf(suite['status'], SUITE_STATUSES, 'suite status'),
    broken: booleanOf(suite['broken'], 'suite broken flag'),
    counts: {
      passed: nonNegativeOf(counts['passed'], 'suite passed'),
      gates: nonNegativeOf(counts['gates'], 'suite gates'),
      reviewed: nonNegativeOf(counts['reviewed'], 'suite reviewed'),
      skipped: nonNegativeOf(counts['skipped'], 'suite skipped'),
      failed: nonNegativeOf(counts['failed'], 'suite failed'),
    },
    failures: suite['failures'].map((failure) => {
      const item = recordOf(failure, 'a suite failure');
      return {
        fullName: textOf(item['fullName'], 'a failing case name'),
        reading: oneOf(item['reading'], FAILURE_READINGS, 'a failure reading'),
      };
    }),
  };
}

/** Validates `lanes/<id>.json.gz`. */
export function parseLaneDetail(raw: unknown, id: string): LaneDetail {
  const read = recordOf(raw, `the detail of ${id}`);
  if (read['schemaVersion'] !== SCHEMA_VERSION || read['id'] !== id) {
    throw new TypeError(`the detail of ${id} names another schema or measurement`);
  }
  if (!Array.isArray(read['suites'])) {
    throw new TypeError(`the suites of ${id} are not a list`);
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    suites: read['suites'].map((entry) => suiteReportOf(entry, id)),
  };
}

export {
  type Reading,
  CACHE_MODES,
  NODE_LINES,
  POPULATIONS,
  TARGETS,
  type CacheMode,
  type NodeLine,
  type Population,
  type Target,
} from './records.ts';
