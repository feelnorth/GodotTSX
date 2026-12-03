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
const generatedFast = read(
  "native/jsbradge_runtime/generated/godot_v8_fast_bindings.cpp",
);
const report = JSON.parse(
  read(".generated/godot-typed-bindings/godot-typed-binding-report.json"),
);
const packageJson = JSON.parse(read("package.json"));

for (const marker of [
  "directMultiScalarMethodKinds",
  "collectEngineTypedHostMultiScalarMethods",
  "collectV8FastMultiScalarMethods",
  "cppDirectMultiScalarArgVoidMethodSymbol",
  "cppDirectMultiScalarArgScalarReturnMethodSymbol",
]) {
  assert.match(generator, new RegExp(marker, "u"), `生成器缺少 ${marker}`);
}

const selectorStart = generator.indexOf("function directMultiScalarMethodKinds");
const selectorEnd = generator.indexOf("function ", selectorStart + 10);
assert.notEqual(selectorStart, -1, "缺少多参数纯标量通用选择器");
const selector = generator.slice(selectorStart, selectorEnd);
assert.match(selector, /args\.length\s*<\s*3/u);
assert.doesNotMatch(
  selector,
  /Camera3D|VisualShader|FontFile|Noise|OpenXR|set_perspective|is_node_connection|get_glyph_index|get_noise_3d/u,
  "多参数纯标量选择器不得维护 API 名单",
);

assert.equal(report.generatedEngineTypedHostMultiScalarMethods, 45);
assert.equal(report.generatedEngineTypedHostMultiScalarVoidMethods, 37);
assert.equal(report.generatedEngineTypedHostMultiScalarBoolReturnMethods, 2);
assert.equal(report.generatedEngineTypedHostMultiScalarIntReturnMethods, 4);
assert.equal(report.generatedEngineTypedHostMultiScalarFloatReturnMethods, 2);
assert.equal(report.generatedEngineTypedHostMultiScalarMaximumArity, 7);
assert.equal(report.generatedV8FastMultiScalarMethods, 45);
assert.equal(report.generatedV8FastMultiScalarVoidMethods, 37);
assert.equal(report.generatedV8FastMultiScalarBoolReturnMethods, 2);
assert.equal(report.generatedV8FastMultiScalarIntReturnMethods, 4);
assert.equal(report.generatedV8FastMultiScalarFloatReturnMethods, 2);

for (const methodName of [
  "Camera3D_set_perspective",
  "VisualShader_is_node_connection",
  "VisualShader_connect_nodes",
  "FontFile_get_glyph_index",
  "Noise_get_noise_3d",
  "OpenXRAPIExtension_openxr_swapchain_create",
]) {
  assert.match(
    generated,
    new RegExp(`jsb_typed_direct_multi_scalar_arg_(?:void|scalar)_call_${methodName}`, "u"),
    `${methodName} 未进入多参数无损 Host ptrcall`,
  );
}

for (const symbol of [
  "jsb_v8_fast_float_float_float_args_void_Camera3D_set_perspective",
  "jsb_v8_fast_int_int_int_int_int_args_bool_VisualShader_is_node_connection",
  "jsb_v8_fast_int_int_int_args_int_FontFile_get_glyph_index",
  "jsb_v8_fast_float_float_float_args_float_Noise_get_noise_3d",
]) {
  assert.match(generatedFast, new RegExp(symbol, "u"), `缺少 Fast API：${symbol}`);
}
assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_int_int_int_args_int_VisualShader_connect_nodes/u,
  "enum 返回不得降精度进入 V8 Fast API",
);
assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_int_int_int_int_int_args_int_OpenXRAPIExtension_openxr_swapchain_create/u,
  "uint64 返回不得降精度进入 V8 Fast API",
);

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-multi-scalar-regression\.cjs/u,
);

console.log("Engine Typed Host 三参数及以上纯标量门禁通过。");
