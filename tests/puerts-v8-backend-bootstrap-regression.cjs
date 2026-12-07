#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson(path.join(root, "package.json"));
const bootstrapTool = path.join(root, "tools", "native-runtime-backend-dependencies", "bootstrap-puerts-v8-backend.cjs");

assert.equal(
  packageJson.scripts["bootstrap:v8-backend"],
  "node tools/native-runtime-backend-dependencies/bootstrap-puerts-v8-backend.cjs",
);
assert.equal(
  packageJson.scripts["test:v8-backend-bootstrap"],
  "node tests/puerts-v8-backend-bootstrap-regression.cjs",
);
assert.ok(fs.existsSync(bootstrapTool), "Puerts V8 backend bootstrap tool must exist.");

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-puerts-v8-bootstrap-"));
const sourceRoot = path.join(tmpRoot, "source", "v8_13.6.233.17");
const cacheRoot = path.join(tmpRoot, "cache", "puerts-backend-v8");
const reportDir = path.join(tmpRoot, "reports");
createPuertsBackendFixture(sourceRoot);

const run = childProcess.spawnSync(process.execPath, [
  bootstrapTool,
  "--source-dir",
  sourceRoot,
  "--cache-root",
  cacheRoot,
  "--report-dir",
  reportDir,
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(run.status, 0, run.stderr || run.stdout);

const check = childProcess.spawnSync(process.execPath, [
  bootstrapTool,
  "--cache-root",
  cacheRoot,
  "--report-dir",
  reportDir,
  "--check",
], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(check.status, 0, check.stderr || check.stdout);

const installedRoot = path.join(cacheRoot, "v8_13.6.233.17");
const reportPath = path.join(reportDir, "puerts-v8-backend-bootstrap.json");
const markdownPath = path.join(reportDir, "puerts-v8-backend-bootstrap.md");
const powershellPath = path.join(reportDir, "puerts-v8-backend-env.ps1");
const report = readJson(reportPath);
const markdown = fs.readFileSync(markdownPath, "utf8");
const powershell = fs.readFileSync(powershellPath, "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-runtime-backend-dependencies/bootstrap-puerts-v8-backend.cjs");
assert.equal(report.provider, "puerts-backend-v8");
assert.equal(report.version, "13.6.233.17");
assert.equal(report.ready, true);
assert.equal(report.noManualIncludeLibRequired, true);
assert.equal(report.backendRoot, normalize(installedRoot));
assert.equal(report.environment.GODOTTSX_V8_BACKEND_ROOT, normalize(installedRoot));
assert.equal(report.environment.GODOTTSX_NATIVE_RUNTIME_DEPENDENCY_ROOTS, normalize(installedRoot));
assert.equal(report.requiredFilesMissing.length, 0);
assert.match(report.sourceUrl, /puerts\/backend-v8\/releases\/download\/V8_13\.6\.233\.17__260113/);
assert.deepEqual(report.sconsCommands, {
  windows: `python -m SCons -C native/godottsx_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root="${normalize(installedRoot)}"`,
  androidArm64: `python -m SCons -C native/godottsx_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_backend_root="${normalize(installedRoot)}"`,
  androidX64: `python -m SCons -C native/godottsx_runtime platform=android arch=x86_64 target=template_release runtime_variant=v8 v8_backend_root="${normalize(installedRoot)}"`,
});
assert.ok(report.evidence.headers.some(item => /Inc\/v8\.h$/.test(item.path)));
assert.ok(report.evidence.headers.some(item => /Inc\/v8-inspector\.h$/.test(item.path)));
assert.ok(report.evidence.headers.some(item => /Inc\/libplatform\/libplatform\.h$/.test(item.path)));
assert.ok(report.evidence.libraries.some(item => /Lib\/Win64\/wee8\.lib$/.test(item.path)));
assert.ok(report.evidence.libraries.some(item => /Lib\/Android\/arm64-v8a\/libwee8\.a$/.test(item.path)));
assert.ok(report.evidence.libraries.some(item => /Lib\/Android\/x64\/libwee8\.a$/.test(item.path)));

assert.match(markdown, /# Puerts backend-v8 引导报告/);
assert.match(markdown, /不是要求业务项目手工传 `v8_include_dir`/);
assert.match(markdown, /v8_backend_root/);
assert.match(powershell, /\$env:GODOTTSX_V8_BACKEND_ROOT/);
assert.match(powershell, /\$env:GODOTTSX_NATIVE_RUNTIME_DEPENDENCY_ROOTS/);
assert.match(powershell, /bootstrap:v8-backend/);
assert.match(powershell, /build:native-runtime-windows-release-v8/);

console.log("Puerts V8 backend bootstrap regression passed.");

function createPuertsBackendFixture(targetRoot) {
  fs.mkdirSync(path.join(targetRoot, "Inc", "libplatform"), { recursive: true });
  fs.mkdirSync(path.join(targetRoot, "Lib", "Win64"), { recursive: true });
  fs.mkdirSync(path.join(targetRoot, "Lib", "Android", "arm64-v8a"), { recursive: true });
  fs.mkdirSync(path.join(targetRoot, "Lib", "Android", "x64"), { recursive: true });
  fs.writeFileSync(path.join(targetRoot, "Inc", "v8.h"), "/* v8 */\n", "utf8");
  fs.writeFileSync(path.join(targetRoot, "Inc", "v8-inspector.h"), "/* inspector */\n", "utf8");
  fs.writeFileSync(path.join(targetRoot, "Inc", "libplatform", "libplatform.h"), "/* libplatform */\n", "utf8");
  writeCoffArchiveFixture(path.join(targetRoot, "Lib", "Win64", "wee8.lib"), 0x8664);
  writeArElfFixture(path.join(targetRoot, "Lib", "Android", "arm64-v8a", "libwee8.a"), 0xb7);
  writeArElfFixture(path.join(targetRoot, "Lib", "Android", "x64", "libwee8.a"), 0x3e);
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

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function normalize(value) {
  return value.replace(/\\/g, "/");
}
