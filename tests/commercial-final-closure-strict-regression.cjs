#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const strictGate = path.join(root, "tools", "commercial-final-acceptance-report", "assert-final-closure.cjs");

assert.equal(
  packageJson.scripts["validate:commercial-final-closure"],
  "node tools/commercial-final-acceptance-report/assert-final-closure.cjs",
);
assert.ok(fs.existsSync(strictGate), "commercial final strict closure gate must exist.");

const result = childProcess.spawnSync(process.execPath, [strictGate], {
  cwd: root,
  encoding: "utf8",
});

assert.notEqual(result.status, 0, "strict final closure gate must fail while final commercial closure is not ready.");
const output = `${result.stdout}\n${result.stderr}`;
assert.match(output, /Final commercial closure is not ready/);
assert.match(output, /current-baseline-manual-recheck/);
assert.match(output, /native-runtime-backend-implementation/);
assert.match(output, /native-v8-target-evidence/);
assert.match(output, /native-jsc-target-evidence/);
assert.match(output, /native-target-platform-evidence/);
assert.match(output, /ios-device-validation-required/);
assert.match(output, /macos-runner-validation-required/);

const report = readJson(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");
assert.equal(report.conclusion.finalFullPlatformCommercialClosed, false);
assert.equal(report.computedFinalClosureReadiness.finalCommercialEvidenceReady, false);

console.log("Commercial final strict closure regression passed.");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}
