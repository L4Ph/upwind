import { describe, expect, it } from 'vitest';

import { readArtifacts } from '../src/artifact.ts';
import { mergeArtifacts } from '../src/lane.ts';
import { keptSuite, temporary, verdictOf, writeArtifact } from './helpers.ts';

const RUN = { repositoryUrl: 'https://github.com/arkorlab/upwind' };
const A = 'test/e2e/app-dir/a/a.test.ts';
const B = 'test/e2e/app-dir/b/b.test.ts';
const C = 'test/e2e/app-dir/c/c.test.ts';
const D = 'test/e2e/app-dir/d/d.test.ts';

function lanesOf(base: string) {
  return mergeArtifacts(readArtifacts(base), RUN);
}

describe('merging a run’s shards into lanes', () => {
  it('judges a runner lane by its verdicts, and keeps each suite’s failures and readings', () => {
    const base = temporary();
    writeArtifact(base, {
      shard: 1,
      shards: 2,
      startedAt: '2026-12-20T21:00:00Z',
      finishedAt: '2026-12-20T21:10:00Z',
      suites: [
        keptSuite(A, {
          a1: { status: 'passed' },
          a2: { status: 'failed', failure: 'other' },
          a3: { status: 'failed', failure: 'failing-test-passed' },
          a4: { status: 'pending' },
        }),
        keptSuite(B, { b1: { status: 'failed', failure: 'other' } }),
      ],
      verdict: verdictOf({
        listed: 2,
        passed: 1,
        gates: 1,
        skipped: 1,
        failed: 1,
        reviewed: { vercel: 1 },
        read: [
          { suite: A, fullName: 'a2', reading: 'vercel' },
          { suite: A, fullName: 'a3', reading: 'deploy-gate' },
        ],
        unexplained: [
          { suite: B, fullName: 'b1', why: 'not reviewed' },
          { suite: B, why: 'the suite failed outside its cases' },
        ],
      }),
    });
    writeArtifact(base, {
      shard: 2,
      shards: 2,
      startedAt: '2026-12-20T21:00:00Z',
      finishedAt: '2026-12-20T21:20:00Z',
      suites: [keptSuite(C, { c1: { status: 'passed' } })],
      expected: [C, D],
      verdict: verdictOf({ listed: 2, missing: [D], passed: 1 }),
    });

    const [lane] = lanesOf(base);

    expect(lane?.summary).toMatchObject({
      id: '100-1-node-24-upstream-none-16.5.3',
      target: 'node',
      node: '24',
      population: 'upstream',
      cache: 'none',
      judged: true,
      startedAt: '2026-12-20T21:00:00Z',
      finishedAt: '2026-12-20T21:20:00Z',
      shards: { expected: 2, present: 2, missing: [] },
      runUrl: 'https://github.com/arkorlab/upwind/actions/runs/100',
    });
    expect(lane?.summary.counts).toStrictEqual({
      suites: { listed: 4, reported: 3, missing: 1, broken: 1 },
      cases: {
        passed: 2,
        gates: 1,
        reviewed: { vercel: 1, upstream: 0, environment: 0 },
        skipped: 1,
        failed: 1,
      },
    });
    expect(lane?.suites).toStrictEqual([
      {
        path: A,
        status: 'failed',
        broken: false,
        counts: { passed: 1, gates: 1, reviewed: 1, skipped: 1, failed: 0 },
        failures: [{ fullName: 'a2', reading: 'vercel' }],
      },
      {
        path: B,
        status: 'failed',
        broken: true,
        counts: { passed: 0, gates: 0, reviewed: 0, skipped: 0, failed: 1 },
        failures: [{ fullName: 'b1', reading: 'failed' }],
      },
      {
        path: C,
        status: 'passed',
        broken: false,
        counts: { passed: 1, gates: 0, reviewed: 0, skipped: 0, failed: 0 },
        failures: [],
      },
      {
        path: D,
        status: 'missing',
        broken: false,
        counts: { passed: 0, gates: 0, reviewed: 0, skipped: 0, failed: 0 },
        failures: [],
      },
    ]);
  });

  it('counts a host lane from its kept cases, since no verdict judged it', () => {
    const base = temporary();
    writeArtifact(base, {
      target: 'host',
      cache: 'hosted',
      selection: [A, B, C],
      suites: [
        keptSuite(A, {
          p: { status: 'passed' },
          g: { status: 'failed', failure: 'failing-test-passed' },
          f: { status: 'failed', failure: 'other' },
          s: { status: 'skipped' },
        }),
        keptSuite(B, { s1: { status: 'pending' }, s2: { status: 'todo' } }, { status: 'skipped' }),
        keptSuite(C, { c1: { status: 'passed' } }, { runtimeError: true, status: 'failed' }),
      ],
    });

    const [lane] = lanesOf(base);

    expect(lane?.summary.judged).toBe(false);
    expect(lane?.summary.cache).toBe('hosted');
    expect(lane?.summary.selection).toStrictEqual([A, B, C]);
    expect(lane?.summary.counts).toStrictEqual({
      suites: { listed: 3, reported: 3, missing: 0, broken: 1 },
      cases: {
        passed: 2,
        gates: 1,
        reviewed: { vercel: 0, upstream: 0, environment: 0 },
        skipped: 3,
        failed: 1,
      },
    });
    expect(lane?.suites.map((entry) => [entry.path, entry.status, entry.broken])).toStrictEqual([
      [A, 'failed', false],
      // A suite whose cases were all skipped ran nothing and failed nothing.
      [B, 'passed', false],
      [C, 'failed', true],
    ]);
    expect(lane?.suites[0]?.failures).toStrictEqual([{ fullName: 'f', reading: 'failed' }]);
  });

  it('names the shards a lane is missing, and keeps the suites the others reported', () => {
    const base = temporary();
    for (const shard of [1, 3]) {
      writeArtifact(base, {
        shard,
        shards: 4,
        suites: [
          keptSuite(`${A.slice(0, -9)}-${String(shard)}.test.ts`, { a: { status: 'passed' } }),
        ],
        verdict: verdictOf({ listed: 1, passed: 1 }),
      });
    }

    const [lane] = lanesOf(base);

    expect(lane?.summary.shards).toStrictEqual({ expected: 4, present: 2, missing: [2, 4] });
    expect(lane?.suites).toHaveLength(2);
  });

  it('keeps separate lanes apart: target, Node.js, population, cache, release and adapter commit', () => {
    const base = temporary();
    const cases = [keptSuite(A, { a: { status: 'passed' } })];
    writeArtifact(base, {
      target: 'cloudflare',
      node: '24',
      suites: cases,
      verdict: verdictOf({ target: 'cloudflare', listed: 1, passed: 1 }),
    });
    writeArtifact(base, {
      target: 'cloudflare',
      node: '26',
      suites: cases,
      verdict: verdictOf({ target: 'cloudflare', node: '26', listed: 1, passed: 1 }),
    });
    writeArtifact(base, {
      target: 'node',
      node: '24',
      suites: cases,
      verdict: verdictOf({ target: 'node', listed: 1, passed: 1 }),
    });
    writeArtifact(base, { target: 'host', suites: cases });

    const lanes = lanesOf(base);

    expect(
      lanes.map((lane) => lane.summary.id).toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual([
      '100-1-cloudflare-24-upstream-none-16.5.3',
      '100-1-cloudflare-26-upstream-none-16.5.3',
      '100-1-host-24-upstream-none-16.5.3',
      '100-1-node-24-upstream-none-16.5.3',
    ]);
  });

  it('falls back to the kept cases when a runner lane has no verdict for every shard', () => {
    const base = temporary();
    writeArtifact(base, {
      shard: 1,
      shards: 2,
      suites: [keptSuite(A, { a: { status: 'passed' } })],
      verdict: verdictOf({ listed: 1, passed: 1 }),
    });
    writeArtifact(base, {
      shard: 2,
      shards: 2,
      suites: [keptSuite(B, { b: { status: 'failed', failure: 'other' } })],
    });

    const [lane] = lanesOf(base);

    expect(lane?.summary.judged).toBe(false);
    expect(lane?.summary.counts.cases.passed).toBe(1);
    expect(lane?.summary.counts.cases.failed).toBe(1);
  });

  it('refuses shards of one lane that disagree about the selection or the shard count', () => {
    const base = temporary();
    writeArtifact(base, {
      shard: 1,
      shards: 2,
      selection: [A],
      suites: [keptSuite(A, { a: { status: 'passed' } })],
    });
    writeArtifact(base, {
      shard: 2,
      shards: 2,
      selection: [B],
      suites: [keptSuite(B, { b: { status: 'passed' } })],
    });

    expect(() => lanesOf(base)).toThrow('disagree about the shards or the selection');
  });

  it('names the attempt in the run URL when a run was re-run', () => {
    const base = temporary();
    writeArtifact(base, {
      attempt: 2,
      suites: [keptSuite(A, { a: { status: 'passed' } })],
      verdict: verdictOf({ listed: 1, passed: 1 }),
    });

    const [lane] = lanesOf(base);

    expect(lane?.summary.runUrl).toBe(
      'https://github.com/arkorlab/upwind/actions/runs/100/attempts/2',
    );
    expect(lane?.summary.id).toBe('100-2-node-24-upstream-none-16.5.3');
  });
});
