/**
 * The compatibility feed: the latest measurement of each lane, as `tools/compat-feed` publishes it on
 * the `deploy-tests-results` branch. The landing page reads it once, at build time — the section is
 * part of the prerendered page, so there is nothing to fetch in a reader's browser.
 *
 * `NEXT_PUBLIC_COMPAT_FEED_BASE` points a local build at another copy of the feed.
 */

export type CompatTarget = 'cloudflare' | 'node' | 'host';
export type CompatNode = '24' | '26';
export type CompatPopulation = 'upstream' | 'skipped';
export type CompatCache = 'none' | 'hosted';

export interface CompatCounts {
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

/** One measured lane: a target under a Node.js line, over a population, against one release. */
export interface CompatMeasurement {
  readonly id: string;
  readonly runId: string;
  readonly target: CompatTarget;
  readonly node: CompatNode;
  readonly population: CompatPopulation;
  readonly cache: CompatCache;
  readonly next: { readonly version: string; readonly commit: string };
  readonly adapterCommit: string;
  readonly finishedAt: string;
  readonly selection: 'all' | readonly string[];
  readonly shards: {
    readonly expected: number;
    readonly present: number;
    readonly missing: readonly number[];
  };
  readonly judged: boolean;
  readonly counts: CompatCounts;
  readonly runUrl: string;
}

export interface CompatFeed {
  readonly schemaVersion: 1;
  readonly sequence: number;
  readonly publishedAt: string;
  readonly measurements: readonly CompatMeasurement[];
}

const COMPAT_FEED_BASE =
  process.env['NEXT_PUBLIC_COMPAT_FEED_BASE'] ??
  'https://raw.githubusercontent.com/arkorlab/upwind/deploy-tests-results';

type Json = Record<string, unknown>;

function recordOf(value: unknown, what: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${what} is not an object`);
  }
  return value as Json;
}

function textOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${what} is not text`);
  }
  return value;
}

