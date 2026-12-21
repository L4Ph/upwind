/**
 * The pieces of one measurement's page: its headline and notices, the selectors that move between
 * measurements, the breakdown cards and the list of suites.
 */

import {
  CACHE_MODES,
  compareVersions,
  isPrerelease,
  type MeasurementSummary,
  NODE_LINES,
  POPULATIONS,
  type SuiteReport,
  TARGETS,
} from './contract.ts';
import {
  CACHE_LABELS,
  channelOf,
  escapeHtml,
  formatNumber,
  githubSuiteUrl,
  headlineOf,
  plural,
  POPULATION_LABELS,
  POPULATION_SHORT,
  READING_LABELS,
  SHORT_COMMIT,
  shortTime,
  suiteCountsText,
  TARGET_LABELS,
  TONE_CHIP,
  TONE_LABEL,
  TONE_RANK,
  toneOf,
  type Tone,
} from './site-text.ts';

interface Notices {
  readonly warnings: string[];
  readonly infos: string[];
}

function completenessNotices(measurement: MeasurementSummary): string[] {
  const { counts, shards, selection } = measurement;
  const warnings: string[] = [];
  if (shards.missing.length > 0) {
    warnings.push(
      `This run is incomplete: ${plural(shards.missing.length, 'shard')} of ${formatNumber(shards.expected)} left no artifact (${shards.missing.join(', ')}). The counts cover only the shards that reported.`,
    );
  }
  if (selection !== 'all') {
    warnings.push(
      `Partial run: this measurement selected ${plural(selection.length, 'suite path')} rather than the whole deploy manifest.`,
    );
  }
  if (counts.suites.missing > 0) {
    warnings.push(
      `${plural(counts.suites.missing, 'suite')} of ${formatNumber(counts.suites.listed)} left no result.`,
    );
  }
  if (counts.suites.broken > 0) {
    warnings.push(`${plural(counts.suites.broken, 'suite')} failed outside their cases.`);
  }
  return warnings;
}

function contextNotices(measurement: MeasurementSummary): string[] {
  const infos: string[] = [];
  if (isPrerelease(measurement.next.version)) {
    infos.push(
      'This is a prerelease of Next.js, shown as a forecast. REVIEWED.md holds readings for released versions only, so failures here have not been read yet.',
    );
  }
  if (measurement.target === 'host') {
    infos.push(
      'Host runs are dispatched by hand and are not judged against REVIEWED.md: every failure counts as unexplained.',
    );
  } else if (!measurement.judged) {
    infos.push(
      'No verdicts were recorded for every shard of this run: failures are counted as unexplained.',
    );
  }
  if (measurement.population === 'skipped') {
    infos.push(
      "What Next.js skips in deploy mode: these suites and cases are left out of Next.js's own deployed runs, so these counts are not the upstream manifest's.",
    );
  }
  if (measurement.cache === 'hosted') {
    infos.push(
      "Built with the host's runtime cache (hosted): every Function carries the cache module a host serves behind its edge.",
    );
  }
  return infos;
}

function noticesOf(measurement: MeasurementSummary): Notices {
  return { warnings: completenessNotices(measurement), infos: contextNotices(measurement) };
}

function noticeList(notices: Notices): string {
  if (notices.warnings.length + notices.infos.length === 0) {
    return '';
  }
  const warnings = notices.warnings.map((text) => `<li class="notice">${escapeHtml(text)}</li>`);
  const infos = notices.infos.map(
    (text) => `<li class="notice notice--info">${escapeHtml(text)}</li>`,
  );
  return `<ul class="notices">${[...warnings, ...infos].join('')}</ul>`;
}

