"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { freePort, connect, countNativeValueEntries } = require("./helpers/v8-local-profile-client.cjs");
const { syncBinariesAndEditor, runBundleOnce } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const root = path.resolve(__dirname, "..");
const manifest = "addons/godottsx_runtime/godottsx_runtime.gdextension";

async function prepare(project, profile) {
  fs.cpSync(path.join(__dirname, "fixtures/native-value-return"), project, { recursive: true });
  fs.mkdirSync(path.dirname(path.join(project, manifest)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifest), path.join(project, manifest));
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + manifest + "\n");
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  syncBinariesAndEditor(project, profile);
  await runBundleOnce(project, { profile, release: false, silent: true, sourcemap: true });
}

function runtimeHash(project, profile, directory) {
  const dll = path.join(project, "addons/godottsx_runtime/bin/windows", directory, "godottsx_runtime.dll");
  const sha = createHash("sha256").update(fs.readFileSync(dll)).digest("hex");
  const receipt = JSON.parse(fs.readFileSync(dll + ".provenance.json", "utf8"));
  assert.equal(receipt.build.bindingProfile, profile);
  assert.equal(receipt.build.target, "template_release");
  assert.ok(!receipt.build.shipping && !receipt.build.testProbes);
  assert.equal(sha, receipt.artifactSha256);
  return sha;
}

function heapBytes(profile) {
  const pending = [profile.head];
  let bytes = 0;
  while (pending.length) {
    const node = pending.pop();
    bytes += node.selfSize;
    pending.push(...node.children);
  }
  return bytes;
}

async function measure(client, rows) {
  const { command, evaluate } = client;
  // Time inside the scene, before either profiler can change V8's optimization decisions.
  const timingCalls = 8192, warmup = 4, rounds = 9;
  for (const row of rows) {
    const args = [row.route, row.i, timingCalls, warmup, rounds].map(x => JSON.stringify(x));
    row.elapsedUs = await evaluate(`valueReturnBench.time(${args.join(",")})`);
    assert.equal(row.elapsedUs.length, rounds);
    assert.ok(row.elapsedUs.every(us => Number.isFinite(us) && us > 0));
    row.timingCalls = timingCalls;
    row.warmup = warmup;
    row.nsPerCall = row.elapsedUs.reduce((sum, us) => sum + us, 0) * 1000 / (rounds * timingCalls);
  }
  const batchSize = 1024;
  function expression(row) { return `valueReturnBench.batch("${row.route}",${row.i},${batchSize})`; }
  await command("HeapProfiler.enable");
  for (const row of rows) {
    assert.equal(await evaluate(expression(row)), row.type);
    await command("HeapProfiler.startSampling", { samplingInterval: 64,
      includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    assert.equal(await evaluate(`valueReturnBench.batch("${row.route}",${row.i},${4 * batchSize})`), row.type);
    const result = await command("HeapProfiler.stopSampling");
    row.sampledBytes = heapBytes(result.profile);
    row.heapCalls = 4 * batchSize;
  }
  await command("Debugger.enable");
  await command("Profiler.enable");
  await command("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
  const sources = new Map();
  const entries = () => countNativeValueEntries(command, sources);
  await entries();
  assert.equal(await evaluate("valueReturnBench.signalControl(64)"), 64);
  assert.equal((await entries()).signal, 64, "Coverage must observe known native signal callbacks");
  for (const row of rows) {
    assert.equal(await evaluate(expression(row)), row.type);
    row.nativeEntries = await entries();
    row.coverageCalls = batchSize;
    assert.equal(row.nativeEntries.signal, 0);
    if (row.route === "cached") assert.equal(row.nativeEntries.staged + row.nativeEntries.flat, 0);
  }
  await command("Profiler.stopPreciseCoverage");
  return rows;
}

async function profileProject({ project, profile, host, runtimeDirectory, output, validateOnly }) {
  const artifactSha256 = runtimeHash(project, profile, runtimeDirectory);
  const hostSha256 = createHash("sha256").update(fs.readFileSync(host)).digest("hex");
  const stop = path.join(project, "finished.tmp");
  fs.rmSync(stop, { force: true });
  const port = await freePort();
  const startedAt = new Date().toISOString();
  const child = spawn(host, ["--headless", "--path", project], { cwd: project, windowsHide: true,
    env: { ...process.env, GODOTTSX_V8_FAST_API: "0", GODOTTSX_INSPECTOR_HOST: "127.0.0.1", GODOTTSX_INSPECTOR_PORT: String(port) } });
  let log = "", client;
  child.stdout.on("data", data => { log += data; });
  child.stderr.on("data", data => { log += data; });
  const closed = new Promise((resolve, reject) => { child.once("close", resolve); child.once("error", reject); });
  try {
    client = await connect(port, child);
    await client.command("Runtime.enable");
    let ready = false;
    for (let i = 0; i < 100 && !ready; ++i) {
      ready = await client.evaluate("typeof globalThis.valueReturnBench === 'object'");
      if (!ready) await delay(100);
    }
    assert.ok(ready, "Test scene did not initialize");
    assert.equal(await client.evaluate("valueReturnBench.validate()"), 16);
    const rows = await client.evaluate("valueReturnBench.cases");
    assert.equal(new Set(rows.map(row => row.type + "/" + row.route)).size, 88);
    const shapes = await client.evaluate("valueReturnBench.shapes()");
    assert.equal(shapes.length, rows.length);
    if (!validateOnly) await measure(client, rows);
    await client.evaluate("valueReturnBench.dispose()");
    return { profile, host, hostSha256, artifactSha256, startedAt, pid: child.pid, samplingInterval: 64, rows, shapes };
  } finally {
    if (client) client.close();
    fs.writeFileSync(stop, "");
    const timeout = setTimeout(() => child.kill(), 5000);
    try { assert.equal(await closed, 0, log.slice(-2000)); } finally {
      clearTimeout(timeout);
      fs.writeFileSync(output + ".log", log);
    }
  }
}

async function main() {
  const [profile, label] = process.argv.slice(2);
  assert.ok(["compact", "speed"].includes(profile) && ["before", "after"].includes(label),
    "Usage: node tests/v8-value-return-profile.cjs compact|speed before|after [--validate-only]");
  const base = path.join(root, ".generated-checks/native-value-return", profile);
  const project = path.join(base, "project");
  const output = path.join(base, label);
  const validateOnly = process.argv.includes("--validate-only");
  await prepare(project, profile);
  const result = await profileProject({ project, profile, host: inspectCurrentValidationHost().commonHost.path,
    runtimeDirectory: "debug", output, validateOnly });
  if (!validateOnly) fs.writeFileSync(output + ".json", JSON.stringify(result, null, 2));
  console.log(profile + ": 16 types, 72 native return cases, independent copies and nested signal passed");
}

module.exports = { prepare, profileProject };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
