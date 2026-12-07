#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const extensionRoot = path.join(root, "native", "godottsx_benchmark_evidence");
const outputPath = path.join(
  extensionRoot,
  "bin",
  "windows",
  "release",
  "godottsx_benchmark_evidence.dll",
);

assert.equal(process.platform, "win32", "Benchmark evidence extension build requires Windows");
const result = childProcess.spawnSync(
  resolvePython(),
  [
    "-m",
    "SCons",
    "-C",
    extensionRoot,
    "platform=windows",
    "target=template_release",
    "arch=x86_64",
  ],
  {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, "Windows benchmark evidence extension build failed");
assert.equal(fs.statSync(outputPath).isFile(), true, `Evidence DLL missing: ${outputPath}`);
console.log(`Windows benchmark evidence extension built: ${outputPath}`);

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", "python.exe"),
    "python",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate === "python" || fs.existsSync(candidate)) return candidate;
  }
  throw new Error("Unable to locate Python with SCons for the evidence extension build");
}
