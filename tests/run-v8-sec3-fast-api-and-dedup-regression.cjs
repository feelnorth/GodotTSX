#!/usr/bin/env node
"use strict";

/**
 * Section 3 (2026-12-15) end-to-end V8 speed regression test:
 *   - 3.2: Frozen builtin prototypes (Array/Promise/Map/JSON/Function.prototype.call)
 *          & locked runtime globals reject tampering with TypeError while HMR reload_bundle() still works;
 *   - 3.5: V8 13.6 Fast API method & scalar property accessor execution (fastApiMethodCallCount > 0 in test-probes)
 *          + hot TurboFan-compiled Node.processMode setter synchronously re-entering JS _notification
 *            (NOTIFICATION_PAUSED=14, NOTIFICATION_UNPAUSED=15, NOTIFICATION_DISABLED=1009, NOTIFICATION_ENABLED=1010);
 *   - 3.6(4): Deduplicated zero-arg scalar & direct property checks preserve exact error semantics across:
 *          (1) 对象已销毁, (2) 类型不符, (3) 调用中被销毁 (both mid-Fast-API _notification self-free & getter self-free),
 *          and (4) 记录回收后用旧包装调用 (cross-turn arena slot reuse ABA rejection).
 */

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.ok(
  args.length <= 1 && args.every((item) => /^--runtime=(?:release|test-probes)$/u.test(item)),
  "Usage: node tests/run-v8-sec3-fast-api-and-dedup-regression.cjs [--runtime=release|test-probes]",
);
const modes = args.length === 1 ? [args[0].slice("--runtime=".length)] : ["release", "test-probes"];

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

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function buildBehavioursJsSource() {
  return `"use strict";
const { GodotBehaviour } = require("godottsx/godot");
const sdk = require("godottsx/generated/godot.full.generated.js");
const api = require("godottsx/godot-typed-api.js");

const shared = {
  pausedCount: 0,
  unpausedCount: 0,
  disabledCount: 0,
  enabledCount: 0,
  reentrantChildCountOk: 0,
  selfDestructTriggered: 0,
  staleWrapperFromTurn1: null,
  updaterTicks: 0,
};

function warmedGetChildCount(n) {
  return n.getChildCount();
}

function warmedGetProcessMode(n) {
  return n.processMode;
}

function warmedSetProcessMode(n, mode) {
  n.processMode = mode;
}

class ReentrantTarget extends GodotBehaviour {
  _process(_delta) {
    shared.updaterTicks += 1;
  }
  _notification(what) {
    if (what === 14) shared.pausedCount += 1;
    else if (what === 15) shared.unpausedCount += 1;
    else if (what === 28) shared.disabledCount += 1;
    else if (what === 29) shared.enabledCount += 1;
    if (what === 14 || what === 15 || what === 28 || what === 29) {
      const transient = { what, tag: "reentrant_alloc" };
      const nativeNode = this.getNativeNode();
      if (transient.what === what && nativeNode && Number(nativeNode.getChildCount()) === 0) {
        shared.reentrantChildCountOk += 1;
      }
    }
  }
}

class SelfDestructOnPause extends GodotBehaviour {
  _notification(what) {
    if (what === 14 && shared.selfDestructTriggered === 0) {
      shared.selfDestructTriggered += 1;
      const nativeNode = this.getNativeNode();
      if (nativeNode) {
        nativeNode.free();
      }
    }
  }
}

class ProbeRunner extends GodotBehaviour {
  _ready() {
    let mode = "turn1";
    try {
      const nativeNode = this.getNativeNode();
      mode = String(nativeNode.getMeta("probe_phase") || "turn1");
      if (mode === "turn1") {
        const result = runTurn1Checks(nativeNode.getParent());
        console.log("sec3_probe_turn1:" + JSON.stringify(result));
      } else if (mode === "turn2") {
        const result = runTurn2RecycleChecks();
        console.log("sec3_probe_turn2:" + JSON.stringify(result));
      }
    } catch (err) {
      const tag = mode === "turn2" ? "sec3_probe_turn2:" : "sec3_probe_turn1:";
      console.log(tag + JSON.stringify({ ok: false, error: String(err && (err.stack || err.message) ? (err.stack || err.message) : err) }));
    }
  }
}

function expectThrowsCode(fn, substr) {
  try {
    fn();
    return { ok: false, reason: "did_not_throw" };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    return { ok: msg.includes(substr), msg };
  }
}

function expectTypeError(fn) {
  try {
    fn();
    return false;
  } catch (err) {
    return err instanceof TypeError;
  }
}

function runTurn1Checks(mainNode) {
  // 1. Section 3.2: Frozen builtins & locked runtime globals
  const frozenChecks = {
    arrayProtoFrozen: Object.isFrozen(Array.prototype),
    promiseProtoFrozen: Object.isFrozen(Promise.prototype),
    mapProtoFrozen: Object.isFrozen(Map.prototype),
    jsonFrozen: Object.isFrozen(JSON),
    rejectArrayTamper: expectTypeError(() => { Array.prototype.__godottsxBackendTypedObjectRef = true; }),
    rejectArrayToJson: expectTypeError(() => { Array.prototype.toJSON = () => "bad"; }),
    rejectPromiseThen: expectTypeError(() => { Promise.prototype.then = () => {}; }),
    rejectMapGet: expectTypeError(() => { Map.prototype.get = () => null; }),
    rejectFnCall: expectTypeError(() => { Function.prototype.call = () => null; }),
    rejectJsonStringify: expectTypeError(() => { JSON.stringify = () => "{}"; }),
    rejectDispatchWrite: expectTypeError(() => { globalThis.__godottsxNativeDispatchTypedLifecycle = () => null; }),
    rejectHostWrite: expectTypeError(() => { globalThis.__godottsxNativeBehaviourHost = null; }),
  };

  // Warm up Fast API method & scalar property getter/setter past TurboFan threshold
  const warmNode = new sdk.Node3D();
  let warmSink = 0;
  for (let i = 0; i < 12000; i += 1) {
    warmSink += Number(warmedGetChildCount(warmNode));
    warmedSetProcessMode(warmNode, (i & 1) === 0 ? 1 : 0);
    warmSink += Number(warmedGetProcessMode(warmNode));
  }
  warmNode.free();

  // 2. Section 3.5: Hot Fast API processMode setter synchronously re-entering JS _notification
  const target = mainNode.getNode("ReentrantTargetNode");
  shared.pausedCount = 0;
  shared.unpausedCount = 0;
  shared.disabledCount = 0;
  shared.enabledCount = 0;
  shared.reentrantChildCountOk = 0;
  for (let i = 0; i < 6000; i += 1) {
    const nextMode = (i & 1) === 0 ? 4 : 0; // 4 = PROCESS_MODE_DISABLED, 0 = PROCESS_MODE_INHERIT
    warmedSetProcessMode(target, nextMode);
    if (Number(warmedGetProcessMode(target)) !== nextMode) {
      throw new Error("processMode mismatch at iteration " + i);
    }
  }

  // 3. Section 3.5 + 3.6(4): Mid-call destruction during Fast API processMode setter
  const victim = mainNode.getNode("VictimNode");
  let midSetterCaught = "";
  try {
    warmedSetProcessMode(victim, 4);
  } catch (err) {
    midSetterCaught = String(err && err.message ? err.message : err);
  }
  const afterMidSetterMethod = expectThrowsCode(() => warmedGetChildCount(victim), "JSB_OBJECT_DISPOSED");
  const afterMidSetterProp = expectThrowsCode(() => warmedGetProcessMode(victim), "JSB_OBJECT_DISPOSED");

  // 4. Section 3.6(4) error matrix: disposed object, wrong type, mid-conversion destruction
  const disposedNode = new sdk.Node3D();
  warmedGetChildCount(disposedNode);
  disposedNode.free();
  const errDisposedMethod = expectThrowsCode(() => warmedGetChildCount(disposedNode), "JSB_OBJECT_DISPOSED");
  const errDisposedProp = expectThrowsCode(() => warmedGetProcessMode(disposedNode), "JSB_OBJECT_DISPOSED");

  const liveNode = new sdk.Node3D();
  const resObj = new sdk.Resource();
  const errWrongClass = expectThrowsCode(() => liveNode.getChildCount.call(resObj), "JSB_METHOD_NOT_BOUND");
  const errPlainObject = expectThrowsCode(() => warmedGetChildCount(Object.create(liveNode)), "JSB_METHOD_NOT_BOUND");
  const errWrongSetterType = expectThrowsCode(() => warmedSetProcessMode(liveNode, "not_an_int"), "JSB_TYPE_MISMATCH");
  liveNode.free();

  const convVictim = new sdk.Node3D();
  let convReplacement = null;
  const poisonedVec = new api.Vector3(1, 2, 3);
  Object.defineProperty(poisonedVec, "x", {
    configurable: true,
    get() {
      convVictim.free();
      convReplacement = new sdk.Node3D();
      return 9;
    },
  });
  const errMidConv = expectThrowsCode(() => { convVictim.position = poisonedVec; }, "JSB_OBJECT_DISPOSED");
  const repPos = convReplacement.position;
  const convReplacementUntouched = Number(repPos.x) === 0 && Number(repPos.y) === 0 && Number(repPos.z) === 0;
  convReplacement.free();

  // Prepare stale wrapper for Turn 2 cross-turn arena slot reuse test
  const doomedForTurn2 = new sdk.Node3D();
  warmedGetChildCount(doomedForTurn2);
  doomedForTurn2.free();
  shared.staleWrapperFromTurn1 = doomedForTurn2;

  return {
    ok: true,
    warmSink,
    frozenChecks,
    reentry: {
      pausedCount: shared.pausedCount,
      unpausedCount: shared.unpausedCount,
      disabledCount: shared.disabledCount,
      enabledCount: shared.enabledCount,
      reentrantChildCountOk: shared.reentrantChildCountOk,
    },
    midSetter: {
      selfDestructTriggered: shared.selfDestructTriggered,
      midSetterCaught,
      afterMidSetterMethod: afterMidSetterMethod.ok,
      afterMidSetterProp: afterMidSetterProp.ok,
    },
    errors: {
      disposedMethod: errDisposedMethod.ok,
      disposedProp: errDisposedProp.ok,
      wrongClass: errWrongClass.ok,
      plainObject: errPlainObject.ok,
      wrongSetterType: errWrongSetterType.ok,
      midConversionDestroy: errMidConv.ok && convReplacementUntouched,
    },
  };
}

function runTurn2RecycleChecks() {
  const stale = shared.staleWrapperFromTurn1;
  shared.staleWrapperFromTurn1 = null;
  const freshNodes = [];
  for (let i = 0; i < 16; i += 1) {
    const n = new sdk.Node3D();
    const c = new sdk.Node3D();
    n.addChild(c);
    freshNodes.push(n);
  }
  const staleMethodRejected = expectThrowsCode(() => warmedGetChildCount(stale), "JSB_OBJECT_DISPOSED");
  const stalePropRejected = expectThrowsCode(() => warmedGetProcessMode(stale), "JSB_OBJECT_DISPOSED");
  let freshChildrenOk = true;
  for (const n of freshNodes) {
    if (Number(warmedGetChildCount(n)) !== 1) freshChildrenOk = false;
    n.free();
  }
  return {
    ok: staleMethodRejected.ok && stalePropRejected.ok && freshChildrenOk,
    staleMethodRejected: staleMethodRejected.ok,
    stalePropRejected: stalePropRejected.ok,
    freshChildrenOk,
    updaterTicks: shared.updaterTicks,
  };
}

module.exports = {
  ReentrantTarget,
  SelfDestructOnPause,
  ProbeRunner,
};
`;
}

