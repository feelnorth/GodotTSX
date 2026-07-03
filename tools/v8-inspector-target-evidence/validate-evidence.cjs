#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "v8-inspector-target-evidence");
const jsonPath = path.join(outputDir, "v8-inspector-target-evidence-report.json");
const markdownPath = path.join(outputDir, "v8-inspector-target-evidence-report.md");
const nativeV8WindowsEvidenceReportDir = path.join(outputDir, "native-v8-windows-target-evidence");
const nativeV8WindowsEvidenceInput = path.join(root, ".generated-checks", "native-v8-target-evidence", "input", "windows.json");
const nativeV8WindowsEvidenceReportPath = path.join(
  nativeV8WindowsEvidenceReportDir,
  "native-v8-target-evidence-report.json",
);

main();

function main() {
  refreshNativeV8TargetEvidenceReport();
  const report = createReport();
  assert.equal(report.closed, true, `V8 inspector 目标证据未闭合：${report.blockers.join(", ")}`);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, withUtf8Bom(renderMarkdown(report)), "utf8");
  console.log(`V8 inspector 目标证据已生成：${relative(jsonPath)}`);
}

function createReport() {
  const sourcePath = "native/jsbradge_runtime/backends/v8/v8_runtime.cpp";
  const headerPath = "native/jsbradge_runtime/backends/v8/v8_runtime.h";
  const source = read(sourcePath);
  const header = read(headerPath);
  const targetReportPath = relative(nativeV8WindowsEvidenceReportPath);
  const targetReport = readJson(targetReportPath);
  const windowsTarget = targetReport.platforms && targetReport.platforms.windows
    ? targetReport.platforms.windows
    : {};
  const blockers = [];

  const inspectorImplemented = hasAll(source, [
    "#include <v8-inspector.h>",
    "v8_inspector::V8Inspector::create",
    "Debugger.enable",
    "Debugger.setBreakpointByUrl",
    "Debugger.paused",
    "Debugger.stepOver",
    "jsbradge-v8-inspector-debug-hook-v1",
    "descriptor[\"inspector\"]",
  ]) && hasAll(header, [
    "V8InspectorChannelBridge",
    "V8InspectorClientBridge",
    "ensure_debug_hook_session",
  ]);
  const sourceMapImplemented = hasAll(source, [
    "descriptor[\"sourceMap\"]",
    "sourceMapResolved",
    "x_jsbradgeLineMappings",
    "resolve_source_location_to_generated",
  ]);
  const windowsClosed = windowsTarget.closed === true &&
    windowsTarget.startupDiagnostics &&
    windowsTarget.startupDiagnostics.dispatcherBackend === "native-typed-binding" &&
    windowsTarget.startupDiagnostics.runtimeBackend &&
    windowsTarget.startupDiagnostics.runtimeBackend.engine === "v8" &&
    windowsTarget.sourceAudit &&
    windowsTarget.sourceAudit.sourceCommit === gitHead();

  if (!inspectorImplemented) blockers.push("v8-inspector-implementation-missing");
  if (!sourceMapImplemented) blockers.push("v8-source-map-implementation-missing");
  if (!windowsClosed) blockers.push("windows-v8-target-evidence-not-current-or-not-closed");

  return {
    schemaVersion: 1,
    generatedBy: "tools/v8-inspector-target-evidence/validate-evidence.cjs",
    generatedAt: new Date().toISOString(),
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
    },
    closed: blockers.length === 0,
    blockers,
    runtimeBackend: "v8",
    dispatcherBackend: "native-typed-binding",
    inspector: {
      enabled: inspectorImplemented,
      protocol: "v8-inspector",
      debugHookSchema: "jsbradge-v8-inspector-debug-hook-v1",
    },
    sourceMap: {
      enabled: sourceMapImplemented,
      mappingFormat: "x_jsbradgeLineMappings",
    },
    targetEvidence: {
      windowsClosed,
      androidRequiredForFinalRelease: true,
      nativeV8TargetEvidenceReport: targetReportPath,
    },
    evidence: {
      source: sourcePath,
      header: headerPath,
    },
  };
}

function refreshNativeV8TargetEvidenceReport() {
  const result = childProcess.spawnSync(process.execPath, [
    path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs"),
    nativeV8WindowsEvidenceInput,
  ], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_REPORT_DIR: nativeV8WindowsEvidenceReportDir,
    },
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function hasAll(text, needles) {
  return needles.every(needle => text.includes(needle));
}

function renderMarkdown(report) {
  return [
    "# V8 inspector 目标证据",
    "",
    `- closed=${report.closed}`,
    `- sourceCommit=${report.sourceAudit.sourceCommit}`,
    `- runtimeBackend=${report.runtimeBackend}`,
    `- dispatcherBackend=${report.dispatcherBackend}`,
    `- inspector.enabled=${report.inspector.enabled}`,
    `- inspector.protocol=${report.inspector.protocol}`,
    `- inspector.debugHookSchema=${report.inspector.debugHookSchema}`,
    `- sourceMap.enabled=${report.sourceMap.enabled}`,
    `- targetEvidence.windowsClosed=${report.targetEvidence.windowsClosed}`,
    `- targetEvidence.androidRequiredForFinalRelease=${report.targetEvidence.androidRequiredForFinalRelease}`,
    "",
    "该证据证明 V8 inspector 能力已在 Windows V8 target 上闭合；Android V8 仍必须由 `native-v8-target-evidence` 的 Android x86_64 目标证据独立闭合，不能由 Windows 证据替代。",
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
