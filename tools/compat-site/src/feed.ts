/**
 * The published feed's index: the latest measurement of each lane, appended one publication at a
 * time. A lane is a target under a Node.js line, over a population of suites, against one Next.js
 * release built with one cache mode — so a night's three runs (the supported release, the canary,
 * what the supported release skips) are several lanes each, and a host dispatch is one.
 *
 * Replaying a run changes nothing: a measurement already in the index is not added twice. An older
 * version of a lane is replaced by its newer one, and a canary that has moved on takes its
 * predecessor's place rather than piling up beside it. The detail files under `lanes/` are kept to
 * exactly the measurements the index names.
 */

import {
  compareVersions,
  FEED_BRANCH,
  type FeedIndex,
  HISTORY_LIMIT,
  isPrerelease,
  type MeasurementSummary,
  SCHEMA_VERSION,
} from './contract.ts';

function baseOf(measurement: MeasurementSummary): string {
  return `${measurement.target}|${measurement.node}|${measurement.population}|${measurement.cache}`;
}

function exactOf(measurement: MeasurementSummary): string {
  return `${baseOf(measurement)}|${measurement.next.version}`;
}

/**
 * Keeps the latest measurement of every lane, the newest prerelease of a lane that has moved to a
 * newer one, and at most `HISTORY_LIMIT` measurements in publication order.
 */
export function retainMeasurements(
  measurements: readonly MeasurementSummary[],
): MeasurementSummary[] {
  const latest = new Map<string, MeasurementSummary>();
  const reversed = measurements.toReversed();
  for (const measurement of reversed) {
    const key = exactOf(measurement);
    if (!latest.has(key)) {
      latest.set(key, measurement);
    }
  }
  const newestPrerelease = new Map<string, string>();
  for (const measurement of latest.values()) {
    if (!isPrerelease(measurement.next.version)) {
      continue;
    }
    const base = baseOf(measurement);
    const held = newestPrerelease.get(base);
    if (held === undefined || compareVersions(measurement.next.version, held) > 0) {
      newestPrerelease.set(base, measurement.next.version);
    }
  }
  return [...latest.values()]
    .filter((measurement) => {
      return (
        !isPrerelease(measurement.next.version) ||
        newestPrerelease.get(baseOf(measurement)) === measurement.next.version
      );
    })
    .toReversed()
    .slice(-HISTORY_LIMIT);
}

/** Adds a run's measurements to the index, or returns `previous` unchanged when none is new. */
export function appendMeasurements(
  previous: FeedIndex | undefined,
  added: readonly MeasurementSummary[],
  publishedAt: string,
): FeedIndex {
  const base: FeedIndex = previous ?? {
    schemaVersion: SCHEMA_VERSION,
    sequence: 0,
    publishedAt,
    measurements: [],
  };
  const known = new Set(base.measurements.map((measurement) => measurement.id));
  const fresh: MeasurementSummary[] = [];
  const ordered = added.toSorted((a, b) => a.id.localeCompare(b.id));
  for (const measurement of ordered) {
    if (!known.has(measurement.id)) {
      known.add(measurement.id);
      fresh.push(measurement);
    }
  }
  if (fresh.length === 0) {
    return base;
  }
  const sequence = base.sequence + 1;
  if (!Number.isSafeInteger(sequence)) {
    throw new TypeError('the publication sequence is exhausted');
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    sequence,
    publishedAt,
    measurements: retainMeasurements([...base.measurements, ...fresh]),
  };
}

/** The detail file's path within the feed, for one measurement. Gzipped: a lane is a few hundred kilobytes of JSON. */
export function detailPath(id: string): string {
  return `lanes/${id}.json.gz`;
}

/** Where the feed is readable without a checkout of its branch. */
export function feedUrl(repository: string): string {
  return `https://raw.githubusercontent.com/${repository}/${FEED_BRANCH}/index.json`;
}
