/**
 * What a deploy-tests shard keeps, and what the runner's targets judge it into: `metadata.json` and
 * `results/<suite>.json` as `tools/deploy-tests/src/keep-results.ts` writes them, and `verdict.json`
 * as `judge-results.ts` writes it. All of it is untrusted JSON; these readers validate every field
 * and refuse what they do not recognize.
 */

import { timeOf } from './time.ts';
import {
  booleanOf,
  commitOf,
  integerOf,
  MAX_CASES,
  MAX_PATH,
  MAX_PATHS,
  MAX_SHARDS,
  MAX_STATUS,
  MAX_WHY,
  oneOf,
  recordOf,
  textOf,
  versionOf,
} from './validate.ts';

export type Target = 'cloudflare' | 'node' | 'host';
export type NodeLine = '24' | '26';
export type Population = 'upstream' | 'skipped';
export type CacheMode = 'none' | 'hosted';

export const TARGETS: readonly Target[] = ['cloudflare', 'node', 'host'];
export const NODE_LINES: readonly NodeLine[] = ['24', '26'];
export const POPULATIONS: readonly Population[] = ['upstream', 'skipped'];
export const CACHE_MODES: readonly CacheMode[] = ['none', 'hosted'];

/** Jest's statuses for a case that did not run, as `judge.ts` reads them. */
export const NOT_RUN: ReadonlySet<string> = new Set(['disabled', 'pending', 'skipped', 'todo']);

/** What `keep-results.ts` writes as `metadata.json` for one shard. */
export interface ArtifactMetadata {
  readonly target: Target;
  readonly cache: CacheMode;
  readonly next: { readonly version: string; readonly commit: string };
  readonly adapterCommit: string;
  readonly run: {
    readonly id: number;
    readonly attempt: number;
    readonly startedAt: string;
    readonly finishedAt: string;
    readonly selection: 'all' | readonly string[];
    readonly shards: number;
  };
  readonly shard: number;
  readonly population: Population;
}

/** One case as kept: its full name and Jest's status, and how a failure read where it was kept. */
export interface KeptCase {
  readonly fullName: string;
  readonly status: string;
  readonly failure?: 'failing-test-passed' | 'other';
}

/** One suite as kept. */
export interface KeptSuite {
  readonly path: string;
  readonly status: string;
  readonly interrupted: boolean;
  readonly runtimeError: boolean;
  readonly cases: readonly KeptCase[];
}

/** How a reviewed failure reads (`tools/deploy-tests/src/reviewed.ts`). */
export type Reading = 'deploy-gate' | 'vercel' | 'upstream' | 'environment';
export const READINGS: readonly Reading[] = ['deploy-gate', 'vercel', 'upstream', 'environment'];

/** What `judge-results.ts` writes as `verdict.json` for one shard of a runner target. */
export interface Verdict {
  readonly target: 'cloudflare' | 'node';
  readonly node?: NodeLine;
  readonly next: { readonly version: string; readonly commit: string };
  readonly suites: { readonly listed: number; readonly missing: readonly string[] };
  readonly cases: {
    readonly passed: number;
    readonly gates: number;
    readonly skipped: number;
    readonly failed: number;
    readonly reviewed: {
      readonly vercel: number;
      readonly upstream: number;
      readonly environment: number;
    };
  };
  readonly unexplained: readonly {
    readonly suite: string;
    readonly fullName?: string;
    readonly why: string;
  }[];
  readonly read: readonly {
    readonly suite: string;
    readonly fullName: string;
    readonly reading: Reading;
  }[];
}

export function isNodeLine(value: string): value is NodeLine {
  return value === '24' || value === '26';
}

// eslint-disable-next-line sonarjs/function-return-type -- the feed schema names the union: all, or the selected paths.
function selectionOf(value: unknown): 'all' | readonly string[] {
  if (value === 'all') {
    return 'all';
  }
  if (Array.isArray(value) && value.length <= MAX_PATHS) {
    return value.map((entry) => textOf(entry, 'a selected path', MAX_PATH));
  }
  throw new TypeError('selection is neither all nor a list of paths');
}

function releaseOf(value: unknown, what: string): { version: string; commit: string } {
  const next = recordOf(value, what);
  return {
    version: versionOf(next['version'], `${what}.version`),
    commit: commitOf(next['commit'], `${what}.commit`),
  };
}

/** Parses `metadata.json` as `keep-results.ts` writes it. */
export function parseMetadata(raw: unknown): ArtifactMetadata {
  const read = recordOf(raw, 'metadata');
  if (read['version'] !== 1) {
    throw new TypeError('metadata version is not 1');
  }
  const run = recordOf(read['run'], 'metadata.run');
  const shards = integerOf(run['shards'], 'metadata.run.shards', 1, MAX_SHARDS);
  return {
    target: oneOf(read['target'], TARGETS, 'metadata.target'),
    cache: oneOf(read['cache'], CACHE_MODES, 'metadata.cache'),
    next: releaseOf(read['next'], 'metadata.next'),
    adapterCommit: commitOf(read['adapterCommit'], 'metadata.adapterCommit'),
    run: {
      id: integerOf(run['id'], 'metadata.run.id', 1),
      attempt: integerOf(run['attempt'], 'metadata.run.attempt', 1),
      startedAt: timeOf(run['startedAt'], 'metadata.run.startedAt'),
      finishedAt: timeOf(run['finishedAt'], 'metadata.run.finishedAt'),
      selection: selectionOf(run['selection']),
      shards,
    },
    shard: integerOf(read['shard'], 'metadata.shard', 1, shards),
    population:
      read['population'] === undefined
        ? 'upstream'
        : oneOf(read['population'], POPULATIONS, 'metadata.population'),
  };
}

