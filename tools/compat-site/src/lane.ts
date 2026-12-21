/**
 * Merges the shard artifacts of one workflow run into its lanes: a target under a Node.js line,
 * over a population of suites, against one Next.js release and one adapter commit. Each lane
 * becomes a summary for the feed's index and a per-suite record for the site's test list.
 *
 * The runner's targets are judged where they ran (`verdict.json`): the verdict is what says which
 * failures `REVIEWED.md` accounts for, and its counts are the lane's counts. A host run is not
 * judged — it keeps no verdict — so its counts come straight from the kept cases, and every failure
 * is one the reviewed record does not account for.
 */

import type { Artifact } from './artifact.ts';
import {
  type Counts,
  type LaneDetail,
  type MeasurementSummary,
  SCHEMA_VERSION,
  type SuiteFailure,
  type SuiteReport,
} from './contract.ts';
import { type KeptCase, type KeptSuite, NOT_RUN, type Reading, type Verdict } from './records.ts';

export interface Lane {
  readonly summary: MeasurementSummary;
  readonly suites: readonly SuiteReport[];
}

export interface RunIdentity {
  /** `https://github.com/<owner>/<repo>`: the repository whose run the artifacts belong to. */
  readonly repositoryUrl: string;
}

function laneKey(artifact: Artifact): string {
  const { metadata, node } = artifact;
  return [
    metadata.run.id,
    metadata.run.attempt,
    metadata.target,
    node,
    metadata.population,
    metadata.cache,
    metadata.next.version,
    metadata.next.commit,
    metadata.adapterCommit,
  ].join('|');
}

function caseKey(suite: string, fullName: string): string {
  return `${suite}\0${fullName}`;
}

interface Overlay {
  readonly reads: ReadonlyMap<string, Reading>;
  readonly unexplainedSuites: ReadonlySet<string>;
}

function overlayOf(verdicts: readonly Verdict[]): Overlay {
  const reads = new Map<string, Reading>();
  const unexplainedSuites = new Set<string>();
  for (const verdict of verdicts) {
    for (const read of verdict.read) {
      reads.set(caseKey(read.suite, read.fullName), read.reading);
    }
    for (const entry of verdict.unexplained) {
      if (entry.fullName === undefined) {
        unexplainedSuites.add(entry.suite);
      }
    }
  }
  return { reads, unexplainedSuites };
}

interface SuiteTally {
  passed: number;
  gates: number;
  reviewed: number;
  skipped: number;
  failed: number;
  readonly failures: SuiteFailure[];
}

function classifyUnjudged(entry: KeptCase, tally: SuiteTally): void {
  if (entry.status === 'failed' && entry.failure === 'failing-test-passed') {
    tally.gates += 1;
    return;
  }
  tally.failed += 1;
  tally.failures.push({ fullName: entry.fullName, reading: 'failed' });
}

function classifyJudged(
  suitePath: string,
  entry: KeptCase,
  overlay: Overlay,
  tally: SuiteTally,
): void {
  const reading = overlay.reads.get(caseKey(suitePath, entry.fullName));
  if (reading === 'deploy-gate' && entry.failure === 'failing-test-passed') {
    tally.gates += 1;
    return;
  }
  if (reading !== undefined && reading !== 'deploy-gate') {
    tally.reviewed += 1;
    tally.failures.push({ fullName: entry.fullName, reading });
    return;
  }
  tally.failed += 1;
  tally.failures.push({ fullName: entry.fullName, reading: 'failed' });
}

interface Classifier {
  readonly suitePath: string;
  readonly judged: boolean;
  readonly overlay: Overlay;
  readonly tally: SuiteTally;
}

function classifyCase(classifier: Classifier, entry: KeptCase): void {
  const { tally } = classifier;
  if (entry.status === 'passed') {
    tally.passed += 1;
  } else if (NOT_RUN.has(entry.status)) {
    tally.skipped += 1;
  } else if (classifier.judged) {
    classifyJudged(classifier.suitePath, entry, classifier.overlay, tally);
  } else {
    classifyUnjudged(entry, tally);
  }
}

