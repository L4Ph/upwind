import type { ReactNode } from 'react';

import type { CompatibilityCopy } from '@/content/copy.ts';
import type { Locale } from '@/i18n/locales.ts';
import {
  type CompatFeed,
  type CompatMeasurement,
  compareVersions,
  fill,
  headlineOf,
  stableVersionOf,
} from '@/lib/compat/feed.ts';

function coverage(lane: CompatMeasurement, copy: CompatibilityCopy): string[] {
  const {
    shards,
    counts: { suites },
  } = lane;
  const warnings = [];
  if (lane.selection !== 'all') warnings.push(copy.partial);
  if (
    shards.present < shards.expected ||
    shards.missing.length ||
    suites.missing ||
    suites.broken
  ) {
    warnings.push(copy.incomplete);
  }
  return warnings;
}

export function CompatReport({
  feed,
  copy,
  locale,
}: {
  readonly feed: CompatFeed;
  readonly copy: CompatibilityCopy;
  readonly locale: Locale;
}): ReactNode {
  const { measurements } = feed;
  const version = stableVersionOf(measurements);
  const format = new Intl.NumberFormat(locale).format;
  const standard = measurements.filter(
    (m) =>
      m.next.version === version &&
      m.population === 'upstream' &&
      m.cache === 'none' &&
      m.target !== 'host',
  );
  const node = standard.some((m) => m.node === '24') ? '24' : '26';
  const featured = standard.filter((m) => m.node === node);
  const versions = [...new Set(measurements.map((m) => m.next.version))].toSorted(
    (a, b) => Number(b === version) - Number(a === version) || compareVersions(b, a),
  );

  function result(lane: CompatMeasurement, overview: boolean): ReactNode {
    const { passing, ran, percentText, remaining } = headlineOf(lane.counts);
    const { cases } = lane.counts;
    const warnings = coverage(lane, copy);
    const name = copy.targets[lane.target];
    const label = overview
      ? name
      : [name, `Node.js ${lane.node}`, lane.cache === 'hosted' ? copy.hosted : '']
          .filter(Boolean)
          .join(' · ');
    return (
      <li key={lane.id} className="min-w-0 tabular-nums">
        <div
          className={
            overview
              ? 'flex flex-wrap items-baseline justify-between gap-x-3 sm:block'
              : 'flex flex-wrap items-baseline justify-between gap-x-3'
          }
        >
          <span className={overview ? 'font-medium' : 'text-sm font-medium'}>{label}</span>
          <span
            className={
              overview
                ? 'block text-3xl font-semibold tracking-tight sm:mt-2 sm:text-5xl'
                : 'font-semibold'
            }
          >
            {percentText === null || (overview && warnings.length > 0) ? (
              <span className="text-base font-medium">
                {percentText === null ? copy.none : warnings.join(' · ')}
              </span>
            ) : (
              `${percentText}%`
            )}
          </span>
        </div>
        {warnings.length > 0 && (!overview || percentText === null) && (
          <p className="text-sm font-medium text-warning">{warnings.join(' · ')}</p>
        )}
        <div className="mt-1 flex flex-wrap gap-x-3 text-sm/relaxed text-muted">
          {ran > 0 && (
            <span>{fill(copy.passing, { passing: format(passing), ran: format(ran) })}</span>
          )}
          {!overview && (
            <span>
              {fill(copy.counts, { failed: format(remaining), skipped: format(cases.skipped) })}
            </span>
          )}
        </div>
        {!overview && remaining > 0 && (
          <p className="text-sm/relaxed text-muted">
            {lane.judged
              ? fill(copy.reasons, {
                  upstream: format(cases.reviewed.upstream),
                  environment: format(cases.reviewed.environment + cases.reviewed.vercel),
                  unknown: format(cases.failed),
                })
              : copy.unjudged}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3 text-sm text-muted">
          <time dateTime={lane.finishedAt}>{lane.finishedAt.slice(0, 10)}</time>
          <a className="underline underline-offset-4 hover:text-fg" href={lane.runUrl}>
            {copy.source}
            <span className="sr-only">
              {' '}
              {label} · Next.js {lane.next.version} · {copy.populations[lane.population]} · #
              {lane.runId}
            </span>
          </a>
        </div>
      </li>
    );
  }

  return (
    <>
      {version && featured.length > 0 && (
        <div className="mt-8">
          <h3 className="text-sm text-muted">{fill(copy.conditions, { version, node })}</h3>
          <ul className="mt-4 grid gap-6 sm:grid-cols-2 sm:gap-10">
            {featured
              .toSorted((a, b) => a.target.localeCompare(b.target))
              .map((m) => result(m, true))}
          </ul>
        </div>
      )}
      <details className="mt-7 border-y border-line">
        <summary className="cursor-pointer py-4 text-sm font-medium">{copy.details}</summary>
        <p className="mt-3 text-sm/relaxed text-muted">{copy.notes}</p>
        {versions.map((v) =>
          (['upstream', 'skipped'] as const).map((population) => {
            const group = measurements
              .filter((m) => m.next.version === v && m.population === population)
              .toSorted((a, b) => a.node.localeCompare(b.node) || a.target.localeCompare(b.target));
            if (!group.length) return null;
            return (
              <div key={`${v}-${population}`} className="my-8">
                <h3 className="font-semibold text-balance">
                  Next.js {v} · {copy.populations[population]}
                </h3>
                <ul className="mt-4 space-y-6">{group.map((m) => result(m, false))}</ul>
              </div>
            );
          }),
        )}
      </details>
    </>
  );
}
