#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runner = path.join(root, "tools", "native-target-platform-evidence", "collect-macos-target-evidence.cjs");
const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-target-macos-evidence"],
  "node tools/native-target-platform-evidence/collect-macos-target-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "macOS target evidence runner must exist.");

const tmpBase = path.join(root, ".generated-checks", "native-target-macos-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "macos-project");
const artifact = path.join(project, "build", "macos-embedded-js", "JsBradge.zip");
const outputDir = path.join(tmpRoot, "evidence");
const fakeApp = path.join(tmpRoot, "fake-macos-target.cjs");
const badApp = path.join(tmpRoot, "fake-macos-target-missing-smoke.cjs");

fs.mkdirSync(path.dirname(artifact), { recursive: true });
writeZipFixture(artifact, [
  ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
]);
fs.writeFileSync(fakeApp, fakeMacosTargetSource(), "utf8");
fs.writeFileSync(badApp, fakeMacosTargetMissingSmokeSource(), "utf8");

const missingArtifactResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", path.join(tmpRoot, "missing-macos-project"),
  "--output-dir", path.join(tmpRoot, "missing-macos-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingArtifactResult.status, 0, "macOS runner must fail when the ZIP artifact is missing.");
const missingArtifactOutput = `${missingArtifactResult.stdout}\n${missingArtifactResult.stderr}`;
assertNoEnglishUserDiagnostics(missingArtifactOutput);
assert.match(missingArtifactOutput, /原生 macOS 目标采集诊断/);
assert.match(missingArtifactOutput, /build[\\/]macos-embedded-js[\\/]JsBradge\.zip/);
assert.match(missingArtifactOutput, /runtimeBackend=quickjs-ng/);
assert.match(missingArtifactOutput, /runtimeKind=embedded-js/);
assert.match(missingArtifactOutput, /targetArchitecture=universal/);
assert.match(missingArtifactOutput, /JSBRADGE_MACOS_TARGET_RUNNER/);
assert.doesNotMatch(missingArtifactOutput, /macos-inspect[\\/]JsBradge\.app[\\/]Contents[\\/]MacOS[\\/]JsBradge/);
assert.match(missingArtifactOutput, /typed binding smoke/);
assert.match(missingArtifactOutput, /basketball-shoot/);
assert.match(missingArtifactOutput, /BasketballController\.onPointerPressed/);
assert.match(missingArtifactOutput, /npm run collect:native-target-macos-evidence/);
const missingDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-macos-evidence", "_diagnostics", "macos-target-diagnostics.json"));
assert.equal(missingDiagnostics.ok, false);
assert.equal(missingDiagnostics.reason, "missing_artifact");
assert.equal(missingDiagnostics.platform, "macos");
assert.equal(missingDiagnostics.runtimeBackend, "quickjs-ng");
assert.equal(missingDiagnostics.runtimeKind, "embedded-js");
assert.equal(missingDiagnostics.targetArchitecture, "universal");
assert.equal(missingDiagnostics.runnerEnv.name, "JSBRADGE_MACOS_TARGET_RUNNER");
assert.equal(missingDiagnostics.nextCommand, "npm run collect:native-target-macos-evidence");
assert.ok(fs.existsSync(path.join(tmpRoot, "missing-macos-evidence", "_diagnostics", "macos-target-diagnostics.md")));

const missingRunnerResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--artifact", artifact,
  "--device-model", "Mac target fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "missing-runner-evidence"),
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_MACOS_TARGET_RUNNER: "",
  },
});
assert.notEqual(missingRunnerResult.status, 0, "macOS runner must fail without an explicit target runner.");
const missingRunnerOutput = `${missingRunnerResult.stdout}\n${missingRunnerResult.stderr}`;
assertNoEnglishUserDiagnostics(missingRunnerOutput);
assert.match(missingRunnerOutput, /原生 macOS 目标采集诊断/);
assert.match(missingRunnerOutput, /启动命令=缺失/);
assert.match(missingRunnerOutput, /JSBRADGE_MACOS_TARGET_RUNNER=\(空\)/);
assert.doesNotMatch(missingRunnerOutput, /macos-inspect[\\/]JsBradge\.app[\\/]Contents[\\/]MacOS[\\/]JsBradge/);
const missingRunnerDiagnostics = readJsonFrom(path.join(tmpRoot, "missing-runner-evidence", "_diagnostics", "macos-target-diagnostics.json"));
assert.equal(missingRunnerDiagnostics.ok, false);
assert.equal(missingRunnerDiagnostics.reason, "missing_required_option");
assert.equal(missingRunnerDiagnostics.runnerEnv.name, "JSBRADGE_MACOS_TARGET_RUNNER");
assert.equal(missingRunnerDiagnostics.launchCommand.value, "");

const result = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeApp,
  "--device-model", "Mac target fixture",
  "--os-version", "macOS 15.0",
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
  "--launch-arg", fakeApp,
], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_MACOS_ARTIFACT: artifact,
    JSBRADGE_MACOS_TARGET_RUNNER: process.execPath,
    JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: envOutputDir,
    JSBRADGE_APPLE_MACOS_DEVICE_MODEL: "Mac env target fixture",
    JSBRADGE_APPLE_MACOS_OS_VERSION: "macOS 15.1",
    JSBRADGE_APPLE_RUNNER: "Apple env runner fixture",
  },
});
assert.equal(envResult.status, 0, envResult.stderr || envResult.stdout);
const envEvidence = readJsonFrom(path.join(envOutputDir, "macos.json"));
assert.equal(envEvidence.artifact.path, artifact);
assert.equal(envEvidence.manualDevice.model, "Mac env target fixture");
assert.equal(envEvidence.manualDevice.osVersion, "macOS 15.1");
assert.equal(envEvidence.manualDevice.runner, "Apple env runner fixture");

const evidencePath = path.join(outputDir, "macos.json");
const logPath = path.join(outputDir, "logs", "macos-startup.log");
assert.ok(fs.existsSync(evidencePath), "runner must write macOS evidence.");
assert.ok(fs.existsSync(logPath), "runner must persist captured startup log.");

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "macos");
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
assert.equal(evidence.manualDevice.deviceKind, "target-machine");
assert.equal(evidence.manualDevice.model, "Mac target fixture");
assert.equal(evidence.manualDevice.osVersion, "macOS 15.0");
assert.equal(evidence.manualDevice.runner, "macOS runner fixture");
assert.deepEqual(evidence.targetLaunch, {
  command: process.execPath,
  args: [fakeApp],
  cwd: project,
  timeoutMs: 60000,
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
  "--launch-arg", badApp,
  "--device-model", "Mac target fixture",
  "--os-version", "macOS 15.0",
  "--runner", "macOS runner fixture",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badResult.status, 0, "runner must fail when target log has no TS dispatch smoke.");
assert.match(`${badResult.stdout}\n${badResult.stderr}`, /TS dispatch smoke|macos_target_evidence_collection_failed/i);

console.log("原生目标 macOS 证据 runner 回归门禁通过。");

function fakeMacosTargetSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
console.log("[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok");
`;
}

function fakeMacosTargetMissingSmokeSource() {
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
  assert.doesNotMatch(output, /Native macOS/i);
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
