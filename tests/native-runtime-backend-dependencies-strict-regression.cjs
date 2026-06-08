#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const strictGate = path.join(root, "tools", "native-runtime-backend-dependencies", "assert-dependencies-closed.cjs");

assert.equal(
  packageJson.scripts["validate:native-runtime-backend-dependencies-closed"],
  "node tools/native-runtime-backend-dependencies/assert-dependencies-closed.cjs",
);
assert.ok(fs.existsSync(strictGate), "native runtime backend strict dependency gate must exist.");

const currentResult = runStrictGate({});
assert.notEqual(currentResult.status, 0, "strict dependency gate must fail when V8/JSC dependencies are missing.");
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /Native runtime backend dependencies are not closed/);
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /v8/);
assert.match(`${currentResult.stdout}\n${currentResult.stderr}`, /javascriptcore/);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-native-deps-strict-"));
const externalRoot = path.join(tmpRoot, "external");
const reportDir = path.join(tmpRoot, "report");
fs.mkdirSync(path.join(externalRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(externalRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(externalRoot, "v8", "android", "arm64-v8a"), { recursive: true });
fs.writeFileSync(path.join(externalRoot, "v8", "include", "v8.h"), "/* v8 header */\n", "utf8");
fs.writeFileSync(path.join(externalRoot, "v8", "include", "libplatform.h"), "/* v8 libplatform header */\n", "utf8");
writeCoffArchiveFixture(path.join(externalRoot, "v8", "win64", "lib", "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(externalRoot, "v8", "android", "arm64-v8a", "libv8_monolith.a"), 0xb7);
fs.mkdirSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers"), { recursive: true });
fs.writeFileSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers", "JavaScriptCore.h"), "/* jsc header */\n", "utf8");
fs.writeFileSync(path.join(externalRoot, "JavaScriptCore.framework", "Headers", "JSContextRef.h"), "/* jsc context */\n", "utf8");
writeMachOFatFixture(path.join(externalRoot, "JavaScriptCore.framework", "JavaScriptCore"), [0x01000007, 0x0100000c]);

const closedResult = runStrictGate({
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: externalRoot,
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR: reportDir,
});
assert.equal(closedResult.status, 0, closedResult.stderr || closedResult.stdout);
assert.match(closedResult.stdout, /Native runtime backend dependencies are closed/);

const report = JSON.parse(fs.readFileSync(path.join(reportDir, "native-runtime-backend-dependencies.json"), "utf8"));
assert.equal(report.finalCommercialDependencyClosed, true);
assert.deepEqual(report.blockingMissingEngines, []);
assert.equal(report.engines.v8.commercialDependencyReady, true);
assert.equal(report.engines.javascriptcore.commercialDependencyReady, true);

console.log("Native runtime backend strict dependency regression passed.");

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

function writeMachOFatFixture(file, cpuTypes) {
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
  fs.writeFileSync(file, header);
}
