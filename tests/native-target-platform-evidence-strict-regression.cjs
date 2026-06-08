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
const strictGate = path.join(root, "tools", "native-target-platform-evidence", "assert-evidence-closed.cjs");

assert.equal(
  packageJson.scripts["validate:native-target-platform-evidence-closed"],
  "node tools/native-target-platform-evidence/assert-evidence-closed.cjs",
);
assert.ok(fs.existsSync(strictGate), "native target platform strict evidence gate must exist.");

const currentResult = runStrictGate({});
assert.notEqual(currentResult.status, 0, "strict native target evidence gate must fail without iOS/macOS evidence.");
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /Native target platform evidence is not closed/);
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /ios/);
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /macos/);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-target-strict-"));
const evidenceDir = path.join(tmpRoot, "evidence");
fs.mkdirSync(evidenceDir, { recursive: true });
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js";
const startupLogPath = path.join(tmpRoot, "target-startup.log");
fs.writeFileSync(startupLogPath, `${startupSummaryLine}\n`, "utf8");
const iosArtifactPath = path.join(tmpRoot, "JsBradge.ipa");
const macosArtifactPath = path.join(tmpRoot, "JsBradge.zip");
fs.writeFileSync(iosArtifactPath, "fixture ios artifact\n", "utf8");
fs.writeFileSync(macosArtifactPath, "fixture macos artifact\n", "utf8");
const iosArtifactSha256 = sha256File(iosArtifactPath);
const macosArtifactSha256 = sha256File(macosArtifactPath);

writeJson(path.join(evidenceDir, "ios.json"), evidence({
  platform: "ios",
  artifactKind: "ipa",
  exportCommand: "npm run test:godot-ios-embedded-export",
  targetArchitecture: "arm64",
  artifactPath: iosArtifactPath,
  artifactSha256: iosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "physical-device",
  model: "iPhone fixture",
  osVersion: "iOS 18.0",
  runner: "macOS runner fixture",
}));
writeJson(path.join(evidenceDir, "macos.json"), evidence({
  platform: "macos",
  artifactKind: "zip",
  exportCommand: "npm run test:godot-macos-embedded-export",
  targetArchitecture: "universal",
  artifactPath: macosArtifactPath,
  artifactSha256: macosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "target-machine",
  model: "Mac fixture",
  osVersion: "macOS 15.0",
  runner: "macOS runner fixture",
}));

const closedResult = runStrictGate({
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: evidenceDir,
});
assert.equal(closedResult.status, 0, closedResult.stderr || closedResult.stdout);
assert.match(closedResult.stdout, /Native target platform evidence is closed/);

console.log("Native target platform strict evidence regression passed.");

function evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    exportCommand: options.exportCommand,
    targetArchitecture: options.targetArchitecture,
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "quickjs-ng",
        runtimeKind: "embedded-js",
      },
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    manualDevice: {
      deviceKind: options.deviceKind,
      model: options.model,
      osVersion: options.osVersion,
      runner: options.runner,
    },
  };
}

function runStrictGate(env) {
  return childProcess.spawnSync(process.execPath, [strictGate], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
