"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { syncBinariesAndEditor, runBundleOnce } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const root = path.resolve(__dirname, "..");
const [profile, label] = process.argv.slice(2);
assert.ok(["compact", "speed"].includes(profile) && ["before", "after"].includes(label),
  "Usage: node tests/v8-value-return-profile.cjs compact|speed before|after [--validate-only]");
const base = path.join(root, ".generated-checks/native-value-return", profile);
const project = path.join(base, "project");
const manifest = "addons/godottsx_runtime/godottsx_runtime.gdextension";

async function prepare() {
  fs.cpSync(path.join(__dirname, "fixtures/native-value-return"), project, { recursive: true });
  fs.mkdirSync(path.dirname(path.join(project, manifest)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifest), path.join(project, manifest));
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://" + manifest + "\n");
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  syncBinariesAndEditor(project, profile);
  await runBundleOnce(project, { profile, release: false, silent: true, sourcemap: true });
  const dll = path.join(project, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll");
  const sha = createHash("sha256").update(fs.readFileSync(dll)).digest("hex");
  const receipt = JSON.parse(fs.readFileSync(dll + ".provenance.json", "utf8"));
  assert.equal(receipt.build.bindingProfile, profile);
  assert.equal(sha, receipt.artifactSha256);
  return sha;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function connect(port, child) {
  let url;
  for (let i = 0; i < 150 && !url; i++) {
    assert.equal(child.exitCode, null, "Godot exited before starting the inspector");
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list");
      url = (await response.json())[0]?.webSocketDebuggerUrl;
    } catch { /* The runtime may still be starting. */ }
    if (!url) await delay(100);
  }
  assert.ok(url, "Missing V8 inspector endpoint");
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data), job = pending.get(message.id);
    if (!job) return;
    pending.delete(message.id);
    clearTimeout(job.timer);
    if (message.error) job.reject(Error(JSON.stringify(message.error)));
    else job.resolve(message.result);
  };
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { pending.delete(id); reject(Error("Inspector timeout: " + method)); }, 20000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const reply = await command("Runtime.evaluate", { expression, returnByValue: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || JSON.stringify(reply.exceptionDetails));
    return reply.result.value;
  }
  return { command, evaluate, close: () => socket.close() };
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

async function measure(client, types) {
  const { command, evaluate } = client;
  const rows = types.flatMap((type, i) => ["get", "call", "cached"].map(route => ({ type, i, route })));
  for (const [type, route] of [["Vector3", "position"], ["Vector3", "getPosition"],
    ["Transform3D", "transform"], ["Transform3D", "getTransform"]]) {
    rows.push({ type, i: types.indexOf(type), route });
  }
  const batchSize = 1024;
  function expression(row) { return `valueReturnBench.batch("${row.route}",${row.i},${batchSize})`; }
  await command("HeapProfiler.enable");
  for (const row of rows) {
    assert.equal(await evaluate(expression(row)), row.type);
    await command("HeapProfiler.startSampling", { samplingInterval: 64,
      includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    for (let i = 0; i < 4; i++) assert.equal(await evaluate(expression(row)), row.type);
    const result = await command("HeapProfiler.stopSampling");
    row.sampledBytes = heapBytes(result.profile);
    row.heapCalls = 4 * batchSize;
  }
  await command("Debugger.enable");
  await command("Profiler.enable");
  await command("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
  const sources = new Map();
  // Only count JS functions entered by native value materialization. Nested JS helpers stay inside JS.
  async function entries() {
    const { result } = await command("Profiler.takePreciseCoverage");
    const hits = { staged: 0, flat: 0, signal: 0 };
    for (const script of result) {
      for (const fn of script.functions) {
        const range = fn.ranges[0];
        if (!range?.count) continue;
        if (fn.functionName === "materializeNativeValue") hits.staged += range.count;
        else if (fn.functionName === "observeNativeSignal") hits.signal += range.count;
        else if (!script.url) {
          if (!sources.has(script.scriptId)) {
            sources.set(script.scriptId, (await command("Debugger.getScriptSource", { scriptId: script.scriptId })).scriptSource);
          }
          const code = sources.get(script.scriptId).slice(range.startOffset, range.endOffset);
          if (/^function\s*\(\s*\)\s*\{\s*return new (?:V[234]|C4)\(/.test(code)) hits.flat += range.count;
        }
      }
    }
    return hits;
  }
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

async function main() {
  const artifactSha256 = await prepare();
  const host = inspectCurrentValidationHost().commonHost;
  const stop = path.join(project, "finished.tmp");
  fs.rmSync(stop, { force: true });
  const port = await freePort();
  const child = spawn(host.path, ["--headless", "--path", project], { cwd: project, windowsHide: true,
    env: { ...process.env, GODOTTSX_INSPECTOR_HOST: "127.0.0.1", GODOTTSX_INSPECTOR_PORT: String(port) } });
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
    const types = await client.evaluate("valueReturnBench.types");
    if (!process.argv.includes("--validate-only")) {
      const rows = await measure(client, types);
      const output = path.join(base, label + ".json");
      fs.writeFileSync(output, JSON.stringify({ profile, host: host.path, artifactSha256, samplingInterval: 64, rows }, null, 2));
      console.log(output);
    }
    console.log(profile + ": 16 value types, getter/method copies, numeric components and nested signal passed");
  } finally {
    if (client) client.close();
    fs.writeFileSync(stop, "");
    const timeout = setTimeout(() => child.kill(), 5000);
    try { assert.equal(await closed, 0, log.slice(-2000)); } finally {
      clearTimeout(timeout);
      fs.writeFileSync(path.join(base, label + ".log"), log);
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
