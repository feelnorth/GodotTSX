#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const index = fs.readFileSync(path.join(root, "docs/project/final-commercial-acceptance-index.md"), "utf8");
const acceptance = fs.readFileSync(path.join(root, "docs/project/high-performance-runtime-commercial-acceptance.md"), "utf8");

const scripts = packageJson.scripts || {};
assert.ok(
  scripts["test:gdscript-runtime-convergence"],
  "package.json must expose test:gdscript-runtime-convergence",
);
assert.match(
  scripts["test:commercial"],
  /test:gdscript-runtime-convergence/,
  "test:commercial must include test:gdscript-runtime-convergence",
);

for (const required of [
  "test:commercial-gdscript-boundary",
  "test:basketball-business-ts-owned",
  "test:no-papi-hotpath-commercial-scenes",
  "test:web-commercial-gdscript-free-runtime",
  "test:gdscript-runtime-convergence",
]) {
  assert.ok(
    index.includes(required) || acceptance.includes(required),
    `docs must mention ${required}`,
  );
}

for (const required of [
  "发布场景业务逻辑不写 GDScript",
  "GDScript 仅允许作为测试、工具、编辑器插件或非发布辅助脚本",
  "篮球输入、蓄力、发球、重生、计分必须由 TypeScript behaviour 链路驱动",
  "高频商业路径不得依赖 GDScript PAPI 字符串分发",
]) {
  assert.ok(index.includes(required) || acceptance.includes(required), `docs must state: ${required}`);
}

console.log("GDScript runtime convergence docs regression passed.");