export function heroOf(measurement: MeasurementSummary, stable: string | undefined): string {
  const headline = headlineOf(measurement.counts);
  const channel = channelOf(measurement.next.version, stable);
  const eyebrow = [
    `<span class="pill pill--${channel.key}">${escapeHtml(channel.label)}</span>`,
    `Next.js ${escapeHtml(measurement.next.version)}`,
    escapeHtml(TARGET_LABELS[measurement.target]),
    `Node.js ${escapeHtml(measurement.node)}`,
    escapeHtml(POPULATION_LABELS[measurement.population]),
    ...(measurement.cache === 'none' ? [] : [escapeHtml(CACHE_LABELS[measurement.cache])]),
  ].join(' · ');
  const meta = [
    `Measured ${escapeHtml(shortTime(measurement.finishedAt))}`,
    `Next.js commit ${escapeHtml(measurement.next.commit.slice(0, SHORT_COMMIT))}`,
    `adapter ${escapeHtml(measurement.adapterCommit.slice(0, SHORT_COMMIT))}`,
    `<a href="${escapeHtml(measurement.runUrl)}">workflow run ${escapeHtml(measurement.runId)}</a>`,
  ].join(' · ');
  const passing = escapeHtml(formatNumber(headline.passing));
  const ran = escapeHtml(formatNumber(headline.ran));
  const remaining = escapeHtml(formatNumber(headline.remaining));
  const percent = escapeHtml(headline.percentText);
  return `<section class="hero" aria-labelledby="headline">
<p class="eyebrow">${eyebrow}</p>
<h1 id="headline"><span class="num">${passing}</span> of <span class="num">${ran}</span> Next.js deploy tests passing</h1>
<p class="lede"><strong>${remaining}</strong> left for 100% · <strong>${percent}%</strong> passing</p>
<div class="meter" role="img" aria-label="${percent} percent of the tests that ran are passing"><span style="width: ${percent}%"></span></div>
<p class="meta">${meta}</p>
${noticeList(noticesOf(measurement))}
</section>`;
}

interface Option {
  readonly value: string;
  readonly label: string;
  readonly note?: string;
}

type Dimension = 'version' | 'target' | 'node' | 'population' | 'cache';

function sameExcept(a: MeasurementSummary, b: MeasurementSummary, dimension: Dimension): boolean {
  if (dimension !== 'version' && a.next.version !== b.next.version) return false;
  if (dimension !== 'target' && a.target !== b.target) return false;
  if (dimension !== 'node' && a.node !== b.node) return false;
  if (dimension !== 'population' && a.population !== b.population) return false;
  // A host's cache mode is the host's own: moving between targets must not require the same one.
  if (dimension !== 'cache' && dimension !== 'target' && a.cache !== b.cache) return false;
  return true;
}

function valueOf(measurement: MeasurementSummary, dimension: Dimension): string {
  switch (dimension) {
    case 'version': {
      return measurement.next.version;
    }
    case 'target': {
      return measurement.target;
    }
    case 'node': {
      return measurement.node;
    }
    case 'population': {
      return measurement.population;
    }
    case 'cache': {
      return measurement.cache;
    }
  }
}

interface SelectorInput {
  readonly title: string;
  readonly dimension: Dimension;
  readonly current: MeasurementSummary;
  readonly measurements: readonly MeasurementSummary[];
  readonly options: readonly Option[];
  readonly prefix: string;
}

function selectorOption(input: SelectorInput, option: Option): string {
  const note =
    option.note === undefined ? '' : ` <span class="opt-note">${escapeHtml(option.note)}</span>`;
  const content = `${escapeHtml(option.label)}${note}`;
  if (option.value === valueOf(input.current, input.dimension)) {
    return `<li><span class="option option--current" aria-current="true">${content}</span></li>`;
  }
  const candidates = input.measurements.filter((measurement) => {
    return (
      sameExcept(measurement, input.current, input.dimension) &&
      valueOf(measurement, input.dimension) === option.value
    );
  });
  const candidate =
    candidates.find((measurement) => measurement.cache === input.current.cache) ?? candidates[0];
  if (candidate === undefined) {
    return `<li><span class="option option--unavailable" aria-disabled="true">${content}</span></li>`;
  }
  return `<li><a href="${escapeHtml(input.prefix + viewPath(candidate))}">${content}</a></li>`;
}

export function viewPath(measurement: MeasurementSummary): string {
  return `v/${measurement.target}/${measurement.node}/${measurement.population}/${measurement.cache}/${measurement.next.version}/index.html`;
}

