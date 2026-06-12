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
  console.error("当前基线人工复核门禁失败：最终验收报告生成失败。");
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
  failures.push("manualAcceptanceChecklist 缺失。");
} else {
  for (const [id, platform] of expected) {
    const item = checklist.find(candidate => candidate && candidate.id === id);
    if (!item) {
      failures.push(`${id} 缺失。`);
      continue;
    }
    if (item.platform !== platform) failures.push(`${id}.platform 必须是 ${platform}。`);
    if (item.status !== "ready-for-recheck") failures.push(`${id}.status 必须是 ready-for-recheck。`);
    if (!item.packageOrArtifact) failures.push(`${id}.packageOrArtifact 缺失。`);
    if (!Array.isArray(item.steps) || item.steps.length < 3) failures.push(`${id}.steps 必须至少包含 3 个步骤。`);
    if (!Array.isArray(item.expectedSignals) || item.expectedSignals.length < 2) failures.push(`${id}.expectedSignals 必须至少包含 2 个信号。`);
    if (!Array.isArray(item.rejectIf) || item.rejectIf.length < 1) failures.push(`${id}.rejectIf 必须包含拒收标准。`);
  }
}

if (failures.length > 0) {
  console.error("当前基线人工复核证据未闭合。");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("当前基线人工复核证据已闭合。");
for (const [id] of expected) {
  console.log(`- ${id}=可复核`);
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少最终验收报告：${path.relative(root, filePath)}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
