#!/usr/bin/env node
// Capture proof that Sentry received the events of one e2e run.
//
//   node sentry-evidence.mjs --setup <setup.json> --run <e2e.run id> [--label 23.5.2] [--out <dir>] [--expect <file>]
//
// --expect <file>: check the run against expectations instead of collecting every event:
//   {"present": [{"project", "message", "level", "logger"?}], "absent": [{"project", "message", "logger"?}]}
//   Every "present" entry must arrive with that level, no "absent" entry may arrive. Only the matching events are
//   saved and screenshotted; other events of the run (e.g. other log nodes at a low threshold) are counted per logger.
//
// setup.json is written by tools/sentry-local/setup-sentry.sh:
//   {"url", "org", "projects": {slug: {id, dsn}}, "api_token"}
// The UI password is read from the environment variable SENTRY_ADMIN_PASSWORD (user admin@sentry.local).
//
// Output (default e2e/reports/<timestamp>_<label>_<run>/):
//   screenshots/issues.png                 issue list filtered on e2e.run:<run>, all projects
//   screenshots/<project>-<event>.png      event detail page, full page
//   events/<project>-<event>.json          event as stored by Sentry (API)
//   summary.json, index.html
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) =>
  a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc, []));
if (!args.setup || !args.run) {
  console.error("usage: node sentry-evidence.mjs --setup <setup.json> --run <e2e.run> [--label x] [--out dir] [--wait 60]");
  process.exit(2);
}
const cfg = JSON.parse(fs.readFileSync(args.setup, "utf8"));
const run = String(args.run);
const label = String(args.label || "sentry");
const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
const out = path.resolve(args.out || path.join(here, "reports", `${stamp}_${label}_${run}`));
const waitSeconds = Number(args.wait || 60);
fs.mkdirSync(path.join(out, "screenshots"), { recursive: true });
fs.mkdirSync(path.join(out, "events"), { recursive: true });

const apiPage = async (p) => {
  const res = await fetch(p.startsWith("http") ? p : cfg.url + p, { headers: { Authorization: `Bearer ${cfg.api_token}` } });
  if (!res.ok) throw new Error(`${res.status} ${p}`);
  const next = /<([^>]+)>; rel="next"; results="true"/.exec(res.headers.get("link") || "");
  // keep only path + query: a server without system.url-prefix links to its own host without the port
  const nextUrl = next && new URL(next[1]);
  return { body: await res.json(), next: nextUrl && nextUrl.pathname + nextUrl.search };
};
const api = async (p) => (await apiPage(p)).body;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. API: all events of this run, per project (poll: ingestion is asynchronous)
const query = encodeURIComponent(`e2e.run:${run}`);
const found = [];
const expect = args.expect ? JSON.parse(fs.readFileSync(args.expect, "utf8")) : null;
const expectation = { present: [], absent: [], extras: {} };
const record = async (slug, p, ev, issue) => {
  const full = await api(`/api/0/projects/${cfg.org}/${slug}/events/${ev.eventID || ev.id}/`);
  const file = `${slug}-${full.eventID}`;
  fs.writeFileSync(path.join(out, "events", file + ".json"), JSON.stringify(full, null, 1));
  const tags = Object.fromEntries((full.tags || []).map((t) => [t.key, t.value]));
  const f = {
    project: slug, projectId: p.id, issueId: issue ? issue.id : full.groupID, issueShortId: issue ? issue.shortId : null,
    issueTitle: issue ? issue.title : null, eventId: full.eventID, file,
    title: full.title, message: full.message, level: tags.level, logger: tags.logger, received: full.dateReceived,
    sdk: full.sdk ? `${full.sdk.name} ${full.sdk.version}` : null,
    user: full.user ? (full.user.username || full.user.email || full.user.id) : null,
    breadcrumbs: (full.entries || []).filter((e) => e.type === "breadcrumbs")
      .flatMap((e) => e.data.values || []).map((b) => b.message || b.category).filter(Boolean),
    tags,
  };
  found.push(f);
  return f;
};
const firstLine = (e) => String(e.message || e.title || "").split("\n")[0].trim();
const loggerOf = (e) => ((e.tags || []).find((tg) => tg.key === "logger") || {}).value || "";
if (expect) {
  // list every event of the run per project (paginated), then match the expectations on message + logger
  const listed = {};
  const hit = (events, x) => events.filter((e) => firstLine(e) === x.message && (!x.logger || loggerOf(e) === x.logger));
  for (const slug of Object.keys(cfg.projects)) {
    const wanted = expect.present.filter((x) => x.project === slug);
    let events = [];
    for (let t = 0; t <= waitSeconds; t += 5) {
      events = [];
      let url = `/api/0/projects/${cfg.org}/${slug}/events/?query=${query}&full=false&statsPeriod=1d`;
      while (url && events.length < 5000) { const pg = await apiPage(url); events.push(...pg.body); url = pg.next; }
      if (!events.length) {
        // Sentry 23.x ignores tag queries on this endpoint: page through the last 3 hours and filter here
        const since = Date.now() - 3 * 3600e3;
        url = `/api/0/projects/${cfg.org}/${slug}/events/?full=false`;
        for (let n = 0; url && n < 20000;) {
          const pg = await apiPage(url);
          n += pg.body.length;
          events.push(...pg.body.filter((e) => (e.tags || []).some((tg) => tg.key === "e2e.run" && tg.value === run)));
          const last = pg.body[pg.body.length - 1];
          url = last && Date.parse(last.dateCreated) > since ? pg.next : null;
        }
      }
      if (wanted.every((x) => hit(events, x).length) || t + 5 > waitSeconds) break;
      await sleep(5000);
    }
    listed[slug] = events;
    console.log(`API: ${slug}: ${events.length} event(s) for e2e.run=${run} (${wanted.length} expected messages)`);
  }
  for (const x of expect.present) {
    const m = hit(listed[x.project] || [], x);
    if (!m.length) { expectation.present.push({ ...x, ok: false, count: 0, reason: "not received" }); continue; }
    const f = await record(x.project, cfg.projects[x.project], m[0]);
    const ok = f.level === x.level;
    expectation.present.push({ ...x, ok, got: f.level, count: m.length, eventId: f.eventId, reason: ok ? "" : `level ${f.level}` });
  }
  for (const x of expect.absent || []) {
    const m = hit(listed[x.project] || [], x);
    expectation.absent.push({ ...x, ok: !m.length, count: m.length, reason: m.length ? `received ${m.length}x` : "" });
  }
  // everything else the run produced, per project and logger
  const matched = new Set(expect.present.flatMap((x) => hit(listed[x.project] || [], x).map((e) => e.eventID)));
  for (const [slug, events] of Object.entries(listed)) {
    for (const e of events) {
      if (matched.has(e.eventID)) continue;
      const key = `${slug} / ${loggerOf(e) || "(no logger)"}`;
      expectation.extras[key] = (expectation.extras[key] || 0) + 1;
    }
  }
}
for (const [slug, p] of (expect ? [] : Object.entries(cfg.projects))) {
  let issues = [];
  for (let t = 0; t <= waitSeconds; t += 2) {
    issues = await api(`/api/0/projects/${cfg.org}/${slug}/issues/?query=${query}&statsPeriod=14d`);
    if (issues.length || args["allow-empty"]) break;
    if (t + 2 > waitSeconds) break;
    await sleep(2000);
  }
  for (const issue of issues) {
    const events = await api(`/api/0/issues/${issue.id}/events/?query=${query}&full=true`);
    for (const ev of events) await record(slug, p, ev, issue);
  }
}
console.log(`API: ${found.length} event(s) ${expect ? "matched the expectations" : "for e2e.run=" + run}`);

