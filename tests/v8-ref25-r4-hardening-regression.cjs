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

\tmain.remove_child(async_node)
\tasync_node.free()
\tmain.remove_child(obs)
\tobs.free()
\tmain.remove_child(proc_node)
\tproc_node.free()
\tawait _frames(2)

\tvar health: Dictionary = runtime.call("get_runtime_health")
\tvar v8_cal: Dictionary = health.get("v8Calibration", {})
\truntime.call("dispose_runtime")

\tvar report := {
\t\t"ok": true,
\t\t"microtasksPolicy": String(v8_cal.get("microtasksPolicy", "")),
\t\t"directEmbedderWriteState": int(v8_cal.get("directEmbedderWriteState", 0)),
\t\t"directEmbedderWriteObserved": bool(v8_cal.get("directEmbedderWriteObserved", false)),
\t\t"directEmbedderClearObserved": bool(v8_cal.get("directEmbedderClearObserved", false)),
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
  "godottsx/asset-bundle.js",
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
    if (variant.bindingProfile === "speed") {
      assert.equal(
        parsed.directEmbedderWriteState,
        1,
        `[${variant.name}] directEmbedderWriteState must be 1 on V8 13.6 speed DLL`,
      );
      assert.equal(
        parsed.directEmbedderWriteObserved,
        true,
        `[${variant.name}] published speed DLL must actually execute direct embedder-slot write (not silently fall back to API)`,
      );
      assert.equal(
        parsed.directEmbedderClearObserved,
        true,
        `[${variant.name}] published speed DLL must actually execute direct embedder-slot clear (not silently fall back to API)`,
      );
    }
    return {
      variant: variant.name,
      passed: true,
      dllSha256: sha256(art.artifactPath),
      microtasksPolicy: parsed.microtasksPolicy,
      directEmbedderWriteState: parsed.directEmbedderWriteState,
      directEmbedderWriteObserved: parsed.directEmbedderWriteObserved,
      directEmbedderClearObserved: parsed.directEmbedderClearObserved,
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

function verifyRequiredObjectShortcutUnifiedInSource() {
  const src = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const start = src.indexOf("bool try_dispatch_v8_generated_required_object_fast(");
  assert.ok(start >= 0, "Missing try_dispatch_v8_generated_required_object_fast");
  const end = src.indexOf("void dispatch_v8_generated_required_object_method(", start);
  assert.ok(end > start);
  const body = src.slice(start, end);
  assert.doesNotMatch(
    body,
    /#if\s+!GODOTTSX_ENABLE_TEST_PROBES/u,
    "Required-object post-call shortcut must not be disabled in test-probes builds",
  );
  assert.match(
    body,
    /recv_registry->note_v8_direct_required_object_dispatch\(\);/u,
    "test-probes must record direct required-object dispatch counter on the unified shortcut",
  );
  return { unified: true };
}

function runJournaledAddChildThreeCases(variant, forceSlowPostCall) {
  const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const art = defs.windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: variant.bindingProfile,
    testProbes: variant.testProbes,
    shipping: false,
  });
  if (!fs.existsSync(art.artifactPath)) {
    return { variant: variant.name, forceSlowPostCall, skipped: true, reason: "dll-missing" };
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
    return { variant: variant.name, forceSlowPostCall, skipped: true, reason: `dll-stale:${err.message}` };
  }

  const hostAdmission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
  const host = hostAdmission.commonHost.realPath;
  assert.equal(sha256(host), hostAdmission.commonHost.sha256);

  const runRoot = fs.mkdtempSync(
    path.join(root, `.generated-checks/v8-r4-reqobj-${variant.name}-${forceSlowPostCall ? "slow" : "fast"}-`),
  );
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
  "godottsx/asset-bundle.js",
      "godottsx/index.js",
      "godottsx/struct-view.js",
      "godottsx/worker-runtime.js",
    ];
    require("./helpers/v8-current-sdk.cjs")(root, path.join(projectDir, "bundle"), sdkModules, variant.bindingProfile);
    write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    write("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    write(
      "bundle/entry.js",
      `"use strict";
const {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  Node3D,
} = require("godottsx/godot");

let retainedParentCase1a = null;
let retainedEngineChildCase4 = null;
let case3Parent = null;
let case3Child = null;
let anchorNode = null;

function attachChildFast(parent, child) {
  parent.addChild(child);
}

function expectDisposed(fn) {
  try {
    fn();
    return false;
  } catch (err) {
    return String(err && err.message ? err.message : err).includes("JSB_OBJECT_DISPOSED");
  }
}

class ReqObjCasesNode extends GodotBehaviour {
  _ready() {
    anchorNode = this.getNativeNode().getParent().getNode("TreeAnchor");
  }
  warmAttachFastApi() {
    const wp = new Node3D();
    const wc = new Node3D();
    for (let i = 0; i < 2000; i += 1) {
      attachChildFast(wp, wc);
      wp.removeChild(wc);
    }
    wc.free();
    wp.free();
    return { warmed: 2000 };
  }
  case1aCreateRetainedParentAndChild() {
    // Both parent and child are newborn JS-created nodes -> both are in node_state_journal.
    const parent = new Node3D();
    const child = new Node3D();
    attachChildFast(parent, child);
    child.__r4Marker = "case1a_child";
    retainedParentCase1a = parent;
    return { childCount: Number(parent.getChildCount()) };
  }
  case1aVerifyChildIdentityAndFreeParent() {
    const c = retainedParentCase1a.getChild(0);
    const markerPreserved = c.__r4Marker === "case1a_child";
    const p = retainedParentCase1a;
    retainedParentCase1a = null;
    p.free();
    return {
      markerPreserved,
      parentDisposed: expectDisposed(() => p.getChildCount()),
      childDisposed: expectDisposed(() => c.getChildCount()),
    };
  }
  case1bCreateUnreferencedOffTreeParentAndChild() {
    // Create 16 unreferenced (parent, child) pairs where both are in node_state_journal
    // at addChild time, then drop all JS refs before turn end.
    for (let i = 0; i < 16; i += 1) {
      const parent = new Node3D();
      const child = new Node3D();
      attachChildFast(parent, child);
    }
    return { createdPairs: 16 };
  }
  case2CreateParentChildThenAttachParentToTree() {
    const parent = new Node3D();
    const child = new Node3D();
    // First addChild while BOTH parent and child are in node_state_journal (off-tree).
    attachChildFast(parent, child);
    // Then attach parent to the live SceneTree later in the SAME JS turn!
    attachChildFast(anchorNode, parent);
    parent.name = "Case2Parent";
    child.name = "Case2Child";
    parent.__r4Marker = "case2_parent";
    child.__r4Marker = "case2_child";
    return { anchorChildren: Number(anchorNode.getChildCount()) };
  }
  case2VerifyTreeIdentityAndCleanup() {
    const p = anchorNode.getChild(0);
    const c = p.getChild(0);
    const parentMarker = p.__r4Marker === "case2_parent";
    const childMarker = c.__r4Marker === "case2_child";
    const parentInTree = Boolean(p.isInsideTree());
    const childInTree = Boolean(c.isInsideTree());
    anchorNode.removeChild(p);
    p.free();
    return {
      parentMarker,
      childMarker,
      parentInTree,
      childInTree,
      parentDisposed: expectDisposed(() => p.getChildCount()),
      childDisposed: expectDisposed(() => c.getChildCount()),
    };
  }
  case3CreateParentChildThenFreeParentSameTurn() {
    const parent = new Node3D();
    const child = new Node3D();
    attachChildFast(parent, child);
    parent.free();
    case3Parent = parent;
    case3Child = child;
    return {
      inTurnParentDisposed: expectDisposed(() => parent.getChildCount()),
      inTurnChildDisposed: expectDisposed(() => child.getChildCount()),
    };
  }
  case3VerifyPostTurnDisposed() {
    const p = case3Parent;
    const c = case3Child;
    case3Parent = null;
    case3Child = null;
    return {
      postTurnParentDisposed: expectDisposed(() => p.getChildCount()),
      postTurnChildDisposed: expectDisposed(() => c.getChildCount()),
    };
  }
  case4NonJsOwnedEngineArgRoundtrip() {
    // Pass a non-JS-owned (engine-created) Node3D argument through warmed
    // attachChildFast so both release and test-probes exercise identical
    // post-call convergence when ownership != JS_OWNED_OBJECT.
    const mainNode = anchorNode.getParent();
    const engChild = mainNode.getNode("EngineOwnedChild");
    retainedEngineChildCase4 = engChild;
    engChild.__r5EngineMarker = "engine_owned_ok";
    mainNode.removeChild(engChild);
    const parent = new Node3D();
    attachChildFast(parent, engChild);
    const attachedCount = Number(parent.getChildCount());
    const fetched = parent.getChild(0);
    const markerPreserved = fetched.__r5EngineMarker === "engine_owned_ok";
    parent.removeChild(engChild);
    attachChildFast(mainNode, engChild);
    parent.free();
    return {
      attachedCount,
      markerPreserved,
      restoredInTree: Boolean(engChild.isInsideTree()),
      parentDisposed: expectDisposed(() => parent.getChildCount()),
    };
  }
  _exit_tree() {
    retainedEngineChildCase4 = null;
  }
}

const registry = new GodotBehaviourRegistry().register("ReqObjCasesNode", ReqObjCasesNode);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}
module.exports = { factories, createGodotJsBehaviourHost, ReqObjCasesNode: factories.ReqObjCasesNode };
`,
    );
    write(
      "bundle/godottsx.bundle.json",
      JSON.stringify({
        name: `r4-reqobj-${variant.name}`,
        entry: "entry.js",
        modules: ["entry.js", ...sdkModules, "godottsx/godot.js", "node_modules/godottsx/godot.js"],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2),
    );
    write(
      "scripts/ts/ReqObjCasesNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ReqObjCasesNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "ReqObjCasesNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class ReqObjCasesNode extends Base {",
        "  warmAttachFastApi() { return super.warmAttachFastApi(); }",
        "  case1aCreateRetainedParentAndChild() { return super.case1aCreateRetainedParentAndChild(); }",
        "  case1aVerifyChildIdentityAndFreeParent() { return super.case1aVerifyChildIdentityAndFreeParent(); }",
        "  case1bCreateUnreferencedOffTreeParentAndChild() { return super.case1bCreateUnreferencedOffTreeParentAndChild(); }",
        "  case2CreateParentChildThenAttachParentToTree() { return super.case2CreateParentChildThenAttachParentToTree(); }",
        "  case2VerifyTreeIdentityAndCleanup() { return super.case2VerifyTreeIdentityAndCleanup(); }",
        "  case3CreateParentChildThenFreeParentSameTurn() { return super.case3CreateParentChildThenFreeParentSameTurn(); }",
        "  case3VerifyPostTurnDisposed() { return super.case3VerifyPostTurnDisposed(); }",
        "  case4NonJsOwnedEngineArgRoundtrip() { return super.case4NonJsOwnedEngineArgRoundtrip(); }",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "run.gd",
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _frames(n: int) -> void:",
        "\tfor _i in range(n): await process_frame",
        "func _arena(rt: Node) -> Dictionary:",
        '\tvar stats: Dictionary = rt.call("get_runtime_health").get("quickjs", {})',
        '\treturn stats.get("typedObjectArena", {})',
        "func _pick(a: Dictionary, base_active: int, base_js_nodes: int) -> Dictionary:",
        "\treturn {",
        '\t\t"activeDelta": int(a.get("activeRecordCount", 0)) - base_active,',
        '\t\t"jsOwnedNodeDelta": int(a.get("jsOwnedNodeCount", 0)) - base_js_nodes,',
        '\t\t"journalCount": int(a.get("nodeStateJournalCount", 0)),',
        '\t\t"pendingGc": int(a.get("pendingGcReleaseCount", 0)),',
        '\t\t"pendingDestroy": int(a.get("pendingNativeDestroyCount", 0)),',
        "\t}",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        '\tmain.name = "Main"',
        "\troot.add_child(main)",
        '\tvar rt: Node = ClassDB.instantiate("GodotTSXRuntime")',
        '\trt.name = "GodotTSXRuntime"',
        "\tmain.add_child(rt)",
        "\tawait _frames(2)",
        "\tvar anchor := Node3D.new()",
        '\tanchor.name = "TreeAnchor"',
        "\tmain.add_child(anchor)",
        "\tvar eng_child := Node3D.new()",
        '\teng_child.name = "EngineOwnedChild"',
        "\tmain.add_child(eng_child)",
        '\tvar s: Script = ResourceLoader.load("res://scripts/ts/ReqObjCasesNode.ts")',
        "\tvar subj := Node3D.new()",
        '\tsubj.name = "Subj"',
        "\tsubj.set_script(s)",
        "\tmain.add_child(subj)",
        "\tawait _frames(1)",
        "\tvar warmup_fast_activated := false",
        "\tvar warmup_rounds_used := 0",
        "\tvar warmup_fast_delta := 0",
        '\tvar has_fast_probe := _arena(rt).has("fastApiMethodCallCount")',
        "\tvar max_warm_rounds := 40 if has_fast_probe else 3",
        "\tfor _w in range(max_warm_rounds):",
        '\t\tvar prev_fast := int(_arena(rt).get("fastApiMethodCallCount", 0))',
        '\t\tsubj.call("warmAttachFastApi")',
        "\t\tawait _frames(1)",
        "\t\twarmup_rounds_used += 1",
        "\t\tif has_fast_probe:",
        '\t\t\tvar cur_fast := int(_arena(rt).get("fastApiMethodCallCount", 0))',
        "\t\t\twarmup_fast_delta = cur_fast - prev_fast",
        "\t\t\tif warmup_fast_delta >= 500:",
        "\t\t\t\twarmup_fast_activated = true",
        "\t\t\t\tbreak",
        '\trt.call("run_runtime_gc")',
        "\tawait _frames(1)",
        "\tvar a0 := _arena(rt)",
        '\tvar base_active := int(a0.get("activeRecordCount", 0))',
        '\tvar base_js_nodes := int(a0.get("jsOwnedNodeCount", 0))',
        '\tvar base_proj_attempts := int(a0.get("publicNativeNodeStateProjectionAttemptCount", 0))',
        '\tvar base_fast_api_calls := int(a0.get("fastApiMethodCallCount", 0))',
        "",
        "\t# Case 1a: parent stays off-tree at turn end, parent retained by JS, child must stay strongly rooted",
        '\tvar c1a_create = subj.call("case1aCreateRetainedParentAndChild")',
        "\tvar a1a_mid := _pick(_arena(rt), base_active, base_js_nodes)",
        '\trt.call("run_runtime_gc")',
        "\tawait _frames(1)",
        '\trt.call("run_runtime_gc")',
        "\tvar a1a_after_gc := _pick(_arena(rt), base_active, base_js_nodes)",
        '\tvar c1a_verify = subj.call("case1aVerifyChildIdentityAndFreeParent")',
        "\tawait _frames(1)",
        "\tvar a1a_after_free := _pick(_arena(rt), base_active, base_js_nodes)",
        "",
        "\t# Case 1b: parent stays off-tree at turn end, unreferenced by JS -> GC must collect parent & cascade-free child (anti-leak)",
        '\tvar c1b_create = subj.call("case1bCreateUnreferencedOffTreeParentAndChild")',
        "\tvar a1b_before_gc := _pick(_arena(rt), base_active, base_js_nodes)",
        "\tfor _g in range(4):",
        '\t\trt.call("run_runtime_gc")',
        "\t\tawait _frames(1)",
        "\tvar a1b_after_gc := _pick(_arena(rt), base_active, base_js_nodes)",
        "",
        "\t# Case 2: parent & child journaled -> addChild -> parent added to SceneTree later in SAME turn",
        '\tvar c2_create = subj.call("case2CreateParentChildThenAttachParentToTree")',
        "\tfor _g in range(3):",
        '\t\trt.call("run_runtime_gc")',
        "\t\tawait _frames(1)",
        "\tvar a2_after_gc := _pick(_arena(rt), base_active, base_js_nodes)",
        '\tvar c2_verify = subj.call("case2VerifyTreeIdentityAndCleanup")',
        "\tawait _frames(1)",
        "\tvar a2_after_free := _pick(_arena(rt), base_active, base_js_nodes)",
        "",
        "\t# Case 3: parent & child journaled -> addChild -> parent.free() in SAME turn",
        '\tvar c3_create = subj.call("case3CreateParentChildThenFreeParentSameTurn")',
        "\tvar a3_after_turn := _pick(_arena(rt), base_active, base_js_nodes)",
        '\tvar c3_verify = subj.call("case3VerifyPostTurnDisposed")',
        "\tawait _frames(1)",
        "\tvar a3_final := _pick(_arena(rt), base_active, base_js_nodes)",
        "",
        "\t# Case 4: non-JS-owned (engine-created) Node3D passed to warmed attachChildFast",
        '\tvar c4_res = subj.call("case4NonJsOwnedEngineArgRoundtrip")',
        "\tawait _frames(1)",
        "\tvar a4_final := _pick(_arena(rt), base_active, base_js_nodes)",
        '\tvar end_arena := _arena(rt)',
        '\tvar end_proj_attempts := int(end_arena.get("publicNativeNodeStateProjectionAttemptCount", 0))',
        '\tvar end_fast_api_calls := int(end_arena.get("fastApiMethodCallCount", 0))',
        "",
        "\tmain.remove_child(subj)",
        "\tsubj.free()",
        "\tawait _frames(2)",
        '\trt.call("dispose_runtime")',
        "\tvar report := {",
        '\t\t"ok": true,',
        '\t\t"case1a": {"create": c1a_create, "mid": a1a_mid, "afterGc": a1a_after_gc, "verify": c1a_verify, "afterFree": a1a_after_free},',
        '\t\t"case1b": {"create": c1b_create, "beforeGc": a1b_before_gc, "afterGc": a1b_after_gc},',
        '\t\t"case2": {"create": c2_create, "afterGc": a2_after_gc, "verify": c2_verify, "afterFree": a2_after_free},',
        '\t\t"case3": {"create": c3_create, "afterTurn": a3_after_turn, "verify": c3_verify, "final": a3_final},',
        '\t\t"case4": {"result": c4_res, "final": a4_final},',
        '\t\t"projectionAttemptDelta": end_proj_attempts - base_proj_attempts,',
        '\t\t"fastApiMethodCallDelta": end_fast_api_calls - base_fast_api_calls,',
        '\t\t"warmupFastActivated": warmup_fast_activated,',
        '\t\t"warmupRoundsUsed": warmup_rounds_used,',
        '\t\t"warmupFastDelta": warmup_fast_delta,',
        "\t}",
        '\tprint("r4_reqobj_result:" + JSON.stringify(report))',
        "\tmain.free()",
        "\tawait _frames(1)",
        "\tquit(0)",
        "",
      ].join("\n"),
    );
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
    write("project.godot", 'config_version=5\n[application]\nconfig/name="R4ReqObj"\nrun/flush_stdout_on_print=true\n');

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
        ...(forceSlowPostCall ? { JSB_TEST_FORCE_SLOW_REQUIRED_OBJECT_POST_CALL: "1" } : {}),
      },
    });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `[${variant.name} slow=${forceSlowPostCall}] Godot exited ${run.status}:\n${out.slice(-3000)}`);
    assert.doesNotMatch(
      out,
      /ObjectDB instances leaked|Leaked instance:|Resources still in use/u,
      `[${variant.name} slow=${forceSlowPostCall}] Leaked Godot ObjectDB instance detected:\n${out.slice(-2000)}`,
    );
    const m = out.match(/r4_reqobj_result:([^\r\n]+)/u);
    assert.ok(m, `[${variant.name} slow=${forceSlowPostCall}] Missing r4_reqobj_result:\n${out.slice(-3000)}`);
    const parsed = JSON.parse(m[1]);
    assert.equal(parsed.ok, true);
    // Assert exact expected ownership & anti-leak semantics in all 3 cases:
    assert.deepEqual(parsed.case1a.mid, { activeDelta: 2, jsOwnedNodeDelta: 2, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case1a.afterGc, { activeDelta: 2, jsOwnedNodeDelta: 2, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case1a.verify, { markerPreserved: true, parentDisposed: true, childDisposed: true });
    assert.deepEqual(parsed.case1a.afterFree, { activeDelta: 0, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case1b.beforeGc, { activeDelta: 32, jsOwnedNodeDelta: 32, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case1b.afterGc, { activeDelta: 0, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case2.afterGc, { activeDelta: 2, jsOwnedNodeDelta: 2, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case2.verify, {
      parentMarker: true,
      childMarker: true,
      parentInTree: true,
      childInTree: true,
      parentDisposed: true,
      childDisposed: true,
    });
    assert.deepEqual(parsed.case2.afterFree, { activeDelta: 0, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case3.create, { inTurnParentDisposed: true, inTurnChildDisposed: true });
    assert.deepEqual(parsed.case3.afterTurn, { activeDelta: 0, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case3.verify, { postTurnParentDisposed: true, postTurnChildDisposed: true });
    assert.deepEqual(parsed.case3.final, { activeDelta: 0, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    assert.deepEqual(parsed.case4.result, {
      attachedCount: 1,
      markerPreserved: true,
      restoredInTree: true,
      parentDisposed: true,
    });
    assert.deepEqual(parsed.case4.final, { activeDelta: 1, jsOwnedNodeDelta: 0, journalCount: 0, pendingGc: 0, pendingDestroy: 0 });
    return {
      variant: variant.name,
      forceSlowPostCall,
      passed: true,
      dllSha256: sha256(art.artifactPath),
      projectionAttemptDelta: parsed.projectionAttemptDelta,
      fastApiMethodCallDelta: parsed.fastApiMethodCallDelta,
      warmupFastActivated: parsed.warmupFastActivated,
      warmupRoundsUsed: parsed.warmupRoundsUsed,
      warmupFastDelta: parsed.warmupFastDelta,
      semantics: {
        case1a: parsed.case1a,
        case1b: parsed.case1b,
        case2: parsed.case2,
        case3: parsed.case3,
        case4: parsed.case4,
      },
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

function verifyJournaledAddChildEquivalence(requireSpeed, requireAll6, variantFilter) {
  const results = [];
  for (const v of [
    { name: "speed-release", bindingProfile: "speed", testProbes: false },
    { name: "speed-test-probes", bindingProfile: "speed", testProbes: true },
  ]) {
    if (variantFilter && !variantFilter.has(v.name)) continue;
    const fastRes = runJournaledAddChildThreeCases(v, false);
    if (fastRes.skipped) {
      if (requireAll6 || (requireSpeed && v.name === "speed-release")) {
        assert.fail(`[§2.1 ${v.name}] required variant unavailable: ${fastRes.reason}`);
      }
      results.push(fastRes);
      continue;
    }
    const slowRes = runJournaledAddChildThreeCases(v, true);
    assert.equal(slowRes.passed, true);
    assert.deepEqual(
      fastRes.semantics,
      slowRes.semantics,
      `[§2.1 ${v.name}] shortcut and full slow post-call must produce identical ownership/anti-leak outcomes`,
    );
    if (v.testProbes) {
      assert.equal(
        fastRes.warmupFastActivated,
        true,
        `[§2.1 ${v.name}] bounded warmup polling did not observe Fast API activation within ceiling (rounds=${fastRes.warmupRoundsUsed}, lastDelta=${fastRes.warmupFastDelta})`,
      );
      assert.equal(
        slowRes.warmupFastActivated,
        true,
        `[§2.1 ${v.name}] slow post-call bounded warmup polling did not observe Fast API activation within ceiling (rounds=${slowRes.warmupRoundsUsed}, lastDelta=${slowRes.warmupFastDelta})`,
      );
      assert.ok(
        fastRes.fastApiMethodCallDelta >= 20,
        `[§2.1 ${v.name}] warmed attachChildFast must hit V8 Fast API path (>=20 calls, got ${fastRes.fastApiMethodCallDelta})`,
      );
      assert.ok(
        slowRes.fastApiMethodCallDelta >= 20,
        `[§2.1 ${v.name}] slow post-call run must also hit V8 Fast API path (>=20 calls, got ${slowRes.fastApiMethodCallDelta})`,
      );
      assert.ok(
        fastRes.projectionAttemptDelta <= 1,
        `[§2.1 ${v.name}] unified shortcut should skip slow projection for all 20 journaled addChild calls (only post-turn removeChild may project; got ${fastRes.projectionAttemptDelta})`,
      );
      assert.ok(
        slowRes.projectionAttemptDelta >= 20,
        `[§2.1 ${v.name}] forced slow post-call should enter project_js_owned_node_state_from_native_after_validated_call for all 20 addChild calls (got ${slowRes.projectionAttemptDelta})`,
      );
    }
    results.push({
      variant: v.name,
      passed: true,
      identicalToSlowPostCall: true,
      fastApiCalls: fastRes.fastApiMethodCallDelta,
      fastProjectionAttempts: fastRes.projectionAttemptDelta,
      slowProjectionAttempts: slowRes.projectionAttemptDelta,
    });
  }
  return results;
}

function verifyDekkerSeqCstInSourceAndStress() {
  const dispatchSrc = read("native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp");
  const arenaH = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  const arenaCpp = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");

  const coldStart = dispatchSrc.indexOf("bool verify_hot_slot_owner_liveness_cold(");
  assert.ok(coldStart >= 0, "Missing verify_hot_slot_owner_liveness_cold");
  const coldEnd = dispatchSrc.indexOf("int V8Runtime::try_dispatch_fused_clean_delta_turn_fast(", coldStart);
  const coldBody = dispatchSrc.slice(coldStart, coldEnd);
  assert.match(coldBody, /rec->hot_slot_bound\.exchange\(1u,\s*std::memory_order_seq_cst\)/u);
  assert.match(coldBody, /g_v8_record_liveness_epoch\.load\(std::memory_order_seq_cst\)/u);
  assert.match(coldBody, /rec->native_destroyed\.load\(std::memory_order_seq_cst\)/u);

  const noteStart = arenaH.indexOf("inline void v8_note_record_liveness_mutation_for(");
  assert.ok(noteStart >= 0, "Missing v8_note_record_liveness_mutation_for");
  const noteBody = arenaH.slice(noteStart, noteStart + 700);
  assert.match(noteBody, /record->hot_slot_bound\.load\(std::memory_order_seq_cst\)/u);
  assert.match(noteBody, /g_v8_record_liveness_epoch\.fetch_add\(1u,\s*std::memory_order_seq_cst\)/u);

  const nfStart = arenaCpp.indexOf("void V8TypedObjectArena::accept_engine_object_host_native_free(");
  assert.ok(nfStart >= 0, "Missing accept_engine_object_host_native_free");
  const nfBody = arenaCpp.slice(nfStart, nfStart + 2200);
  assert.match(
    nfBody,
    /record->native_destroyed\.compare_exchange_strong\(\s*expected_destroyed,\s*true,\s*std::memory_order_seq_cst,\s*std::memory_order_seq_cst\)/u,
  );

  // Compile and run a 2-thread C++20 Dekker store-load stress fixture (100,000 rounds)
  // verifying that concurrent hot_slot_bound=1 binding and native_destroyed=true CAS
  // never allow Thread A to observe (native_destroyed==false && unchanged epoch)
  // while Thread B observes (hot_slot_bound==0).
  const os = require("node:os");
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-r4-dekker-"));
  try {
    const cpp = String.raw`
#include <atomic>
#include <cstdio>
#include <cstdint>
#include <thread>

struct SlotRec {
  std::atomic<uint8_t> hot_slot_bound{0};
  std::atomic<bool> native_destroyed{false};
};

int main() {
  constexpr int kRounds = 100000;
  std::atomic<uint64_t> liveness_epoch{1};
  SlotRec rec;
  std::atomic<int> phase{0};
  std::atomic<int> ready{0};
  std::atomic<int> owner_saw_live{0};
  std::atomic<uint64_t> owner_e1{0};
  std::atomic<uint64_t> owner_e2{0};
  std::atomic<int> mutator_bumped{0};
  int violations = 0;

  std::thread mutator([&]() {
    for (int r = 1; r <= kRounds; ++r) {
      while (phase.load(std::memory_order_acquire) != r) {}
      ready.fetch_add(1, std::memory_order_acq_rel);
      while (ready.load(std::memory_order_acquire) != 2) {}
      // Thread B: mirrors accept_engine_object_host_native_free + v8_note_record_liveness_mutation_for
      bool bumped = false;
      if (rec.hot_slot_bound.load(std::memory_order_seq_cst) != 0) {
        liveness_epoch.fetch_add(1, std::memory_order_seq_cst);
        bumped = true;
      }
      bool exp = false;
      (void)rec.native_destroyed.compare_exchange_strong(
          exp, true, std::memory_order_seq_cst, std::memory_order_seq_cst);
      if (rec.hot_slot_bound.load(std::memory_order_seq_cst) != 0) {
        liveness_epoch.fetch_add(1, std::memory_order_seq_cst);
        bumped = true;
      }
      mutator_bumped.store(bumped ? 1 : 0, std::memory_order_release);
      phase.store(-r, std::memory_order_release);
    }
  });

  for (int r = 1; r <= kRounds; ++r) {
    rec.hot_slot_bound.store(0, std::memory_order_relaxed);
    rec.native_destroyed.store(false, std::memory_order_relaxed);
    const uint64_t expected_epoch = liveness_epoch.load(std::memory_order_seq_cst);
    ready.store(0, std::memory_order_relaxed);
    mutator_bumped.store(0, std::memory_order_relaxed);
    phase.store(r, std::memory_order_release);
    ready.fetch_add(1, std::memory_order_acq_rel);
    while (ready.load(std::memory_order_acquire) != 2) {}

    // Thread A: mirrors verify_hot_slot_owner_liveness_cold
    rec.hot_slot_bound.exchange(1u, std::memory_order_seq_cst);
    const uint64_t e1 = liveness_epoch.load(std::memory_order_seq_cst);
    const bool destroyed = rec.native_destroyed.load(std::memory_order_seq_cst);
    const uint64_t e2 = liveness_epoch.load(std::memory_order_seq_cst);
    const bool cached_as_live = (!destroyed && e1 == expected_epoch && e2 == expected_epoch);
    owner_saw_live.store(cached_as_live ? 1 : 0, std::memory_order_relaxed);
    owner_e1.store(e1, std::memory_order_relaxed);
    owner_e2.store(e2, std::memory_order_relaxed);

    while (phase.load(std::memory_order_acquire) != -r) {}
    // Safety invariant: if Thread A cached slot as live at expected_epoch,
    // Thread B MUST have bumped liveness_epoch (so subsequent fast dispatches re-verify).
    if (cached_as_live && liveness_epoch.load(std::memory_order_seq_cst) == expected_epoch) {
      ++violations;
    }
  }
  mutator.join();
  std::printf("{\"passed\":%s,\"rounds\":%d,\"violations\":%d,\"finalEpoch\":%llu}\n",
      violations == 0 ? "true" : "false", kRounds, violations,
      static_cast<unsigned long long>(liveness_epoch.load()));
  return violations == 0 ? 0 : 1;
}
`;
    const cppPath = path.join(work, "dekker_stress.cpp");
    const exePath = path.join(work, "dekker_stress.exe");
    fs.writeFileSync(cppPath, cpp, "utf8");
    const build = cp.spawnSync(
      compiler,
      ["/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/utf-8", cppPath, `/Fo:${path.join(work, "dekker_stress.obj")}`, `/Fe:${exePath}`],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 },
    );
    assert.equal(build.status, 0, `dekker_stress compile failed:\n${build.stdout}\n${build.stderr}`);
    const run = cp.spawnSync(exePath, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(run.status, 0, `dekker_stress failed:\n${run.stdout}\n${run.stderr}`);
    const parsed = JSON.parse(run.stdout.trim());
    assert.equal(parsed.passed, true);
    assert.equal(parsed.violations, 0);
    return { seqCstSourceVerified: true, stress: parsed };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function verifyCppHeapDirectEmbedderWriteGuard() {
  const arenaH = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  const bindingsCpp = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const runtimeCpp = read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");

  // 1) Compile-time V8 13.6 version lock on direct embedder-slot write/clear
  assert.match(
    arenaH,
    /V8_MAJOR_VERSION\s*==\s*13\s*&&\s*V8_MINOR_VERSION\s*==\s*6/u,
    "Direct embedder-slot write/clear must be compile-time locked to V8 13.6",
  );
  assert.match(arenaH, /#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 1/u);
  assert.match(arenaH, /#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 0/u);
  assert.match(arenaH, /#if !GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED/u);
  assert.match(arenaH, /RVA 0x6350/u, "Disassembly evidence for SetAlignedPointerInInternalField must be documented in code");
  assert.match(arenaH, /MarkingSlowFromCppHeapWrappable/u, "Disassembly evidence for v8::Object::Wrap CppHeap barrier must be documented in code");

  // 2) Isolate creation preconditions: cpp_heap == nullptr and WrapperDescriptor indices == -1
  //    (without redundant tautological post-assignment if-check)
  assert.match(runtimeCpp, /create_params\.cpp_heap\s*=\s*nullptr;/u);
  assert.match(runtimeCpp, /create_params\.embedder_wrapper_type_index\s*=\s*-1;/u);
  assert.match(runtimeCpp, /create_params\.embedder_wrapper_object_index\s*=\s*-1;/u);
  assert.doesNotMatch(
    runtimeCpp,
    /if\s*\(\s*create_params\.cpp_heap\s*!=\s*nullptr/u,
    "Redundant post-assignment tautological create_params check should stay removed",
  );
  // 2b) Unified post-call ownership projection condition across release and test-probes
  assert.doesNotMatch(
    bindingsCpp,
    /#if\s+!GODOTTSX_ENABLE_TEST_PROBES[\s\S]{0,160}JS_OWNED_OBJECT/u,
    "Required-object post-call ownership check must be unified across release and test-probes",
  );

  // 3) Zero v8::Object::Wrap calls across the entire native runtime
  const nativeRoot = path.join(root, "native/godottsx_runtime");
  const wrapHits = [];
  const walkNative = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkNative(full);
      else if (/\.(?:c|cc|cpp|h|hpp)$/u.test(ent.name)) {
        const txt = fs.readFileSync(full, "utf8");
        // Strip single-line comments before scanning for actual Wrap calls
        const stripped = txt.replace(/\/\/[^\n]*/gu, "");
        if (/\bObject::Wrap\s*\(|->Wrap\s*\(/u.test(stripped)) {
          wrapHits.push(path.relative(root, full));
        }
      }
    }
  };
  walkNative(nativeRoot);
  assert.deepEqual(wrapHits, [], `Runtime must never call v8::Object::Wrap on typed objects: ${JSON.stringify(wrapHits)}`);

  // 4) Runtime read-back calibration preserved in ensure_fast_v8_api_object_layout_verified
  const calStart = bindingsCpp.indexOf("void ensure_fast_v8_api_object_layout_verified(");
  assert.ok(calStart >= 0);
  const calEnd = bindingsCpp.indexOf("g_fast_v8_direct_embedder_write_state.store(write_state", calStart);
  assert.ok(calEnd > calStart, "Missing g_fast_v8_direct_embedder_write_state.store(write_state)");
  const calBody = bindingsCpp.slice(calStart, calEnd + 200);
  assert.match(calBody, /obj2b->GetAlignedPointerFromInternalField\(0\)/u);
  assert.match(calBody, /obj2b->GetInternalField\(1\)/u);
  assert.match(calBody, /GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED\s*&&\s*verified/u);

  // 5) Compiled C++20 version-lock negative control: verify V8 13.7 and 14.0 compile
  //    with GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED == 0 (falling back to API),
  //    while V8 13.6 compiles with == 1 and passes real wee8.lib direct write/read-back.
  const os = require("node:os");
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const sdk = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
  const lib = path.join(sdk, "Lib/Win64/wee8.lib");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-r4-v8verlock-"));
  try {
    // 5a) Version-lock macro negative control for 13.7 and 14.0
    const lockCheckCpp = String.raw`
#if defined(V8_MAJOR_VERSION) && defined(V8_MINOR_VERSION) && \
    V8_MAJOR_VERSION == 13 && V8_MINOR_VERSION == 6
#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 1
#else
#define GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED 0
#endif
static_assert(GODOTTSX_V8_DIRECT_EMBEDDER_WRITE_SUPPORTED == EXPECTED_SUPPORTED, "version lock mismatch");
int main() { return 0; }
`;
    const lockPath = path.join(work, "lock_check.cpp");
    fs.writeFileSync(lockPath, lockCheckCpp, "utf8");
    for (const [maj, min, exp] of [[13, 6, 1], [13, 7, 0], [14, 0, 0], [12, 9, 0]]) {
      const r = cp.spawnSync(
        compiler,
        [
          "/nologo", "/c", "/std:c++20",
          `/DV8_MAJOR_VERSION=${maj}`, `/DV8_MINOR_VERSION=${min}`, `/DEXPECTED_SUPPORTED=${exp}`,
          lockPath, `/Fo:${path.join(work, `lock_${maj}_${min}.obj`)}`,
        ],
        { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 },
      );
      assert.equal(r.status, 0, `version lock check (${maj}.${min} -> ${exp}) failed:\n${r.stdout}\n${r.stderr}`);
    }

    // 5b) Real V8 13.6 wee8.lib verification: confirms V8 13.6 default isolate has
    //     GetCppHeap() != nullptr, embedder_wrapper_*_index == -1, and direct write/clear
    //     matches GetAlignedPointerFromInternalField / GetInternalField cleanly.
    const cpp = String.raw`
#include <v8.h>
#include <v8-version.h>
#include <libplatform/libplatform.h>
#include <cstdio>
#include <cstdint>
#include <memory>

static_assert(V8_MAJOR_VERSION == 13 && V8_MINOR_VERSION == 6, "Expected V8 13.6 SDK");

int main(int argc, char **argv) {
  v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  auto alloc = std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams p;
  p.array_buffer_allocator = alloc.get();
  p.cpp_heap = nullptr;
  p.embedder_wrapper_type_index = -1;
  p.embedder_wrapper_object_index = -1;
  v8::Isolate *iso = v8::Isolate::New(p);
  const bool default_cpp_heap_attached = (iso->GetCppHeap() != nullptr);
  bool rw_ok = false;
  {
    v8::Isolate::Scope is(iso);
    v8::HandleScope hs(iso);
    auto ctx = v8::Context::New(iso);
    v8::Context::Scope cs(ctx);
    auto tpl = v8::ObjectTemplate::New(iso);
    tpl->SetInternalFieldCount(2);
    auto obj = tpl->NewInstance(ctx).ToLocalChecked();
    using A = v8::internal::Address;
    using I = v8::internal::Internals;
    const A raw = v8::internal::ValueHelper::ValueAsAddress(*obj);
    constexpr int kSlot0Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize;
    constexpr int kSlot1Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize;
    void *sentinel = reinterpret_cast<void *>(uintptr_t(0x12345670u));
    *reinterpret_cast<A *>(raw - v8::internal::kHeapObjectTag + kSlot0Off) = reinterpret_cast<A>(sentinel);
    *reinterpret_cast<A *>(raw - v8::internal::kHeapObjectTag + kSlot1Off) = I::IntToSmi(23);
    const bool r0 = obj->GetAlignedPointerFromInternalField(0) == sentinel;
    auto d1 = obj->GetInternalField(1);
    const bool r1 = !d1.IsEmpty() && d1->IsValue() && d1.As<v8::Value>()->IsUint32() &&
        d1.As<v8::Value>().As<v8::Uint32>()->Value() == 23u;
    *reinterpret_cast<A *>(raw - v8::internal::kHeapObjectTag + kSlot0Off) = 0;
    const bool c0 = obj->GetAlignedPointerFromInternalField(0) == nullptr;
    rw_ok = r0 && r1 && c0;
  }
  iso->Dispose();
  v8::V8::Dispose();
  v8::V8::DisposePlatform();
  std::printf("{\"passed\":%s,\"v8Major\":%d,\"v8Minor\":%d,\"defaultCppHeapAttached\":%s,\"directRwReadBackOk\":%s}\n",
      rw_ok ? "true" : "false", V8_MAJOR_VERSION, V8_MINOR_VERSION,
      default_cpp_heap_attached ? "true" : "false",
      rw_ok ? "true" : "false");
  return rw_ok ? 0 : 1;
}
`;
    const cppPath = path.join(work, "v8_13_6_embedder_rw.cpp");
    const exePath = path.join(work, "v8_13_6_embedder_rw.exe");
    fs.writeFileSync(cppPath, cpp, "utf8");
    const build = cp.spawnSync(
      compiler,
      [
        "/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/Zc:__cplusplus", "/utf-8",
        "/DBUILDING_V8_SHARED", "/DPLATFORM_WINDOWS", "/DNOMINMAX", "/D_ITERATOR_DEBUG_LEVEL=0",
        `/I${path.join(sdk, "Inc")}`, cppPath,
        `/Fo:${path.join(work, "v8_13_6_embedder_rw.obj")}`, `/Fe:${exePath}`,
        "/link", "/INCREMENTAL:NO", lib, "winmm.lib", "dbghelp.lib", "shlwapi.lib",
      ],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 90000 },
    );
    assert.equal(build.status, 0, `v8_13_6_embedder_rw compile failed:\n${build.stdout}\n${build.stderr}`);
    const run = cp.spawnSync(exePath, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(run.status, 0, `v8_13_6_embedder_rw failed:\n${run.stdout}\n${run.stderr}`);
    const parsed = JSON.parse(run.stdout.trim());
    assert.equal(parsed.passed, true);
    assert.equal(parsed.v8Major, 13);
    assert.equal(parsed.v8Minor, 6);
    assert.equal(parsed.directRwReadBackOk, true);
    return {
      versionLockVerified: true,
      zeroObjectWrapCalls: true,
      isolatePreconditionsVerified: true,
      versionMatrixChecked: ["13.6->1", "13.7->0", "14.0->0", "12.9->0"],
      wee8V8136Check: parsed,
    };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function verifyPooledStateReaderInventoryInSource() {
  const rootsToScan = [
    "native/godottsx_runtime",
    "js-core",
    "tools/godottsx-debug-instrumenter",
  ];
  const descriptorHits = [];
  const readerFiles = new Set();
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(?:c|cc|cpp|h|hpp|ts|js|cjs|mjs|inc)$/u.test(ent.name)) {
        const rel = path.relative(root, full).replace(/\\/gu, "/");
        const txt = fs.readFileSync(full, "utf8");
        if (!/__godottsxNativeDebugState|pooledState/u.test(txt)) continue;
        readerFiles.add(rel);
        // Ensure no code inspects own data property descriptors on pooledState/debugState properties
        if (/getOwnPropertyDescriptors?\s*\(\s*(?:pooledState|__godottsxNativeDebugState|globalThis\.__godottsxNativeDebugState|state)\s*[,)]/u.test(txt)) {
          descriptorHits.push(rel);
        }
      }
    }
  };
  for (const r of rootsToScan) walk(path.join(root, r));
  assert.deepEqual(
    descriptorHits,
    [],
    `Found descriptor inspection on pooledState/__godottsxNativeDebugState: ${JSON.stringify(descriptorHits)}`,
  );
  // Confirm __godottsxNativeDebugProbe reads state.breakpoints as a value
  const coreRt = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
  assert.match(coreRt, /const state = globalThis\.__godottsxNativeDebugState \|\| \{\};/u);
  assert.match(coreRt, /Array\.isArray\(state\.breakpoints\)/u);
  return {
    zeroDescriptorReads: true,
    scannedReferenceFiles: Array.from(readerFiles).sort(),
  };
}

function runLivePooledStateAndHotSlotLivenessTest(variant) {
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

  const runRoot = fs.mkdtempSync(path.join(root, `.generated-checks/v8-r4-dbgstate-${variant.name}-`));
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
  "godottsx/asset-bundle.js",
      "godottsx/index.js",
      "godottsx/struct-view.js",
      "godottsx/worker-runtime.js",
    ];
    require("./helpers/v8-current-sdk.cjs")(root, path.join(projectDir, "bundle"), sdkModules, variant.bindingProfile);
    write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    write("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    write(
      "bundle/entry.js",
      `"use strict";
const {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  Node3D,
} = require("godottsx/godot");

let latestHotCapture = null;
let targetTicks = 0;

class DebugStateHotNode extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    this._ticks = 0;
  }
  _process(_delta) {
    this._ticks += 1;
    // Let frames 1..4 stay pure so hotUpd1 activates and sets dbgLazySlot/dbgLazyMethod.
    if (this._ticks === 5) {
      const s = globalThis.__godottsxNativeDebugState;
      const dEv = Object.getOwnPropertyDescriptor(s, "eventType");
      const dSrc = Object.getOwnPropertyDescriptor(s, "sourcePath");
      const dH = Object.getOwnPropertyDescriptor(s, "handle");
      // Debugger-style property value reads (NOT descriptor data assumptions):
      const direct = {
        schemaVersion: s.schemaVersion,
        eventType: s.eventType,
        sourcePath: s.sourcePath,
        handle: s.handle,
        breakpointsLen: Array.isArray(s.breakpoints) ? s.breakpoints.length : -1,
      };
      const jsonRoundTrip = JSON.parse(JSON.stringify(s));
      const assigned = Object.assign({}, s);
      const keys = Object.keys(s).sort();
      const probeRes = typeof globalThis.__godottsxNativeDebugProbe === "function"
        ? globalThis.__godottsxNativeDebugProbe({
            sourcePath: s.sourcePath,
            line: 12,
            column: 1,
            functionName: "_process",
          })
        : { ok: false };
      latestHotCapture = {
        hasGetterEventType: Boolean(dEv && typeof dEv.get === "function" && typeof dEv.set === "function"),
        hasGetterSourcePath: Boolean(dSrc && typeof dSrc.get === "function" && typeof dSrc.set === "function"),
        hasGetterHandle: Boolean(dH && typeof dH.get === "function" && typeof dH.set === "function"),
        direct,
        jsonRoundTrip,
        assigned,
        keys,
        probeOk: Boolean(probeRes && probeRes.ok),
      };
    }
    if (this._ticks === 6) {
      // Exercise setter materialization on live pooledState while dbgLazySlot >= 0:
      const s = globalThis.__godottsxNativeDebugState;
      const prevEv = s.eventType;
      const prevSrc = s.sourcePath;
      const prevH = s.handle;
      s.eventType = "godot.behaviour.custom_check";
      s.sourcePath = "res://scripts/ts/CustomCheck.ts";
      s.handle = "custom_handle_check";
      const afterSet = {
        eventType: s.eventType,
        sourcePath: s.sourcePath,
        handle: s.handle,
      };
      // Restore original values
      s.eventType = prevEv;
      s.sourcePath = prevSrc;
      s.handle = prevH;
      latestHotCapture.setterRoundTrip = afterSet;
      latestHotCapture.restoredMatch =
        s.eventType === prevEv && s.sourcePath === prevSrc && s.handle === prevH;
    }
    if (this._ticks === 7) {
      // §2.5 item 1 live test: churn 64 non-hot-slot Node3Ds inside active hotUpd1 tick
      for (let i = 0; i < 64; i += 1) {
        const tmp = new Node3D();
        tmp.free();
      }
    }
  }
  getHotCapture() {
    return {
      ticks: this._ticks,
      capture: latestHotCapture,
      targetTicks,
    };
  }
}

class HotSlotTargetNode extends GodotBehaviour {
  _process(_delta) {
    targetTicks += 1;
  }
}

const registry = new GodotBehaviourRegistry()
  .register("DebugStateHotNode", DebugStateHotNode)
  .register("HotSlotTargetNode", HotSlotTargetNode);
const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}
module.exports = {
  factories,
  createGodotJsBehaviourHost,
  DebugStateHotNode: factories.DebugStateHotNode,
  HotSlotTargetNode: factories.HotSlotTargetNode,
};
`,
    );
    write(
      "bundle/godottsx.bundle.json",
      JSON.stringify({
        name: `r4-dbgstate-${variant.name}`,
        entry: "entry.js",
        modules: ["entry.js", ...sdkModules, "godottsx/godot.js", "node_modules/godottsx/godot.js"],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2),
    );
    write(
      "scripts/ts/DebugStateHotNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { DebugStateHotNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "DebugStateHotNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class DebugStateHotNode extends Base {",
        "  getHotCapture() { return super.getHotCapture(); }",
        "}",
        "",
      ].join("\n"),
    );
    write(
      "scripts/ts/HotSlotTargetNode.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { HotSlotTargetNode as Base } from "../../bundle/entry";',
        '@gdclass({ name: "HotSlotTargetNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class HotSlotTargetNode extends Base {}",
        "",
      ].join("\n"),
    );
    write(
      "run.gd",
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _frames(n: int) -> void:",
        "\tfor _i in range(n): await process_frame",
        "func _run() -> void:",
        "\tvar main := Node.new()",
        '\tmain.name = "Main"',
        "\troot.add_child(main)",
        '\tvar rt: Node = ClassDB.instantiate("GodotTSXRuntime")',
        '\trt.name = "GodotTSXRuntime"',
        "\tmain.add_child(rt)",
        "\tawait _frames(2)",
        '\tvar s_hot: Script = ResourceLoader.load("res://scripts/ts/DebugStateHotNode.ts")',
        '\tvar s_tgt: Script = ResourceLoader.load("res://scripts/ts/HotSlotTargetNode.ts")',
        "\tvar hot := Node3D.new()",
        '\thot.name = "HotNode"',
        "\thot.set_script(s_hot)",
        "\tmain.add_child(hot)",
        "\tawait _frames(6)",
        '\tvar cap_mid: Dictionary = hot.call("getHotCapture")',
        '\tvar handle_str := String(cap_mid.get("capture", {}).get("direct", {}).get("handle", ""))',
        "\t# Advance 1 frame so hotUpd1 runs _process (setting lazy dbgLazySlot/dbgLazyMethod=2)",
        "\t# with zero intervening method calls before the debugger watch-expression read:",
        "\tawait _frames(1)",
        "\t# Exact debugger watch-expression evaluator reading lazy pooledState properties:",
        '\tvar ev_type = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.eventType"})',
        '\tvar ev_src = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.sourcePath"})',
        '\tvar ev_hdl = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.handle"})',
        "\t# Add second hot-slot node, tick, then natively free it while ticking (§2.5 item 1 + materializeLazyDbg):",
        "\tvar tgt := Node3D.new()",
        '\ttgt.name = "TgtNode"',
        "\ttgt.set_script(s_tgt)",
        "\tmain.add_child(tgt)",
        "\tawait _frames(4)",
        '\tvar before_free: Dictionary = hot.call("getHotCapture")',
        "\t# Also churn 32 native non-hot-slot Node3Ds from GDScript:",
        "\tfor _i in range(32):",
        "\t\tvar n := Node3D.new()",
        "\t\tmain.add_child(n)",
        "\t\tmain.remove_child(n)",
        "\t\tn.free()",
        "\tmain.remove_child(tgt)",
        "\ttgt.free()",
        "\t# Immediately read pooledState via debugger watch evaluator right after tgt slot disposal (no intervening call_method):",
        '\tvar post_ev = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.eventType"})',
        '\tvar post_src = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.sourcePath"})',
        '\tvar post_hdl = rt.call("evaluate_debug_expression", {"handle": handle_str, "expression": "globalThis.__godottsxNativeDebugState.handle"})',
        "\tawait _frames(4)",
        '\tvar after_free: Dictionary = hot.call("getHotCapture")',
        "\tmain.remove_child(hot)",
        "\thot.free()",
        "\tawait _frames(2)",
        '\trt.call("dispose_runtime")',
        "\tvar report := {",
        '\t\t"ok": true,',
        '\t\t"capMid": cap_mid,',
        '\t\t"evalEventType": ev_type,',
        '\t\t"evalSourcePath": ev_src,',
        '\t\t"evalHandle": ev_hdl,',
        '\t\t"beforeFree": before_free,',
        '\t\t"postSlotFree": {"eventType": post_ev, "sourcePath": post_src, "handle": post_hdl},',
        '\t\t"afterFree": after_free,',
        "\t}",
        '\tprint("r4_dbgstate_result:" + JSON.stringify(report))',
        "\tmain.free()",
        "\tawait _frames(1)",
        "\tquit(0)",
        "",
      ].join("\n"),
    );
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
    write("project.godot", 'config_version=5\n[application]\nconfig/name="R4DbgState"\nrun/flush_stdout_on_print=true\n');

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
    assert.equal(run.status, 0, `[§2.4 ${variant.name}] Godot exited ${run.status}:\n${out.slice(-3000)}`);
    const m = out.match(/r4_dbgstate_result:([^\r\n]+)/u);
    assert.ok(m, `[§2.4 ${variant.name}] Missing r4_dbgstate_result:\n${out.slice(-3000)}`);
    const parsed = JSON.parse(m[1]);
    assert.equal(parsed.ok, true);
    const cap = parsed.capMid.capture;
    assert.ok(cap, `[§2.4 ${variant.name}] hotUpd1 did not run frame 5 capture: ${JSON.stringify(parsed)}`);
    assert.equal(cap.hasGetterEventType, true, "pooledState.eventType must be getter/setter accessor");
    assert.equal(cap.hasGetterSourcePath, true, "pooledState.sourcePath must be getter/setter accessor");
    assert.equal(cap.hasGetterHandle, true, "pooledState.handle must be getter/setter accessor");
    assert.equal(cap.direct.schemaVersion, "godottsx-debug-probe-state-v1");
    assert.equal(cap.direct.eventType, "godot.behaviour.update");
    assert.equal(cap.direct.sourcePath, "res://scripts/ts/DebugStateHotNode.ts");
    assert.ok(typeof cap.direct.handle === "string" && cap.direct.handle.length > 0);
    assert.equal(cap.direct.breakpointsLen, 0);
    assert.equal(cap.jsonRoundTrip.eventType, cap.direct.eventType);
    assert.equal(cap.jsonRoundTrip.sourcePath, cap.direct.sourcePath);
    assert.equal(cap.jsonRoundTrip.handle, cap.direct.handle);
    assert.equal(cap.assigned.eventType, cap.direct.eventType);
    assert.equal(cap.assigned.sourcePath, cap.direct.sourcePath);
    assert.equal(cap.assigned.handle, cap.direct.handle);
    assert.deepEqual(cap.keys, ["breakpoints", "eventType", "handle", "schemaVersion", "sourcePath"]);
    assert.equal(cap.probeOk, true);

    // Debugger watch-expression evaluator assertions:
    assert.equal(parsed.evalEventType.ok, true, JSON.stringify(parsed.evalEventType));
    assert.equal(parsed.evalEventType.value, "godot.behaviour.update");
    assert.equal(parsed.evalSourcePath.ok, true, JSON.stringify(parsed.evalSourcePath));
    assert.equal(parsed.evalSourcePath.value, "res://scripts/ts/DebugStateHotNode.ts");
    assert.equal(parsed.evalHandle.ok, true, JSON.stringify(parsed.evalHandle));
    assert.equal(parsed.evalHandle.value, cap.direct.handle);

    // Setter materialization check (frame 6):
    assert.deepEqual(cap.setterRoundTrip, {
      eventType: "godot.behaviour.custom_check",
      sourcePath: "res://scripts/ts/CustomCheck.ts",
      handle: "custom_handle_check",
    });
    assert.equal(cap.restoredMatch, true);

    // Post-slot-free debugger watch-expression check (right after tgt.free() triggers materializeLazyDbg()):
    assert.equal(parsed.postSlotFree.eventType.ok, true, JSON.stringify(parsed.postSlotFree));
    assert.equal(parsed.postSlotFree.sourcePath.ok, true, JSON.stringify(parsed.postSlotFree));
    assert.equal(parsed.postSlotFree.handle.ok, true, JSON.stringify(parsed.postSlotFree));
    assert.ok(typeof parsed.postSlotFree.eventType.value === "string" && parsed.postSlotFree.eventType.value.length > 0);
    assert.ok(typeof parsed.postSlotFree.sourcePath.value === "string" && parsed.postSlotFree.sourcePath.value.length > 0);
    assert.ok(typeof parsed.postSlotFree.handle.value === "string" && parsed.postSlotFree.handle.value.length > 0);

    // §2.5 item 1 live check: hot node keeps ticking after 64 JS + 32 native non-hot-slot frees,
    // while freed HotSlotTargetNode stops immediately (0 post-free ticks).
    assert.ok(parsed.beforeFree.targetTicks >= 3, JSON.stringify(parsed.beforeFree));
    assert.equal(
      parsed.afterFree.targetTicks,
      parsed.beforeFree.targetTicks,
      "Freed hot-slot node must stop ticking immediately with 0 post-free ticks",
    );
    assert.ok(
      parsed.afterFree.ticks >= parsed.beforeFree.ticks + 3,
      "Surviving hot-slot node must continue ticking cleanly across non-hot-slot churn and peer free",
    );

    return {
      variant: variant.name,
      passed: true,
      dllSha256: sha256(art.artifactPath),
      accessorVerified: true,
      watchEvaluatorVerified: true,
      postSlotFreeMaterializeVerified: true,
      hotSlotInvalidationLiveVerified: true,
    };
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

function verifySection25InvariantProofsAndStress() {
  // Item 1 source proof: sole readers of g_v8_record_liveness_epoch are hot-slot verification in v8_lifecycle_dispatch.cpp
  const nativeRoot = path.join(root, "native/godottsx_runtime");
  const livenessEpochFiles = new Set();
  const safepointEpochFiles = new Set();
  const walkNative = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkNative(full);
      else if (/\.(?:c|cc|cpp|h|hpp)$/u.test(ent.name)) {
        const rel = path.relative(root, full).replace(/\\/gu, "/");
        const txt = fs.readFileSync(full, "utf8");
        if (/\bg_v8_record_liveness_epoch\b/u.test(txt)) livenessEpochFiles.add(rel);
        if (/\bg_v8_safepoint_work_epoch\b/u.test(txt)) safepointEpochFiles.add(rel);
      }
    }
  };
  walkNative(nativeRoot);
  assert.deepEqual(
    Array.from(livenessEpochFiles).sort(),
    [
      "native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp",
      "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h",
    ],
    `Unexpected reader/writer of g_v8_record_liveness_epoch: ${JSON.stringify(Array.from(livenessEpochFiles))}`,
  );
  assert.deepEqual(
    Array.from(safepointEpochFiles).sort(),
    [
      "native/godottsx_runtime/backends/v8/v8_runtime_internal.h",
      "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h",
    ],
    `Unexpected reader/writer of g_v8_safepoint_work_epoch: ${JSON.stringify(Array.from(safepointEpochFiles))}`,
  );

  // Item 3 source proof: clean safepoint caching requires both node_state_journal_head == nullptr and pending_native_destroy_head == nullptr
  const arenaH = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  const cleanFnStart = arenaH.indexOf("has_clean_pre_call_safepoint_on_owner_thread_fast()");
  assert.ok(cleanFnStart >= 0);
  const cleanFnBody = arenaH.slice(cleanFnStart, cleanFnStart + 900);
  assert.match(cleanFnBody, /node_state_journal_head\s*!=\s*nullptr/u);
  assert.match(cleanFnBody, /pending_native_destroy_head\.load\(std::memory_order_acquire\)\s*==\s*nullptr/u);

  // Item 4 source proof: notify_free discards callbacks_in_flight return values and uses add_void/sub_void
  const pubApi = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
  const nfStart = pubApi.indexOf("void notify_free(");
  assert.ok(nfStart >= 0);
  const nfEnd = pubApi.indexOf("GDExtensionBool notify_reference(", nfStart);
  const nfBody = pubApi.slice(nfStart, nfEnd);
  assert.match(nfBody, /session->callbacks_in_flight\.add_void\(1,\s*std::memory_order_acq_rel\);/u);
  assert.match(nfBody, /session->callbacks_in_flight\.sub_void\(1,\s*std::memory_order_acq_rel\);/u);

  const counterStart = pubApi.indexOf("class OwnerBiasedSessionCounter {");
  assert.ok(counterStart >= 0, "Missing OwnerBiasedSessionCounter in godottsx_public_object_api.cpp");
  const counterEnd = pubApi.indexOf("\n};", counterStart);
  assert.ok(counterEnd > counterStart);
  const counterClassSource = pubApi.slice(counterStart, counterEnd + 3);
  assert.match(counterClassSource, /void add_void\(/u);
  assert.match(counterClassSource, /void sub_void\(/u);

  const os = require("node:os");
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-r4-s25-"));
  try {
    // Compiled C++20 multithreaded test for §2.5 item 3 (safepoint_work 0->1 gating + negative control)
    const safepointCpp = String.raw`
#include <atomic>
#include <cstdio>
#include <cstdint>
#include <thread>
#include <vector>

struct Node {
  std::atomic<Node *> next{nullptr};
};

static int run_model(bool skip_zero_to_one_bump) {
  constexpr int kRounds = 50000;
  std::atomic<Node *> head{nullptr};
  std::atomic<uint64_t> epoch{1};
  std::atomic<int> phase{0};
  std::atomic<int> producers_done{0};
  uint64_t verified_clean_epoch = 0;
  int missed_invalidations = 0;
  Node nodes[2];

  auto push = [&](int idx) {
    Node *rec = &nodes[idx];
    Node *old_head = head.load(std::memory_order_relaxed);
    do {
      rec->next.store(old_head, std::memory_order_relaxed);
    } while (!head.compare_exchange_weak(
        old_head, rec, std::memory_order_release, std::memory_order_relaxed));
    if (!skip_zero_to_one_bump && old_head == nullptr) {
      epoch.fetch_add(1, std::memory_order_acq_rel);
    }
  };

  auto verify_clean_and_cache = [&]() -> bool {
    const uint64_t e = epoch.load(std::memory_order_acquire);
    if (e == verified_clean_epoch) {
      return true; // cached clean fast hit
    }
    if (head.load(std::memory_order_acquire) != nullptr) {
      return false; // dirty: cannot cache clean epoch
    }
    if (epoch.load(std::memory_order_acquire) == e) {
      verified_clean_epoch = e;
    }
    return true;
  };

  std::vector<std::thread> producers;
  for (int tid = 0; tid < 2; ++tid) {
    producers.emplace_back([&, tid]() {
      for (int r = 1; r <= kRounds; ++r) {
        while (phase.load(std::memory_order_acquire) != r) {}
        push(tid);
        producers_done.fetch_add(1, std::memory_order_release);
        while (phase.load(std::memory_order_acquire) == r) {}
      }
    });
  }

  for (int r = 1; r <= kRounds; ++r) {
    // Establish cached clean state while head == nullptr
    head.store(nullptr, std::memory_order_release);
    const bool cached_ok = verify_clean_and_cache();
    if (!cached_ok) ++missed_invalidations;

    producers_done.store(0, std::memory_order_relaxed);
    phase.store(r, std::memory_order_release);
    // Wait until BOTH concurrent producers finish push() (1 sees 0->1, 1 sees 1->2)
    while (producers_done.load(std::memory_order_acquire) != 2) {}

    // Now head is guaranteed non-empty; verify_clean_and_cache MUST NOT take cached clean hit!
    if (verify_clean_and_cache()) {
      ++missed_invalidations;
    }
    // Drain completely to nullptr so next round transitions 0->1 again
    (void)head.exchange(nullptr, std::memory_order_acq_rel);
    phase.store(-r, std::memory_order_release);
  }
  for (auto &t : producers) t.join();
  return missed_invalidations;
}

int main() {
  const int real_missed = run_model(false);
  const int neg_ctrl_missed = run_model(true);
  const bool passed = (real_missed == 0 && neg_ctrl_missed > 0);
  std::printf("{\"passed\":%s,\"rounds\":50000,\"realMissed\":%d,\"negCtrlMissed\":%d}\n",
      passed ? "true" : "false", real_missed, neg_ctrl_missed);
  return passed ? 0 : 1;
}
`;
    const spPath = path.join(work, "safepoint_01_stress.cpp");
    const spExe = path.join(work, "safepoint_01_stress.exe");
    fs.writeFileSync(spPath, safepointCpp, "utf8");
    const spBuild = cp.spawnSync(
      compiler,
      ["/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/utf-8", spPath, `/Fo:${path.join(work, "safepoint_01_stress.obj")}`, `/Fe:${spExe}`],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 },
    );
    assert.equal(spBuild.status, 0, `safepoint_01_stress compile failed:\n${spBuild.stdout}\n${spBuild.stderr}`);
    const spRun = cp.spawnSync(spExe, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(spRun.status, 0, `safepoint_01_stress failed:\n${spRun.stdout}\n${spRun.stderr}`);
    const safepointStress = JSON.parse(spRun.stdout.trim());
    assert.equal(safepointStress.passed, true);
    assert.equal(safepointStress.realMissed, 0);
    assert.ok(safepointStress.negCtrlMissed > 0);

    // Compiled C++20 multithreaded test for §2.5 item 4 (ACTUAL OwnerBiasedSessionCounter extracted from source!)
    const counterCpp = String.raw`
#define NOMINMAX
#include <windows.h>
#include <atomic>
#include <cstdio>
#include <cstdint>
#include <thread>
#include <vector>

#define _NO_INLINE_ __declspec(noinline)
static inline uint32_t current_os_thread_id() noexcept {
  return static_cast<uint32_t>(GetCurrentThreadId());
}

${counterClassSource}

int main() {
  const uint32_t owner_tid = current_os_thread_id();
  OwnerBiasedSessionCounter counter(owner_tid);

  // Phase 1: Multithreaded conservation stress (owner + 3 workers calling add_void/sub_void)
  constexpr int kOpsPerThread = 100000;
  std::atomic<bool> start{false};
  std::atomic<int> underflow_violations{0};
  std::vector<std::thread> workers;
  for (int w = 0; w < 3; ++w) {
    workers.emplace_back([&]() {
      while (!start.load(std::memory_order_acquire)) {}
      for (int i = 0; i < kOpsPerThread; ++i) {
        counter.add_void(1, std::memory_order_acq_rel);
        if (counter.load(std::memory_order_acquire) == 0) {
          underflow_violations.fetch_add(1, std::memory_order_relaxed);
        }
        counter.sub_void(1, std::memory_order_acq_rel);
      }
    });
  }
  start.store(true, std::memory_order_release);
  for (int i = 0; i < kOpsPerThread; ++i) {
    counter.add_void(1, std::memory_order_acq_rel);
    if (counter.load(std::memory_order_acquire) == 0) {
      underflow_violations.fetch_add(1, std::memory_order_relaxed);
    }
    counter.sub_void(1, std::memory_order_acq_rel);
  }
  for (auto &t : workers) t.join();
  const uint64_t after_phase1 = counter.load(std::memory_order_acquire);

  // Phase 2: Cross-thread in-flight visibility barrier (owner add_void(1) observed by off-thread load(acquire), and vice versa)
  constexpr int kBarrierRounds = 20000;
  std::atomic<int> step{0};
  int visibility_violations = 0;
  std::thread observer([&]() {
    for (int r = 1; r <= kBarrierRounds; ++r) {
      while (step.load(std::memory_order_acquire) != (r * 2 - 1)) {}
      if (counter.load(std::memory_order_acquire) < 1) {
        ++visibility_violations;
      }
      counter.add_void(1, std::memory_order_acq_rel);
      step.store(r * 2, std::memory_order_release);
      while (step.load(std::memory_order_acquire) != -(r * 2 - 1)) {}
      counter.sub_void(1, std::memory_order_acq_rel);
      step.store(-(r * 2), std::memory_order_release);
    }
  });
  for (int r = 1; r <= kBarrierRounds; ++r) {
    counter.add_void(1, std::memory_order_acq_rel);
    step.store(r * 2 - 1, std::memory_order_release);
    while (step.load(std::memory_order_acquire) != r * 2) {}
    if (counter.load(std::memory_order_acquire) != 2) {
      ++visibility_violations;
    }
    counter.sub_void(1, std::memory_order_acq_rel);
    if (counter.load(std::memory_order_acquire) != 1) {
      ++visibility_violations;
    }
    step.store(-(r * 2 - 1), std::memory_order_release);
    while (step.load(std::memory_order_acquire) != -(r * 2)) {}
    if (counter.load(std::memory_order_acquire) != 0) {
      ++visibility_violations;
    }
  }
  observer.join();
  const uint64_t final_load = counter.load(std::memory_order_acquire);
  const bool passed = (underflow_violations.load() == 0 && after_phase1 == 0 && visibility_violations == 0 && final_load == 0);
  std::printf("{\"passed\":%s,\"opsPerThread\":%d,\"barrierRounds\":%d,\"underflowViolations\":%d,\"visibilityViolations\":%d,\"finalLoad\":%llu}\n",
      passed ? "true" : "false", kOpsPerThread, kBarrierRounds,
      underflow_violations.load(), visibility_violations,
      static_cast<unsigned long long>(final_load));
  return passed ? 0 : 1;
}
`;
    const cPath = path.join(work, "owner_biased_void_stress.cpp");
    const cExe = path.join(work, "owner_biased_void_stress.exe");
    fs.writeFileSync(cPath, counterCpp, "utf8");
    const cBuild = cp.spawnSync(
      compiler,
      ["/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/utf-8", cPath, `/Fo:${path.join(work, "owner_biased_void_stress.obj")}`, `/Fe:${cExe}`],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 60000 },
    );
    assert.equal(cBuild.status, 0, `owner_biased_void_stress compile failed:\n${cBuild.stdout}\n${cBuild.stderr}`);
    const cRun = cp.spawnSync(cExe, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(cRun.status, 0, `owner_biased_void_stress failed:\n${cRun.stdout}\n${cRun.stderr}`);
    const counterStress = JSON.parse(cRun.stdout.trim());
    assert.equal(counterStress.passed, true);

    return {
      livenessEpochSoleReadersVerified: true,
      safepointEpochSoleReadersVerified: true,
      safepoint01Stress: safepointStress,
      ownerBiasedAddSubVoidStress: counterStress,
    };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function verifyR6CleanupAndHotOrderContract() {
  const arenaCpp = fs.readFileSync(
    path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),
    "utf8",
  );
  const arenaH = fs.readFileSync(
    path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),
    "utf8",
  );
  const rtInternalH = fs.readFileSync(
    path.join(root, "native/godottsx_runtime/backends/v8/v8_runtime_internal.h"),
    "utf8",
  );
  const orderPath = path.join(
    root,
    "native/godottsx_runtime/build/scons/windows_v8_speed_hot_order.txt",
  );

  // §4.1: allocate_in_valid_context must delegate common record init to pop_and_init_record_base on both paths
  const allocStart = arenaCpp.indexOf("V8TypedObjectRecord *V8TypedObjectArena::allocate_in_valid_context(");
  assert.ok(allocStart >= 0, "Missing allocate_in_valid_context definition");
  const allocEnd = arenaCpp.indexOf("V8TypedObjectRecord *V8TypedObjectArena::allocate_borrowed_non_ref_engine_object(", allocStart);
  assert.ok(allocEnd > allocStart);
  const allocBody = arenaCpp.slice(allocStart, allocEnd);
  const allocCodeOnly = allocBody.replace(/\/\/[^\n]*/gu, "");
  assert.equal(
    (allocCodeOnly.match(/\bpop_and_init_record_base\(/gu) || []).length,
    2,
    "allocate_in_valid_context must call pop_and_init_record_base on both reservation and general paths",
  );
  assert.doesNotMatch(
    allocBody,
    /record->opaque\.arena\s*=\s*this;/u,
    "Common record field initialization must live in pop_and_init_record_base, not duplicated in allocate_in_valid_context",
  );

  // §4.2: all 3 legacy release vs test-probes divergences must be unified
  const borrowStart = arenaCpp.indexOf("const StringName *V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy(");
  const borrowEnd = arenaCpp.indexOf("bool V8TypedObjectArena::string_name_from_v8_with_identity_hash(", borrowStart);
  assert.ok(borrowStart >= 0 && borrowEnd > borrowStart);
  const borrowBody = arenaCpp.slice(borrowStart, borrowEnd);
  assert.doesNotMatch(borrowBody, /!GODOTTSX_ENABLE_TEST_PROBES/u, "StringName MRU must not diverge on !GODOTTSX_ENABLE_TEST_PROBES");
  assert.match(borrowBody, /mru\.key == value/u);
  assert.match(borrowBody, /\+\+string_name_cache_borrow_hit_count;/u);

  const isoStart = rtInternalH.indexOf("v8_isolate_matches_current_fast(");
  const isoEnd = rtInternalH.indexOf("try_decode_v8_int32_fast(", isoStart);
  assert.ok(isoStart >= 0 && isoEnd > isoStart);
  assert.doesNotMatch(
    rtInternalH.slice(isoStart, isoEnd),
    /!GODOTTSX_ENABLE_TEST_PROBES/u,
    "v8_isolate_matches_current_fast must not diverge on !GODOTTSX_ENABLE_TEST_PROBES",
  );

  const turnStart = arenaH.indexOf("has_pending_fast_turn_safepoint_work(");
  const exitEnd = arenaH.indexOf("refresh_js_owned_node_states_at_safepoint_fast(", turnStart);
  assert.ok(turnStart >= 0 && exitEnd > turnStart);
  const fastWorkBlock = arenaH.slice(turnStart, exitEnd);
  assert.doesNotMatch(
    fastWorkBlock,
    /!GODOTTSX_ENABLE_TEST_PROBES/u,
    "has_pending_fast_turn_safepoint_work / has_pending_fast_exit_gc_work must not diverge on !GODOTTSX_ENABLE_TEST_PROBES",
  );
  assert.doesNotMatch(
    fastWorkBlock,
    /pending_native_destroy_count\.load\([^)]*\)\s*>=\s*kRecordsPerPage/u,
  );

  // §2: hot-function linker order file sanity + stale-order LNK4037 fail-closed contract
  assert.ok(fs.existsSync(orderPath), "Missing windows_v8_speed_hot_order.txt");
  const syms = fs.readFileSync(orderPath, "utf8")
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith(";"));
  assert.ok(syms.length >= 200, `Expected >=200 ordered hot symbols, got ${syms.length}`);
  assert.equal(new Set(syms).size, syms.length, "Duplicate symbols in windows_v8_speed_hot_order.txt");
  for (const requiredSubstr of [
    "push_back@PackedByteArray@godot@@",
    "push_back@Array@godot@@",
    "allocate_in_valid_context@V8TypedObjectArena@godot@@",
    "try_dispatch_fused_clean_delta_turn_fast@V8Runtime@godot@@",
  ]) {
    assert.ok(
      syms.some((s) => s.includes(requiredSubstr)),
      `Hot order file missing required symbol: ${requiredSubstr}`,
    );
  }

  // Verify SConstruct fails if hot-order file is missing and shipping stealth renames match preinclude header 1-to-1
  const sconstructText = read("native/godottsx_runtime/SConstruct");
  assert.match(
    sconstructText,
    /if not os\.path\.isfile\(order_src\):\s*raise RuntimeError\(/u,
    "SConstruct must fail loudly if windows_v8_speed_hot_order.txt is missing",
  );
  const preincludeText = read("native/godottsx_runtime/include/godottsx/shipping_stealth_preinclude.h");
  const headerRenames = new Map();
  for (const m of preincludeText.matchAll(/^#define\s+(GodotTSX\w+)\s+(GdNative\w+)\s*$/gmu)) {
    headerRenames.set(m[1], m[2]);
  }
  assert.ok(headerRenames.size >= 6, `Expected >=6 shipping stealth renames in header, got ${headerRenames.size}`);
  const sconstructOrderStart = sconstructText.indexOf("windows_v8_speed_hot_order_shipping.txt");
  const sconstructOrderEnd = sconstructText.indexOf("/ORDER:@", sconstructOrderStart);
  assert.ok(sconstructOrderStart >= 0 && sconstructOrderEnd > sconstructOrderStart);
  const sconstructRenameBlock = sconstructText.slice(sconstructOrderStart, sconstructOrderEnd);
  const sconstructRenames = [];
  for (const m of sconstructRenameBlock.matchAll(/\(\s*"(GodotTSX\w+)"\s*,\s*"(GdNative\w+)"\s*\)/gu)) {
    sconstructRenames.push([m[1], m[2]]);
  }
  assert.equal(
    sconstructRenames.length,
    headerRenames.size,
    `SConstruct shipping hot-order rename count (${sconstructRenames.length}) must match shipping_stealth_preinclude.h (${headerRenames.size})`,
  );
  for (let i = 0; i < sconstructRenames.length; i += 1) {
    const [orig, ship] = sconstructRenames[i];
    assert.equal(headerRenames.get(orig), ship, `Shipping rename mismatch for ${orig}`);
    for (let j = i + 1; j < sconstructRenames.length; j += 1) {
      assert.ok(
        !sconstructRenames[j][0].startsWith(orig),
        `SConstruct shipping rename "${orig}" must appear after longer prefix "${sconstructRenames[j][0]}"`,
      );
    }
  }

  // Verify build-windows-v8.cjs compiler-version-aware LNK4037 handling for all 3 speed variants
  const buildWinV8Text = read("tools/native-runtime-build-toolchain/build-windows-v8.cjs");
  const lnkCallIdx = buildWinV8Text.indexOf("assertNoStaleHotOrderWarnings({");
  const provCallIdx = buildWinV8Text.indexOf("writeNativeRuntimeArtifactProvenance({");
  assert.ok(
    lnkCallIdx > 0 && provCallIdx > lnkCallIdx,
    "build-windows-v8.cjs must check LNK4037 before writing artifact provenance",
  );
  const {
    assertNoStaleHotOrderWarnings,
    extractStaleHotOrderSymbols,
    findStaleHotOrderWarningLines,
    parseCurrentCompilerVersionFromOutput,
    parseRecordedHotOrderCompilerVersion,
  } = require(path.join(root, "tools/native-runtime-build-toolchain/build-windows-v8.cjs"));
  const recordedCompilerVersion = parseRecordedHotOrderCompilerVersion(fs.readFileSync(orderPath, "utf8"));
  assert.ok(
    recordedCompilerVersion && /^\d+\.\d+\.\d+(?:\.\d+)?$/u.test(recordedCompilerVersion),
    `windows_v8_speed_hot_order.txt must record Generated-By-MSVC-Compiler-Version header, got ${recordedCompilerVersion}`,
  );
  assert.match(
    sconstructText,
    /parse_hot_order_msvc_compiler_version/u,
    "SConstruct must parse Generated-By-MSVC-Compiler-Version from windows_v8_speed_hot_order.txt",
  );
  assert.match(
    sconstructText,
    /godottsx_current_msvc_version:/u,
    "SConstruct must print godottsx_current_msvc_version:<ver> for build-windows-v8.cjs",
  );
  assert.match(
    sconstructText,
    /if compiler_version_mismatch:[\s\S]*replace_flags\(env,\s*"LINKFLAGS",\s*\["\/WX",\s*"\/wx"\],\s*\["\/WX:NO"\]\)/u,
    "SConstruct must relax /WX to /WX:NO only on MSVC compiler version mismatch",
  );
  assert.equal(findStaleHotOrderWarningLines("clean link output\n").length, 0);
  assert.equal(
    findStaleHotOrderWarningLines("LINK : warning LNK4037: 'foo' does not exist; ignored\n").length,
    1,
  );
  assert.equal(
    findStaleHotOrderWarningLines("LINK : 警告 LNK4037: “foo”不存在；已忽略\n").length,
    1,
  );
  assert.deepEqual(
    extractStaleHotOrderSymbols([
      "LINK : warning LNK4037: '?stale_a@godot@@YAXXZ' does not exist; ignored",
      "LINK : 警告 LNK4037: “?stale_b@godot@@YAXXZ”不存在；已忽略",
    ]),
    ["?stale_a@godot@@YAXXZ", "?stale_b@godot@@YAXXZ"],
  );
  assert.equal(
    parseCurrentCompilerVersionFromOutput(`foo\ngodottsx_current_msvc_version:${recordedCompilerVersion}\nbar\n`),
    recordedCompilerVersion,
  );
  assert.equal(
    parseCurrentCompilerVersionFromOutput("godottsx_current_msvc_version:unknown\n"),
    null,
  );
  const os = require("node:os");
  const differentCompilerVersion = recordedCompilerVersion === "19.44.35207" ? "19.51.36252" : "19.44.35207";
  for (const variant of [
    { label: "speed-release", shipping: false, testProbes: false },
    { label: "speed-test-probes", shipping: false, testProbes: true },
    { label: "speed-shipping", shipping: true, testProbes: false },
  ]) {
    assertNoStaleHotOrderWarnings({
      bindingProfile: "speed",
      target: "template_release",
      shipping: variant.shipping,
      testProbes: variant.testProbes,
      output: `godottsx_current_msvc_version:${recordedCompilerVersion}\nCreating library godottsx_runtime.lib and object godottsx_runtime.exp\n`,
    });
    const cleanMismatchWarnings = [];
    const cleanMismatchRes = assertNoStaleHotOrderWarnings({
      bindingProfile: "speed",
      target: "template_release",
      shipping: variant.shipping,
      testProbes: variant.testProbes,
      output:
        `godottsx_current_msvc_version:${differentCompilerVersion}\n` +
        "warning: Windows V8 speed hot-order file was generated with MSVC cl.exe 19.51.36252; relaxing linker /WX to /WX:NO so compiler-version order-file warnings do not abort link.\n" +
        "Creating library godottsx_runtime.lib and object godottsx_runtime.exp\n",
      onWarning: (msg) => cleanMismatchWarnings.push(msg),
    });
    assert.equal(cleanMismatchRes.status, "clean");
    assert.equal(cleanMismatchWarnings.length, 0);

    // Case 1 (same MSVC compiler version): LNK4037 must fail closed and delete degraded DLL + provenance
    const tmpDllSame = path.join(os.tmpdir(), `r7-lnk4037-same-${process.pid}-${variant.label}.dll`);
    const tmpProvSame = `${tmpDllSame}.provenance.json`;
    fs.writeFileSync(tmpDllSame, "dummy");
    fs.writeFileSync(tmpProvSame, "{}");
    try {
      assert.throws(
        () => assertNoStaleHotOrderWarnings({
          bindingProfile: "speed",
          target: "template_release",
          shipping: variant.shipping,
          testProbes: variant.testProbes,
          output:
            `godottsx_current_msvc_version:${recordedCompilerVersion}\n` +
            "godottsx_runtime.dll : warning LNK4037: '?stale@godot@@YAXXZ' does not exist; ignored\n",
          artifactPath: tmpDllSame,
        }),
        (err) => {
          assert.match(err.message, /LNK4037/u);
          assert.match(err.message, new RegExp(variant.label, "u"));
          assert.match(err.message, new RegExp(recordedCompilerVersion.replace(/\./gu, "\\."), "u"));
          if (variant.shipping) assert.match(err.message, /shipping_stealth_preinclude\.h/u);
          return true;
        },
      );
      assert.equal(fs.existsSync(tmpDllSame), false, `Degraded DLL must be removed on matching-compiler LNK4037 (${variant.label})`);
      assert.equal(fs.existsSync(tmpProvSame), false, `Stale provenance must be removed on matching-compiler LNK4037 (${variant.label})`);
    } finally {
      if (fs.existsSync(tmpDllSame)) fs.unlinkSync(tmpDllSame);
      if (fs.existsSync(tmpProvSame)) fs.unlinkSync(tmpProvSame);
    }

    // Case 2 (different MSVC compiler version): LNK4037 must warn with missing symbols & regeneration hint, keep DLL/provenance, and continue
    const tmpDllDiff = path.join(os.tmpdir(), `r7-lnk4037-diff-${process.pid}-${variant.label}.dll`);
    const tmpProvDiff = `${tmpDllDiff}.provenance.json`;
    fs.writeFileSync(tmpDllDiff, "dummy");
    fs.writeFileSync(tmpProvDiff, "{}");
    try {
      const capturedWarnings = [];
      const warnRes = assertNoStaleHotOrderWarnings({
        bindingProfile: "speed",
        target: "template_release",
        shipping: variant.shipping,
        testProbes: variant.testProbes,
        output:
          `godottsx_current_msvc_version:${differentCompilerVersion}\n` +
          "windows_v8_speed_hot_order.txt : warning LNK4037: '?inline_a@godot@@YAXXZ' does not exist; ignored\n" +
          "windows_v8_speed_hot_order.txt : 警告 LNK4037: “?inline_b@godot@@YAXXZ”不存在；已忽略\n",
        artifactPath: tmpDllDiff,
        onWarning: (msg) => capturedWarnings.push(msg),
      });
      assert.equal(warnRes.status, "warned-compiler-mismatch");
      assert.equal(warnRes.warningCount, 2);
      assert.deepEqual(warnRes.missingSymbols, ["?inline_a@godot@@YAXXZ", "?inline_b@godot@@YAXXZ"]);
      assert.equal(capturedWarnings.length, 1);
      assert.match(capturedWarnings[0], /LNK4037/u);
      assert.match(capturedWarnings[0], /\?inline_a@godot@@YAXXZ/u);
      assert.match(capturedWarnings[0], /\?inline_b@godot@@YAXXZ/u);
      assert.match(capturedWarnings[0], /regenerate.*windows_v8_speed_hot_order\.txt/iu);
      assert.match(capturedWarnings[0], new RegExp(recordedCompilerVersion.replace(/\./gu, "\\."), "u"));
      assert.match(capturedWarnings[0], new RegExp(differentCompilerVersion.replace(/\./gu, "\\."), "u"));
      assert.equal(fs.existsSync(tmpDllDiff), true, `DLL must be kept on mismatched-compiler LNK4037 (${variant.label})`);
      assert.equal(fs.existsSync(tmpProvDiff), true, `Provenance must be kept on mismatched-compiler LNK4037 (${variant.label})`);
    } finally {
      if (fs.existsSync(tmpDllDiff)) fs.unlinkSync(tmpDllDiff);
      if (fs.existsSync(tmpProvDiff)) fs.unlinkSync(tmpProvDiff);
    }
  }
  assertNoStaleHotOrderWarnings({
    bindingProfile: "compact",
    target: "template_release",
    output: "warning LNK4037: ignored in non-speed build",
  });

  return {
    passed: true,
    popAndInitCalls: 2,
    unifiedProbeDiffs: 3,
    orderedHotSymbolCount: syms.length,
    recordedHotOrderMsvcVersion: recordedCompilerVersion,
    shippingRenameCount: sconstructRenames.length,
    staleHotOrderLnk4037GuardVerified: true,
    staleHotOrderCompilerMismatchWarningVerified: true,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const requireAll6 = args.includes("--require-all-6-variants");
  const requireSpeed = args.includes("--require-live-dll");
  const filterArg = args.find((a) => a.startsWith("--variants="));
  const variantFilter = filterArg ? new Set(filterArg.slice("--variants=".length).split(",")) : null;

  const sourceGuard = verifyMicrotasksPolicyAutoInSource();
  const requiredObjectShortcutSource = verifyRequiredObjectShortcutUnifiedInSource();
  const dekkerSeqCst = verifyDekkerSeqCstInSourceAndStress();
  const cppHeapGuard = verifyCppHeapDirectEmbedderWriteGuard();
  const pooledStateInventory = verifyPooledStateReaderInventoryInSource();
  const section25Invariants = verifySection25InvariantProofsAndStress();
  const r6CleanupAndLayout = verifyR6CleanupAndHotOrderContract();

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

  const journaledAddChildEquivalence = verifyJournaledAddChildEquivalence(
    requireSpeed,
    requireAll6,
    variantFilter,
  );

  const pooledStateLiveChecks = [];
  for (const v of [
    { name: "speed-release", bindingProfile: "speed", testProbes: false },
    { name: "speed-test-probes", bindingProfile: "speed", testProbes: true },
  ]) {
    if (variantFilter && !variantFilter.has(v.name)) continue;
    const res = runLivePooledStateAndHotSlotLivenessTest(v);
    if (res.skipped && (requireAll6 || (requireSpeed && v.name === "speed-release"))) {
      assert.fail(`[§2.4 ${v.name}] required variant unavailable: ${res.reason}`);
    }
    pooledStateLiveChecks.push(res);
  }

  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    sourceGuard,
    requiredObjectShortcutSource,
    dekkerSeqCst,
    cppHeapGuard,
    pooledStateInventory,
    section25Invariants,
    r6CleanupAndLayout,
    variantResults,
    journaledAddChildEquivalence,
    pooledStateLiveChecks,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
