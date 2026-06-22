#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runner = path.join(root, "tools", "native-v8-target-evidence", "collect-windows-target-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const runnerSource = fs.readFileSync(runner, "utf8");

assert.equal(
  packageJson.scripts["collect:native-v8-windows-target-evidence"],
  "node tools/native-v8-target-evidence/collect-windows-target-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "Windows V8 target evidence runner must exist.");
assert.match(runnerSource, /exportWindowsTargetIfDefaultLaunch/);
assert.match(runnerSource, /--export-release/);
assert.match(runnerSource, /Windows Embedded JS/);
assert.match(runnerSource, /windows-v8-export\.log/);
assert.match(runnerSource, /JSBRADGE_NATIVE_V8_WINDOWS_SKIP_EXPORT/);

const tmpBase = path.join(root, ".generated-checks", "native-v8-windows-target-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "windows-v8-project");
const app = path.join(project, "build", "windows-embedded-js", "JsBradge.exe");
const runtimeArtifact = path.join(project, "build", "windows-embedded-js", "jsbradge_runtime.dll");
const gdextensionRuntimeArtifact = path.join(
  project,
  "build",
  "windows-embedded-js",
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release",
  "jsbradge_runtime.dll",
);
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const windowsLibDir = path.join(sdkRoot, "win64", "lib");
const puertsBackendRoot = path.join(tmpRoot, "puerts-backend-v8", "v8_13.6.233.17");
const puertsIncludeDir = path.join(puertsBackendRoot, "Inc");
const puertsWindowsLibDir = path.join(puertsBackendRoot, "Lib", "Win64");
const puertsAndroidLibDir = path.join(puertsBackendRoot, "Lib", "Android", "x64");
const defaultPuertsReportDir = path.join(tmpRoot, "default-puerts-report");
const outputDir = path.join(tmpRoot, "evidence");
const fakeApp = path.join(tmpRoot, "fake-windows-target.cjs");

fs.mkdirSync(path.dirname(app), { recursive: true });
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(windowsLibDir, { recursive: true });
fs.mkdirSync(path.join(puertsIncludeDir, "libplatform"), { recursive: true });
fs.mkdirSync(puertsWindowsLibDir, { recursive: true });
fs.mkdirSync(puertsAndroidLibDir, { recursive: true });
fs.writeFileSync(app, "windows app fixture\n", "utf8");
writePeFixture(runtimeArtifact, 0x8664);
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "v8-inspector.h"), "/* fixture v8-inspector.h */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsLibDir, "v8.dll.lib"), 0x8664);
fs.writeFileSync(path.join(puertsIncludeDir, "v8.h"), "/* puerts fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "v8-inspector.h"), "/* puerts fixture v8-inspector.h */\n", "utf8");
fs.writeFileSync(path.join(puertsIncludeDir, "libplatform", "libplatform.h"), "/* puerts fixture libplatform.h */\n", "utf8");
writeCoffArchiveFixture(path.join(puertsWindowsLibDir, "wee8.lib"), 0x8664);
writeArElfFixture(path.join(puertsAndroidLibDir, "libwee8.a"), 0x3e);
writePuertsBackendBootstrapReport(defaultPuertsReportDir, puertsBackendRoot);
fs.writeFileSync(fakeApp, fakeWindowsTargetSource(), "utf8");

const result = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeApp,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--output-dir", outputDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(result.status, 0, result.stderr || result.stdout);

const evidencePath = path.join(outputDir, "windows.json");
const logPath = path.join(outputDir, "logs", "windows-v8-startup.log");
assert.ok(fs.existsSync(evidencePath), "runner must write Windows V8 evidence.");
assert.ok(fs.existsSync(logPath), "runner must persist captured startup log.");
assert.ok(fs.existsSync(gdextensionRuntimeArtifact), "runner must materialize the GDExtension DLL at the exported gdextension path.");
assert.equal(sha256File(gdextensionRuntimeArtifact), sha256File(runtimeArtifact));

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "windows");
assert.equal(evidence.artifact.path, runtimeArtifact);
assert.equal(evidence.artifact.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(evidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(evidence.startupDiagnostics.dispatcherBackend, "native-typed-binding");
assert.equal(evidence.tsDispatchSmoke.ok, true);
assert.equal(evidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(evidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(evidence.typedBindingSmoke.dispatcherContract, "native-typed-binding");
assert.equal(evidence.typedBindingSmoke.objectStore, "ok");
assert.equal(evidence.typedBindingSmoke.target, "BasketballController");
assert.equal(evidence.typedBindingSmoke.result, "ok");
assert.equal(evidence.v8Sdk.targetArchitecture, "x64");
assert.match(fs.readFileSync(logPath, "utf8"), /runtimeBackend=v8/);

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: path.join(tmpRoot, "reports"),
  },
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const defaultPuertsOutputDir = path.join(tmpRoot, "default-puerts-evidence");
const defaultPuertsResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", fakeApp,
  "--output-dir", defaultPuertsOutputDir,
], {
  cwd: root,
  encoding: "utf8",
  env: createDefaultPuertsBackendEnv(defaultPuertsReportDir),
});
assert.equal(defaultPuertsResult.status, 0, defaultPuertsResult.stderr || defaultPuertsResult.stdout);
const defaultPuertsEvidence = readJsonFrom(path.join(defaultPuertsOutputDir, "windows.json"));
assert.equal(defaultPuertsEvidence.v8Sdk.includeDir, puertsIncludeDir);
assert.equal(defaultPuertsEvidence.v8Sdk.libDir, puertsWindowsLibDir);
assert.deepEqual(defaultPuertsEvidence.v8Sdk.libs, ["wee8"]);
assert.equal(defaultPuertsEvidence.v8Sdk.provider, "puerts-backend-v8");
assert.match(defaultPuertsEvidence.buildCommand, /v8_backend_root=/);

const badApp = path.join(tmpRoot, "fake-windows-target-missing-smoke.cjs");
fs.writeFileSync(badApp, fakeWindowsTargetMissingSmokeSource(), "utf8");
const badResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--launch-command", process.execPath,
  "--launch-arg", badApp,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--output-dir", path.join(tmpRoot, "bad-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(badResult.status, 0, "runner must fail when target log has no TS dispatch smoke.");
assert.match(`${badResult.stdout}\n${badResult.stderr}`, /TS dispatch smoke|windows_v8_evidence_collection_failed/i);

const missingArtifactProject = path.join(tmpRoot, "missing-windows-v8-project");
fs.mkdirSync(path.join(missingArtifactProject, "build", "windows-embedded-js"), { recursive: true });
const missingArtifactResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", missingArtifactProject,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", windowsLibDir,
  "--v8-libs", "v8.dll.lib",
  "--output-dir", path.join(tmpRoot, "missing-artifact-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
const missingArtifactOutput = `${missingArtifactResult.stdout}\n${missingArtifactResult.stderr}`;
assert.notEqual(missingArtifactResult.status, 0, "runner must fail when Windows V8 runtime artifact is missing.");
assert.match(missingArtifactOutput, /Windows V8 采集诊断/);
assert.match(missingArtifactOutput, /runtime artifact=缺失/);
assert.match(missingArtifactOutput, /launch command=缺失/);
assert.match(missingArtifactOutput, /JSBRADGE_V8_INCLUDE_DIR/);
assert.match(missingArtifactOutput, /JSBRADGE_V8_WINDOWS_LIB_DIR/);
assert.match(missingArtifactOutput, /collect:native-v8-windows-target-evidence/);

console.log("原生 V8 Windows 目标证据 runner 回归门禁通过。");

function fakeWindowsTargetSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
const logIndex = args.indexOf("--log-file");
if (logIndex === -1 || !/windows-v8-godot\\.log$/.test(args[logIndex + 1] || "")) {
  console.error("missing explicit Godot --log-file");
  process.exit(23);
}
console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
console.log("[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok");
`;
}

function fakeWindowsTargetMissingSmokeSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
const logIndex = args.indexOf("--log-file");
if (logIndex === -1 || !/windows-v8-godot\\.log$/.test(args[logIndex + 1] || "")) {
  console.error("missing explicit Godot --log-file");
  process.exit(23);
}
console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled");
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

function writePeFixture(file, machine) {
  const buffer = Buffer.alloc(128);
  buffer.write("MZ", 0, "ascii");
  buffer.writeUInt32LE(0x40, 0x3c);
  buffer.write("PE\0\0", 0x40, "ascii");
  buffer.writeUInt16LE(machine, 0x44);
  fs.writeFileSync(file, buffer);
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

function writePuertsBackendBootstrapReport(reportDir, backendRoot) {
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "puerts-v8-backend-bootstrap.json"), `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: "tests/native-v8-windows-target-evidence-runner-regression.cjs",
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
