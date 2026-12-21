/**
 * The site's stylesheet and icon, kept as text so the generator writes a complete site with no
 * asset pipeline. Light and dark follow the reader's own preference; every state carries a word as
 * well as a colour.
 */

export const STYLESHEET = `:root {
  color-scheme: light dark;
  --bg: #f7f8fa;
  --surface: #ffffff;
  --surface-2: #f0f2f6;
  --text: #15181d;
  --muted: #56606e;
  --border: #dde1e8;
  --accent: #1f5fd0;
  --accent-ink: #ffffff;
  --pass: #146c43;
  --pass-bg: #e3f4ea;
  --fail: #a3241c;
  --fail-bg: #fbe9e7;
  --warn: #7a4d00;
  --warn-bg: #fdf1d7;
  --track: #e4e7ee;
  --focus: #1f5fd0;
  --radius: 0.75rem;
  --font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1015;
    --surface: #151a21;
    --surface-2: #1b222b;
    --text: #e8ecf2;
    --muted: #9aa6b6;
    --border: #2a333f;
    --accent: #7aa7ff;
    --accent-ink: #0d1015;
    --pass: #6ddba0;
    --pass-bg: #12301f;
    --fail: #ff9b93;
    --fail-bg: #3a1714;
    --warn: #f2c66d;
    --warn-bg: #3a2a0c;
    --track: #242d39;
    --focus: #9cc0ff;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font);
  font-size: 1rem;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}
a { color: var(--accent); text-underline-offset: 0.18em; }
a:hover { text-decoration-thickness: 0.14em; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 0.2rem; }
code, .mono { font-family: var(--mono); font-size: 0.9em; }
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
.skip {
  position: absolute; left: 0.75rem; top: -3rem; z-index: 10;
  background: var(--surface); color: var(--text); padding: 0.5rem 0.75rem;
  border: 1px solid var(--border); border-radius: 0.5rem;
}
.skip:focus { top: 0.75rem; }
.wrap { max-width: 72rem; margin-inline: auto; padding-inline: clamp(1rem, 4vw, 2rem); }
.site-header {
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.site-header .wrap {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem;
  min-height: 3.5rem; flex-wrap: wrap;
}
.brand {
  display: inline-flex; align-items: center; gap: 0.55rem;
  color: var(--text); text-decoration: none; font-weight: 650; letter-spacing: -0.01em;
  font-size: 1.05rem; min-height: 2.75rem;
}
.brand svg { width: 1.4rem; height: 1.4rem; color: var(--accent); }
.site-header nav { display: flex; gap: 0.25rem; flex-wrap: wrap; }
.site-header nav a {
  color: var(--muted); text-decoration: none; padding: 0.45rem 0.7rem; border-radius: 0.5rem;
  min-height: 2.75rem; display: inline-flex; align-items: center;
}
.site-header nav a:hover { color: var(--text); background: var(--surface-2); }
main { padding-block: clamp(1.5rem, 4vw, 2.75rem) 3rem; }
.hero { display: grid; gap: 0.9rem; }
.eyebrow {
  display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.65rem;
  margin: 0; color: var(--muted); font-size: 0.9rem;
}
h1 {
  margin: 0; font-size: clamp(1.75rem, 4.6vw, 3rem); line-height: 1.12;
  letter-spacing: -0.025em; font-weight: 700; text-wrap: balance;
  max-width: 40ch;
}
h1 .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.lede { margin: 0; font-size: 1.05rem; color: var(--muted); }
.lede strong { color: var(--text); font-weight: 650; }
.meter {
  height: 0.7rem; border-radius: 999px; background: var(--track); overflow: hidden;
  max-width: 44rem;
}
.meter > span { display: block; height: 100%; background: var(--pass); border-radius: 999px; }
.meta { margin: 0; color: var(--muted); font-size: 0.875rem; display: flex; flex-wrap: wrap; gap: 0.25rem 0.5rem; }
.meta span[aria-hidden] { opacity: 0.6; }
.pill, .chip {
  display: inline-flex; align-items: center; gap: 0.3rem;
  font-size: 0.78rem; font-weight: 650; line-height: 1.2;
  padding: 0.22rem 0.55rem; border-radius: 999px; white-space: nowrap;
  border: 1px solid transparent;
}
.pill--stable { background: var(--pass-bg); color: var(--pass); border-color: color-mix(in srgb, var(--pass) 25%, transparent); }
.pill--canary, .pill--prerelease, .pill--older { background: var(--warn-bg); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 25%, transparent); }
.chip--passed { background: var(--pass-bg); color: var(--pass); }
.chip--failed { background: var(--fail-bg); color: var(--fail); }
.chip--reviewed { background: var(--warn-bg); color: var(--warn); }
.chip--missing { background: var(--surface-2); color: var(--muted); }
.notices { list-style: none; margin: 0.4rem 0 0; padding: 0; display: grid; gap: 0.45rem; max-width: 52rem; }
.notice {
  margin: 0; padding: 0.65rem 0.85rem; border-radius: 0.6rem;
  background: var(--warn-bg); color: var(--warn);
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  font-size: 0.9rem;
}
.notice--info { background: var(--surface-2); color: var(--muted); border-color: var(--border); }
section { margin-top: clamp(1.75rem, 4vw, 2.5rem); }
h2 { margin: 0 0 0.75rem; font-size: 1.05rem; letter-spacing: -0.01em; }
h3 { margin: 0 0 0.4rem; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 650; }
.selectors {
  display: flex; flex-wrap: wrap; gap: 0.9rem 1.75rem;
  padding: 0.9rem 1rem; background: var(--surface); border: 1px solid var(--border);
  border-radius: var(--radius);
}
.selector ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem; }
.selector a, .selector .option {
  display: inline-flex; align-items: baseline; gap: 0.35rem;
  padding: 0.36rem 0.65rem; border-radius: 0.5rem; font-size: 0.875rem;
  min-height: 2rem; text-decoration: none; border: 1px solid var(--border);
  color: var(--text); background: var(--surface);
}
.selector a:hover { border-color: var(--accent); background: var(--surface-2); }
.selector .option--current { background: var(--text); color: var(--bg); border-color: var(--text); font-weight: 600; }
.selector .option--unavailable { color: var(--muted); border-style: dashed; background: transparent; }
.opt-note { font-size: 0.75rem; opacity: 0.75; }
.cards {
  list-style: none; margin: 0; padding: 0; display: grid; gap: 0.65rem;
  grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
}
.card {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: 0.8rem 0.9rem; display: grid; gap: 0.15rem; align-content: start;
}
.card-label { font-size: 0.8rem; color: var(--muted); font-weight: 600; }
.card-value { font-size: 1.65rem; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
.card-note { font-size: 0.78rem; color: var(--muted); line-height: 1.35; }
.card--pass .card-value { color: var(--pass); }
.card--fail .card-value { color: var(--fail); }
.card--reviewed .card-value { color: var(--warn); }
.suites-line { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.875rem; }
.legend { margin: 0 0 0.65rem; color: var(--muted); font-size: 0.85rem; }
.suite-list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); overflow: hidden; }
.suite { border-top: 1px solid var(--border); }
.suite:first-child { border-top: 0; }
.suite-row { display: flex; align-items: baseline; gap: 0.65rem; padding: 0.5rem 0.85rem; flex-wrap: wrap; }
.suite-path { font-family: var(--mono); font-size: 0.82rem; overflow-wrap: anywhere; }
.suite-counts { color: var(--muted); font-size: 0.8rem; margin-left: auto; padding-left: 0.75rem; white-space: nowrap; }
details.suite > summary {
  display: flex; align-items: baseline; gap: 0.65rem; padding: 0.55rem 0.85rem;
  cursor: pointer; flex-wrap: wrap; list-style: none; min-height: 2.5rem;
}
details.suite > summary::-webkit-details-marker { display: none; }
details.suite > summary::before {
  content: "▸"; color: var(--muted); font-size: 0.8rem; width: 0.8rem; flex: none;
}
details.suite[open] > summary::before { content: "▾"; }
details.suite > summary:hover { background: var(--surface-2); }
.suite-body { padding: 0.15rem 0.85rem 0.8rem 2.25rem; display: grid; gap: 0.5rem; }
.failures { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
.failures li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.45rem; font-size: 0.85rem; }
.case-name { overflow-wrap: anywhere; }
.suite-note { margin: 0; font-size: 0.85rem; color: var(--warn); }
.suite-link { margin: 0; font-size: 0.8rem; }
.site-footer { border-top: 1px solid var(--border); padding-block: 1.5rem 2.5rem; color: var(--muted); font-size: 0.85rem; }
.site-footer p { margin: 0 0 0.4rem; max-width: 72ch; }
.empty { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 1.25rem; }
@media (max-width: 40rem) {
  .suite-counts { margin-left: 0; white-space: normal; }
  .suite-body { padding-left: 1rem; }
}
@media (prefers-reduced-motion: no-preference) {
  a, .selector a, details.suite > summary { transition: background-color 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out; }
}
`;

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" role="img" aria-label="Upwind">
  <rect width="32" height="32" rx="8" fill="#1f5fd0"/>
  <path d="M7 20c2.5-5 5-7.5 7.5-7.5S18 15 20 17.5s3 3 5 2.5" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M8 24c2-3.6 4-5.4 6-5.4s3.2 1.8 5 3.6 2.6 2.2 5 1.8" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="0.7"/>
</svg>
`;
