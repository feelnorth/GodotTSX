#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runner = path.join(root, "tools", "native-target-platform-evidence", "collect-ios-target-evidence.cjs");
const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-target-ios-evidence"],
  "node tools/native-target-platform-evidence/collect-ios-target-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "iOS target evidence runner must exist.");

const tmpBase = path.join(root, ".generated-checks", "native-target-ios-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "ios-project");
const artifact = path.join(project, "build", "ios-embedded-js", "JsBradge.ipa");
const outputDir = path.join(tmpRoot, "evidence");
const fakeDeviceRunner = path.join(tmpRoot, "fake-ios-device-runner.cjs");
const badDeviceRunner = path.join(tmpRoot, "fake-ios-device-runner-missing-smoke.cjs");

fs.mkdirSync(path.dirname(artifact), { recursive: true });
writeZipFixture(artifact, [
  ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
]);
fs.writeFileSync(fakeDeviceRunner, fakeIosDeviceRunnerSource(), "utf8");
fs.writeFileSync(badDeviceRunner, fakeIosDeviceRunnerMissingSmokeSource(), "utf8");

const missingArtifactResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", path.join(tmpRoot, "missing-ios-project"),
  "--output-dir", path.join(tmpRoot, "missing-ios-evidence"),
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_IOS_TARGET_RUNNER: "",
  },
});
assert.notEqual(missingArtifactResult.status, 0, "iOS runner must fail when the IPA artifact is missing.");
const missingArtifactOutput = `${missingArtifactResult.stdout}\n${missingArtifactResult.stderr}`;
assertNoEnglishUserDiagnostics(missingArtifactOutput);
assert.match(missingArtifactOutput, /原生 iOS 目标采集诊断/);
assert.match(missingArtifactOutput, /build[\\/]ios-embedded-js[\\/]JsBradge\.ipa/);
assert.match(missingArtifactOutput, /runtimeBackend=quickjs-ng/);
assert.match(missingArtifactOutput, /runtimeKind=embedded-js/);
assert.match(missingArtifactOutput, /targetArchitecture=arm64/);
assert.match(missingArtifactOutput, /JSBRADGE_IOS_TARGET_RUNNER/);
assert.match(missingArtifactOutput, /typed binding smoke/);
assert.match(missingArtifactOutput, /basketball-shoot/);
assert.match(missingArtifactOutput, /BasketballController\.onPointerPressed/);
assert.match(missingArtifactOutput, /npm run collect:native-target-ios-evidence/);
const missingDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-ios-evidence", "_diagnostics", "ios-target-diagnostics.json"));
assert.equal(missingDiagnostics.ok, false);
assert.equal(missingDiagnostics.reason, "missing_artifact");
assert.equal(missingDiagnostics.platform, "ios");
assert.equal(missingDiagnostics.runtimeBackend, "quickjs-ng");
assert.equal(missingDiagnostics.runtimeKind, "embedded-js");
assert.equal(missingDiagnostics.targetArchitecture, "arm64");
assert.equal(missingDiagnostics.nextCommand, "npm run collect:native-target-ios-evidence");
assert.ok(fs.existsSync(path.join(tmpRoot, "missing-ios-evidence", "_diagnostics", "ios-target-diagnostics.md")));

const result = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeDeviceRunner,
  "--device-model", "iPhone target fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", outputDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(result.status, 0, result.stderr || result.stdout);

const envOutputDir = path.join(tmpRoot, "env-evidence");
const envResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeDeviceRunner,
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_IOS_ARTIFACT: artifact,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: envOutputDir,
    JSBRADGE_APPLE_IOS_DEVICE_MODEL: "iPhone env target fixture",
    JSBRADGE_APPLE_IOS_OS_VERSION: "iOS 18.1",
    JSBRADGE_APPLE_RUNNER: "Apple env runner fixture",
  },
});
assert.equal(envResult.status, 0, envResult.stderr || envResult.stdout);
const envEvidence = readJsonFrom(path.join(envOutputDir, "ios.json"));
assert.equal(envEvidence.artifact.path, artifact);
assert.equal(envEvidence.manualDevice.model, "iPhone env target fixture");
assert.equal(envEvidence.manualDevice.osVersion, "iOS 18.1");
assert.equal(envEvidence.manualDevice.runner, "Apple env runner fixture");

const evidencePath = path.join(outputDir, "ios.json");
const logPath = path.join(outputDir, "logs", "ios-startup.log");
assert.ok(fs.existsSync(evidencePath), "runner must write iOS evidence.");
assert.ok(fs.existsSync(logPath), "runner must persist captured startup log.");

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "ios");
assert.equal(evidence.artifact.path, artifact);
assert.equal(evidence.artifact.sha256, sha256File(artifact));
assert.equal(evidence.startupDiagnostics.runtimeBackend.engine, "quickjs-ng");
assert.equal(evidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(evidence.tsDispatchSmoke.ok, true);
assert.equal(evidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(evidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(evidence.typedBindingSmoke.ok, true);
assert.equal(evidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(evidence.typedBindingSmoke.objectStore, "ok");
assert.equal(evidence.typedBindingSmoke.target, "BasketballController");
assert.equal(evidence.typedBindingSmoke.result, "ok");
assert.equal(evidence.manualDevice.deviceKind, "physical-device");
assert.equal(evidence.manualDevice.model, "iPhone target fixture");
assert.equal(evidence.manualDevice.osVersion, "iOS 18.0");
assert.equal(evidence.manualDevice.runner, "macOS runner fixture");
assert.deepEqual(evidence.targetLaunch, {
  command: process.execPath,
  args: [fakeDeviceRunner],
  cwd: project,
  timeoutMs: 120000,
});

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const badResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", badDeviceRunner,
  "--device-model", "iPhone target fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badResult.status, 0, "runner must fail when target log has no TS dispatch smoke.");
assert.match(`${badResult.stdout}\n${badResult.stderr}`, /TS dispatch smoke|ios_target_evidence_collection_failed/i);

console.log("原生目标 iOS 证据 runner 回归门禁通过。");

function fakeIosDeviceRunnerSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
console.log("[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok");
`;
}

function fakeIosDeviceRunnerMissingSmokeSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
`;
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

function assertNoEnglishUserDiagnostics(output) {
  assert.doesNotMatch(output, /Native iOS/i);
  assert.doesNotMatch(output, /collection diagnostics/i);
  assert.doesNotMatch(output, /collection failed/i);
  assert.doesNotMatch(output, /collection passed/i);
  assert.doesNotMatch(output, /must be provided/i);
}

function writeZipFixture(filePath, entries) {
  const chunks = [];
  for (const [name, data] of entries) {
    const nameBuffer = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    header.writeUInt16LE(0, 28);
    chunks.push(header, nameBuffer, data);
  }
  fs.writeFileSync(filePath, Buffer.concat(chunks));
}

function machoThin(cpuType) {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32LE(0xfeedfacf, 0);
  buffer.writeUInt32LE(cpuType, 4);
  return buffer;
}
