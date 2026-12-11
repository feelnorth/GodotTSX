"use strict";

// Untimed, local inspector measurements on the prepared R17 speed release inputs.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { artifactPath: host } = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const { freePort, connect, countNativeValueEntries } = require("./helpers/v8-local-profile-client.cjs");
const { base } = require("./windows-v8-retained-runtime-timing.cjs");
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const driver = `extends SceneTree

func _init() -> void:
    call_deferred("_start_probe")

func _start_probe() -> void:
    var scene: Node = load("res://scenes/windows_v8_benchmark/windows_v8_benchmark.tscn").instantiate()
    root.add_child(scene)
    while not FileAccess.file_exists(OS.get_environment("R17_STOP")):
        await process_frame
    scene.queue_free()
    await process_frame
    quit(0)
`;

function bytes(profile) {
  let total = 0;
  const stack = [profile.head];
  while (stack.length) {
    const node = stack.pop();
    total += node.selfSize;
    stack.push(...node.children);
  }
  return total;
}

// These are the operations used by the object, Dictionary and frame workloads.
// Run them inside the same staged benchmark module to observe native-to-JS returns.
function profileControl(kind, count) {
  setGodotRuntimeBridge(createGlobalTypedBindingBridge(globalThis));
  let sum = 0;
  if (kind === "normalized") {
    const v = new Vector3(3, 0, 4);
    for (let i = 0; i < count; ++i) sum += Math.round(Number(v.dot(v.normalized())));
  } else if (kind === "getChild") {
    const parent = new Node3D(), child = new Node3D();
    parent.addChild(child);
    try {
      for (let i = 0; i < count; ++i) if (parent.getChild(0) === child) ++sum;
    } finally { parent.free(); }
  } else {
    const items = [];
    try {
      for (let i = 0; i < count; ++i) {
        const d = new GodotDictionary();
        items.push(d);
        d.set("godottsx_benchmark_value", i & 255);
        d.set("godottsx_benchmark_value", Number(d.get("godottsx_benchmark_value")) + 1);
        sum += Number(d.get("godottsx_benchmark_value"));
        d.erase("godottsx_benchmark_value");
      }
    } finally { for (const d of items) { d.clear(); d.dispose(); } }
  }
  return sum;
}