function wholeOf(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${what} is not a whole number`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new TypeError(`${what} is not one of ${allowed.join(', ')}`);
  }
  return value as T;
}

function countsOf(value: unknown): CompatCounts {
  const read = recordOf(value, 'counts');
  const suites = recordOf(read['suites'], 'counts.suites');
  const cases = recordOf(read['cases'], 'counts.cases');
  const reviewed = recordOf(cases['reviewed'], 'counts.cases.reviewed');
  return {
    suites: {
      listed: wholeOf(suites['listed'], 'suites.listed'),
      reported: wholeOf(suites['reported'], 'suites.reported'),
      missing: wholeOf(suites['missing'], 'suites.missing'),
      broken: wholeOf(suites['broken'], 'suites.broken'),
    },
    cases: {
      passed: wholeOf(cases['passed'], 'cases.passed'),
      gates: wholeOf(cases['gates'], 'cases.gates'),
      reviewed: {
        vercel: wholeOf(reviewed['vercel'], 'reviewed.vercel'),
        upstream: wholeOf(reviewed['upstream'], 'reviewed.upstream'),
        environment: wholeOf(reviewed['environment'], 'reviewed.environment'),
      },
      skipped: wholeOf(cases['skipped'], 'cases.skipped'),
      failed: wholeOf(cases['failed'], 'cases.failed'),
    },
  };
}

function measurementOf(value: unknown): CompatMeasurement {
  const read = recordOf(value, 'a measurement');
  const next = recordOf(read['next'], 'measurement.next');
  const shards = recordOf(read['shards'], 'measurement.shards');
  const selectionRaw = read['selection'];
  const selection =
    selectionRaw === 'all'
      ? 'all'
      : Array.isArray(selectionRaw) && selectionRaw.every((entry) => typeof entry === 'string')
        ? (selectionRaw as string[])
        : undefined;
  const missing = shards['missing'];
  if (selection === undefined || !Array.isArray(missing)) {
    throw new TypeError('a measurement is not in the shape the feed publishes');
  }
  return {
    id: textOf(read['id'], 'measurement.id'),
    runId: textOf(read['runId'], 'measurement.runId'),
    target: oneOf(read['target'], ['cloudflare', 'node', 'host'] as const, 'measurement.target'),
    node: oneOf(read['node'], ['24', '26'] as const, 'measurement.node'),
    population: oneOf(
      read['population'],
      ['upstream', 'skipped'] as const,
      'measurement.population',
    ),
    cache: oneOf(read['cache'], ['none', 'hosted'] as const, 'measurement.cache'),
    next: {
      version: textOf(next['version'], 'measurement.next.version'),
      commit: textOf(next['commit'], 'measurement.next.commit'),
    },
    adapterCommit: textOf(read['adapterCommit'], 'measurement.adapterCommit'),
    finishedAt: textOf(read['finishedAt'], 'measurement.finishedAt'),
    selection,
    shards: {
      expected: wholeOf(shards['expected'], 'shards.expected'),
      present: wholeOf(shards['present'], 'shards.present'),
      missing: missing as number[],
    },
    judged: read['judged'] === true,
    counts: countsOf(read['counts']),
    runUrl: textOf(read['runUrl'], 'measurement.runUrl'),
  };
}

export function parseCompatFeed(raw: unknown): CompatFeed {
  const read = recordOf(raw, 'the compatibility feed');
  if (read['schemaVersion'] !== 1 || !Array.isArray(read['measurements'])) {
    throw new TypeError('the compatibility feed is not in the shape this site reads');
  }
  return {
    schemaVersion: 1,
    sequence: wholeOf(read['sequence'], 'feed.sequence'),
    publishedAt: textOf(read['publishedAt'], 'feed.publishedAt'),
    measurements: read['measurements'].map((entry) => measurementOf(entry)),
  };
}

/**
 * The published feed, or `undefined` where there is none yet or it cannot be read: a build before the
 * first publication, or one without the network, still builds the page — without the section's numbers.
 */
export async function loadCompatFeed(): Promise<CompatFeed | undefined> {
  try {
    const response = await fetch(`${COMPAT_FEED_BASE.replace(/\/+$/u, '')}/index.json`, {
      cache: 'force-cache',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      return undefined;
    }
    return parseCompatFeed(await response.json());
  } catch {
    return undefined;
  }
}

export function isPrerelease(version: string): boolean {
  return version.includes('-');
}

/** Orders dotted version numbers as semver does: `canary.10` after `canary.9`. */
export function compareVersions(a: string, b: string): number {
  const [coreA = '', preA = ''] = a.split('-', 2);
  const [coreB = '', preB = ''] = b.split('-', 2);
  const left = coreA.split('.').map(Number);
  const right = coreB.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  if (preA === preB) return 0;
  if (preA === '') return 1;
  if (preB === '') return -1;
  const idsA = preA.split('.');
  const idsB = preB.split('.');
  for (let index = 0; index < Math.max(idsA.length, idsB.length); index += 1) {
    const leftId = idsA[index];
    const rightId = idsB[index];
    if (leftId === undefined) return -1;
    if (rightId === undefined) return 1;
    if (leftId === rightId) continue;
    const leftNumber = /^\d+$/u.test(leftId) ? Number(leftId) : undefined;
    const rightNumber = /^\d+$/u.test(rightId) ? Number(rightId) : undefined;
    if (leftNumber !== undefined && rightNumber !== undefined) return leftNumber - rightNumber;
    if (leftNumber !== undefined) return -1;
    if (rightNumber !== undefined) return 1;
    return leftId.localeCompare(rightId);
  }
  return 0;
}

/** The release the workflow pins as supported: the newest stable version in the feed. */
export function stableVersionOf(measurements: readonly CompatMeasurement[]): string | undefined {
  return measurements
    .map((measurement) => measurement.next.version)
    .filter((version) => !isPrerelease(version))
    .toSorted(compareVersions)
    .at(-1);
}

export interface CompatHeadline {
  readonly passing: number;
  readonly remaining: number;
  readonly ran: number;
  readonly percentText: string | null;
  readonly reviewedTotal: number;
}

/** Passing = cases passed + deploy gates; the denominator is every case that ran. */
export function headlineOf(counts: CompatCounts): CompatHeadline {
  const { cases } = counts;
  const reviewedTotal =
    cases.reviewed.vercel + cases.reviewed.upstream + cases.reviewed.environment;
  const passing = cases.passed + cases.gates;
  const remaining = reviewedTotal + cases.failed;
  const ran = passing + remaining;
  const percentText = ran === 0 ? null : ((passing / ran) * 100).toFixed(1);
  return { passing, remaining, ran, percentText, reviewedTotal };
}

/** Fills `{name}` placeholders in a dictionary sentence. */
export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/gu, (whole, name: string) => values[name] ?? whole);
}
