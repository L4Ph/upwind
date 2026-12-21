# `@upwind-tools/compat-feed`

The compatibility feed: how much of Next.js's own deploy-mode e2e suite Upwind's build and serving
pass, on each target, under each Node.js line, against each Next.js release. The results come from
the `Deploy tests` workflow; the web-site's landing page reads them when it is built (the
compatibility section of `web-site/src/app/[locale]/page.tsx`).

```console
$ node tools/compat-feed/src/publish.ts --artifacts <dir> --feed <dir> --event <event.json> --repository arkorlab/upwind
```

folds one completed run's artifacts into the feed directory: `index.json` and `lanes/<id>.json`.

## What is measured

Every nightly run of `Deploy tests` (`.github/workflows/deploy-tests.yaml`) is several **lanes**,
and each lane becomes one measurement in the feed:

| Axis            | Values                                                                                                                                                                                                                                                               | Where it comes from                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Next.js release | the **supported** release (`NIGHTLY_NEXTJS_REF`, currently v16.5.3), the latest published **canary** (resolved from npm's `canary` dist-tag), and the **oldest supported** release (`FLOOR_NEXTJS_REF`, the floor of `SUPPORTED_NEXT_RANGE`, run on Sunday evenings) | the nightly runs and the weekly floor run                                              |
| Target          | **Cloudflare Workers** (`cloudflare`: the local workerd stack `upwind preview` serves on), **Node.js** (`node`: the native server `upwind start` runs), **Arkor host** (`host`: deployed to a real host over its public API)                                         | the nightly runs cover the first two without credentials; a host is dispatched by hand |
| Node.js         | **24** and **26** (the Node.js the applications are built and served under)                                                                                                                                                                                          | the nightly matrix; a host is always 24                                                |
| Suites          | **upstream** (what Next.js's `test/deploy-tests-manifest.json` selects) and **skipped** (what Next.js skips in deploy mode — its own third nightly run)                                                                                                              | the nightly runs                                                                       |
| Cache           | **none**, or **hosted** (the runtime cache a host serves behind its edge)                                                                                                                                                                                            | a host dispatch's `cache` input                                                        |

## What the numbers mean

- **Passing** = cases Jest passed + **deploy gates** (`test.failing` cases upstream registers for
  what Vercel does not do, whose body completed here — the judge counts them as passing).
- **Y**, the denominator, is the cases that **ran**: passing, reviewed failures and unexplained
  failures. Cases Jest skipped are shown beside them and are outside the percentage.
- **Reviewed failures** (`REVIEWED.md`) still count as **not passing** and are broken out by
  reading (Vercel's infrastructure, upstream, the environment) so a reader can see what the
  remaining failures are.
- **Unexplained failures** are what the reviewed record does not account for: the adapter's, or
  not yet read.
- A **canary** or other prerelease is a forecast. `REVIEWED.md` holds readings for released
  versions only, so failures there are counted as unexplained until someone reads them again.
- A **host** run keeps no `verdict.json` (only the runner's targets are judged against
  `REVIEWED.md`), so every host failure is unexplained, and a host dispatch usually selects a few
  suite paths rather than the whole manifest. A partial selection is never a full pass.
- A lane whose shards or suites left no result says how many are missing. The counts cover what
  reported.

## The published feed

One branch, `deploy-tests-results`, is a snapshot rewritten on each publication:

```text
index.json                  the latest measurement of each lane
lanes/<id>.json             one per measurement: each suite's counts and failing cases
```

- `index.json` is `{ schemaVersion: 1, sequence, publishedAt, measurements }`. A measurement is
  identified by `<runId>-<runAttempt>-<target>-<node>-<population>-<cache>-<nextVersion>` and
  carries its Next.js version and commit, adapter commit, times, selection, shards present and
  missing, `judged`, `counts`, and the run's URL.
- Only the **latest** measurement of each lane is kept, and of a lane that has moved to a newer
  prerelease only the newest; older supported releases (the floor) stay beside the supported one.
  The branch is replaced by a single snapshot commit on each publication, so it stays about two
  megabytes instead of growing by a night's results every night.
- The feed is readable without a checkout:
  `https://raw.githubusercontent.com/arkorlab/upwind/deploy-tests-results/index.json`, and one
  lane's detail at `.../deploy-tests-results/lanes/<id>.json`.

## Publishing

`.github/workflows/deploy-tests-publish.yaml` runs when a `Deploy tests` run of `main` completes.
It checks out `main` (never the run's head), downloads that attempt's `deploy-results-*` artifacts,
checks the feed branch out into a worktree, and runs `src/publish.ts`:

- Only a completed **scheduled** or **dispatched** run of `main` in this repository publishes. A
  pull request's run builds and serves code from wherever the pull request came from and never
  publishes; a dispatch of a feature branch is an experiment. Both the workflow's `if:` and
  `trustedRun` in `src/publish.ts` hold this.
- Artifacts are untrusted JSON: `src/artifact.ts` validates every field it reads, bounds every
  string and refuses a verdict or artifact name that disagrees with its metadata. Nothing from an
  artifact is executed.
- Replaying a run changes nothing: measurements already in the index are not added twice, and an
  unchanged tree is not committed.
- A run that left no artifacts (it failed before any shard kept its results) publishes nothing and
  the feed stays as it was.

The web-site bakes in whatever feed exists when it is built: `loadCompatFeed()` in
`web-site/src/lib/compat/feed.ts` reads `index.json` at build time, and a build without the feed
(or without the network) still succeeds, showing the section without numbers.

## Running it locally

Download a run's artifacts and build the feed from them:

```console
$ gh run download -R arkorlab/upwind <run-id> -D /tmp/deploy-artifacts
$ node tools/compat-feed/src/publish.ts \
    --artifacts /tmp/deploy-artifacts \
    --feed /tmp/compat-feed \
    --event <event.json> \
    --repository arkorlab/upwind
```

`--event` is a `workflow_run` event as GitHub sends it to the publishing workflow; `publishRun`
in `src/publish.ts` is the same entry point with the event passed directly.

To see the section with a local feed, serve the feed directory with CORS and point the web-site's
build or dev server at it:

```console
$ NEXT_PUBLIC_COMPAT_FEED_BASE=http://127.0.0.1:4174 pnpm --dir web-site dev
```

## Tests

```console
$ pnpm --filter @upwind-tools/compat-feed test
```

They cover the artifact reader (untrusted metadata, verdicts, results, host artifacts), the lane
merge (verdict counts, host counts, missing shards, gates, reviewed readings), the feed's retention
and idempotency, the publisher's trust checks, and the publishing workflow's guards.
