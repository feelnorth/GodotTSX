#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const report = JSON.parse(
  read(".generated/godot-typed-bindings/godot-typed-binding-report.json"),
);
const packageJson = JSON.parse(read("package.json"));

function generatedFunction(symbol) {
  const start = generated.indexOf(`JsBradgeTypedCallResult ${symbol}(`);
  assert.notEqual(start, -1, `缺少生成函数 ${symbol}`);
  const end = generated.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `生成函数未闭合 ${symbol}`);
  return generated.slice(start, end + 3);
}

function generatedBoolThunk(symbol) {
  const start = generated.indexOf(`bool ${symbol}(`);
  assert.notEqual(start, -1, `缺少生成 Fast thunk ${symbol}`);
  const end = generated.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `Fast thunk 未闭合 ${symbol}`);
  return generated.slice(start, end + 3);
}

assert.match(generator, /function hasEngineTypedInstanceMethodSemantics/u);
assert.match(generator, /function engineTypedClosedMethodMetadata/u);
assert.match(generator, /function auditEngineTypedHostClosedMethodCoverage/u);
assert.match(generator, /engineTypedClosedValueDescription/u);

assert.equal(report.generatedEngineTypedHostClosedTypedMethods, 14433);
assert.equal(report.generatedEngineTypedHostClosedMethods, 14432);
assert.equal(report.generatedEngineTypedHostClosedZeroArgumentMethods, 5415);
assert.equal(report.generatedEngineTypedHostClosedDefaultArgumentMethods, 924);
assert.equal(report.generatedEngineTypedHostClosedPureScalarMethods, 7723);
assert.equal(
  report.generatedEngineTypedHostClosedUnclassifiedTypedMethods,
  0,
  "存在没有权威排除原因的 typed 方法",
);
const unsupportedExclusions = report.generatedEngineTypedHostClosedExclusions
  .filter((entry) => entry.reason.startsWith("unsupported-"))
  .reduce((sum, entry) => sum + entry.count, 0);
assert.equal(
  unsupportedExclusions,
  0,
  "typed 方法仍包含 Engine Typed Host 无法表达的 value kind",
);
assert.deepEqual(
  report.generatedEngineTypedHostClosedExclusions.map((entry) => ({
    reason: entry.reason,
    count: entry.count,
  })),
  [
    { reason: "special-ownership-method", count: 1 },
  ],
);

for (const symbol of [
  "jsb_typed_call_Object_notification",
  "jsb_typed_call_Object_get_instance_id",
  "jsb_typed_call_Object_is_blocking_signals",
  "jsb_typed_call_Node_get_process_delta_time",
  "jsb_typed_call_Curve_sample",
]) {
  const body = generatedFunction(symbol);
  assert.match(body, /JsBradgeEngineTypedMethodDescriptorV1/u, `${symbol} 缺少 descriptor`);
  assert.match(body, /jsbradge_call_engine_typed_raw_ptrcall/u, `${symbol} 未进入 Host`);
}

const defaultArgumentMethod = generatedFunction(
  "jsb_typed_call_Object_notification",
);
assert.match(defaultArgumentMethod, /bool reversed = false/u);
assert.match(
  defaultArgumentMethod,
  /engine_argument_0\s*=\s*static_cast<int64_t>\(what\)[\s\S]*engine_argument_1\s*=\s*reversed[\s\S]*engine_arguments\[\]\s*=\s*\{&engine_argument_0, &engine_argument_1\}/u,
);

const zeroBoolFast = generatedBoolThunk(
  "jsb_typed_direct_zero_arg_bool_call_Object_is_blocking_signals",
);
assert.match(zeroBoolFast, /JSBRADGE_ENGINE_TYPED_SIGNATURE_BOOL_RETURN/u);
assert.match(zeroBoolFast, /jsbradge_call_engine_typed_bool_return/u);

const zeroFloatFast = generatedBoolThunk(
  "jsb_typed_direct_zero_arg_float_call_Node_get_process_delta_time",
);
assert.match(zeroFloatFast, /JSBRADGE_ENGINE_TYPED_SIGNATURE_FLOAT_RETURN/u);
assert.match(zeroFloatFast, /jsbradge_call_engine_typed_float_return/u);

assert.doesNotMatch(
  generated,
  /jsb_typed_direct_zero_arg_bool_call_AnimationNode__has_filter/u,
  "虚方法不得生成绕过动态派发的零参数 Fast thunk",
);

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-full-closed-method-regression\.cjs/u,
);
console.log("Engine Typed Host 全量闭合实例方法生成门禁通过。");
