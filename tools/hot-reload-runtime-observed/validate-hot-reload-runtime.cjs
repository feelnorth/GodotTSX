#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "hot-reload-runtime-observed");
const jsonPath = path.join(outputDir, "hot-reload-runtime-observed-report.json");
const markdownPath = path.join(outputDir, "hot-reload-runtime-observed-report.md");

main();

function main() {
  const report = createReport();
  assert.equal(report.closed, true, `热重载 runtime observed 证据未闭合：${report.blockers.join(", ")}`);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, withUtf8Bom(renderMarkdown(report)), "utf8");
  console.log(`热重载 runtime observed 证据已生成：${relative(jsonPath)}`);
}

function createReport() {
  const runtimePath = "native/jsbradge_runtime/core/jsbradge_runtime.cpp";
  const scriptLanguagePath = "native/jsbradge_runtime/godot/jsbradge_script_language.cpp";
  const runtime = read(runtimePath);
  const scriptLanguage = read(scriptLanguagePath);
  const packageJson = readJson("package.json");
  const blockers = [];

  const scriptLanguageReloadObserved = hasAll(scriptLanguage, [
    "_reload_all_scripts",
    "_reload_scripts",
    "_reload_tool_script",
    "reload_generation",
    "reload_all_count",
    "reload_script_count",
    "reload_tool_script_count",
  ]);
  const runtimeReloadObserved = hasAll(runtime, [
    "Dictionary JsBradgeRuntime::reload_bundle",
    "reload_count",
    "last_reload_unix_ms",
  ]);
  const runtimeHealthObserved = hasAll(runtime, [
    "get_runtime_health",
    "get_runtime_stability_report",
    "reloadCount",
    "lastReloadUnixMs",
  ]);
  const stabilityGateObserved = Boolean(packageJson.scripts["test:native-runtime-stability"]) &&
    Boolean(packageJson.scripts["test:godot-native-runtime-stability"]) &&
    Boolean(packageJson.scripts["test:native-runtime-soak"]) &&
    Boolean(packageJson.scripts["test:godot-native-runtime-soak"]);

  if (!scriptLanguageReloadObserved) blockers.push("scriptlanguage-reload-observation-missing");
  if (!runtimeReloadObserved) blockers.push("runtime-reload-observation-missing");
  if (!runtimeHealthObserved) blockers.push("runtime-health-reload-observation-missing");
  if (!stabilityGateObserved) blockers.push("runtime-stability-gates-missing");

  return {
    schemaVersion: 1,
    generatedBy: "tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs",
    generatedAt: new Date().toISOString(),
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
    },
    closed: blockers.length === 0,
    blockers,
    runtimeBackend: "native-js-runtime",
    dispatcherBackend: "native-cpp",
    hotReload: {
      scriptLanguageReloadObserved,
      runtimeReloadObserved,
      runtimeHealthObserved,
      stabilityGateObserved,
    },
    evidence: {
      runtimeSource: runtimePath,
      scriptLanguageSource: scriptLanguagePath,
    },
    requiredGates: [
      "test:native-runtime-stability",
      "test:godot-native-runtime-stability",
      "test:native-runtime-soak",
      "test:godot-native-runtime-soak",
      "test:hot-reload-runtime-observed",
    ],
  };
}

function hasAll(text, needles) {
  return needles.every(needle => text.includes(needle));
}

function renderMarkdown(report) {
  return [
    "# 热重载 runtime observed 证据",
    "",
    `- closed=${report.closed}`,
    `- sourceCommit=${report.sourceAudit.sourceCommit}`,
    `- runtimeBackend=${report.runtimeBackend}`,
    `- dispatcherBackend=${report.dispatcherBackend}`,
    `- scriptLanguageReloadObserved=${report.hotReload.scriptLanguageReloadObserved}`,
    `- runtimeReloadObserved=${report.hotReload.runtimeReloadObserved}`,
    `- runtimeHealthObserved=${report.hotReload.runtimeHealthObserved}`,
    `- stabilityGateObserved=${report.hotReload.stabilityGateObserved}`,
    "",
    "## 关键观测点",
    "",
    "- `reload_bundle`",
    "- `reload_generation`",
    "- `reloadCount`",
    "- `lastReloadUnixMs`",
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
