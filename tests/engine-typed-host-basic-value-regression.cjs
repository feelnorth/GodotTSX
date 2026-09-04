#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const abi = read(
  "native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h",
);
const host = read("native/jsbradge_engine_typed_host/engine_typed_host.cpp");
const client = read(
  "native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp",
);
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const v8Bindings = read(
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
);
const generatedTypedTs = read(
  "js-core/generated/godot.typed.generated.ts",
);
const generatedFullDts = read(
  "js-core/generated/godot.full.generated.d.ts",
);
const report = readJson(
  ".generated/godot-typed-bindings/godot-typed-binding-report.json",
);
const analysis = readJson(
  ".generated/godot-typed-bindings/engine-typed-host-signature-analysis.json",
);
const packageJson = readJson("package.json");

assert.match(
  abi,
  /JSBRADGE_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS\s*=\s*UINT64_C\(1\)\s*<<\s*12/u,
);
for (const marker of [
  "JSBRADGE_ENGINE_TYPED_VALUE_STRING",
  "JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME",
  "JSBRADGE_ENGINE_TYPED_VALUE_NODE_PATH",
  "JSBRADGE_ENGINE_TYPED_VALUE_RID",
  "JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2I",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3I",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4",
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4I",
  "JSBRADGE_ENGINE_TYPED_VALUE_QUATERNION",
  "JSBRADGE_ENGINE_TYPED_VALUE_PLANE",
  "JSBRADGE_ENGINE_TYPED_VALUE_BASIS",
  "JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM2D",
  "JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM3D",
  "JSBRADGE_ENGINE_TYPED_VALUE_RECT2",
  "JSBRADGE_ENGINE_TYPED_VALUE_RECT2I",
  "JSBRADGE_ENGINE_TYPED_VALUE_AABB",
  "JSBRADGE_ENGINE_TYPED_VALUE_COLOR",
  "JSBRADGE_ENGINE_TYPED_VALUE_PROJECTION",
]) {
  assert.match(abi, new RegExp(marker, "u"), `ABI 缺少 ${marker}`);
  assert.match(host, new RegExp(marker, "u"), `Host 缺少 ${marker}`);
}
assert.match(host, /Variant::STRING_NAME/u);
assert.match(host, /Variant::NODE_PATH/u);
assert.match(host, /Variant::RID/u);
assert.match(host, /Variant::CALLABLE/u);
assert.match(client, /JSBRADGE_ENGINE_TYPED_CAPABILITY_BASIC_VALUE_KINDS/u);

assert.match(generator, /engineTypedBasicValueMethodMetadata/u);
assert.match(generator, /engineTypedBasicValueCarrier/u);
assert.equal(
  report.generatedEngineTypedHostBasicValueEligibleMethods,
  analysis.totals.basicValueMethods,
);
assert.equal(report.generatedEngineTypedHostBasicValueArgumentEligibleMethods, 3656);
assert.equal(report.generatedEngineTypedHostBasicValueReturnEligibleMethods, 1794);
assert.equal(report.generatedEngineTypedHostBasicValueSingletonEligibleMethods, 1392);
assert.equal(report.generatedEngineTypedHostBasicValueMethods, 4467);
assert.equal(
  report.generatedEngineTypedHostBasicValueExcludedVariantSlowPathMethods,
  642,
);
assert.equal(report.generatedEngineTypedHostBasicValueDirectObjectCallSites, 3);
assert.equal(report.generatedEngineTypedHostBasicValueCallSites, 4470);

assert.match(v8Bindings, /bool materialize_function\(/u);
assert.match(v8Bindings, /dynamic_cast<V8JsFunctionCallable \*>\(custom\)/u);
assert.match(
  v8Bindings,
  /case Variant::RID:\s*return make_v8_typed_rid_object\(isolate, context, RID\(value\)\);/u,
);
assert.match(
  v8Bindings,
  /case JsBradgeTypedReturnKind::RID:\s*return make_v8_typed_rid_object\(isolate, context, typed\.rid_value\);/u,
);
assert.match(
  v8Bindings,
  /make_v8_ascii_string\(isolate, "id"\),\s*v8::BigInt::NewFromUnsigned\(isolate, uint64_t\(rid\.get_id\(\)\)\)/u,
);
assert.match(v8Bindings, /case Variant::CALLABLE:\s*\{[\s\S]*?make_v8_callable_value\(/u);
assert.match(
  generatedTypedTs,
  /getSpawnFunction2\(\): CallableVariant \| GodotCallableFunction/u,
);
assert.match(
  generatedFullDts,
  /getSpawnFunction\(\): CallableVariant \| GodotCallableFunction/u,
);

for (const evidence of [
  "JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3",
  "JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME",
  "JSBRADGE_ENGINE_TYPED_VALUE_NODE_PATH",
  "JSBRADGE_ENGINE_TYPED_VALUE_RID",
  "JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE",
  '"set_position"',
  '"set_name"',
  '"has_node"',
]) {
  assert.ok(generated.includes(evidence), `生成代码缺少基础值 Host 证据：${evidence}`);
}

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-basic-value-regression\.cjs/u,
);

console.log("Engine Typed Host 基础值类型生成与 ABI 门禁通过。");
