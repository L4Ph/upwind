import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { onTestFinished } from 'vitest';

export const REPOSITORY = 'arkorlab/upwind';
export const COMMIT = '975316f40fa35190800c810527eeeeba42f09310';
export const ADAPTER = 'a4631a7bd3d6bec67cebf32027b826fcdfb2cb93';
export const AT = '2026-12-20T21:00:00Z';

/** A temporary directory removed when the test that asked for it finishes. */
export function temporary(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'upwind-compat-site-'));
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}

export interface CaseInput {
  readonly status: string;
  readonly failure?: 'failing-test-passed' | 'other';
}

export interface KeptSuiteInput {
  readonly path: string;
  readonly status: string;
  readonly interrupted: boolean;
  readonly runtimeError: boolean;
  readonly cases: {
    readonly ancestorTitles: string[];
    readonly title: string;
    readonly fullName: string;
    readonly status: string;
    readonly failure?: 'failing-test-passed' | 'other';
  }[];
}

/** A kept suite as `keep-results.ts` writes it: `cases` maps a full name to its status. */
export function keptSuite(
  pathName: string,
  cases: Readonly<Record<string, CaseInput>>,
  extra: { status?: string; interrupted?: boolean; runtimeError?: boolean } = {},
): KeptSuiteInput {
  const entries = Object.entries(cases).map(([fullName, { status, failure }]) => {
    return {
      ancestorTitles: ['suite'],
      title: fullName,
      fullName,
      status,
      ...(failure !== undefined && { failure }),
    };
  });
  const failed = entries.some((entry) => entry.status === 'failed');
  return {
    path: pathName,
    status: extra.status ?? (failed ? 'failed' : 'passed'),
    interrupted: extra.interrupted ?? false,
    runtimeError: extra.runtimeError ?? false,
    cases: entries,
  };
}

export interface ArtifactInput {
  readonly name?: string;
  readonly runId?: number;
  readonly attempt?: number;
  readonly shard?: number;
  readonly shards?: number;
  readonly target?: 'cloudflare' | 'node' | 'host';
  readonly node?: '24' | '26';
  readonly population?: 'upstream' | 'skipped';
  readonly cache?: 'none' | 'hosted';
  readonly version?: string;
  readonly commit?: string;
  readonly adapterCommit?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly selection?: 'all' | string[];
  readonly expected?: readonly string[];
  readonly suites?: readonly KeptSuiteInput[];
  readonly verdict?: Record<string, unknown> | null;
}

function artifactName(input: ArtifactInput): string {
  if (input.name !== undefined) {
    return input.name;
  }
  const target = input.target ?? 'node';
  const runId = input.runId ?? 100;
  const attempt = input.attempt ?? 1;
  const shard = input.shard ?? 1;
  if (target === 'host') {
    return `deploy-results-${String(runId)}-${String(attempt)}-${String(shard)}`;
  }
  const node = input.node ?? '24';
  return `deploy-results-${String(runId)}-${String(attempt)}-${target}-node${node}-${String(shard)}`;
}

function metadataOf(input: ArtifactInput): Record<string, unknown> {
  const runId = input.runId ?? 100;
  const attempt = input.attempt ?? 1;
  const target = input.target ?? 'node';
  return {
    version: 1,
    target,
    cache: input.cache ?? 'none',
    next: { version: input.version ?? '16.5.3', commit: input.commit ?? COMMIT },
    adapterCommit: input.adapterCommit ?? ADAPTER,
    run: {
      id: runId,
      attempt,
      startedAt: input.startedAt ?? AT,
      finishedAt: input.finishedAt ?? '2026-12-20T21:05:00Z',
      selection: input.selection ?? 'all',
      shards: input.shards ?? 1,
    },
    shard: input.shard ?? 1,
    ...((input.population ?? 'upstream') !== 'upstream' && { population: input.population }),
  };
}

function writeSuites(directory: string, suites: readonly KeptSuiteInput[]): void {
  for (const entry of suites) {
    const file = path.join(directory, 'results', `${entry.path}.json`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(entry));
  }
}

/** Writes one shard artifact directory under `root` and returns its path. */
export function writeArtifact(root: string, input: ArtifactInput): string {
  const directory = path.join(root, artifactName(input));
  mkdirSync(path.join(directory, 'results'), { recursive: true });
  writeFileSync(path.join(directory, 'metadata.json'), JSON.stringify(metadataOf(input)));
  const suites = input.suites ?? [];
  const expected = input.expected ?? suites.map((entry) => entry.path);
  const listing = [
    'Running tests:',
    ...expected.map((entry) => `  ${entry}`),
    `total: ${String(expected.length)}`,
  ].join('\n');
  writeFileSync(path.join(directory, 'expected-tests.txt'), listing);
  writeSuites(directory, suites);
  if (input.verdict !== undefined && input.verdict !== null) {
    writeFileSync(path.join(directory, 'verdict.json'), JSON.stringify(input.verdict));
  }
  return directory;
}

export interface VerdictInput {
  readonly target?: 'cloudflare' | 'node';
  readonly node?: '24' | '26';
  readonly version?: string;
  readonly commit?: string;
  readonly listed: number;
  readonly missing?: readonly string[];
  readonly passed?: number;
  readonly gates?: number;
  readonly skipped?: number;
  readonly failed?: number;
  readonly reviewed?: { vercel?: number; upstream?: number; environment?: number };
  readonly unexplained?: readonly { suite: string; fullName?: string; why: string }[];
  readonly read?: readonly {
    suite: string;
    fullName: string;
    reading: 'deploy-gate' | 'vercel' | 'upstream' | 'environment';
  }[];
}

export function verdictOf(input: VerdictInput): Record<string, unknown> {
  return {
    version: 1,
    target: input.target ?? 'node',
    ...(input.node !== undefined && { node: input.node }),
    next: { version: input.version ?? '16.5.3', commit: input.commit ?? COMMIT },
    suites: { listed: input.listed, missing: input.missing ?? [] },
    cases: {
      passed: input.passed ?? 0,
      gates: input.gates ?? 0,
      skipped: input.skipped ?? 0,
      failed: input.failed ?? 0,
      reviewed: {
        vercel: input.reviewed?.vercel ?? 0,
        upstream: input.reviewed?.upstream ?? 0,
        environment: input.reviewed?.environment ?? 0,
      },
    },
    unexplained: input.unexplained ?? [],
    read: input.read ?? [],
    passedAnyway: [],
    shard: 1,
  };
}

/** A `workflow_run` event as GitHub sends it to the publishing workflow. */
export function eventOf(
  overrides: {
    event?: string;
    branch?: string;
    path?: string;
    repository?: string;
    headRepository?: string;
    id?: number;
    attempt?: number;
  } = {},
): Record<string, unknown> {
  const repository = overrides.repository ?? REPOSITORY;
  const id = overrides.id ?? 100;
  return {
    repository: { full_name: repository },
    workflow_run: {
      id,
      run_attempt: overrides.attempt ?? 1,
      path: overrides.path ?? '.github/workflows/deploy-tests.yaml',
      event: overrides.event ?? 'schedule',
      head_branch: overrides.branch ?? 'main',
      head_repository: { full_name: overrides.headRepository ?? repository },
      head_sha: ADAPTER,
      html_url: `https://github.com/${repository}/actions/runs/${String(id)}`,
      conclusion: 'success',
    },
  };
}