// 2. UI screenshots
const browser = await chromium.launch({ channel: args.channel || "chrome", headless: !args.headed });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(`${cfg.url}/auth/login/`);
// Login: 23.x serves a username form; 24+ renders an email form client-side, next to an SSO submit button.
const user = page.locator('input[name="username"], input[name="email"]').first();
if (await user.waitFor({ timeout: 15000 }).then(() => true, () => false)) {
  if (!process.env.SENTRY_ADMIN_PASSWORD) throw new Error("SENTRY_ADMIN_PASSWORD is not set");
  await user.fill(process.env.SENTRY_ADMIN_PASSWORD_USER || "admin@sentry.local");
  await page.fill('input[name="password"]', process.env.SENTRY_ADMIN_PASSWORD);
  const submit = user.locator("xpath=ancestor::form[1]").locator('button[type="submit"]').last();
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/auth/login")), submit.click()]);
}
// Wait until `texts` are all visible; returns true when the page really shows them.
// A screenshot only counts as evidence when it's verified.
const settle = async (texts) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  let ok = true;
  for (const t of texts.filter(Boolean)) {
    ok = await page.getByText(t, { exact: false }).first().waitFor({ timeout: 20000 })
      .then(() => true, () => false) && ok;
  }
  await sleep(1500); // let charts and lazy panels render
  // dismiss onboarding tooltips/guides that cover the page
  for (const name of ["Got It", "Dismiss", "Skip"]) {
    for (const b of await page.getByRole("button", { name, exact: true }).all())
      if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
  await page.mouse.move(5, 995); // park the pointer so no hover tooltip shows
  await sleep(500);
  if (await page.getByText("Complete setup by filling out the required configuration").first().isVisible().catch(() => false))
    throw new Error("Sentry shows its first-run setup wizard; run tools/sentry-local/setup-sentry.sh");
  return ok;
};
const problems = [];
for (const x of expectation.present) if (!x.ok) problems.push(`expected ${x.project}${x.logger ? "/" + x.logger : ""} "${x.message}" (${x.level}): ${x.reason}`);
for (const x of expectation.absent) if (!x.ok) problems.push(`unexpected ${x.project}${x.logger ? "/" + x.logger : ""} "${x.message}": ${x.reason}`);

