"use strict";

const fs = require("fs");
const path = require("path");

function writeCommercialDiagnosticsReport(report, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const safeName = String(report && report.name ? report.name : "commercial-diagnostics").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const jsonPath = path.join(outputDir, `${safeName}.json`);
  const markdownPath = path.join(outputDir, `${safeName}.md`);
  const normalizedReport = {
    ...(report || {}),
    startupSummary: normalizeStartupSummary(report && report.startupSummary),
    errors: Array.isArray(report && report.errors) ? report.errors.map(normalizeDiagnosticError) : [],
  };
  fs.writeFileSync(jsonPath, `${JSON.stringify(normalizedReport, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, renderMarkdown(normalizedReport), "utf8");
  return { jsonPath, markdownPath };
}

function normalizeStartupSummary(summary) {
  const source = summary && typeof summary === "object" ? summary : {};
  return {
    event: "jsbradge-startup-summary",
    schemaVersion: Number(source.schemaVersion || 1),
    status: source.status || "unknown",
    platform: source.platform || { id: "unknown", kind: "unknown" },
    runtimeBackend: source.runtimeBackend || { id: "unknown", kind: "unknown", engine: "unknown" },
    godot: source.godot || {},
    typescript: source.typescript || {},
    render: source.render || {},
    package: source.package || {},
    diagnostics: source.diagnostics || {},
  };
}

function normalizeDiagnosticError(error) {
  const source = error && typeof error === "object" ? error : { message: String(error) };
  return {
    code: source.code || source.errorCode || source.name || "error",
    phase: source.phase || "unknown",
    severity: source.severity || "error",
    message: source.message || "",
    detail: source.detail || source.details || {},
    platform: source.platform || "unknown",
    runtimeBackend: source.runtimeBackend || "unknown",
    timestamp: source.timestamp || new Date(0).toISOString(),
  };
}

function renderMarkdown(report) {
  const safeReport = report || {};
  const startup = normalizeStartupSummary(safeReport.startupSummary);
  const errors = Array.isArray(safeReport.errors) ? safeReport.errors : [];
  const traces = Array.isArray(safeReport.papiTraces) ? safeReport.papiTraces : [];
  const logs = Array.isArray(safeReport.logs) ? safeReport.logs : [];
  const lines = [
    `# ${safeReport.name || "commercial-diagnostics"}`,
    "",
    `sessionId: ${safeReport.sessionId || ""}`,
    "",
    "## 启动摘要",
    `- event: ${startup.event}`,
    `- status: ${startup.status}`,
    `- platform: ${startup.platform.id || "unknown"} (${startup.platform.kind || "unknown"})`,
    `- runtime: ${startup.runtimeBackend.engine || startup.runtimeBackend.id || "unknown"}`,
    "",
    "## 运行日志",
    ...orNone(logs.map(item => `- ${item.level || "info"} ${item.source || ""} ${item.event || ""}`)),
    "",
    "## 错误",
    ...orNone(errors.map(error => `- ${error.code || error.errorCode || error.name || "error"}: ${error.message || ""} [${error.phase || "unknown"}]`)),
    "",
    "## PAPI Trace",
    ...orNone(traces.map(trace => `- ${trace.ok ? "OK" : "FAIL"} ${trace.op || ""} ${trace.durationMs || 0}ms`)),
  ];
  return `${lines.join("\n")}\n`;
}

function orNone(items) {
  return items.length > 0 ? items : ["- none"];
}

module.exports = {
  writeCommercialDiagnosticsReport,
  renderMarkdown,
  normalizeStartupSummary,
  normalizeDiagnosticError,
};
