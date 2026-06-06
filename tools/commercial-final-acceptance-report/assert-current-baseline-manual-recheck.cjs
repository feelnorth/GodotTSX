#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const reportPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

const result = childProcess.spawnSync(process.execPath, [
  path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs"),
], {
  cwd: root,
  encoding: "utf8",
  env: process.env,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) {
  console.error("Current baseline manual recheck gate failed: final report generation failed.");
  process.exit(result.status ?? 1);
}

const report = readJson(reportPath);
const checklist = report.manualAcceptanceChecklist;
const expected = [
  ["wechat-basketball", "wechat"],
  ["douyin-basketball", "douyin"],
  ["windows-basketball", "windows"],
  ["android-device-apk", "android"],
];
const failures = [];

if (!Array.isArray(checklist)) {
  failures.push("manualAcceptanceChecklist is missing.");
} else {
  for (const [id, platform] of expected) {
    const item = checklist.find(candidate => candidate && candidate.id === id);
    if (!item) {
      failures.push(`${id} is missing.`);
      continue;
    }
    if (item.platform !== platform) failures.push(`${id}.platform must be ${platform}.`);
    if (item.status !== "ready-for-recheck") failures.push(`${id}.status must be ready-for-recheck.`);
    if (!item.packageOrArtifact) failures.push(`${id}.packageOrArtifact is missing.`);
    if (!Array.isArray(item.steps) || item.steps.length < 3) failures.push(`${id}.steps must include at least 3 steps.`);
    if (!Array.isArray(item.expectedSignals) || item.expectedSignals.length < 2) failures.push(`${id}.expectedSignals must include at least 2 signals.`);
    if (!Array.isArray(item.rejectIf) || item.rejectIf.length < 1) failures.push(`${id}.rejectIf must include rejection criteria.`);
  }
}

if (failures.length > 0) {
  console.error("Current baseline manual recheck evidence is not closed.");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Current baseline manual recheck evidence is closed.");
for (const [id] of expected) {
  console.log(`- ${id}=ready-for-recheck`);
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing final acceptance report: ${path.relative(root, filePath)}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