function buildEntryJsSource() {
  return `"use strict";
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const b = require("./behaviours");

const registry = new GodotBehaviourRegistry()
  .register("ReentrantTarget", b.ReentrantTarget)
  .register("SelfDestructOnPause", b.SelfDestructOnPause)
  .register("ProbeRunner", b.ProbeRunner);

const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  ReentrantTarget: factories.ReentrantTarget,
  SelfDestructOnPause: factories.SelfDestructOnPause,
  ProbeRunner: factories.ProbeRunner,
};
`;
}

function buildGdScriptDriver() {
  return `extends SceneTree

func _init() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for _i in range(count):
		await process_frame

func _find_console_json(runtime: Node, prefix: String) -> Dictionary:
	var entries: Array = runtime.call("get_recent_console_entries")
	for idx in range(entries.size() - 1, -1, -1):
		var item = entries[idx]
		if typeof(item) == TYPE_DICTIONARY:
			var msg := String(item.get("message", ""))
			if msg.begins_with(prefix):
				return JSON.parse_string(msg.substr(prefix.length()))
	return {}

func _arena_snapshot(runtime: Node) -> Dictionary:
	var health: Dictionary = runtime.call("get_runtime_health")
	var qjs: Dictionary = health.get("quickjs", {})
	return qjs.get("typedObjectArena", {})

func _run() -> void:
	var main_node := Node.new()
	main_node.name = "Main"
	root.add_child(main_node)

	var runtime: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime.name = "GodotTSXRuntime"
	main_node.add_child(runtime)
	await _frames(2)

	var target_script: Script = ResourceLoader.load("res://scripts/ts/ReentrantTarget.ts")
	var victim_script: Script = ResourceLoader.load("res://scripts/ts/SelfDestructOnPause.ts")
	var probe_script: Script = ResourceLoader.load("res://scripts/ts/ProbeRunner.ts")
	if target_script == null or victim_script == null or probe_script == null:
		push_error("missing_ts_scripts")
		quit(1)
		return

	var target_node := Node3D.new()
	target_node.name = "ReentrantTargetNode"
	target_node.set_script(target_script)
	main_node.add_child(target_node)

	var victim_node := Node3D.new()
	victim_node.name = "VictimNode"
	victim_node.set_script(victim_script)
	main_node.add_child(victim_node)
	await _frames(2)

	var before_arena := _arena_snapshot(runtime)

	var probe1 := Node.new()
	probe1.name = "ProbeTurn1"
	probe1.set_meta("probe_phase", "turn1")
	probe1.set_script(probe_script)
	main_node.add_child(probe1)
	main_node.remove_child(probe1)
	probe1.free()
	var turn1 := _find_console_json(runtime, "sec3_probe_turn1:")

	await _frames(2)

	var probe2 := Node.new()
	probe2.name = "ProbeTurn2"
	probe2.set_meta("probe_phase", "turn2")
	probe2.set_script(probe_script)
	main_node.add_child(probe2)
	main_node.remove_child(probe2)
	probe2.free()
	var turn2 := _find_console_json(runtime, "sec3_probe_turn2:")

	var after_arena := _arena_snapshot(runtime)

	# Verify non-shipping reload_bundle() HMR still works cleanly with locked globals
	var reload_res: Dictionary = runtime.call("reload_bundle")
	await _frames(3)

	main_node.remove_child(target_node)
	target_node.free()
	await _frames(2)

	runtime.call("dispose_runtime")
	var report := {
		"ok": true,
		"turn1": turn1,
		"turn2": turn2,
		"diags": runtime.call("get_recent_diagnostics"),
		"consoleCount": (runtime.call("get_recent_console_entries") as Array).size(),
		"beforeArena": before_arena,
		"afterArena": after_arena,
		"reload": {
			"ok": bool(reload_res.get("ok", false)),
			"restoredInstanceCount": int(reload_res.get("restoredInstanceCount", -1)),
		},
	}
	print("v8_sec3_fast_api_dedup_report:" + JSON.stringify(report))
	main_node.free()
	await _frames(2)
	quit(0)
`;
}