await page.goto(`${cfg.url}/organizations/${cfg.org}/issues/?project=-1&statsPeriod=14d&query=${query}`);
// the list shows one row per issue (several events can be grouped into one issue), with its short id
const listOk = await settle(expect ? [run] : [...new Set(found.map((f) => f.issueShortId))]);
await page.screenshot({ path: path.join(out, "screenshots", "issues.png") });
if (!listOk) problems.push("issue list does not show all expected titles");

for (const f of found) {
  await page.goto(`${cfg.url}/organizations/${cfg.org}/issues/${f.issueId}/events/${f.eventId}/?project=${f.projectId}`);
  // the event page shows the (short) event id and the run tag value
  f.screenshotVerified = await settle([f.eventId.slice(0, 8), run]);
  await page.screenshot({ path: path.join(out, "screenshots", f.file + ".png"), fullPage: true });
  if (!f.screenshotVerified) problems.push(`event page ${f.project}/${f.eventId} not verified`);
}
await browser.close();

// 3. Report
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const summary = { run, label, sentry: cfg.url, captured: new Date().toISOString(), verified: !problems.length, problems, events: found,
  ...(expect ? { expect: args.expect, expectation } : {}) };
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><meta charset="utf-8">
<title>Sentry evidence ${esc(run)}</title>
<style>body{font:14px system-ui;margin:24px;max-width:1500px}img{max-width:100%;border:1px solid #ccc}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left;vertical-align:top}
section{margin:32px 0}pre{background:#f6f6f6;padding:8px;max-height:400px;overflow:auto}</style>
<h1>Sentry evidence: e2e.run = ${esc(run)}</h1>
<p>Server ${esc(cfg.url)} (${esc(label)}), captured ${esc(summary.captured)}, ${found.length} event(s).
<b style="color:${problems.length ? "#c00" : "#080"}">${problems.length ? "NOT VERIFIED: " + esc(problems.join("; ")) : "All screenshots verified"}</b></p>
${expect ? `<h2>Expectations (${esc(path.basename(String(args.expect)))})</h2>
<table><tr><th></th><th>Project</th><th>Logger</th><th>Message</th><th>Expected</th><th>Received</th></tr>
${expectation.present.map((x) => `<tr><td>${x.ok ? "✅" : "❌"}</td><td>${esc(x.project)}</td><td>${esc(x.logger)}</td><td>${esc(x.message)}</td><td>level ${esc(x.level)}</td><td>${x.count ? `${esc(x.got)} (${x.count}x)` : "not received"}</td></tr>`).join("\n")}
${expectation.absent.map((x) => `<tr><td>${x.ok ? "✅" : "❌"}</td><td>${esc(x.project)}</td><td>${esc(x.logger)}</td><td>${esc(x.message)}</td><td>absent</td><td>${x.count ? `${x.count}x` : "absent"}</td></tr>`).join("\n")}
</table>
<p>Other events of this run (not part of the expectations, no screenshots): ${Object.keys(expectation.extras).length
  ? Object.entries(expectation.extras).map(([k, n]) => `${esc(k)}: ${n}`).join(", ") : "none"}</p>
<h2>Matched events</h2>` : ""}
<table><tr><th>Project</th><th>Level</th><th>Title (issue)</th><th>SDK</th><th>User</th><th>Breadcrumbs</th><th>Received</th><th>Event</th><th>Screenshot</th></tr>
${found.map((f) => `<tr><td>${esc(f.project)}</td><td>${esc(f.level)}</td><td>${esc(f.title)}${f.issueTitle && f.issueTitle !== f.title ? `<br><small>issue: ${esc(f.issueTitle)}</small>` : ""}</td><td>${esc(f.sdk)}</td>
<td>${esc(f.user)}</td><td>${esc(f.breadcrumbs.join(" › "))}</td><td>${esc(f.received)}</td><td><a href="#${esc(f.file)}">${esc(f.eventId.slice(0, 8))}</a></td>
<td>${f.screenshotVerified ? "✅ verified" : "❌ not verified"}</td></tr>`).join("\n")}
</table>
<section><h2>Issue list filtered on e2e.run:${esc(run)}</h2><img src="screenshots/issues.png"></section>
${found.map((f) => `<section id="${esc(f.file)}"><h2>${esc(f.project)}: ${esc(f.title)}</h2>
<img src="screenshots/${esc(f.file)}.png">
<details><summary>Stored event JSON (Sentry API)</summary><pre>${esc(fs.readFileSync(path.join(out, "events", f.file + ".json"), "utf8"))}</pre></details></section>`).join("\n")}
`);
console.log(`Report: ${path.join(out, "index.html")}`);
if (problems.length) console.error("NOT VERIFIED:\n - " + problems.join("\n - "));
if ((!found.length && !args["allow-empty"]) || problems.length) process.exit(1);
