#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const currentHead = gitHead();
const packageJson = readJson("package.json");
const strictGate = path.join(root, "tools", "native-v8-target-evidence", "assert-evidence-closed.cjs");

assert.equal(
  packageJson.scripts["validate:native-v8-target-evidence-closed"],
  "node tools/native-v8-target-evidence/assert-evidence-closed.cjs",
);
assert.ok(fs.existsSync(strictGate), "native V8 target strict evidence gate must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-strict-"));
const emptyEvidenceDir = path.join(tmpRoot, "empty-evidence");
const strictReportDir = path.join(tmpRoot, "strict-reports");
fs.mkdirSync(emptyEvidenceDir, { recursive: true });

const currentResult = runStrictGate({
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: emptyEvidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: strictReportDir,
});
assert.notEqual(currentResult.status, 0, "strict V8 target evidence gate must fail without Windows/Android evidence.");
const currentOutput = `${currentResult.stdout}\n${currentResult.stderr}`;
assert.doesNotMatch(currentOutput, /Native V8 target evidence is not closed/i);
assert.match(currentOutput, /V8/);
assert.match(currentOutput, /windows/);
assert.match(currentOutput, /android/);

const evidenceDir = path.join(tmpRoot, "evidence");
const includeDir = path.join(tmpRoot, "v8", "include");
const windowsLibDir = path.join(tmpRoot, "v8", "win64", "lib");
const androidLibDir = path.join(tmpRoot, "v8", "android", "x86_64");
fs.mkdirSync(evidenceDir, { recursive: true });
fs.mkdirSync(includeDir, { recursive: true });
fs.mkdirSync(windowsLibDir, { recursive: true });
fs.mkdirSync(androidLibDir, { recursive: true });
fs.writeFileSync(path.join(includeDir, "v8.h"), "/* v8 */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "libplatform.h"), "/* libplatform */\n", "utf8");
fs.writeFileSync(path.join(includeDir, "v8-inspector.h"), "/* v8 inspector */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsLibDir, "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(androidLibDir, "libv8_monolith.a"), 0x3e);

const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
const typedBindingSmokeLine = "[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok";
const startupLogPath = path.join(tmpRoot, "v8-startup.log");
const startupSummaryLineWithDispatcher = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled";
fs.writeFileSync(startupLogPath, `${startupSummaryLineWithDispatcher}\n${tsSmokeLine}\n${typedBindingSmokeLine}\n`, "utf8");
const windowsArtifactPath = path.join(tmpRoot, "jsbradge_runtime.dll");
writePeFixture(windowsArtifactPath, 0x8664);
const windowsArtifactSha256 = sha256File(windowsArtifactPath);
const androidArtifactPath = path.join(tmpRoot, "libjsbradge_runtime.so");
writeElfFixture(androidArtifactPath, 0x3e);
const androidArtifactSha256 = sha256File(androidArtifactPath);
const androidApkPath = path.join(tmpRoot, "JsBradge.apk");
writeZipFixture(androidApkPath, {
  "lib/x86_64/libjsbradge_runtime.so": fs.readFileSync(androidArtifactPath),
});

writeJson(path.join(evidenceDir, "windows.json"), evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\win64\\lib v8_libs=v8.dll.lib",
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  includeDir,
  libDir: windowsLibDir,
  libs: ["v8.dll.lib"],
  targetArchitecture: "x64",
  startupLogPath,
  startupSummaryLine: startupSummaryLineWithDispatcher,
}));
writeJson(path.join(evidenceDir, "android.json"), evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/x86_64 v8_libs=v8_monolith",
  artifactPath: androidArtifactPath,
  artifactSha256: androidArtifactSha256,
  includeDir,
  libDir: androidLibDir,
  libs: ["v8_monolith"],
  targetArchitecture: "x86_64",
  startupLogPath,
  startupSummaryLine: startupSummaryLineWithDispatcher,
  apkPath: androidApkPath,
}));

const closedResult = runStrictGate({
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR: evidenceDir,
  JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: strictReportDir,
});
assert.equal(closedResult.status, 0, closedResult.stderr || closedResult.stdout);
assert.match(closedResult.stdout, /V8/);

console.log("native V8 target strict evidence regression passed.");

function evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    buildCommand: options.buildCommand,
    v8Sdk: {
      includeDir: options.includeDir,
      libDir: options.libDir,
      libs: options.libs,
      targetArchitecture: options.targetArchitecture,
    },
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    ...(options.platform === "android" ? {
      apkRuntimeEntry: {
        apkPath: options.apkPath,
        apkSha256: sha256File(options.apkPath),
        apkBytes: fs.statSync(options.apkPath).size,
        path: "lib/x86_64/libjsbradge_runtime.so",
        sizeBytes: fs.statSync(options.artifactPath).size,
        sha256: sha256File(options.artifactPath),
        artifactSha256: options.artifactSha256,
        matchesRuntimeArtifact: true,
      },
      targetDevice: {
        serial: "fixture-device",
        primaryAbi: "x86_64",
        abiList: "x86_64,armeabi-v7a,armeabi",
        nativeBridge: "",
      },
    } : {}),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-typed-binding",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    typedBindingSmoke: {
      ok: true,
      dispatcherContract: "native-typed-binding",
      objectStore: "ok",
      target: "BasketballController",
      result: "ok",
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    sourceAudit: {
      schemaVersion: 1,
      collectedBy: "tools/native-v8-target-evidence/collect-evidence.cjs",
      collectedAt: "2026-06-09T00:00:00.000Z",
      collectorCommand: "node tools/native-v8-target-evidence/collect-evidence.cjs",
      artifactSha256: sha256File(options.artifactPath),
      startupLogSha256: sha256File(options.startupLogPath),
      startupLogBytes: fs.statSync(options.startupLogPath).size,
      sourceCommit: currentHead,
    },
  };
}

function runStrictGate(env) {
  return childProcess.spawnSync(process.execPath, [strictGate], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function gitHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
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
