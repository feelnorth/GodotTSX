#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const reportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

main();

function main() {
  const generate = childProcess.spawnSync(process.execPath, [generator], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (generate.stdout) process.stdout.write(generate.stdout);
  if (generate.stderr) process.stderr.write(generate.stderr);
  if (generate.error) throw generate.error;
  if (generate.status !== 0) {
    console.error("Final commercial closure is not ready: final acceptance report generation failed.");
    process.exit(generate.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(reportJsonPath, "utf8"));
  const readiness = report.computedFinalClosureReadiness || {};
  const conclusion = report.conclusion || {};
  const blockingEvidence = readiness.blockingEvidence || [];
  const finalBlockers = conclusion.finalBlockers || [];
  const finalClosed = conclusion.finalFullPlatformCommercialClosed === true;
  const evidenceReady = readiness.finalCommercialEvidenceReady === true;
  const claimConsistent = readiness.claimConsistency && readiness.claimConsistency.consistent === true;

  if (finalClosed && evidenceReady && claimConsistent) {
    console.log("Final commercial closure is ready.");
    process.exit(0);
  }

  console.error("Final commercial closure is not ready.");
  console.error(`- finalFullPlatformCommercialClosed=${finalClosed}`);
  console.error(`- finalCommercialEvidenceReady=${evidenceReady}`);
  console.error(`- claimConsistency=${claimConsistent}`);
  console.error(`- blockingEvidence=${blockingEvidence.join(",") || "none"}`);
  console.error(`- finalBlockers=${finalBlockers.join(",") || "none"}`);
  process.exit(1);
}
