import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";

const { scannedAt, results } = JSON.parse(readFileSync("data/results.json", "utf-8"));
const sitesConfig = JSON.parse(readFileSync("sites.json", "utf-8")).map((entry) =>
  typeof entry === "string"
    ? { url: entry, ignore: [], note: "" }
    : { ignore: [], note: "", ...entry }
);
const siteIgnores = new Map(sitesConfig.map((s) => [s.url, s.ignore]));
const fixes = existsSync("fixes.json")
  ? JSON.parse(readFileSync("fixes.json", "utf-8"))
  : [];

const slug = (host) => host.replace(/[^a-z0-9.-]+/gi, "-").toLowerCase();
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const STATUS = {
  pass: {
    icon: "✓",
    label: "passing",
    color: "var(--good)",
    badge: ["brightgreen", "passing"],
  },
  minor: {
    icon: "△",
    label: "minor",
    color: "var(--warning)",
    badge: ["yellow", "minor"],
  },
  broken: {
    icon: "✗",
    label: "broken",
    color: "var(--critical)",
    badge: ["red", "broken"],
  },
  error: {
    icon: "!",
    label: "scan error",
    color: "var(--warning)",
    badge: ["yellow", "scan error"],
  },
  missing: {
    icon: "–",
    label: "no llms.txt",
    color: "var(--muted)",
    badge: ["lightgrey", "missing"],
  },
};

const BASE_CSS = `:root {
  color-scheme: light;
  --surface: #fcfcfb; --surface-2: #f4f3ef; --text: #0b0b0b; --secondary: #52514e; --muted: #8a897f;
  --good: #0ca30c; --critical: #d03b3b; --warning: #b07700; --line: #e5e4df; --link: #1c5aa6;
}
@media (prefers-color-scheme: dark) {
  :root { color-scheme: dark;
    --surface: #1a1a19; --surface-2: #242321; --text: #ffffff; --secondary: #c3c2b7; --muted: #8a897f;
    --good: #2ec24c; --critical: #f05a5a; --warning: #fab219; --line: #33322f; --link: #7cb3f5;
  }
}
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 74rem; padding: 2rem 1rem 4rem; background: var(--surface);
  color: var(--text); font: 16px/1.55 system-ui, -apple-system, sans-serif; }
h1 { font-size: 1.65rem; margin: 0 0 .35rem; }
h2 { font-size: 1.15rem; margin: 2.2rem 0 .7rem; }
.sub { color: var(--secondary); margin: 0 0 1.5rem; }
.tiles { display: flex; flex-wrap: wrap; gap: .85rem; margin: 0 0 1.4rem; }
.tile { border: 1px solid var(--line); border-radius: 8px; padding: .65rem 1.05rem; min-width: 8rem; }
.tile b { display: block; font-size: 1.45rem; font-variant-numeric: tabular-nums; }
.tile span { color: var(--secondary); font-size: .84rem; }
.controls { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin: 0 0 1.1rem; }
.pill { border: 1px solid var(--line); background: transparent; color: var(--text); border-radius: 999px;
  padding: .3rem .8rem; font: inherit; font-size: .86rem; cursor: pointer; }
.pill.active { background: var(--text); color: var(--surface); border-color: var(--text); }
.search { margin-left: auto; border: 1px solid var(--line); background: var(--surface); color: var(--text);
  border-radius: 6px; padding: .35rem .65rem; font: inherit; font-size: .88rem; min-width: 14rem; }
.tablewrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: .94rem; }
th, td { text-align: left; padding: .52rem .7rem; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--secondary); font-weight: 600; white-space: nowrap; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.status { font-weight: 600; white-space: nowrap; }
.note { color: var(--secondary); font-size: .85rem; word-break: break-word; max-width: 30rem; }
.report-link { font-size: .84rem; color: var(--link); white-space: nowrap; margin-left: .45rem; }
a { color: var(--link); text-decoration: none; }
a:hover { text-decoration: underline; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .86em; }
pre { background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: .9rem 1rem;
  overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
.btn { border: 1px solid var(--line); background: var(--surface-2); color: var(--text); border-radius: 6px;
  padding: .42rem .85rem; font: inherit; font-size: .88rem; cursor: pointer; }
.btn:hover { border-color: var(--secondary); }
.actions { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin: 1rem 0 1.4rem; }
.badge-pill { display: inline-block; padding: .12rem .5rem; border-radius: 4px; background: var(--surface-2);
  border: 1px solid var(--line); font-size: .82rem; font-family: ui-monospace, monospace; }
.fixes { list-style: none; padding: 0; margin: 0; }
.fixes li { padding: .55rem 0; border-bottom: 1px solid var(--line); font-size: .93rem; }
.fixes .meta { color: var(--secondary); font-size: .84rem; }
footer { margin-top: 2.5rem; padding-top: 1.2rem; border-top: 1px solid var(--line); color: var(--secondary); font-size: .9rem; }`;