/** A suite that failed outside its cases, where no verdict said so. */
function failedOutsideCases(suite: KeptSuite): boolean {
  return (
    suite.interrupted ||
    suite.runtimeError ||
    (suite.status === 'failed' && suite.cases.every((entry) => entry.status !== 'failed'))
  );
}

/** One suite's counts and failing cases, classified against the verdict where there is one. */
function reportOf(
  suitePath: string,
  suite: KeptSuite | undefined,
  judged: boolean,
  overlay: Overlay,
): SuiteReport {
  if (suite === undefined) {
    return {
      path: suitePath,
      status: 'missing',
      broken: false,
      counts: { passed: 0, gates: 0, reviewed: 0, skipped: 0, failed: 0 },
      failures: [],
    };
  }
  const tally: SuiteTally = {
    passed: 0,
    gates: 0,
    reviewed: 0,
    skipped: 0,
    failed: 0,
    failures: [],
  };
  const classifier: Classifier = { suitePath, judged, overlay, tally };
  for (const entry of suite.cases) {
    classifyCase(classifier, entry);
  }
  const broken = judged ? overlay.unexplainedSuites.has(suitePath) : failedOutsideCases(suite);
  // Jest reports a suite whose cases were all skipped as `skipped`, not `passed`; it failed nothing.
  const status = broken || suite.status === 'failed' ? 'failed' : 'passed';
  return {
    path: suitePath,
    status,
    broken,
    counts: {
      passed: tally.passed,
      gates: tally.gates,
      reviewed: tally.reviewed,
      skipped: tally.skipped,
      failed: tally.failed,
    },
    failures: tally.failures,
  };
}

interface Tally {
  suites: { listed: number; reported: number; missing: number; broken: number };
  cases: {
    passed: number;
    gates: number;
    reviewed: { vercel: number; upstream: number; environment: number };
    skipped: number;
    failed: number;
  };
}

function emptyTally(): Tally {
  return {
    suites: { listed: 0, reported: 0, missing: 0, broken: 0 },
    cases: {
      passed: 0,
      gates: 0,
      reviewed: { vercel: 0, upstream: 0, environment: 0 },
      skipped: 0,
      failed: 0,
    },
  };
}

/** What the kept suites come to where no verdict judged them, as a host run is. */
function sumReports(reports: readonly SuiteReport[]): Counts {
  const tally = emptyTally();
  tally.suites.listed = reports.length;
  for (const report of reports) {
    if (report.status === 'missing') {
      tally.suites.missing += 1;
    } else {
      tally.suites.reported += 1;
    }
    if (report.broken) {
      tally.suites.broken += 1;
    }
    tally.cases.passed += report.counts.passed;
    tally.cases.gates += report.counts.gates;
    tally.cases.skipped += report.counts.skipped;
    tally.cases.failed += report.counts.failed;
    for (const failure of report.failures) {
      if (failure.reading !== 'failed') {
        tally.cases.reviewed[failure.reading] += 1;
      }
    }
  }
  return tally;
}

/** What the shards' verdicts came to: the counts the runner's targets are judged by. */
function verdictCounts(verdicts: readonly Verdict[]): Counts {
  const tally = emptyTally();
  for (const verdict of verdicts) {
    tally.suites.listed += verdict.suites.listed;
    tally.suites.missing += verdict.suites.missing.length;
    tally.suites.reported += verdict.suites.listed - verdict.suites.missing.length;
    tally.suites.broken += verdict.unexplained.filter(
      (entry) => entry.fullName === undefined,
    ).length;
    tally.cases.passed += verdict.cases.passed;
    tally.cases.gates += verdict.cases.gates;
    tally.cases.skipped += verdict.cases.skipped;
    tally.cases.failed += verdict.cases.failed;
    tally.cases.reviewed.vercel += verdict.cases.reviewed.vercel;
    tally.cases.reviewed.upstream += verdict.cases.reviewed.upstream;
    tally.cases.reviewed.environment += verdict.cases.reviewed.environment;
  }
  return tally;
}

interface Group {
  readonly first: Artifact;
  readonly artifacts: Artifact[];
}

