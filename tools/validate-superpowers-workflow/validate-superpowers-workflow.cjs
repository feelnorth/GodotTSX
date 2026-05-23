#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const snapshotPath = path.join(root, "docs", "superpowers", "history", "2026-05-23-puerts-webgl-a-stage-snapshot.md");

const forbiddenCurrentFlowPatterns = [
  /ospec\s+verify/i,
  /ospec\s+archive/i,
  /ospec\s+index/i,
  /ospec\s+plugins/i,
  /OSpec\s+change/i,
  /changes[\\/]active/i,
  /\.ospec[\\/]/i,
  /新增能力必须通过\s+OSpec/i,
];

const activeFlowRoots = [
  "SKILL.md",
  "SKILL.index.json",
  "package.json",
  "for-ai",
  "docs/project",
  "godot-js-bridge-demo/README.md",
];

function main() {
  const failures = [];

  if (fs.existsSync(path.join(root, ".ospec"))) {
    failures.push("旧 OSpec 运行目录仍存在: .ospec");
  }
  if (fs.existsSync(path.join(root, "changes"))) {
    failures.push("旧 OSpec change 目录仍存在: changes");
  }
  if (!fs.existsSync(snapshotPath)) {
    failures.push(`缺少 Superpowers 历史快照: ${relative(snapshotPath)}`);
  } else {
    const snapshot = fs.readFileSync(snapshotPath, "utf8");
    for (const requiredText of [
      "Puerts Basketball A 阶段",
      "Gate 4",
      "godot-webgl-direct",
      "markerFallbackAccepted=false",
      "未完成事项",
    ]) {
      if (!snapshot.includes(requiredText)) {
        failures.push(`历史快照缺少关键内容: ${requiredText}`);
      }
    }
  }

  const skillPath = path.join(root, "SKILL.md");
  if (!fs.existsSync(skillPath)) {
    failures.push("缺少项目入口 SKILL.md");
  } else {
    const skill = fs.readFileSync(skillPath, "utf8");
    for (const requiredText of [
      "Superpowers",
      "默认直接在 `main`",
      "不再使用 OSpec",
      "godot-webgl-direct",
    ]) {
      if (!skill.includes(requiredText)) {
        failures.push(`SKILL.md 缺少 Superpowers 迁移要求: ${requiredText}`);
      }
    }
  }

  for (const filePath of collectActiveFlowFiles()) {
    const text = fs.readFileSync(filePath, "utf8");
    for (const pattern of forbiddenCurrentFlowPatterns) {
      if (pattern.test(text)) {
        failures.push(`${relative(filePath)} 仍包含旧流程指令: ${pattern}`);
      }
    }
  }

  assert.strictEqual(
    failures.length,
    0,
    `Superpowers workflow validation failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`,
  );

  console.log("Superpowers workflow validation passed.");
}

function collectActiveFlowFiles() {
  const files = [];
  for (const entry of activeFlowRoots) {
    const target = path.join(root, entry);
    if (!fs.existsSync(target)) {
      continue;
    }
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      collectFiles(target, files);
    } else {
      files.push(target);
    }
  }
  return files.filter((file) => {
    const normalized = file.replace(/\\/g, "/");
    return normalized.endsWith(".md") || normalized.endsWith(".json");
  });
}

function collectFiles(dir, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(entryPath, files);
    } else {
      files.push(entryPath);
    }
  }
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
};