// Generate badges
mkdirSync("docs/badges", { recursive: true });
for (const r of results) {
  const [color] = [STATUS[r.status].badge[0]];
  const message =
    (r.status === "broken" || r.status === "minor") && r.deadCount > 0
      ? `${r.deadCount} dead link${r.deadCount === 1 ? "" : "s"}`
      : STATUS[r.status].badge[1];
  writeFileSync(
    `docs/badges/${slug(r.host)}.json`,
    JSON.stringify({ schemaVersion: 1, label: "llms.txt", message, color })
  );
}

// Generate per-site detail report pages
rmSync("docs/sites", { recursive: true, force: true });
mkdirSync("docs/sites", { recursive: true });

function buildIssueMarkdown(r, scanDate) {
  const failures = r.failures || [];
  const shown = failures.slice(0, 30);
  const lines = [
    `Hi! Running an automated health check against \`${r.source || r.site}\` on ${scanDate} turned up **${r.deadCount} broken link${r.deadCount === 1 ? "" : "s"}** (out of ${r.checked} checked):`,
    "",
  ];
  for (const f of shown) {
    const lineRef = f.line ? ` (line ${f.line})` : "";
    const redir = f.finalUrl ? ` → \`${f.finalUrl}\`` : "";
    lines.push(`- \`${f.url}\`${redir}${lineRef} — \`${f.problems.join(", ")}\``);
  }
  if (failures.length > shown.length) {
    lines.push(`- …and ${failures.length - shown.length} more (full list: https://portdeveloper.github.io/llms-txt-scoreboard/sites/${slug(r.host)}.html)`);
  }
  lines.push(
    "",
    "### Repro",
    "```bash",
    `npx llms-txt-check ${r.site}`,
    "```",
    "",
    `Live report: https://portdeveloper.github.io/llms-txt-scoreboard/sites/${slug(r.host)}.html`
  );
  return lines.join("\n");
}

const scanDate = scannedAt.slice(0, 10);

