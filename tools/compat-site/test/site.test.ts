import { describe, expect, it } from 'vitest';

import {
  type CacheMode,
  type Counts,
  type FeedIndex,
  type MeasurementSummary,
  type NodeLine,
  type Population,
  SCHEMA_VERSION,
  type SuiteReport,
  type Target,
} from '../src/contract.ts';
import { escapeHtml, formatNumber, renderSite, stableVersionOf, viewPath } from '../src/site.ts';
import { ADAPTER, AT, COMMIT } from './helpers.ts';

function counts(overrides: Partial<Counts['cases']> = {}): Counts {
  return {
    suites: { listed: 4, reported: 4, missing: 0, broken: 1 },
    cases: {
      passed: 7,
      gates: 1,
      reviewed: { vercel: 2, upstream: 1, environment: 0 },
      skipped: 4,
      failed: 1,
      ...overrides,
    },
  };
}

function measurement(
  overrides: {
    readonly runId?: string;
    readonly version?: string;
    readonly target?: Target;
    readonly node?: NodeLine;
    readonly population?: Population;
    readonly cache?: CacheMode;
    readonly judged?: boolean;
    readonly selection?: 'all' | readonly string[];
    readonly counts?: Counts;
    readonly missingShards?: readonly number[];
  } = {},
): MeasurementSummary {
  const runId = overrides.runId ?? '100';
  const version = overrides.version ?? '16.5.3';
  const target = overrides.target ?? 'cloudflare';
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
    selection: overrides.selection ?? 'all',
    shards: {
      expected: 64,
      present: 64 - (overrides.missingShards?.length ?? 0),
      missing: overrides.missingShards ?? [],
    },
    judged: overrides.judged ?? target !== 'host',
    counts: overrides.counts ?? counts(),
    runUrl: `https://github.com/arkorlab/upwind/actions/runs/${runId}`.replace(
      'https://github.com',
      'https://github.com',
    ),
  };
}

const SUITES: readonly SuiteReport[] = [
  {
    path: 'test/e2e/app-dir/a/a.test.ts',
    status: 'failed',
    broken: false,
    counts: { passed: 4, gates: 1, reviewed: 2, skipped: 1, failed: 0 },
    failures: [
      { fullName: 'a renders vercel headers', reading: 'vercel' },
      { fullName: 'a reads the build log', reading: 'vercel' },
    ],
  },
  {
    path: 'test/e2e/app-dir/b/b.test.ts',
    status: 'failed',
    broken: true,
    counts: { passed: 0, gates: 0, reviewed: 0, skipped: 0, failed: 1 },
    failures: [{ fullName: 'b fails', reading: 'failed' }],
  },
  {
    path: 'test/e2e/app-dir/c/c.test.ts',
    status: 'failed',
    broken: false,
    counts: { passed: 3, gates: 0, reviewed: 1, skipped: 0, failed: 0 },
    failures: [{ fullName: 'c upstream defect', reading: 'upstream' }],
  },
  {
    path: 'test/e2e/app-dir/d/d.test.ts',
    status: 'passed',
    broken: false,
    counts: { passed: 0, gates: 0, reviewed: 0, skipped: 3, failed: 0 },
    failures: [],
  },
];

function feedOf(measurements: readonly MeasurementSummary[]): {
  index: FeedIndex;
  details: Map<string, readonly SuiteReport[]>;
} {
  return {
    index: { schemaVersion: SCHEMA_VERSION, sequence: 1, publishedAt: AT, measurements },
    details: new Map(measurements.map((entry) => [entry.id, SUITES])),
  };
}

function render(measurements: readonly MeasurementSummary[]): Map<string, string> {
  const { index, details } = feedOf(measurements);
  return renderSite(index, details);
}