function keptCaseOf(value: unknown, suitePath: string): KeptCase {
  const kept = recordOf(value, `a case of ${suitePath}`);
  const failure = kept['failure'];
  if (failure !== undefined && failure !== 'failing-test-passed' && failure !== 'other') {
    throw new TypeError(`a failure of ${suitePath} is not a known failure kind`);
  }
  return {
    fullName: textOf(kept['fullName'], `a case name of ${suitePath}`),
    status: textOf(kept['status'], `a case status of ${suitePath}`, MAX_STATUS),
    ...(failure !== undefined && { failure }),
  };
}

/** Parses one suite as `keep-results.ts` writes `results/<suite>.json`. */
export function parseKeptSuite(raw: unknown): KeptSuite {
  const read = recordOf(raw, 'a kept suite');
  const suitePath = textOf(read['path'], 'a suite path', MAX_PATH);
  if (!/^test\/.+\.test\.[jt]sx?$/u.test(suitePath)) {
    throw new TypeError(`a suite path is not a Next.js test path: ${suitePath}`);
  }
  const cases = read['cases'];
  if (!Array.isArray(cases) || cases.length > MAX_CASES) {
    throw new TypeError(`the cases of ${suitePath} are not a bounded list`);
  }
  return {
    path: suitePath,
    status: textOf(read['status'], `the status of ${suitePath}`, MAX_STATUS),
    interrupted: booleanOf(read['interrupted'], `interrupted of ${suitePath}`),
    runtimeError: booleanOf(read['runtimeError'], `runtimeError of ${suitePath}`),
    cases: cases.map((entry) => keptCaseOf(entry, suitePath)),
  };
}

function verdictCasesOf(value: unknown): Verdict['cases'] {
  const cases = recordOf(value, 'verdict.cases');
  const reviewed = recordOf(cases['reviewed'], 'verdict.cases.reviewed');
  return {
    passed: integerOf(cases['passed'], 'verdict.cases.passed', 0),
    gates: integerOf(cases['gates'], 'verdict.cases.gates', 0),
    skipped: integerOf(cases['skipped'], 'verdict.cases.skipped', 0),
    failed: integerOf(cases['failed'], 'verdict.cases.failed', 0),
    reviewed: {
      vercel: integerOf(reviewed['vercel'], 'verdict.cases.reviewed.vercel', 0),
      upstream: integerOf(reviewed['upstream'], 'verdict.cases.reviewed.upstream', 0),
      environment: integerOf(reviewed['environment'], 'verdict.cases.reviewed.environment', 0),
    },
  };
}

function unexplainedOf(value: unknown): Verdict['unexplained'][number] {
  const item = recordOf(value, 'an unexplained failure');
  const fullName = item['fullName'];
  return {
    suite: textOf(item['suite'], 'an unexplained suite', MAX_PATH),
    ...(fullName !== undefined && { fullName: textOf(fullName, 'an unexplained case') }),
    why: textOf(item['why'], 'an unexplained reason', MAX_WHY),
  };
}

function reviewedOf(value: unknown): Verdict['read'][number] {
  const item = recordOf(value, 'a reviewed case');
  return {
    suite: textOf(item['suite'], 'a reviewed suite', MAX_PATH),
    fullName: textOf(item['fullName'], 'a reviewed case name'),
    reading: oneOf(item['reading'], READINGS, 'a reviewed reading'),
  };
}

function listOf(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${what} is not a list`);
  }
  return value;
}

/** Parses `verdict.json` as `judge-results.ts` writes it. */
export function parseVerdict(raw: unknown): Verdict {
  const read = recordOf(raw, 'verdict');
  if (read['version'] !== 1) {
    throw new TypeError('verdict version is not 1');
  }
  const nodeRaw = read['node'];
  let node: NodeLine | undefined;
  if (nodeRaw !== undefined) {
    if (typeof nodeRaw !== 'string' || !isNodeLine(nodeRaw)) {
      throw new TypeError('verdict.node is not a Node.js line');
    }
    node = nodeRaw;
  }
  const suites = recordOf(read['suites'], 'verdict.suites');
  return {
    target: oneOf(read['target'], ['cloudflare', 'node'] as const, 'verdict.target'),
    ...(node !== undefined && { node }),
    next: releaseOf(read['next'], 'verdict.next'),
    suites: {
      listed: integerOf(suites['listed'], 'verdict.suites.listed', 0),
      missing: listOf(suites['missing'], 'verdict.suites.missing').map((entry) =>
        textOf(entry, 'a missing suite', MAX_PATH),
      ),
    },
    cases: verdictCasesOf(read['cases']),
    unexplained: listOf(read['unexplained'], 'verdict.unexplained').map((entry) =>
      unexplainedOf(entry),
    ),
    read: listOf(read['read'], 'verdict.read').map((entry) => reviewedOf(entry)),
  };
}