for (const r of results) {
  const s = STATUS[r.status];
  const failures = r.failures || [];
  const transient = r.transientFailures || [];
  const mdReport = buildIssueMarkdown(r, scanDate);
  const reportSlug = slug(r.host);
  const ignores = siteIgnores.get(r.site) || [];
  const ignoreBlock =
    ignores.length > 0
      ? `\n          ignore: |\n${ignores.map((p) => `            ${p}`).join("\n")}`
      : "";
  const ciYaml = `# .github/workflows/llms-txt.yml
on:
  schedule:
    - cron: "0 8 * * 1"
  workflow_dispatch:

jobs:
  llms-txt:
    runs-on: ubuntu-latest
    steps:
      - uses: portdeveloper/llms-txt-check-action@v1
        with:
          url: ${r.site}${ignoreBlock}`;

  const failureRows = failures
    .map((f) => {
      const redir = f.finalUrl
        ? `<div class="note">→ <a href="${esc(f.finalUrl)}">${esc(f.finalUrl)}</a></div>`
        : "";
      return `<tr>
        <td class="num">${f.line || "–"}</td>
        <td><a href="${esc(f.url)}">${esc(f.url)}</a>${redir}</td>
        <td class="note">${esc(f.title || "")}</td>
        <td><span class="badge-pill">${esc(f.problems.join(", "))}</span></td>
      </tr>`;
    })
    .join("\n");

  const transientSection =
    transient.length > 0
      ? `<h2>Transient scan errors (${transient.length})</h2>
<p class="sub">These timed out, rate-limited (429), or returned 5xx even after retry — excluded from the verified dead-link count.</p>
<div class="tablewrap"><table>
  <thead><tr><th class="num">line</th><th>url</th><th>error</th></tr></thead>
  <tbody>
${transient
  .map(
    (f) => `<tr>
      <td class="num">${f.line || "–"}</td>
      <td><a href="${esc(f.url)}">${esc(f.url)}</a></td>
      <td><span class="badge-pill">${esc(f.problems.join(", "))}</span></td>
    </tr>`
  )
  .join("\n")}
  </tbody>
</table></div>`
      : "";

  const detailHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(r.host)} — llms.txt scoreboard</title>
<style>${BASE_CSS}</style>
</head>
<body>
<p class="sub"><a href="../">← Back to scoreboard</a></p>
<h1>${esc(r.host)}</h1>
<p class="sub">
  <span class="status" style="color:${s.color}">${s.icon}&nbsp;${s.label}</span>
  &middot; scanned ${esc(scanDate)}
  &middot; <a href="${esc(r.source || r.site)}">llms.txt</a>
  &middot; <a href="${esc(r.site)}">site</a>
</p>

<div class="tiles">
  <div class="tile"><b>${r.totalLinks}</b><span>links listed</span></div>
  <div class="tile"><b>${r.checked}</b><span>checked</span></div>
  <div class="tile"><b style="color:${r.deadCount > 0 ? s.color : "var(--good)"}">${r.deadCount}</b><span>verified dead</span></div>
  ${r.skippedCount ? `<div class="tile"><b>${r.skippedCount}</b><span>skipped (mailto/MCP)</span></div>` : ""}
  ${r.ignoredCount ? `<div class="tile"><b>${r.ignoredCount}</b><span>ignored by note</span></div>` : ""}
</div>

${r.note ? `<p class="sub"><strong>Note:</strong> ${esc(r.note)}</p>` : ""}
${r.sourceProblems?.length ? `<p class="sub"><strong>Source error:</strong> <code>${esc(r.sourceProblems.join("; "))}</code></p>` : ""}

<div class="actions">
  <code>npx llms-txt-check ${esc(r.site)}</code>
  ${
    failures.length > 0
      ? `<button class="btn" id="copy-md" type="button">Copy Markdown issue report</button><span id="copy-status" class="note"></span>`
      : ""
  }
</div>

${
  failures.length > 0
    ? `<h2>Verified dead links (${failures.length})</h2>
<div class="tablewrap">
<table>
  <thead><tr><th class="num">line</th><th>url</th><th>title</th><th>problem</th></tr></thead>
  <tbody>
${failureRows}
  </tbody>
</table>
</div>`
    : r.status === "pass"
      ? `<p>All checked URLs served content with zero verified failures.</p>`
      : ""
}

${transientSection}

<h2>Prevent regressions in CI</h2>
<p class="sub">Drop <a href="https://github.com/portdeveloper/llms-txt-check-action">llms-txt-check-action</a> into GitHub Actions (post-deploy, weekly cron, or offline pre-deploy with <code>dir: ./dist</code>):</p>
<div class="actions">
  <button class="btn" id="copy-ci" type="button">Copy workflow YAML</button>
  <span id="copy-ci-status" class="note"></span>
