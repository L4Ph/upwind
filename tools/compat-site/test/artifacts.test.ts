import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { artifactDirectories, listedSuites, readArtifact, readArtifacts } from '../src/artifact.ts';
import { keptSuite, temporary, verdictOf, writeArtifact } from './helpers.ts';

const SUITE = 'test/e2e/app-dir/feed/feed.test.ts';
const OTHER = 'test/e2e/app-dir/other/other.test.ts';

function metadataFile(directory: string): string {
  return path.join(directory, 'metadata.json');
}

function patchMetadata(
  directory: string,
  patch: (metadata: Record<string, unknown>) => void,
): void {
  const metadata = JSON.parse(readFileSync(metadataFile(directory), 'utf8')) as Record<
    string,
    unknown
  >;
  patch(metadata);
  writeFileSync(metadataFile(directory), JSON.stringify(metadata));
}

describe('a shard artifact', () => {
  it('reads the suites its listing names and the results it kept for them', () => {
    const base = temporary();
    writeArtifact(base, {
      suites: [keptSuite(SUITE, { 'feed renders': { status: 'passed' } })],
      expected: [SUITE, OTHER],
    });

    const artifact = readArtifact(path.join(base, 'deploy-results-100-1-node-node24-1'));

    expect(artifact.metadata.target).toBe('node');
    expect(artifact.node).toBe('24');
    expect(artifact.expected).toStrictEqual([SUITE, OTHER]);
    expect([...artifact.suites.keys()]).toStrictEqual([SUITE]);
    expect(artifact.verdict).toBeUndefined();
  });

  it('takes the Node.js line from the artifact name when no verdict names it', () => {
    const base = temporary();
    writeArtifact(base, {
      node: '26',
      shard: 3,
      shards: 8,
      suites: [keptSuite(SUITE, { a: { status: 'passed' } })],
    });

    const artifact = readArtifact(path.join(base, 'deploy-results-100-1-node-node26-3'));

    expect(artifact.node).toBe('26');
    expect(artifact.metadata.shard).toBe(3);
  });

  it('takes it from the verdict when the artifact was unpacked without its name', () => {
    const base = temporary();
    const flat = path.join(base, 'deploy-artifacts');
    mkdirSync(flat);
    writeArtifact(flat, {
      name: '',
      node: '26',
      suites: [keptSuite(SUITE, { a: { status: 'passed' } })],
      verdict: verdictOf({ node: '26', listed: 1, passed: 1 }),
    });

    expect(readArtifact(flat).node).toBe('26');
  });

  it('refuses a runner artifact that names neither its Node.js line nor a verdict', () => {
    const base = temporary();
    const flat = path.join(base, 'deploy-artifacts');
    mkdirSync(flat);
    writeArtifact(flat, { name: '', suites: [keptSuite(SUITE, { a: { status: 'passed' } })] });

    expect(() => readArtifact(flat)).toThrow('cannot tell which Node.js line');
  });

  it('reads a host artifact, whose runs are dispatched with a selection and a cache mode', () => {
    const base = temporary();
    writeArtifact(base, {
      target: 'host',
      cache: 'hosted',
      selection: [SUITE],
      suites: [
        keptSuite(SUITE, { a: { status: 'passed' }, b: { status: 'failed', failure: 'other' } }),
      ],
    });

    const artifact = readArtifact(path.join(base, 'deploy-results-100-1-1'));

    expect(artifact.metadata.target).toBe('host');
    expect(artifact.metadata.cache).toBe('hosted');
    expect(artifact.metadata.run.selection).toStrictEqual([SUITE]);
    expect(artifact.node).toBe('24');
    expect(artifact.verdict).toBeUndefined();
  });

  it('refuses an artifact whose name disagrees with its metadata', () => {
    const base = temporary();
    writeArtifact(base, { shard: 1, suites: [] });
    const source = path.join(base, 'deploy-results-100-1-node-node24-1');
    const misnamed = path.join(base, 'deploy-results-100-1-node-node24-2');
    renameSync(source, misnamed);

    expect(() => readArtifact(misnamed)).toThrow(
      'does not name the artifact its metadata describes',
    );
  });

  it.each<[string, (metadata: Record<string, unknown>) => void]>([
    [
      'an unknown target',
      (metadata) => {
        metadata['target'] = 'vercel';
      },
    ],
    [
      'a commit that is not a SHA',
      (metadata) => {
        metadata['adapterCommit'] = 'main';
      },
    ],
    [
      'an unknown schema version',
      (metadata) => {
        metadata['version'] = 2;
      },
    ],
    [
      'a shard past its count',
      (metadata) => {
        metadata['shard'] = 9;
      },
    ],
    [
      'a selection that is not paths',
      (metadata) => {
        (metadata['run'] as Record<string, unknown>)['selection'] = [42];
      },
    ],
  ])('refuses metadata with %s', (_name, patch) => {
    const base = temporary();
    const directory = writeArtifact(base, { shards: 8, suites: [] });
    patchMetadata(directory, patch);

    expect(() => readArtifact(directory)).toThrow(TypeError);
  });

  it('refuses a Next.js version that is not a release number, so it can never become a path', () => {
    const base = temporary();
    const directory = writeArtifact(base, { suites: [] });
    patchMetadata(directory, (metadata) => {
      (metadata['next'] as Record<string, unknown>)['version'] = '../../elsewhere';
    });

    expect(() => readArtifact(directory)).toThrow('is not a Next.js version');
  });

  it('refuses metadata that is not JSON at all', () => {
    const base = temporary();
    const directory = writeArtifact(base, { suites: [] });
    writeFileSync(metadataFile(directory), '{nope');

    expect(() => readArtifact(directory)).toThrow('is not readable JSON');
  });

  it('refuses a verdict that describes another target or Next.js release', () => {
    const base = temporary();
    writeArtifact(base, {
      suites: [keptSuite(SUITE, { a: { status: 'passed' } })],
      verdict: verdictOf({ target: 'cloudflare', listed: 1, passed: 1 }),
    });

    const directory = path.join(base, 'deploy-results-100-1-node-node24-1');

    expect(() => readArtifact(directory)).toThrow('another target or Next.js release');
  });

  it('ignores a result it was not asked to run, and treats an unreadable one as no result', () => {
    const base = temporary();
    const directory = writeArtifact(base, {
      suites: [keptSuite(SUITE, { a: { status: 'passed' } })],
      expected: [SUITE],
    });
    const otherDirectory = path.join(directory, 'results', OTHER.slice(0, OTHER.lastIndexOf('/')));
    mkdirSync(otherDirectory, { recursive: true });
    writeFileSync(
      path.join(directory, 'results', `${OTHER}.json`),
      JSON.stringify(keptSuite(OTHER, { b: { status: 'passed' } })),
    );
    mkdirSync(path.join(directory, 'results', 'test/e2e/app-dir/broken'), { recursive: true });
    writeFileSync(
      path.join(directory, 'results', 'test/e2e/app-dir/broken/broken.test.ts.json'),
      '{not json',
    );

    const artifact = readArtifact(directory);

    expect([...artifact.suites.keys()]).toStrictEqual([SUITE]);
  });

  it('keeps the kept case names, statuses and failure kinds, and none of what a case said', () => {
    const base = temporary();
    const directory = writeArtifact(base, {
      suites: [
        keptSuite(SUITE, {
          'gate case': { status: 'failed', failure: 'failing-test-passed' },
          'plain failure': { status: 'failed', failure: 'other' },
          'not run': { status: 'pending' },
        }),
      ],
    });
    const file = path.join(directory, 'results', `${SUITE}.json`);
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { cases: Record<string, unknown>[] };
    kept.cases[0] = { ...kept.cases[0], failureMessages: ['secret https://app.test'] };
    writeFileSync(file, JSON.stringify(kept));

    const read = readArtifact(directory).suites.get(SUITE);

    expect(read?.cases).toStrictEqual([
      { fullName: 'gate case', status: 'failed', failure: 'failing-test-passed' },
      { fullName: 'plain failure', status: 'failed', failure: 'other' },
      { fullName: 'not run', status: 'pending' },
    ]);
    expect(JSON.stringify(read)).not.toContain('secret');
  });
});

