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
const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/collect-evidence.cjs",
);
assert.ok(fs.existsSync(collector), "native V8 target evidence collector must exist.");

const aggregateResult = runCollector([], {
  env: {
    ...process.env,
    JSBRADGE_V8_INCLUDE_DIR: "",
    JSBRADGE_V8_WINDOWS_LIB_DIR: "",
    JSBRADGE_V8_ANDROID_LIB_DIR: "",
    JSBRADGE_V8_LIBS: "",
  },
});
assert.notEqual(aggregateResult.status, 0, "aggregate V8 collector should fail on this machine without external target evidence.");
const aggregateOutput = `${aggregateResult.stdout}\n${aggregateResult.stderr}`;
assert.doesNotMatch(aggregateOutput, /--platform 必须提供|--platform must be provided/);
assert.match(aggregateOutput, /collect-windows-target-evidence\.cjs/);
assert.match(aggregateOutput, /collect-android-device-evidence\.cjs/);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-evidence-collector-"));
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const windowsLibDir = path.join(sdkRoot, "win64", "lib");
const androidLibDir = path.join(sdkRoot, "android", "arm64-v8a");
const outputDir = path.join(tmpRoot, "evidence");
const logsDir = path.join(tmpRoot, "logs");
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(windowsLibDir, { recursive: true });
fs.mkdirSync(androidLibDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });

fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsLibDir, "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(androidLibDir, "libv8_monolith.a"), 0xb7);

const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";

const windowsArtifact = path.join(tmpRoot, "jsbradge_runtime.dll");
const windowsLog = path.join(logsDir, "windows-v8-startup.log");
writePeFixture(windowsArtifact, 0x8664);
fs.writeFileSync(windowsLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");

const windowsResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", windowsLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
  "--output-dir", outputDir,
]);
assert.equal(windowsResult.status, 0, windowsResult.stderr || windowsResult.stdout);

const windowsEvidence = readJsonFrom(path.join(outputDir, "windows.json"));
assert.equal(windowsEvidence.platform, "windows");
assert.equal(windowsEvidence.artifactKind, "gdextension-dynamic-library");
assert.equal(windowsEvidence.artifact.sha256, sha256File(windowsArtifact));
assert.equal(windowsEvidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(windowsEvidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(windowsEvidence.logEvidence.summaryLine, startupSummaryLine);
assert.equal(windowsEvidence.v8Sdk.targetArchitecture, "x64");
assert.equal(windowsEvidence.tsDispatchSmoke.ok, true);
assert.equal(windowsEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(windowsEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(windowsEvidence.sourceAudit.schemaVersion, 1);
assert.equal(windowsEvidence.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.match(windowsEvidence.sourceAudit.collectedAt, /^\d{4}-\d{2}-\d{2}T/);
assert.equal(windowsEvidence.sourceAudit.artifactSha256, sha256File(windowsArtifact));
assert.equal(windowsEvidence.sourceAudit.startupLogSha256, sha256File(windowsLog));
assert.ok(windowsEvidence.sourceAudit.startupLogBytes > 0);
assert.match(windowsEvidence.sourceAudit.collectorCommand, /collect-evidence\.cjs/);

const androidArtifact = path.join(tmpRoot, "libjsbradge_runtime.so");
const androidLog = path.join(logsDir, "android-v8-startup.log");
writeElfFixture(androidArtifact, 0xb7);
fs.writeFileSync(androidLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");

const androidResult = runCollector([
  "--platform", "android",
  "--artifact", androidArtifact,
  "--startup-log", androidLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/arm64-v8a v8_libs=v8_monolith",
  "--output-dir", outputDir,
]);
assert.equal(androidResult.status, 0, androidResult.stderr || androidResult.stdout);
const androidEvidence = readJsonFrom(path.join(outputDir, "android.json"));
assert.equal(androidEvidence.v8Sdk.targetArchitecture, "arm64-v8a");
assert.equal(androidEvidence.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.equal(androidEvidence.sourceAudit.artifactSha256, sha256File(androidArtifact));
assert.equal(androidEvidence.sourceAudit.startupLogSha256, sha256File(androidLog));

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const missingSmokeLog = path.join(logsDir, "missing-smoke.log");
fs.writeFileSync(missingSmokeLog, `${startupSummaryLine}\n`, "utf8");
const missingSmokeResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", missingSmokeLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
]);
assert.notEqual(missingSmokeResult.status, 0, "collector must reject startup logs without TS dispatch smoke.");
assert.match(`${missingSmokeResult.stdout}\n${missingSmokeResult.stderr}`, /TS dispatch smoke/i);

const wrongSmokeLog = path.join(logsDir, "wrong-smoke.log");
fs.writeFileSync(wrongSmokeLog, `${startupSummaryLine}\n[jsbradge-ts-dispatch-smoke] ok=true event=ui-click handler=OtherController.onClick\n`, "utf8");
const wrongSmokeResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", wrongSmokeLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
  "--output-dir", path.join(tmpRoot, "wrong-evidence"),
]);
assert.notEqual(wrongSmokeResult.status, 0, "collector must reject non-basketball TS dispatch smoke.");
assert.match(`${wrongSmokeResult.stdout}\n${wrongSmokeResult.stderr}`, /BasketballController\.onPointerPressed|basketball-shoot/i);

console.log("Native V8 target evidence collector regression passed.");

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

function writePeFixture(file, machine) {
  const buffer = Buffer.alloc(128);
  buffer.write("MZ", 0, "ascii");
  buffer.writeUInt32LE(0x40, 0x3c);
  buffer.write("PE\0\0", 0x40, "ascii");
  buffer.writeUInt16LE(machine, 0x44);
  fs.writeFileSync(file, buffer);
}

function writeElfFixture(file, machine) {
  const buffer = Buffer.alloc(64);
  buffer.writeUInt8(0x7f, 0);
  buffer.write("ELF", 1, "ascii");
  buffer.writeUInt8(2, 4);
  buffer.writeUInt8(1, 5);
  buffer.writeUInt16LE(machine, 18);
  fs.writeFileSync(file, buffer);
}

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  const name = Buffer.from("v8.o/           ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(elf.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, elf]));
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  const name = Buffer.from("v8.obj/         ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(coff.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, coff]));
}
