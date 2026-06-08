#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tool = path.join(root, "tools", "native-runtime-variant", "generate-staging-report.cjs");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-runtime-variant-report-"));
const stagingProject = path.join(tmpRoot, "android-v8-project");
const outputDir = path.join(tmpRoot, "report");
const runtimeArtifact = path.join(stagingProject, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
const apk = path.join(stagingProject, "build", "android-embedded-js", "JsBradge.apk");
const selectionManifest = path.join(stagingProject, "addons", "jsbradge_runtime", "native-runtime-selection.json");

fs.mkdirSync(path.dirname(runtimeArtifact), { recursive: true });
fs.mkdirSync(path.dirname(apk), { recursive: true });
fs.writeFileSync(runtimeArtifact, "android v8 runtime\n");
fs.writeFileSync(apk, "android v8 apk\n");
fs.writeFileSync(selectionManifest, JSON.stringify({
  schemaVersion: 1,
  generatedBy: "tools/native-runtime-variant/stage-native-runtime-variant.cjs",
  platform: "android",
  engine: "v8",
  configuration: "release",
  arch: "arm64",
  selectionPolicy: "no-fallback",
  fallbackAllowed: false,
  fallbackApplied: false,
  sourceArtifact: "addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so",
  activeArtifact: "addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so",
  gdextension: "addons/jsbradge_runtime/jsbradge_runtime.gdextension",
  sha256: sha256File(runtimeArtifact),
}, null, 2));

const result = childProcess.spawnSync(process.execPath, [
  tool,
  "--project", stagingProject,
  "--output-dir", outputDir,
], { cwd: root, encoding: "utf8" });

assert.equal(result.status, 0, result.stderr || result.stdout);
const reportPath = path.join(outputDir, "native-runtime-variant-staging-report.json");
const markdownPath = path.join(outputDir, "native-runtime-variant-staging-report.md");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const markdown = fs.readFileSync(markdownPath, "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-variant/generate-staging-report.cjs");
assert.equal(report.finalTargetLaunchClosed, false);
assert.deepEqual(report.blockingEvidence, ["target-launch-log", "ts-dispatch-smoke"]);
assert.equal(report.platforms.android.engine, "v8");
assert.equal(report.platforms.android.stagingProjectReady, true);
assert.equal(report.platforms.android.apk.exists, true);
assert.equal(report.platforms.android.apk.sha256, sha256File(apk));
assert.equal(report.platforms.android.runtimeArtifact.exists, true);
assert.equal(report.platforms.android.runtimeArtifact.sha256, sha256File(runtimeArtifact));
assert.equal(report.platforms.android.selectionManifest.selectionPolicy, "no-fallback");
assert.equal(report.platforms.android.selectionManifest.fallbackAllowed, false);
assert.equal(report.platforms.android.selectionManifest.fallbackApplied, false);
assert.equal(report.platforms.android.targetLaunchClosed, false);
assert.match(markdown, /Android V8 staging/);
assert.match(markdown, /target-launch-log/);
assert.match(markdown, /ts-dispatch-smoke/);

console.log("Native runtime variant staging report regression passed.");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
