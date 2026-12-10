#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
require("./engine-typed-host-return-carrier-regression.cjs");
require("./engine-typed-host-input-carrier-regression.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const abi = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h",
);
const host = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const client = read(
  "native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp",
);
const generator = read(
  "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
);
const generated = readRepositoryGeneratedTypedBindings(root);
const report = readJson(
  ".generated/godot-typed-bindings/godot-typed-binding-report.json",
);
const analysis = readJson(
  ".generated/godot-typed-bindings/engine-typed-host-signature-analysis.json",
);
const fastPath = readJson(
  ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json",
);
const packageJson = readJson("package.json");

assert.match(
  abi,
  /GODOTTSX_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS\s*=\s*UINT64_C\(1\)\s*<<\s*13/u,
);
for (const marker of [
  "GODOTTSX_ENGINE_TYPED_VALUE_VARIANT",
  "GODOTTSX_ENGINE_TYPED_VALUE_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY",
  "GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY",
  "GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY",
]) {
  assert.match(abi, new RegExp(marker, "u"), `ABI 缺少 ${marker}`);
  assert.match(host, new RegExp(marker, "u"), `Host 缺少 ${marker}`);
}
assert.match(abi, /return_type_constraint/u);
assert.match(abi, /argument_type_constraints/u);
assert.match(client, /GODOTTSX_ENGINE_TYPED_CAPABILITY_COMPLEX_CONTAINER_KINDS/u);
assert.match(host, /PROPERTY_USAGE_NIL_IS_VARIANT/u);
assert.match(host, /PROPERTY_HINT_ARRAY_TYPE/u);
assert.match(host, /PROPERTY_HINT_DICTIONARY_TYPE/u);
assert.match(host, /info\.hint_string\s*==\s*String\(type_constraint\)/u);

assert.match(generator, /engineTypedComplexContainerMethodMetadata/u);
assert.match(generator, /engineTypedComplexContainerDescription/u);
assert.match(generator, /engine_argument_type_constraints/u);
assert.match(generator, /TypedDictionary</u);
assert.match(generator, /isEngineTypedComplexContainerType\(argument\.type\)/u);

assert.equal(analysis.totals.complexContainerMethods, 1204);
assert.equal(report.generatedEngineTypedHostComplexContainerEligibleMethods, 1204);
assert.equal(report.generatedEngineTypedHostComplexContainerMethods, 1204);
assert.equal(report.generatedEngineTypedHostComplexContainerExcludedDynamicMethods, 0);
assert.equal(report.generatedEngineTypedHostComplexContainerArgumentMethods, 536);
assert.equal(report.generatedEngineTypedHostComplexContainerReturnMethods, 711);
assert.equal(report.generatedEngineTypedHostComplexContainerSingletonMethods, 255);
assert.equal(report.generatedEngineTypedHostComplexContainerCallSites, 1204);

const typedMembers = new Set(
  fastPath.typedFastPathMembers.map((entry) => entry.member),
);
for (const member of [
  "GraphEdit.set_connections",
  "GraphEdit.get_connection_list",
  "OggPacketSequence.set_packet_data",
  "OggPacketSequence.get_packet_data",
  "TextServer.shaped_text_add_string",
  "ImporterMesh.add_surface",
  "ArrayMesh.add_surface_from_arrays",
]) {
  assert.ok(typedMembers.has(member), `复杂容器方法未进入 typed path：${member}`);
}

function generatedFunction(symbol) {
  const start = generated.indexOf(
    `GodotTSXTypedCallResult ${symbol}(`,
  );
  assert.notEqual(start, -1, `缺少生成函数 ${symbol}`);
  const end = generated.indexOf("\n}\n\n", start);
  assert.notEqual(end, -1, `生成函数未闭合 ${symbol}`);
  return generated.slice(start, end + 3);
}

const typedArraySetter = generatedFunction(
  "jsb_typed_call_GraphEdit_set_connections",
);
assert.match(typedArraySetter, /GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY/u);
assert.match(typedArraySetter, /"Dictionary"/u);
assert.match(typedArraySetter, /engine_arguments\[\]\s*=\s*\{&connections\}/u);
assert.match(typedArraySetter, /call_frame\.stage_mutation\(0, Variant\(connections\)\)/u);
assert.doesNotMatch(typedArraySetter, /target->callv/u);

const nestedTypedArraySetter = generatedFunction(
  "jsb_typed_call_OggPacketSequence_set_packet_data",
);
assert.match(nestedTypedArraySetter, /TypedArray<Array>/u);
assert.match(nestedTypedArraySetter, /"Array"/u);
assert.match(nestedTypedArraySetter, /godottsx_call_engine_typed_raw_ptrcall/u);
assert.doesNotMatch(nestedTypedArraySetter, /target->callv/u);

const variantSetter = generatedFunction(
  "jsb_typed_call_TabBar_set_tab_metadata",
);
assert.match(variantSetter, /GODOTTSX_ENGINE_TYPED_VALUE_VARIANT/u);
assert.match(variantSetter, /godottsx_call_engine_typed_raw_ptrcall/u);

const packedSetter = generatedFunction(
  "jsb_typed_call_AudioStreamWAV_set_data",
);
assert.match(packedSetter, /GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY/u);
assert.match(packedSetter, /engine_arguments\[\]\s*=\s*\{&data\}/u);

assert.match(
  packageJson.scripts["test:engine-typed-host-windows-stage"],
  /engine-typed-host-complex-container-regression\.cjs/u,
);

console.log("Engine Typed Host 复杂容器生成与 ABI 门禁通过。");
