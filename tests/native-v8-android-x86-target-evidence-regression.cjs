#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE,
} = require("../tools/commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const collector = path.join(root, "tools", "native-v8-target-evidence", "collect-evidence.cjs");
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");

assert.match(
  packageJson.scripts["test:native-v8-target-evidence"],
  /native-v8-android-x86-target-evidence-regression\.cjs/,
  "Android x86_64 V8 evidence regression must be part of the native V8 target gate.",
);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-android-x86-"));
const includeDir = path.join(tmpRoot, "v8", "include");
const androidX64LibDir = path.join(tmpRoot, "v8", "android", "x64");
const outputDir = path.join(tmpRoot, "evidence");
const reportDir = path.join(tmpRoot, "reports");
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(androidX64LibDir, { recursive: true });
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* v8 */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "v8-inspector.h"), "/* v8 inspector */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* libplatform */\n", "utf8");
writeArElfFixture(path.join(androidX64LibDir, "libv8_monolith.a"), 0x3e);

const runtimeArtifact = path.join(tmpRoot, "libjsbradge_runtime.so");
writeElfFixture(runtimeArtifact, 0x3e);
const apk = path.join(tmpRoot, "JsBradge.apk");
writeZipFixture(apk, {
  "lib/x86_64/libjsbradge_runtime.so": fs.readFileSync(runtimeArtifact),
});

const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const startupLog = path.join(tmpRoot, "android-v8-startup.log");
fs.writeFileSync(startupLog, `${startupSummaryLine}\n${tsSmokeLine}\n${EXPECTED_TYPED_BINDING_SMOKE_LOG_LINE}\n`, "utf8");

const collectResult = childProcess.spawnSync(process.execPath, [
  collector,
  "--platform", "android",
  "--artifact", runtimeArtifact,
  "--apk", apk,
  "--apk-runtime-entry", "lib/x86_64/libjsbradge_runtime.so",
  "--startup-log", startupLog,
  "--v8-include-dir", includeDir,
  "--v8-lib-dir", androidX64LibDir,
  "--v8-libs", "v8_monolith",
  "--target-architecture", "x86_64",
  "--target-device-serial", "127.0.0.1:16384",
  "--target-device-primary-abi", "x86_64",
  "--target-device-abi-list", "x86_64,arm64-v8a,x86,armeabi-v7a,armeabi",
  "--target-device-native-bridge", "libnb.so",
  "--build-command", "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/x64 v8_libs=v8_monolith",
  "--output-dir", outputDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(collectResult.status, 0, collectResult.stderr || collectResult.stdout);

const evidence = JSON.parse(fs.readFileSync(path.join(outputDir, "android.json"), "utf8"));
assert.equal(evidence.platform, "android");
assert.equal(evidence.v8Sdk.targetArchitecture, "x86_64");
assert.equal(evidence.v8Sdk.libDir, androidX64LibDir);
assert.equal(evidence.artifact.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");
assert.equal(evidence.apkRuntimeEntry.sha256, sha256File(runtimeArtifact));
assert.equal(evidence.apkRuntimeEntry.matchesRuntimeArtifact, true);
assert.equal(evidence.targetDevice.primaryAbi, "x86_64");
assert.equal(evidence.targetDevice.abiList, "x86_64,arm64-v8a,x86,armeabi-v7a,armeabi");
assert.equal(evidence.targetDevice.nativeBridge, "libnb.so");

const validateResult = childProcess.spawnSync(process.execPath, [validator, outputDir], {
  cwd: root,
  encoding: "utf8",
  env: {
    ...process.env,
    JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: reportDir,
  },
});
assert.equal(validateResult.status, 0, validateResult.stderr || validateResult.stdout);
const report = JSON.parse(fs.readFileSync(path.join(reportDir, "native-v8-target-evidence-report.json"), "utf8"));
assert.equal(report.platforms.android.closed, true);
assert.equal(report.platforms.android.v8Sdk.targetArchitecture, "x86_64");
assert.equal(report.platforms.android.apkRuntimeEntry.path, "lib/x86_64/libjsbradge_runtime.so");
assert.equal(report.platforms.android.targetDevice.primaryAbi, "x86_64");

console.log("Android x86_64 V8 target evidence regression passed.");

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
