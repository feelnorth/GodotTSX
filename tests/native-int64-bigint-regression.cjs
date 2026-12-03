#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const quickjs = read("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const typedApi = read("js-core/godot-typed-api.ts");
const runtimeFixture = read("godot-js-bridge-demo/tests/headless_native_packed_array_wrapper_validation.gd");
const runtimeRunner = read("tests/run-godot-native-packed-array-wrapper-validation.cjs");

assert.match(typedApi, /export type GodotInt64 = number \| bigint/);
assert.match(typedApi, /\| bigint/);

assert.match(v8, /value->IsBigInt\(\)/);
assert.match(v8, /value->ToString\(context\)\.ToLocal\(&text_value\)/);
assert.match(v8, /std::from_chars\(begin, end, out_value, 10\)/);
assert.match(v8, /parsed\.ec == std::errc\(\) && parsed\.ptr == end/);
assert.doesNotMatch(v8, /Int64Value\(/, "V8 must not restore the truncating Int64Value conversion path");
assert.match(v8, /make_v8_int64_value/);
assert.match(v8, /unsafe integer Number input must be passed as bigint/);
assert.match(v8, /BigInt 输入超出有符号 int64 范围/);
assert.match(
  v8,
  /case JsBradgeTypedReturnKind::INT:[\s\S]{0,160}make_v8_int64_value/,
  "V8 typed int64 返回值必须按安全范围选择 Number 或 BigInt。",
);
assert.match(
  v8,
  /case Variant::INT:[\s\S]{0,160}make_v8_int64_value/,
  "V8 Variant int64 返回值也必须使用相同无损策略。",
);

assert.match(quickjs, /JS_IsBigInt\(value\)/);
assert.match(quickjs, /JS_ToCString\(ctx, value\)/);
assert.match(quickjs, /std::from_chars\(text, end, out_value, 10\)/);
assert.match(quickjs, /parsed\.ec == std::errc\(\) && parsed\.ptr == end/);
assert.match(quickjs, /make_quickjs_int64_value/);
assert.match(quickjs, /unsafe integer Number input must be passed as bigint/);
assert.match(quickjs, /BigInt 输入超出有符号 int64 范围/);
assert.match(
  quickjs,
  /case JsBradgeTypedReturnKind::INT:[\s\S]{0,160}make_quickjs_int64_value/,
  "QuickJS typed int64 返回值必须按安全范围选择 Number 或 BigInt。",
);
assert.match(
  quickjs,
  /case Variant::INT:[\s\S]{0,160}make_quickjs_int64_value/,
  "QuickJS Variant int64 返回值也必须使用相同无损策略。",
);

for (const literal of [
  "-9223372036854775808n",
  "9223372036854775807n",
  "-9223372036854775809n",
  "9223372036854775808n",
]) {
  assert.match(runtimeFixture, new RegExp(literal.replace("-", "\\-")));
}
for (const marker of [
  "int64_min_set_get",
  "int64_max_set_get",
  "int64_above_max_set_not_rejected",
  "int64_below_min_set_not_rejected",
  "int64_above_max_push_partial_write",
  "int64_below_min_push_partial_write",
  "int64_tagged_boundary_roundtrip",
]) {
  assert.match(runtimeFixture, new RegExp(marker));
}
assert.match(runtimeRunner, /native_packed_array_wrapper_validation_passed:\$\{engine\}/);

console.log("Native V8/QuickJS int64 BigInt 无损回归门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
