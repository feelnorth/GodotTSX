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
const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
const templateJsonPath = "docs/project/native-v8-target-evidence-template.json";
const templateMarkdownPath = "docs/project/native-v8-target-evidence.md";
const reportJsonPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";
const reportMarkdownPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.md";

assert.equal(
  packageJson.scripts["validate:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:native-v8-target-evidence"],
  "node tools/native-v8-target-evidence/validate-evidence.cjs --template-check && node tests/native-v8-target-evidence-regression.cjs && node tests/native-v8-target-evidence-collector-regression.cjs && node tests/native-v8-windows-target-evidence-runner-regression.cjs && node tests/native-v8-android-device-evidence-runner-regression.cjs && node tests/native-v8-target-evidence-strict-regression.cjs",
);
assert.ok(fs.existsSync(validator), "native V8 target evidence validator must exist.");
assert.ok(fs.existsSync(path.join(root, templateJsonPath)), "native V8 target evidence JSON template must exist.");
assert.ok(fs.existsSync(path.join(root, templateMarkdownPath)), "native V8 target evidence documentation must exist.");
const templateMarkdown = fs.readFileSync(path.join(root, templateMarkdownPath), "utf8");
assert.match(templateMarkdown, /v8Sdk\.targetArchitecture/);
assert.match(templateMarkdown, /--target-architecture/);
assert.match(templateMarkdown, /x64/);
assert.match(templateMarkdown, /arm64-v8a/);

