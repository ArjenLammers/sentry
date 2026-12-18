#!/usr/bin/env node
// Capture proof that Sentry stored the transactions (performance actions, 2.0.2/3.0.1) of one e2e run.
//
//   node sentry-transactions.mjs --setup <setup.json> --run <e2e.run id> --expect <file> --since <ISO time>
//                                [--label 26.11] [--out <dir>] [--wait 90]
//
// --expect <file>: {"transactions": [{"project", "name", "op", "status"?, "spans": [{"op", "description", "status"?}]}]}
//   Every transaction must be stored (newest one with that name received after --since), with that op and status,
//   and contain every listed span (op + description, and status when given). "status": null = not checked.
//   e2e.run is checked too when the event has the tag (the SDKs don't all put scope/option tags on transactions);
//   --since (the start of the trigger run) keeps transactions of earlier runs out.
// Needs a Sentry that stores transactions: self-hosted feature-complete (not errors-only, not up-trimmed.sh).
//
// setup.json is written by tools/sentry-local/setup-sentry.sh: {"url", "org", "projects": {slug: {id, dsn}}, "api_token"}
// The UI password is read from SENTRY_ADMIN_PASSWORD (user admin@sentry.local).
//
// Output (default e2e/reports/<timestamp>_<label>_transactions_<run>/):
//   events/<project>-<event>.json   transaction as stored by Sentry (API)
//   screenshots/<project>-<event>.png  transaction page in the Sentry UI, verified (shows name and span descriptions)
//   summary.json, index.html
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) =>
  a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc, []));
