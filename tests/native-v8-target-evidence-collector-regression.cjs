#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");
const {
  EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE,
} = require("../tools/commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const mojibakePattern = createVisibleMojibakePattern();

assert.equal(
  packageJson.scripts["collect:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/collect-evidence.cjs",
);
assert.ok(fs.existsSync(collector), "native V8 target evidence collector must exist.");

const aggregateMissingBackendRoot = path.join(os.tmpdir(), "jsbradge-v8-missing-backend-for-collector-regression");
fs.rmSync(aggregateMissingBackendRoot, { recursive: true, force: true });
const aggregateResult = runCollector([], {
  env: {
    ...process.env,
    JSBRADGE_V8_BACKEND_ROOT: aggregateMissingBackendRoot,
    JSBRADGE_V8_INCLUDE_DIR: "",
    JSBRADGE_V8_WINDOWS_LIB_DIR: "",
    JSBRADGE_V8_ANDROID_LIB_DIR: "",
    JSBRADGE_V8_LIBS: "",
  },
});
assert.notEqual(aggregateResult.status, 0, "aggregate V8 collector must fail when an explicit V8 backend root is missing.");
const aggregateOutput = `${aggregateResult.stdout}\n${aggregateResult.stderr}`;
assertNoEnglishUserDiagnostics(aggregateOutput);
assert.doesNotMatch(aggregateOutput, mojibakePattern);
assert.match(aggregateOutput, /V8/);
assert.doesNotMatch(aggregateOutput, /--platform must be provided/);
assert.match(aggregateOutput, /collect-android-device-evidence\.cjs/);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-evidence-collector-"));
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const windowsLibDir = path.join(sdkRoot, "win64", "lib");
const androidLibDir = path.join(sdkRoot, "android", "x86_64");
const outputDir = path.join(tmpRoot, "evidence");
const logsDir = path.join(tmpRoot, "logs");
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(windowsLibDir, { recursive: true });
fs.mkdirSync(androidLibDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });

fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "v8-inspector.h"), "/* fixture v8-inspector.h */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsLibDir, "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(androidLibDir, "libv8_monolith.a"), 0x3e);

const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";

const windowsArtifact = path.join(tmpRoot, "jsbradge_runtime.dll");
const windowsLog = path.join(logsDir, "windows-v8-startup.log");
writePeFixture(windowsArtifact, 0x8664);
fs.writeFileSync(windowsLog, `${startupSummaryLine}\n${tsSmokeLine}\n${EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE}\n`, "utf8");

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
const windowsOutput = `${windowsResult.stdout}\n${windowsResult.stderr}`;
assertNoEnglishUserDiagnostics(windowsOutput);
assert.doesNotMatch(windowsOutput, mojibakePattern);
assert.match(windowsOutput, /V8|windows/i);

