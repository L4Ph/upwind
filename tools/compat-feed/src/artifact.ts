/**
 * One shard's artifact as the deploy-tests workflow uploads it (`keep-results.ts`): its metadata, the
 * suites it was to run, each suite's kept result, and — on the runner's targets — the verdict it was
 * judged into. Artifacts are read as untrusted JSON; nothing here executes or trusts what it reads.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import {
  type ArtifactMetadata,
  isNodeLine,
  type KeptSuite,
  type NodeLine,
  parseKeptSuite,
  parseMetadata,
  parseVerdict,
  type Verdict,
} from './records.ts';

export interface Artifact {
  /** The artifact's name where the directory still carries it, else an empty string. */
  readonly name: string;
  readonly metadata: ArtifactMetadata;
  /** The Node.js the lane's applications were built and served under; a host is its own. */
  readonly node: NodeLine;
  /** The suites the shard was to run, in the order its listing names them. */
  readonly expected: readonly string[];
  /** Each expected suite that left a readable result. */
  readonly suites: ReadonlyMap<string, KeptSuite>;
  /** The verdict for this shard, where the target is judged. */
  readonly verdict: Verdict | undefined;
}

/** The suites a `run-tests.js --print-tests` listing names, one a line, as `results.ts` reads it. */
export function listedSuites(listing: string): string[] {
  return listing
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^test\/.+\.test\.[jt]sx?$/u.test(line));
}

function readJson(file: string, what: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(
      `${what} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

const METADATA_FILE = 'metadata.json';
const RUNNER_ARTIFACT =
  /^deploy-results-(\d+)-(\d+)-(cloudflare|node|host)(?:-node(24|26))?-(\d+)$/u;

/** The Node.js line an artifact's directory name carries, held to its metadata. */
function namedNodeOf(name: string, metadata: ArtifactMetadata): NodeLine | undefined {
  const named = RUNNER_ARTIFACT.exec(name);
  if (named === null) {
    return undefined;
  }
  const [, runId, attempt, target, node, shard] = named;
  if (
    Number(runId) !== metadata.run.id ||
    Number(attempt) !== metadata.run.attempt ||
    target !== metadata.target ||
    Number(shard) !== metadata.shard ||
    (node !== undefined && !isNodeLine(node))
  ) {
    throw new Error(`${name} does not name the artifact its metadata describes`);
  }
  return node;
}

function readSuites(
  directory: string,
  name: string,
  wanted: ReadonlySet<string>,
): Map<string, KeptSuite> {
  const suites = new Map<string, KeptSuite>();
  const resultsDirectory = path.join(directory, 'results');
  if (!existsSync(resultsDirectory)) {
    return suites;
  }
  const files = readdirSync(resultsDirectory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .toSorted((a, b) => a.localeCompare(b));
  for (const file of files) {
    const suitePath = file.slice(0, -'.json'.length).split(path.sep).join('/');
    if (!wanted.has(suitePath)) {
      continue;
    }
    try {
      const suite = parseKeptSuite(readJson(path.join(resultsDirectory, file), `${name}/${file}`));
      if (suite.path === suitePath) {
        suites.set(suitePath, suite);
      }
    } catch {
      // A result that cannot be read as Jest's is a suite that left no result, as `keep-results.ts` keeps it.
    }
  }
  return suites;
}

function readVerdictOf(
  directory: string,
  name: string,
  metadata: ArtifactMetadata,
): Verdict | undefined {
  const file = path.join(directory, 'verdict.json');
  if (!existsSync(file)) {
    return undefined;
  }
  const verdict = parseVerdict(readJson(file, `${name}/verdict.json`));
  if (
    verdict.target !== metadata.target ||
    verdict.next.version !== metadata.next.version ||
    verdict.next.commit !== metadata.next.commit
  ) {
    throw new Error(`${name}: verdict.json describes another target or Next.js release`);
  }
  return verdict;
}

function nodeOf(
  name: string,
  metadata: ArtifactMetadata,
  verdict: Verdict | undefined,
  namedNode: NodeLine | undefined,
): NodeLine {
  let node: NodeLine;
  if (metadata.target === 'host') {
    node = '24';
  } else if (verdict?.node !== undefined) {
    node = verdict.node;
  } else if (namedNode === undefined) {
    throw new Error(`${name}: cannot tell which Node.js line the lane ran under`);
  } else {
    node = namedNode;
  }
  if (namedNode !== undefined && namedNode !== node) {
    throw new Error(`${name}: verdict.json names Node.js ${node}, the artifact name ${namedNode}`);
  }
  return node;
}

/** Reads one artifact directory. Its name, where it is an artifact name, is held to its metadata. */
export function readArtifact(directory: string): Artifact {
  const name = path.basename(directory);
  const metadata = parseMetadata(
    readJson(path.join(directory, METADATA_FILE), `${name}/${METADATA_FILE}`),
  );
  const namedNode = namedNodeOf(name, metadata);
  const listingFile = path.join(directory, 'expected-tests.txt');
  const expected = existsSync(listingFile) ? listedSuites(readFileSync(listingFile, 'utf8')) : [];
  const suites = readSuites(directory, name, new Set(expected));
  const verdict = readVerdictOf(directory, name, metadata);
  return {
    name,
    metadata,
    node: nodeOf(name, metadata, verdict, namedNode),
    expected,
    suites,
    verdict,
  };
}

/** Every artifact directory under `root`, in name order; `root` itself where it is one artifact. */
export function artifactDirectories(root: string): string[] {
  if (existsSync(path.join(root, METADATA_FILE))) {
    return [root];
  }
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name))
    .filter((directory) => existsSync(path.join(directory, METADATA_FILE)))
    .toSorted((a, b) => a.localeCompare(b));
}

export function readArtifacts(root: string): Artifact[] {
  return artifactDirectories(root).map((directory) => readArtifact(directory));
}