if (!args.setup || !args.run || !args.expect || !args.since) {
  console.error("usage: node sentry-transactions.mjs --setup <setup.json> --run <id> --expect <file> --since <ISO> [--label x] [--out dir] [--wait 90]");
  process.exit(2);
}
const cfg = JSON.parse(fs.readFileSync(args.setup, "utf8"));
const expect = JSON.parse(fs.readFileSync(args.expect, "utf8"));
const run = String(args.run);
const since = Date.parse(args.since);
if (Number.isNaN(since)) throw new Error(`--since ${args.since} is not a date`);
const label = String(args.label || "sentry");
const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
const out = path.resolve(args.out || path.join(here, "reports", `${stamp}_${label}_transactions_${run}`));
const waitSeconds = Number(args.wait || 90);
fs.mkdirSync(path.join(out, "screenshots"), { recursive: true });
fs.mkdirSync(path.join(out, "events"), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const api = async (p) => {
  const res = await fetch(cfg.url + p, { headers: { Authorization: `Bearer ${cfg.api_token}` } });
  if (!res.ok) throw new Error(`${res.status} ${p}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
};
// Discover query for transactions of one project and name. 23.x: default dataset; 24+ wants dataset=transactions.
const listTransactions = async (x) => {
  const q = new URLSearchParams({ query: `event.type:transaction transaction:"${x.name}"`, statsPeriod: "1d", sort: "-timestamp", per_page: "20" });
  for (const f of ["id", "transaction", "timestamp", "project"]) q.append("field", f);
  q.append("project", cfg.projects[x.project].id);
  let lastError;
  for (const extra of ["dataset=transactions", ""]) {
    try { return (await api(`/api/0/organizations/${cfg.org}/events/?${q}${extra ? "&" + extra : ""}`)).data || []; }
    catch (e) { lastError = e; }
  }
  throw lastError;
};

// 1. API
const results = [];
for (const x of expect.transactions) {
  let rows = [];
  for (let t = 0; t <= waitSeconds; t += 5) {
    rows = (await listTransactions(x)).filter((r) => Date.parse(r.timestamp) >= since - 5000);
    if (rows.length || t + 5 > waitSeconds) break;
    await sleep(5000);
  }
  const r = { ...x, ok: false, problems: [], count: rows.length };
  results.push(r);
  if (!rows.length) { r.problems.push("not received"); continue; }
  const ev = await api(`/api/0/projects/${cfg.org}/${x.project}/events/${rows[0].id}/`);
  const file = `${x.project}-${ev.eventID}`;
  fs.writeFileSync(path.join(out, "events", file + ".json"), JSON.stringify(ev, null, 1));
  const trace = (ev.contexts && ev.contexts.trace) || {};
  const tags = Object.fromEntries((ev.tags || []).map((tg) => [tg.key, tg.value]));
  const spans = (ev.entries || []).filter((e) => e.type === "spans").flatMap((e) => e.data || []);
  Object.assign(r, {
    file, eventId: ev.eventID, projectId: cfg.projects[x.project].id, received: ev.dateReceived,
    got: { name: ev.title, op: trace.op, status: trace.status, run: tags["e2e.run"] || null, user: tags.username || (ev.user && ev.user.username) || null,
      sdk: ev.sdk ? `${ev.sdk.name} ${ev.sdk.version}` : null,
      spans: spans.map((s) => ({ op: s.op, description: s.description, status: s.status, parent: s.parent_span_id === trace.span_id ? "transaction" : s.parent_span_id })) },
  });
  if (r.got.op !== x.op) r.problems.push(`op ${r.got.op}`);
  if (x.status != null && r.got.status !== x.status) r.problems.push(`status ${r.got.status}`);
  if (r.got.run && r.got.run !== run) r.problems.push(`e2e.run ${r.got.run}`);
  for (const s of x.spans || []) {
    const m = r.got.spans.find((g) => g.op === s.op && g.description === s.description);
    if (!m) r.problems.push(`span ${s.op} "${s.description}" missing`);
    else if (s.status != null && m.status !== s.status) r.problems.push(`span ${s.op} status ${m.status}`);
  }
  r.ok = !r.problems.length;
  console.log(`${r.ok ? "✓" : "✗"} ${x.project} "${x.name}" ${r.got.op}/${r.got.status}, ${r.got.spans.length} span(s)${r.got.run ? `, e2e.run=${r.got.run}` : ""}${r.ok ? "" : ": " + r.problems.join("; ")}`);
}

// 2. UI screenshots: the transaction page. 23.x: performance event details; 24+ may redirect to the trace view.
const browser = await chromium.launch({ channel: args.channel || "chrome", headless: !args.headed });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(`${cfg.url}/auth/login/`);
const user = page.locator('input[name="username"], input[name="email"]').first();
if (await user.waitFor({ timeout: 15000 }).then(() => true, () => false)) {
  if (!process.env.SENTRY_ADMIN_PASSWORD) throw new Error("SENTRY_ADMIN_PASSWORD is not set");
  await user.fill(process.env.SENTRY_ADMIN_PASSWORD_USER || "admin@sentry.local");
  await page.fill('input[name="password"]', process.env.SENTRY_ADMIN_PASSWORD);
  const submit = user.locator("xpath=ancestor::form[1]").locator('button[type="submit"]').last();
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/auth/login")), submit.click()]);
}
const settle = async (texts) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  let ok = true;
  for (const t of texts.filter(Boolean)) {
    ok = await page.getByText(t, { exact: false }).first().waitFor({ timeout: 20000 }).then(() => true, () => false) && ok;
  }
  await sleep(1500);
  for (const name of ["Got It", "Dismiss", "Skip"]) {
    for (const b of await page.getByRole("button", { name, exact: true }).all())
      if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
  }
  await page.mouse.move(5, 995);
  await sleep(500);
  return ok;
};
for (const r of results.filter((x) => x.eventId)) {
  const texts = [r.name, ...(r.spans || []).map((s) => s.description)];
  const urls = [`${cfg.url}/organizations/${cfg.org}/performance/${r.project}:${r.eventId}/`,
    `${cfg.url}/organizations/${cfg.org}/discover/${r.project}:${r.eventId}/`];
  for (const u of urls) {
    await page.goto(u);
    r.screenshotVerified = await settle(texts);
    r.screenshotUrl = page.url().replace(cfg.url, "");
    if (r.screenshotVerified) break;
  }
  await page.screenshot({ path: path.join(out, "screenshots", r.file + ".png"), fullPage: true });
  if (!r.screenshotVerified) { r.ok = false; r.problems.push("transaction page not verified (name/spans not shown)"); }
}
await browser.close();

// 3. Report
const problems = results.filter((r) => !r.ok).map((r) => `${r.project} "${r.name}": ${r.problems.join("; ")}`);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const summary = { run, label, sentry: cfg.url, since: args.since, expect: args.expect, captured: new Date().toISOString(), verified: !problems.length, problems, transactions: results };
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><meta charset="utf-8">
<title>Sentry transactions ${esc(run)}</title>
<style>body{font:14px system-ui;margin:24px;max-width:1500px}img{max-width:100%;border:1px solid #ccc}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left;vertical-align:top}
section{margin:32px 0}pre{background:#f6f6f6;padding:8px;max-height:400px;overflow:auto}</style>
<h1>Sentry transactions: e2e.run = ${esc(run)}</h1>
<p>Server ${esc(cfg.url)} (${esc(label)}), received after ${esc(args.since)}, captured ${esc(summary.captured)}.
<b style="color:${problems.length ? "#c00" : "#080"}">${problems.length ? "NOT VERIFIED: " + esc(problems.join("; ")) : "All transactions verified"}</b></p>
<table><tr><th></th><th>Project</th><th>Transaction</th><th>Expected op / status</th><th>Stored op / status</th><th>Spans (op: description, status)</th><th>e2e.run</th><th>SDK</th><th>Screenshot</th></tr>
${results.map((r) => `<tr><td>${r.ok ? "✅" : "❌"}</td><td>${esc(r.project)}</td><td>${esc(r.name)}${r.eventId ? `<br><a href="#${esc(r.file)}">${esc(r.eventId.slice(0, 8))}</a>` : ""}</td>
<td>${esc(r.op)} / ${esc(r.status ?? "(any)")}</td><td>${r.got ? `${esc(r.got.op)} / ${esc(r.got.status)}` : "not received"}</td>
<td>${r.got ? r.got.spans.map((s) => `${esc(s.op)}: ${esc(s.description)}, ${esc(s.status)}`).join("<br>") : ""}</td>
<td>${esc(r.got && r.got.run)}</td><td>${esc(r.got && r.got.sdk)}</td><td>${r.screenshotVerified ? "✅ verified" : "❌"}</td></tr>`).join("\n")}
</table>
${results.filter((r) => r.eventId).map((r) => `<section id="${esc(r.file)}"><h2>${esc(r.project)}: ${esc(r.name)}</h2>
<p>${esc(r.screenshotUrl)}</p><img src="screenshots/${esc(r.file)}.png">
<details><summary>Stored transaction JSON (Sentry API)</summary><pre>${esc(fs.readFileSync(path.join(out, "events", r.file + ".json"), "utf8"))}</pre></details></section>`).join("\n")}
`);
console.log(`Report: ${path.join(out, "index.html")}`);
if (problems.length) { console.error("NOT VERIFIED:\n - " + problems.join("\n - ")); process.exit(1); }
