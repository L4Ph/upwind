import { describe, expect, it } from 'vitest';

import {
  type CacheMode,
  type FeedIndex,
  type MeasurementSummary,
  type NodeLine,
  parseIndex,
  type Population,
  type Target,
} from '../src/contract.ts';
import { appendMeasurements, detailPath, retainMeasurements } from '../src/feed.ts';
import { ADAPTER, AT, COMMIT } from './helpers.ts';

function summary(
  overrides: {
    readonly runId?: string;
    readonly version?: string;
    readonly target?: Target;
    readonly node?: NodeLine;
    readonly population?: Population;
    readonly cache?: CacheMode;
  } = {},
): MeasurementSummary {
  const runId = overrides.runId ?? '100';
  const version = overrides.version ?? '16.5.3';
  const target = overrides.target ?? 'node';
  const node = overrides.node ?? '24';
  const population = overrides.population ?? 'upstream';
  const cache = overrides.cache ?? 'none';
  return {
    id: `${runId}-1-${target}-${node}-${population}-${cache}-${version}`,
    runId,
    runAttempt: 1,
    target,
    node,
    population,
    cache,
    next: { version, commit: COMMIT },
    adapterCommit: ADAPTER,
    startedAt: AT,
    finishedAt: '2026-12-20T21:20:00Z',
    selection: 'all',
    shards: { expected: 64, present: 64, missing: [] },
    judged: true,
    counts: {
      suites: { listed: 2, reported: 2, missing: 0, broken: 0 },
      cases: {
        passed: 10,
        gates: 1,
        reviewed: { vercel: 2, upstream: 0, environment: 0 },
        skipped: 3,
        failed: 0,
      },
    },
    runUrl: `https://github.com/arkorlab/upwind/actions/runs/${runId}`,
  };
}

describe('the published feed index', () => {
  it('numbers publications and leaves a replayed run exactly as it was', () => {
    const first = appendMeasurements(undefined, [summary()], AT);

    expect(first.sequence).toBe(1);
    expect(first.publishedAt).toBe(AT);
    expect(appendMeasurements(first, [summary()], '2026-12-21T00:00:00Z')).toBe(first);

    const second = appendMeasurements(first, [summary({ runId: '101' })], '2026-12-21T00:00:00Z');

    expect(second.sequence).toBe(2);
    expect(second.measurements.map((measurement) => measurement.runId)).toStrictEqual(['101']);
  });

  it('adds several lanes of one run as one publication', () => {
    const added = [
      summary({ target: 'cloudflare' }),
      summary({ target: 'node' }),
      summary({ target: 'node', node: '26' }),
    ];

    const index = appendMeasurements(undefined, added, AT);

    expect(index.sequence).toBe(1);
    expect(index.measurements).toHaveLength(3);
    expect(parseIndex(index)).toStrictEqual(index);
  });

  it('replaces an older measurement of the same lane, and keeps other lanes', () => {
    const first = appendMeasurements(
      undefined,
      [summary({ runId: '100' }), summary({ runId: '100', node: '26' })],
      AT,
    );
    const second = appendMeasurements(first, [summary({ runId: '101' })], AT);

    expect(second.measurements.map((measurement) => measurement.id)).toStrictEqual([
      '100-1-node-26-upstream-none-16.5.3',
      '101-1-node-24-upstream-none-16.5.3',
    ]);
  });

  it('keeps an older supported release beside the newest stable, but not an older canary', () => {
    const first = appendMeasurements(
      undefined,
      [
        summary({ runId: '100', version: '16.2.0' }),
        summary({ runId: '100', version: '16.5.3' }),
        summary({ runId: '100', version: '16.6.0-canary.26' }),
        summary({ runId: '100', version: '16.6.0-canary.28' }),
      ],
      AT,
    );

    expect(
      first.measurements
        .map((measurement) => measurement.next.version)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual(['16.2.0', '16.5.3', '16.6.0-canary.28']);

    const next = appendMeasurements(
      first,
      [summary({ runId: '101', version: '16.6.0-canary.29' })],
      AT,
    );

    expect(
      next.measurements
        .map((measurement) => measurement.next.version)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual(['16.2.0', '16.5.3', '16.6.0-canary.29']);
  });

  it('orders versions as versions, not as strings', () => {
    const kept = retainMeasurements([
      summary({ version: '16.6.0-canary.9' }),
      summary({ version: '16.6.0-canary.10' }),
    ]);

    expect(kept.map((measurement) => measurement.next.version)).toStrictEqual(['16.6.0-canary.10']);
  });

  it('keeps a host lane apart from the runner lanes, and by cache mode', () => {
    const index = appendMeasurements(
      undefined,
      [
        summary({ target: 'node' }),
        summary({ target: 'host', cache: 'none' }),
        summary({ target: 'host', cache: 'hosted' }),
      ],
      AT,
    );

    expect(index.measurements).toHaveLength(3);
  });

  it('refuses an index with a duplicate measurement or one whose id does not name its lane', () => {
    const index: FeedIndex = appendMeasurements(undefined, [summary()], AT);

    expect(() =>
      parseIndex({ ...index, measurements: [...index.measurements, ...index.measurements] }),
    ).toThrow('names a measurement twice');
    expect(() =>
      parseIndex({ ...index, measurements: [{ ...index.measurements[0], id: 'something-else' }] }),
    ).toThrow('does not name its lane');
    expect(() => parseIndex({ ...index, schemaVersion: 2 })).toThrow('unsupported schema');
    expect(() => parseIndex({ ...index, sequence: -1 })).toThrow('not an integer');
  });

  it('keeps detail files gzipped, one per measurement', () => {
    expect(detailPath('100-1-node-24-upstream-none-16.5.3')).toBe(
      'lanes/100-1-node-24-upstream-none-16.5.3.json.gz',
    );
  });
});