const template = readJson(templateJsonPath);
assert.equal(template.schemaVersion, 1);
assert.equal(template.templateOnly, true);
assert.deepEqual(template.platformsRequiredForV8Closure, ["windows", "android"]);
assert.ok(template.requiredFields.includes("v8Sdk.includeDir"));
assert.ok(template.requiredFields.includes("v8Sdk.targetArchitecture"));
assert.ok(template.requiredFields.includes("startupDiagnostics.runtimeBackend.engine"));

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-target-evidence-"));
const v8IncludeDir = path.join(tmpRoot, "v8", "include");
const windowsV8LibDir = path.join(tmpRoot, "v8", "win64", "lib");
const androidV8LibDir = path.join(tmpRoot, "v8", "android", "arm64-v8a");
fs.mkdirSync(v8IncludeDir, { recursive: true });
fs.mkdirSync(windowsV8LibDir, { recursive: true });
fs.mkdirSync(androidV8LibDir, { recursive: true });
fs.writeFileSync(path.join(v8IncludeDir, "v8.h"), "/* v8 header */\n", "utf8");
fs.writeFileSync(path.join(v8IncludeDir, "libplatform.h"), "/* libplatform header */\n", "utf8");
writeCoffArchiveFixture(path.join(windowsV8LibDir, "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(androidV8LibDir, "libv8_monolith.a"), 0xb7);

const windowsArtifactPath = path.join(tmpRoot, "jsbradge_runtime.dll");
writePeFixture(windowsArtifactPath, 0x8664);
const windowsArtifactSha256 = sha256File(windowsArtifactPath);
const androidArtifactPath = path.join(tmpRoot, "libjsbradge_runtime.so");
writeElfFixture(androidArtifactPath, 0xb7);
const androidArtifactSha256 = sha256File(androidArtifactPath);
const startupLogPath = path.join(tmpRoot, "jsbradge-v8-startup.log");
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js v8=enabled";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
fs.writeFileSync(startupLogPath, `target launch\n${startupSummaryLine}\n${tsSmokeLine}\n`, "utf8");

const evidenceDir = path.join(tmpRoot, "valid");
fs.mkdirSync(evidenceDir);
writeJson(path.join(evidenceDir, "windows.json"), v8Evidence({
  platform: "windows",
  artifactKind: "gdextension-dynamic-library",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
  artifactPath: windowsArtifactPath,
  artifactSha256: windowsArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: windowsV8LibDir,
  v8Libs: ["v8.dll.lib"],
  targetArchitecture: "x64",
}));
writeJson(path.join(evidenceDir, "android.json"), v8Evidence({
  platform: "android",
  artifactKind: "gdextension-shared-object",
  buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
  artifactPath: androidArtifactPath,
  artifactSha256: androidArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  v8IncludeDir,
  v8LibDir: androidV8LibDir,
  v8Libs: ["v8_monolith"],
  targetArchitecture: "arm64-v8a",
}));

const validResult = runValidator([evidenceDir]);
assert.equal(validResult.status, 0, validResult.stderr || validResult.stdout);
const report = readJson(reportJsonPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-v8-target-evidence/validate-evidence.cjs");
assert.equal(report.finalV8TargetEvidenceClosed, true);
assert.equal(report.platforms.windows.closed, true);
assert.equal(report.platforms.android.closed, true);
assert.equal(report.platforms.windows.startupDiagnostics.runtimeBackend.engine, "v8");
assert.equal(report.platforms.windows.v8Sdk.targetArchitecture, "x64");
assert.equal(report.platforms.windows.sourceAudit.collectedBy, "tools/native-v8-target-evidence/collect-evidence.cjs");
assert.equal(report.platforms.windows.sourceAudit.artifactSha256, windowsArtifactSha256);
assert.equal(report.platforms.windows.sourceAudit.startupLogSha256, sha256File(startupLogPath));
assert.equal(report.platforms.android.tsDispatchSmoke.ok, true);
assert.equal(report.platforms.android.v8Sdk.targetArchitecture, "arm64-v8a");

const markdown = fs.readFileSync(path.join(root, reportMarkdownPath), "utf8");
assert.match(markdown, /# V8 目标运行证据包校验报告/);
assert.match(markdown, /Windows/);
assert.match(markdown, /Android/);
assert.match(markdown, /runtimeBackend=v8/);
assert.match(markdown, /targetArchitecture=x64/);
assert.match(markdown, /targetArchitecture=arm64-v8a/);
assert.doesNotMatch(markdown, /templateOnly.*已闭合|quickjs-ng.*已闭合/);

assertRejected("template evidence cannot close V8 validation", { ...v8Evidence({ platform: "windows", artifactKind: "gdextension-dynamic-library", buildCommand: "x", artifactPath: windowsArtifactPath, artifactSha256: windowsArtifactSha256, startupLogPath, startupSummaryLine, v8IncludeDir, v8LibDir: windowsV8LibDir, v8Libs: ["v8.dll.lib"], targetArchitecture: "x64" }), templateOnly: true });
assertRejected("V8 startup must use v8 engine", mutateValid({ startupDiagnostics: { launchMode: "target-launch", runtimeBackend: { engine: "quickjs-ng", runtimeKind: "embedded-js" } } }));
assertRejected("V8 SDK include dir must exist", mutateValid({ v8Sdk: { includeDir: path.join(tmpRoot, "missing"), libDir: windowsV8LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } }));
assertRejected("V8 SDK headers are required", (() => {
  const badInclude = path.join(tmpRoot, "bad-include");
  fs.mkdirSync(badInclude);
  return mutateValid({ v8Sdk: { includeDir: badInclude, libDir: windowsV8LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Windows V8 evidence must reject x86 SDK libraries", (() => {
  const x86LibDir = path.join(tmpRoot, "v8", "win32", "libs");
  fs.mkdirSync(x86LibDir, { recursive: true });
  writeCoffArchiveFixture(path.join(x86LibDir, "v8.dll.lib"), 0x14c);
  return mutateValid({ v8Sdk: { includeDir: v8IncludeDir, libDir: x86LibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Windows V8 evidence must reject non x64 SDK libraries", (() => {
  const invalidWindowsLibDir = path.join(tmpRoot, "v8-invalid", "win64", "lib");
  fs.mkdirSync(invalidWindowsLibDir, { recursive: true });
  fs.writeFileSync(path.join(invalidWindowsLibDir, "v8.dll.lib"), "not-a-coff-archive\n", "utf8");
  return mutateValid({ v8Sdk: { includeDir: v8IncludeDir, libDir: invalidWindowsLibDir, libs: ["v8.dll.lib"], targetArchitecture: "x64" } });
})());
assertRejected("Android V8 evidence must reject non arm64 SDK libraries", (() => {
  const androidX86LibDir = path.join(tmpRoot, "v8", "android", "x86");
  fs.mkdirSync(androidX86LibDir, { recursive: true });
  fs.writeFileSync(path.join(androidX86LibDir, "libv8_monolith.a"), "fixture android x86 v8 lib\n", "utf8");
  return {
    ...v8Evidence({
      platform: "android",
      artifactKind: "gdextension-shared-object",
      buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
      artifactPath: androidArtifactPath,
      artifactSha256: androidArtifactSha256,
      startupLogPath,
      startupSummaryLine,
      v8IncludeDir,
      v8LibDir: androidX86LibDir,
      v8Libs: ["v8_monolith"],
      targetArchitecture: "arm64-v8a",
    }),
  };
})());
assertRejected("Windows V8 evidence must reject x86 artifact", (() => {
  const x86ArtifactPath = path.join(tmpRoot, "jsbradge_runtime_x86.dll");
  writePeFixture(x86ArtifactPath, 0x14c);
  return mutateValid({ artifact: { path: x86ArtifactPath, sha256: sha256File(x86ArtifactPath) } });
})());
assertRejected("Android V8 evidence must reject non arm64 artifact", (() => {
  const androidX86ArtifactPath = path.join(tmpRoot, "libjsbradge_runtime_x86.so");
  writeElfFixture(androidX86ArtifactPath, 0x03);
  return v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidX86ArtifactPath,
    artifactSha256: sha256File(androidX86ArtifactPath),
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: androidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "arm64-v8a",
  });
})());
assertRejected("Android V8 SDK must reject non arm64 library archive", (() => {
  const invalidAndroidV8LibDir = path.join(tmpRoot, "android-invalid-sdk", "android", "arm64-v8a");
  fs.mkdirSync(invalidAndroidV8LibDir, { recursive: true });
  fs.writeFileSync(path.join(invalidAndroidV8LibDir, "libv8_monolith.a"), "not-an-arm64-ar-archive\n", "utf8");
  return v8Evidence({
    platform: "android",
    artifactKind: "gdextension-shared-object",
    buildCommand: "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release v8_include_dir=/v8/include v8_lib_dir=/v8/lib v8_libs=v8_monolith",
    artifactPath: androidArtifactPath,
    artifactSha256: androidArtifactSha256,
    startupLogPath,
    startupSummaryLine,
    v8IncludeDir,
    v8LibDir: invalidAndroidV8LibDir,
    v8Libs: ["v8_monolith"],
    targetArchitecture: "arm64-v8a",
  });
})());
assertRejected("V8 artifact hash is required", mutateValid({ artifact: { path: windowsArtifactPath, sha256: "" } }));
assertRejected("V8 TS dispatch smoke is required", mutateValid({ tsDispatchSmoke: { ok: false, event: "", observedTsHandler: "" } }));
assertRejected("V8 TS dispatch smoke must be basketball handler", mutateValid({ tsDispatchSmoke: { ok: true, event: "ui-click", observedTsHandler: "OtherController.onClick" } }));
assertRejected("V8 startup log must include summary line", mutateValid({ logEvidence: { startupLogPath, summaryLine: "[jsbradge-startup-summary] runtimeBackend=v8 missing" } }));
assertRejected("V8 startup log must include basketball TS smoke", (() => {
  const missingSmokeLogPath = path.join(tmpRoot, "jsbradge-v8-missing-smoke.log");
  fs.writeFileSync(missingSmokeLogPath, `${startupSummaryLine}\n`, "utf8");
  return mutateValid({ logEvidence: { startupLogPath: missingSmokeLogPath, summaryLine: startupSummaryLine } });
})());
assertRejected("V8 source audit is required", (() => {
  const candidate = mutateValid({});
  delete candidate.sourceAudit;
  return candidate;
})());
assertRejected("V8 source audit startup log hash must match", mutateValid({
  sourceAudit: sourceAudit({
    collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
    artifactPath: windowsArtifactPath,
    startupLogPath,
    startupLogSha256: "0".repeat(64),
  }),
}));
assertRejected("V8 source audit collector command must match expected collector path", mutateValid({
  sourceAudit: {
    ...sourceAudit({
      collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
      artifactPath: windowsArtifactPath,
      startupLogPath,
    }),
    collectorCommand: "node tools/fake-native-v8-target-evidence/collect-evidence.cjs",
  },
}));

const templateResult = runValidator(["--template-check"]);
assert.equal(templateResult.status, 0, templateResult.stderr || templateResult.stdout);
const templateReport = readJson(reportJsonPath);
assert.equal(templateReport.finalV8TargetEvidenceClosed, false);
assert.equal(templateReport.platforms.windows.closed, false);
assert.equal(templateReport.platforms.android.closed, false);

console.log("Native V8 target evidence regression passed.");

function v8Evidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    buildCommand: options.buildCommand,
    v8Sdk: {
      includeDir: options.v8IncludeDir,
      libDir: options.v8LibDir,
      libs: options.v8Libs,
      targetArchitecture: options.targetArchitecture,
    },
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
      },
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    sourceAudit: sourceAudit({
      collector: "tools/native-v8-target-evidence/collect-evidence.cjs",
      artifactPath: options.artifactPath,
      startupLogPath: options.startupLogPath,
    }),
  };
}

function sourceAudit(options) {
  return {
    schemaVersion: 1,
    collectedBy: options.collector,
    collectedAt: "2026-06-09T00:00:00.000Z",
    collectorCommand: `node ${options.collector}`,
    artifactSha256: sha256File(options.artifactPath),
    startupLogSha256: options.startupLogSha256 || sha256File(options.startupLogPath),
    startupLogBytes: fs.statSync(options.startupLogPath).size,
  };
}

function mutateValid(patch) {
  return {
    ...v8Evidence({
      platform: "windows",
      artifactKind: "gdextension-dynamic-library",
      buildCommand: "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release v8_include_dir=C:\\v8\\include v8_lib_dir=C:\\v8\\lib v8_libs=v8_monolith",
      artifactPath: windowsArtifactPath,
      artifactSha256: windowsArtifactSha256,
      startupLogPath,
      startupSummaryLine,
      v8IncludeDir,
      v8LibDir: windowsV8LibDir,
      v8Libs: ["v8.dll.lib"],
      targetArchitecture: "x64",
    }),
    ...patch,
  };
}

function assertRejected(label, candidate) {
  const invalidPath = path.join(tmpRoot, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
  writeJson(invalidPath, candidate);
  const result = runValidator([invalidPath]);
  assert.notEqual(result.status, 0, label);
  assert.match(`${result.stdout}\n${result.stderr}`, /Native V8 target evidence validation failed/, label);
}

function runValidator(args) {
  return childProcess.spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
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