async function measure(version, run, option) {
  assert.ok(["ac00c3b7", "67ad5a24"].includes(version));
  assert.match(run, /^[a-z0-9-]+$/);
  const controls = option === "--controls";
  assert.ok(option === undefined || controls);
  let project = path.join(base, "sections", version, "benchmark");
  const input = JSON.parse(fs.readFileSync(path.join(project, "../inputs.json")));
  const plan = JSON.parse(fs.readFileSync(path.join(base, "main-series/plan.json")));
  assert.equal(hash(host), plan.exeSha256);
  assert.equal(hash(path.join(project, input.dllRelative)), input.dllSha256);
  const directory = path.join(base, run);
  fs.mkdirSync(directory);
  if (controls) {
    const workspace = path.join(directory, "private-project");
    fs.cpSync(project, path.join(workspace, "benchmark"), { recursive: true });
    fs.cpSync(path.join(project, "../sample-game"), path.join(workspace, "sample-game"), { recursive: true });
    project = path.join(workspace, "benchmark");
    for (const file of ["entry.js", "entry.mjs.js"]) {
      const f = path.join(workspace, "sample-game/windows-v8-benchmark", file);
      const original = fs.readFileSync(f, "utf8");
      const anchor = "root.WindowsV8Benchmark = WindowsV8Benchmark;";
      assert.equal(original.split(anchor).length, 2);
      fs.writeFileSync(f, original.replace(anchor, () => "root.r17Control = " + profileControl.toString() + ";\n" + anchor));
    }
  }
  const gd = path.join(project, "tests/r17_packed_coverage.gd");
  if (fs.existsSync(gd)) assert.equal(fs.readFileSync(gd, "utf8"), driver);
  else fs.writeFileSync(gd, driver, { flag: "wx" });
  const stop = path.join(directory, "finished"), port = await freePort();
  const env = buildStartupEnvironment("godottsx", stop, process.env, { GODOTTSX_INSPECTOR_HOST: "127.0.0.1",
    GODOTTSX_INSPECTOR_PORT: String(port), GODOTTSX_V8_FAST_API: "0", GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
    GODOTTSX_V8_STRONG_NON_REF_WRAPPERS: "0", R17_STOP: stop });
  prepareStartupEnvironment(env, "godottsx");
  const stdout = fs.openSync(path.join(directory, "stdout.log"), "wx");
  const stderr = fs.openSync(path.join(directory, "stderr.log"), "wx");
  const child = spawn(host, ["--headless", "--path", project, "--script", "res://tests/r17_packed_coverage.gd"],
    { env, windowsHide: true, stdio: ["ignore", stdout, stderr] });
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  const finished = new Promise((resolve, reject) => { child.once("close", resolve); child.once("error", reject); });
  const rows = controls ? ["normalized", "getChild", "dictionary"].map(type => ({ type, route: "control" }))
    : ["byte", "vector2", "vector3", "vector4", "color"].flatMap(type => ["read", "write"].map(route => ({ type, route })));
  const expression = (row, n) => controls ? `r17Control("${row.type}",${n})`
    : `r17ProfilePackedReturn("packed_${row.type}_array_create_index_read_write","${row.route}",${n})`;
  const expected = (row, n) => controls && row.type === "dictionary"
    ? Math.trunc(n / 256) * (256 * 257 / 2) + (n % 256) * (n % 256 + 1) / 2 : row.resultPerCall * n;
  let client;
  try {
    client = await connect(port, child);
    const { command, evaluate } = client;
    await command("Runtime.enable");
    let ready = false;
    for (let i = 0; i < 150 && !ready; i++) {
      ready = await evaluate("typeof globalThis.r17ProfilePackedReturn === 'function'");
      if (!ready) await delay(100);
    }
    assert.ok(ready, "Benchmark module did not initialize");
    await command("HeapProfiler.enable");
    for (const row of rows) {
      const perCall = await evaluate(expression(row, 1));
      assert.ok(Number.isFinite(perCall) && perCall > 0);
      row.resultPerCall = perCall;
      assert.equal(await evaluate(expression(row, 1024)), expected(row, 1024));
      await command("HeapProfiler.startSampling", { samplingInterval: 64,
        includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      row.allocCalls = 8192;
      assert.equal(await evaluate(expression(row, row.allocCalls)), expected(row, row.allocCalls));
      row.sampledBytes = bytes((await command("HeapProfiler.stopSampling")).profile);
    }
    await command("Debugger.enable");
    await command("Profiler.enable");
    await command("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
    const sources = new Map(), collect = () => countNativeValueEntries(command, sources);
    await collect();
    assert.equal(await evaluate('r17ProfilePackedReturn("", "signal", 64)'), 64);
    const control = await collect();
    assert.equal(control.signal, 64);
    for (const row of rows) {
      row.calls = 1024;
      assert.equal(await evaluate(expression(row, row.calls)), expected(row, row.calls));
      row.entries = await collect();
      assert.equal(row.entries.signal, 0);
    }
    await command("Profiler.stopPreciseCoverage");
    fs.writeFileSync(path.join(directory, "coverage.json"), JSON.stringify({ version, pid: child.pid,
      hostSha256: plan.exeSha256, dllSha256: input.dllSha256, officialSamples: 0, samplingInterval: 64,
      control, rows }, null, 2) + "\n", { flag: "wx" });
  } finally {
    client?.close();
    fs.writeFileSync(stop, "");
    const timeout = setTimeout(() => child.kill(), 8000);
    try { assert.equal(await finished, 0, fs.readFileSync(path.join(directory, "stderr.log"), "utf8").slice(-1400)); }
    finally { clearTimeout(timeout); }
  }
  console.log(version, rows.length, "coverage probes and 64 native signal callbacks verified");
}

measure(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
