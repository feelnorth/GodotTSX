#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");
const {
  windowsV8RuntimeBuildInputPaths,
  writeNativeRuntimeArtifactProvenance,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const tool = path.join(root, "tools", "native-runtime-variant", "stage-native-runtime-variant.cjs");
assert.doesNotMatch(fs.readFileSync(tool, "utf8"), /localeCompare\(/, "source project fingerprint sorting must use locale-independent code-point ordering.");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-runtime-variant-"));
const project = path.join(tmpRoot, "project");
const outputDir = path.join(tmpRoot, "staged-android-v8");
const x86OutputDir = path.join(tmpRoot, "staged-android-v8-x86");
const changedSourceOutputDir = path.join(tmpRoot, "staged-android-v8-changed-source");
const ignoredChangesOutputDir = path.join(tmpRoot, "staged-android-v8-ignored-changes");

const quickjsArtifact = path.join(
  project,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release",
  "arm64",
  "libjsbradge_runtime.so",
);
const v8Artifact = path.join(
  project,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release-v8",
  "arm64",
  "libjsbradge_runtime.so",
);
const x86QuickjsArtifact = path.join(
  project,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release",
  "x86_64",
  "libjsbradge_runtime.so",
);
const x86V8Artifact = path.join(
  project,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release-v8",
  "x86_64",
  "libjsbradge_runtime.so",
);
const gdextension = path.join(project, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");
const projectConfig = path.join(project, "project.godot");
const jsbradgeProjectConfig = path.join(project, "jsbradge.minigame.json");
const exportPresets = path.join(project, "export_presets.cfg");
const nativeSceneFile = path.join(project, "scenes", "basketball", "basketball_demo.tscn");
const nativeSmokeScript = path.join(project, "scripts", "bridge", "native_target_smoke.gd");
const runtimeSourceDir = path.join(project, "runtime-source");

fs.mkdirSync(path.dirname(quickjsArtifact), { recursive: true });
fs.mkdirSync(path.dirname(v8Artifact), { recursive: true });
fs.mkdirSync(path.dirname(x86QuickjsArtifact), { recursive: true });
fs.mkdirSync(path.dirname(x86V8Artifact), { recursive: true });
fs.mkdirSync(path.dirname(nativeSceneFile), { recursive: true });
fs.mkdirSync(path.dirname(nativeSmokeScript), { recursive: true });
fs.mkdirSync(runtimeSourceDir, { recursive: true });
fs.writeFileSync(quickjsArtifact, "quickjs artifact must remain untouched\n");
fs.writeFileSync(v8Artifact, "v8 android artifact\n");
fs.writeFileSync(x86QuickjsArtifact, "quickjs x86 artifact must remain untouched\n");
fs.writeFileSync(x86V8Artifact, "v8 android x86 artifact\n");
fs.writeFileSync(projectConfig, "[application]\nconfig/name=\"Fixture\"\n");
fs.writeFileSync(jsbradgeProjectConfig, `${JSON.stringify({
  schemaVersion: 1,
  projectName: "runtime-staging-fixture",
  mainScene: "res://scenes/basketball/basketball_demo.tscn",
  resourceSourceDir: "runtime-source",
  scriptSlotScenes: ["res://scenes/basketball/basketball_demo.tscn"],
  nativeTargetSmoke: {
    scene: "res://scenes/basketball/basketball_demo.tscn",
    script: "res://scripts/bridge/native_target_smoke.gd",
    nodeName: "NativeTargetSmoke",
    parent: "BasketballRuntimeService",
    runtimePath: "../../JsBradgeRuntime",
    managerPath: "..",
  },
}, null, 2)}\n`);
fs.writeFileSync(path.join(runtimeSourceDir, "entry.js"), "module.exports = {};\n");
fs.writeFileSync(path.join(runtimeSourceDir, "jsbradge.bundle.json"), `${JSON.stringify({
  schemaVersion: 1,
  name: "runtime-staging-fixture",
  entry: "entry.js",
  modules: ["entry.js"],
}, null, 2)}\n`);
fs.writeFileSync(exportPresets, [
  "[preset.0]",
  "name=\"Android Embedded JS\"",
  "platform=\"Android\"",
  "exclude_filter=\"tests/**,tools/**,scenes/native_script_slot/**,scripts/bridge/native_target_smoke.*\"",
  "",
  "[preset.0.options]",
  "architectures/armeabi-v7a=false",
  "architectures/arm64-v8a=true",
  "architectures/x86=false",
  "architectures/x86_64=false",
  "",
].join("\n"));
fs.writeFileSync(nativeSceneFile, [
  "[gd_scene load_steps=2 format=3]",
  "",
  "[sub_resource type=\"BoxShape3D\" id=\"BoxShape3D_fixture\"]",
  "",
  "[node name=\"BasketballDemo\" type=\"Node3D\"]",
  "",
  "[node name=\"JsBradgeRuntime\" type=\"Node\" parent=\".\"]",
  "",
  "[node name=\"BasketballRuntimeService\" type=\"Node\" parent=\".\"]",
  "",
].join("\n"));
fs.writeFileSync(nativeSmokeScript, "extends Node\n");
fs.writeFileSync(
  gdextension,
  [
    "[configuration]",
    "entry_symbol = \"jsbradge_runtime_library_init\"",
    "",
    "[libraries]",
    "android.release.arm64 = \"res://addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so\"",
    "",
  ].join("\n"),
);

const result = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", outputDir,
  "--platform", "android",
  "--engine", "v8",
  "--configuration", "release",
  "--arch", "arm64",
], { cwd: root, encoding: "utf8" });

assert.equal(result.status, 0, result.stderr || result.stdout);

const stagedArtifact = path.join(
  outputDir,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release",
  "arm64",
  "libjsbradge_runtime.so",
);
const manifestPath = path.join(outputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json");

assert.equal(fs.readFileSync(quickjsArtifact, "utf8"), "quickjs artifact must remain untouched\n");
assert.equal(fs.readFileSync(stagedArtifact, "utf8"), "v8 android artifact\n");
assert.equal(fs.readFileSync(path.join(outputDir, "project.godot"), "utf8"), "[application]\nconfig/name=\"Fixture\"\n");
assert.equal(fs.existsSync(path.join(outputDir, "scenes", "basketball", "basketball_demo_web.tscn")), false);
assert.match(fs.readFileSync(path.join(outputDir, "scenes", "basketball", "basketball_demo.tscn"), "utf8"), /\[node name="BasketballDemo" type="Node3D"\]/);
assert.equal(fs.readFileSync(path.join(outputDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"), "utf8"), fs.readFileSync(gdextension, "utf8"));

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const expectedRuntimeBackend = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android", engine: "v8" });
assert.equal(manifest.schemaVersion, 2);
assert.equal(manifest.platform, "android");
assert.equal(manifest.engine, "v8");
assert.equal(manifest.selectionPolicy, "no-fallback");
assert.equal(manifest.fallbackAllowed, false);
assert.equal(manifest.fallbackApplied, false);
assert.equal(manifest.commercialSelectable, expectedRuntimeBackend.commercialSelectable);
assert.equal(manifest.targetEvidenceRequired, expectedRuntimeBackend.targetEvidenceRequired);
assert.equal(manifest.targetEvidenceClosed, expectedRuntimeBackend.targetEvidenceClosed);
assert.equal(manifest.targetEvidenceGate, expectedRuntimeBackend.targetEvidenceGate);
assert.equal(manifest.targetEvidenceStatus, expectedRuntimeBackend.targetEvidenceStatus);
assert.equal(manifest.runtimeBackend.engine, "v8");
assert.equal(manifest.runtimeBackend.platform, "android");
assert.equal(manifest.runtimeBackend.commercialSelectable, expectedRuntimeBackend.commercialSelectable);
assert.equal(manifest.runtimeBackend.targetEvidenceGate, expectedRuntimeBackend.targetEvidenceGate);
assert.equal(manifest.runtimeBackend.targetEvidenceStatus, expectedRuntimeBackend.targetEvidenceStatus);
assert.equal(manifest.sourceArtifact.endsWith("release-v8/arm64/libjsbradge_runtime.so"), true);
assert.equal(manifest.sourceArtifactSha256, sha256File(v8Artifact));
assert.equal(manifest.activeArtifact.endsWith("release/arm64/libjsbradge_runtime.so"), true);
assert.equal(manifest.sha256, sha256File(v8Artifact));
assert.equal(manifest.sourceProject.path, project.replace(/\\/g, "/"));
assert.equal(manifest.sourceProject.fingerprint.algorithm, "sha256");
assert.match(manifest.sourceProject.fingerprint.value, /^[a-f0-9]{64}$/);
assert.ok(manifest.sourceProject.fingerprint.fileCount > 0);
assert.ok(manifest.sourceProject.fingerprint.excludedDirectories.includes("build"));
assert.ok(manifest.sourceProject.fingerprint.excludedDirectories.includes(".godot"));
assert.ok(manifest.sourceProject.fingerprint.excludedDirectories.includes("addons/jsbradge_runtime/bin"));

fs.appendFileSync(nativeSmokeScript, "# source fingerprint change\n", "utf8");
const changedSourceResult = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", changedSourceOutputDir,
  "--platform", "android",
  "--engine", "v8",
  "--configuration", "release",
  "--arch", "arm64",
], { cwd: root, encoding: "utf8" });
assert.equal(changedSourceResult.status, 0, changedSourceResult.stderr || changedSourceResult.stdout);
const changedSourceManifest = JSON.parse(fs.readFileSync(
  path.join(changedSourceOutputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"),
  "utf8",
));
assert.notEqual(
  changedSourceManifest.sourceProject.fingerprint.value,
  manifest.sourceProject.fingerprint.value,
  "files that enter the APK must change the source project fingerprint.",
);

fs.mkdirSync(path.join(project, "build", "fixture"), { recursive: true });
fs.mkdirSync(path.join(project, ".godot", "imported"), { recursive: true });
fs.writeFileSync(path.join(project, "build", "fixture", "old.apk"), "ignored apk\n", "utf8");
fs.writeFileSync(path.join(project, ".godot", "imported", "cache.bin"), "ignored cache\n", "utf8");
fs.appendFileSync(quickjsArtifact, "ignored runtime binary change\n", "utf8");
const ignoredChangesResult = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", ignoredChangesOutputDir,
  "--platform", "android",
  "--engine", "v8",
  "--configuration", "release",
  "--arch", "arm64",
], { cwd: root, encoding: "utf8" });
assert.equal(ignoredChangesResult.status, 0, ignoredChangesResult.stderr || ignoredChangesResult.stdout);
const ignoredChangesManifest = JSON.parse(fs.readFileSync(
  path.join(ignoredChangesOutputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"),
  "utf8",
));
assert.equal(fs.existsSync(path.join(ignoredChangesOutputDir, "build")), false);
assert.equal(fs.existsSync(path.join(ignoredChangesOutputDir, ".godot")), false);
assert.equal(
  fs.existsSync(path.join(ignoredChangesOutputDir, "addons", "jsbradge_runtime", "bin", "android", "release-v8")),
  false,
  "staging must contain only the active runtime path, not every source runtime variant.",
);
assert.equal(
  ignoredChangesManifest.sourceProject.fingerprint.value,
  changedSourceManifest.sourceProject.fingerprint.value,
  "build, .godot, and independently checked runtime binaries must not change the source project fingerprint.",
);

const missing = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", path.join(tmpRoot, "missing"),
  "--platform", "windows",
  "--engine", "v8",
], { cwd: root, encoding: "utf8" });
assert.notEqual(missing.status, 0);
assert.match(`${missing.stdout}\n${missing.stderr}`, /native_runtime_variant_artifact_missing/);
assert.equal(fs.existsSync(path.join(tmpRoot, "missing")), false);

const positionalOutputDir = path.join(tmpRoot, "staged-android-v8-positional");
const positional = childProcess.spawnSync(process.execPath, [
  tool,
  project,
  positionalOutputDir,
  "android",
  "v8",
  "release",
  "arm64",
], { cwd: root, encoding: "utf8" });
assert.equal(positional.status, 0, positional.stderr || positional.stdout);
assert.equal(
  fs.readFileSync(path.join(positionalOutputDir, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so"), "utf8"),
  "v8 android artifact\n",
);

console.log("原生运行时变体装配回归门禁通过。");

const windowsV8Artifact = path.join(project, "addons", "jsbradge_runtime", "bin", "windows", "release-v8", "jsbradge_runtime.dll");
fs.mkdirSync(path.dirname(windowsV8Artifact), { recursive: true });
fs.writeFileSync(windowsV8Artifact, "windows v8 artifact\n");
writeNativeRuntimeArtifactProvenance({
  root,
  artifactPath: windowsV8Artifact,
  artifactLabel: "windows-release-v8-fixture",
  build: {
    platform: "windows",
    arch: "x86_64",
    target: "template_release",
    runtimeVariant: "v8",
    lifetimeBackend: "engine-object-host-v1",
    testProbes: false,
  },
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root, { target: "template_release" }),
});
const smokeOutputDir = path.join(tmpRoot, "staged-windows-v8-smoke");
const smokeResult = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", smokeOutputDir,
  "--platform", "windows",
  "--engine", "v8",
  "--configuration", "release",
  "--arch", "x64",
  "--native-target-smoke",
], { cwd: root, encoding: "utf8" });
assert.equal(smokeResult.status, 0, smokeResult.stderr || smokeResult.stdout);
const smokeSelectionManifest = JSON.parse(fs.readFileSync(
  path.join(smokeOutputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"),
  "utf8",
));
assert.equal(smokeSelectionManifest.sourceArtifactProvenance.build.runtimeVariant, "v8");
assert.equal(
  smokeSelectionManifest.sourceArtifactProvenance.build.lifetimeBackend,
  "engine-object-host-v1",
);
assert.equal(smokeSelectionManifest.sourceArtifactProvenance.build.testProbes, false);
assert.equal(smokeSelectionManifest.sourceArtifactProvenance.artifactSha256, sha256File(windowsV8Artifact));
assert.match(smokeSelectionManifest.sourceArtifactProvenance.engineTypedHostAbiSha256, /^[a-f0-9]{64}$/);
const stagedNativeScene = fs.readFileSync(path.join(smokeOutputDir, "scenes", "basketball", "basketball_demo.tscn"), "utf8");
assert.match(stagedNativeScene, /path="res:\/\/scripts\/bridge\/native_target_smoke\.gd"/);
assert.ok(
  stagedNativeScene.indexOf('path="res://scripts/bridge/native_target_smoke.gd"') < stagedNativeScene.indexOf("[sub_resource"),
  "native target smoke ext_resource must be inserted before sub_resource blocks.",
);
assert.match(stagedNativeScene, /\[node name="NativeTargetSmoke" type="Node" parent="BasketballRuntimeService"\]/);
assert.match(stagedNativeScene, /script = ExtResource\("jsbradge_native_target_smoke"\)/);
assert.match(stagedNativeScene, /runtime_path = NodePath\("\.\.\/\.\.\/JsBradgeRuntime"\)/);
assert.match(stagedNativeScene, /manager_path = NodePath\("\.\."\)/);
assert.doesNotMatch(fs.readFileSync(nativeSceneFile, "utf8"), /NativeTargetSmoke/);
assert.match(fs.readFileSync(path.join(smokeOutputDir, "project.godot"), "utf8"), /native_target_smoke=true/);
const smokeExportPresets = fs.readFileSync(path.join(smokeOutputDir, "export_presets.cfg"), "utf8");
const smokeGdextension = fs.readFileSync(
  path.join(smokeOutputDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
  "utf8",
);
assert.match(
  smokeGdextension,
  /windows\.debug\.x86_64\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/windows\/release\/jsbradge_runtime\.dll"/,
  "Windows staging editor and release export must load the same selected no-fallback runtime artifact.",
);
assert.match(
  smokeGdextension,
  /windows\.release\.x86_64\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/windows\/release\/jsbradge_runtime\.dll"/,
);
assert.doesNotMatch(
  smokeExportPresets,
  /scripts\/bridge\/native_target_smoke\.\*/,
  "native target smoke staging must include the configured smoke script without changing the source project preset.",
);
assert.match(
  fs.readFileSync(exportPresets, "utf8"),
  /scripts\/bridge\/native_target_smoke\.\*/,
  "native target smoke staging must not mutate the source project export preset.",
);

const x86Result = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", project,
  "--output-dir", x86OutputDir,
  "--platform", "android",
  "--engine", "v8",
  "--configuration", "release",
  "--arch", "x86_64",
], { cwd: root, encoding: "utf8" });
assert.equal(x86Result.status, 0, x86Result.stderr || x86Result.stdout);
assert.equal(
  fs.readFileSync(path.join(x86OutputDir, "addons", "jsbradge_runtime", "bin", "android", "release", "x86_64", "libjsbradge_runtime.so"), "utf8"),
  "v8 android x86 artifact\n",
);
const x86Manifest = JSON.parse(fs.readFileSync(path.join(x86OutputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"), "utf8"));
assert.equal(x86Manifest.arch, "x86_64");
assert.equal(x86Manifest.sourceArtifact.endsWith("release-v8/x86_64/libjsbradge_runtime.so"), true);
assert.equal(x86Manifest.activeArtifact.endsWith("release/x86_64/libjsbradge_runtime.so"), true);
const x86ExportPresets = fs.readFileSync(path.join(x86OutputDir, "export_presets.cfg"), "utf8");
assert.match(x86ExportPresets, /architectures\/arm64-v8a=false/);
assert.match(x86ExportPresets, /architectures\/x86_64=true/);
const x86Gdextension = fs.readFileSync(path.join(x86OutputDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"), "utf8");
assert.match(
  x86Gdextension,
  /android\.release\.x86_64\s*=\s*"res:\/\/addons\/jsbradge_runtime\/bin\/android\/release\/x86_64\/libjsbradge_runtime\.so"/,
  "staged Android x86_64 runtime must be declared in the GDExtension library table so Godot packages it into lib/x86_64.",
);

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
