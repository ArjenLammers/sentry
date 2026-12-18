#!/usr/bin/env node
// Drive MyFirstModule.Home_Native in the Native Template developer app on an Android emulator (adb + uiautomator).
//
//   node mendix-native.mjs --run <e2e.run id> [--apk <app-dev-debug.apk>] [--runtime 10.0.2.2:8080] [--out <dir>]
//
// Needs: a booted emulator (adb on PATH or ANDROID_HOME), the Mendix app running, and Metro on port 8083
// (the developer app loads its JavaScript from <runtime host>:8083).
// Output (default e2e/reports/<timestamp>_native-trigger_<run>/): a screenshot per step, steps.json, logcat.txt.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) =>
  a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc, []));
if (!args.run) { console.error("usage: node mendix-native.mjs --run <id> [--apk file] [--runtime 10.0.2.2:8080] [--out dir]"); process.exit(2); }
const run = String(args.run);
const pkg = "com.mendix.nativetemplate.developerapp";
const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk");
const adbPath = fs.existsSync(path.join(sdk, "platform-tools", "adb.exe")) ? path.join(sdk, "platform-tools", "adb.exe") : "adb";
const adb = (...a) => execFileSync(adbPath, a, { encoding: "utf8", maxBuffer: 64 << 20 });
const adbRaw = (...a) => execFileSync(adbPath, a, { maxBuffer: 64 << 20 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
const out = path.resolve(args.out || path.join(here, "reports", `${stamp}_native-trigger_${run}`));
fs.mkdirSync(out, { recursive: true });

// UI tree: [{text, desc, id, cls, x, y}]
const nodes = () => {
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = adb("shell", "cat", "/sdcard/ui.xml");
  return [...xml.matchAll(/<node [^>]*>/g)].map((m) => {
    const a = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(m[0]) || [])[1] || "";
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(a("bounds")) || [0, 0, 0, 0, 0];
    return { text: a("text"), desc: a("content-desc"), id: a("resource-id"), cls: a("class"), x: (+b[1] + +b[3]) >> 1, y: (+b[2] + +b[4]) >> 1 };
  });
};
const find = async (label, { timeout = 30000, cls } = {}) => {
  const re = label === null ? /(?:)/ : label instanceof RegExp ? label : new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(1000)) {
    const n = nodes().find((n) => (re.test(n.text) || re.test(n.desc)) && (!cls || n.cls.includes(cls)));
    if (n) return n;
  }
  throw new Error(`not found on screen: ${label}`);
};
const tap = async (label, opts) => { const n = await find(label, opts); adb("shell", "input", "tap", String(n.x), String(n.y)); };
const scrollTo = async (label) => {
  for (let i = 0; i < 6; i++) {
    try { return await find(label, { timeout: 1500 }); } catch { adb("shell", "input", "swipe", "540", "1600", "540", "900", "300"); await sleep(500); }
  }
  return find(label, { timeout: 3000 });
};
const typeInto = async (node, value) => {
  adb("shell", "input", "tap", String(node.x), String(node.y));
  await sleep(500);
  adb("shell", "input", "text", value.replace(/ /g, "%s"));
  adb("shell", "input", "keyevent", "111"); // ESC hides the keyboard
};
const shot = (name) => fs.writeFileSync(path.join(out, name), adbRaw("exec-out", "screencap", "-p"));

const steps = [];
const step = async (id, label, fn) => {
  const started = new Date().toISOString();
  let error = null;
  try { await fn(); } catch (e) { error = e.message; }
  await sleep(2000);
  const file = `${String(steps.length + 1).padStart(2, "0")}-${id}.png`;
  shot(file);
  steps.push({ id, label, started, error, screenshot: file });
  console.log(`${error ? "✗" : "✓"} ${id} ${label}${error ? ` ${error}` : ""}`);
};

if (args.apk) { console.log("installing", args.apk); adb("install", "-r", args.apk); }
adb("logcat", "-c");
adb("shell", "am", "force-stop", pkg);
adb("shell", "pm", "clear", pkg); // fresh state per run (offline database, last runtime URL)
// no camera: with the permission granted (e.g. right after an install) the QR scanner preview animates
// constantly, and uiautomator dump then fails ("could not get idle state")
try { adb("shell", "pm", "revoke", pkg, "android.permission.CAMERA"); } catch (e) { /* not granted */ }
for (const perm of ["CAMERA", "POST_NOTIFICATIONS"]) { try { adb("shell", "pm", "grant", pkg, `android.permission.${perm}`); } catch { /* not requested by this build */ } }
adb("shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1");

await step("launch", `Developer app: open runtime ${args.runtime || "10.0.2.2:8080"}`, async () => {
  const field = await find(null, { cls: "EditText", timeout: 60000 });
  adb("shell", "input", "tap", String(field.x), String(field.y));
  adb("shell", "input", "keyevent", "KEYCODE_MOVE_END");
  for (let i = 0; i < 40; i++) adb("shell", "input", "keyevent", "KEYCODE_DEL");
  adb("shell", "input", "text", String(args.runtime || "10.0.2.2:8080"));
  adb("shell", "input", "keyevent", "111");
  await tap(/^launch( app)?$/i);
});
await step("home", "Home_Native loaded (widget init, IVK_HomepageLoaded)", async () => { await find("Crash", { timeout: 300000 }); });
await step("run-tag", `Set run tag e2e.run=${run}`, async () => {
  const field = nodes().find((n) => n.cls.includes("EditText"));
  if (!field) throw new Error("run id text box not found");
  await typeInto(field, run);
  await tap("Set run tag");
});
await step("N3", "Native: Create log messages", async () => { await tap("Create log messages"); });
await step("N10", "Native: Capture message (Sentry.CaptureMessage)", async () => { const n = await scrollTo("Capture message"); adb("shell", "input", "tap", String(n.x), String(n.y)); });
// performance actions (2.0.2/3.0.1): Sentry.Synchronization, transaction "Performance test"
await step("N11", "Native: Performance (Sentry.Synchronization)", async () => { const n = await scrollTo("Performance"); adb("shell", "input", "tap", String(n.x), String(n.y)); await sleep(3000); });
await step("N7", "Native: Flush", async () => { const n = await scrollTo("Flush"); adb("shell", "input", "tap", String(n.x), String(n.y)); });
await step("N2", "Native: Crash", async () => { const n = await scrollTo("Crash"); adb("shell", "input", "tap", String(n.x), String(n.y)); });
await sleep(5000);

fs.writeFileSync(path.join(out, "logcat.txt"), adb("logcat", "-d", "-s", "ReactNativeJS:*", "Sentry:*", "sentry:*")
  .replace(/\/\/[0-9a-f]{32}@/g, "//<key>@"));
fs.writeFileSync(path.join(out, "steps.json"), JSON.stringify({ run, captured: new Date().toISOString(), steps }, null, 1));
console.log(`Native trigger evidence: ${out}`);
if (steps.some((s) => s.error)) process.exit(1);
