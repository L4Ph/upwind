import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { readFeed } from '../src/build-site.ts';
import { parseIndex } from '../src/contract.ts';
import { publishRun, trustedRun } from '../src/publish.ts';
import { eventOf, REPOSITORY, keptSuite, temporary, verdictOf, writeArtifact } from './helpers.ts';

const A = 'test/e2e/app-dir/a/a.test.ts';
const PUBLISH = path.resolve(import.meta.dirname, '../src/publish.ts');
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');

function nodeArtifacts(base: string, runId: number, outcome: 'passed' | 'failed' = 'passed'): void {
  writeArtifact(base, {
    runId,
    shard: 1,
    shards: 1,
    suites: [
      keptSuite(A, {
        'a passes': { status: outcome, ...(outcome === 'failed' && { failure: 'other' as const }) },
      }),
    ],
    verdict: verdictOf(
      outcome === 'passed'
        ? { listed: 1, passed: 1 }
        : {
            listed: 1,
            failed: 1,
            unexplained: [{ suite: A, fullName: 'a passes', why: 'not reviewed' }],
          },
    ),
  });
}

describe('which runs may publish', () => {
  it.each(['schedule', 'workflow_dispatch'])(
    'accepts a %s run of main in this repository',
    (event) => {
      expect(trustedRun(eventOf({ event }), REPOSITORY)).toStrictEqual({
        runId: '100',
        runAttempt: 1,
        repository: REPOSITORY,
        runUrl: `https://github.com/${REPOSITORY}/actions/runs/100`,
      });
    },
  );

  it.each([
    '.github/workflows/deploy-tests.yaml@main',
    '.github/workflows/deploy-tests.yaml@refs/heads/main',
  ])('accepts the %s spelling of the workflow path', (workflowPath) => {
    expect(trustedRun(eventOf({ path: workflowPath }), REPOSITORY).runId).toBe('100');
  });

  it.each<[string, Record<string, unknown>]>([
    ['a pull request run', eventOf({ event: 'pull_request' })],
    ['a push run', eventOf({ event: 'push' })],
    ['a fork’s run', eventOf({ headRepository: 'someone/upwind' })],
    ['another repository', eventOf({ repository: 'someone/elsewhere' })],
    ['another workflow', eventOf({ path: '.github/workflows/ci.yaml' })],
    ['a feature branch', eventOf({ branch: 'feat/compat-site' })],
  ])('refuses %s', (_name, event) => {
    expect(() => trustedRun(event, REPOSITORY)).toThrow(Error);
  });

  it('refuses a run URL that does not name the repository and run', () => {
    const event = eventOf();
    (event['workflow_run'] as Record<string, unknown>)['html_url'] =
      'https://github.com/arkorlab/upwind/actions/runs/999';

    expect(() => trustedRun(event, REPOSITORY)).toThrow('does not name the repository and run id');
  });
});

describe('publishing a run', () => {
  it('writes the feed, the detail files and the site from the run’s artifacts', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);
    nodeArtifacts(artifacts, 100);
    writeArtifact(artifacts, {
      runId: 100,
      target: 'host',
      cache: 'hosted',
      selection: [A],
      suites: [keptSuite(A, { 'a passes': { status: 'passed' } })],
    });
    const feed = path.join(base, 'feed');
    const site = path.join(base, 'site');

    const result = publishRun({
      artifactsDirectory: artifacts,
      feedDirectory: feed,
      siteDirectory: site,
      event: eventOf({ id: 100 }),
      repository: REPOSITORY,
      publishedAt: '2026-12-20T22:00:00Z',
    });

    expect(result).toStrictEqual({ changed: true, measurements: 2, sequence: 1, siteFiles: 5 });

    const indexText = readFileSync(path.join(feed, 'index.json'), 'utf8');
    const index = parseIndex(JSON.parse(indexText) as unknown);

    expect(index.measurements.map((measurement) => measurement.id)).toStrictEqual([
      '100-1-host-24-upstream-hosted-16.5.3',
      '100-1-node-24-upstream-none-16.5.3',
    ]);
    expect(readdirSync(path.join(feed, 'lanes'))).toStrictEqual([
      '100-1-host-24-upstream-hosted-16.5.3.json.gz',
      '100-1-node-24-upstream-none-16.5.3.json.gz',
    ]);

    const details = readFeed(feed).details;

    expect(details.get('100-1-node-24-upstream-none-16.5.3')).toHaveLength(1);

    const html = readFileSync(path.join(site, 'index.html'), 'utf8');

    expect(html).toContain('1 of 1 Next.js deploy tests passing');
    expect(html).toContain('Cloudflare Workers');
  });

  it('leaves the feed alone when the same run is published again', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);
    nodeArtifacts(artifacts, 100);
    const feed = path.join(base, 'feed');
    const options = {
      artifactsDirectory: artifacts,
      feedDirectory: feed,
      siteDirectory: path.join(base, 'site'),
      event: eventOf({ id: 100 }),
      repository: REPOSITORY,
      publishedAt: '2026-12-20T22:00:00Z',
    };

    publishRun(options);
    const before = readFileSync(path.join(feed, 'index.json'), 'utf8');
    const replay = publishRun({ ...options, publishedAt: '2026-12-21T22:00:00Z' });

    expect(replay.changed).toBe(false);
    expect(replay.sequence).toBe(1);
    expect(readFileSync(path.join(feed, 'index.json'), 'utf8')).toBe(before);
  });

  it('replaces an older measurement of a lane and removes its detail file', () => {
    const base = temporary();
    const feed = path.join(base, 'feed');
    const site = path.join(base, 'site');
    for (const [runId, outcome] of [
      [100, 'passed'],
      [101, 'failed'],
    ] as const) {
      const artifacts = path.join(base, `artifacts-${String(runId)}`);
      mkdirSync(artifacts);
      nodeArtifacts(artifacts, runId, outcome);
      publishRun({
        artifactsDirectory: artifacts,
        feedDirectory: feed,
        siteDirectory: site,
        event: eventOf({ id: runId }),
        repository: REPOSITORY,
        publishedAt: '2026-12-20T22:00:00Z',
      });
    }

    const index = readFeed(feed).index;

    expect(index.sequence).toBe(2);
    expect(index.measurements.map((measurement) => measurement.runId)).toStrictEqual(['101']);
    expect(readdirSync(path.join(feed, 'lanes'))).toStrictEqual([
      '101-1-node-24-upstream-none-16.5.3.json.gz',
    ]);
    expect(readFileSync(path.join(site, 'index.html'), 'utf8')).toContain(
      '0 of 1 Next.js deploy tests passing',
    );
  });

  it('publishes nothing from a run that left no artifacts', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);

    const result = publishRun({
      artifactsDirectory: artifacts,
      feedDirectory: path.join(base, 'feed'),
      event: eventOf({ id: 100 }),
      repository: REPOSITORY,
      publishedAt: '2026-12-20T22:00:00Z',
    });

    expect(result).toStrictEqual({ changed: false, measurements: 0, sequence: 0, siteFiles: 0 });
    expect(existsSync(path.join(base, 'feed', 'index.json'))).toBe(false);
  });

  it('refuses an artifact that belongs to another run', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);
    nodeArtifacts(artifacts, 999);

    expect(() => {
      return publishRun({
        artifactsDirectory: artifacts,
        feedDirectory: path.join(base, 'feed'),
        event: eventOf({ id: 100 }),
        repository: REPOSITORY,
        publishedAt: '2026-12-20T22:00:00Z',
      });
    }).toThrow('belongs to run 999 attempt 1, not 100 attempt 1');
  });

  it('refuses to publish a pull request’s artifacts', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);
    nodeArtifacts(artifacts, 100);

    expect(() => {
      return publishRun({
        artifactsDirectory: artifacts,
        feedDirectory: path.join(base, 'feed'),
        event: eventOf({ id: 100, event: 'pull_request' }),
        repository: REPOSITORY,
        publishedAt: '2026-12-20T22:00:00Z',
      });
    }).toThrow('only scheduled and dispatched runs publish this feed');
  });
});

