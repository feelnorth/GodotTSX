#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const aggregateCollector = path.join(root, "tools", "native-jsc-target-evidence", "collect-evidence.cjs");
const iosRunner = path.join(root, "tools", "native-jsc-target-evidence", "collect-ios-target-evidence.cjs");
const macosRunner = path.join(root, "tools", "native-jsc-target-evidence", "collect-macos-target-evidence.cjs");
const validator = path.join(root, "tools", "native-jsc-target-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-jsc-ios-target-evidence"],
  "node tools/native-jsc-target-evidence/collect-ios-target-evidence.cjs",
);
assert.equal(
  packageJson.scripts["collect:native-jsc-macos-target-evidence"],
  "node tools/native-jsc-target-evidence/collect-macos-target-evidence.cjs",
);
assert.equal(
  packageJson.scripts["collect:native-jsc-target-evidence"],
  "node tools/native-jsc-target-evidence/collect-evidence.cjs",
);
assert.ok(fs.existsSync(aggregateCollector), "JSC aggregate target evidence collector must exist.");
assert.ok(fs.existsSync(iosRunner), "JSC iOS target evidence runner must exist.");
assert.ok(fs.existsSync(macosRunner), "JSC macOS target evidence runner must exist.");

const aggregateResult = childProcess.spawnSync(process.execPath, [aggregateCollector], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_IOS_JSC_TARGET_RUNNER: "",
  },
});
assert.notEqual(aggregateResult.status, 0, "aggregate JSC collector should fail on this machine without external Apple target evidence.");
const aggregateOutput = `${aggregateResult.stdout}\n${aggregateResult.stderr}`;
assertNoEnglishUserDiagnostics(aggregateOutput);
assert.doesNotMatch(aggregateOutput, /--platform 必须提供|--platform must be provided/);
assert.match(aggregateOutput, /collect-ios-target-evidence\.cjs/);
assert.match(aggregateOutput, /collect-macos-target-evidence\.cjs/);
assert.match(aggregateOutput, /原生 JSC iOS 目标采集诊断/);
assert.match(aggregateOutput, /原生 JSC macOS 目标采集诊断/);
assert.match(aggregateOutput, /runtimeBackend=javascriptcore/);
assert.match(aggregateOutput, /runtimeKind=embedded-js/);
assert.match(aggregateOutput, /typed binding smoke/);
assert.match(aggregateOutput, /targetArchitecture=arm64/);
assert.match(aggregateOutput, /targetArchitecture=universal/);
assert.match(aggregateOutput, /JSBRADGE_IOS_JSC_TARGET_RUNNER/);
assert.match(aggregateOutput, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.match(aggregateOutput, /BasketballController\.onPointerPressed/);
assert.match(aggregateOutput, /npm run collect:native-jsc-ios-target-evidence/);
assert.match(aggregateOutput, /npm run collect:native-jsc-macos-target-evidence/);

const tmpBase = path.join(root, ".generated-checks", "native-jsc-target-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "project");
const outputDir = path.join(tmpRoot, "evidence");
const iosArtifact = path.join(project, "build", "ios-jsc", "JsBradge.ipa");
const macosArtifact = path.join(project, "build", "macos-jsc", "JsBradge.zip");
const fakeRunner = path.join(tmpRoot, "fake-jsc-target-runner.cjs");
const badRunner = path.join(tmpRoot, "fake-quickjs-target-runner.cjs");

fs.mkdirSync(path.dirname(iosArtifact), { recursive: true });
fs.mkdirSync(path.dirname(macosArtifact), { recursive: true });
writeZipFixture(iosArtifact, [["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)]]);
writeZipFixture(macosArtifact, [["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])]]);
fs.writeFileSync(fakeRunner, fakeJscRunnerSource(), "utf8");
fs.writeFileSync(badRunner, fakeQuickjsRunnerSource(), "utf8");

const missingIosArtifactResult = childProcess.spawnSync(process.execPath, [
  iosRunner,
  "--project", path.join(tmpRoot, "missing-ios-project"),
  "--output-dir", path.join(tmpRoot, "missing-ios-evidence"),
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_IOS_JSC_TARGET_RUNNER: "",
  },
});
assert.notEqual(missingIosArtifactResult.status, 0, "JSC iOS runner must fail when the IPA artifact is missing.");
const missingIosArtifactOutput = `${missingIosArtifactResult.stdout}\n${missingIosArtifactResult.stderr}`;
assertNoEnglishUserDiagnostics(missingIosArtifactOutput);
assert.match(missingIosArtifactOutput, /原生 JSC iOS 目标采集诊断/);
assert.match(missingIosArtifactOutput, /build[\\/]ios-jsc[\\/]JsBradge\.ipa/);
assert.match(missingIosArtifactOutput, /runtimeBackend=javascriptcore/);
assert.match(missingIosArtifactOutput, /targetArchitecture=arm64/);
assert.match(missingIosArtifactOutput, /JSBRADGE_IOS_JSC_TARGET_RUNNER/);
assert.match(missingIosArtifactOutput, /typed binding smoke/);
assert.match(missingIosArtifactOutput, /BasketballController\.onPointerPressed/);
assert.match(missingIosArtifactOutput, /npm run collect:native-jsc-ios-target-evidence/);
const missingIosDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-ios-evidence", "_diagnostics", "ios-jsc-target-diagnostics.json"));
assert.equal(missingIosDiagnostics.ok, false);
assert.equal(missingIosDiagnostics.reason, "missing_artifact");
assert.equal(missingIosDiagnostics.platform, "ios");
assert.equal(missingIosDiagnostics.runtimeBackend, "javascriptcore");
assert.equal(missingIosDiagnostics.runtimeKind, "embedded-js");
assert.equal(missingIosDiagnostics.targetArchitecture, "arm64");
assert.equal(missingIosDiagnostics.nextCommand, "npm run collect:native-jsc-ios-target-evidence");
assert.ok(fs.existsSync(path.join(tmpRoot, "missing-ios-evidence", "_diagnostics", "ios-jsc-target-diagnostics.md")));

const missingMacosArtifactResult = childProcess.spawnSync(process.execPath, [
  macosRunner,
  "--project", path.join(tmpRoot, "missing-macos-project"),
  "--output-dir", path.join(tmpRoot, "missing-macos-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingMacosArtifactResult.status, 0, "JSC macOS runner must fail when the ZIP artifact is missing.");
const missingMacosArtifactOutput = `${missingMacosArtifactResult.stdout}\n${missingMacosArtifactResult.stderr}`;
assertNoEnglishUserDiagnostics(missingMacosArtifactOutput);
assert.match(missingMacosArtifactOutput, /原生 JSC macOS 目标采集诊断/);
assert.match(missingMacosArtifactOutput, /build[\\/]macos-jsc[\\/]JsBradge\.zip/);
assert.match(missingMacosArtifactOutput, /runtimeBackend=javascriptcore/);
assert.match(missingMacosArtifactOutput, /targetArchitecture=universal/);
assert.match(missingMacosArtifactOutput, /JSBRADGE_MACOS_JSC_TARGET_RUNNER/);
assert.doesNotMatch(missingMacosArtifactOutput, /macos-inspect[\\/]JsBradge\.app[\\/]Contents[\\/]MacOS[\\/]JsBradge/);
assert.match(missingMacosArtifactOutput, /typed binding smoke/);
assert.match(missingMacosArtifactOutput, /BasketballController\.onPointerPressed/);
assert.match(missingMacosArtifactOutput, /npm run collect:native-jsc-macos-target-evidence/);
const missingMacosDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-macos-evidence", "_diagnostics", "macos-jsc-target-diagnostics.json"));
assert.equal(missingMacosDiagnostics.ok, false);
assert.equal(missingMacosDiagnostics.reason, "missing_artifact");
assert.equal(missingMacosDiagnostics.platform, "macos");
assert.equal(missingMacosDiagnostics.runtimeBackend, "javascriptcore");
assert.equal(missingMacosDiagnostics.runtimeKind, "embedded-js");
assert.equal(missingMacosDiagnostics.targetArchitecture, "universal");
assert.equal(missingMacosDiagnostics.runnerEnv.name, "JSBRADGE_MACOS_JSC_TARGET_RUNNER");
assert.equal(missingMacosDiagnostics.nextCommand, "npm run collect:native-jsc-macos-target-evidence");
assert.ok(fs.existsSync(path.join(tmpRoot, "missing-macos-evidence", "_diagnostics", "macos-jsc-target-diagnostics.md")));

const missingMacosRunnerResult = childProcess.spawnSync(process.execPath, [
  macosRunner,
  "--project", project,
  "--artifact", macosArtifact,
  "--device-model", "Mac JSC target fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "missing-macos-runner-evidence"),
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_MACOS_JSC_TARGET_RUNNER: "",
  },
});
assert.notEqual(missingMacosRunnerResult.status, 0, "JSC macOS runner must fail without an explicit target runner.");
const missingMacosRunnerOutput = `${missingMacosRunnerResult.stdout}\n${missingMacosRunnerResult.stderr}`;
assertNoEnglishUserDiagnostics(missingMacosRunnerOutput);
assert.match(missingMacosRunnerOutput, /原生 JSC macOS 目标采集诊断/);
assert.match(missingMacosRunnerOutput, /启动命令=缺失/);
assert.match(missingMacosRunnerOutput, /JSBRADGE_MACOS_JSC_TARGET_RUNNER=\(空\)/);
assert.doesNotMatch(missingMacosRunnerOutput, /macos-inspect[\\/]JsBradge\.app[\\/]Contents[\\/]MacOS[\\/]JsBradge/);
const missingMacosRunnerDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-macos-runner-evidence", "_diagnostics", "macos-jsc-target-diagnostics.json"));
assert.equal(missingMacosRunnerDiagnostics.ok, false);
assert.equal(missingMacosRunnerDiagnostics.reason, "missing_required_option");
assert.equal(missingMacosRunnerDiagnostics.runnerEnv.name, "JSBRADGE_MACOS_JSC_TARGET_RUNNER");
assert.equal(missingMacosRunnerDiagnostics.launchCommand.value, "");

const iosResult = childProcess.spawnSync(process.execPath, [
  iosRunner,
  "--project", project,
  "--artifact", iosArtifact,
  "--launch-command", process.execPath,
  "--launch-arg", fakeRunner,
  "--device-model", "iPhone JSC target fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", outputDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(iosResult.status, 0, iosResult.stderr || iosResult.stdout);

const macosResult = childProcess.spawnSync(process.execPath, [
  macosRunner,
  "--project", project,
  "--artifact", macosArtifact,
  "--launch-command", process.execPath,
  "--launch-arg", fakeRunner,
  "--device-model", "Mac JSC target fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  "--output-dir", outputDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(macosResult.status, 0, macosResult.stderr || macosResult.stdout);

const envOutputDir = path.join(tmpRoot, "env-evidence");
const envIosResult = childProcess.spawnSync(process.execPath, [
  iosRunner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeRunner,
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_IOS_JSC_ARTIFACT: iosArtifact,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: envOutputDir,
    JSBRADGE_APPLE_IOS_DEVICE_MODEL: "iPhone JSC env fixture",
    JSBRADGE_APPLE_IOS_OS_VERSION: "iOS 18.1",
    JSBRADGE_APPLE_RUNNER: "Apple env runner fixture",
  },
});
assert.equal(envIosResult.status, 0, envIosResult.stderr || envIosResult.stdout);
const envMacosResult = childProcess.spawnSync(process.execPath, [
  macosRunner,
  "--project", project,
  "--launch-arg", fakeRunner,
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_MACOS_JSC_ARTIFACT: macosArtifact,
    JSBRADGE_MACOS_JSC_TARGET_RUNNER: process.execPath,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR: envOutputDir,
    JSBRADGE_APPLE_MACOS_DEVICE_MODEL: "Mac JSC env fixture",
    JSBRADGE_APPLE_MACOS_OS_VERSION: "macOS 15.1",
    JSBRADGE_APPLE_RUNNER: "Apple env runner fixture",
  },
});
assert.equal(envMacosResult.status, 0, envMacosResult.stderr || envMacosResult.stdout);
assert.equal(readJsonFrom(path.join(envOutputDir, "ios.json")).manualDevice.model, "iPhone JSC env fixture");
assert.equal(readJsonFrom(path.join(envOutputDir, "macos.json")).manualDevice.model, "Mac JSC env fixture");

const iosEvidence = readJsonFrom(path.join(outputDir, "ios.json"));
const macosEvidence = readJsonFrom(path.join(outputDir, "macos.json"));
assert.equal(iosEvidence.startupDiagnostics.runtimeBackend.engine, "javascriptcore");
assert.equal(macosEvidence.startupDiagnostics.runtimeBackend.engine, "javascriptcore");
assert.equal(iosEvidence.artifact.sha256, sha256File(iosArtifact));
assert.equal(macosEvidence.artifact.sha256, sha256File(macosArtifact));
assert.equal(iosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(macosEvidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.deepEqual(iosEvidence.targetLaunch, {
  command: process.execPath,
  args: [fakeRunner],
  cwd: project,
  timeoutMs: 120000,
});
assert.deepEqual(macosEvidence.targetLaunch, {
  command: process.execPath,
  args: [fakeRunner],
  cwd: project,
  timeoutMs: 60000,
});

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const badResult = childProcess.spawnSync(process.execPath, [
  iosRunner,
  "--project", project,
  "--artifact", iosArtifact,
  "--launch-command", process.execPath,
  "--launch-arg", badRunner,
  "--device-model", "iPhone JSC target fixture",
  "--os-version", "iOS 18.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badResult.status, 0, "JSC target runner must reject non-JavaScriptCore startup logs.");
assert.match(`${badResult.stdout}\n${badResult.stderr}`, /javascriptcore|jsc_target_evidence_collection_failed/i);

console.log("原生 JSC 目标 runner 回归门禁通过。");

function fakeJscRunnerSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
console.log("[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok");
`;
}

function fakeQuickjsRunnerSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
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
  assert.doesNotMatch(output, /Native JSC/i);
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
