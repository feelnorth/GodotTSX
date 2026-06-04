#!/usr/bin/env node
"use strict";

const fs = require("node:fs");

function inspectRuntimeSnapshot(snapshot) {
  const backend = snapshot.backend || {};
  const diagnostics = Array.isArray(snapshot.recentDiagnostics) ? snapshot.recentDiagnostics : [];
  return {
    ok: backend.kind === "native-embedded" && backend.engine === "quickjs-ng",
    backend: `${backend.kind || ""}/${backend.engine || ""}`,
    instanceCount: Number(snapshot.instanceCount || 0),
    diagnosticCount: diagnostics.length,
    hasDispatchResults: Array.isArray(snapshot.recentDispatchResults) && snapshot.recentDispatchResults.length > 0,
  };
}

function main(argv) {
  const file = argv[2];
  if (!file) throw new Error("snapshot json path is required");
  const report = inspectRuntimeSnapshot(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main(process.argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { inspectRuntimeSnapshot };
