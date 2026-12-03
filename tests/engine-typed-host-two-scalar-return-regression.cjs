#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

const registry = JSON.parse(
  read(".generated/godot-full-api-registry/godot-full-api-registry.json"),
);
const report = JSON.parse(
  read(".generated/godot-typed-bindings/godot-typed-binding-report.json"),
);
const normalizer = read(
  "tools/godot-full-api-registry/normalize-extension-api.cjs",
);
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const registryHeader = read(
  "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h",
);
const v8Header = read(
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.h",
);
const v8Source = read(
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const generatedFast = read(
  "native/jsbradge_runtime/generated/godot_v8_fast_bindings.cpp",
);
const packageJson = JSON.parse(read("package.json"));

assert.match(normalizer, /returnMeta/u, "全量注册表必须保留 Godot 返回值 ABI 元数据");

for (const marker of [
  "directTwoScalarArgScalarReturnMethodKinds",
  "collectV8FastTwoScalarArgScalarReturnMethods",
  "JsBradgeTypedDirectRawArgsScalarMethodThunk",
  "dispatch_v8_generated_raw_args_bool_method",
  "dispatch_v8_generated_raw_args_int_method",
  "dispatch_v8_generated_raw_args_float_method",
]) {
  assert.ok(
    generator.includes(marker) ||
      registryHeader.includes(marker) ||
      v8Header.includes(marker) ||
      v8Source.includes(marker),
    `双参数标量返回值路径缺少 ${marker}`,
  );
}

const selectorStart = generator.indexOf(
  "function directTwoScalarArgScalarReturnMethodKinds",
);
const selectorEnd = generator.indexOf("function ", selectorStart + 10);
assert.notEqual(selectorStart, -1, "缺少双参数标量返回值通用选择器");
const selector = generator.slice(selectorStart, selectorEnd);
assert.doesNotMatch(
  selector,
  /GraphEdit|CollisionObject3D|FontFile|is_valid_connection_type|shape_owner_get_shape_index|get_cache_ascent/u,
  "双参数标量返回值选择器不得维护 API 名单",
);

assert.equal(report.generatedEngineTypedHostTwoScalarArgScalarReturnMethods, 65);
assert.equal(report.generatedEngineTypedHostTwoScalarArgBoolReturnMethods, 13);
assert.equal(report.generatedEngineTypedHostTwoScalarArgIntReturnMethods, 30);
assert.equal(report.generatedEngineTypedHostTwoScalarArgFloatReturnMethods, 22);
assert.equal(report.generatedV8FastTwoScalarArgBoolReturnMethods, 13);
assert.equal(report.generatedV8FastTwoScalarArgIntReturnMethods, 30);
assert.equal(report.generatedV8FastTwoScalarArgFloatReturnMethods, 22);

const graphEdit = registry.classes
  .find((cls) => cls.name === "GraphEdit")
  .methods.find((method) => method.name === "is_valid_connection_type");
const collisionObject = registry.classes
  .find((cls) => cls.name === "CollisionObject3D")
  .methods.find((method) => method.name === "shape_owner_get_shape_index");
const fontFile = registry.classes
  .find((cls) => cls.name === "FontFile")
  .methods.find((method) => method.name === "get_cache_ascent");
const int64Return = registry.classes
  .find((cls) => cls.name === "FontFile")
  .methods.find((method) => method.name === "get_extra_spacing");
assert.equal(graphEdit.returnType, "bool");
assert.equal(collisionObject.returnMeta, "int32");
assert.equal(fontFile.returnMeta, "float");
assert.equal(int64Return.returnMeta, "int64");

for (const methodName of [
  "GraphEdit_is_valid_connection_type",
  "CollisionObject3D_shape_owner_get_shape_index",
  "FontFile_get_cache_ascent",
  "FontFile_get_extra_spacing",
]) {
  assert.match(
    generated,
    new RegExp(`jsb_typed_direct_two_scalar_arg_scalar_call_${methodName}`, "u"),
    `${methodName} 未进入无损 Engine Typed Host ptrcall 路径`,
  );
}

assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_arg_bool_GraphEdit_is_valid_connection_type/u,
);
assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_arg_int_CollisionObject3D_shape_owner_get_shape_index/u,
);
assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_arg_float_FontFile_get_cache_ascent/u,
);
assert.match(
  generatedFast,
  /jsb_v8_fast_int_int_arg_int_FontFile_get_extra_spacing/u,
  "int64 返回值不得通过 double 或 32 位 Fast API 偷换语义",
);
assert.match(generated, /JsBradgeTypedReturnKind::BOOL/u);
assert.match(generated, /JsBradgeTypedReturnKind::INT/u);
assert.match(generated, /JsBradgeTypedReturnKind::FLOAT/u);

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-two-scalar-return-regression\.cjs/u,
);

console.log("Engine Typed Host 双参数标量返回值门禁通过。");
