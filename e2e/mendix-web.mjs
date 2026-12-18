#!/usr/bin/env node
// Drive MyFirstModule.Home_Web: configure Sentry and/or run the web + runtime test triggers for one e2e run.
//
//   node mendix-web.mjs configure --setup <setup.json> [--app http://127.0.0.1:8080] [--environment e2e]
//                                 [--log-level Warning] [--runtime-log-level Info] [--traces-sample-rate 1.0]
//   node mendix-web.mjs run --run <e2e.run id> [--app ...] [--out <dir>] [--headed]
//
// setup.json is written by tools/sentry-local/setup-sentry.sh ({projects: {"mendix-runtime": {dsn}, "mendix-web": {dsn}}}).
// Login: demo_administrator, password from the environment variable MENDIX_DEMO_PASSWORD.
//
// configure: writes the Runtime, Web and Native (generic) configuration through the Sentry.Administration snippet.
//            --log-level sets the log level threshold of all three (caption: Trace, Debug, Info, Warning, Error,
//            Critical); --runtime-log-level overrides it for the runtime. Without them the thresholds stay as they are.
//            The runtime part only takes effect after an app restart (Sentry.AfterStartup).
//            --traces-sample-rate (2.0.2/3.0.1, performance actions) sets the runtime Traces sample rate and
//            "tracesSampleRate" in the Web and Native configuration JSON (other keys of that JSON are kept).
// run:       sets tag e2e.run=<run> (web + runtime), then clicks every test button.
//            Output (default e2e/reports/<timestamp>_trigger_<run>/): a screenshot per step, console.log,
//            steps.json. This is the "trigger" evidence; sentry-evidence.mjs collects what Sentry stored.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [mode, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((acc, a, i, all) =>
  a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc, []));
