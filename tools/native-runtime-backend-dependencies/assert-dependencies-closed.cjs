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
    console.error("原生运行时后端依赖未闭合：依赖扫描失败。");
    process.exit(scan.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const closed = report.finalCommercialDependencyClosed === true;
  const missing = report.blockingMissingEngines || [];
  if (closed) {
    console.log("原生运行时后端依赖已闭合。");
    process.exit(0);
  }

  console.error("原生运行时后端依赖未闭合。");
  console.error(`- 阻塞缺失引擎=${missing.join(",") || "无"}`);
  for (const engine of missing) {
    const item = report.engines && report.engines[engine];
    if (!item) continue;
    console.error(`- ${engine}.dependencyStatus=${item.dependencyStatus}`);
  }
  process.exit(1);
}
