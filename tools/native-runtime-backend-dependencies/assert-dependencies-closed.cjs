#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const scanner = path.join(root, "tools", "native-runtime-backend-dependencies", "scan-native-runtime-backend-dependencies.cjs");
const outputDir = process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR
  ? path.resolve(process.env.JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR)
  : path.join(root, ".generated-checks", "native-runtime-backend-dependencies");
const reportPath = path.join(outputDir, "native-runtime-backend-dependencies.json");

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
    console.error("Native runtime backend dependencies are not closed: dependency scan failed.");
    process.exit(scan.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const closed = report.finalCommercialDependencyClosed === true;
  const missing = report.blockingMissingEngines || [];
  if (closed) {
    console.log("Native runtime backend dependencies are closed.");
    process.exit(0);
  }

  console.error("Native runtime backend dependencies are not closed.");
  console.error(`- blockingMissingEngines=${missing.join(",") || "none"}`);
  for (const engine of missing) {
    const item = report.engines && report.engines[engine];
    if (!item) continue;
    console.error(`- ${engine}.dependencyStatus=${item.dependencyStatus}`);
  }
  process.exit(1);
}
