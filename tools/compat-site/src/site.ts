/**
 * Renders the compatibility site — "Are We Upwind Yet?" — from the published feed.
 *
 * Every page is static HTML with no script: a reader can switch target, Node.js line, Next.js
 * release, population and cache mode with ordinary links, and every failing suite opens with
 * `<details>`. The root `index.html` is the default measurement: the supported stable release on
 * Cloudflare's runtime under Node.js 24, over Next.js's own deploy manifest.
 */

import { FAVICON, STYLESHEET } from './assets.ts';
import {
  FEED_BRANCH,
  type FeedIndex,
  type MeasurementSummary,
  type SuiteReport,
} from './contract.ts';
import {
  escapeHtml,
  formatNumber,
  headlineOf,
  PROJECT_URL,
  repositoryOf,
  stableVersionOf,
  TARGET_LABELS,
  WORKFLOW_URL,
} from './site-text.ts';
import { cardsOf, heroOf, selectorsOf, suitesSection, viewPath } from './site-view.ts';

export { escapeHtml, formatNumber, stableVersionOf, channelOf } from './site-text.ts';
export { viewPath } from './site-view.ts';

/** The measurement the root page shows: the supported release where it is measured. */
export function defaultMeasurement(
  measurements: readonly MeasurementSummary[],
): MeasurementSummary | undefined {
  const stable = stableVersionOf(measurements);
  const isStable = (measurement: MeasurementSummary): boolean =>
    measurement.next.version === stable;
  const isUpstream = (measurement: MeasurementSummary): boolean =>
    measurement.population === 'upstream' && measurement.cache === 'none';
  const preference: readonly ((measurement: MeasurementSummary) => boolean)[] = [
    (m) => m.target === 'cloudflare' && m.node === '24' && isUpstream(m) && isStable(m),
    (m) => m.target === 'node' && m.node === '24' && isUpstream(m) && isStable(m),
    (m) => isUpstream(m) && isStable(m),
    (m) => m.population === 'upstream' && isStable(m),
    isStable,
    () => true,
  ];
  for (const matches of preference) {
    const found = measurements.find((measurement) => matches(measurement));
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function prefixFor(depth: number): string {
  return '../'.repeat(depth);
}

interface PageInput {
  readonly title: string;
  readonly description: string;
  readonly prefix: string;
  readonly body: string;
  readonly footer: string;
}

function page({ title, description, prefix, body, footer }: PageInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="icon" href="${prefix}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${prefix}style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
<a class="brand" href="${prefix}index.html"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor" opacity="0.14"/><path d="M7 20c2.5-5 5-7.5 7.5-7.5S18 15 20 17.5s3 3 5 2.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M8 24c2-3.6 4-5.4 6-5.4s3.2 1.8 5 3.6 2.6 2.2 5 1.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity="0.6"/></svg>Are We Upwind Yet?</a>
<nav aria-label="Elsewhere"><a href="${PROJECT_URL}">GitHub</a><a href="https://www.stayingupwind.com/docs">Docs</a></nav>
</div></header>
<main id="main" class="wrap">
${body}
</main>
<footer class="site-footer"><div class="wrap">${footer}</div></footer>
</body>
</html>
`;
}

function footerOf(repository: string | undefined): string {
  const feed =
    repository === undefined
      ? ''
      : ` · <a href="https://raw.githubusercontent.com/${escapeHtml(repository)}/${FEED_BRANCH}/index.json">JSON feed</a>`;
  return `<p>Are We Upwind Yet? is generated from the artifacts of the <a href="${WORKFLOW_URL}">Deploy tests</a> workflow, which builds and serves Next.js's own deploy-mode e2e suites with upwind.</p>
<p><strong>Passing</strong> = cases Jest passed + deploy gates (<code>test.failing</code> cases whose body completed). Reviewed failures still count as not passing and are broken out by reading in <code>tools/deploy-tests/REVIEWED.md</code>. Skipped cases are outside the percentage. A host run is not judged against REVIEWED.md.</p>
<p><a href="${PROJECT_URL}">arkorlab/upwind</a>${feed}</p>`;
}

interface MeasurementPage {
  readonly measurement: MeasurementSummary;
  readonly measurements: readonly MeasurementSummary[];
  readonly suites: readonly SuiteReport[];
  readonly stable: string | undefined;
  readonly prefix: string;
  readonly isRoot: boolean;
}

function renderMeasurement(input: MeasurementPage): string {
  const { measurement, measurements, suites, stable, prefix, isRoot } = input;
  const headline = headlineOf(measurement.counts);
  const title = isRoot
    ? 'Are We Upwind Yet?'
    : `${measurement.next.version} on ${TARGET_LABELS[measurement.target]} · Are We Upwind Yet?`;
  const description = `${formatNumber(headline.passing)} of ${formatNumber(headline.ran)} Next.js deploy tests passing on upwind — Next.js ${measurement.next.version} on ${TARGET_LABELS[measurement.target]} under Node.js ${measurement.node}.`;
  const body = [
    heroOf(measurement, stable),
    selectorsOf(measurement, measurements, stable, prefix),
    cardsOf(measurement),
    suitesSection(measurement, suites),
  ].join('\n');
  return page({
    title,
    description,
    prefix,
    body,
    footer: footerOf(repositoryOf(measurement.runUrl)),
  });
}

function emptyPage(): string {
  const body = `<section class="hero"><h1 id="headline">Are We Upwind Yet?</h1><p class="lede">No measurements have been published yet.</p></section><section class="empty"><p>The site fills in as the <a href="${WORKFLOW_URL}">Deploy tests</a> workflow completes and its results are published. Nothing is shown rather than a number nobody measured.</p></section>`;
  return page({
    title: 'Are We Upwind Yet?',
    description: 'Next.js deploy tests on upwind.',
    prefix: '',
    body,
    footer: footerOf(undefined),
  });
}

/** The depth of a measurement page below the site root: `v/target/node/population/cache/version/`. */
const VIEW_DEPTH = 6;

/**
 * Every file of the site: the root page for the default measurement, one page per measurement the
 * feed retains, the stylesheet and the icon.
 */
export function renderSite(
  index: FeedIndex,
  details: ReadonlyMap<string, readonly SuiteReport[]>,
): Map<string, string> {
  const files = new Map<string, string>([
    ['favicon.svg', FAVICON],
    ['style.css', STYLESHEET],
  ]);
  const { measurements } = index;
  const stable = stableVersionOf(measurements);
  const fallback = defaultMeasurement(measurements);
  if (fallback === undefined) {
    files.set('index.html', emptyPage());
    return files;
  }
  for (const measurement of measurements) {
    const suites = details.get(measurement.id);
    if (suites === undefined) {
      throw new Error(
        `the feed names measurement ${measurement.id} but no detail file was read for it`,
      );
    }
    files.set(
      viewPath(measurement),
      renderMeasurement({
        measurement,
        measurements,
        suites,
        stable,
        prefix: prefixFor(VIEW_DEPTH),
        isRoot: false,
      }),
    );
  }
  const rootSuites = details.get(fallback.id);
  if (rootSuites === undefined) {
    throw new Error(`the default measurement ${fallback.id} has no detail file`);
  }
  files.set(
    'index.html',
    renderMeasurement({
      measurement: fallback,
      measurements,
      suites: rootSuites,
      stable,
      prefix: '',
      isRoot: true,
    }),
  );
  return files;
}
