#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const basketballMigration = fs.readFileSync(
  path.join(root, "docs/project/puerts-basketball-godot-migration.md"),
  "utf8",
);
const godotSideAudit = fs.readFileSync(
  path.join(root, "docs/project/godot-side-commercial-readiness-audit.md"),
  "utf8",
);
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
const projectDocDir = path.join(root, "docs", "project");
const mojibakePattern = /鍘|鐢|绋|閫|楠|闂|涓|乄|丄|乮|乵|銆|€|�/;

for (const entry of fs.readdirSync(projectDocDir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
  const relativePath = `docs/project/${entry.name}`;
  const content = fs.readFileSync(path.join(projectDocDir, entry.name), "utf8");
  assert.doesNotMatch(content, mojibakePattern, `${relativePath} must be readable Chinese, not mojibake.`);
}

for (const stalePhrase of [
  "final acceptance 尚未完整通过",
  "不能声明微信商业验收通过",
  "商业核心 API MVP",
  "TS Host MVP",
  "商业主干 MVP",
  "样板链路",
]) {
  assert.doesNotMatch(basketballMigration, new RegExp(stalePhrase), `Stale project doc phrase: ${stalePhrase}`);
}

assert.match(basketballMigration, /微信、抖音、Windows、Android 篮球人工验收已通过/);
assert.match(basketballMigration, /当前仍不声明 iOS\/macOS 或 V8\/JSC 后端闭合/);
assert.match(basketballMigration, /Puerts-like Godot 商业核心 API 基线/);
assert.match(basketballMigration, /Godot 编辑器 TS Host 商业基线/);

assert.match(godotSideAudit, /VM pause 调用栈/);
assert.match(godotSideAudit, /变量树来源标注/);
assert.match(godotSideAudit, /hitCondition 断点策略矩阵/);
assert.match(godotSideAudit, /QuickJS 原生 args\/locals 只读快照/);
assert.match(godotSideAudit, /quickjsVmDebugHook\.localVariables/);
assert.match(godotSideAudit, /nativeLocalsAvailable=true/);
assert.match(godotSideAudit, /args-and-locals-readonly-snapshot/);
assert.match(godotSideAudit, /watch-expression-readonly-evaluate/);
assert.match(godotSideAudit, /sideEffectsAllowed=false/);
assert.doesNotMatch(godotSideAudit, /nativeLocalsAvailable=false/);
assert.doesNotMatch(godotSideAudit, /quickjs-ng-debug-hook-does-not-expose-frame-locals/);
assert.doesNotMatch(godotSideAudit, /quickjs-native-locals-enumeration/);
assert.doesNotMatch(godotSideAudit, /QuickJS VM 源码行级暂停、源码行级单步和完整局部变量树已经完成/);
assert.doesNotMatch(godotSideAudit, /QuickJS VM 源码行级暂停、源码行级单步和完整局部变量树。/);
assert.doesNotMatch(readme, /窄业务命令 demo/);
assert.doesNotMatch(readme, /demo 已能/);
assert.match(readme, /商业化可用 SDK 工程/);

assert.doesNotMatch(
  godotSideAudit,
  /完整 QuickJS inspector 级调试器、V8 inspector 级协议能力和全后端调试一致性已经(?:完成|闭合)/,
);

console.log("Project doc status regression passed.");
