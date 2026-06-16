#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const validator = path.join(root, "tools", "editor-repl-runtime", "validate-editor-repl-runtime.cjs");
const reportPath = ".generated-checks/editor-repl-runtime/editor-repl-runtime-report.json";
const markdownPath = ".generated-checks/editor-repl-runtime/editor-repl-runtime-report.md";

assert.equal(
  packageJson.scripts["generate:editor-repl-runtime"],
  "node tools/editor-repl-runtime/validate-editor-repl-runtime.cjs",
);
assert.equal(
  packageJson.scripts["test:editor-repl-runtime"],
  "node tools/editor-repl-runtime/validate-editor-repl-runtime.cjs && node tests/editor-repl-runtime-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-commercial-dev-workflow"],
  /npm run test:editor-repl-runtime/,
  "Godot TS 商业开发工作流必须覆盖编辑器 REPL runtime 证据。",
);
assert.ok(fs.existsSync(validator), "编辑器 REPL runtime 证据校验器必须存在。");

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

assert.ok(fs.existsSync(path.join(root, reportPath)), "编辑器 REPL runtime JSON 报告必须存在。");
assert.ok(fs.existsSync(path.join(root, markdownPath)), "编辑器 REPL runtime Markdown 报告必须存在。");

const report = readJson(reportPath);
assert.equal(report.schemaVersion, 1);
assert.equal(report.closed, true);
assert.equal(report.runtimeBackend, "native-js-runtime");
assert.equal(report.dispatcherBackend, "native-cpp");
assert.equal(report.repl.mode, "editor-panel-readonly-runtime-repl");
assert.equal(report.repl.runtimeMethod, "evaluate_debug_expression");
assert.equal(report.repl.sideEffectsAllowed, false);
assert.equal(report.repl.panelProtocolFeature, "editor-repl-runtime-readonly-evaluate");
assert.ok(report.evidence.panelSource.includes("godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd"));
assert.ok(report.evidence.runtimeSource.includes("native/jsbradge_runtime/core/jsbradge_runtime.cpp"));
assert.ok(report.requiredGates.includes("test:godot-ts-debugger-editor-panel"));

const panel = readText("godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd");
assert.match(panel, /_on_repl_execute_pressed/);
assert.match(panel, /_execute_editor_repl/);
assert.match(panel, /editor-repl-runtime-readonly-evaluate/);
assert.match(panel, /evaluate_debug_expression/);

const runtimeSource = readText("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
assert.match(runtimeSource, /Dictionary JsBradgeRuntime::evaluate_debug_expression/);
assert.match(runtimeSource, /sideEffectsAllowed/);
assert.match(runtimeSource, /readOnly/);

const scriptLanguageReport = readJson(".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json");
assert.equal(scriptLanguageReport.godotJsParity.editorReplRuntime, "closed");
assert.ok(!scriptLanguageReport.remainingGaps.includes("godotjs-editor-repl-runtime"));

const markdown = readText(markdownPath);
assert.match(markdown, /编辑器 REPL runtime 证据/);
assert.match(markdown, /editor-repl-runtime-readonly-evaluate/);
assert.doesNotMatch(markdown, /MVP|placeholder|stub/i);

console.log("编辑器 REPL runtime 回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
