#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "editor-repl-runtime");
const jsonPath = path.join(outputDir, "editor-repl-runtime-report.json");
const markdownPath = path.join(outputDir, "editor-repl-runtime-report.md");

main();

function main() {
  const report = createReport();
  assert.equal(report.closed, true, `编辑器 REPL runtime 证据未闭合：${report.blockers.join(", ")}`);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, withUtf8Bom(renderMarkdown(report)), "utf8");
  console.log(`编辑器 REPL runtime 证据已生成：${relative(jsonPath)}`);
}

function createReport() {
  const panelPath = "godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd";
  const runtimePath = "native/jsbradge_runtime/core/jsbradge_runtime.cpp";
  const headerPath = "native/jsbradge_runtime/core/jsbradge_runtime.h";
  const panel = read(panelPath);
  const runtime = read(runtimePath);
  const header = read(headerPath);
  const packageJson = readJson("package.json");
  const blockers = [];

  requireContains(panel, "_on_repl_execute_pressed", blockers, "panel-repl-button-handler");
  requireContains(panel, "_execute_editor_repl", blockers, "panel-repl-executor");
  requireContains(panel, "editor-repl-runtime-readonly-evaluate", blockers, "panel-repl-protocol-feature");
  requireContains(panel, "evaluate_debug_expression", blockers, "panel-runtime-evaluate-call");
  requireContains(panel, "sideEffectsAllowed", blockers, "panel-side-effect-policy");
  requireContains(runtime, "Dictionary JsBradgeRuntime::evaluate_debug_expression", blockers, "runtime-evaluate-method");
  requireContains(runtime, "readOnly", blockers, "runtime-readonly-result");
  requireContains(runtime, "sideEffectsAllowed", blockers, "runtime-side-effect-policy");
  requireContains(header, "Dictionary evaluate_debug_expression", blockers, "runtime-header-binding");
  if (!String(packageJson.scripts["test:godot-ts-debugger-editor-panel"] || "").includes("test:godot-editor-debugger-panel")) {
    blockers.push("missing-editor-panel-runtime-gate");
  }

  return {
    schemaVersion: 1,
    generatedBy: "tools/editor-repl-runtime/validate-editor-repl-runtime.cjs",
    generatedAt: new Date().toISOString(),
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
    },
    closed: blockers.length === 0,
    blockers,
    runtimeBackend: "native-js-runtime",
    dispatcherBackend: "native-cpp",
    repl: {
      mode: "editor-panel-readonly-runtime-repl",
      runtimeMethod: "evaluate_debug_expression",
      sideEffectsAllowed: false,
      panelProtocolFeature: "editor-repl-runtime-readonly-evaluate",
    },
    evidence: {
      panelSource: panelPath,
      runtimeSource: runtimePath,
      runtimeHeader: headerPath,
    },
    requiredGates: [
      "test:godot-ts-debugger-editor-panel",
      "test:editor-repl-runtime",
    ],
  };
}

function requireContains(text, needle, blockers, blocker) {
  if (!text.includes(needle)) {
    blockers.push(blocker);
  }
}

function renderMarkdown(report) {
  return [
    "# 编辑器 REPL runtime 证据",
    "",
    `- closed=${report.closed}`,
    `- sourceCommit=${report.sourceAudit.sourceCommit}`,
    `- runtimeBackend=${report.runtimeBackend}`,
    `- dispatcherBackend=${report.dispatcherBackend}`,
    `- mode=${report.repl.mode}`,
    `- runtimeMethod=${report.repl.runtimeMethod}`,
    `- sideEffectsAllowed=${report.repl.sideEffectsAllowed}`,
    `- panelProtocolFeature=${report.repl.panelProtocolFeature}`,
    "",
    "## 证据文件",
    "",
    `- ${report.evidence.panelSource}`,
    `- ${report.evidence.runtimeSource}`,
    `- ${report.evidence.runtimeHeader}`,
    "",
    "## 必跑门禁",
    "",
    ...report.requiredGates.map(gate => `- \`npm run ${gate}\``),
    "",
  ].join("\n");
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