const windowsEvidence = readJsonFrom(path.join(outputDir, "windows.json"));
assert.equal(windowsEvidence.platform, "windows");
assert.equal(windowsEvidence.artifactKind, "gdextension-dynamic-library");
assert.equal(windowsEvidence.artifact.sha256, sha256File(windowsArtifact));
assert.equal(windowsEvidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(windowsEvidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(windowsEvidence.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(windowsEvidence.logEvidence.summaryLine, startupSummaryLine);
assert.equal(windowsEvidence.v8Sdk.targetArchitecture, "x64");
assert.equal(windowsEvidence.tsDispatchSmoke.ok, true);
assert.equal(windowsEvidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(windowsEvidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(windowsEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(windowsEvidence.typedBindingSmoke.objectStore, "ok");
assert.equal(windowsEvidence.typedBindingSmoke.target, "BasketballController");
assert.equal(windowsEvidence.typedBindingSmoke.result, "ok");
assert.equal(windowsEvidence.sourceAudit.schemaVersion, 1);
assert.equal(windowsEvidence.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.match(windowsEvidence.sourceAudit.collectedAt, /^\d{4}-\d{2}-\d{2}T/);
assert.equal(windowsEvidence.sourceAudit.artifactSha256, sha256File(windowsArtifact));
assert.equal(windowsEvidence.sourceAudit.startupLogSha256, sha256File(windowsLog));
assert.ok(windowsEvidence.sourceAudit.startupLogBytes > 0);
assert.match(windowsEvidence.sourceAudit.collectorCommand, /collect-evidence\.cjs/);

const androidArtifact = path.join(tmpRoot, "libjsbradge_runtime.so");
const androidLog = path.join(logsDir, "android-v8-startup.log");
const androidApk = path.join(tmpRoot, "JsBradge.apk");
writeElfFixture(androidArtifact, 0x3e);
writeZipFixture(androidApk, {
  "lib/x86_64/libjsbradge_runtime.so": fs.readFileSync(androidArtifact),
});
fs.writeFileSync(androidLog, `${startupSummaryLine}\n${tsSmokeLine}\n${EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE}\n`, "utf8");

const androidResult = runCollector([
  "--platform", "android",
  "--artifact", androidArtifact,
  "--apk", androidApk,
  "--startup-log", androidLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  ...androidTargetDeviceArgs(),
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/x86_64 v8_libs=v8_monolith",
  "--output-dir", outputDir,
]);
assert.equal(androidResult.status, 0, androidResult.stderr || androidResult.stdout);
const androidOutput = `${androidResult.stdout}\n${androidResult.stderr}`;
assertNoEnglishUserDiagnostics(androidOutput);
assert.doesNotMatch(androidOutput, mojibakePattern);
assert.match(androidOutput, /V8|android/i);
const androidEvidence = readJsonFrom(path.join(outputDir, "android.json"));
assert.equal(androidEvidence.v8Sdk.targetArchitecture, "x86_64");
assert.equal(androidEvidence.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(androidEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(androidEvidence.apkRuntimeEntry.apkPath, androidApk);
assert.equal(androidEvidence.apkRuntimeEntry.apkSha256, sha256File(androidApk));
assert.equal(androidEvidence.apkRuntimeEntry.apkBytes, fs.statSync(androidApk).size);
assert.equal(androidEvidence.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");
assert.equal(androidEvidence.apkRuntimeEntry.sha256, sha256File(androidArtifact));
assert.equal(androidEvidence.apkRuntimeEntry.artifactSha256, sha256File(androidArtifact));
assert.equal(androidEvidence.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.equal(androidEvidence.targetDevice.serial, "fixture-device");
assert.equal(androidEvidence.targetDevice.primaryAbi, "x86_64");
assert.equal(androidEvidence.targetDevice.abiList, "x86_64,armeabi-v7a,armeabi");
assert.equal(androidEvidence.targetDevice.nativeBridge, "");
assert.equal(androidEvidence.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.equal(androidEvidence.sourceAudit.artifactSha256, sha256File(androidArtifact));
assert.equal(androidEvidence.sourceAudit.startupLogSha256, sha256File(androidLog));

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports", "collector"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const puertsBackendRoot = path.join(tmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsIncludeDir = path.join(puertsBackendRoot, "Inc");
const puertsWindowsLibDir = path.join(puertsBackendRoot, "Lib", "Win64");
const puertsAndroidLibDir = path.join(puertsBackendRoot, "Lib", "Android", "x64");
const puertsOutputDir = path.join(tmpRoot, "puerts-evidence");
fs.mkdirSync(path.join(puertsIncludeDir, "libplatform"), { recursive: true });
fs.mkdirSync(puertsWindowsLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidLibDir, { recursive: true });
fs.writeFileSync(path.join(puertsIncludeDir, "v8.h"), "/* puerts fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "v8-inspector.h"), "/* puerts fixture v8-inspector.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "libplatform", "libplatform.h"), "/* puerts fixture libplatform.h */\n", "utf8");
writeCoffArchiveFixture(path.join(puertsWindowsLibDir, "wee8.lib"), 0x8664);
writeArElfFixture(path.join(puertsAndroidLibDir, "libwee8.a"), 0x3e);

const puertsWindowsResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", windowsLog,
  "--v8-backend-root", puertsBackendRoot,
  "--build-command", `python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  "--output-dir", puertsOutputDir,
]);
assert.equal(puertsWindowsResult.status, 0, puertsWindowsResult.stderr || puertsWindowsResult.stdout);
const puertsWindowsEvidence = readJsonFrom(path.join(puertsOutputDir, "windows.json"));
assert.equal(puertsWindowsEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(puertsWindowsEvidence.v8Sdk.libDir, puertsWindowsLibDir);
assert.deepEqual(puertsWindowsEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(puertsWindowsEvidence.v8Sdk.provider, "puerts-backend-v8");
assert.equal(puertsWindowsEvidence.v8Sdk.temporaryThirdPartyBackend, true);

const puertsAndroidResult = runCollector([
  "--platform", "android",
  "--artifact", androidArtifact,
  "--apk", androidApk,
  "--startup-log", androidLog,
  "--v8-backend-root", puertsBackendRoot,
  ...androidTargetDeviceArgs(),
  "--build-command", `python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  "--output-dir", puertsOutputDir,
]);
assert.equal(puertsAndroidResult.status, 0, puertsAndroidResult.stderr || puertsAndroidResult.stdout);
const puertsAndroidEvidence = readJsonFrom(path.join(puertsOutputDir, "android.json"));
assert.equal(puertsAndroidEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(puertsAndroidEvidence.v8Sdk.libDir, puertsAndroidLibDir);
assert.deepEqual(puertsAndroidEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(puertsAndroidEvidence.v8Sdk.provider, "puerts-backend-v8");
assert.equal(puertsAndroidEvidence.v8Sdk.temporaryThirdPartyBackend, true);
assert.equal(puertsAndroidEvidence.apkRuntimeEntry.matchesRuntimeArtifact, true);
const puertsValidationResult = childProcess.spawnSync(process.execPath, [validator, puertsOutputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports", "puerts-collector"),
  },
});
assert.equal(puertsValidationResult.status, 0, puertsValidationResult.stderr || puertsValidationResult.stdout);

const defaultPuertsReportDir = path.join(tmpRoot, "default-puerts-report");
writePuertsBackendBootstrapReport(defaultPuertsReportDir, puertsBackendRoot);
const defaultPuertsOutputDir = path.join(tmpRoot, "default-puerts-evidence");
const defaultPuertsWindowsResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", windowsLog,
  "--build-command", `python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  "--output-dir", defaultPuertsOutputDir,
], {
  env: createDefaultPuertsBackendEnv(defaultPuertsReportDir),
});
assert.equal(defaultPuertsWindowsResult.status, 0, defaultPuertsWindowsResult.stderr || defaultPuertsWindowsResult.stdout);
const defaultPuertsWindowsEvidence = readJsonFrom(path.join(defaultPuertsOutputDir, "windows.json"));
assert.equal(defaultPuertsWindowsEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(defaultPuertsWindowsEvidence.v8Sdk.libDir, puertsWindowsLibDir);
assert.deepEqual(defaultPuertsWindowsEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(defaultPuertsWindowsEvidence.v8Sdk.provider, "puerts-backend-v8");

const defaultPuertsAndroidResult = runCollector([
  "--platform", "android",
  "--artifact", androidArtifact,
  "--apk", androidApk,
  "--startup-log", androidLog,
  ...androidTargetDeviceArgs(),
  "--build-command", `python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_backend_root=${puertsBackendRoot}`,
  "--output-dir", defaultPuertsOutputDir,
], {
  env: createDefaultPuertsBackendEnv(defaultPuertsReportDir),
});
assert.equal(defaultPuertsAndroidResult.status, 0, defaultPuertsAndroidResult.stderr || defaultPuertsAndroidResult.stdout);
const defaultPuertsAndroidEvidence = readJsonFrom(path.join(defaultPuertsOutputDir, "android.json"));
assert.equal(defaultPuertsAndroidEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(defaultPuertsAndroidEvidence.v8Sdk.libDir, puertsAndroidLibDir);
assert.deepEqual(defaultPuertsAndroidEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(defaultPuertsAndroidEvidence.v8Sdk.provider, "puerts-backend-v8");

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

const missingTypedSmokeLog = path.join(logsDir, "missing-typed-smoke.log");
fs.writeFileSync(missingTypedSmokeLog, `${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");
const missingTypedSmokeResult = runCollector([
  "--platform", "windows",
  "--artifact", windowsArtifact,
  "--startup-log", missingTypedSmokeLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
  "--output-dir", path.join(tmpRoot, "missing-typed-evidence"),
]);
assert.notEqual(missingTypedSmokeResult.status, 0, "collector must reject startup logs without native typed binding smoke.");
assert.match(`${missingTypedSmokeResult.stdout}\n${missingTypedSmokeResult.stderr}`, /typed binding smoke|native-typed-binding/i);

console.log("native V8 target evidence collector regression passed.");

function runCollector(args, options = {}) {
  return childProcess.spawnSync(process.execPath, [collector, ...args], {
    cwd: root,
    encoding: "utf8",
    env: options.env || process.env,
  });
}

function writePuertsBackendBootstrapReport(reportDir, backendRoot) {
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "puerts-v8-backend-bootstrap.json"), `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: "tests/native-v8-target-evidence-collector-regression.cjs",
    provider: "puerts-backend-v8",
    version: "13.6.233.17",
    packageName: "v8_13.6.233.17",
    backendRoot,
    ready: true,
  }, null, 2)}\n`, "utf8");
}

function createDefaultPuertsBackendEnv(reportDir) {
  return {
    ...process.env,
    JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: reportDir,
    JSBRADGE_V8_BACKEND_ROOT: "",
    JSBRADGE_V8_INCLUDE_DIR: "",
    JSBRADGE_V8_WINDOWS_LIB_DIR: "",
    JSBRADGE_V8_ANDROID_LIB_DIR: "",
    JSBRADGE_V8_LIBS: "",
  };
}

function androidTargetDeviceArgs() {
  return [
    "--target-device-serial", "fixture-device",
    "--target-device-primary-abi", "x86_64",
    "--target-device-abi-list", "x86_64,armeabi-v7a,armeabi",
    "--target-device-native-bridge", "",
  ];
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
  assert.doesNotMatch(output, /Native V8/i);
  assert.doesNotMatch(output, /collection failed/i);
  assert.doesNotMatch(output, /collection passed/i);
  assert.doesNotMatch(output, /must be provided/i);
  assert.doesNotMatch(output, /not found:/i);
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

function writeZipFixture(file, entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name, "utf8");
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  fs.writeFileSync(file, Buffer.concat([...localParts, centralDirectory, end]));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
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
