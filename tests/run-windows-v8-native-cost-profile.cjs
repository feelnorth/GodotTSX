#!/usr/bin/env node
"use strict";

// Windows release 的有界 ETW 成本定位，不是 canonical、补样或速度比较。
// 不插入每调用时钟；ETL 含系统 CPU 事件，分析只选择本诊断 PID。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { assertNativeRuntimeArtifactFresh, createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const cli = process.argv.slice(2);
assert.ok(cli.every(arg => /^--case=(scalar|identity|values)$/.test(arg) || arg === "--no-etw"));
assert.equal(new Set(cli.map(arg => arg.split("=")[0])).size, cli.length);
const cases = cli.find(arg => arg.startsWith("--case="))?.slice(7);
const useEtw = !cli.includes("--no-etw");
const runtime = path.join(root, "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll");
const host = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.editor.x86_64.exe");
const xperf = "C:/Program Files (x86)/Windows Kits/10/Windows Performance Toolkit/xperf.exe";
const runRoot = path.join(root, ".generated-checks/windows-v8-native-cost", `${Date.now()}-${process.pid}`);
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const runtimeSha256 = sha(runtime), hostSha256 = sha(host);
const freshness = assertNativeRuntimeArtifactFresh({ root, artifactPath: runtime,
  artifactLabel: "windows-release-v8", requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor({ testProbes: false }),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
assert.equal(freshness.fresh, true);
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/basketball");
const sdkModules = ["jsbradge/generated/godot.typed.generated.js", "jsbradge/generated/godot.typed.ids.js",
  "jsbradge/generated/godot.full.generated.js", "jsbradge/generated/godot.full.ids.js", "jsbradge/godot-typed-api.js",
  "jsbradge/godot-typed-internal.js", "jsbradge/godot-runtime-context.js", "jsbradge/godot-native-containers.js",
  "jsbradge/godot-variant-types.js"];
const counts = { scalar: 8000000, identity: 4000000, values: 300000 };
fs.mkdirSync(runRoot, { recursive: true });
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function entrySource(kind, iterations) {
  return `"use strict";
const ctx = require("./jsbradge/godot-runtime-context.js");
const api = require("./jsbradge/godot-typed-api.js");
const sdk = require("./jsbradge/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./jsbradge/generated/godot.full.generated.js");
let parent, child;
const vector = new api.Vector3(1, 2, 3);
function ensure(value) { if (!value) throw new Error("native-cost semantic mismatch"); }
function profileScalar(count) {
  let sum = 0;
  for (let i = 0; i < count; ++i) {
    const node = (i & 1) === 0 ? parent : child;
    sum += Number(node.getChildCount());
    ensure(node.isInsideTree() === false);
    const enabled = (i & 1) === 0;
    node.setProcess(enabled);
    ensure(node.isProcessing() === enabled);
  }
  ensure(sum === Math.ceil(count / 2));
  return { ok: true, calls: count * 4, sum };
}
function profileIdentity(count) {
  for (let i = 0; i < count; ++i) {
    ensure(parent.getChild(0) === child);
    ensure(child.getParent() === parent);
  }
  return { ok: true, calls: count * 2, identitySame: true };
}
function profileValues(count) {
  for (let i = 0; i < count; ++i) {
    parent.setPosition2(vector);
    const value = parent.getPosition2();
    ensure(value.x === 1 && value.y === 2 && value.z === 3);
    const name = (i & 1) === 0 ? "CostEven" : "CostOdd";
    parent.setName2(name);
    ensure(parent.getName2() === name);
  }
  return { ok: true, calls: count * 4 };
}
const loop = ${kind === "scalar" ? "profileScalar" : kind === "identity" ? "profileIdentity" : "profileValues"};
globalThis.__nativeCostHealth = () => ({ ok: true });
globalThis.__jsbradgeNativeDispatch = function(event) {
  try {
    if (event.type === "cost.setup") {
      parent = new sdk.Node3D(); child = new sdk.Node3D(); parent.addChild(child);
      return loop(20000);
    }
    if (event.type === "cost.run") return loop(${iterations});
    if (event.type === "cost.cleanup") { parent.free(); parent = child = null; return { ok: true }; }
    throw new Error("unknown diagnostic phase");
  } catch (error) { return { ok: false, error: String(error.stack || error) }; }
};
`;
}
function fixtureSource() {
  return `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime := JsBradgeRuntime.new()
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  var loaded: Dictionary = runtime.load_bundle_manifest({"manifestPath": "res://bundle/jsbradge.bundle.json", "requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  if not loaded.get("ok", false):
    print("native_cost_error:%s" % JSON.stringify(loaded))
    quit(1)
    return
  var setup: Dictionary = runtime.call_ts_instance("cost.setup", {})
  if not setup.get("ok", false):
    print("native_cost_error:%s" % JSON.stringify(setup))
    quit(1)
    return
  var before: Dictionary = runtime.get_runtime_health()
  print("native_cost_ready")
  var polls := 0
  while not FileAccess.file_exists("res://profile-go"):
    await create_timer(0.05).timeout
    polls += 1
    if polls > 1200:
      quit(2)
      return
  var result: Dictionary = runtime.call_ts_instance("cost.run", {})
  var after: Dictionary = runtime.get_runtime_health()
  print("native_cost_done:%s" % JSON.stringify({"result": result, "before": before, "after": after}))
  polls = 0
  while not FileAccess.file_exists("res://profile-stop"):
    await create_timer(0.05).timeout
    polls += 1
    if polls > 1200:
      quit(3)
      return
  runtime.call_ts_instance("cost.cleanup", {})
  runtime.dispose_runtime()
  print("native_cost_teardown:%s" % JSON.stringify(runtime.get_runtime_health()))
  runtime.free()
  quit(0 if result.get("ok", false) else 1)
`;
}
function prepare(kind) {
  const dir = path.join(runRoot, kind), project = path.join(dir, "project");
  write(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="native-cost-diagnostic"\n');
  write(path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.gdextension"),
    '[configuration]\nentry_symbol="jsbradge_runtime_library_init"\ncompatibility_minimum=4.4\n[libraries]\nwindows.debug.x86_64="res://addons/jsbradge_runtime/jsbradge_runtime.dll"\nwindows.release.x86_64="res://addons/jsbradge_runtime/jsbradge_runtime.dll"\n');
  write(path.join(project, ".godot/extension_list.cfg"), "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n");
  fs.copyFileSync(runtime, path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.dll"));
  assert.equal(sha(path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.dll")), runtimeSha256);
  for (const module of sdkModules) write(path.join(project, "bundle", module), fs.readFileSync(path.join(sdkRoot, module)));
  write(path.join(project, "bundle/entry.js"), entrySource(kind, useEtw ? counts[kind] : 1024));
  write(path.join(project, "bundle/jsbradge.bundle.json"), JSON.stringify({ name: "native-cost", entry: "entry.js",
    healthCheckFunction: "__nativeCostHealth", modules: ["entry.js", ...sdkModules],
    runtimeContract: "jsbradge-jsenv-v1", supportedBackends: ["v8"] }));
  write(path.join(project, "run.gd"), fixtureSource());
  fs.mkdirSync(path.join(project, "user-home/xdg-config"), { recursive: true });
  return { dir, project };
}
async function runCase(kind) {
  const { dir, project } = prepare(kind);
  const commands = [], etl = path.join(dir, "cpu.etl"), raw = path.join(dir, "kernel.etl");
  let ownsTrace = false, started = false, done = false, output = "", failure = null;
  function trace(args) {
    const result = spawnSync(xperf, args, { encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
    commands.push({ executable: xperf, args, status: result.status, output: (result.stdout || "") + (result.stderr || ""), error: result.error?.message });
    if (result.status !== 0) throw new Error("xperf failed: " + commands.at(-1).output);
  }
  function stopOwnedTrace() {
    if (!ownsTrace) return;
    // 不取消用户的 WPR 会话；只有本 runner 成功启动的 Kernel Logger 才会停止。
    trace(["-stop"]);
    ownsTrace = false;
    trace(["-merge", raw, etl]);
  }
  const command = { executable: host, args: ["--headless", "--path", project, "--script", "res://run.gd"] };
  const child = spawn(host, command.args, { cwd: root, windowsHide: true, env: { ...process.env,
    APPDATA: path.join(project, "user-home"), XDG_CONFIG_HOME: path.join(project, "user-home/xdg-config"),
    JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required", JSBRADGE_EXPECTED_RUNTIME_ENGINE: "v8" } });
  const watchdog = setTimeout(() => { failure = "diagnostic process timeout"; child.kill(); }, 180000);
  const onData = data => {
    output += data.toString();
    try {
      if (!started && /native_cost_ready\r?\n/.test(output)) {
        started = true;
        if (useEtw) {
          trace(["-loggers"]);
          assert.doesNotMatch(commands.at(-1).output, /NT Kernel Logger/i,
            "已有系统 Kernel Logger，不能更新或停止用户的采样会话");
          trace(["-on", "PROC_THREAD+LOADER+PROFILE", "-stackwalk", "Profile", "-f", raw,
            "-BufferSize", "1024", "-MaxBuffers", "128", "-MaxFile", "128", "-FileMode", "Circular"]);
          ownsTrace = true;
        }
        write(path.join(project, "profile-go"), "go\n");
        console.log(`native-cost: ${kind} PID=${child.pid} 开始固定次数诊断`);
      }
      if (started && !done && /native_cost_done:[^\r\n]+[\r\n]/.test(output)) {
        done = true;
        stopOwnedTrace();
        write(path.join(project, "profile-stop"), "stop\n");
      }
    } catch (error) { failure = String(error.stack || error); child.kill(); }
  };
  child.stdout.on("data", onData); child.stderr.on("data", onData);
  const status = await new Promise(resolve => { child.on("error", error => { failure = String(error); resolve(null); }); child.on("close", resolve); });
  clearTimeout(watchdog);
  try { stopOwnedTrace(); } catch (error) { failure ||= String(error.stack || error); }
  const result = output.match(/native_cost_done:([^\r\n]+)/)?.[1];
  const teardown = output.match(/native_cost_teardown:([^\r\n]+)/)?.[1];
  const evidence = { schema: "jsbradge-native-cost-diagnostic-v1", kind, command, pid: child.pid, status, failure,
    runtimeSha256, hostSha256, iterations: useEtw ? counts[kind] : 1024, etwCollected: useEtw && fs.existsSync(etl),
    perCallTimingCollected: false, timingClaim: null, canonicalEvidence: false, commands,
    result: result ? JSON.parse(result) : null, teardown: teardown ? JSON.parse(teardown) : null,
    note: "ETW 只用于函数/调用栈成本归因；不输出 ns/op、双方倍率或 canonical 准入结论。" };
  write(path.join(dir, "output.log"), output);
  write(path.join(dir, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  assert.equal(failure, null, failure || "diagnostic failure");
  assert.equal(status, 0, output.slice(-3000));
  assert.equal(evidence.result?.result?.ok, true);
  assert.equal(sha(runtime), runtimeSha256); assert.equal(sha(host), hostSha256);
  console.log(`native-cost: ${kind} 完成；证据 ${dir}`);
  return evidence;
}
(async () => {
  const results = [];
  for (const kind of cases ? [cases] : Object.keys(counts)) results.push(await runCase(kind));
  write(path.join(runRoot, "index.json"), JSON.stringify({ runtimeSha256, hostSha256,
    canonicalEvidence: false, results: results.map(r => ({ kind: r.kind, pid: r.pid, status: r.status })) }, null, 2) + "\n");
})().catch(error => { console.error(error); process.exitCode = 1; });
