#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const generatedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const generatedSource = readRepositoryGeneratedTypedBindings(root);
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arenaSource = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(
  packageJson.scripts?.["test:v8-single-validated-receiver"] || "",
  /node tests\/v8-direct-scalar-property-regression\.cjs/u,
);

assert.match(
  registryHeader,
  /enum class GodotTSXTypedScalarKind\s*:\s*uint8_t\s*\{[\s\S]*?NONE[\s\S]*?BOOL[\s\S]*?INT[\s\S]*?FLOAT[\s\S]*?\};/u,
);
assert.match(
  registryHeader,
  /struct GodotTSXTypedScalarValue\s*\{[\s\S]*?bool_value[\s\S]*?int_value[\s\S]*?float_value[\s\S]*?\};/u,
);
assert.match(registryHeader, /GodotTSXTypedScalarPropertyGetter/u);
assert.match(registryHeader, /GodotTSXTypedScalarPropertySetter/u);
assert.match(registryHeader, /note_generated_property_dispatch\s*\(/u);

const propertyInfo = generatedHeader.match(/struct GodotTSXGeneratedTypedPropertyInfo\s*\{[\s\S]*?\n\};/u);
assert.ok(propertyInfo, "generated property metadata is missing");
for (const field of [
  "scalar_kind",
  "scalar_getter",
  "scalar_setter",
]) {
  assert.match(propertyInfo[0], new RegExp(`\\b${field}\\b`, "u"));
}
assert.match(generatedHeader, /jsb_typed_scalar_get_Node_process_mode\s*\(/u);
assert.match(generatedHeader, /jsb_typed_scalar_set_Node_process_mode\s*\(/u);
assert.match(generatedSource, /bool\s+jsb_typed_scalar_get_Node_process_mode\s*\([\s\S]*?out_value\.int_value/u);
assert.match(generatedSource, /bool\s+jsb_typed_scalar_set_Node_process_mode\s*\([\s\S]*?value\.int_value/u);

assert.match(generator, /function scalarPropertyKind\s*\(/u);
assert.match(generator, /GodotTSXTypedScalarKind::BOOL/u);
assert.match(generator, /GodotTSXTypedScalarKind::INT/u);
assert.match(generator, /GodotTSXTypedScalarKind::FLOAT/u);

const propertyData = arenaHeader.match(/struct V8DirectTypedPropertyData\s*\{[\s\S]*?\n\};/u);
assert.ok(propertyData, "V8 direct property metadata is missing");
assert.match(propertyData[0], /GodotTSXTypedScalarKind\s+scalar_kind/u);
assert.match(propertyData[0], /GodotTSXTypedScalarPropertyGetter\s+scalar_getter/u);
assert.match(propertyData[0], /GodotTSXTypedScalarPropertySetter\s+scalar_setter/u);

const scalarConverter = functionBody(bindings, "v8_value_to_typed_scalar");
assert.match(scalarConverter, /GodotTSXTypedScalarKind::BOOL/u);
assert.match(scalarConverter, /GodotTSXTypedScalarKind::INT/u);
assert.match(scalarConverter, /GodotTSXTypedScalarKind::FLOAT/u);
assert.doesNotMatch(scalarConverter, /Get\s*\(|valueOf|toString/u);

const nativeGet = functionBody(bindings, "direct_v8_typed_property_get_to_native");
const nativeSet = functionBody(bindings, "direct_v8_typed_property_set_to_native");
assert.match(nativeGet, /scalar_getter/u);
assert.match(nativeSet, /scalar_setter/u);
assert.match(`${nativeGet}\n${nativeSet}`, /note_generated_property_dispatch/u);
assert.doesNotMatch(`${nativeGet}\n${nativeSet}`, /303609|processMode|process_mode/u);

const propertyFastSnapshot = functionBody(bindings, "snapshot_trusted_v8_direct_property");
assert.match(propertyFastSnapshot, /resolve_trusted_callback_slot/u);
assert.match(propertyFastSnapshot, /properties\.size\(\)\s*!=\s*1/u);
assert.match(propertyFastSnapshot, /scalar_available/u);
assert.match(propertyFastSnapshot, /native_variant_available/u);
assert.match(propertyFastSnapshot, /out\.arena\s*=\s*arena/u);
assert.doesNotMatch(propertyFastSnapshot, /Node3D|Camera3D|visible|process_mode|fov/u);

const directGet = functionBody(bindings, "v8_direct_typed_property_get");
const directSet = functionBody(bindings, "v8_direct_typed_property_set");
const directGetFunction = functionBody(bindings, "v8_direct_typed_property_get_function");
const directSetFunction = functionBody(bindings, "v8_direct_typed_property_set_function");
for (const body of [directGet, directSet, directGetFunction, directSetFunction]) {
  assert.match(body, /snapshot_trusted_v8_direct_property/u);
  assert.match(body, /decode_v8_typed_object_receiver_after_callback_validation/u);
  assert.match(body, /property_fast\.arena/u);
  assert.match(body, /note_generated_property_dispatch/u);
  assert.doesNotMatch(body, /303609|processMode|process_mode|Node3D|Camera3D|visible|fov/u);
}

assert.match(arenaHeader, /resolve_trusted_record_pointer\s*\(/u);
assert.match(arenaHeader, /resolve_trusted_record_pointer_after_callback_validation\s*\(/u);
assert.match(arenaHeader, /resolve_trusted_callback_slot\s*\(/u);
const receiverFields = functionBody(arenaSource, "V8TypedObjectArena::resolve_record_pointer_fields");
assert.match(receiverFields, /if\s*\(stage == RecordValidationStage::CALLBACK_VALIDATED\)/u);
for (const guard of [
  /captured_epoch\s*!=\s*arena_runtime_id/u,
  /record->active/u,
  /record->opaque\.arena\s*!=\s*this/u,
  /record->opaque\.registry\s*!=\s*registry/u,
  /record->opaque\.generation\s*!=\s*captured_generation/u,
  /record->native_destroyed\.load/u,
]) {
  assert.match(receiverFields, guard);
}

console.log("V8 direct scalar property regression passed.");

function functionBody(source, signature) {
  const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const match of source.matchAll(new RegExp(`${escaped}\\s*\\(`, "gu"))) {
    const openArguments = source.indexOf("(", match.index);
    const closeArguments = matchingDelimiter(source, openArguments, "(", ")");
    const openBody = source.indexOf("{", closeArguments + 1);
    const semicolon = source.indexOf(";", closeArguments + 1);
    if (openBody === -1 || (semicolon !== -1 && semicolon < openBody)) continue;
    const closeBody = matchingDelimiter(source, openBody, "{", "}");
    assert.notEqual(closeBody, -1, `${signature} body is not closed`);
    return source.slice(match.index, closeBody + 1);
  }
  throw new Error(`${signature} definition missing`);
}

function matchingDelimiter(source, open, left, right) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === left) depth += 1;
    if (source[index] === right) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
