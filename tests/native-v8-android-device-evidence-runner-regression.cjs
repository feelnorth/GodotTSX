#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runner = path.join(root, "tools", "native-v8-target-evidence", "collect-android-device-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");

assert.equal(
  packageJson.scripts["collect:native-v8-android-device-evidence"],
  "node tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
);
assert.ok(fs.existsSync(runner), "Android V8 device evidence runner must exist.");

const tmpBase = path.join(root, ".generated-checks", "native-v8-android-device-runner-fixtures");
fs.mkdirSync(tmpBase, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(tmpBase, "case-"));
const project = path.join(tmpRoot, "android-v8-project");
const apk = path.join(project, "build", "android-embedded-js", "JsBradge.apk");
const runtimeArtifact = path.join(project, "addons", "jsbradge_runtime", "bin", "android", "release", "arm64", "libjsbradge_runtime.so");
const sdkRoot = path.join(tmpRoot, "v8");
const includeDir = path.join(sdkRoot, "include");
const androidLibDir = path.join(sdkRoot, "android", "arm64-v8a");
const outputDir = path.join(tmpRoot, "evidence");
const fakeAdb = path.join(tmpRoot, "fake-adb.cjs");

fs.mkdirSync(path.dirname(apk), { recursive: true });
fs.mkdirSync(path.dirname(runtimeArtifact), { recursive: true });
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(androidLibDir, { recursive: true });
fs.writeFileSync(apk, "apk fixture\n", "utf8");
writeElfFixture(runtimeArtifact, 0xb7);
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* fixture v8.h */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* fixture libplatform.h */\n", "utf8");
writeArElfFixture(path.join(androidLibDir, "libv8_monolith.a"), 0xb7);
fs.writeFileSync(fakeAdb, fakeAdbSource(), "utf8");

const result = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", fakeAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", outputDir,
  "--package", "org.godotengine.jsbradge",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(result.status, 0, result.stderr || result.stdout);

const evidencePath = path.join(outputDir, "android.json");
const logPath = path.join(outputDir, "logs", "android-v8-startup.log");
assert.ok(fs.existsSync(evidencePath), "runner must write android V8 evidence.");
assert.ok(fs.existsSync(logPath), "runner must persist captured startup log.");

const evidence = readJsonFrom(evidencePath);
assert.equal(evidence.platform, "android");
assert.equal(evidence.artifact.path, runtimeArtifact);
assert.equal(evidence.artifact.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(evidence.startupDiagnostics.runtimeBackend.runtimeKind, "embedded-js");
assert.equal(evidence.tsDispatchSmoke.ok, true);
assert.equal(evidence.tsDispatchSmoke.event, "basketball-shoot");
assert.equal(evidence.tsDispatchSmoke.observedTsHandler, "BasketballController.onPointerPressed");
assert.equal(evidence.v8Sdk.targetArchitecture, "arm64-v8a");
assert.match(fs.readFileSync(logPath, "utf8"), /runtimeBackend=v8/);

const validationResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(validationResult.status, 0, validationResult.stderr || validationResult.stdout);

const noDeviceAdb = path.join(tmpRoot, "fake-adb-no-device.cjs");
fs.writeFileSync(noDeviceAdb, fakeAdbNoDeviceSource(), "utf8");
const noDeviceResult = childProcess.spawnSync(process.execPath, [
  runner,
  "--project", project,
  "--adb", process.execPath,
  "--adb-arg", noDeviceAdb,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidLibDir,
  "--v8-libs", "v8_monolith",
  "--output-dir", path.join(tmpRoot, "no-device-evidence"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(noDeviceResult.status, 0, "runner must fail when adb has no target device.");
assert.match(`${noDeviceResult.stdout}\n${noDeviceResult.stderr}`, /no_authorized_android_device/);
assert.match(`${noDeviceResult.stdout}\n${noDeviceResult.stderr}`, /ADB 状态=no-devices/);
assert.match(`${noDeviceResult.stdout}\n${noDeviceResult.stderr}`, /授权设备=无/);
assert.match(`${noDeviceResult.stdout}\n${noDeviceResult.stderr}`, /建议=连接 Android 设备/);

console.log("Native V8 Android device evidence runner regression passed.");

function fakeAdbSource() {
  return `#!/usr/bin/env node
"use strict";
const args = process.argv.slice(2);
if (args[0] === "devices") {
  console.log("List of devices attached\\nfixture-device\\tdevice\\n");
  process.exit(0);
}
if (args[0] === "-s") {
  args.splice(0, 2);
}
if (args[0] === "install" && args[1] === "-r") {
  console.log("Success");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-c") {
  process.exit(0);
}
if (args[0] === "shell" && args[1] === "monkey") {
  console.log("Events injected: 1");
  process.exit(0);
}
if (args[0] === "logcat" && args[1] === "-d") {
  console.log("[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled");
  console.log("[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed");
  process.exit(0);
}
console.error("unexpected adb args: " + args.join(" "));
process.exit(2);
`;
}

function fakeAdbNoDeviceSource() {
  return `#!/usr/bin/env node
"use strict";
if (process.argv.slice(2)[0] === "devices") {
  console.log("List of devices attached\\n\\n");
  process.exit(0);
}
process.exit(2);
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
