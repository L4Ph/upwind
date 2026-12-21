/**
 * The words, labels and small computations the site's pages share: how a release, a target, a
 * population and a suite are named, how numbers are formatted, and how a measurement's headline is
 * counted.
 */

import {
  type CacheMode,
  compareVersions,
  type Counts,
  isPrerelease,
  type MeasurementSummary,
  type Population,
  type SuiteFailure,
  type SuiteReport,
  type Target,
} from './contract.ts';

export const PROJECT_URL = 'https://github.com/arkorlab/upwind';
export const WORKFLOW_URL = `${PROJECT_URL}/blob/main/.github/workflows/deploy-tests.yaml`;
export const NEXTJS_URL = 'https://github.com/vercel/next.js';

export const TARGET_LABELS: Readonly<Record<Target, string>> = {
  cloudflare: 'Cloudflare Workers',
  node: 'Node.js',
  host: 'Arkor host',
};
export const POPULATION_LABELS: Readonly<Record<Population, string>> = {
  upstream: 'upstream deploy manifest',
  skipped: 'what Next.js skips in deploy mode',
};
export const POPULATION_SHORT: Readonly<Record<Population, string>> = {
  upstream: 'upstream',
  skipped: 'skipped',
};
export const CACHE_LABELS: Readonly<Record<CacheMode, string>> = {
  none: 'no cache',
  hosted: 'hosted runtime cache',
};
export const READING_LABELS: Readonly<Record<SuiteFailure['reading'], string>> = {
  failed: 'unexplained',
  vercel: 'Vercel infrastructure',
  upstream: 'upstream',
  environment: 'environment',
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const NUMBER = new Intl.NumberFormat('en-US');

export function formatNumber(value: number): string {
  return NUMBER.format(value);
}

export function plural(count: number, one: string): string {
  const suffix = count === 1 ? '' : 's';
  return `${formatNumber(count)} ${one}${suffix}`;
}

/** How much of a commit SHA a page shows. */
export const SHORT_COMMIT = 12;

/** The release the workflow pins as supported: the newest stable version in the feed. */
export function stableVersionOf(measurements: readonly MeasurementSummary[]): string | undefined {
  const stables = measurements
    .map((measurement) => measurement.next.version)
    .filter((version) => !isPrerelease(version));
  return stables.toSorted(compareVersions).at(-1);
}

export interface Channel {
  readonly key: 'stable' | 'canary' | 'prerelease' | 'older';
  readonly label: string;
  readonly short: string;
}

export function channelOf(version: string, stable: string | undefined): Channel {
  if (version === stable) {
    return { key: 'stable', label: 'supported release', short: 'stable' };
  }
  if (isPrerelease(version)) {
    return version.includes('-canary.')
      ? { key: 'canary', label: 'canary · forecast', short: 'canary' }
      : { key: 'prerelease', label: 'prerelease · forecast', short: 'prerelease' };
  }
  return { key: 'older', label: 'older supported release', short: 'older' };
}

export function shortTime(iso: string): string {
  const TIME_LENGTH = 16;
  return `${iso.slice(0, TIME_LENGTH).replace('T', ' ')} UTC`;
}

export function githubSuiteUrl(measurement: MeasurementSummary, suitePath: string): string {
  const encoded = suitePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${NEXTJS_URL}/blob/${measurement.next.commit}/${encoded}`;
}

export function repositoryOf(runUrl: string): string | undefined {
  return /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/actions\/runs\//u.exec(runUrl)?.[1];
}

export type Tone = 'failed' | 'missing' | 'reviewed' | 'skipped' | 'passed';

export function toneOf(suite: SuiteReport): Tone {
  if (suite.status === 'missing') {
    return 'missing';
  }
  if (suite.counts.failed > 0 || suite.broken) {
    return 'failed';
  }
  if (suite.counts.reviewed > 0) {
    return 'reviewed';
  }
  if (suite.counts.passed + suite.counts.gates === 0) {
    return 'skipped';
  }
  return 'passed';
}

export const TONE_RANK: Readonly<Record<Tone, number>> = {
  failed: 0,
  missing: 1,
  reviewed: 2,
  passed: 3,
  skipped: 4,
};

export const TONE_LABEL: Readonly<Record<Tone, string>> = {
  failed: 'failed',
  missing: 'no result',
  reviewed: 'reviewed',
  skipped: 'skipped',
  passed: 'passed',
};

export const TONE_CHIP: Readonly<Record<Tone, string>> = {
  failed: 'chip--failed',
  missing: 'chip--missing',
  reviewed: 'chip--reviewed',
  skipped: 'chip--missing',
  passed: 'chip--passed',
};

export function suiteCountsText(suite: SuiteReport): string {
  const parts: string[] = [];
  if (suite.counts.passed > 0) parts.push(`${formatNumber(suite.counts.passed)} passed`);
  if (suite.counts.gates > 0) parts.push(plural(suite.counts.gates, 'deploy gate'));
  if (suite.counts.reviewed > 0) parts.push(`${formatNumber(suite.counts.reviewed)} reviewed`);
  if (suite.counts.failed > 0) parts.push(`${formatNumber(suite.counts.failed)} failed`);
  if (suite.counts.skipped > 0) parts.push(`${formatNumber(suite.counts.skipped)} skipped`);
  return parts.length > 0 ? parts.join(' · ') : 'no cases ran';
}

export interface Headline {
  readonly passing: number;
  readonly remaining: number;
  readonly ran: number;
  readonly percent: number;
  readonly percentText: string;
  readonly reviewedTotal: number;
}

const WHOLE_PERCENT = 100;

/** Passing = cases passed + deploy gates; the denominator is every case that ran. */
export function headlineOf(counts: Counts): Headline {
  const { cases } = counts;
  const reviewedTotal =
    cases.reviewed.vercel + cases.reviewed.upstream + cases.reviewed.environment;
  const passing = cases.passed + cases.gates;
  const remaining = reviewedTotal + cases.failed;
  const ran = passing + remaining;
  const percent = ran === 0 ? 0 : (passing / ran) * WHOLE_PERCENT;
  return { passing, remaining, ran, percent, percentText: percent.toFixed(1), reviewedTotal };
}