describe('the publisher’s command line', () => {
  it('reports what changed through GITHUB_OUTPUT', () => {
    const base = temporary();
    const artifacts = path.join(base, 'artifacts');
    mkdirSync(artifacts);
    nodeArtifacts(artifacts, 100);
    const event = path.join(base, 'event.json');
    writeFileSync(event, JSON.stringify(eventOf({ id: 100 })));
    const output = path.join(base, 'output.txt');
    writeFileSync(output, '');

    execFileSync(
      process.execPath,
      [
        PUBLISH,
        '--artifacts',
        artifacts,
        '--feed',
        path.join(base, 'feed'),
        '--site',
        path.join(base, 'site'),
        '--event',
        event,
        '--repository',
        REPOSITORY,
      ],
      { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output } },
    );

    expect(readFileSync(output, 'utf8')).toBe('changed=true\nsequence=1\nmeasurements=1\n');
    expect(existsSync(path.join(base, 'site', 'index.html'))).toBe(true);
  });

  it('exits non-zero for an event that may not publish', () => {
    const base = temporary();
    const event = path.join(base, 'event.json');
    writeFileSync(event, JSON.stringify(eventOf({ event: 'pull_request' })));

    expect(() => {
      return execFileSync(
        process.execPath,
        [
          PUBLISH,
          '--artifacts',
          base,
          '--feed',
          path.join(base, 'feed'),
          '--event',
          event,
          '--repository',
          REPOSITORY,
        ],
        { encoding: 'utf8', stdio: 'pipe' },
      );
    }).toThrow(/Command failed/u);
  });
});

describe('the publishing workflow', () => {
  const workflow = readFileSync(
    path.join(REPOSITORY_ROOT, '.github/workflows/deploy-tests-publish.yaml'),
    'utf8',
  );

  it('runs after a Deploy tests run of main completes, and never for a pull request', () => {
    expect(workflow).toContain('workflow_run:');
    expect(workflow).toContain('workflows: [Deploy tests]');
    expect(workflow).toContain('types: [completed]');
    expect(workflow).toContain('branches: [main]');
    expect(workflow).not.toMatch(/^\s{2}pull_request:/mu);
  });

  it('runs trusted main code with the least it needs, and checks where the run came from', () => {
    expect(workflow).toContain('permissions: {}');
    expect(workflow).toContain('actions: read');
    expect(workflow).toContain('contents: write');
    expect(workflow).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
    expect(workflow).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(workflow).toContain("github.event.workflow_run.event == 'schedule'");
    expect(workflow).toContain("github.event.workflow_run.event == 'workflow_dispatch'");
    expect(workflow).toContain('ref: main');
  });

  it('reads that attempt’s artifacts as data and never checks out the run’s head', () => {
    expect(workflow).toContain('run-id:');
    expect(workflow).toContain('github.event.workflow_run.id');
    expect(workflow).toContain('node tools/compat-site/src/publish.ts');
    expect(workflow).not.toContain('github.event.workflow_run.head_sha');
  });
});