if (!["configure", "run"].includes(mode) || (mode === "configure" && !args.setup) || (mode === "run" && !args.run)) {
  console.error("usage: node mendix-web.mjs configure --setup <setup.json> | run --run <id>  [--app url] [--out dir] [--headed]");
  process.exit(2);
}
if (!process.env.MENDIX_DEMO_PASSWORD) throw new Error("MENDIX_DEMO_PASSWORD is not set");
const app = String(args.app || "http://127.0.0.1:8080").replace(/\/$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: args.channel || "chrome", headless: !args.headed });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const consoleLines = [];
page.on("console", (m) => consoleLines.push(`${new Date().toISOString()} ${m.type()} ${m.text()}`));
page.on("pageerror", (e) => consoleLines.push(`${new Date().toISOString()} pageerror ${e.message}`));
// requests to Sentry ingest endpoints (envelope/store), as seen by the browser
const sentryRequests = [];
page.on("request", (r) => { if (/\/api\/\d+\/(envelope|store)\//.test(r.url())) sentryRequests.push({ at: new Date().toISOString(), url: r.url().replace(/sentry_key=[^&]+/, "sentry_key=…") }); });
page.on("response", (r) => { const q = sentryRequests.find((s) => !s.status && r.url().includes(s.url.split("?")[0])); if (q) q.status = r.status(); });

await page.goto(`${app}/login.html`);
await page.fill("#usernameInput", process.env.MENDIX_DEMO_USER || "demo_administrator");
await page.fill("#passwordInput", process.env.MENDIX_DEMO_PASSWORD);
await page.click("#loginButton");
await page.waitForSelector(".mx-name-tabContainer1", { timeout: 60000 });
await sleep(1500);

const tab = async (caption) => { await page.locator(".mx-tabcontainer-tabs li", { hasText: new RegExp(`^${caption}$`) }).first().click(); await sleep(500); };
const radio = async (name, value) => page.locator(`.mx-name-${name} input[value="${value}"]`).check();
const text = async (name, value) => { const i = page.locator(`.mx-name-${name} input:visible`); await i.fill(String(value)); await i.press("Tab"); };
// Data Widgets combo box: open it, pick the option by caption
const combo = async (name, caption) => {
  await page.locator(`.mx-name-${name}:visible`).first().click();
  await page.getByRole("option", { name: caption, exact: true }).first().click();
  await sleep(300);
  const shown = await page.locator(`.mx-name-${name}:visible input`).first().inputValue().catch(() => "");
  if (shown && shown !== caption) throw new Error(`${name} shows "${shown}", expected "${caption}"`);
};
const tracesSampleRate = args["traces-sample-rate"] !== undefined ? Number(args["traces-sample-rate"]) : null;
// Web/Native configuration JSON (textarea): set "tracesSampleRate", keep the other keys
const tracesJson = async (name) => {
  const area = page.locator(`.mx-name-${name} textarea:visible`).first();
  let json = {};
  try { json = JSON.parse((await area.inputValue()) || "{}"); } catch (e) { throw new Error(`${name}: configuration is not valid JSON`); }
  json.tracesSampleRate = tracesSampleRate;
  await area.fill(JSON.stringify(json, null, 1));
  await area.press("Tab");
};
const levelCaption = (l) => l && String(l).charAt(0).toUpperCase() + String(l).slice(1).toLowerCase();
const webLevel = levelCaption(args["log-level"]);
const runtimeLevel = levelCaption(args["runtime-log-level"] || args["log-level"]);
// Mendix error dialogs (e.g. after an uncaught nanoflow error) block further clicks
const dismissDialogs = async () => {
  const dialog = page.locator(".modal-dialog");
  const texts = [];
  for (const d of await dialog.all()) {
    if (!(await d.isVisible().catch(() => false))) continue;
    texts.push((await d.innerText()).trim());
    const ok = d.locator(".modal-footer button, button.close").or(d.getByRole("button", { name: /^(OK|Close)$/i }));
    if (await ok.count()) await ok.first().click(); else await page.keyboard.press("Escape");
  }
  return texts;
};

if (mode === "configure") {
  const cfg = JSON.parse(fs.readFileSync(args.setup, "utf8"));
  const dsn = (slug) => { const p = cfg.projects[slug]; if (!p) throw new Error(`no project ${slug} in ${args.setup}`); return p.dsn; };
  await tab("Configuration");
  await tab("Runtime");
  await radio("radioButtons1", "true");
  await text("textBox1", dsn("mendix-runtime"));
  await radio("radioButtons2", "true");
  if (runtimeLevel) await combo("cbRuntimeLogLevel", runtimeLevel);
  await text("textBox2", args.environment || "e2e");
  if (tracesSampleRate !== null) await text("textBox4", tracesSampleRate);
  await page.locator(".mx-name-actionButton1:visible").first().click();
  await sleep(1500);
  const dialogs = await dismissDialogs();
  await tab("Web");
  await radio("radioButtons6", "true");
  await text("textBox6", dsn("mendix-web"));
  if (webLevel) await combo("cbWebLogLevel", webLevel);
  if (tracesSampleRate !== null) await tracesJson("textArea2");
  await page.locator(".mx-name-actionButton6").first().click();
  await sleep(1500);
  dialogs.push(...await dismissDialogs());
  // Native (generic): the Android emulator reaches the host as 10.0.2.2 (override with --native-host)
  await tab("Native");
  await tab("Generic");
  await radio("radioButtons5", "true");
  await text("textBox5", dsn("mendix-native").replace(/@(localhost|127\.0\.0\.1)(?=[:/])/, `@${args["native-host"] || "10.0.2.2"}`));
  if (webLevel) await combo("cbNativeLogLevel", webLevel);
  if (tracesSampleRate !== null) await tracesJson("textArea1");
  await page.locator(".mx-name-actionButton2:visible").first().click();
  await sleep(1500);
  dialogs.push(...await dismissDialogs());
  await browser.close();
  if (dialogs.length) console.log("dialogs:", dialogs);
  if (dialogs.some((d) => /error/i.test(d))) process.exit(1);
  console.log(`Saved runtime + web + native configuration${webLevel || runtimeLevel ? ` (log level runtime ${runtimeLevel || "unchanged"}, web/native ${webLevel || "unchanged"})` : ""}${tracesSampleRate !== null ? ` (traces sample rate ${tracesSampleRate})` : ""}. Restart the app for the runtime part (mxcli run restart).`);
  process.exit(0);
}

// mode === "run"
const run = String(args.run);
const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
const out = path.resolve(args.out || path.join(here, "reports", `${stamp}_trigger_${run}`));
fs.mkdirSync(out, { recursive: true });
const steps = [];
const step = async (id, label, fn) => {
  const started = new Date().toISOString();
  let error = null;
  try { await fn(); } catch (e) { error = e.message; }
  await sleep(1500);
  const dialogs = await dismissDialogs();
  const shot = `${String(steps.length + 1).padStart(2, "0")}-${id}.png`;
  await page.screenshot({ path: path.join(out, shot) });
  steps.push({ id, label, started, error, dialogs, screenshot: shot });
  console.log(`${error ? "✗" : "✓"} ${id} ${label}${dialogs.length ? ` (dialog: ${dialogs[0].split("\n")[0]})` : ""}${error ? ` ${error}` : ""}`);
};
const click = (name) => page.locator(`.mx-name-${name}:visible`).first().click();

await step("init", "Home_Web loaded (web SDK init via Events widget)", async () => {});
await step("run-tag", `Set run tag e2e.run=${run}`, async () => { await text("tbRunId", run); await click("btnSetRunTag"); });
await step("R2", "Runtime: Generate log messages", async () => { await tab("Runtime tests"); await click("actionButton1"); });
await step("R3", "Runtime: Throw error", async () => { await click("btnThrowRuntimeError"); });
// performance actions (2.0.2/3.0.1); a module without them has no such buttons, the step then fails and the run goes on
await step("R5", "Runtime: Performance (transaction + 2 children)", async () => { await click("btnRuntimePerformance"); });
await step("R6", "Runtime: Performance error (didError = true)", async () => { await click("btnRuntimePerformanceError"); });
await step("W4", "Web: Add breadcrumb", async () => { await tab("Web tests"); await click("btnAddBreadcrumb"); });
await step("W2", "Web: Create log messages", async () => { await click("actionButton4"); });
await step("W9", "Web: Capture message (Sentry.CaptureMessage)", async () => { await click("btnCaptureMessage"); });
await step("W10", "Web: Log via mx.logger (JS trace … JS critical)", async () => { await click("btnMxLoggerLogs"); });
await step("W11", "Web: Performance (transaction + 2 children)", async () => { await click("btnWebPerformance"); });
await step("W3", "Web: Crash", async () => { await click("btnCrash"); });
await step("W8", "Web: Flush", async () => { await click("btnFlush"); });
await sleep(3000); // let the SDK transport finish
await browser.close();

// The SDK's debug output prints the DSN: keep its key out of the evidence.
fs.writeFileSync(path.join(out, "console.log"), consoleLines.join("\n").replace(/\/\/[0-9a-f]{32}@/g, "//<key>@") + "\n");
fs.writeFileSync(path.join(out, "steps.json"), JSON.stringify({ run, app, captured: new Date().toISOString(), steps, sentryRequests }, null, 1));
console.log(`Browser → Sentry requests: ${sentryRequests.length} (${[...new Set(sentryRequests.map((r) => r.status))].join(", ")})`);
console.log(`Trigger evidence: ${out}`);
