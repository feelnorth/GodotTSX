#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const runnerPath = path.join(root, "tests/run-godot-native-runtime-soak-validation.cjs");
const headlessPath = path.join(root, "godot-js-bridge-demo/tests/headless_native_runtime_soak_validation.gd");
const tsSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/scripts/ts/EditorCommercialRuntimeDemo.ts"),
  "utf8",
);
const workflowDoc = fs.readFileSync(
  path.join(root, "docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md"),
  "utf8",
);
const auditDoc = fs.readFileSync(
  path.join(root, "docs/project/godot-side-commercial-readiness-audit.md"),
  "utf8",
);
const boundaryGenerator = fs.readFileSync(
  path.join(root, "tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs"),
  "utf8",
);

assert.equal(
  packageJson.scripts["test:godot-native-runtime-soak"],
  "node tests/run-godot-native-runtime-soak-validation.cjs",
);
assert.match(packageJson.scripts["test:godot-ts-commercial-dev-workflow"], /test:godot-native-runtime-soak/);

assert.ok(fs.existsSync(runnerPath), "Godot native runtime soak runner is missing.");
const runnerSource = fs.readFileSync(runnerPath, "utf8");
assert.match(runnerSource, /headless_native_runtime_soak_validation\.gd/);
assert.match(runnerSource, /runtime_soak_validation_passed/);
assert.match(runnerSource, /timeout:\s*240000/);

assert.ok(fs.existsSync(headlessPath), "Godot native runtime soak validation script is missing.");
const headlessSource = fs.readFileSync(headlessPath, "utf8");
assert.match(headlessSource, /SOAK_DISPATCH_COUNT\s*:=\s*2000/);
assert.match(headlessSource, /SOAK_SAMPLE_INTERVAL\s*:=\s*100/);
assert.match(headlessSource, /runtime_soak_memory_trend_missing/);
assert.match(headlessSource, /runtime_soak_memory_peak_regressed/);
assert.match(headlessSource, /runtime_soak_validation_passed/);
assert.match(headlessSource, /stressItems/);
assert.match(headlessSource, /get_runtime_stability_report/);

assert.match(tsSource, /stressItems/);
assert.match(tsSource, /stressChecksum/);
assert.match(tsSource, /stressHistory/);

assert.match(workflowDoc, /test:godot-native-runtime-soak/);
assert.match(workflowDoc, /跨时间窗口内存趋势/);
assert.match(auditDoc, /test:godot-native-runtime-soak/);
assert.match(auditDoc, /真实项目负载压测/);
assert.match(boundaryGenerator, /test:godot-native-runtime-soak/);
assert.match(boundaryGenerator, /跨时间窗口内存趋势/);

console.log("Native runtime soak regression passed.");
