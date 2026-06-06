#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");
const reportPath = path.join(root, ".generated-checks", "native-target-platform-evidence", "native-target-platform-evidence-report.json");

main();

function main() {
  const args = process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR
    ? [validator, process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR]
    : [validator, "--template-check"];
  const result = childProcess.spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error("Native target platform evidence is not closed: evidence validation failed.");
    process.exit(result.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const closed = report.finalNativeTargetEvidenceClosed === true;
  const blocking = Object.entries(report.platforms || {})
    .filter(([, platform]) => !platform.closed)
    .map(([platform]) => platform);
  if (closed) {
    console.log("Native target platform evidence is closed.");
    process.exit(0);
  }

  console.error("Native target platform evidence is not closed.");
  console.error(`- blockingPlatforms=${blocking.join(",") || "none"}`);
  process.exit(1);
}
