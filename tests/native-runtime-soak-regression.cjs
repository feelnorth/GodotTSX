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
assert.match(runnerSource, /JSBRADGE_SOAK_DISPATCH_COUNT/);
assert.match(runnerSource, /JSBRADGE_SOAK_SAMPLE_INTERVAL/);
assert.match(runnerSource, /JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/);
assert.match(runnerSource, /JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES/);
assert.match(runnerSource, /JSBRADGE_SOAK_MIN_SAMPLES/);
assert.match(runnerSource, /writeNativeTypedBindingSoakPerformanceReport/);
assert.match(runnerSource, /native-typed-binding-soak-performance\/report-writer\.cjs/);
assert.doesNotMatch(runnerSource, /native-papi-performance|writeNativePapiPerformanceReport/);

assert.ok(fs.existsSync(headlessPath), "Godot native runtime soak validation script is missing.");
const headlessSource = fs.readFileSync(headlessPath, "utf8");
assert.match(headlessSource, /SOAK_DISPATCH_COUNT\s*:=\s*2000/);
assert.match(headlessSource, /SOAK_SAMPLE_INTERVAL\s*:=\s*100/);
assert.match(headlessSource, /_env_int\("JSBRADGE_SOAK_DISPATCH_COUNT"/);
assert.match(headlessSource, /_env_float\("JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS"/);
assert.match(headlessSource, /OS\.get_environment\(name\)/);
assert.match(headlessSource, /runtime_soak_avg_dispatch_budget_exceeded/);
assert.match(headlessSource, /runtime_soak_peak_memory_budget_exceeded/);
assert.match(headlessSource, /runtime_soak_sample_budget_invalid/);
assert.match(headlessSource, /dispatchDurationMs/);
assert.match(headlessSource, /runtime_soak_memory_trend_missing/);
assert.match(headlessSource, /runtime_soak_memory_peak_regressed/);
assert.match(headlessSource, /runtime_soak_validation_passed/);
assert.match(headlessSource, /dispatcherBackend/);
assert.match(headlessSource, /dispatcherBackend=%s/);
assert.match(headlessSource, /dispatcher_backend\s*!=\s*"native-typed-binding"/);
assert.match(headlessSource, /stressItems/);
assert.match(headlessSource, /get_runtime_stability_report/);

assert.match(tsSource, /stressItems/);
assert.match(tsSource, /stressChecksum/);
assert.match(tsSource, /stressHistory/);

assert.match(workflowDoc, /test:godot-native-runtime-soak/);
assert.match(workflowDoc, /JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/);
assert.match(workflowDoc, /JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES/);
assert.match(workflowDoc, /跨时间窗口内存趋势/);
assert.match(auditDoc, /test:godot-native-runtime-soak/);
assert.match(auditDoc, /JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/);
assert.match(auditDoc, /真实项目负载压测/);
assert.match(boundaryGenerator, /test:godot-native-runtime-soak/);
assert.match(boundaryGenerator, /JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/);
assert.match(boundaryGenerator, /跨时间窗口内存趋势/);

console.log("Native runtime soak regression passed.");
