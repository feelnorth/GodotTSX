#!/usr/bin/env node
"use strict";

// 官方原版 Godot 4.6.2-stable 下 Android V8 公开 GDExtension 模拟器实机端到端验证：
// compact 与 speed 双模式 APK 安装启动、V8 Runtime 健康度、原生绑定自检、
// 6 脚本类 × 450 动态槽位扩容（256 -> 1024）、reload_bundle 热重载与零泄漏退出。
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  androidV8RuntimeArtifactDefinition,
  androidV8RuntimeBuildInputPaths,
  assertNativeRuntimeArtifactFresh,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");

const SDK_MODULES = [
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

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function resolveAndroidSdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "platform-tools", "adb.exe"))) return candidate;
  }
  throw new Error("未找到包含 platform-tools/adb.exe 的 Android SDK。");
}

function resolveJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    process.env.JAVA17_HOME,
    "D:\\soft\\java17",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "bin", "java.exe"))) return candidate;
  }
  throw new Error("未找到 JDK 17。");
}

function resolveStandardGodot() {
  const candidates = [
    process.env.GODOT_BIN,
    path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到官方标准版 Godot 4.6.2 编辑器。");
}

function resolveDebugKeystore() {
  const candidates = [
    path.join(process.env.APPDATA || "", "Godot", "keystores", "debug.keystore"),
    path.join(process.env.USERPROFILE || "", ".android", "debug.keystore"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到 Android debug.keystore。");
}

function runAdb(adbPath, serial, args, options = {}) {
  const execOnce = () => {
    const fullArgs = serial ? ["-s", serial, ...args] : args;
    return childProcess.spawnSync(adbPath, fullArgs, {
      encoding: options.binary ? null : "utf8",
      windowsHide: true,
      timeout: options.timeoutMs || 25000,
      maxBuffer: 64 * 1024 * 1024,
    });
  };
  let res = execOnce();
  const stderrText = Buffer.isBuffer(res.stderr) ? res.stderr.toString("utf8") : String(res.stderr || "");
  const timedOut = Boolean(res.error && res.error.code === "ETIMEDOUT");
  if (res.error && !timedOut) throw res.error;
  if (
    serial &&
    /^\d+\.\d+\.\d+\.\d+:\d+$/u.test(serial) &&
    (timedOut || (res.status !== 0 && /not found|device offline|closed|daemon not running/iu.test(stderrText)))
  ) {
    childProcess.spawnSync(adbPath, ["connect", serial], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    });
    sleepMs(400);
    res = execOnce();
    if (res.error) throw res.error;
  } else if (timedOut) {
    throw res.error;
  }
  return res;
}

function ensureEmulatorConnected(adbPath, options = {}) {
  const allowOffline = Boolean(options.allowOffline);
  const preferredSerial = (process.env.GODOTTSX_ANDROID_ADB_SERIAL || "127.0.0.1:16384").trim();
  const candidateSerials = Array.from(new Set([preferredSerial, "127.0.0.1:16384", "127.0.0.1:7555"]));
  const connectTimeoutMs = allowOffline ? 2500 : 8000;
  for (const tcpSerial of candidateSerials) {
    if (/^\d+\.\d+\.\d+\.\d+:\d+$/u.test(tcpSerial)) {
      childProcess.spawnSync(adbPath, ["connect", tcpSerial], {
        encoding: "utf8",
        windowsHide: true,
        timeout: connectTimeoutMs,
      });
    }
  }
  const devicesOut = String(runAdb(adbPath, null, ["devices"], { timeoutMs: allowOffline ? 5000 : 25000 }).stdout || "");
  const online = devicesOut
    .split(/\r?\n/u)
    .slice(1)
    .map(line => line.trim())
    .filter(line => /\s+device$/u.test(line))
    .map(line => line.split(/\s+/u)[0]);

  if (online.length === 0) {
    if (allowOffline) return null;
    assert.fail(`未检测到在线 Android 设备或模拟器（尝试连接 ${preferredSerial} 后仍为空）。`);
  }
  const serial = online.includes(preferredSerial) ? preferredSerial : online[0];

  const getProp = key => {
    try {
      return String(runAdb(adbPath, serial, ["shell", "getprop", key], { timeoutMs: allowOffline ? 4000 : 25000 }).stdout || "").trim();
    } catch (err) {
      if (allowOffline) return "";
      throw err;
    }
  };
  const bootCompleted = getProp("sys.boot_completed");
  if (bootCompleted !== "1" && allowOffline) {
    if (/^\d+\.\d+\.\d+\.\d+:\d+$/u.test(serial)) {
      childProcess.spawnSync(adbPath, ["disconnect", serial], { encoding: "utf8", windowsHide: true, timeout: 3000 });
    }
    return null;
  }
  assert.equal(bootCompleted, "1", `Android 模拟器尚未完成启动：sys.boot_completed=${bootCompleted}`);
  const pageSizeRaw = String(runAdb(adbPath, serial, ["shell", "getconf", "PAGESIZE"]).stdout || "").trim();

  return {
    serial,
    primaryAbi: getProp("ro.product.cpu.abi"),
    abiList: getProp("ro.product.cpu.abilist").split(",").map(s => s.trim()).filter(Boolean),
    androidRelease: getProp("ro.build.version.release"),
    sdkInt: Number(getProp("ro.build.version.sdk") || 0),
    brand: getProp("ro.product.brand"),
    model: getProp("ro.product.model"),
    pageSizeBytes: Number(pageSizeRaw || 4096),
  };
}

function writeIsolatedEditorSettings({ appDataRoot, keystore, javaHome, androidSdk }) {
  const godotUserDir = path.join(appDataRoot, "Godot");
  fs.mkdirSync(godotUserDir, { recursive: true });
  const srcTemplates = path.join(process.env.APPDATA || "", "Godot", "export_templates");
  assert.equal(fs.existsSync(path.join(srcTemplates, "4.6.2.stable", "android_release.apk")), true);
  fs.symlinkSync(srcTemplates, path.join(godotUserDir, "export_templates"), "junction");

  const esc = s => JSON.stringify(path.resolve(s));
  fs.writeFileSync(
    path.join(godotUserDir, "editor_settings-4.6.tres"),
    [
      '[gd_resource type="EditorSettings" format=3]',
      "",
      "[resource]",
      `export/android/debug_keystore = ${esc(keystore)}`,
      'export/android/debug_keystore_pass = "android"',
      `export/android/java_sdk_path = ${esc(javaHome)}`,
      `export/android/android_sdk_path = ${esc(androidSdk)}`,
      `_export_template_download_directory = ${esc(godotUserDir)}`,
      "",
    ].join("\n"),
    "utf8",
  );
}

function stageGdExtensionBinaries(projDir, arm64Artifact, x64Artifact) {
  const winSrc = path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
  const winDst = path.join(projDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  const arm64Dst = path.join(projDir, "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so");
  const x64Dst = path.join(projDir, "addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so");
  fs.mkdirSync(path.dirname(winDst), { recursive: true });
  fs.mkdirSync(path.dirname(arm64Dst), { recursive: true });
  fs.mkdirSync(path.dirname(x64Dst), { recursive: true });
  fs.copyFileSync(winSrc, winDst);
  fs.copyFileSync(arm64Artifact.artifactPath, arm64Dst);
  fs.copyFileSync(x64Artifact.artifactPath, x64Dst);

  fs.writeFileSync(
    path.join(projDir, "addons/godottsx_runtime/godottsx_runtime.gdextension"),
    [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.6"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'android.release.arm64 = "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"',
      'android.release.x86_64 = "res://addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so"',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(projDir, "addons/godottsx_runtime/native-runtime-selection.json"),
    `${JSON.stringify({
      engine: "v8",
      platform: "android",
      typedHostMode: "public-gdextension",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    }, null, 2)}\n`,
    "utf8",
  );

  fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, ".godot/extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
}

function writeUniversalAndroidExportPreset(projDir, keystore, packageName, appName) {
  const esc = s => JSON.stringify(path.resolve(s));
  fs.writeFileSync(
    path.join(projDir, "export_presets.cfg"),
    [
      "[preset.0]",
      'name="Android V8 Universal"',
      'platform="Android"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter="*.js, *.json, *.mjs, *.ts, *.gd"',
      'exclude_filter="addons/godottsx_runtime/bin/**"',
      'export_path="out.apk"',
      'encryption_include_filters=""',
      'encryption_exclude_filters=""',
      "encrypt_pck=false",
      "encrypt_directory=false",
      "",
      "[preset.0.options]",
      'custom_template/debug=""',
      'custom_template/release=""',
      "gradle_build/use_gradle_build=false",
      "gradle_build/export_format=0",
      "architectures/armeabi-v7a=false",
      "architectures/arm64-v8a=true",
      "architectures/x86=false",
      "architectures/x86_64=true",
      `keystore/debug=${esc(keystore)}`,
      'keystore/debug_user="androiddebugkey"',
      'keystore/debug_password="android"',
      `keystore/release=${esc(keystore)}`,
      'keystore/release_user="androiddebugkey"',
      'keystore/release_password="android"',
      "version/code=1",
      'version/name="1.0.0"',
      `package/unique_name=${JSON.stringify(packageName)}`,
      `package/name=${JSON.stringify(appName)}`,
      "package/signed=true",
      "package/show_in_app_library=true",
      "",
    ].join("\n"),
    "utf8",
  );
}

function exportAndroidApk({ godotBin, projDir, appDataRoot, javaHome, androidSdk, keystore, apkPath, logPath }) {
  const exportRes = childProcess.spawnSync(
    godotBin,
    ["--headless", "--path", projDir, "--export-release", "Android V8 Universal", apkPath],
    {
      cwd: projDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 240000,
      env: {
        ...process.env,
        APPDATA: appDataRoot,
        JAVA_HOME: javaHome,
        ANDROID_HOME: androidSdk,
        ANDROID_SDK_ROOT: androidSdk,
        GODOT_ANDROID_KEYSTORE_RELEASE_PATH: keystore,
        GODOT_ANDROID_KEYSTORE_RELEASE_USER: "androiddebugkey",
        GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: "android",
      },
    },
  );
  const exportLog = `${exportRes.stdout || ""}\n${exportRes.stderr || ""}`;
  fs.writeFileSync(logPath, exportLog, "utf8");
  assert.ifError(exportRes.error);
  assert.equal(exportRes.status, 0, `Android APK 导出失败:\n${exportLog.slice(-3000)}`);
  assert.equal(fs.existsSync(apkPath), true);
}

function buildMulticlassBehavioursJs() {
  return `"use strict";
const { GodotBehaviour } = require("godottsx/godot");

function makeBucket() {
  return { constructed: 0, awake: 0, start: 0, update: 0, exitTree: 0, destroy: 0, nodeRefValid: 0 };
}

const stats = {
  classes: {
    SyncUpdaterA: makeBucket(),
    SyncUpdaterB: makeBucket(),
    AsyncUpdaterC: makeBucket(),
    ProcessNodeD: makeBucket(),
    HooklessNodeE: makeBucket(),
    HooklessNodeF: makeBucket(),
  },
  gdexportProbe: {
    readyFired: false,
    customSpeed: -1,
    customTag: "",
  },
};

class SyncUpdaterA extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.SyncUpdaterA.constructed += 1;
  }
  _ready() {
    stats.classes.SyncUpdaterA.start += 1;
    if (this.node && typeof this.node === "object") {
      stats.classes.SyncUpdaterA.nodeRefValid += 1;
    }
  }
  _process(_delta) {
    stats.classes.SyncUpdaterA.update += 1;
  }
  _exit_tree() {
    stats.classes.SyncUpdaterA.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.SyncUpdaterA.destroy += 1;
  }
}

class SyncUpdaterB extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.SyncUpdaterB.constructed += 1;
  }
  _ready() {
    stats.classes.SyncUpdaterB.awake += 1;
    stats.classes.SyncUpdaterB.start += 1;
  }
  _process(_delta) {
    stats.classes.SyncUpdaterB.update += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.SyncUpdaterB.destroy += 1;
  }
}

class AsyncUpdaterC extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.AsyncUpdaterC.constructed += 1;
  }
  async _ready() {
    await Promise.resolve();
    stats.classes.AsyncUpdaterC.start += 1;
  }
  _process(_delta) {
    stats.classes.AsyncUpdaterC.update += 1;
  }
  _exit_tree() {
    stats.classes.AsyncUpdaterC.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.AsyncUpdaterC.destroy += 1;
  }
}

class ProcessNodeD extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.ProcessNodeD.constructed += 1;
  }
  _ready() {
    stats.classes.ProcessNodeD.start += 1;
  }
  _process(_delta) {
    stats.classes.ProcessNodeD.update += 1;
  }
  _exit_tree() {
    stats.classes.ProcessNodeD.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.ProcessNodeD.destroy += 1;
  }
}

class HooklessNodeE extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.HooklessNodeE.constructed += 1;
  }
}

class HooklessNodeF extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.HooklessNodeF.constructed += 1;
  }
}

class DumpReporter extends GodotBehaviour {
  _ready() {
    console.log("mc_dump:" + JSON.stringify(stats));
  }
}

class ExportProbeNode extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    this.customSpeed = 10;
    this.customTag = "default";
  }
  _ready() {
    stats.gdexportProbe.readyFired = true;
    stats.gdexportProbe.customSpeed = Number(this.customSpeed);
    stats.gdexportProbe.customTag = String(this.customTag);
  }
}

module.exports = {
  SyncUpdaterA,
  SyncUpdaterB,
  AsyncUpdaterC,
  ProcessNodeD,
  HooklessNodeE,
  HooklessNodeF,
  DumpReporter,
  ExportProbeNode,
};
`;
}

function buildMulticlassEntryJs() {
  return `"use strict";
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const b = require("./behaviours");

const registry = new GodotBehaviourRegistry()
  .register("SyncUpdaterA", b.SyncUpdaterA)
  .register("SyncUpdaterB", b.SyncUpdaterB)
  .register("AsyncUpdaterC", b.AsyncUpdaterC)
  .register("ProcessNodeD", b.ProcessNodeD)
  .register("HooklessNodeE", b.HooklessNodeE)
  .register("HooklessNodeF", b.HooklessNodeF)
  .register("DumpReporter", b.DumpReporter)
  .register("ExportProbeNode", b.ExportProbeNode);

const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  SyncUpdaterA: factories.SyncUpdaterA,
  SyncUpdaterB: factories.SyncUpdaterB,
  AsyncUpdaterC: factories.AsyncUpdaterC,
  ProcessNodeD: factories.ProcessNodeD,
  HooklessNodeE: factories.HooklessNodeE,
  HooklessNodeF: factories.HooklessNodeF,
  DumpReporter: factories.DumpReporter,
  ExportProbeNode: factories.ExportProbeNode,
};
`;
}

function buildMulticlassDriverGd(bindingProfile) {
  return `extends Node

const CLASS_NAMES := [
	"SyncUpdaterA",
	"SyncUpdaterB",
	"AsyncUpdaterC",
	"ProcessNodeD",
	"HooklessNodeE",
	"HooklessNodeF",
]

var scripts_by_name: Dictionary = {}
var dump_script: Script = null

func _ready() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for _i in range(count):
		await get_tree().process_frame

func _emit_chunked_report(report: Dictionary) -> void:
	var raw := JSON.stringify(report)
	var chunk_len := 480
	var total := int(ceil(float(raw.length()) / float(chunk_len)))
	if total <= 0:
		total = 1
	for idx in range(total):
		var part := raw.substr(idx * chunk_len, chunk_len)
		print("JSB_ANDROID_CHUNK:%d/%d:%s" % [idx, total, part])
	print("JSB_ANDROID_DONE")

func _capture_js_stats(host_parent: Node, runtime: Node) -> Dictionary:
	var probe := Node.new()
	probe.name = "DumpProbe"
	probe.set_script(dump_script)
	host_parent.add_child(probe)
	host_parent.remove_child(probe)
	probe.free()
	var entries: Array = runtime.call("get_recent_console_entries")
	for idx in range(entries.size() - 1, -1, -1):
		var item = entries[idx]
		if typeof(item) == TYPE_DICTIONARY:
			var msg := String(item.get("message", ""))
			if msg.begins_with("mc_dump:"):
				return JSON.parse_string(msg.substr("mc_dump:".length()))
	return {}

func _spawn_batch(host_parent: Node, per_class: int, prefix: String) -> Array[Node]:
	var created: Array[Node] = []
	for i in range(per_class):
		for cls_name in CLASS_NAMES:
			var n := Node3D.new()
			n.name = "%s_%s_%d" % [prefix, cls_name, i]
			n.set_script(scripts_by_name[cls_name])
			host_parent.add_child(n)
			created.append(n)
	return created

func _run() -> void:
	var stage_root := Node.new()
	stage_root.name = "StageRoot"
	add_child(stage_root)

	var runtime: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime.name = "GodotTSXRuntime"
	stage_root.add_child(runtime)
	await _frames(2)

	for cls_name in CLASS_NAMES:
		var s: Script = ResourceLoader.load("res://scripts/ts/%s.ts" % cls_name)
		if s == null:
			print("JSB_ANDROID_FATAL:missing_script:" + cls_name)
			get_tree().quit(1)
			return
		scripts_by_name[cls_name] = s
	dump_script = ResourceLoader.load("res://scripts/ts/DumpReporter.ts")
	if dump_script == null:
		print("JSB_ANDROID_FATAL:missing_dump_script")
		get_tree().quit(1)
		return

	var export_scene: PackedScene = ResourceLoader.load("res://export_probe.tscn")
	if export_scene == null:
		print("JSB_ANDROID_FATAL:missing_export_probe_scene")
		get_tree().quit(1)
		return
	var export_node: Node = export_scene.instantiate()
	stage_root.add_child(export_node)
	await _frames(2)
	var health_after_export: Dictionary = runtime.call("get_runtime_health")
	if not bool(health_after_export.get("initialized", false)):
		print("JSB_ANDROID_FATAL:bundle_init_failed:" + JSON.stringify(runtime.call("get_recent_diagnostics")))
		get_tree().quit(1)
		return
	var gd_read_speed := int(export_node.get("customSpeed"))
	var gd_read_tag := String(export_node.get("customTag"))
	stage_root.remove_child(export_node)
	export_node.free()
	await _frames(1)

	# Wave 1: 6 classes * 70 = 420 live instances (triggers 256 -> 1024 dynamic hot-slot growth)
	var wave1_nodes := _spawn_batch(stage_root, 70, "W1")
	await _frames(6)
	var health_live: Dictionary = runtime.call("get_runtime_health")
	var self_test: Dictionary = runtime.call("run_native_binding_self_test")
	var snap1: Dictionary = runtime.call("get_runtime_snapshot")
	var js1 := _capture_js_stats(stage_root, runtime)
	await _frames(1)

	# Wave 2: Destroy 210 instances (including hookless E/F), then spawn 240 -> 450 live instances
	var surviving_nodes: Array[Node] = []
	for idx in range(wave1_nodes.size()):
		var n := wave1_nodes[idx]
		var batch_idx := int(idx / 6)
		if batch_idx < 35:
			stage_root.remove_child(n)
			n.free()
		else:
			surviving_nodes.append(n)
	await _frames(3)

	var wave2_nodes := _spawn_batch(stage_root, 40, "W2")
	for n in wave2_nodes:
		surviving_nodes.append(n)
	await _frames(6)
	var snap2: Dictionary = runtime.call("get_runtime_snapshot")
	var js2 := _capture_js_stats(stage_root, runtime)
	await _frames(1)

	# Wave 3: Hot reload_bundle across all 450 live multi-class instances
	var reload_res: Dictionary = runtime.call("reload_bundle")
	await _frames(6)
	var snap_reload: Dictionary = runtime.call("get_runtime_snapshot")
	var js_reload := _capture_js_stats(stage_root, runtime)
	await _frames(1)

	# Wave 4: Destroy all 450 instances and verify zero leaks
	for n in surviving_nodes:
		stage_root.remove_child(n)
		n.free()
	surviving_nodes.clear()
	await _frames(4)
	var snap_after_free: Dictionary = runtime.call("get_runtime_snapshot")
	var diags: Array = runtime.call("get_recent_diagnostics")
	var js_final := _capture_js_stats(stage_root, runtime)
	await _frames(2)

	runtime.call("dispose_runtime")
	var health_after: Dictionary = runtime.call("get_runtime_health")
	var teardown_info: Dictionary = health_after.get("lastBackendSessionTeardown", {})
	var backend_live: Dictionary = snap1.get("backend", {})
	var typed_host_live: Dictionary = health_live.get("engineTypedHost", {})
	var report := {
		"ok": true,
		"bindingProfile": ${JSON.stringify(bindingProfile)},
		"osName": OS.get_name(),
		"processorName": OS.get_processor_name(),
		"runtimeHealth": {
			"initialized": bool(health_live.get("initialized", false)),
			"engine": String(backend_live.get("engine", "")),
			"runtimePlatform": String(backend_live.get("runtimePlatform", "")),
			"typedHostMode": String(typed_host_live.get("mode", "")),
		},
		"selfTestOk": bool(self_test.get("ok", false)),
		"gdexportProbe": {
			"gdReadSpeed": gd_read_speed,
			"gdReadTag": gd_read_tag,
		},
		"wave1": {
			"instanceCount": int(snap1.get("instanceCount", -1)),
			"recordCount": (snap1.get("scriptRecords", {}) as Dictionary).size(),
			"js": js1,
		},
		"wave2": {
			"instanceCount": int(snap2.get("instanceCount", -1)),
			"recordCount": (snap2.get("scriptRecords", {}) as Dictionary).size(),
			"js": js2,
		},
		"reload": {
			"ok": bool(reload_res.get("ok", false)),
			"restoredInstanceCount": int(reload_res.get("restoredInstanceCount", -1)),
		},
		"postReload": {
			"instanceCount": int(snap_reload.get("instanceCount", -1)),
			"recordCount": (snap_reload.get("scriptRecords", {}) as Dictionary).size(),
			"js": js_reload,
		},
		"final": {
			"instanceCount": int(snap_after_free.get("instanceCount", -1)),
			"recordCount": (snap_after_free.get("scriptRecords", {}) as Dictionary).size(),
			"diagnosticCount": diags.size(),
			"js": js_final,
			"teardownOk": bool(teardown_info.get("ok", false)),
		},
	}
	_emit_chunked_report(report)
	stage_root.free()
	await _frames(2)
	get_tree().quit(0)
`;
}

function createMulticlassSmokeProject({
  bindingProfile,
  arm64Artifact,
  x64Artifact,
  keystore,
  packageName,
  projDir,
}) {
  fs.mkdirSync(projDir, { recursive: true });
  stageGdExtensionBinaries(projDir, arm64Artifact, x64Artifact);

  const bundleDir = path.join(projDir, "bundle");
  writeCurrentV8Sdk(root, bundleDir, SDK_MODULES, bindingProfile);
  fs.writeFileSync(path.join(bundleDir, "godottsx/godot.js"), '"use strict";\nmodule.exports = require("./index.js");\n', "utf8");
  fs.mkdirSync(path.join(bundleDir, "node_modules/godottsx"), { recursive: true });
  fs.writeFileSync(
    path.join(bundleDir, "node_modules/godottsx/godot.js"),
    '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n',
    "utf8",
  );
  fs.writeFileSync(path.join(bundleDir, "behaviours.js"), buildMulticlassBehavioursJs(), "utf8");
  fs.writeFileSync(path.join(bundleDir, "entry.js"), buildMulticlassEntryJs(), "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "godottsx.bundle.json"),
    `${JSON.stringify({
      name: `android-multiclass-${bindingProfile}`,
      entry: "entry.js",
      modules: [
        "behaviours.js",
        "entry.js",
        ...SDK_MODULES,
        "godottsx/godot.js",
        "node_modules/godottsx/godot.js",
      ],
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
      businessLogicOwner: "typescript",
      moduleFormat: "commonjs",
      platforms: ["android", "windows"],
    }, null, 2)}\n`,
    "utf8",
  );

  const classes = [
    { name: "SyncUpdaterA", lifecycle: "start,update,dispose", autoProcess: true },
    { name: "SyncUpdaterB", lifecycle: "start,update,dispose", autoProcess: true },
    { name: "AsyncUpdaterC", lifecycle: "start,update,dispose", autoProcess: true },
    { name: "ProcessNodeD", lifecycle: "start,update,dispose", autoProcess: true },
    { name: "HooklessNodeE", lifecycle: "start,dispose", autoProcess: false },
    { name: "HooklessNodeF", lifecycle: "start,dispose", autoProcess: false },
    { name: "DumpReporter", lifecycle: "start,dispose", autoProcess: false },
  ];
  fs.mkdirSync(path.join(projDir, "scripts/ts"), { recursive: true });
  for (const cls of classes) {
    fs.writeFileSync(
      path.join(projDir, `scripts/ts/${cls.name}.ts`),
      [
        `import { gdclass } from "godottsx/godot";`,
        `import { ${cls.name} as Base } from "../../bundle/behaviours";`,
        "",
        `@gdclass({ name: "${cls.name}", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: ${cls.autoProcess ? "true" : "false"}, lifecycle: ${JSON.stringify(cls.lifecycle.split(","))} })`,
        `export class ${cls.name} extends Base {`,
        ...(cls.autoProcess ? ["  _notification(what: number) { super._notification(what); }"] : []),
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
  }

  fs.writeFileSync(
    path.join(projDir, "scripts/ts/ExportProbeNode.ts"),
    [
      'import { gdclass, gdexport } from "godottsx/godot";',
      'import { ExportProbeNode as Base } from "../../bundle/behaviours";',
      "",
      '@gdclass({ name: "ExportProbeNode", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
      "export class ExportProbeNode extends Base {",
      '  @gdexport("int")',
      "  customSpeed = 10;",
      "",
      '  @gdexport("string")',
      '  customTag = "default";',
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projDir, "export_probe.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      "",
      '[ext_resource type="Script" path="res://scripts/ts/ExportProbeNode.ts" id="1_exp"]',
      "",
      '[node name="ExportProbeNode" type="Node3D"]',
      'script = ExtResource("1_exp")',
      "customSpeed = 77",
      'customTag = "android-gdexport-ok"',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(path.join(projDir, "driver.gd"), buildMulticlassDriverGd(bindingProfile), "utf8");
  fs.writeFileSync(
    path.join(projDir, "main.tscn"),
    [
      '[gd_scene load_steps=2 format=3]',
      "",
      '[ext_resource type="Script" path="res://driver.gd" id="1_driver"]',
      "",
      '[node name="Main" type="Node"]',
      'script = ExtResource("1_driver")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="GodotTSXAndroidSmoke_${bindingProfile}"`,
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[editor]",
      "export/convert_text_resources_to_binary=false",
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      'renderer/rendering_method.mobile="gl_compatibility"',
      "textures/vram_compression/import_etc2_astc=true",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(projDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  writeUniversalAndroidExportPreset(projDir, keystore, packageName, `GodotTSX_${bindingProfile}`);
}

function installLaunchAndCollectReport({
  adbPath,
  serial,
  apkPath,
  packageName,
  installExtraArgs = [],
  logcatSavePath,
  timeoutMs = 90000,
}) {
  // Always ensure clean prior state
  runAdb(adbPath, serial, ["uninstall", packageName], { timeoutMs: 20000 });

  const installRes = runAdb(adbPath, serial, ["install", "-r", ...installExtraArgs, apkPath], { timeoutMs: 120000 });
  const installOutput = `${installRes.stdout || ""}\n${installRes.stderr || ""}`.trim();
  if (installRes.status !== 0 || !/Success/i.test(installOutput)) {
    return {
      installed: false,
      installOutput,
      report: null,
    };
  }

  try {
    const resolveRes = runAdb(adbPath, serial, [
      "shell",
      "cmd",
      "package",
      "resolve-activity",
      "--brief",
      packageName,
    ]);
    const component = String(resolveRes.stdout || "")
      .split(/\r?\n/u)
      .map(s => s.trim())
      .filter(s => s.includes("/"))
      .pop();
    assert.ok(component, `无法解析 APK 启动 Activity (${packageName}): ${resolveRes.stdout}`);

    const pkgDump = String(runAdb(adbPath, serial, ["shell", "dumpsys", "package", packageName]).stdout || "");
    const abiMatch = pkgDump.match(/primaryCpuAbi=([A-Za-z0-9_-]+)/u);
    const activeCpuAbi = abiMatch ? abiMatch[1] : "unknown";

    runAdb(adbPath, serial, ["logcat", "-G", "4M"], { timeoutMs: 8000 });
    runAdb(adbPath, serial, ["logcat", "-c"]);
    const startRes = runAdb(adbPath, serial, ["shell", "am", "start", "-n", component], { timeoutMs: 30000 });
    assert.equal(startRes.status, 0, `am start 失败: ${startRes.stderr || startRes.stdout}`);

    const deadline = Date.now() + timeoutMs;
    let done = false;
    let lastLog = "";

    while (Date.now() < deadline) {
      sleepMs(400);
      lastLog = String(runAdb(adbPath, serial, ["logcat", "-d", "-v", "brief"], { timeoutMs: 12000 }).stdout || "");

      if (lastLog.includes("JSB_ANDROID_FATAL:")) {
        break;
      }
      if (lastLog.includes("JSB_ANDROID_DONE")) {
        done = true;
        break;
      }
      if (/Fatal signal \d+|FATAL EXCEPTION/u.test(lastLog)) {
        break;
      }
    }

    // Wait up to 5s for process exit so Godot C++ ObjectDB shutdown leak checks flush to logcat
    const exitDeadline = Date.now() + 5000;
    while (Date.now() < exitDeadline) {
      const pidOut = String(runAdb(adbPath, serial, ["shell", "pidof", packageName], { timeoutMs: 10000 }).stdout || "").trim();
      if (!pidOut) break;
      sleepMs(250);
    }

    const finalLog = String(runAdb(adbPath, serial, ["logcat", "-d", "-v", "brief"], { timeoutMs: 12000 }).stdout || "");
    fs.writeFileSync(logcatSavePath, finalLog, "utf8");

    assert.equal(done, true, `Android 实机运行未在超时前完成 (${packageName}):\n${finalLog.slice(-4000)}`);
    assert.doesNotMatch(
      finalLog,
      /Fatal signal \d+|FATAL EXCEPTION|JSB_PUBLIC_BINDINGS_NOT_CLOSED|ObjectDB instances leaked|Leaked instance:|Resources still in use|Check failed:|SCRIPT ERROR:/u,
      `Android 实机运行日志包含崩溃、脚本错误或泄漏告警 (${packageName}):\n${finalLog.slice(-4000)}`,
    );

    const chunks = new Map();
    let expectedTotal = 0;
    for (const line of finalLog.split(/\r?\n/u)) {
      const m = line.match(/JSB_ANDROID_CHUNK:(\d+)\/(\d+):(.*)$/u);
      if (m) {
        const idx = Number(m[1]);
        expectedTotal = Number(m[2]);
        chunks.set(idx, m[3]);
      }
    }
    assert.ok(expectedTotal > 0 && chunks.size === expectedTotal, `报告分片不完整: ${chunks.size}/${expectedTotal}`);
    let jsonStr = "";
    for (let i = 0; i < expectedTotal; i += 1) {
      assert.equal(chunks.has(i), true, `缺少报告分片 #${i}`);
      jsonStr += chunks.get(i);
    }
    const report = JSON.parse(jsonStr);
    return {
      installed: true,
      activeCpuAbi,
      report,
    };
  } finally {
    runAdb(adbPath, serial, ["uninstall", packageName], { timeoutMs: 20000 });
  }
}

function assertMulticlassReport(report, expectedProfile) {
  assert.ok(report && report.ok === true);
  assert.equal(report.bindingProfile, expectedProfile);
  assert.equal(report.osName, "Android");
  assert.equal(report.runtimeHealth.initialized, true);
  assert.equal(report.runtimeHealth.engine, "v8");
  assert.equal(report.runtimeHealth.runtimePlatform, "android");
  assert.equal(report.runtimeHealth.typedHostMode, "public-gdextension");
  assert.equal(report.selfTestOk, true);
  assert.equal(report.gdexportProbe?.gdReadSpeed, 77, "@gdexport int property override must take effect on Android");
  assert.equal(report.gdexportProbe?.gdReadTag, "android-gdexport-ok", "@gdexport string property override must take effect on Android");
  assert.equal(report.wave1.js.gdexportProbe?.readyFired, true, "ExportProbeNode._ready must execute on Android");
  assert.equal(report.wave1.js.gdexportProbe?.customSpeed, 77, "TS _ready must observe @gdexport int scene override on Android");
  assert.equal(report.wave1.js.gdexportProbe?.customTag, "android-gdexport-ok", "TS _ready must observe @gdexport string scene override on Android");

  assert.equal(report.wave1.instanceCount, 420);
  assert.equal(report.wave1.recordCount, 420);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.wave1.js.classes[name].constructed, 70);
    assert.equal(report.wave1.js.classes[name].start, 70);
    assert.ok(report.wave1.js.classes[name].update >= 210);
    assert.equal(report.wave1.js.classes[name].destroy, 0);
  }
  assert.equal(report.wave1.js.classes.SyncUpdaterA.nodeRefValid, 70);
  assert.equal(report.wave1.js.classes.SyncUpdaterB.awake, 70);
  assert.equal(report.wave1.js.classes.HooklessNodeE.constructed, 70);
  assert.equal(report.wave1.js.classes.HooklessNodeF.constructed, 70);

  assert.equal(report.wave2.instanceCount, 450);
  assert.equal(report.wave2.recordCount, 450);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.wave2.js.classes[name].constructed, 110);
    assert.equal(report.wave2.js.classes[name].start, 110);
    assert.equal(report.wave2.js.classes[name].destroy, 35);
  }

  assert.equal(report.reload.ok, true);
  assert.equal(report.reload.restoredInstanceCount, 450);
  assert.equal(report.postReload.instanceCount, 450);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.postReload.js.classes[name].constructed, 75);
    assert.equal(report.postReload.js.classes[name].start, 0);
    assert.ok(report.postReload.js.classes[name].update >= 225);
  }

  assert.equal(report.final.instanceCount, 0);
  assert.equal(report.final.recordCount, 0);
  assert.equal(report.final.diagnosticCount, 0);
  assert.equal(report.final.teardownOk, true);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.final.js.classes[name].destroy, 75);
  }
}

function main() {
  const cliArgs = process.argv.slice(2);
  const ifOnline = cliArgs.includes("--if-online");
  const profileArg = cliArgs.find(arg => arg.startsWith("--profile="));
  const selectedProfiles = profileArg
    ? [profileArg.slice("--profile=".length)]
    : ["compact", "speed"];
  for (const p of selectedProfiles) {
    assert.ok(p === "compact" || p === "speed", `Unsupported --profile=${p}`);
  }

  let androidSdk;
  let adbPath;
  let javaHome;
  let godotBin;
  let keystore;
  try {
    androidSdk = resolveAndroidSdkRoot();
    adbPath = path.join(androidSdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
    javaHome = resolveJavaHome();
    godotBin = resolveStandardGodot();
    keystore = resolveDebugKeystore();
  } catch (err) {
    if (ifOnline) {
      console.log(`android_emulator_load_gate:skipped (${err && err.message ? err.message : String(err)})`);
      return;
    }
    throw err;
  }

  const emulator = ensureEmulatorConnected(adbPath, { allowOffline: ifOnline });
  if (!emulator) {
    console.log("android_emulator_load_gate:skipped (no online adb device/emulator)");
    return;
  }

  const artifacts = {};
  for (const bindingProfile of selectedProfiles) {
    artifacts[bindingProfile] = {};
    for (const arch of ["arm64", "x86_64"]) {
      const def = androidV8RuntimeArtifactDefinition(root, { arch, bindingProfile });
      const freshness = assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: def.artifactPath,
        artifactLabel: def.artifactLabel,
        requireProvenance: true,
        expectedBuild: def.build,
        buildInputPaths: androidV8RuntimeBuildInputPaths(root, { arch, target: "template_release" }),
      });
      artifacts[bindingProfile][arch] = {
        ...def,
        provenance: freshness.provenance,
      };
    }
  }

  const runRoot = path.join(
    root,
    ".generated-checks",
    "android-v8-emulator-validation",
    `${Date.now()}-${process.pid}`,
  );
  fs.mkdirSync(runRoot, { recursive: true });

  const appDataRoot = path.join(runRoot, "appdata");
  writeIsolatedEditorSettings({ appDataRoot, keystore, javaHome, androidSdk });

  const smokeResults = {};
  let arm64TranslationProbe = null;

  try {
    for (const bindingProfile of selectedProfiles) {
      const packageName = `org.godotengine.godottsx.v8${bindingProfile}`;
      const projDir = path.join(runRoot, `proj-${bindingProfile}`);
      const apkPath = path.join(runRoot, `GodotTSX-${bindingProfile}.apk`);
      try {
        createMulticlassSmokeProject({
          bindingProfile,
          arm64Artifact: artifacts[bindingProfile].arm64,
          x64Artifact: artifacts[bindingProfile].x86_64,
          keystore,
          packageName,
          projDir,
        });
        exportAndroidApk({
          godotBin,
          projDir,
          appDataRoot,
          javaHome,
          androidSdk,
          keystore,
          apkPath,
          logPath: path.join(runRoot, `export-${bindingProfile}.log`),
        });

        const apkSha256 = sha256Buffer(fs.readFileSync(apkPath));
        const apkBytes = fs.statSync(apkPath).size;

        const runOutcome = installLaunchAndCollectReport({
          adbPath,
          serial: emulator.serial,
          apkPath,
          packageName,
          logcatSavePath: path.join(runRoot, `logcat-${bindingProfile}-${emulator.primaryAbi}.log`),
        });
        assert.equal(runOutcome.installed, true, `APK 安装失败: ${runOutcome.installOutput}`);
        assertMulticlassReport(runOutcome.report, bindingProfile);

        smokeResults[bindingProfile] = {
          packageName,
          apkBytes,
          apkSha256,
          activeCpuAbi: runOutcome.activeCpuAbi,
          report: runOutcome.report,
        };

        // 若模拟器声明支持 arm64-v8a 转译且主 ABI 为 x86_64，则在 speed 包上额外探测 --abi arm64-v8a
        if (
          bindingProfile === "speed" &&
          emulator.primaryAbi === "x86_64" &&
          emulator.abiList.includes("arm64-v8a")
        ) {
          try {
            const arm64Outcome = installLaunchAndCollectReport({
              adbPath,
              serial: emulator.serial,
              apkPath,
              packageName,
              installExtraArgs: ["--abi", "arm64-v8a"],
              logcatSavePath: path.join(runRoot, "logcat-speed-arm64-translation.log"),
              timeoutMs: 90000,
            });
            if (arm64Outcome.installed && arm64Outcome.report) {
              assertMulticlassReport(arm64Outcome.report, "speed");
              arm64TranslationProbe = {
                attempted: true,
                installed: true,
                passed: true,
                activeCpuAbi: arm64Outcome.activeCpuAbi,
                wave1Instances: arm64Outcome.report.wave1.instanceCount,
                wave2Instances: arm64Outcome.report.wave2.instanceCount,
                restoredInstanceCount: arm64Outcome.report.reload.restoredInstanceCount,
                teardownOk: arm64Outcome.report.final.teardownOk,
              };
            } else {
              arm64TranslationProbe = {
                attempted: true,
                installed: false,
                passed: false,
                reason: arm64Outcome.installOutput,
              };
            }
          } catch (arm64Error) {
            arm64TranslationProbe = {
              attempted: true,
              installed: true,
              passed: false,
              translatorLimitation: String(arm64Error.message || arm64Error).slice(0, 600),
            };
          }
        }
      } finally {
        fs.rmSync(projDir, { recursive: true, force: true });
        fs.rmSync(apkPath, { force: true });
        fs.rmSync(`${apkPath}.idsig`, { force: true });
      }
    }
  } finally {
    fs.rmSync(appDataRoot, { recursive: true, force: true });
  }

  const summary = {
    schema: "godottsx-android-v8-emulator-validation-v1",
    generatedAt: new Date().toISOString(),
    passed: true,
    officialGodotEditor: path.relative(root, godotBin).replace(/\\/g, "/"),
    sourceFingerprint: artifacts[selectedProfiles[0]].x86_64.provenance.sourceFingerprint,
    emulator,
    multiclassDynamicSlots: smokeResults,
    arm64TranslationProbe,
  };
  const reportPath = path.join(runRoot, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    report: path.relative(root, reportPath).replace(/\\/g, "/"),
    ...summary,
  }, null, 2));
}

main();
