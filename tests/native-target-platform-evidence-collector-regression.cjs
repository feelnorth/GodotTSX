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

const aggregateResult = runCollector([], {
  env: {
    ...process.env,
    JSBRADGE_IOS_TARGET_RUNNER: "",
  },
});
assert.notEqual(aggregateResult.status, 0, "aggregate native target collector should fail on this machine without external Apple target evidence.");
const aggregateOutput = `${aggregateResult.stdout}\n${aggregateResult.stderr}`;
assertNoEnglishUserDiagnostics(aggregateOutput);
assert.doesNotMatch(aggregateOutput, /--platform 必须提供|--platform must be provided/);
assert.match(aggregateOutput, /collect-ios-target-evidence\.cjs/);
assert.match(aggregateOutput, /collect-macos-target-evidence\.cjs/);
assert.match(aggregateOutput, /原生 iOS 目标采集诊断/);
assert.match(aggregateOutput, /原生 macOS 目标采集诊断/);
assert.match(aggregateOutput, /runtimeBackend=quickjs-ng/);
assert.match(aggregateOutput, /runtimeKind=embedded-js/);
assert.match(aggregateOutput, /dispatcherBackend=native-typed-binding/);
assert.match(aggregateOutput, /typed binding smoke/);
assert.match(aggregateOutput, /targetArchitecture=arm64/);
assert.match(aggregateOutput, /targetArchitecture=universal/);
assert.match(aggregateOutput, /JSBRADGE_IOS_TARGET_RUNNER/);
assert.match(aggregateOutput, /BasketballController\.onPointerPressed/);
assert.match(aggregateOutput, /npm run collect:native-target-ios-evidence/);
assert.match(aggregateOutput, /npm run collect:native-target-macos-evidence/);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-target-collector-"));
const outputDir = path.join(tmpRoot, "evidence");
const logDir = path.join(tmpRoot, "logs");
fs.mkdirSync(outputDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const typedBindingSmokeLine = "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok";

const iosArtifact = path.join(tmpRoot, "JsBradge.ipa");
const iosLog = path.join(logDir, "ios-startup.log");
writeZipFixture(iosArtifact, [
  ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
]);
fs.writeFileSync(iosLog, `${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");

const iosResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", iosLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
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
assert.equal(iosEvidence.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(iosEvidence.tsDispatchSmoke.ok, true);
assert.equal(iosEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(iosEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(iosEvidence.typedBindingSmoke.ok, true);
assert.equal(iosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(iosEvidence.typedBindingSmoke.objectStore, "ok");
assert.equal(iosEvidence.typedBindingSmoke.target, "BasketballController");
assert.equal(iosEvidence.typedBindingSmoke.result, "ok");
assert.equal(iosEvidence.manualDevice.deviceKind, "physical-device");
assert.deepEqual(iosEvidence.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-ios-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 120000,
});
assert.equal(iosEvidence.sourceAudit.schemaVersion, 1);
assert.equal(iosEvidence.sourceAudit.collectedBy, "tools/native-target-platform-evidence/collect-evidence.cjs");
assert.equal(iosEvidence.sourceAudit.artifactSha256, sha256File(iosArtifact));
assert.equal(iosEvidence.sourceAudit.startupLogSha256, sha256File(iosLog));
assert.match(iosEvidence.sourceAudit.collectorCommand, /collect-evidence\.cjs/);
assert.equal(iosEvidence.packagedExecutable.path, "Payload/JsBradge.app/JsBradge");
assert.deepEqual(iosEvidence.packagedExecutable.architectures, ["arm64"]);

const macosArtifact = path.join(tmpRoot, "JsBradge.zip");
const macosLog = path.join(logDir, "macos-startup.log");
writeZipFixture(macosArtifact, [
  ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
]);
fs.writeFileSync(macosLog, `${startupSummaryLine}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");

const macosResult = runCollector([
  "--platform", "macos",
  "--artifact", macosArtifact,
  "--startup-log", macosLog,
  "--device-kind", "target-machine",
  "--device-model", "Mac acceptance fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("macos"),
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
assert.equal(macosEvidence.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(macosEvidence.tsDispatchSmoke.ok, true);
assert.equal(macosEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(macosEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(macosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(macosEvidence.manualDevice.deviceKind, "target-machine");
assert.deepEqual(macosEvidence.targetLaunch, {
  command: process.execPath,
  args: ["--jsbradge-macos-target-fixture"],
  cwd: tmpRoot,
  timeoutMs: 60000,
});
assert.equal(macosEvidence.sourceAudit.collectedBy, "tools/native-target-platform-evidence/collect-evidence.cjs");
assert.equal(macosEvidence.sourceAudit.artifactSha256, sha256File(macosArtifact));
assert.equal(macosEvidence.sourceAudit.startupLogSha256, sha256File(macosLog));
assert.equal(macosEvidence.packagedExecutable.path, "JsBradge.app/Contents/MacOS/JsBradge");
assert.deepEqual(macosEvidence.packagedExecutable.architectures, ["x64", "arm64"]);

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const missingSmokeLog = path.join(logDir, "missing-smoke.log");
fs.writeFileSync(missingSmokeLog, `${startupSummaryLine}\n${typedBindingSmokeLine}\n`, "utf8");
const missingSmokeResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", missingSmokeLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
]);
assert.notEqual(missingSmokeResult.status, 0, "collector must reject startup logs without TS dispatch smoke.");
assert.match(`${missingSmokeResult.stdout}\n${missingSmokeResult.stderr}`, /TS dispatch smoke/i);

const wrongSmokeLog = path.join(logDir, "wrong-smoke.log");
fs.writeFileSync(wrongSmokeLog, `${startupSummaryLine}\n[jsbradge-ts-dispatch-smoke] ok=true event=ui-click handler=OtherController.onClick\n`, "utf8");
const wrongSmokeResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", wrongSmokeLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "wrong-evidence"),
]);
assert.notEqual(wrongSmokeResult.status, 0, "collector must reject non-basketball TS dispatch smoke.");
assert.match(`${wrongSmokeResult.stdout}\n${wrongSmokeResult.stderr}`, /BasketballController\.onPointerPressed|basketball-shoot/i);

const missingTypedBindingSmokeLog = path.join(logDir, "missing-typed-binding-smoke.log");
fs.writeFileSync(missingTypedBindingSmokeLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");
const missingTypedBindingSmokeResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", missingTypedBindingSmokeLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "missing-typed-binding-evidence"),
]);
assert.notEqual(missingTypedBindingSmokeResult.status, 0, "collector must reject startup logs without native typed binding smoke.");
assert.match(`${missingTypedBindingSmokeResult.stdout}\n${missingTypedBindingSmokeResult.stderr}`, /typed binding smoke|typedBindingSmoke/i);

const wrongTypedBindingSmokeLog = path.join(logDir, "wrong-typed-binding-smoke.log");
fs.writeFileSync(wrongTypedBindingSmokeLog, `${startupSummaryLine}\n${tsSmokeLine}\n[jsbradge-typed-binding-smoke] ok=true dispatcherContract=gd-reference objectStore=ok target=BasketballController result=ok\n`, "utf8");
const wrongTypedBindingSmokeResult = runCollector([
  "--platform", "ios",
  "--artifact", iosArtifact,
  "--startup-log", wrongTypedBindingSmokeLog,
  "--device-kind", "physical-device",
  "--device-model", "iPhone acceptance fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  ...targetLaunchArgs("ios"),
  "--output-dir", path.join(tmpRoot, "wrong-typed-binding-evidence"),
]);
assert.notEqual(wrongTypedBindingSmokeResult.status, 0, "collector must reject typed binding smoke that is not native-typed-binding.");
assert.match(`${wrongTypedBindingSmokeResult.stdout}\n${wrongTypedBindingSmokeResult.stderr}`, /native-typed-binding|objectStore=ok/i);

console.log("原生目标平台证据收集器回归门禁通过。");

function runCollector(args, options = {}) {
  return childProcess.spawnSync(process.execPath, [collector, ...args], {
    cwd: root,
    encoding: "utf8",
    env: options.env || process.env,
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

function assertNoEnglishUserDiagnostics(output) {
  assert.doesNotMatch(output, /Native (?:iOS|macOS|target platform)/i);
  assert.doesNotMatch(output, /collection diagnostics/i);
  assert.doesNotMatch(output, /collection failed/i);
  assert.doesNotMatch(output, /collection passed/i);
  assert.doesNotMatch(output, /must be provided/i);
}

function targetLaunchArgs(platform) {
  return [
    "--target-launch-command", process.execPath,
    "--target-launch-arg", `--jsbradge-${platform}-target-fixture`,
    "--target-launch-cwd", tmpRoot,
    "--target-launch-timeout-ms", platform === "ios" ? "120000" : "60000",
  ];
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

function machoFat(cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  return header;
}
