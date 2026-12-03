#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const engineTypedHostEditorProvenance = path.join(
  generatedChecks,
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);
const runRoot = path.join(generatedChecks, "full-property-family-runs", `${process.pid}-${Date.now()}`);
const projectPath = path.join(runRoot, "project");
const probeDll = path.join(
  generatedChecks,
  "native-runtime-test-probes",
  "windows",
  "release-v8-test-probes",
  "jsbradge_runtime.dll",
);
const fixture = path.join(
  root,
  "godot-js-bridge-demo",
  "tests",
  "headless_full_property_family_direct_binding_validation.gd",
);

assert.ok(fs.existsSync(fixture), "缺少全量属性族 Windows V8 运行场景。");
assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: probeDll,
  artifactLabel: "windows-release-v8-test-probes",
  requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor({ testProbes: true }),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});

let godot = "";
let godotArguments = [];
let processResult = null;
let runSucceeded = false;
const startedAt = new Date().toISOString();

resetDirectory(runRoot, generatedChecks);
try {
  const extensionPath = path.join(projectPath, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");
  const loadedDll = path.join(projectPath, "addons", "jsbradge_runtime", "bin", "windows", "release-v8", "jsbradge_runtime.dll");
  const extensionList = path.join(projectPath, ".godot", "extension_list.cfg");
  const fixtureTarget = path.join(projectPath, "tests", path.basename(fixture));
  for (const file of [extensionPath, loadedDll, extensionList, fixtureTarget]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  fs.writeFileSync(path.join(projectPath, "project.godot"), minimalProjectFile(), "utf8");
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n", "utf8");
  fs.copyFileSync(probeDll, loadedDll);
  fs.copyFileSync(fixture, fixtureTarget);
  buildPropertyBundle(projectPath);

  godot = resolveGodotExecutable();
  const userHome = path.join(projectPath, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  godotArguments = [
    "--headless",
    "--path",
    projectPath,
    "--script",
    `res://tests/${path.basename(fixture)}`,
    "--quit-after",
    "180",
  ];
  processResult = spawnSync(godot, godotArguments, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 180000,
    windowsHide: true,
  });
  persistProcessOutput(processResult);
  if (processResult.stdout) process.stdout.write(processResult.stdout);
  if (processResult.stderr) process.stderr.write(processResult.stderr);
  if (processResult.error) throw processResult.error;
  assert.equal(
    processResult.status,
    0,
    `${processResult.stdout || ""}${processResult.stderr || ""}`,
  );
  const output = `${processResult.stdout || ""}${processResult.stderr || ""}`;
  assert.match(
    output,
    /full_property_family_direct_binding_validation_passed dispatchCount=13 ptrcallCount=0 hostResolveCount=\d+ hostCallCount=\d+/u,
  );
  assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/u);
  runSucceeded = true;
} catch (error) {
  persistFailureEvidence(error);
  console.error(
    `full_property_family_failure_evidence=${path.relative(root, runRoot).replace(/\\/g, "/")}`,
  );
  throw error;
} finally {
  if (runSucceeded) removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("全量属性族 Windows V8 运行门禁通过。");

function persistProcessOutput(result) {
  fs.writeFileSync(path.join(runRoot, "godot.stdout.log"), result.stdout || "", "utf8");
  fs.writeFileSync(path.join(runRoot, "godot.stderr.log"), result.stderr || "", "utf8");
}

function persistFailureEvidence(error) {
  try {
    const runtimeProvenancePath = `${probeDll}.provenance.json`;
    const manifest = {
      schemaVersion: 1,
      status: "failed",
      startedAt,
      finishedAt: new Date().toISOString(),
      runRoot: path.relative(root, runRoot).replace(/\\/g, "/"),
      command: godot ? [godot, ...godotArguments] : [],
      process: processResult ? {
        status: processResult.status,
        signal: processResult.signal || null,
        error: processResult.error ? String(processResult.error.stack || processResult.error) : null,
      } : null,
      failure: {
        name: error && error.name ? String(error.name) : "Error",
        message: error && error.message ? String(error.message) : String(error),
        stack: error && error.stack ? String(error.stack) : "",
      },
      artifacts: {
        editor: artifactEvidence(godot),
        runtime: artifactEvidence(probeDll),
      },
      provenance: {
        editor: readJsonIfPresent(engineTypedHostEditorProvenance),
        runtime: readJsonIfPresent(runtimeProvenancePath),
      },
    };
    fs.writeFileSync(
      path.join(runRoot, "full-property-failure-manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
  } catch (evidenceError) {
    console.error(`full_property_family_failure_evidence_error=${evidenceError.stack || evidenceError}`);
  }
}

function artifactEvidence(artifactPath) {
  if (!artifactPath || !fs.existsSync(artifactPath)) return null;
  const bytes = fs.readFileSync(artifactPath);
  return {
    path: path.relative(root, artifactPath).replace(/\\/g, "/"),
    bytes: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
  };
}

function readJsonIfPresent(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function buildPropertyBundle(projectDir) {
  const sourceDir = path.join(runRoot, "bundle-source");
  const outputDir = path.join(projectDir, "bundle");
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, "entry.js"), propertyBundleEntrySource(), "utf8");
  fs.writeFileSync(path.join(sourceDir, "jsbradge.bundle.json"), JSON.stringify({
    name: "full-property-family-direct-binding",
    entry: "entry.js",
    modules: ["entry.js"],
  }, null, 2), "utf8");
  const buildResult = buildMiniGameJsResources({
    root,
    sourceDir,
    outputDir,
    commercial: true,
  });
  fs.writeFileSync(path.join(outputDir, "jsbradge.bundle.json"), JSON.stringify({
    name: "full-property-family-direct-binding",
    entry: "entry.js",
    modules: Array.from(new Set(buildResult.resources)).sort(),
    requestedEngine: "v8",
    runtimePlatform: "windows",
    targetEvidenceClosed: true,
    runtimeBackend: {
      engine: "v8",
      runtimeKind: "embedded-js",
      dispatcherBackend: "native-typed-binding",
      targetEvidenceClosed: true,
    },
    platforms: ["editor", "windows"],
  }, null, 2), "utf8");
}

function propertyBundleEntrySource() {
  return String.raw`"use strict";
(function installFullPropertyFamilyValidation(root) {
  class FullPropertyFamilyValidation {
    start() {
  const {
    CameraAttributesPractical,
    Control,
    GodotArray,
    GraphEdit,
    JSON: GodotJSON,
    MultiplayerSpawner,
    Node2D,
    ResourcePreloader,
    createGlobalTypedBindingBridge,
    setGodotRuntimeBridge,
    Transform2D,
    Vector2,
    World3D,
  } = require("jsbradge/godot");
  setGodotRuntimeBridge(createGlobalTypedBindingBridge(root));
  const results = {};

  const control = new Control();
  control.offsetLeft = 19.5;
  results.indexed = Math.abs(Number(control.offsetLeft) - 19.5) < 0.000001;

  const node2d = new Node2D();
  const transform = new Transform2D(
    new Vector2(1, 0),
    new Vector2(0, 1),
    new Vector2(12, 34),
  );
  node2d.transform = transform;
  const transformResult = node2d.transform;
  results.inheritedValue = transformResult.origin.x === 12 && transformResult.origin.y === 34;

  const graphEdit = new GraphEdit();
  const emptyConnections = new GodotArray();
  graphEdit.connections = emptyConnections;
  const connections = graphEdit.connections;
  results.typedArray = connections.length === 0;
  connections.dispose();
  emptyConnections.dispose();

  const json = new GodotJSON();
  json.data = { score: 42, name: "direct" };
  const variant = json.data;
  results.variant = variant != null && typeof variant.get === "function" &&
    Number(variant.get("score")) === 42 && String(variant.get("name")) === "direct";
  if (variant && typeof variant.dispose === "function") variant.dispose();

  const spawner = new MultiplayerSpawner();
  const spawnFunction = function spawnFunction() { return null; };
  spawner.spawnFunction = spawnFunction;
  results.callable = spawner.spawnFunction != null;

  const world = new World3D();
  const attributes = new CameraAttributesPractical();
  world.cameraAttributes = attributes;
  results.objectUnion = world.cameraAttributes === attributes;

  const preloader = new ResourcePreloader();
  const serializedResources = preloader.resources;
  results.dynamicSerialized = serializedResources == null ||
    typeof serializedResources.dispose === "function";
  if (serializedResources && typeof serializedResources.dispose === "function") {
    serializedResources.dispose();
  }

  results.ok = results.indexed && results.inheritedValue && results.typedArray &&
    results.variant && results.callable && results.objectUnion && results.dynamicSerialized;
  console.log("FULL_PROPERTY_FAMILY_RESULT:" + JSON.stringify(results));
    }
  }
  root.FullPropertyFamilyValidation = FullPropertyFamilyValidation;
})(globalThis);
`;
}

function minimalProjectFile() {
  return 'config_version=5\n\n[application]\nconfig/name="Full Property Family Direct Binding"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n';
}

function minimalGdextensionFile() {
  return '[configuration]\nentry_symbol = "jsbradge_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\nwindows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\n';
}

function resolveGodotExecutable() {
  return resolveEngineTypedHostGodotExecutable();
}

function resolveEngineTypedHostGodotExecutable() {
  assert.ok(
    fs.existsSync(engineTypedHostEditorProvenance),
    "缺少 Windows Engine Typed Host editor 来源证明，请先执行 validate:engine-typed-host-windows-editor。",
  );
  const provenance = JSON.parse(fs.readFileSync(engineTypedHostEditorProvenance, "utf8"));
  assert.equal(provenance.schemaVersion, 1);
  assert.equal(provenance.platform, "windows");
  assert.equal(provenance.target, "editor");
  assert.equal(provenance.arch, "x86_64");
  assert.equal(provenance.customModule, "native/jsbradge_engine_typed_host");
  const editor = path.resolve(root, provenance.artifact || "");
  assert.ok(fs.existsSync(editor), `Windows Engine Typed Host editor 不存在：${editor}`);
  const actualSha256 = require("node:crypto")
    .createHash("sha256")
    .update(fs.readFileSync(editor))
    .digest("hex");
  assert.equal(
    actualSha256,
    provenance.artifactSha256,
    "Windows Engine Typed Host editor 与来源证明不一致。",
  );
  return editor;
}

function resetDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
}

function removeGeneratedDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
