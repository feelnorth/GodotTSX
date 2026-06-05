#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const basketballMigration = fs.readFileSync(
  path.join(root, "docs/project/puerts-basketball-godot-migration.md"),
  "utf8"
);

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

console.log("Project doc status regression passed.");
