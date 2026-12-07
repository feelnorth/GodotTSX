#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeContainers = read("js-core/godot-native-containers.ts");
const variantTypes = read("js-core/godot-variant-types.ts");
const indexSource = read("js-core/index.ts");
const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const v8Methods = read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp");
const v8Wrapper = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");

assert.match(
  nativeContainers,
  /interface GodotPackedArrayRef<T, TSnapshot>[\s\S]*?readonly length: number;[\s\S]*?get\(index: number\): T;[\s\S]*?set\(index: number, value: T\): void;[\s\S]*?push\(\.\.\.values: T\[\]\): number;[\s\S]*?clear\(\): void;[\s\S]*?duplicate\(\): GodotPackedArrayRef<T, TSnapshot>;[\s\S]*?snapshot\(\): TSnapshot;[\s\S]*?dispose\(\): void;/,
  "缺少通用 GodotPackedArrayRef native-backed 契约。",
);
assert.doesNotMatch(nativeContainers, /\bVariantHandle\b|readonly\s+handle\b/);

const packedAliases = [
  ["Byte", "number", "Uint8Array"],
  ["Int32", "number", "Int32Array"],
  ["Int64", "bigint", "BigInt64Array"],
  ["Float32", "number", "Float32Array"],
  ["Float64", "number", "Float64Array"],
  ["String", "string", "readonly string\\[\\]"],
  ["Vector2", "Vector2", "readonly Vector2\\[\\]"],
  ["Vector3", "Vector3", "readonly Vector3\\[\\]"],
  ["Vector4", "Vector4", "readonly Vector4\\[\\]"],
  ["Color", "Color", "readonly Color\\[\\]"],
];

for (const [name, elementType, snapshotType] of packedAliases) {
  assert.match(
    nativeContainers,
    new RegExp(`export class GodotPacked${name}Array\\b`),
  );
  assert.match(
    nativeContainers,
    new RegExp(`type GodotPacked${name}ArrayRef\\s*=\\s*GodotPacked${name}Array`),
    `缺少 GodotPacked${name}ArrayRef 具体别名。`,
  );
  assert.match(
    variantTypes,
    new RegExp(`type Packed${name}Array\\s*=\\s*GodotPacked${name}ArrayRef`),
    `Packed${name}Array 尚未切换为 native-backed wrapper。`,
  );
}
assert.match(indexSource, /export \* from "\.\/godot-native-containers\.js"/);

const packedVariantNames = [
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
];

for (const [label, source, prefix] of [
  ["QuickJS", quickjs, "quickjs"],
]) {
  assert.doesNotMatch(source, /UtilityFunctions::is_same/, `${label} 禁止通过 UtilityFunctions::is_same 查找 wrapper identity。`);
  assert.doesNotMatch(source, /variant_cell_identity_cache_lookup/, `${label} 禁止全局线性扫描 live wrapper。`);
  assert.match(source, new RegExp(`make_${prefix}_variant_cell_object`));
  for (const variantName of packedVariantNames) {
    assert.match(
      source,
      new RegExp(`case Variant::${variantName}:[\\s\\S]{0,240}make_${prefix}_variant_cell_object`),
      `${label} 的 ${variantName} 返回值必须 materialize 为 native-backed wrapper。`,
    );
  }
  for (const operation of ["size", "get_indexed", "set_indexed", "push_back", "clear", "duplicate"]) {
    assert.match(
      source,
      new RegExp(`variant_cells\\(\\)\\.${operation}\\(`),
      `${label} PackedArray ${operation} 必须调用 Task 3 直接接口。`,
    );
  }
  assert.match(source, /release_queue->enqueue\([^)]*handle[^)]*\)/, `${label} GC 回调只能入 owner-thread release queue。`);
  assert.match(source, /JSB_OBJECT_DISPOSED/, `${label} dispose 后访问必须稳定拒绝。`);
  assert.doesNotMatch(source, /Variant::call\s*\(/, `${label} 禁止 Variant::call 字符串分发。`);
}

assert.doesNotMatch(`${v8}\n${v8Methods}\n${v8Wrapper}`, /VariantCell|variant_cell|variant_cells\s*\(|release_queue/);
assert.match(v8Wrapper, /make_v8_native_variant_wrapper\s*\(/);
assert.match(v8Wrapper, /SetAlignedPointerInInternalField\(0,\s*record\)/);
for (const variantName of packedVariantNames) {
  assert.match(v8Wrapper, new RegExp(`Variant::${variantName}\\b`));
}
for (const operation of ["get", "set", "push", "clear", "duplicate", "snapshot", "dispose"]) {
  assert.match(v8Methods, new RegExp(`["']${operation}["']`));
}
assert.match(v8Methods, /JSB_OBJECT_DISPOSED/);
assert.doesNotMatch(v8Methods, /Variant::call\s*\(/);
assert.match(v8, /IsBigInt\(\)/, "V8 PackedInt64Array 输入必须严格要求 bigint。");
assert.match(v8, /v8::BigInt::New\(/, "V8 PackedInt64Array 输出必须始终为 bigint。");

assert.match(quickjs, /JS_SetOpaque\([^,]+,\s*opaque\)/);
assert.match(quickjs, /packed_array_class_ids/);
assert.match(quickjs, /JS_IsBigInt\(/, "QuickJS PackedInt64Array 输入必须严格要求 bigint。");
assert.match(quickjs, /JS_NewBigInt64\(/, "QuickJS PackedInt64Array 输出必须始终为 bigint。");
assert.match(quickjs, /JS_GetTypedArrayBuffer\(/, "QuickJS 必须通过原生 API 拒绝 detached/oob TypedArray。");
assert.match(quickjs, /JS_IsDataView\(/, "QuickJS 必须通过原生类型 API 识别 DataView。");
assert.doesNotMatch(quickjs, /constructor[\s\S]{0,160}DataView/, "QuickJS DataView 类型检测不得读取用户 constructor。");

const headless = read("godot-js-bridge-demo/tests/headless_native_packed_array_wrapper_validation.gd");
const runner = read("tests/run-godot-native-packed-array-wrapper-validation.cjs");
for (const packedType of [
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
]) {
  assert.match(headless, new RegExp(`\\b${packedType}\\b`), `真实 runtime 验证缺少 ${packedType}。`);
}
for (const behavior of ["get", "set", "push", "clear", "duplicate", "snapshot", "dispose"]) {
  assert.match(headless, new RegExp(`\\.${behavior}\\(`), `真实 runtime 验证缺少 ${behavior} 行为。`);
}
assert.match(headless, /\b10000\b/, "真实 runtime 验证必须覆盖 1/100/1000/10000 wrapper 规模。" );
assert.match(headless, /run_runtime_gc\(\)/);
assert.match(headless, /get_variant_cell_store_report\(\)/);
assert.match(headless, /detachedTypedArrayInputs/);
assert.match(headless, /buffer\.transfer/);
assert.match(headless, /typed_array_detach_mechanism_missing/);
assert.match(headless, /altered_data_view_not_rejected/);
assert.match(headless, /fake_data_view_dictionary_rejected/);
assert.match(headless, /data_view_detection_getter_triggered/);
assert.match(headless, /scoped_empty_packed_object_identity_collision/);
assert.match(headless, /native_packed_array_wrapper_validation_passed:/);
assert.match(runner, /for \(const engine of \["quickjs-ng", "v8"\]\)/);
assert.doesNotMatch(runner, /skip|synthetic|fallback/i);

console.log("V8/QuickJS 全 PackedArray native-backed wrapper 回归通过。");

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  assert.ok(fs.existsSync(absolutePath), `缺少真实实现文件：${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}
