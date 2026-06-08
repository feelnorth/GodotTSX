#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const scanner = path.join(root, "tools", "native-runtime-backend-implementation", "scan-native-runtime-backend-implementation.cjs");
const outputDir = process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_NATIVE_RUNTIME_IMPLEMENTATION_REPORT_DIR)
  : path.join(root, ".generated-checks", "native-runtime-backend-implementation");
const reportPath = path.join(outputDir, "native-runtime-backend-implementation.json");

main();

function main() {
  const scan = childProcess.spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (scan.stdout) process.stdout.write(scan.stdout);
  if (scan.stderr) process.stderr.write(scan.stderr);
  if (scan.error) throw scan.error;
  if (scan.status !== 0) {
    console.error("Native runtime backend implementation is not closed: implementation scan failed.");
    process.exit(scan.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  if (report.finalCommercialImplementationClosed === true) {
    console.log("Native runtime backend implementation is closed.");
    process.exit(0);
  }

  const missing = report.blockingMissingEngines || [];
  console.error("Native runtime backend implementation is not closed.");
  console.error(`- blockingMissingEngines=${missing.join(",") || "none"}`);
  for (const engine of missing) {
    const item = report.engines && report.engines[engine];
    if (!item) continue;
    console.error(`- ${engine}.implementationStatus=${item.implementationStatus}`);
    const missingEvidence = Array.isArray(item.missingEvidence) ? item.missingEvidence.join(",") : "";
    if (missingEvidence) {
      console.error(`- ${engine}.missingEvidence=${missingEvidence}`);
    }
  }
  process.exit(1);
}