describe('the compatibility site', () => {
  it('renders the default measurement on the root page: passing, remaining and the breakdown', () => {
    const files = render([measurement()]);
    const html = files.get('index.html') ?? '';

    // 7 passed + 1 deploy gate = 8 of 12 cases that ran; 3 reviewed + 1 unexplained = 4 left.
    expect(html).toContain(
      '<span class="num">8</span> of <span class="num">12</span> Next.js deploy tests passing',
    );
    expect(html).toContain('<strong>4</strong> left for 100%');
    expect(html).toContain('<strong>66.7%</strong> passing');
    expect(html).toContain('aria-label="66.7 percent of the tests that ran are passing"');
    expect(html).toContain('style="width: 66.7%"');
    expect(files.has('style.css')).toBe(true);
    expect(files.has('favicon.svg')).toBe(true);
  });

  it('names the release, target, Node.js line, population and when it was measured', () => {
    const html = render([measurement()]).get('index.html') ?? '';

    expect(html).toContain('Next.js 16.5.3');
    expect(html).toContain('Cloudflare Workers');
    expect(html).toContain('Node.js 24');
    expect(html).toContain('upstream deploy manifest');
    expect(html).toContain('Measured 2026-12-20 21:20 UTC');
    expect(html).toContain('workflow run 100');
  });

  it('breaks the remaining cases down by reading and counts the suites', () => {
    const html = render([measurement()]).get('index.html') ?? '';

    expect(html).toContain('Vercel 2 · upstream 1 · environment 0');
    expect(html).toContain('4 of 4 suites left a result');
    expect(html).toContain('1 failed outside their cases');
    expect(html).toContain('1 failed · 2 reviewed · 1 with no cases run · 0 passed');
    expect(html).toContain('not accounted for by REVIEWED.md');
  });

  it('writes a page for every measurement, linked from the selectors', () => {
    const cloudflare = measurement();
    const node = measurement({ target: 'node' });
    const canary = measurement({ version: '16.6.0-canary.28', runId: '101' });
    const host = measurement({
      target: 'host',
      cache: 'hosted',
      judged: false,
      selection: ['test/e2e/a.test.ts'],
      runId: '102',
    });
    const files = render([cloudflare, node, canary, host]);
    const html = files.get('index.html') ?? '';

    expect(viewPath(cloudflare)).toBe('v/cloudflare/24/upstream/none/16.5.3/index.html');
    expect(files.has(viewPath(node))).toBe(true);
    expect(files.has(viewPath(canary))).toBe(true);
    expect(files.has(viewPath(host))).toBe(true);
    expect(html).toContain('href="v/node/24/upstream/none/16.5.3/index.html"');
    expect(html).toContain('href="v/cloudflare/24/upstream/none/16.6.0-canary.28/index.html"');
    expect(html).toContain('href="v/host/24/upstream/hosted/16.5.3/index.html"');
  });

  it('marks the current option, disables what was never measured, and links back at the right depth', () => {
    const cloudflare = measurement();
    const node = measurement({ target: 'node' });
    const host = measurement({ target: 'host', cache: 'hosted', judged: false, runId: '102' });
    const files = render([cloudflare, node, host]);
    const html = files.get('index.html') ?? '';

    expect(html).toContain(
      '<span class="option option--current" aria-current="true">Cloudflare Workers</span>',
    );
    // Node.js 26 has not been measured: it is shown, but not as a link.
    expect(html).toContain(
      '<span class="option option--unavailable" aria-disabled="true">26</span>',
    );

    const hostHtml = files.get(viewPath(host)) ?? '';

    expect(hostHtml).toContain('href="../../../../../../index.html"');
    expect(hostHtml).toContain('href="../../../../../../style.css"');
  });

  it('labels a host run as dispatched, partial and unjudged', () => {
    const host = measurement({
      target: 'host',
      cache: 'hosted',
      judged: false,
      selection: ['test/e2e/app-dir/use-cache/use-cache.test.ts'],
      counts: counts({
        reviewed: { vercel: 0, upstream: 0, environment: 0 },
        passed: 2,
        gates: 0,
        failed: 1,
        skipped: 0,
      }),
    });
    const html = render([host]).get('index.html') ?? '';

    expect(html).toContain('Arkor host');
    expect(html).toContain('hosted runtime cache');
    expect(html).toContain(
      'Host runs are dispatched by hand and are not judged against REVIEWED.md',
    );
    expect(html).toContain(
      'Partial run: this measurement selected 1 suite path rather than the whole deploy manifest.',
    );
    expect(html).toContain('Built with the host&#39;s runtime cache (hosted)');
  });

  it('marks a prerelease as a forecast and a skipped population as not the upstream manifest', () => {
    const canary = measurement({ version: '16.6.0-canary.28' });
    const skipped = measurement({ population: 'skipped', runId: '101' });
    const files = render([canary, skipped]);
    const canaryHtml = files.get(viewPath(canary)) ?? '';
    const skippedHtml = files.get(viewPath(skipped)) ?? '';

    expect(canaryHtml).toContain('<span class="pill pill--canary">canary · forecast</span>');
    expect(canaryHtml).toContain('REVIEWED.md holds readings for released versions only');
    expect(skippedHtml).toContain('<span class="pill pill--stable">supported release</span>');
    expect(skippedHtml).toContain('these counts are not the upstream manifest&#39;s');
  });

  it('warns when shards or suites left no result', () => {
    const incomplete = measurement({
      missingShards: [2, 5],
      counts: {
        suites: { listed: 4, reported: 2, missing: 2, broken: 0 },
        cases: {
          passed: 7,
          gates: 1,
          reviewed: { vercel: 2, upstream: 1, environment: 0 },
          skipped: 4,
          failed: 1,
        },
      },
    });
    const html = render([incomplete]).get('index.html') ?? '';

    expect(html).toContain('This run is incomplete: 2 shards of 64 left no artifact (2, 5).');
    expect(html).toContain('2 suites of 4 left no result.');
  });

  it('escapes everything it prints, so a test’s own names cannot become markup', () => {
    const evil: SuiteReport = {
      path: 'test/e2e/<script>alert(1)</script>/"quoted".test.ts',
      status: 'failed',
      broken: false,
      counts: { passed: 0, gates: 0, reviewed: 0, skipped: 0, failed: 1 },
      failures: [{ fullName: '<img src=x onerror="alert(2)"> & more', reading: 'failed' }],
    };
    const m = measurement();
    const files = renderSite(
      { schemaVersion: SCHEMA_VERSION, sequence: 1, publishedAt: AT, measurements: [m] },
      new Map([[m.id, [evil]]]),
    );
    const html = files.get('index.html') ?? '';

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(
      'test/e2e/&lt;script&gt;alert(1)&lt;/script&gt;/&quot;quoted&quot;.test.ts',
    );
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(2)&quot;&gt; &amp; more');
    expect(escapeHtml(`a & b < c > d " e ' f`)).toBe('a &amp; b &lt; c &gt; d &quot; e &#39; f');
  });

  it('renders an empty state rather than a number nobody measured', () => {
    const files = render([]);
    const html = files.get('index.html') ?? '';

    expect(html).toContain('No measurements have been published yet.');
    expect(html).not.toContain('deploy tests passing');
    expect(files.size).toBe(3);
  });

  it('refuses to render a measurement the feed names but has no detail for', () => {
    const m = measurement();

    expect(() => {
      return renderSite(
        { schemaVersion: SCHEMA_VERSION, sequence: 1, publishedAt: AT, measurements: [m] },
        new Map(),
      );
    }).toThrow('no detail file was read for it');
  });

  it('picks the newest stable release as the supported one, and falls back to what exists', () => {
    expect(
      stableVersionOf([
        measurement({ version: '16.2.0' }),
        measurement({ version: '16.5.3' }),
        measurement({ version: '16.6.0-canary.28' }),
      ]),
    ).toBe('16.5.3');
    expect(stableVersionOf([measurement({ version: '16.6.0-canary.28' })])).toBeUndefined();
    expect(formatNumber(12_345)).toBe('12,345');
  });
});
