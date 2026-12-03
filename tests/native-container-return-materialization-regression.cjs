#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const analyzerSource = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");
const v8Source = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const quickjsSource = read("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));

for (const [label, source] of [["V8", v8Source], ["QuickJS", quickjsSource]]) {
  assert.match(source, /case Variant::ARRAY:/, `${label} 必须 materialize Godot Array 返回值。`);
  assert.match(source, /case Variant::DICTIONARY:/, `${label} 必须 materialize Godot Dictionary 返回值。`);
  assert.match(source, /__godotType[\s\S]{0,240}Dictionary/, `${label} 必须为非字符串键 Dictionary 提供保真 tagged entries。`);
}

assert.match(analyzerSource, /abiSafe/);
assert.match(analyzerSource, /returnMaterializable/);
assert.match(analyzerSource, /aliasPreserving/);
assert.match(analyzerSource, /transportSupported/);
assert.ok(Array.isArray(report.variantContainerSlotCandidates));
assert.ok(report.variantContainerSlotCandidates.length > 0);
for (const candidate of report.variantContainerSlotCandidates) {
  assert.equal(candidate.abiSafe, true, `${candidate.member} 必须明确 ABI 形状安全性。`);
  assert.equal(typeof candidate.returnMaterializable, "boolean", `${candidate.member} 缺少返回 materialization 结论。`);
  assert.equal(typeof candidate.aliasPreserving, "boolean", `${candidate.member} 缺少别名语义结论。`);
  assert.equal(typeof candidate.transportSupported, "boolean", `${candidate.member} 缺少跨平台 transport 结论。`);
  assert.equal(
    candidate.commercialSemanticSafe,
    candidate.abiSafe && candidate.returnMaterializable && candidate.aliasPreserving && candidate.transportSupported,
    `${candidate.member} 的商业语义结论必须由四维能力计算。`,
  );
}

console.log("Native 容器返回 materialization 与语义分级回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
