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

assert.equal(
  packageJson.scripts["collect:native-v8-windows-target-evidence"],
  "node tools/native-v8-target-evidence/collect-windows-target-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "Windows V8 target evidence runner must exist.");

const tmpBase = path.join(root, ".generated-checks", "native-v8-windows-target-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "windows-v8-project");
const app = path.join(project, "build", "windows-embedded-js", "JsBradge.exe");
const runtimeArtifact = path.join(project, "build", "windows-embedded-js", "jsbradge_runtime.dll");
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const windowsLibDir = path.join(sdkRoot, "win64", "lib");
const outputDir = path.join(tmpRoot, "evidence");
const fakeApp = path.join(tmpRoot, "fake-windows-target.cjs");

fs.mkdirSync(path.dirname(app), { recursive: true });
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(windowsLibDir, { recursive: true });
fs.writeFileSync(app, "windows app fixture\n", "utf8");
writePeFixture(runtimeArtifact, 0x8664);
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsLibDir, "v8.dll.lib"), 0x8664);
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

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "windows");
assert.equal(evidence.artifact.path, runtimeArtifact);
assert.equal(evidence.artifact.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(evidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(evidence.tsDispatchSmoke.ok, true);
assert.equal(evidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(evidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(evidence.v8Sdk.targetArchitecture, "x64");
assert.match(fs.readFileSync(logPath, "utf8"), /runtimeBackend=v8/);

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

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

console.log("Native V8 Windows target evidence runner regression passed.");

function fakeWindowsTargetSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled");
console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
`;
}

function fakeWindowsTargetMissingSmokeSource() {
  return `#!/usr/bin/env node
"use strict";
console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled");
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