</div>
<pre><code>${esc(ciYaml)}</code></pre>

<footer>
  <p>Scanned by <a href="https://github.com/portdeveloper/llms-txt-check">llms-txt-check</a> &middot;
  Badge JSON: <code><a href="../badges/${esc(reportSlug)}.json">badges/${esc(reportSlug)}.json</a></code> &middot;
  Built by <a href="https://portdeveloper.github.io/">port</a>.</p>
</footer>

<script>
const CI_YAML = ${JSON.stringify(ciYaml)};
document.getElementById("copy-ci").addEventListener("click", async () => {
  await navigator.clipboard.writeText(CI_YAML);
  document.getElementById("copy-ci-status").textContent = "Copied!";
  setTimeout(() => { document.getElementById("copy-ci-status").textContent = ""; }, 2000);
});
${
  failures.length > 0
    ? `const MD_REPORT = ${JSON.stringify(mdReport)};
document.getElementById("copy-md").addEventListener("click", async () => {
  await navigator.clipboard.writeText(MD_REPORT);
  document.getElementById("copy-status").textContent = "Copied!";
  setTimeout(() => { document.getElementById("copy-status").textContent = ""; }, 2000);
});`
    : ""
}
</script>
</body>
</html>`;

  writeFileSync(`docs/sites/${reportSlug}.html`, detailHtml);
}

// Build homepage
const counts = {
  total: results.length,
  pass: results.filter((r) => r.status === "pass").length,
  minor: results.filter((r) => r.status === "minor").length,
  broken: results.filter((r) => r.status === "broken").length,
  error: results.filter((r) => r.status === "error").length,
  missing: results.filter((r) => r.status === "missing").length,
  dead: results.reduce((n, r) => n + r.deadCount, 0),
};

const row = (r) => {
  const s = STATUS[r.status];
  const reportHref = `sites/${slug(r.host)}.html`;
  let note =
    r.status === "broken" || r.status === "minor"
      ? r.deadCount > 0
        ? esc(r.failureSamples[0] || "")
        : esc(r.sourceProblems.join("; "))
      : r.status === "missing"
        ? "llms.txt returns 404"
        : r.status === "error"
          ? esc(
              r.sourceProblems.length
                ? r.sourceProblems.join("; ")
                : `${r.transientCount} transient timeout/5xx`
            )
          : "";
  if (r.note) note = note ? `${note} · ${esc(r.note)}` : esc(r.note);
  const links =
    r.status === "missing" || (r.status === "error" && r.checked === 0)
      ? "–"
      : `${r.checked} of ${r.totalLinks}`;
  const dead =
    r.status === "broken" || r.status === "minor"
      ? `<a href="${reportHref}">${r.deadCount}</a>`
      : r.status === "pass"
        ? "0"
        : "–";
  const detailLink =
    r.status === "broken" || r.status === "minor" || r.status === "error"
      ? `<a class="report-link" href="${reportHref}">report →</a>`
      : "";
  return `<tr data-status="${esc(r.status)}" data-host="${esc(r.host.toLowerCase())}">
    <td><a href="${esc(r.site)}">${esc(r.host)}</a>${detailLink}</td>
    <td><span class="status" style="color:${s.color}">${s.icon}&nbsp;${s.label}</span></td>
    <td class="num">${links}</td>
    <td class="num">${dead}</td>
    <td class="note">${note}</td>
  </tr>`;
};

const fixesSection =
  fixes.length > 0
    ? `<h2>Reported &amp; upstream tracking (${fixes.length})</h2>
<ul class="fixes">
${fixes
  .map(
    (f) => `  <li>
    <strong>${esc(f.site)}</strong> — ${esc(f.summary)}
    <span class="meta">(<a href="${esc(f.url)}">issue/PR</a> · ${esc(f.outcome)} · ${esc(f.date)})</span>
  </li>`
  )
  .join("\n")}
