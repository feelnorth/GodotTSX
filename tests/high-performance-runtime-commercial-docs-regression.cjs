#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const doc = fs.readFileSync(path.join(root, "docs/project/high-performance-runtime-commercial-acceptance.md"), "utf8");
const index = fs.readFileSync(path.join(root, "docs/project/final-commercial-acceptance-index.md"), "utf8");
const manual = fs.readFileSync(path.join(root, "docs/project/current-commercial-acceptance-manual.md"), "utf8");
const self = fs.readFileSync(__filename, "utf8");
const visibleMojibakePattern = createVisibleMojibakePattern();

assert.doesNotMatch(self, visibleMojibakePattern, "高性能商业文档门禁自身不能把乱码短语写成期望值。");
assert.doesNotMatch(doc, visibleMojibakePattern, "高性能商业验收文档必须保持中文可读，不能包含可见乱码。");

for (const phrase of [
  "native-typed-binding",
  "web-wasm-typed-abi",
  "微信小游戏 typed ABI 验收",
  "抖音小游戏 typed ABI 验收",
  "Windows V8 typed binding 验收",
  "Android V8 typed binding 验收",
  "PAPI 不属于商业热路径",
  "`JsBradgeTypedValue` 连续参数数组",
  "const Variant **args",
  "std::vector<Variant> typed_values",
  "JsBradgeTypedValueCodec::from_variant",
  "当前返回值边界仍复用 Godot `Variant`",
]) {
  assert.match(doc, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

assert.match(index, /high-performance-runtime-commercial-acceptance\.md/);
assert.match(manual, /high-performance-runtime-commercial-acceptance\.md/);

console.log("High performance runtime commercial docs regression passed.");