function runForMode(runtimeMode) {
  const artifact = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: "speed",
    testProbes: runtimeMode === "test-probes",
  });
  const fresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: artifact.artifactPath,
    artifactLabel: artifact.artifactLabel,
    requireProvenance: true,
    expectedBuild: artifact.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  assert.equal(fresh.fresh, true);
  assert.equal(fresh.provenanceValid, true);

  const hostAdmission = inspectCurrentValidationHost();
  const host = hostAdmission.commonHost.realPath;
  assert.equal(sha256(host), hostAdmission.commonHost.sha256);

  const runBase = path.join(root, ".generated-checks", "v8-sec3-fast-api-dedup");
  fs.mkdirSync(runBase, { recursive: true });
  const projectDir = fs.mkdtempSync(path.join(runBase, `${runtimeMode}-`));
  const writeProjectFile = (relative, content) => {
    const fullPath = path.join(projectDir, relative);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");
  };

  try {
    writeProjectFile("project.godot", 'config_version=5\n\n[application]\nconfig/name="v8-sec3-fast-api-dedup"\n');
    writeProjectFile(
      "addons/godottsx_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "addons/godottsx_runtime/native-runtime-selection.json",
      `${JSON.stringify({
        engine: "v8",
        platform: "windows",
        typedHostMode: "public-gdextension",
        runtimeBackend: {
          engine: "v8",
          runtimeKind: "embedded-js",
          dispatcherBackend: "native-typed-binding",
        },
      }, null, 2)}\n`,
    );
    writeProjectFile(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    writeProjectFile(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(artifact.artifactPath, stagedDll);

    const bundleDir = path.join(projectDir, "bundle");
    writeCurrentV8Sdk(root, bundleDir, sdkModules, "speed");
    writeProjectFile("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    writeProjectFile("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    writeProjectFile("bundle/behaviours.js", buildBehavioursJsSource());
    writeProjectFile("bundle/entry.js", buildEntryJsSource());
    writeProjectFile(
      "bundle/godottsx.bundle.json",
      `${JSON.stringify({
        name: "v8-sec3-fast-api-dedup",
        entry: "entry.js",
        modules: [
          "behaviours.js",
          "entry.js",
          ...sdkModules,
          "godottsx/godot.js",
          "node_modules/godottsx/godot.js",
        ],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );

    writeProjectFile(
      "scripts/ts/ReentrantTarget.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ReentrantTarget as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "ReentrantTarget", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class ReentrantTarget extends Base {",
        "  _notification(what: number) { super._notification(what); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/SelfDestructOnPause.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { SelfDestructOnPause as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "SelfDestructOnPause", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class SelfDestructOnPause extends Base {",
        "  _notification(what: number) { super._notification(what); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/ProbeRunner.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ProbeRunner as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "ProbeRunner", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class ProbeRunner extends Base {",
        "  _ready() { super._ready(); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile("run.gd", buildGdScriptDriver());

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "600"],
      cwd: root,
    });
    const run = spawnSync(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, output.slice(-3000));
    assert.doesNotMatch(
      output,
      /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Leaked instance:|Resources still in use|Fatal error|Check failed:/u,
      `Engine error or leak detected (${runtimeMode}):\n${output.slice(-2500)}`,
    );
    const markerLine = output.split(/\r?\n/u).find((line) => line.startsWith("v8_sec3_fast_api_dedup_report:"));
    assert.ok(markerLine, `Missing report line (${runtimeMode}):\n${output.slice(-2000)}`);
    const report = JSON.parse(markerLine.slice("v8_sec3_fast_api_dedup_report:".length));

    assert.equal(report.ok, true);
    assert.equal(report.turn1?.ok, true, output);
    for (const [k, v] of Object.entries(report.turn1.frozenChecks || {})) {
      assert.equal(v, true, `[${runtimeMode}] frozenChecks.${k} failed`);
    }
    assert.equal(report.turn1.reentry.pausedCount, 3000, `[${runtimeMode}] NOTIFICATION_PAUSED count`);
    assert.equal(report.turn1.reentry.unpausedCount, 3000, `[${runtimeMode}] NOTIFICATION_UNPAUSED count`);
    assert.equal(report.turn1.reentry.disabledCount, 3000, `[${runtimeMode}] NOTIFICATION_DISABLED count`);
    assert.equal(report.turn1.reentry.enabledCount, 3000, `[${runtimeMode}] NOTIFICATION_ENABLED count`);
    assert.equal(report.turn1.reentry.reentrantChildCountOk, 12000, `[${runtimeMode}] reentrant JS call count`);
    assert.equal(report.turn1.midSetter.selfDestructTriggered, 1, `[${runtimeMode}] mid-setter self-destruct triggered`);
    assert.equal(report.turn1.midSetter.afterMidSetterMethod, true, `[${runtimeMode}] mid-setter method disposed rejection`);
    assert.equal(report.turn1.midSetter.afterMidSetterProp, true, `[${runtimeMode}] mid-setter prop disposed rejection`);
    for (const [k, v] of Object.entries(report.turn1.errors || {})) {
      assert.equal(v, true, `[${runtimeMode}] errors.${k} failed`);
    }
    assert.equal(report.turn2?.ok, true, JSON.stringify(report.turn2));
    assert.equal(report.turn2.staleMethodRejected, true);
    assert.equal(report.turn2.stalePropRejected, true);
    assert.equal(report.turn2.freshChildrenOk, true);
    assert.equal(report.reload.ok, true, `[${runtimeMode}] non-shipping reload_bundle() HMR must succeed`);
    assert.equal(report.reload.restoredInstanceCount, 1);

    if (runtimeMode === "test-probes") {
      const fastCalls =
        Number(report.afterArena?.fastApiMethodCallCount || 0) -
        Number(report.beforeArena?.fastApiMethodCallCount || 0);
      assert.ok(fastCalls > 5000, `[test-probes] expected fastApiMethodCallCount > 5000, got ${fastCalls}`);
      console.log(`Windows V8 speed (${runtimeMode}) Sec 3 Fast API + 重入 setter + 去重边界回归通过（fastApiMethodCallCount=${fastCalls}）。`);
    } else {
      console.log(`Windows V8 speed (${runtimeMode}) Sec 3 Fast API + 重入 setter + 去重边界回归通过。`);
    }
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

for (const mode of modes) {
  runForMode(mode);
}
