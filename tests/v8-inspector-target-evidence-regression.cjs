#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const reportPath = ".generated-checks/v8-inspector-target-evidence/v8-inspector-target-evidence-report.json";
const aggregateNativeV8ReportPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";

assert.equal(
  packageJson.scripts["generate:v8-inspector-target-evidence"],
  "npm run collect:native-v8-windows-target-evidence && node tools/v8-inspector-target-evidence/validate-evidence.cjs",
);
assert.equal(
  packageJson.scripts["test:v8-inspector-target-evidence"],
  "npm run generate:v8-inspector-target-evidence && node tests/v8-inspector-target-evidence-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-commercial-dev-workflow"],
  /npm run test:v8-inspector-target-evidence/,
  "Godot TS 商业开发工作流必须覆盖 V8 inspector 目标证据。",
);

assert.ok(fs.existsSync(path.join(root, "tools/v8-inspector-target-evidence/validate-evidence.cjs")));

const aggregateNativeV8ReportAbsolutePath = path.join(root, aggregateNativeV8ReportPath);
const previousAggregateNativeV8Report = fs.existsSync(aggregateNativeV8ReportAbsolutePath)
  ? fs.readFileSync(aggregateNativeV8ReportAbsolutePath, "utf8")
  : null;
const aggregateSentinel = {
  schemaVersion: 1,
  generatedBy: "tests/v8-inspector-target-evidence-regression.cjs",
  sentinel: "v8-inspector-must-not-overwrite-final-native-v8-aggregate-report",
};
writeJson(aggregateNativeV8ReportPath, aggregateSentinel);
try {
  const result = childProcess.spawnSync(process.execPath, [
    path.join(root, "tools", "v8-inspector-target-evidence", "validate-evidence.cjs"),
  ], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.deepEqual(
    readJson(aggregateNativeV8ReportPath),
    aggregateSentinel,
    "V8 inspector evidence must not overwrite the final native V8 aggregate report used by commercial closure boundaries.",
  );
} finally {
  restoreOptionalFile(aggregateNativeV8ReportAbsolutePath, previousAggregateNativeV8Report);
}

const scriptLanguageReportResult = childProcess.spawnSync(process.execPath, [
  path.join(root, "tools", "native-script-language-commercial-report", "generate-report.cjs"),
], {
  cwd: root,
  encoding: "utf8",
});
if (scriptLanguageReportResult.stdout) process.stdout.write(scriptLanguageReportResult.stdout);
if (scriptLanguageReportResult.stderr) process.stderr.write(scriptLanguageReportResult.stderr);
if (scriptLanguageReportResult.error) throw scriptLanguageReportResult.error;
assert.equal(scriptLanguageReportResult.status, 0, scriptLanguageReportResult.stderr || scriptLanguageReportResult.stdout);

const report = readJson(reportPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.closed, true);
assert.equal(report.runtimeBackend, "v8");
assert.equal(report.dispatcherBackend, "native-typed-binding");
assert.equal(report.inspector.enabled, true);
assert.equal(report.inspector.protocol, "v8-inspector");
assert.equal(report.inspector.debugHookSchema, "jsbradge-v8-inspector-debug-hook-v1");
assert.equal(report.sourceMap.enabled, true);
assert.equal(report.targetEvidence.windowsClosed, true);
assert.equal(report.targetEvidence.androidRequiredForFinalRelease, true);

const v8Source = readText("native/jsbradge_runtime/backends/v8/v8_runtime.cpp");
assert.match(v8Source, /descriptor\["inspector"\]/);
assert.match(v8Source, /descriptor\["sourceMap"\]/);
assert.match(v8Source, /v8_inspector::V8Inspector::create/);
assert.match(v8Source, /Debugger\.enable/);
assert.match(v8Source, /Debugger\.setBreakpointByUrl/);
assert.match(v8Source, /sourceMapResolved/);

const scriptLanguageReport = readJson(".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json");
assert.equal(scriptLanguageReport.godotJsParity.v8InspectorDebuggerTargetEvidence, "closed");
assert.ok(!scriptLanguageReport.remainingGaps.includes("godotjs-v8-inspector-debugger-target-evidence"));

console.log("V8 inspector 目标证据回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}

function writeJson(relativePath, value) {
  const absolutePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function restoreOptionalFile(absolutePath, content) {
  if (content === null) {
    fs.rmSync(absolutePath, { force: true });
    return;
  }
  fs.writeFileSync(absolutePath, content, "utf8");
}
