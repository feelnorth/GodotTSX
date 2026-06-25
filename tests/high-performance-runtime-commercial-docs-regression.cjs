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

assert.doesNotMatch(self, visibleMojibakePattern, "高性能商业文档门禁自身不能包含可见乱码。");
assert.doesNotMatch(doc, visibleMojibakePattern, "高性能商业验收文档必须保持中文可读，不能包含可见乱码。");

for (const phrase of [
  "native-typed-binding",
  "web-wasm-typed-abi",
  "微信小游戏 typed ABI 验收",
  "抖音小游戏 typed ABI 验收",
  "Windows V8 typed binding 验收",
  "Android V8 typed binding 验收",
  "PAPI 不属于商业热路径",
  "`JsBradgeTypedValue` 连续数组",
  "const Variant **args",
  "std::vector<Variant> typed_values",
  "std::vector<JsBradgeTypedValue>",
  "JsBradgeTypedValueCodec::from_variant",
  "常用返回值已经迁移到 typed return ABI",
  "下一阶段高性能验收必须同时满足",
  "小游戏 typed ABI 支持 WASM memory 和批处理",
  "没有同机 GodotJS/Puerts benchmark 时，不允许声明外部性能领先",
  "自动门禁不会重新导出人工验收包",
  "重新导出当前验收包",
  "npm.cmd run test:wechat-minigame-package",
  "npm.cmd run test:douyin-minigame-package",
  "npm.cmd run test:godot-windows-embedded-export",
  "npm.cmd run test:godot-android-embedded-export",
  "native_runtime_artifact_stale",
  "SCons -C native/jsbradge_runtime platform=windows target=template_release",
  "SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release",
  ".generated-checks/native-runtime-variant/windows-v8-project/build/windows-embedded-js",
  ".generated-checks/native-runtime-variant/android-v8-project/build/android-embedded-js/JsBradge.apk",
]) {
  assert.match(doc, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

assert.match(index, /high-performance-runtime-commercial-acceptance\.md/);
assert.match(manual, /high-performance-runtime-commercial-acceptance\.md/);

console.log("High performance runtime commercial docs regression passed.");
