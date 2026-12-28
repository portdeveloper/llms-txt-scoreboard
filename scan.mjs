import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { checkSite } from "llms-txt-check";

const SITE_CONCURRENCY = 4;

const sites = JSON.parse(readFileSync("sites.json", "utf-8")).map((entry) =>
  typeof entry === "string"
    ? { url: entry, ignore: [], note: "" }
    : { ignore: [], note: "", ...entry }
);

const hostOf = (url) => {
  const u = new URL(url);
  return u.host + (u.pathname !== "/" ? u.pathname.replace(/\/$/, "") : "");
};

const isTransientProblem = (p) =>
  p.startsWith("fetch-error") ||
  p === "http-429" ||
  /^http-5\d\d$/.test(p);

async function scanOne({ url: site, ignore, note }) {
  const started = Date.now();
  try {
    let r = await checkSite(site, { concurrency: 6, retries: 1, retryDelayMs: 1500 });
    // Extra source retry if the llms.txt fetch itself timed out transiently.
    if (r.sourceProblems.length > 0 && r.sourceProblems.every(isTransientProblem)) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      r = await checkSite(site, { concurrency: 6, retries: 1, retryDelayMs: 1500 });
    }

    // Per-site ignores: URL prefixes verified as working-as-designed.
    const unignored = r.failures.filter(
      (f) => !ignore.some((p) => f.url.startsWith(p))
    );
    const ignoredCount = r.failures.length - unignored.length;

    // Separate verified failures from transient network/rate-limit hiccups.
    const verifiedFailures = unignored.filter(
      (f) => !f.problems.every(isTransientProblem)
    );
    const transientFailures = unignored.filter((f) =>
      f.problems.every(isTransientProblem)
    );

    const skippedCount = r.checked.filter((c) => c.skipped).length;
    const missing = r.sourceProblems.some((p) => p.startsWith("http-404"));
    const sourceTransient =
      r.sourceProblems.length > 0 && r.sourceProblems.every(isTransientProblem);
    const sourceBroken =
      r.sourceProblems.length > 0 && !missing && !sourceTransient;

    const checkedCount = r.checked.length;
    const deadCount = verifiedFailures.length;
    const transientCount = transientFailures.length;
    const isMinor =
      !sourceBroken &&
      deadCount > 0 &&
      deadCount <= 2 &&
      checkedCount > 0 &&
      deadCount / checkedCount < 0.05;

    let status;
    if (missing) status = "missing";
    else if (sourceBroken) status = "broken";
    else if (sourceTransient) status = "error";
    else if (deadCount > 0) status = isMinor ? "minor" : "broken";
    else if (transientCount > 0) status = "error";
    else status = "pass";

    const serializeFailure = (f) => ({
      url: f.url,
      title: f.title,
      line: f.line,
      status: f.status,
      ...(f.finalUrl ? { finalUrl: f.finalUrl } : {}),
      problems: f.problems,
    });

    return {
      site,
      source: r.source,
      host: hostOf(site),
      status,
      note,
      ignoredCount,
      skippedCount,
      sourceProblems: r.sourceProblems,
      totalLinks: r.totalLinks,
      checked: checkedCount,
      deadCount,
      transientCount,
      failures: verifiedFailures.map(serializeFailure),
      transientFailures: transientFailures.map(serializeFailure),
      failureSamples: verifiedFailures
        .slice(0, 3)
        .map((f) => `${f.url} (${f.problems[0]})`),
      warnings: r.lint.filter((i) => i.severity === "warning").length,
      ms: Date.now() - started,
    };
  } catch (err) {
    return {
      site,
      source: site,
      host: hostOf(site),
      status: "error",
      note,
      ignoredCount: 0,
      skippedCount: 0,
      sourceProblems: [String(err?.message ?? err)],
      totalLinks: 0,
      checked: 0,
      deadCount: 0,
      transientCount: 0,
      failures: [],
      transientFailures: [],
      failureSamples: [],
      warnings: 0,
      ms: Date.now() - started,
    };
  }
}

const results = [];
let cursor = 0;
await Promise.all(
  Array.from({ length: SITE_CONCURRENCY }, async () => {
    while (cursor < sites.length) {
      const entry = sites[cursor++];
      const r = await scanOne(entry);
      results.push(r);
      const tNote = r.transientCount ? `, ${r.transientCount} transient` : "";
      console.log(
        `${r.status.padEnd(7)} ${r.host} (${r.deadCount} dead / ${r.checked} checked${tNote})`
      );
    }
  })
);

const order = { broken: 0, minor: 1, error: 2, pass: 3, missing: 4 };
results.sort(
  (a, b) =>
    order[a.status] - order[b.status] ||
    b.deadCount - a.deadCount ||
    a.host.localeCompare(b.host)
);

mkdirSync("data", { recursive: true });
writeFileSync(
  "data/results.json",
  JSON.stringify(
    { scannedAt: new Date().toISOString(), sample: null, results },
    null,
    2
  )
);
console.log(`\nwrote data/results.json (${results.length} sites)`);
