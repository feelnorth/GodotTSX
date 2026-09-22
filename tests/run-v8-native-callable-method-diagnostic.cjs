#!/usr/bin/env node
"use strict";

// Bounded, non-timing integration diagnostic for the native Callable wrapper
// method route.  It proves that Callable.create(Function) can enter the
// generated Object.connect signature; it intentionally collects no timings.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const typescript = require("typescript");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const bindingProfile = process.argv[2]?.slice("--binding-profile=".length) || "speed";
assert.ok(
  process.argv.length <= 3 && process.argv.slice(2).every(value =>
    /^--binding-profile=(?:compact|speed)$/u.test(value)),
  "Only --binding-profile=compact|speed is accepted.",
);
const artifact = windowsV8RuntimeArtifactDefinition(root, {
  bindingProfile,
  testProbes: true,
});
assert.ok(fs.existsSync(artifact.artifactPath), "Windows V8 test-probes DLL is missing.");
const freshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: artifact.artifactPath,
  artifactLabel: artifact.artifactLabel,
  requireProvenance: true,
  expectedBuild: artifact.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.equal(freshness.fresh, true);
assert.equal(freshness.provenanceValid, true);

const sdkRoot = path.join(root, "godot-js-bridge-demo", "native-js", "basketball");
const sdkModules = [
  "jsbradge/generated/godot.typed.generated.js",
  "jsbradge/generated/godot.typed.ids.js",
  "jsbradge/generated/godot.full.generated.js",
  "jsbradge/generated/godot.full.ids.js",
  "jsbradge/godot-typed-api.js",
  "jsbradge/godot-typed-internal.js",
  "jsbradge/godot-runtime-context.js",
  "jsbradge/godot-native-containers.js",
  "jsbradge/godot-variant-types.js",
];
for (const modulePath of sdkModules) {
  assert.ok(fs.existsSync(path.join(sdkRoot, modulePath)), `SDK module is missing: ${modulePath}`);
}

const runRoot = path.join(
  root,
  ".generated-checks",
  "v8-native-callable-method-diagnostic",
  `${process.pid}-${Date.now()}`,
);
const project = path.join(runRoot, "project");
const bundle = path.join(project, "bundle");
fs.mkdirSync(bundle, { recursive: true });
fs.writeFileSync(path.join(project, "project.godot"), [
  "config_version=5",
  "",
  "[application]",
  'config/name="V8 native Callable method diagnostic"',
  'config/features=PackedStringArray("4.6")',
  "",
].join("\n"));
fs.mkdirSync(path.join(project, "addons/jsbradge_runtime/bin/windows/release-v8"), { recursive: true });
fs.writeFileSync(path.join(project, "addons/jsbradge_runtime/jsbradge_runtime.gdextension"), [
  "[configuration]",
  'entry_symbol="jsbradge_runtime_library_init"',
  "compatibility_minimum = 4.4",
  "",
  "[libraries]",
  'windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"',
  'windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"',
  "",
].join("\n"));
fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
fs.writeFileSync(
  path.join(project, ".godot/extension_list.cfg"),
  "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n",
);
fs.copyFileSync(
  artifact.artifactPath,
  path.join(project, "addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"),
);

