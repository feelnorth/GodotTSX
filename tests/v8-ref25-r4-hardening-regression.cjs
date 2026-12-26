#!/usr/bin/env node
"use strict";

/**
 * V8-REF25/R4 Regression & Proof Suite.
 *
 * §1: Verifies MicrotasksPolicy::kAuto across all 6 Windows V8 variants
 *     (compact/speed x release/test-probes/shipping) and verifies Promise
 *     continuations queued inside all 5 engine-to-JS entry points
 *     (_process, signal callback, GDScript->JS Callable, GDScript->TS method,
 *      async _ready) execute before control returns to Godot.
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/gu, "\n");
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function verifyMicrotasksPolicyAutoInSource() {
  const nativeRoot = path.join(root, "native/godottsx_runtime");
  const hits = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (/\.(?:c|cc|cpp|h|hpp)$/u.test(ent.name)) {
        const text = fs.readFileSync(full, "utf8");
        if (/\bSetMicrotasksPolicy\b/u.test(text)) {
          hits.push({ file: path.relative(root, full), reason: "SetMicrotasksPolicy" });
        }
        if (/\bv8_try_enable_calibrated_explicit_microtasks\b|\bg_v8_microtask_queue_size_offset\b|\bv8_microtask_queue_has_pending_fast\b|\bperform_frame_microtask_checkpoint\b|\bv8_explicit_microtasks_pending\b/u.test(text)) {
          hits.push({ file: path.relative(root, full), reason: "explicit-microtask-helper" });
        }
      }
    }
  };
  walk(nativeRoot);
  assert.deepEqual(hits, [], `Unexpected explicit microtask policy residue in native/: ${JSON.stringify(hits)}`);

  const v8Runtime = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
  assert.match(
    v8Runtime,
    /GetMicrotasksPolicy\(\)\s*!=\s*v8::MicrotasksPolicy::kAuto/u,
    "V8Runtime::initialize must enforce MicrotasksPolicy::kAuto across all builds including shipping",
  );
  return { zeroSetMicrotasksPolicy: true, initializeEnforcesKAuto: true };
}

function buildNonShippingEntryJs() {
  return `"use strict";
const {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  CallableVariant,
} = require("godottsx/godot");

const trackedCallables = [];

class MicrotaskProcessNode extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    this._tick = 0;
    this._probe = null;
    this._emitter = null;
    this._directSigCb = null;
  }
  _ready() {
    const parent = this.getNativeNode().getParent();
    const probe = parent.getNode("Probe");
    const emitter = parent.getNode("SigEmitter");
    this._probe = probe;
    this._emitter = emitter;

    // 1) Signal callback via listenSignal
    this.listenSignal(emitter, "ping", (seq) => {
      probe.setMeta("sig_sync_listen", seq);
      Promise.resolve().then(() => {
        probe.setMeta("sig_micro_listen", seq);
      });
    });

    // 2) Signal callback via direct native connect
    const directCb = CallableVariant.create((seq) => {
      probe.setMeta("sig_sync_direct", seq);
      Promise.resolve().then(() => {
        probe.setMeta("sig_micro_direct", seq);
      });
    });
    this._directSigCb = directCb;
    trackedCallables.push(directCb);
    emitter.connect("ping", directCb);

    // 3) JS Callable invoked directly from GDScript
    const cb = CallableVariant.create((seq) => {
      probe.setMeta("callable_sync", seq);
      Promise.resolve().then(() => {
        probe.setMeta("callable_micro", seq);
      });
      return Number(seq) + 7;
    });
    trackedCallables.push(cb);
    probe.setMeta("js_callable", cb);
    probe.setMeta("process_node_ready", 1);
  }
  _process(_delta) {
    this._tick += 1;
    const t = this._tick;
    const probe = this._probe;
    if (probe) {
      probe.setMeta("proc_sync", t);
      Promise.resolve().then(() => {
        probe.setMeta("proc_micro", t);
      });
    }
  }
  _exit_tree() {
    if (this._emitter && this._directSigCb) {
      try { this._emitter.disconnect("ping", this._directSigCb); } catch (_) {}
      this._directSigCb = null;
    }
    if (this._probe) {
      try { this._probe.removeMeta("js_callable"); } catch (_) {}
    }
    while (trackedCallables.length > 0) {
      const c = trackedCallables.pop();
      try { c.dispose(); } catch (_) {}
    }
  }
  triggerMethodMicrotask(seq) {
    const n = Number(seq);
    const probe = this._probe;
    probe.setMeta("method_sync", n);
    Promise.resolve().then(() => {
      probe.setMeta("method_micro", n);
    });
    return n * 2;
  }
}

class AsyncReadyMicrotaskNode extends GodotBehaviour {
  async _ready() {
    const parent = this.getNativeNode().getParent();
    const probe = parent.getNode("Probe");
    probe.setMeta("ready_sync", 1);
    await Promise.resolve();
    probe.setMeta("ready_then_1", 1);
    await Promise.resolve();
    probe.setMeta("ready_then_2", 1);
  }
}

const registry = new GodotBehaviourRegistry()
  .register("MicrotaskProcessNode", MicrotaskProcessNode)
  .register("AsyncReadyMicrotaskNode", AsyncReadyMicrotaskNode);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  MicrotaskProcessNode: factories.MicrotaskProcessNode,
  AsyncReadyMicrotaskNode: factories.AsyncReadyMicrotaskNode,
};
`;
}

function buildNonShippingDriverGd() {
  return `extends SceneTree

func _init() -> void:
\tcall_deferred("_run")

func _frames(count: int) -> void:
\tfor _i in range(count):
\t\tawait process_frame

func _run() -> void:
\tvar main := Node.new()
\tmain.name = "Main"
\troot.add_child(main)

\tvar runtime: Node = ClassDB.instantiate("GodotTSXRuntime")
\truntime.name = "GodotTSXRuntime"
\tmain.add_child(runtime)
\tawait _frames(2)

\tvar probe := Node.new()
\tprobe.name = "Probe"
\tmain.add_child(probe)

\tvar emitter_script: Script = ResourceLoader.load("res://scripts/sig_emitter.gd")
\tvar emitter := Node.new()
\temitter.name = "SigEmitter"
\temitter.set_script(emitter_script)
\tmain.add_child(emitter)

\tvar proc_script: Script = ResourceLoader.load("res://scripts/ts/MicrotaskProcessNode.ts")
\tvar async_script: Script = ResourceLoader.load("res://scripts/ts/AsyncReadyMicrotaskNode.ts")
\tvar obs_script: Script = ResourceLoader.load("res://scripts/process_observer.gd")
\tif proc_script == null or async_script == null or obs_script == null:
\t\tpush_error("missing script resource")
\t\tquit(1)
\t\treturn

\t# 1) Attach MicrotaskProcessNode first, then GDScript ProcessObserver right after it
\t#    so ProcessObserver._process runs in the SAME SceneTree frame immediately after
\t#    MicrotaskProcessNode._process returns control to Godot.
\tvar proc_node := Node3D.new()
\tproc_node.name = "ProcNode"
\tproc_node.set_script(proc_script)
\tmain.add_child(proc_node)

\tvar obs := Node.new()
\tobs.name = "ProcessObserver"
\tobs.set_script(obs_script)
\tobs.set("probe_node", probe)
\tmain.add_child(obs)

\t# 2) async _ready(): must finish both await Promise.resolve() continuations BEFORE add_child returns!
\tvar async_node := Node3D.new()
\tasync_node.name = "AsyncNode"
\tasync_node.set_script(async_script)
\tmain.add_child(async_node)
\tvar async_ready_check := {
\t\t"sync": int(probe.get_meta("ready_sync", 0)),
\t\t"then1": int(probe.get_meta("ready_then_1", 0)),
\t\t"then2": int(probe.get_meta("ready_then_2", 0)),
\t}

\t# 3) Signal callback (listenSignal + direct connect): must drain BEFORE emit_signal returns!
\temitter.emit_signal("ping", 101)
\tvar signal_check := {
\t\t"syncListen": int(probe.get_meta("sig_sync_listen", 0)),
\t\t"microListen": int(probe.get_meta("sig_micro_listen", 0)),
\t\t"syncDirect": int(probe.get_meta("sig_sync_direct", 0)),
\t\t"microDirect": int(probe.get_meta("sig_micro_direct", 0)),
\t}

\t# 4) GDScript -> JS Callable: must drain BEFORE Callable.call returns!
\tvar js_cb: Callable = probe.get_meta("js_callable")
\tvar cb_ret = js_cb.call(202)
\tvar callable_check := {
\t\t"ret": int(cb_ret),
\t\t"sync": int(probe.get_meta("callable_sync", 0)),
\t\t"micro": int(probe.get_meta("callable_micro", 0)),
\t}

\t# 5) GDScript -> TS method: must drain BEFORE Object.call returns!
\tvar method_ret = proc_node.call("triggerMethodMicrotask", 303)
\tvar method_check := {
\t\t"ret": int(method_ret),
\t\t"sync": int(probe.get_meta("method_sync", 0)),
\t\t"micro": int(probe.get_meta("method_micro", 0)),
\t}

\t# 6) _process across 4 frames (cold + warm fused fast-slot) observed in-frame by ProcessObserver
\tawait _frames(4)
\tvar process_samples: Array = obs.get("samples")

\tvar health: Dictionary = runtime.call("get_runtime_health")
\tvar v8_cal: Dictionary = health.get("v8Calibration", {})

\tmain.remove_child(async_node)
\tasync_node.free()
\tmain.remove_child(obs)
\tobs.free()
\tmain.remove_child(proc_node)
\tproc_node.free()
\tawait _frames(2)
\truntime.call("dispose_runtime")

\tvar report := {
\t\t"ok": true,
\t\t"microtasksPolicy": String(v8_cal.get("microtasksPolicy", "")),
\t\t"asyncReady": async_ready_check,
\t\t"signal": signal_check,
\t\t"callable": callable_check,
\t\t"tsMethod": method_check,
\t\t"processSamples": process_samples,
\t}
\tprint("r4_microtask_result:" + JSON.stringify(report))
\tmain.free()
\tawait _frames(1)
\tquit(0)
`;
}

function assertFiveEntrypointReport(parsed, variantName, expectPolicyDiagnostic) {
  assert.equal(parsed.ok, true, `[${variantName}] report not ok: ${JSON.stringify(parsed)}`);
  if (expectPolicyDiagnostic) {
    assert.equal(
      parsed.microtasksPolicy,
      "kAuto",
      `[${variantName}] isolate microtasksPolicy must be kAuto: ${JSON.stringify(parsed)}`,
    );
  }
  assert.deepEqual(
    parsed.asyncReady,
    { sync: 1, then1: 1, then2: 1 },
    `[${variantName}] async _ready() Promise continuations must complete before add_child returns`,
  );
  assert.deepEqual(
    parsed.signal,
    { syncListen: 101, microListen: 101, syncDirect: 101, microDirect: 101 },
    `[${variantName}] signal callback Promise continuations must complete before emit_signal returns`,
  );
  assert.deepEqual(
    parsed.callable,
    { ret: 209, sync: 202, micro: 202 },
    `[${variantName}] GDScript->JS Callable Promise continuation must complete before Callable.call returns`,
  );
  assert.deepEqual(
    parsed.tsMethod,
    { ret: 606, sync: 303, micro: 303 },
    `[${variantName}] GDScript->TS method Promise continuation must complete before Object.call returns`,
  );
  assert.ok(
    Array.isArray(parsed.processSamples) && parsed.processSamples.length >= 3,
    `[${variantName}] expected >=3 _process frame observations: ${JSON.stringify(parsed.processSamples)}`,
  );
  for (let i = 0; i < parsed.processSamples.length; i += 1) {
    const s = parsed.processSamples[i];
    assert.ok(
      s.sync >= 1 && s.sync === s.micro,
      `[${variantName}] _process frame ${i} microtask did not drain before sibling GDScript _process: ${JSON.stringify(s)}`,
    );
  }
}

function runNonShippingVariant(variant) {
  const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const art = defs.windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: variant.bindingProfile,
    testProbes: variant.testProbes,
    shipping: false,
  });
  if (!fs.existsSync(art.artifactPath)) {
    return { variant: variant.name, skipped: true, reason: "dll-missing" };
  }
  try {
    defs.assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: art.artifactPath,
      artifactLabel: art.artifactLabel,
      requireProvenance: true,
      expectedBuild: art.build,
      buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
    });
  } catch (err) {
    return { variant: variant.name, skipped: true, reason: `dll-stale:${err.message}` };
  }

  const hostAdmission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
  const host = hostAdmission.commonHost.realPath;
  assert.equal(sha256(host), hostAdmission.commonHost.sha256);

  const runRoot = fs.mkdtempSync(path.join(root, `.generated-checks/v8-r4-mt-${variant.name}-`));
  try {
    const projectDir = path.join(runRoot, "project");
    const write = (rel, data) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data, { flag: "wx" });
    };
    const sdkModules = [
      "godottsx/async-module-loader.js",
      "godottsx/behaviour-runtime.js",
      "godottsx/generated/godot.full.generated.js",
      "godottsx/generated/godot.full.ids.js",
      "godottsx/generated/godot.full.public.js",
      "godottsx/generated/godot.typed.generated.js",
      "godottsx/generated/godot.typed.ids.js",
      "godottsx/godot-native-containers.js",
      "godottsx/godot-runtime-context.js",
      "godottsx/godot-typed-api.js",
      "godottsx/godot-typed-internal.js",
      "godottsx/godot-variant-types.js",
      "godottsx/hot-update.js",
      "godottsx/index.js",
      "godottsx/struct-view.js",
      "godottsx/worker-runtime.js",
    ];
    require("./helpers/v8-current-sdk.cjs")(root, path.join(projectDir, "bundle"), sdkModules, variant.bindingProfile);
    write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    write("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    write("bundle/entry.js", buildNonShippingEntryJs());
    write(
      "bundle/godottsx.bundle.json",
      JSON.stringify({
        name: `r4-microtask-${variant.name}`,
        entry: "entry.js",
        modules: ["entry.js", ...sdkModules, "godottsx/godot.js", "node_modules/godottsx/godot.js"],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2),
    );
    write(
      "scripts/ts/MicrotaskProcessNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { MicrotaskProcessNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "MicrotaskProcessNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class MicrotaskProcessNode extends Base {",
        "  triggerMethodMicrotask(seq: number): number { return super.triggerMethodMicrotask(seq); }",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "scripts/ts/AsyncReadyMicrotaskNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { AsyncReadyMicrotaskNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "AsyncReadyMicrotaskNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class AsyncReadyMicrotaskNode extends Base {}",
        "",
      ].join("\n"),
    );
    write("scripts/sig_emitter.gd", "extends Node\nsignal ping(seq: int)\n");
    write(
      "scripts/process_observer.gd",
      [
        "extends Node",
        "var probe_node: Node = null",
        "var samples: Array = []",
        "func _process(_delta: float) -> void:",
        "\tif probe_node == null: return",
        '\tvar s := int(probe_node.get_meta("proc_sync", 0))',
        '\tvar m := int(probe_node.get_meta("proc_micro", 0))',
        "\tif s > 0:",
        '\t\tsamples.append({"sync": s, "micro": m})',
        "",
      ].join("\n"),
    );
    write("run.gd", buildNonShippingDriverGd());
    write("addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll", fs.readFileSync(art.artifactPath));
    write(
      "addons/godottsx_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
    );
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension", bindingProfile: variant.bindingProfile }, null, 2),
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");
    write("project.godot", 'config_version=5\n[application]\nconfig/name="R4Microtask"\nrun/flush_stdout_on_print=true\n');

    const userHome = path.join(runRoot, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "600"],
      cwd: root,
    });
    const run = cp.spawnSync(launch.executable, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `[${variant.name}] Godot exited ${run.status}:\n${out.slice(-3000)}`);
    const m = out.match(/r4_microtask_result:([^\r\n]+)/u);
    assert.ok(m, `[${variant.name}] Missing r4_microtask_result:\n${out.slice(-3000)}`);
    const parsed = JSON.parse(m[1]);
    assertFiveEntrypointReport(parsed, variant.name, true);
    return {
      variant: variant.name,
      passed: true,
      dllSha256: sha256(art.artifactPath),
      microtasksPolicy: parsed.microtasksPolicy,
      processFrameChecks: parsed.processSamples.length,
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

async function runShippingVariant(profile) {
  const name = `${profile}-shipping`;
  const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const art = defs.windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: profile,
    testProbes: false,
    shipping: true,
  });
  if (!fs.existsSync(art.artifactPath)) {
    return { variant: name, skipped: true, reason: "dll-missing" };
  }
  try {
    defs.assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: art.artifactPath,
      artifactLabel: art.artifactLabel,
      requireProvenance: true,
      expectedBuild: art.build,
      buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
    });
  } catch (err) {
    return { variant: name, skipped: true, reason: `dll-stale:${err.message}` };
  }

  const {
    resolveGodotEditorExecutable,
    resolveWindowsReleaseTemplateExe,
  } = require("../tools/godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
  const {
    runExportWindows,
    syncBinariesAndEditor,
  } = require("../tools/godottsx-cli/godottsx-cli.cjs");

  const godotBin = resolveGodotEditorExecutable("", root);
  const templateExe = resolveWindowsReleaseTemplateExe("", root);
  assert.ok(fs.existsSync(templateExe), `Missing Windows release template: ${templateExe}`);

  const runRoot = fs.mkdtempSync(path.join(root, `.generated-checks/v8-r4-mt-${name}-`));
  try {
    const projDir = path.join(runRoot, "proj");
    const outDir = path.join(runRoot, "dist");
    const write = (rel, data) => {
      const full = path.join(projDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data, "utf8");
    };
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", typedHostMode: "public-gdextension", bindingProfile: profile }, null, 2) + "\n",
    );
    syncBinariesAndEditor(projDir, profile);

    write(
      "scripts/MicrotaskProcessNode.ts",
      [
        'import { GodotBehaviour, CallableVariant, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "MicrotaskProcessNode", base: "Node3D" })',
        "export class MicrotaskProcessNode extends GodotBehaviour {",
        "  private _tick = 0;",
        "  private _probe: any = null;",
        "  private _emitter: any = null;",
        "  private _directSigCb: any = null;",
        "  private _jsCb: any = null;",
        "  _ready(): void {",
        "    const parent = (this.getNativeNode() as any).getParent();",
        '    const probe = parent.getNode("Probe");',
        '    const emitter = parent.getNode("SigEmitter");',
        "    this._probe = probe;",
        "    this._emitter = emitter;",
        '    this.listenSignal(emitter, "ping", (seq: number) => {',
        '      probe.setMeta("sig_sync_listen", seq);',
        '      Promise.resolve().then(() => { probe.setMeta("sig_micro_listen", seq); });',
        "    });",
        "    const directCb = CallableVariant.create((seq: number) => {",
        '      probe.setMeta("sig_sync_direct", seq);',
        '      Promise.resolve().then(() => { probe.setMeta("sig_micro_direct", seq); });',
        "    });",
        "    this._directSigCb = directCb;",
        '    emitter.connect("ping", directCb);',
        "    const cb = CallableVariant.create((seq: number) => {",
        '      probe.setMeta("callable_sync", seq);',
        '      Promise.resolve().then(() => { probe.setMeta("callable_micro", seq); });',
        "      return Number(seq) + 7;",
        "    });",
        "    this._jsCb = cb;",
        '    probe.setMeta("js_callable", cb);',
        '    probe.setMeta("process_node_ready", 1);',
        "  }",
        "  _process(_delta: number): void {",
        "    this._tick += 1;",
        "    const t = this._tick;",
        "    const probe = this._probe;",
        "    if (probe) {",
        '      probe.setMeta("proc_sync", t);',
        '      Promise.resolve().then(() => { probe.setMeta("proc_micro", t); });',
        "    }",
        "  }",
        "  _exit_tree(): void {",
        "    if (this._emitter && this._directSigCb) {",
        '      try { this._emitter.disconnect("ping", this._directSigCb); } catch (_) {}',
        "      try { this._directSigCb.dispose(); } catch (_) {}",
        "      this._directSigCb = null;",
        "    }",
        "    if (this._probe) {",
        '      try { this._probe.removeMeta("js_callable"); } catch (_) {}',
        "    }",
        "    if (this._jsCb) {",
        "      try { this._jsCb.dispose(); } catch (_) {}",
        "      this._jsCb = null;",
        "    }",
        "  }",
        "  triggerMethodMicrotask(seq: number): number {",
        "    const n = Number(seq);",
        "    const probe = this._probe;",
        '    probe.setMeta("method_sync", n);',
        '    Promise.resolve().then(() => { probe.setMeta("method_micro", n); });',
        "    return n * 2;",
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    write(
      "scripts/AsyncReadyMicrotaskNode.ts",
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "AsyncReadyMicrotaskNode", base: "Node3D" })',
        "export class AsyncReadyMicrotaskNode extends GodotBehaviour {",
        "  async _ready(): Promise<void> {",
        "    const parent = (this.getNativeNode() as any).getParent();",
        '    const probe = parent.getNode("Probe");',
        '    probe.setMeta("ready_sync", 1);',
        "    await Promise.resolve();",
        '    probe.setMeta("ready_then_1", 1);',
        "    await Promise.resolve();",
        '    probe.setMeta("ready_then_2", 1);',
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    write("scripts/sig_emitter.gd", "extends Node\nsignal ping(seq: int)\n");
    write(
      "scripts/process_observer.gd",
      [
        "extends Node",
        "var samples: Array = []",
        "func _process(_delta: float) -> void:",
        '\tvar probe := get_parent().get_node_or_null("Probe")',
        "\tif probe == null: return",
        '\tvar s := int(probe.get_meta("proc_sync", 0))',
        '\tvar m := int(probe.get_meta("proc_micro", 0))',
        "\tif s > 0:",
        '\t\tsamples.append({"sync": s, "micro": m})',
        "",
      ].join("\n"),
    );
    write(
      "scenes/ship_driver.gd",
      [
        "extends Node",
        "var _frames := 0",
        "var _checks: Dictionary = {}",
        "func _ready() -> void:",
        '\tvar probe := get_node("Probe")',
        '\tvar emitter := get_node("SigEmitter")',
        '\tvar proc_node := get_node("ProcNode")',
        "\t# async _ready() already ran on AsyncNode before Main._ready()",
        '\t_checks["asyncReady"] = {',
        '\t\t"sync": int(probe.get_meta("ready_sync", 0)),',
        '\t\t"then1": int(probe.get_meta("ready_then_1", 0)),',
        '\t\t"then2": int(probe.get_meta("ready_then_2", 0)),',
        "\t}",
        '\temitter.emit_signal("ping", 101)',
        '\t_checks["signal"] = {',
        '\t\t"syncListen": int(probe.get_meta("sig_sync_listen", 0)),',
        '\t\t"microListen": int(probe.get_meta("sig_micro_listen", 0)),',
        '\t\t"syncDirect": int(probe.get_meta("sig_sync_direct", 0)),',
        '\t\t"microDirect": int(probe.get_meta("sig_micro_direct", 0)),',
        "\t}",
        '\tvar js_cb: Callable = probe.get_meta("js_callable")',
        "\tvar cb_ret = js_cb.call(202)",
        '\t_checks["callable"] = {',
        '\t\t"ret": int(cb_ret),',
        '\t\t"sync": int(probe.get_meta("callable_sync", 0)),',
        '\t\t"micro": int(probe.get_meta("callable_micro", 0)),',
        "\t}",
        '\tvar m_ret = proc_node.call("triggerMethodMicrotask", 303)',
        '\t_checks["tsMethod"] = {',
        '\t\t"ret": int(m_ret),',
        '\t\t"sync": int(probe.get_meta("method_sync", 0)),',
        '\t\t"micro": int(probe.get_meta("method_micro", 0)),',
        "\t}",
        "func _process(_delta: float) -> void:",
        "\t_frames += 1",
        "\tif _frames >= 4:",
        '\t\tvar obs := get_node("ProcessObserver")',
        '\t\t_checks["ok"] = true',
        '\t\t_checks["processSamples"] = obs.get("samples")',
        '\t\tprint("r4_microtask_result:" + JSON.stringify(_checks))',
        "\t\tget_tree().quit(0)",
        "",
      ].join("\n"),
    );

    write(
      "scenes/main.tscn",
      [
        "[gd_scene load_steps=6 format=3]",
        '[ext_resource type="Script" path="res://scenes/ship_driver.gd" id="1_drv"]',
        '[ext_resource type="Script" path="res://scripts/sig_emitter.gd" id="2_sig"]',
        '[ext_resource type="Script" path="res://scripts/MicrotaskProcessNode.ts" id="3_proc"]',
        '[ext_resource type="Script" path="res://scripts/process_observer.gd" id="4_obs"]',
        '[ext_resource type="Script" path="res://scripts/AsyncReadyMicrotaskNode.ts" id="5_async"]',
        "",
        '[node name="Main" type="Node"]',
        'script = ExtResource("1_drv")',
        "",
        '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
        "",
        '[node name="Probe" type="Node" parent="."]',
        "",
        '[node name="SigEmitter" type="Node" parent="."]',
        'script = ExtResource("2_sig")',
        "",
        '[node name="ProcNode" type="Node3D" parent="."]',
        'script = ExtResource("3_proc")',
        "",
        '[node name="ProcessObserver" type="Node" parent="."]',
        'script = ExtResource("4_obs")',
        "",
        '[node name="AsyncNode" type="Node3D" parent="."]',
        'script = ExtResource("5_async")',
        "",
      ].join("\n"),
    );
    write(
      "project.godot",
      [
        "config_version=5",
        "[application]",
        `config/name="R4MicrotaskShip_${profile}"`,
        'run/main_scene="res://scenes/main.tscn"',
        "run/flush_stdout_on_print=true",
        "",
      ].join("\n"),
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");

    const exportSummary = await runExportWindows(projDir, {
      "gdclass-aot": false,
      profile,
      out: outDir,
      name: "MicrotaskShip",
      godot: godotBin,
      template: templateExe,
    });
    assert.equal(exportSummary.ok, true, `[${name}] shipping export failed: ${JSON.stringify(exportSummary)}`);

    const exePath = path.join(outDir, "MicrotaskShip.exe");
    assert.ok(fs.existsSync(exePath), `[${name}] Missing exported exe: ${exePath}`);
    const run = cp.spawnSync(exePath, ["--headless", "--quit-after", "600"], {
      cwd: outDir,
      windowsHide: true,
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `[${name}] Shipping exe exited ${run.status}:\n${out.slice(-3000)}`);
    const m = out.match(/r4_microtask_result:([^\r\n]+)/u);
    assert.ok(m, `[${name}] Missing r4_microtask_result:\n${out.slice(-3000)}`);
    const parsed = JSON.parse(m[1]);
    assertFiveEntrypointReport(parsed, name, false);
    return {
      variant: name,
      passed: true,
      dllSha256: sha256(art.artifactPath),
      initializeEnforcedKAuto: true,
      processFrameChecks: parsed.processSamples.length,
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const requireAll6 = args.includes("--require-all-6-variants");
  const requireSpeed = args.includes("--require-live-dll");
  const filterArg = args.find((a) => a.startsWith("--variants="));
  const variantFilter = filterArg ? new Set(filterArg.slice("--variants=".length).split(",")) : null;

  const sourceGuard = verifyMicrotasksPolicyAutoInSource();

  const nonShippingVariants = [
    { name: "compact-release", bindingProfile: "compact", testProbes: false },
    { name: "compact-test-probes", bindingProfile: "compact", testProbes: true },
    { name: "speed-release", bindingProfile: "speed", testProbes: false },
    { name: "speed-test-probes", bindingProfile: "speed", testProbes: true },
  ];

  const variantResults = [];
  for (const v of nonShippingVariants) {
    if (variantFilter && !variantFilter.has(v.name)) continue;
    const res = runNonShippingVariant(v);
    if (res.skipped && (requireAll6 || (requireSpeed && v.name === "speed-release"))) {
      assert.fail(`[${v.name}] required variant unavailable: ${res.reason}`);
    }
    variantResults.push(res);
  }
  for (const profile of ["compact", "speed"]) {
    const name = `${profile}-shipping`;
    if (variantFilter && !variantFilter.has(name)) continue;
    const res = await runShippingVariant(profile);
    if (res.skipped && requireAll6) {
      assert.fail(`[${name}] required shipping variant unavailable: ${res.reason}`);
    }
    variantResults.push(res);
  }

  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    sourceGuard,
    variantResults,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