</ul>`
    : "";

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>llms.txt scoreboard</title>
<meta name="description" content="Weekly health scan of major docs sites' llms.txt files: verified dead links, HTML shells, and missing files, checked against what each site actually serves.">
<style>${BASE_CSS}</style>
</head>
<body>
<h1>llms.txt scoreboard</h1>
<p class="sub">Weekly scan of major developer &amp; AI docs sites: does the deployed site actually serve what its <code>llms.txt</code> promises?
Checked with <a href="https://github.com/portdeveloper/llms-txt-check">llms-txt-check</a> on ${esc(scanDate)} (skips <code>mailto:</code>, intentional MCP 401/405/406 endpoints, and GitHub blob viewers; retries transient errors).</p>

<div class="tiles">
  <div class="tile"><b>${counts.total}</b><span>sites scanned</span></div>
  <div class="tile"><b style="color:var(--good)">${counts.pass}</b><span>✓ passing</span></div>
  <div class="tile"><b style="color:var(--warning)">${counts.minor}</b><span>△ minor (1–2, &lt;5%)</span></div>
  <div class="tile"><b style="color:var(--critical)">${counts.broken}</b><span>✗ broken</span></div>
  ${counts.error > 0 ? `<div class="tile"><b style="color:var(--warning)">${counts.error}</b><span>! scan error</span></div>` : ""}
  <div class="tile"><b>${counts.missing}</b><span>– no llms.txt</span></div>
  <div class="tile"><b>${counts.dead}</b><span>verified dead links</span></div>
</div>

<div class="controls">
  <button class="pill active" data-filter="all" type="button">All (${counts.total})</button>
  <button class="pill" data-filter="broken" type="button">Broken (${counts.broken})</button>
  <button class="pill" data-filter="minor" type="button">Minor (${counts.minor})</button>
  <button class="pill" data-filter="pass" type="button">Passing (${counts.pass})</button>
  ${counts.error > 0 ? `<button class="pill" data-filter="error" type="button">Scan error (${counts.error})</button>` : ""}
  <button class="pill" data-filter="missing" type="button">Missing (${counts.missing})</button>
  <input class="search" id="search" type="search" placeholder="Filter by host…" aria-label="Filter sites by host">
</div>

<div class="tablewrap">
<table>
  <thead><tr><th>site</th><th>status</th><th class="num">links checked</th><th class="num">dead</th><th>first failure / notes</th></tr></thead>
  <tbody id="rows">
${results.map(row).join("\n")}
  </tbody>
</table>
</div>

${fixesSection}

<footer>
<p>Check your own site: <code>npx llms-txt-check https://your-docs-site.com</code>, or add
<a href="https://github.com/portdeveloper/llms-txt-check-action">the GitHub Action</a> to CI.
Broken and want a rescan after fixing, or missing from the list? <a href="https://github.com/portdeveloper/llms-txt-scoreboard/issues">Open an issue</a>.</p>
<p>Status badges per site are served from <code>badges/&lt;host&gt;.json</code> for shields.io endpoints. Built by <a href="https://portdeveloper.github.io/">port</a>.</p>
</footer>

<script>
const rows = Array.from(document.querySelectorAll("#rows tr"));
let activeFilter = "all";
const searchEl = document.getElementById("search");
function apply() {
  const q = searchEl.value.trim().toLowerCase();
  for (const tr of rows) {
    const statusOk = activeFilter === "all" || tr.dataset.status === activeFilter;
    const textOk = !q || tr.dataset.host.includes(q);
    tr.style.display = statusOk && textOk ? "" : "none";
  }
}
document.querySelectorAll(".pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    apply();
  });
});
searchEl.addEventListener("input", apply);
</script>
</body>
</html>`;

writeFileSync("docs/index.html", html);
console.log(`wrote docs/index.html + ${results.length} detail pages + ${results.length} badges`);
