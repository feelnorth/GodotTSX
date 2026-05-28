"use strict";

const fs = require("fs");
const path = require("path");

function writeCommercialDiagnosticsReport(report, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const safeName = String(report && report.name ? report.name : "commercial-diagnostics").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const jsonPath = path.join(outputDir, `${safeName}.json`);
  const markdownPath = path.join(outputDir, `${safeName}.md`);
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(markdownPath, renderMarkdown(report), "utf8");
  return { jsonPath, markdownPath };
}

function renderMarkdown(report) {
  const safeReport = report || {};
  const errors = Array.isArray(safeReport.errors) ? safeReport.errors : [];
  const traces = Array.isArray(safeReport.papiTraces) ? safeReport.papiTraces : [];
  const logs = Array.isArray(safeReport.logs) ? safeReport.logs : [];
  const lines = [
    `# ${safeReport.name || "commercial-diagnostics"}`,
    "",
    `sessionId: ${safeReport.sessionId || ""}`,
    "",
    "## 运行日志",
    ...orNone(logs.map(item => `- ${item.level || "info"} ${item.source || ""} ${item.event || ""}`)),
    "",
    "## 错误",
    ...orNone(errors.map(error => `- ${error.errorCode || error.name || "error"}: ${error.message || ""}`)),
    "",
    "## PAPI Trace",
    ...orNone(traces.map(trace => `- ${trace.ok ? "OK" : "FAIL"} ${trace.op || ""} ${trace.durationMs || 0}ms`)),
  ];
  return `${lines.join("\n")}\n`;
}

function orNone(items) {
  return items.length > 0 ? items : ["- none"];
}

module.exports = { writeCommercialDiagnosticsReport, renderMarkdown };