function selectorGroup(input: SelectorInput): string {
  const items = input.options.map((option) => selectorOption(input, option)).join('');
  return `<div class="selector"><h3>${escapeHtml(input.title)}</h3><ul>${items}</ul></div>`;
}

export function selectorsOf(
  current: MeasurementSummary,
  measurements: readonly MeasurementSummary[],
  stable: string | undefined,
  prefix: string,
): string {
  const versions = [...new Set(measurements.map((measurement) => measurement.next.version))];
  const ordered = [
    ...(stable !== undefined && versions.includes(stable) ? [stable] : []),
    ...versions.filter(isPrerelease).toSorted(compareVersions).toReversed(),
    ...versions
      .filter((version) => !isPrerelease(version) && version !== stable)
      .toSorted(compareVersions)
      .toReversed(),
  ];
  const versionOptions: Option[] = ordered.map((version) => {
    return {
      value: version,
      label: version,
      note: channelOf(version, stable).short,
    };
  });
  const groups = [
    selectorGroup({
      title: 'Next.js',
      dimension: 'version',
      current,
      measurements,
      options: versionOptions,
      prefix,
    }),
    selectorGroup({
      title: 'Target',
      dimension: 'target',
      current,
      measurements,
      options: TARGETS.map((target) => ({ value: target, label: TARGET_LABELS[target] })),
      prefix,
    }),
    selectorGroup({
      title: 'Node.js',
      dimension: 'node',
      current,
      measurements,
      options: NODE_LINES.map((node) => ({ value: node, label: node })),
      prefix,
    }),
    selectorGroup({
      title: 'Suites',
      dimension: 'population',
      current,
      measurements,
      options: POPULATIONS.map((population) => {
        return {
          value: population,
          label: POPULATION_SHORT[population],
          note: population === 'upstream' ? 'deploy manifest' : 'skipped in deploy mode',
        };
      }),
      prefix,
    }),
  ];
  const otherCaches = measurements.filter(
    (measurement) => sameExcept(measurement, current, 'cache') && measurement.cache !== 'none',
  );
  if (otherCaches.length > 0 || current.cache !== 'none') {
    groups.push(
      selectorGroup({
        title: 'Cache',
        dimension: 'cache',
        current,
        measurements,
        options: CACHE_MODES.map((cache) => ({ value: cache, label: CACHE_LABELS[cache] })),
        prefix,
      }),
    );
  }
  return `<section class="selectors" aria-labelledby="selectors-title"><h2 id="selectors-title" class="sr-only">Choose a measurement</h2>${groups.join('')}</section>`;
}

function card(tone: string, label: string, value: string, note: string): string {
  return `<li class="card ${tone}"><span class="card-label">${escapeHtml(label)}</span><span class="card-value">${escapeHtml(value)}</span><span class="card-note">${escapeHtml(note)}</span></li>`;
}

export function cardsOf(measurement: MeasurementSummary): string {
  const { cases, suites } = measurement.counts;
  const headline = headlineOf(measurement.counts);
  const reviewedNote = `Vercel ${formatNumber(cases.reviewed.vercel)} · upstream ${formatNumber(cases.reviewed.upstream)} · environment ${formatNumber(cases.reviewed.environment)}`;
  const cards = [
    card('card--pass', 'Passed', formatNumber(cases.passed), 'cases Jest passed'),
    card(
      'card--pass',
      'Deploy gates',
      formatNumber(cases.gates),
      'test.failing cases whose body completed — counted as passing',
    ),
    card('card--reviewed', 'Reviewed failures', formatNumber(headline.reviewedTotal), reviewedNote),
    card(
      'card--fail',
      'Unexplained failures',
      formatNumber(cases.failed),
      'not accounted for by REVIEWED.md',
    ),
    card('', 'Skipped', formatNumber(cases.skipped), 'not run — outside the percentage'),
  ].join('');
  const suiteParts = [
    `${formatNumber(suites.reported)} of ${formatNumber(suites.listed)} suites left a result`,
  ];
  if (suites.missing > 0) suiteParts.push(`${formatNumber(suites.missing)} missing`);
  if (suites.broken > 0)
    suiteParts.push(`${formatNumber(suites.broken)} failed outside their cases`);
  return `<section aria-labelledby="breakdown-title"><h2 id="breakdown-title">Breakdown</h2><ul class="cards">${cards}</ul><p class="suites-line">${escapeHtml(suiteParts.join(' · '))}</p></section>`;
}

