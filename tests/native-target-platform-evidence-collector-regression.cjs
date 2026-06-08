#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const collector = path.join(root, "tools", "native-target-platform-evidence", "collect-evidence.cjs");
const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-target-platform-evidence"],
  "node tools/native-target-platform-evidence/collect-evidence.cjs",
);
assert.ok(fs.existsSync(collector), "native target platform evidence collector must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-target-collector-"));
const outputDir = path.join(tmpRoot, "evidence");
const logDir = path.join(tmpRoot, "logs");
fs.mkdirSync(outputDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";

const iosArtifact = path.join(tmpRoot, "JsBradge.ipa");
const iosLog = path.join(logDir, "ios-startup.log");
fs.writeFileSync(iosArtifact, "ios target artifact\n", "utf8");
fs.writeFileSync(iosLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");

const iosResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", iosLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", outputDir,
]);
assert.equal(iosResult.status, 0, iosResult.stderr || iosResult.stdout);

const iosEvidence = readJsonFrom(path.join(outputDir, "ios.json"));
assert.equal(iosEvidence.platform, "ios");
assert.equal(iosEvidence.artifactKind, "ipa");
assert.equal(iosEvidence.exportCommand, "npm run test:godot-ios-embedded-export");
assert.equal(iosEvidence.targetArchitecture, "arm64");
assert.equal(iosEvidence.artifact.sha256, sha256File(iosArtifact));
assert.equal(iosEvidence.startupDiagnostics.runtimeBackend.engine, "quickjs-ng");
assert.equal(iosEvidence.tsDispatchSmoke.ok, true);
assert.equal(iosEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(iosEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(iosEvidence.manualDevice.deviceKind, "physical-device");

const macosArtifact = path.join(tmpRoot, "JsBradge.zip");
const macosLog = path.join(logDir, "macos-startup.log");
fs.writeFileSync(macosArtifact, "macos target artifact\n", "utf8");
fs.writeFileSync(macosLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");

const macosResult = runCollector([
  "--platform", "macos",
  "--artifact", macosArtifact,
  "--startup-log", macosLog,
  "--device-kind", "target-machine",
  "--device-model", "Mac acceptance fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  "--output-dir", outputDir,
]);
assert.equal(macosResult.status, 0, macosResult.stderr || macosResult.stdout);
const macosEvidence = readJsonFrom(path.join(outputDir, "macos.json"));
assert.equal(macosEvidence.platform, "macos");
assert.equal(macosEvidence.artifactKind, "zip");
assert.equal(macosEvidence.exportCommand, "npm run test:godot-macos-embedded-export");
assert.equal(macosEvidence.targetArchitecture, "universal");
assert.equal(macosEvidence.artifact.sha256, sha256File(macosArtifact));
assert.equal(macosEvidence.startupDiagnostics.runtimeBackend.engine, "quickjs-ng");
assert.equal(macosEvidence.tsDispatchSmoke.ok, true);
assert.equal(macosEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(macosEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(macosEvidence.manualDevice.deviceKind, "target-machine");

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const missingSmokeLog = path.join(logDir, "missing-smoke.log");
fs.writeFileSync(missingSmokeLog, `${startupSummaryLine}\n`, "utf8");
const missingSmokeResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", missingSmokeLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
]);
assert.notEqual(missingSmokeResult.status, 0, "collector must reject startup logs without TS dispatch smoke.");
assert.match(`${missingSmokeResult.stdout}\n${missingSmokeResult.stderr}`, /TS dispatch smoke/i);

console.log("Native target platform evidence collector regression passed.");

function runCollector(args) {
  return childProcess.spawnSync(process.execPath, [collector, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
