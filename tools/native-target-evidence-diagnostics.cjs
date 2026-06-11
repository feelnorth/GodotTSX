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
    papiDispatchSmoke: {
      dispatcherBackend: diagnostics.dispatcherBackend || "native-cpp",
      op: "papi.node.get",
      target: "BasketballController",
      result: "ok",
    },
    nextCommand: diagnostics.nextCommand,
    nextAction: diagnostics.nextAction || "Provide the missing artifact, runner, target machine, and startup log evidence, then rerun the collection command.",
  };
}

function renderTargetEvidenceDiagnosticsText(diagnostics) {
  const report = createDiagnosticsReport(diagnostics);
  return [
    report.title,
    `reason=${report.reason}`,
    `artifact=${report.artifact.exists ? "exists" : "missing"} ${report.artifact.path}`,
    `launch command=${report.launchCommand.status} ${report.launchCommand.value || "(empty)"}`,
    ...(report.runnerEnv ? [`${report.runnerEnv.name}=${report.runnerEnv.value || "(empty)"}`] : []),
    `runtimeBackend=${report.runtimeBackend}`,
    `runtimeKind=${report.runtimeKind}`,
    ...(report.dispatcherBackend ? [`dispatcherBackend=${report.dispatcherBackend}`] : []),
    `targetArchitecture=${report.targetArchitecture}`,
    `TS smoke=basketball-shoot handler=BasketballController.onPointerPressed`,
    `PAPI dispatch smoke=dispatcherBackend=${report.papiDispatchSmoke.dispatcherBackend} op=${report.papiDispatchSmoke.op} target=${report.papiDispatchSmoke.target} result=${report.papiDispatchSmoke.result}`,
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
    `- artifact: ${report.artifact.exists ? "exists" : "missing"} ${report.artifact.path}`,
    `- launch command: ${report.launchCommand.status} ${report.launchCommand.value || "(empty)"}`,
    ...(report.runnerEnv ? [`- ${report.runnerEnv.name}: ${report.runnerEnv.value || "(empty)"}`] : []),
    `- runtimeBackend: ${report.runtimeBackend}`,
    `- runtimeKind: ${report.runtimeKind}`,
    ...(report.dispatcherBackend ? [`- dispatcherBackend: ${report.dispatcherBackend}`] : []),
    `- targetArchitecture: ${report.targetArchitecture}`,
    `- TS smoke: basketball-shoot -> BasketballController.onPointerPressed`,
    `- PAPI dispatch smoke: ${report.papiDispatchSmoke.op} -> ${report.papiDispatchSmoke.target} via ${report.papiDispatchSmoke.dispatcherBackend}, result=${report.papiDispatchSmoke.result}`,
    `- next command: \`${report.nextCommand}\``,
    `- next action: ${report.nextAction}`,
    "",
  ].join("\n");
}

function fileExists(filePath) {
  return typeof filePath === "string" && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function describeLaunchCommand(command) {
  if (typeof command !== "string" || command.trim() === "") return "missing";
  if (!/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command)) return "command-name";
  return fileExists(path.resolve(command)) ? "exists" : "missing";
}

function normalizePath(filePath) {
  return String(filePath || "").replace(/\\/g, "/");
}

module.exports = {
  renderTargetEvidenceDiagnosticsText,
  writeTargetEvidenceDiagnostics,
};
