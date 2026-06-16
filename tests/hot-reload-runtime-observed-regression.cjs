#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "hot-reload-runtime-observed", "validate-hot-reload-runtime.cjs");
const reportPath = ".generated-checks/hot-reload-runtime-observed/hot-reload-runtime-observed-report.json";
const markdownPath = ".generated-checks/hot-reload-runtime-observed/hot-reload-runtime-observed-report.md";

assert.equal(
  packageJson.scripts["generate:hot-reload-runtime-observed"],
  "node tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs",
);
assert.equal(
  packageJson.scripts["test:hot-reload-runtime-observed"],
  "node tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs && node tests/hot-reload-runtime-observed-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-commercial-dev-workflow"],
  /npm run test:hot-reload-runtime-observed/,
  "Godot TS 商业开发工作流必须覆盖热重载 runtime observed 证据。",
);
assert.ok(fs.existsSync(validator), "热重载 runtime observed 证据校验器必须存在。");

const result = childProcess.spawnSync(process.execPath, [validator], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);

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

assert.ok(fs.existsSync(path.join(root, reportPath)), "热重载 runtime observed JSON 报告必须存在。");
assert.ok(fs.existsSync(path.join(root, markdownPath)), "热重载 runtime observed Markdown 报告必须存在。");

const report = readJson(reportPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.closed, true);
assert.equal(report.runtimeBackend, "native-js-runtime");
assert.equal(report.dispatcherBackend, "native-cpp");
assert.equal(report.hotReload.scriptLanguageReloadObserved, true);
assert.equal(report.hotReload.runtimeReloadObserved, true);
assert.equal(report.hotReload.runtimeHealthObserved, true);
assert.equal(report.hotReload.stabilityGateObserved, true);
assert.ok(report.requiredGates.includes("test:godot-native-runtime-stability"));
assert.ok(report.requiredGates.includes("test:godot-native-runtime-soak"));

const runtimeSource = readText("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
assert.match(runtimeSource, /Dictionary JsBradgeRuntime::reload_bundle/);
assert.match(runtimeSource, /reload_count/);
assert.match(runtimeSource, /last_reload_unix_ms/);
assert.match(runtimeSource, /get_runtime_stability_report/);

const scriptLanguageSource = readText("native/jsbradge_runtime/godot/jsbradge_script_language.cpp");
assert.match(scriptLanguageSource, /_reload_all_scripts/);
assert.match(scriptLanguageSource, /_reload_scripts/);
assert.match(scriptLanguageSource, /_reload_tool_script/);
assert.match(scriptLanguageSource, /reload_generation/);

const scriptLanguageReport = readJson(".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json");
assert.equal(scriptLanguageReport.godotJsParity.hotReloadRuntimeObserved, "closed");
assert.ok(!scriptLanguageReport.remainingGaps.includes("godotjs-hot-reload-runtime-observed"));

const markdown = readText(markdownPath);
assert.match(markdown, /热重载 runtime observed 证据/);
assert.match(markdown, /reload_bundle/);
assert.match(markdown, /reload_generation/);
assert.doesNotMatch(markdown, /MVP|placeholder|stub/i);

console.log("热重载 runtime observed 回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
