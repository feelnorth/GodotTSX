#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const diagnosticsReport = fs.readFileSync(
  path.join(root, "tools", "commercial-diagnostics", "write-diagnostics-report.cjs"),
  "utf8",
);
assert.match(diagnosticsReport, /normalizeStartupSummary/);
assert.match(diagnosticsReport, /normalizeDiagnosticError/);
assert.match(diagnosticsReport, /启动摘要/);
assert.doesNotMatch(diagnosticsReport, /杩愯|閿欒|�/);

const matrix = fs.readFileSync(path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"), "utf8");
assert.match(matrix, /Android \| 内嵌 JS 引擎导出 \| 已通过 APK 导出与真机运行验收/);
assert.match(matrix, /商业启动诊断/);
assert.match(matrix, /最终商业闭合：未闭合/);

const manual = fs.readFileSync(path.join(root, "docs", "project", "ts-development-manual-acceptance.md"), "utf8");
assert.match(manual, /## 11\. 启动日志验收/);
assert.match(manual, /wechat-jsvm/);
assert.match(manual, /douyin-jsvm/);
assert.match(manual, /quickjs-ng/);
assert.match(manual, /不得声明“完整最终商业级全平台闭合”/);

const wechatValidator = fs.readFileSync(path.join(root, "tests", "validate-wechat-minigame-package.cjs"), "utf8");
const douyinValidator = fs.readFileSync(path.join(root, "tests", "validate-douyin-minigame-package.cjs"), "utf8");
assert.match(wechatValidator, /wechat-jsvm/);
assert.match(douyinValidator, /douyin-jsvm/);
assert.match(wechatValidator, /jsbradge-startup-summary/);
assert.match(douyinValidator, /jsbradge-startup-summary/);

console.log("Commercial startup diagnostics acceptance passed.");