/** Groups the artifacts of a run by lane, in shard order within each lane. */
export function mergeArtifacts(artifacts: readonly Artifact[], run: RunIdentity): Lane[] {
  const groups = new Map<string, Group>();
  for (const artifact of artifacts) {
    const key = laneKey(artifact);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { first: artifact, artifacts: [artifact] });
    } else {
      group.artifacts.push(artifact);
    }
  }
  return [...groups.values()].map((group) => mergeLane(group.first, group.artifacts, run));
}

function checkAgreement(ordered: readonly Artifact[], first: Artifact): void {
  const { metadata } = first;
  for (const artifact of ordered) {
    if (
      artifact.metadata.run.shards !== metadata.run.shards ||
      JSON.stringify(artifact.metadata.run.selection) !== JSON.stringify(metadata.run.selection)
    ) {
      throw new Error(
        `artifacts of run ${String(metadata.run.id)} lane ${metadata.target}/${first.node} disagree about the shards or the selection`,
      );
    }
  }
}

function missingShards(expected: number, present: readonly number[]): number[] {
  const missing: number[] = [];
  for (let shard = 1; shard <= expected; shard += 1) {
    if (!present.includes(shard)) {
      missing.push(shard);
    }
  }
  return missing;
}

interface Collected {
  readonly expected: string[];
  readonly suites: Map<string, KeptSuite>;
  readonly verdicts: Verdict[];
}

function collect(ordered: readonly Artifact[]): Collected {
  const expected: string[] = [];
  const seen = new Set<string>();
  const suites = new Map<string, KeptSuite>();
  const verdicts: Verdict[] = [];
  for (const artifact of ordered) {
    for (const suite of artifact.expected) {
      if (!seen.has(suite)) {
        seen.add(suite);
        expected.push(suite);
      }
    }
    for (const [suitePath, suite] of artifact.suites) {
      if (!suites.has(suitePath)) {
        suites.set(suitePath, suite);
      }
    }
    if (artifact.verdict !== undefined) {
      verdicts.push(artifact.verdict);
    }
  }
  return { expected, suites, verdicts };
}

function mergeLane(first: Artifact, artifacts: readonly Artifact[], run: RunIdentity): Lane {
  const { metadata, node } = first;
  const ordered = artifacts.toSorted((a, b) => a.metadata.shard - b.metadata.shard);
  checkAgreement(ordered, first);
  const present = ordered.map((artifact) => artifact.metadata.shard);
  const { expected, suites, verdicts } = collect(ordered);
  const judged =
    metadata.target !== 'host' && verdicts.length === ordered.length && ordered.length > 0;
  const overlay = overlayOf(verdicts);
  const reports = expected.map((suitePath) =>
    reportOf(suitePath, suites.get(suitePath), judged, overlay),
  );

  const times = (pick: (artifact: Artifact) => string): string[] =>
    ordered.map((artifact) => pick(artifact)).toSorted((a, b) => a.localeCompare(b));
  const runId = String(metadata.run.id);
  const attempt = metadata.run.attempt;
  const id = `${runId}-${String(attempt)}-${metadata.target}-${node}-${metadata.population}-${metadata.cache}-${metadata.next.version}`;
  const runUrl =
    attempt > 1
      ? `${run.repositoryUrl}/actions/runs/${runId}/attempts/${String(attempt)}`
      : `${run.repositoryUrl}/actions/runs/${runId}`;
  const summary: MeasurementSummary = {
    id,
    runId,
    runAttempt: attempt,
    target: metadata.target,
    node,
    population: metadata.population,
    cache: metadata.cache,
    next: metadata.next,
    adapterCommit: metadata.adapterCommit,
    startedAt: times((artifact) => artifact.metadata.run.startedAt)[0] ?? metadata.run.startedAt,
    finishedAt:
      times((artifact) => artifact.metadata.run.finishedAt).at(-1) ?? metadata.run.finishedAt,
    selection: metadata.run.selection,
    shards: {
      expected: metadata.run.shards,
      present: present.length,
      missing: missingShards(metadata.run.shards, present),
    },
    judged,
    counts: judged ? verdictCounts(verdicts) : sumReports(reports),
    runUrl,
  };
  return { summary, suites: reports };
}

/** The per-suite record the feed keeps beside a lane's summary. */
export function detailOf(lane: Lane): LaneDetail {
  return { schemaVersion: SCHEMA_VERSION, id: lane.summary.id, suites: lane.suites };
}
