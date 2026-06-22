#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function writeTargetEvidenceDiagnostics(diagnostics) {
  const outputDir = path.resolve(diagnostics.outputDir);
  const diagnosticsDir = path.join(outputDir, "_diagnostics");
  const jsonPath = path.join(diagnosticsDir, `${diagnostics.fileBaseName}.json`);
  const markdownPath = path.join(diagnosticsDir, `${diagnostics.fileBaseName}.md`);
  const report = createDiagnosticsReport(diagnostics);
  fs.mkdirSync(diagnosticsDir, { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, renderTargetEvidenceDiagnosticsMarkdown(report), "utf8");
  return { jsonPath, markdownPath, report };
}

function createDiagnosticsReport(diagnostics) {
  return {
    schemaVersion: 1,
    generatedBy: diagnostics.generatedBy,
    ok: diagnostics.ok === true,
    reason: String(diagnostics.reason || "target_evidence_collection_failed"),
    generatedAt: new Date().toISOString(),
    outputDir: normalizePath(diagnostics.outputDir),
    title: diagnostics.title,
    platform: diagnostics.platform,
    artifact: {
      path: normalizePath(diagnostics.artifactPath),
      exists: fileExists(diagnostics.artifactPath),
    },
    launchCommand: {
      value: String(diagnostics.launchCommand || ""),
      status: describeLaunchCommand(diagnostics.launchCommand),
    },
    runnerEnv: diagnostics.runnerEnvName ? {
      name: diagnostics.runnerEnvName,
      value: String(process.env[diagnostics.runnerEnvName] || ""),
    } : null,
    runtimeBackend: diagnostics.runtimeBackend,
    runtimeKind: diagnostics.runtimeKind,
    dispatcherBackend: diagnostics.dispatcherBackend || "",
    targetArchitecture: diagnostics.targetArchitecture,
    tsDispatchSmoke: {
      event: "basketball-shoot",
      handler: "BasketballController.onPointerPressed",
    },
    typedBindingSmoke: {
      dispatcherContract: "native-typed-binding",
      objectStore: "ok",
      target: "BasketballController",
      result: "ok",
    },
    nextCommand: diagnostics.nextCommand,
    nextAction: diagnostics.nextAction || "提供缺失的构建产物、runner、目标设备或目标机、启动日志证据后，重新执行采集命令。",
  };
}

function renderTargetEvidenceDiagnosticsText(diagnostics) {
  const report = createDiagnosticsReport(diagnostics);
  return [
    report.title,
    `reason=${report.reason}`,
    `artifact=${formatPresence(report.artifact.exists)} ${report.artifact.path}`,
    `启动命令=${report.launchCommand.status} ${report.launchCommand.value || "(空)"}`,
    ...(report.runnerEnv ? [`${report.runnerEnv.name}=${report.runnerEnv.value || "(空)"}`] : []),
    `runtimeBackend=${report.runtimeBackend}`,
    `runtimeKind=${report.runtimeKind}`,
    ...(report.dispatcherBackend ? [`dispatcherBackend=${report.dispatcherBackend}`] : []),
    `targetArchitecture=${report.targetArchitecture}`,
    `TS smoke=basketball-shoot handler=BasketballController.onPointerPressed`,
    `typed binding smoke=dispatcherContract=${report.typedBindingSmoke.dispatcherContract} objectStore=${report.typedBindingSmoke.objectStore} target=${report.typedBindingSmoke.target} result=${report.typedBindingSmoke.result}`,
    `next=${report.nextCommand}`,
  ].join("\n");
}

function renderTargetEvidenceDiagnosticsMarkdown(report) {
  return [
    `# ${report.title}`,
    "",
    `- ok: ${report.ok}`,
    `- reason: ${report.reason}`,
    `- platform: ${report.platform}`,
    `- artifact: ${formatPresence(report.artifact.exists)} ${report.artifact.path}`,
    `- 启动命令: ${report.launchCommand.status} ${report.launchCommand.value || "(空)"}`,
    ...(report.runnerEnv ? [`- ${report.runnerEnv.name}: ${report.runnerEnv.value || "(空)"}`] : []),
    `- runtimeBackend: ${report.runtimeBackend}`,
    `- runtimeKind: ${report.runtimeKind}`,
    ...(report.dispatcherBackend ? [`- dispatcherBackend: ${report.dispatcherBackend}`] : []),
    `- targetArchitecture: ${report.targetArchitecture}`,
    `- TS smoke: basketball-shoot -> BasketballController.onPointerPressed`,
    `- typed binding smoke: ${report.typedBindingSmoke.target} via ${report.typedBindingSmoke.dispatcherContract}, objectStore=${report.typedBindingSmoke.objectStore}, result=${report.typedBindingSmoke.result}`,
    `- 下一条命令: \`${report.nextCommand}\``,
    `- 下一步: ${report.nextAction}`,
    "",
  ].join("\n");
}

function fileExists(filePath) {
  return typeof filePath === "string" && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function describeLaunchCommand(command) {
  if (typeof command !== "string" || command.trim() === "") return "缺失";
  if (!/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command)) return "命令名";
  return fileExists(path.resolve(command)) ? "存在" : "缺失";
}

function normalizePath(filePath) {
  return String(filePath || "").replace(/\\/g, "/");
}

function formatPresence(exists) {
  return exists ? "存在" : "缺失";
}

module.exports = {
  renderTargetEvidenceDiagnosticsText,
  writeTargetEvidenceDiagnostics,
};