function failureItem(failure: SuiteReport['failures'][number]): string {
  const chip = failure.reading === 'failed' ? 'chip--failed' : 'chip--reviewed';
  const name = escapeHtml(failure.fullName);
  const label = escapeHtml(READING_LABELS[failure.reading]);
  return `<li><code class="case-name">${name}</code> <span class="chip ${chip}">${label}</span></li>`;
}

function suiteBody(measurement: MeasurementSummary, suite: SuiteReport): string {
  const body: string[] = [];
  if (suite.status === 'missing') {
    body.push('<p class="suite-note">This suite left no result in the shards that reported.</p>');
  }
  if (suite.broken) {
    body.push(
      '<p class="suite-note">The suite failed outside its cases (a hook, the file itself, or an unreadable result).</p>',
    );
  }
  if (suite.failures.length > 0) {
    body.push(
      `<ul class="failures">${suite.failures.map((failure) => failureItem(failure)).join('')}</ul>`,
    );
  }
  const href = escapeHtml(githubSuiteUrl(measurement, suite.path));
  const commit = escapeHtml(measurement.next.commit.slice(0, SHORT_COMMIT));
  body.push(
    `<p class="suite-link"><a href="${href}">View this suite in Next.js at ${commit}</a></p>`,
  );
  return body.join('');
}

function suiteItem(measurement: MeasurementSummary, suite: SuiteReport): string {
  const tone = toneOf(suite);
  const path = escapeHtml(suite.path);
  const counts = escapeHtml(suiteCountsText(suite));
  if (tone === 'passed' || tone === 'skipped') {
    const href = escapeHtml(githubSuiteUrl(measurement, suite.path));
    const chip = TONE_CHIP[tone];
    return `<li class="suite"><div class="suite-row"><span class="chip ${chip}">${escapeHtml(TONE_LABEL[tone])}</span><a class="suite-path" href="${href}">${path}</a><span class="suite-counts">${counts}</span></div></li>`;
  }
  const chip = TONE_CHIP[tone];
  const label = escapeHtml(TONE_LABEL[tone]);
  return `<li class="suite"><details><summary><span class="chip ${chip}">${label}</span><span class="suite-path">${path}</span><span class="suite-counts">${counts}</span></summary><div class="suite-body">${suiteBody(measurement, suite)}</div></details></li>`;
}

export function suitesSection(
  measurement: MeasurementSummary,
  suites: readonly SuiteReport[],
): string {
  const ordered = suites.toSorted((a, b) => {
    const byTone = TONE_RANK[toneOf(a)] - TONE_RANK[toneOf(b)];
    return byTone === 0 ? a.path.localeCompare(b.path) : byTone;
  });
  const tally: Record<Tone, number> = { failed: 0, missing: 0, reviewed: 0, skipped: 0, passed: 0 };
  for (const suite of ordered) {
    tally[toneOf(suite)] += 1;
  }
  const legendParts = [
    `${formatNumber(tally.failed)} failed`,
    `${formatNumber(tally.reviewed)} reviewed`,
    `${formatNumber(tally.skipped)} with no cases run`,
    `${formatNumber(tally.passed)} passed`,
  ];
  if (tally.missing > 0) legendParts.push(`${formatNumber(tally.missing)} with no result`);
  const legend = `${legendParts.join(' · ')}. Failing and reviewed suites open to show their cases; the rest link to Next.js at the measured commit.`;
  const items = ordered.map((suite) => suiteItem(measurement, suite)).join('');
  return `<section aria-labelledby="tests-title"><h2 id="tests-title">Tests</h2><p class="legend">${escapeHtml(legend)}</p><ol class="suite-list">${items}</ol></section>`;
}
