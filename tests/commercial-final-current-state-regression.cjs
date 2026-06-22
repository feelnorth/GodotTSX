#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const runnerPath = path.join(root, "tests", "run-commercial-final-current-state.cjs");
const acceptanceIndex = fs.readFileSync(path.join(root, "docs", "project", "final-commercial-acceptance-index.md"), "utf8");

assert.equal(
  packageJson.scripts["test:commercial-final-current-state"],
  "npm run build && node tests/run-commercial-final-current-state.cjs",
  "package.json 必须提供提交后最终验收当前状态门禁。",
);
assert.equal(
  packageJson.scripts["test:commercial-final-current-state-regression"],
  "node tests/commercial-final-current-state-regression.cjs",
  "package.json 必须提供最终验收当前状态结构回归。",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-current-state-regression/,
  "商业总门禁必须覆盖最终验收当前状态结构回归。",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:scaffold/,
  "商业总门禁必须覆盖 Godot 工程基础 scaffold 校验，避免默认场景和 TS-first 工程口径退化。",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:godot-ts-commercial-dev-workflow/,
  "商业总门禁必须执行 Godot 编辑器 TS 挂载、调试、原生导出和稳定性工作流；最终报告中的当前基线闭合不能只引用未执行 gate。",
);
assert.ok(fs.existsSync(runnerPath), "最终验收当前状态 runner 必须存在。");

const runnerSource = fs.readFileSync(runnerPath, "utf8");
assert.match(runnerSource, /generate-commercial-final-acceptance-report\.cjs/);
assert.match(runnerSource, /generate-final-evidence-handoff\.cjs/);
assert.match(runnerSource, /git\(\["status", "--short"\]\)/);
assert.match(runnerSource, /commercial_final_current_state_requires_clean_worktree/);
assert.match(runnerSource, /git\(\["rev-parse", "HEAD"\]\)/);
assert.match(runnerSource, /report\.git\.commit/);
assert.match(runnerSource, /commercial_final_current_state_report_commit_stale/);
assert.match(runnerSource, /final-evidence-handoff\.json/);
assert.match(runnerSource, /handoff\.git\.commit/);
assert.match(runnerSource, /commercial_final_evidence_handoff_commit_stale/);
assert.match(runnerSource, /finalFullPlatformCommercialClosed/);
assert.match(runnerSource, /expectedFinalEvidenceBlockers/);
assert.match(runnerSource, /expectedCurrentScopeFinalClosed/);
assert.match(runnerSource, /report\.conclusion\.finalFullPlatformCommercialClosed, expectedCurrentScopeFinalClosed/);
assert.match(acceptanceIndex, /npm run test:commercial-final-current-state/);
assert.match(acceptanceIndex, /工作区干净/);
assert.match(acceptanceIndex, /git\.commit/);

console.log("Commercial final current state regression passed.");