for (const modulePath of sdkModules) {
  const destination = path.join(bundle, modulePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (modulePath === "jsbradge/generated/godot.full.generated.js") {
    const sourcePath = path.join(root, "js-core", "generated", "godot.full.generated.ts");
    const sourceText = fs.readFileSync(sourcePath, "utf8");
    const output = typescript.transpileModule(sourceText, {
      compilerOptions: {
        target: typescript.ScriptTarget.ES2020,
        module: typescript.ModuleKind.CommonJS,
        sourceMap: false,
        inlineSourceMap: false,
        esModuleInterop: false,
      },
      fileName: sourcePath,
      reportDiagnostics: true,
    });
    const blockingDiagnostic = (output.diagnostics || []).find(
      diagnostic => diagnostic.category === typescript.DiagnosticCategory.Error,
    );
    if (blockingDiagnostic) {
      throw new Error(typescript.flattenDiagnosticMessageText(blockingDiagnostic.messageText, "\n"));
    }
    fs.writeFileSync(destination, output.outputText.replace(/\bObject\.defineProperty\(exports,/g, "globalThis.Object.defineProperty(exports,"));
  } else if (modulePath === "jsbradge/godot-typed-api.js") {
    const sourcePath = path.join(root, "js-core", "godot-typed-api.ts");
    const sourceText = fs.readFileSync(sourcePath, "utf8");
    const output = typescript.transpileModule(sourceText, {
      compilerOptions: {
        target: typescript.ScriptTarget.ES2020,
        module: typescript.ModuleKind.CommonJS,
        sourceMap: false,
        inlineSourceMap: false,
        esModuleInterop: false,
      },
      fileName: sourcePath,
      reportDiagnostics: true,
    });
    const blockingDiagnostic = (output.diagnostics || []).find(
      diagnostic => diagnostic.category === typescript.DiagnosticCategory.Error,
    );
    if (blockingDiagnostic) {
      throw new Error(typescript.flattenDiagnosticMessageText(blockingDiagnostic.messageText, "\n"));
    }
    fs.writeFileSync(destination, output.outputText.replace(/\bObject\.defineProperty\(exports,/g, "globalThis.Object.defineProperty(exports,"));
  } else {
    fs.copyFileSync(path.join(sdkRoot, modulePath), destination);
  }
}
fs.writeFileSync(path.join(bundle, "entry.js"), [
  '"use strict";',
  'const ctx = require("./jsbradge/godot-runtime-context.js");',
  'const api = require("./jsbradge/godot-typed-api.js");',
  'const sdk = require("./jsbradge/generated/godot.full.generated.js");',
  'const containers = require("./jsbradge/godot-native-containers.js");',
  'const { CallableVariant } = require("./jsbradge/godot-variant-types.js");',
  'ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());',
  'globalThis.__jsbradgeCallableMethodHealth = function() {',
  '  return { ok: typeof sdk.Node3D === "function" && typeof CallableVariant.create === "function" };',
  '};',
  'globalThis.__jsbradgeNativeDispatch = function(event) {',
  '  if (!event || event.type !== "jsbradge.nativeCallableMethodDiagnostic") {',
  '    return { ok: false, error: "unexpected_event" };',
  '  }',
  '  let parent = null;',
  '  let child = null;',
  '  let callable = null;',
  '  let calls = 0;',
  '  let genericConnectResult = null;',
  '  let genericConnected = null;',
  '  let genericCalls = 0;',
  '  let genericCallError = null;',
  '  let directConnectResult = null;',
  '  let directConnected = null;',
  '  let directCalls = 0;',
  '  let directCallError = null;',
  '  let preConnectResult = null;',
  '  let preConnected = null;',
  '  let preCalls = 0;',
  '  let preCallError = null;',
  '  let churnConnections = 0;',
  '  let churnError = null;',
  '  let containerRouteOk = false;',
  '  let containerRouteError = null;',
  '  try {',
  '    parent = new sdk.Node3D();',
  '    child = new sdk.Node3D();',
  '    parent.addChild(child);',
  '    const callback = () => { calls += 1; };',
  '    callable = CallableVariant.create(callback);',
    '    if (!callable || typeof callable.dispose !== "function") {',
    '      return { ok: false, error: "callable_factory_did_not_return_native_wrapper" };',
    '    }',
    '    const callableNull = null;',
    '    const callableValid = null;',
    '    try {',
    '      preConnectResult = parent.connect("tree_exited", callable, 0);',
    '      if (preConnectResult === 0) {',
    '        preConnected = parent.isConnected("tree_exited", callable);',
    '        parent.emitSignal("tree_exited");',
    '        preCalls = calls;',
    '        parent.disconnect("tree_exited", callable);',
    '      } else {',
    '        preConnected = false;',
    '      }',
    '    } catch (error) {',
    '      preCallError = String(error && error.stack ? error.stack : error);',
    '    }',
    '    calls = 0;',
    '    try {',
    '      directConnectResult = parent.connect("tree_exited", callback, 0);',
    '      if (directConnectResult === 0) {',
    '        directConnected = parent.isConnected("tree_exited", callback);',
    '        parent.emitSignal("tree_exited");',
    '        directCalls = calls;',
    '        parent.disconnect("tree_exited", callback);',
    '      } else {',
    '        directConnected = false;',
    '      }',
    '    } catch (error) {',
    '      directCallError = String(error && error.stack ? error.stack : error);',
    '    }',
    '    calls = 0;',
    '    const nativeParent = parent;',
    '    try {',
    '      genericConnectResult = nativeParent.call(215627, "tree_exited", callable, 0);',
    '      if (genericConnectResult === 0) {',
    '        genericConnected = nativeParent.call(215629, "tree_exited", callable);',
    '        parent.emitSignal("tree_exited");',
    '        genericCalls = calls;',
    '        nativeParent.call(215628, "tree_exited", callable);',
    '      } else {',
    '        genericConnected = false;',
    '      }',
    '    } catch (error) {',
    '      genericCallError = String(error && error.stack ? error.stack : error);',
    '    }',
    '    calls = 0;',
    '    const connectResult = parent.connect("tree_exited", callable, 0);',
  '    parent.emitSignal("tree_exited");',
  '    const connected = parent.isConnected("tree_exited", callable);',
  '    parent.disconnect("tree_exited", callable);',
  '    try {',
  '      for (let cycle = 0; cycle < 4; cycle += 1) {',
  '        for (let index = 0; index < 16; index += 1) {',
  '          const churnNode = new sdk.Node3D();',
  '          parent.addChild(churnNode);',
  '          if (churnNode.connect("tree_exited", callable, 0) !== 0) throw new Error("churn_connect_failed");',
  '          churnConnections += 1;',
  '          parent.removeChild(churnNode);',
  '          churnNode.free();',
  '        }',
  '      }',
  '    } catch (error) {',
  '      churnError = String(error && error.stack ? error.stack : error);',
  '    }',
  '    let graph = null;',
  '    let source = null;',
  '    let typed = null;',
  '    try {',
  '      const array = new containers.GodotArray();',
  '      array.push(1);',
  '      if (Number(array.get(0)) !== 1) throw new Error("array_round_trip_failed");',
  '      array.dispose();',
  '      const dictionary = new containers.GodotDictionary();',
  '      dictionary.set("value", 2);',
  '      if (Number(dictionary.get("value")) !== 2) throw new Error("dictionary_round_trip_failed");',
  '      dictionary.dispose();',
  '      const packed = new containers.PackedByteArray();',
  '      packed.push(3);',
  '      if (Number(packed.get(0)) !== 3) throw new Error("packed_round_trip_failed");',
  '      packed.dispose();',
  '      graph = new sdk.GraphEdit();',
  '      source = new containers.GodotArray();',
  '      graph.connections = source;',
  '      typed = graph.connections;',
  '      if (Number(typed.length) !== 0) throw new Error("typed_property_round_trip_failed");',
  '      typed.dispose();',
  '      typed = null;',
  '      source.dispose();',
  '      source = null;',
  '      graph.free();',
  '      graph = null;',
  '      containerRouteOk = true;',
  '    } catch (error) {',
  '      containerRouteError = String(error && error.stack ? error.stack : error);',
  '    } finally {',
  '      if (typed && typeof typed.dispose === "function") typed.dispose();',
  '      if (source && typeof source.dispose === "function") source.dispose();',
  '      if (graph) graph.free();',
  '    }',
  '    return { ok: connectResult === 0 && calls === 1 && connected === true && churnConnections === 64 && churnError === null && containerRouteOk === true,',
    '      callableNull, callableValid, preConnectResult, preConnected, preCalls,',
    '      preCallError, directConnectResult, directConnected, directCalls,',
    '      directCallError, genericConnectResult, genericConnected,',
    '      genericCalls, genericCallError, connectResult, calls, connected,',
    '      churnConnections, churnError, containerRouteOk, containerRouteError };',
  '  } catch (error) {',
  '    return { ok: false, error: String(error && error.stack ? error.stack : error) };',
  '  } finally {',
  '    if (callable && typeof callable.dispose === "function") callable.dispose();',
  '    if (parent) parent.free();',
  '    else if (child) child.free();',
  '  }',
  '};',
  "",
].join("\n"));
fs.writeFileSync(path.join(bundle, "jsbradge.bundle.json"), `${JSON.stringify({
  name: "v8-native-callable-method-diagnostic",
  entry: "entry.js",
  healthCheckFunction: "__jsbradgeCallableMethodHealth",
  modules: ["entry.js", ...sdkModules],
  runtimeContract: "jsbradge-jsenv-v1",
  supportedBackends: ["v8"],
}, null, 2)}\n`);
fs.mkdirSync(path.join(project, "tests"), { recursive: true });
fs.writeFileSync(path.join(project, "tests/headless_v8_native_callable_method.gd"), [
  "extends SceneTree",
  "",
  "const MANIFEST := \"res://bundle/jsbradge.bundle.json\"",
  "",
  "func _init() -> void:",
  "  call_deferred(\"_run\")",
  "",
  "func _run() -> void:",
  "  var runtime := JsBradgeRuntime.new()",
  "  root.add_child(runtime)",
  "  runtime.initialize_runtime({\"requestedEngine\": \"v8\", \"runtimePlatform\": \"windows\", \"dispatcherBackend\": \"native-typed-binding\", \"bundleName\": \"v8-native-callable-method-diagnostic\"})",
  "  var loaded: Dictionary = runtime.load_bundle_manifest({\"manifestPath\": MANIFEST, \"runtimePlatform\": \"windows\", \"requestedEngine\": \"v8\", \"dispatcherBackend\": \"native-typed-binding\", \"bundleName\": \"v8-native-callable-method-diagnostic\"})",
  "  var result: Dictionary = runtime.call_ts_instance(\"jsbradge.nativeCallableMethodDiagnostic\", {}) if loaded.get(\"ok\", false) else {\"ok\": false, \"error\": \"bundle_load_failed\"}",
  "  var report := {\"ok\": loaded.get(\"ok\", false) and result.get(\"ok\", false), \"loaded\": loaded, \"result\": result}",
  "  print(\"native_callable_method_diagnostic_report:%s\" % JSON.stringify(report))",
  "  runtime.dispose_runtime()",
  "  root.remove_child(runtime)",
  "  runtime.free()",
  "  quit(0 if report.ok else 1)",
  "",
].join("\n"));

const godot = resolveCustomGodotExecutable();
const userHome = path.join(project, "user-home");
fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
const run = spawnSync(godot, ["--headless", "--path", project, "--script", "res://tests/headless_v8_native_callable_method.gd", "--quit-after", "60"], {
  cwd: root,
  env: {
    ...process.env,
    APPDATA: userHome,
    XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required",
    JSBRADGE_EXPECTED_RUNTIME_ENGINE: "v8",
  },
  encoding: "utf8",
  timeout: 60000,
  windowsHide: true,
  maxBuffer: 8 * 1024 * 1024,
});
const output = `${run.stdout || ""}${run.stderr || ""}`;
fs.writeFileSync(path.join(runRoot, "output.log"), output, "utf8");
const marker = /native_callable_method_diagnostic_report:(\{[^\r\n]+\})/u.exec(output);
const report = marker ? JSON.parse(marker[1]) : null;
const evidence = {
  schema: "jsbradge-v8-native-callable-method-diagnostic-v1",
  timingCollected: false,
  bindingProfile,
  runtimeArtifact: artifact.artifactPath,
  runtimeSha256: sha256(artifact.artifactPath),
  hostSha256: sha256(godot),
  exitStatus: run.status,
  signal: run.signal,
  error: run.error ? String(run.error) : null,
  report,
};
fs.writeFileSync(path.join(runRoot, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
assert.equal(run.status, 0, `Diagnostic process failed; see ${runRoot}`);
assert.equal(report?.ok, true, JSON.stringify(evidence));
assert.equal(report.result.connectResult, 0);
assert.equal(report.result.calls, 1);
assert.equal(report.result.connected, true);
assert.equal(report.result.churnConnections, 64);
assert.equal(report.result.churnError, null);
assert.equal(report.result.containerRouteOk, true);
console.log(JSON.stringify({ ...evidence, runRoot }));

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.JSBRADGE_ENGINE_TYPED_HOST_GODOT_BIN,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "A built Windows custom Godot Engine Host is required.");
  return path.resolve(found);
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