describe('artifact directories', () => {
  it('lists the directories that hold an artifact, in name order', () => {
    const base = temporary();
    writeArtifact(base, { shard: 2, shards: 2, suites: [] });
    writeArtifact(base, { shard: 1, shards: 2, suites: [] });
    mkdirSync(path.join(base, 'notes'));

    expect(artifactDirectories(base).map((directory) => path.basename(directory))).toStrictEqual([
      'deploy-results-100-1-node-node24-1',
      'deploy-results-100-1-node-node24-2',
    ]);
  });

  it('treats a directory that is one artifact as that artifact', () => {
    const base = temporary();
    writeArtifact(base, { name: '', suites: [] });

    expect(artifactDirectories(base)).toStrictEqual([base]);
  });

  it('finds nothing in a directory that does not exist', () => {
    const missing = path.join(temporary(), 'missing');

    expect(artifactDirectories(missing)).toStrictEqual([]);
    expect(readArtifacts(missing)).toStrictEqual([]);
  });

  it('reads a listing the way Next.js prints it, paths with spaces included', () => {
    const template = 'test/e2e/test-template/{{ toFileName name }}/{{ toFileName name }}.test.ts';
    const padded = `  ${template}  `;
    const listing = [
      'Running tests:',
      `  ${SUITE}`,
      'warning: no timings',
      padded,
      'test/e2e/not-a-test.ts',
      '',
    ].join('\n');

    expect(listedSuites(listing)).toStrictEqual([SUITE, template]);
  });
});
