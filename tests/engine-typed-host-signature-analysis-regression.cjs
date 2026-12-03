#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const analyzerPath = path.join(
  root,
  "tools/engine-typed-host-signature-analysis/analyze.cjs",
);
const reportPath = path.join(
  root,
  ".generated/godot-typed-bindings/engine-typed-host-signature-analysis.json",
);
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);

assert.ok(fs.existsSync(analyzerPath), "Engine Typed Host 全量签名分析器不存在");
assert.equal(
  packageJson.scripts["generate:engine-typed-host-signature-analysis"],
  "node tools/engine-typed-host-signature-analysis/analyze.cjs",
);
assert.ok(fs.existsSync(reportPath), "Engine Typed Host 全量签名分析报告不存在");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedFromFullApiRegistry, true);
assert.equal(report.failClosed, true);
assert.equal(report.apiSource.classCount, 944);
assert.ok(report.totals.instanceNonVarargMethods > 15000);
assert.ok(report.totals.multiScalarMethods >= 590);
assert.equal(
  report.scalarFamilies.reduce((sum, family) => sum + family.count, 0),
  report.totals.scalarMethods,
);
assert.equal(
  report.multiScalarFamilies.reduce((sum, family) => sum + family.count, 0),
  report.totals.multiScalarMethods,
);
assert.deepEqual(report.objectAndSingletonPolicy, {
  argumentKinds: ["bool", "int", "float", "object"],
  returnKinds: ["void", "bool", "int", "float", "object"],
  maximumArgumentCount: 14,
  requireMethodHash: true,
  includeSingletons: true,
  rejectStaticAndVararg: true,
  objectClassMetadataRequired: true,
});
assert.equal(report.totals.objectAndSingletonMethods, 1302);
assert.equal(report.totals.objectArgumentMethods, 481);
assert.equal(report.totals.objectReturnMethods, 535);
assert.equal(report.totals.singletonMethods, 361);
assert.equal(report.totals.singletonObjectMethods, 60);
assert.equal(
  report.objectAndSingletonFamilies.reduce(
    (sum, family) => sum + family.count,
    0,
  ),
  report.totals.objectAndSingletonMethods,
);

const objectAndSingletonBySignature = new Map(
  report.objectAndSingletonFamilies.map((family) => [family.signature, family]),
);
for (const [signature, exactCount] of [
  [" -> object", 370],
  ["object -> void", 288],
  ["int -> object", 97],
  [" -> int [singleton]", 54],
  ["int,object -> void", 51],
]) {
  const family = objectAndSingletonBySignature.get(signature);
  assert.ok(family, `缺少 Object/singleton 签名族：${signature}`);
  assert.equal(family.count, exactCount, `签名族数量异常：${signature}`);
  assert.ok(family.samples.length > 0, `签名族缺少真实 API 样本：${signature}`);
}

assert.equal(report.totals.basicValueMethods, 5109);
assert.equal(report.totals.basicValueArgumentMethods, 3656);
assert.equal(report.totals.basicValueReturnMethods, 1794);
assert.equal(report.totals.basicValueSingletonMethods, 1392);
assert.equal(
  report.basicValueFamilies.reduce((sum, family) => sum + family.count, 0),
  report.totals.basicValueMethods,
);
const basicValueOccurrences = new Map(
  report.basicValueOccurrences.map((entry) => [entry.type, entry.count]),
);
for (const [type, exactCount] of [
  ["RID", 2157],
  ["String", 1171],
  ["Vector2", 654],
  ["StringName", 610],
  ["Vector3", 531],
  ["Callable", 100],
]) {
  assert.equal(basicValueOccurrences.get(type), exactCount, `基础值类型数量异常：${type}`);
}

assert.deepEqual(report.complexContainerPolicy, {
  variantContainers: ["Variant", "Array", "Dictionary"],
  packedArrays: [
    "PackedByteArray",
    "PackedInt32Array",
    "PackedInt64Array",
    "PackedFloat32Array",
    "PackedFloat64Array",
    "PackedStringArray",
    "PackedVector2Array",
    "PackedVector3Array",
    "PackedVector4Array",
    "PackedColorArray",
  ],
  includeTypedArrayDescriptors: true,
  includeTypedDictionaryDescriptors: true,
  maximumArgumentCount: 14,
  requireMethodHash: true,
  rejectStatic: true,
  rejectVararg: true,
  rejectVirtual: true,
  rejectExtensionCallbacks: true,
  requireAllCompanionTypesClosed: true,
});
assert.equal(report.totals.complexContainerCandidateMethods, 1418);
assert.equal(report.totals.complexContainerMethods, 1204);
assert.equal(report.totals.complexContainerArgumentMethods, 536);
assert.equal(report.totals.complexContainerReturnMethods, 711);
assert.equal(report.totals.complexContainerSingletonMethods, 255);
assert.equal(report.totals.complexContainerVariantMethods, 221);
assert.equal(report.totals.complexContainerArrayMethods, 98);
assert.equal(report.totals.complexContainerDictionaryMethods, 111);
assert.equal(report.totals.complexContainerTypedArrayMethods, 290);
assert.equal(report.totals.complexContainerTypedDictionaryMethods, 0);
assert.equal(report.totals.complexContainerPackedArrayMethods, 523);
assert.equal(
  report.complexContainerFamilies.reduce(
    (sum, family) => sum + family.count,
    0,
  ),
  report.totals.complexContainerMethods,
);
const complexOccurrences = new Map(
  report.complexContainerOccurrences.map((entry) => [entry.type, entry.count]),
);
for (const [type, exactCount] of [
  ["Variant", 229],
  ["Array", 99],
  ["Dictionary", 111],
  ["PackedByteArray", 118],
  ["PackedVector2Array", 115],
  ["typedarray::RID", 51],
  ["typedarray::Dictionary", 38],
  ["typedarray::Array", 6],
]) {
  assert.equal(complexOccurrences.get(type), exactCount, `复杂容器数量异常：${type}`);
}
assert.equal(complexOccurrences.has("PackedVector4Array"), false);
const complexExclusions = new Map(
  report.complexContainerExclusions.map((entry) => [entry.signature, entry]),
);
assert.equal(complexExclusions.get("virtual-method")?.count, 170);
assert.equal(complexExclusions.get("static-method")?.count, 37);
assert.equal(complexExclusions.get("vararg-method")?.count, 7);
assert.equal(
  report.complexContainerExclusions.reduce(
    (sum, exclusion) => sum + exclusion.count,
    0,
  ),
  report.totals.complexContainerCandidateMethods -
    report.totals.complexContainerMethods,
);

const bySignature = new Map(
  report.multiScalarFamilies.map((family) => [family.signature, family]),
);
for (const [signature, minimumCount] of [
  ["int,int -> void", 165],
  ["int,bool -> void", 151],
  ["int,float -> void", 76],
]) {
  const family = bySignature.get(signature);
  assert.ok(family, `缺少签名族：${signature}`);
  assert.ok(family.count >= minimumCount, `签名族数量异常：${signature}`);
  assert.ok(family.samples.length > 0, `签名族缺少真实 API 样本：${signature}`);
}

assert.equal(report.recommendedFirstFamily.signature, "int,int -> void");
assert.equal(report.recommendedFirstFamily.selectionRule, "highest-coverage");

console.log("Engine Typed Host 全量签名分析门禁通过。");
