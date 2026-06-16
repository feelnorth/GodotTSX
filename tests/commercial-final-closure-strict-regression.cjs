#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const strictGate = path.join(root, "tools", "commercial-final-acceptance-report", "assert-final-closure.cjs");

assert.equal(
  packageJson.scripts["validate:commercial-final-closure"],
  "node tools/commercial-final-acceptance-report/assert-final-closure.cjs",
);
assert.ok(fs.existsSync(strictGate), "最终商业严格闭合门禁必须存在。");

const result = childProcess.spawnSync(process.execPath, [strictGate], {
  cwd: root,
  encoding: "utf8",
});

assert.notEqual(result.status, 0, "最终商业闭合未就绪时，严格闭合门禁必须失败。");
const output = `${result.stdout}\n${result.stderr}`;
assert.match(output, /最终商业闭合尚未就绪/);
assert.doesNotMatch(output, /Final commercial closure is not ready/);
assert.doesNotMatch(output, createVisibleMojibakePattern());
assert.match(output, /current-baseline-manual-recheck/);
assert.match(output, /native-runtime-backend-implementation/);
assert.match(output, /native-v8-target-evidence/);
assert.match(output, /native-jsc-target-evidence/);
assert.match(output, /native-target-platform-evidence/);
assert.match(output, /ios-device-validation-required/);
assert.match(output, /macos-runner-validation-required/);
assert.match(output, /Puerts\/GodotJS 对比闭合=false/);
assert.match(output, /puerts-godotjs-final-comparison/);

const report = readJson(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");
assert.equal(report.conclusion.finalFullPlatformCommercialClosed, false);
assert.equal(report.computedFinalClosureReadiness.finalCommercialEvidenceReady, false);
assert.equal(report.puertsGodotJsComparison.closed, false);

console.log("最终商业严格闭合回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}
